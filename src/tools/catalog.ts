/** One catalog owns MCP discovery, target resolution and dispatch. */
import { createHash } from 'node:crypto';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import type { ValidateFunction } from 'ajv';
import { CORE_TOOL_CAPABILITIES, ToolCapabilityRegistry } from '../foundry/capabilities.js';
import type { TransportMode } from '../foundry/transport.js';
import { createContractAjv } from '../integrations/ajv.js';
import type { IntegrationTool } from '../integrations/types.js';
import { ConfirmedCreations } from '../providers/operation-context.js';
import type { FoundryProvider, ProviderConfig } from '../providers/types.js';
import type { FoundrySession, FoundrySessionManager } from '../sessions/index.js';
import { annotateConfirmedCreations, type SessionContext } from '../sessions/session.js';
import { redactConfiguredSecrets } from '../utils/redaction.js';
import { checkToolAvailability } from './availability.js';
import type { ToolResult } from './base.js';
import { getAllTools } from './definitions.js';
import { formatWorldRefreshResult } from './handlers/world.js';
import { getAllResources } from './resources.js';
import { routeResourceRequest, routeToolRequest } from './router.js';

export interface CatalogTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: { readOnlyHint: boolean; destructiveHint?: boolean };
}

const MANAGEMENT = new Set([
  'list_targets',
  'get_target_status',
  'list_modules',
  'list_systems',
  'list_operations',
  'reconnect_target',
]);

const OPERATION_INDEX_SCHEMA = {
  type: 'object',
  properties: {
    operation: { type: 'string', minLength: 1, maxLength: 256 },
    kind: { type: 'string', enum: ['system', 'module'] },
    id: { type: 'string', minLength: 1 },
    offset: { type: 'integer', minimum: 0 },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
  },
  additionalProperties: false,
};

const READ_OPERATION_SCHEMA = {
  type: 'object',
  properties: {
    operation: {
      type: 'string',
      minLength: 1,
      maxLength: 256,
      description: 'Exact operation name returned by list_operations for this target.',
    },
    arguments: { type: 'object', additionalProperties: true },
  },
  required: ['operation', 'arguments'],
  additionalProperties: false,
};

/**
 * `TOOL_CAPABILITIES` in `foundry/capabilities.ts` is the single source of
 * truth: a tool is classified there or it stays hidden, and a write tool is one
 * whose primary capability is `writes`.
 */
function primaryCapability(name: string) {
  return CORE_TOOL_CAPABILITIES.get(name)?.capabilities[0];
}

function isWriteTool(name: string): boolean {
  return CORE_TOOL_CAPABILITIES.get(name)?.readOnly === false;
}

function isDiagnosticTool(name: string): boolean {
  const capability = primaryCapability(name);
  return (
    capability === 'connection-health' ||
    capability === 'system-health' ||
    capability === 'logs' ||
    name === 'diagnose_errors'
  );
}

/** The transport mode the target's provider configuration opens. */
function transportMode(config: ProviderConfig, provider: FoundryProvider): TransportMode {
  const reported = provider.getTransportMode?.();
  if (reported === 'socket' || reported === 'rest' || reported === 'dual') {
    return reported;
  }
  if (config.kind === 'composite') {
    return 'dual';
  }
  if (config.kind === 'socketio') {
    return config.restUrl && config.restApiKey ? 'dual' : 'socket';
  }
  // HTTP and unclassified external providers never inherit native write access.
  return 'rest';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(',')}]`;
  }
  if (isRecord(value)) {
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(value) ?? 'null';
}

export function integrationOutputSchema(
  name: string,
  resultSchema: Record<string, unknown>,
): Record<string, unknown> {
  // Embedding an anonymous schema changes the root of "#" and "#/$defs/...".
  // Give result its own resource identity instead of rewriting references, so
  // nested $id scopes and recursive references retain their original meaning.
  const digest = createHash('sha256')
    .update(canonical([name, resultSchema]))
    .digest('hex');
  const base = `https://schemas.foundryvtt-mcp.invalid/tools/${digest}/`;
  const declaredId = resultSchema.$id;
  // A fragment-only $id is an anchor inside the containing resource, not a new
  // resource identity: keeping the fragment in the generated id would make a
  // "#/$defs/..." reference resolve against a URI that already carries one.
  const resultId =
    typeof declaredId === 'string' && declaredId && !declaredId.startsWith('#')
      ? declaredId
      : `${base}result`;
  return {
    $id: `${base}response`,
    type: 'object',
    properties: {
      target_id: { type: 'string' },
      world_id: { type: ['string', 'null'] },
      session_generation: { type: 'integer' },
      result: { ...resultSchema, $id: resultId },
    },
    required: ['target_id', 'world_id', 'session_generation', 'result'],
    additionalProperties: false,
  };
}

function targetArgument(args: Record<string, unknown>): string | undefined {
  const value = args.target_id;
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string' || !value.trim()) {
    throw new McpError(ErrorCode.InvalidParams, 'target_id must be a non-empty string');
  }
  return value;
}

function resourceCapability(uri: string): string {
  if (uri === 'foundry://system/diagnostics') {
    return 'diagnostics.read';
  }
  if (
    ['foundry://scenes', 'foundry://journals', 'foundry://users', 'foundry://combat'].includes(uri)
  ) {
    return 'core.cache';
  }
  return 'core.read';
}

const RESOURCE_TOOLS: Readonly<Record<string, string>> = {
  'foundry://actors': 'search_actors',
  'foundry://items': 'search_items',
  'foundry://scenes/current': 'get_scene_info',
  'foundry://system/diagnostics': 'get_system_health',
};

function resourceSupported(session: FoundrySession, uri: string): boolean {
  const tool = RESOURCE_TOOLS[uri];
  return (
    session.provider.capabilities.has(resourceCapability(uri)) &&
    (!tool || session.provider.supportsTool?.(tool) !== false)
  );
}

function jsonResult(data: Record<string, unknown>): ToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

export class ToolCatalog {
  private readonly core = new Map(getAllTools().map((definition) => [definition.name, definition]));
  private readonly validators = new WeakMap<object, ValidateFunction>();

  constructor(private readonly sessions: FoundrySessionManager) {}

  private targetSchema(schema: Record<string, unknown>, required = false): Record<string, unknown> {
    const copy = structuredClone(schema);
    const properties = isRecord(copy.properties) ? copy.properties : {};
    const existing = Array.isArray(copy.required) ? copy.required : [];
    return {
      ...copy,
      type: 'object',
      properties: {
        ...properties,
        target_id: {
          type: 'string',
          minLength: 1,
          description:
            'Configured Foundry target ID. Required when more than one target is configured.',
        },
      },
      required: [...existing, ...(required ? ['target_id'] : [])],
    };
  }

  private available(
    session: FoundrySession,
    name: string,
    registry = CORE_TOOL_CAPABILITIES,
  ): boolean {
    const specification = registry.get(name);
    if (
      !specification?.dynamic &&
      specification?.capabilities[0] !== 'local' &&
      session.provider.supportsTool?.(name) === false
    ) {
      return false;
    }
    if (
      checkToolAvailability(
        name,
        {
          transport: transportMode(session.config.provider, session.provider),
          writeEnabled: session.config.writeEnabled,
          providerCapabilities: session.provider.capabilities,
        },
        registry,
      ).status !== 'available'
    ) {
      return false;
    }
    // Local generators retain their legacy availability on every system. They
    // generate sample content and never interpret the target world's documents.
    // A local tool needs no live connection; everything else does.
    return (
      registry.get(name)?.capabilities[0] === 'local' ||
      (session.state === 'ready' && session.provider.isConnected())
    );
  }

  private operationState(session: FoundrySession) {
    const operations = session.integrations.getTools();
    return {
      operations: new Map(operations.map((operation) => [operation.name, operation])),
      registry: new ToolCapabilityRegistry(operations),
    };
  }

  private operationAvailable(
    session: FoundrySession,
    operation: IntegrationTool,
    registry: ToolCapabilityRegistry,
  ): boolean {
    return (
      operation.readOnly &&
      registry.get(operation.name)?.dynamic === true &&
      this.available(session, operation.name, registry)
    );
  }

  /** The selected target owns schemas; different generations never conflict globally. */
  private operationIndex(session: FoundrySession, parameters: Record<string, unknown>) {
    const { operations, registry } = this.operationState(session);
    const entries = new Map<string, Record<string, unknown>>();
    for (const integration of session.status().integrations) {
      for (const operation of integration.operations) {
        entries.set(operation.name, {
          name: operation.name,
          kind: integration.kind,
          id: integration.id,
          ...(integration.foundryGeneration === undefined
            ? {}
            : {
                foundryGeneration: integration.foundryGeneration,
              }),
          available: false,
          reason: operation.reason ?? integration.reason ?? 'Operation is unavailable',
        });
      }
    }
    for (const operation of operations.values()) {
      const available = this.operationAvailable(session, operation, registry);
      const entry: Record<string, unknown> = {
        name: operation.name,
        description: operation.description,
        ...(operation.kind === undefined ? {} : { kind: operation.kind }),
        ...(operation.id === undefined ? {} : { id: operation.id }),
        ...(operation.foundryGeneration === undefined
          ? {}
          : {
              foundryGeneration: operation.foundryGeneration,
            }),
        ...(operation.operation === undefined ? {} : { operation: operation.operation }),
        available,
        readOnly: operation.readOnly,
      };
      if (!available) {
        entry.reason = !operation.readOnly
          ? 'Adapter writes are unavailable; supported core writes use Socket.IO modifyDocument.'
          : session.state !== 'ready' || !session.provider.isConnected()
            ? 'Target is not ready'
            : 'The target does not provide the registered named-read capability';
      }
      if (parameters.operation === operation.name) {
        entry.inputSchema = structuredClone(operation.inputSchema);
        entry.outputSchema = integrationOutputSchema(
          operation.name,
          structuredClone(operation.outputSchema),
        );
      }
      entries.set(operation.name, entry);
    }
    const filtered = [...entries.values()]
      .filter(
        (entry) =>
          (parameters.operation === undefined || entry.name === parameters.operation) &&
          (parameters.kind === undefined || entry.kind === parameters.kind) &&
          (parameters.id === undefined || entry.id === parameters.id),
      )
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const offset = typeof parameters.offset === 'number' ? parameters.offset : 0;
    const limit = typeof parameters.limit === 'number' ? parameters.limit : 50;
    return {
      operations: filtered.slice(offset, offset + limit),
      total: filtered.length,
      offset,
      next_offset: offset + limit < filtered.length ? offset + limit : null,
    };
  }

  list(): CatalogTool[] {
    const multiple = this.sessions.list().length > 1;
    const metadata: CatalogTool[] = [
      {
        name: 'list_targets',
        description:
          'List configured Foundry targets, connection state and capabilities. This also works while targets are offline.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      },
      {
        name: 'list_operations',
        description:
          'List system and module operations for one target, including availability and reasons. ' +
          'Pass an exact operation name to inspect its input and result schemas before calling read_operation. ' +
          'Package IDs and operation names are preserved exactly; results are paginated.',
        inputSchema: this.targetSchema(OPERATION_INDEX_SCHEMA, multiple),
        annotations: { readOnlyHint: true, destructiveHint: false },
      },
      ...['get_target_status', 'list_modules', 'list_systems', 'reconnect_target'].map((name) => ({
        name,
        description:
          name === 'get_target_status'
            ? 'Inspect one target, including integration availability and connection errors.'
            : name === 'reconnect_target'
              ? 'Reconnect the configured target and recheck world identity and integration availability. Pending operations on that target are interrupted.'
              : 'List ' +
                (name === 'list_modules' ? 'module' : 'system') +
                ' integrations and their availability on a target.',
        inputSchema: this.targetSchema(
          { type: 'object', properties: {}, additionalProperties: false },
          multiple,
        ),
      })),
    ];
    const sessions = this.sessions.list().map((status) => this.sessions.get(status.target_id));
    const core = [...this.core.values()]
      .filter((definition) =>
        sessions.some((session) => session && this.available(session, definition.name)),
      )
      .map((definition) => ({
        name: definition.name,
        description: definition.description,
        inputSchema: this.targetSchema(definition.inputSchema, multiple),
        annotations: {
          readOnlyHint: !isWriteTool(definition.name),
          destructiveHint: definition.name === 'delete_actor_item',
        },
      }));
    const namedReads = sessions.some((session) => {
      if (!session) {
        return false;
      }
      const { operations, registry } = this.operationState(session);
      return [...operations.values()].some((operation) =>
        this.operationAvailable(session, operation, registry),
      );
    });
    return [
      ...metadata,
      ...core,
      ...(namedReads
        ? [
            {
              name: 'read_operation',
              description:
                'Invoke an available named read from list_operations on the selected target. ' +
                "Arguments are validated against that target's operation schema. This tool cannot execute code or mutations.",
              inputSchema: this.targetSchema(READ_OPERATION_SCHEMA, multiple),
              outputSchema: integrationOutputSchema('read_operation', {}),
              annotations: { readOnlyHint: true, destructiveHint: false },
            },
          ]
        : []),
    ];
  }

  async call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    if (!this.core.has(name) && !MANAGEMENT.has(name) && name !== 'read_operation') {
      throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
    }
    const targetId = targetArgument(args);
    if (name === 'list_targets') {
      this.validate({ type: 'object', properties: {}, additionalProperties: false }, args);
      return jsonResult({
        targets: this.sessions.list(),
        catalog_conflicts: [],
      });
    }
    const session = this.sessions.resolve(targetId);
    let context = session.captureContext();
    const parameters = { ...args };
    delete parameters.target_id;
    if (name === 'list_operations') {
      this.validate(OPERATION_INDEX_SCHEMA, parameters);
      return this.attribute(
        context,
        jsonResult({
          ...this.provenance(context),
          ...this.operationIndex(session, parameters),
        }),
      );
    }
    if (MANAGEMENT.has(name)) {
      this.validate({ type: 'object', properties: {}, additionalProperties: false }, parameters);
      if (name === 'get_target_status') {
        return jsonResult({ target: session.status() });
      }
      if (name === 'reconnect_target') {
        try {
          await this.sessions.reconnect(session.config.id);
          context = session.captureContext();
          return this.attribute(context, jsonResult({ target: session.status() }));
        } catch (error) {
          return this.executionError(context, error);
        }
      }
      const kind = name === 'list_modules' ? 'module' : 'system';
      return jsonResult({
        target_id: session.config.id,
        target_state: session.state,
        integrations: session.status().integrations.filter((entry) => entry.kind === kind),
      });
    }

    const definition = this.core.get(name);
    if (definition) {
      if (isWriteTool(name) && !session.config.writeEnabled) {
        return this.error(
          context,
          'writes_disabled',
          `Writes are disabled for target ${session.config.id}`,
        );
      }
      if (!this.available(session, name)) {
        return this.error(
          context,
          'unsupported_operation',
          `Tool ${name} is unavailable on target ${session.config.id}`,
        );
      }
      this.validate(definition.inputSchema, parameters);
      const confirmedCreations = new ConfirmedCreations();
      try {
        if (name === 'refresh_world_data') {
          context = await session.refreshWithContext();
          session.assertContextCurrent(context);
          return this.attribute(
            context,
            formatWorldRefreshResult(session.provider.getWorldSummary()),
          );
        }
        if (primaryCapability(name) === 'local') {
          // Local generators never touch Foundry, so an offline target still serves them.
          return this.attribute(
            context,
            await routeToolRequest(
              name,
              parameters,
              session.provider,
              session.diagnosticsClient,
              session.diagnosticSystem,
            ),
            name,
          );
        }
        const result = await session.run(
          () =>
            routeToolRequest(
              name,
              parameters,
              session.provider,
              session.diagnosticsClient,
              session.diagnosticSystem,
            ),
          { write: isWriteTool(name), refreshCache: true, confirmedCreations },
        );
        session.assertContextCurrent(context, isWriteTool(name));
        return this.attribute(context, result, name);
      } catch (error) {
        return this.executionError(context, annotateConfirmedCreations(error, confirmedCreations));
      }
    }

    this.validate(READ_OPERATION_SCHEMA, parameters);
    const operationName = parameters.operation;
    const operationArgs = parameters.arguments;
    if (typeof operationName !== 'string' || !isRecord(operationArgs)) {
      throw new McpError(
        ErrorCode.InvalidParams,
        'An operation name and arguments object are required',
      );
    }
    const { operations, registry } = this.operationState(session);
    const integration: IntegrationTool | undefined = operations.get(operationName);
    if (
      !integration ||
      !this.operationAvailable(session, integration, registry) ||
      !session.integrations.has(operationName)
    ) {
      return this.error(
        context,
        'unsupported_operation',
        `Named read ${operationName} is unavailable on target ${session.config.id}`,
      );
    }
    this.validate(integration.inputSchema, operationArgs);
    try {
      const result = await session.run(
        () => session.integrations.call(operationName, operationArgs),
        {
          write: false,
        },
      );
      session.assertContextCurrent(context);
      return this.attribute(context, jsonResult({ ...this.provenance(context), result }));
    } catch (error) {
      return this.executionError(context, error);
    }
  }

  listResources() {
    const statuses = this.sessions.list();
    return statuses.flatMap((status) => {
      const session = this.sessions.get(status.target_id);
      if (session?.state !== 'ready' || !session.provider.isConnected()) {
        return [];
      }
      const available = getAllResources().filter((resource) =>
        resourceSupported(session, resource.uri),
      );
      const qualified = available.map((resource) => ({
        ...resource,
        uri:
          'foundry://targets/' +
          encodeURIComponent(status.target_id) +
          '/' +
          resource.uri.slice('foundry://'.length),
        name: `${status.target_id}: ${resource.name}`,
      }));
      // Preserve resource discovery for existing single-world clients as well as reads.
      return statuses.length === 1 ? [...available, ...qualified] : qualified;
    });
  }

  async readResource(uri: string) {
    let targetId: string | undefined;
    let legacyUri = uri;
    if (uri.startsWith('foundry://targets/')) {
      const match = /^foundry:\/\/targets\/([^/?#]+)\/([^?#]+)$/.exec(uri);
      if (!match?.[1] || !match[2]) {
        throw new McpError(ErrorCode.InvalidParams, 'Invalid target resource URI');
      }
      try {
        targetId = decodeURIComponent(match[1]);
      } catch {
        throw new McpError(ErrorCode.InvalidParams, 'Invalid target encoding');
      }
      legacyUri = `foundry://${match[2]}`;
    }
    const session = this.sessions.resolve(targetId);
    const resource = getAllResources().find((candidate) => candidate.uri === legacyUri);
    if (!resource) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown resource URI: ${uri}`);
    }
    if (!resourceSupported(session, legacyUri)) {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Resource is unsupported on target ${session.config.id}`,
      );
    }
    const context = session.captureContext();
    const result = await session
      .run(() => routeResourceRequest(legacyUri, session.provider, session.diagnosticsClient), {
        refreshCache: true,
      })
      .catch((error: unknown) => {
        throw this.redactedException(context, error);
      });
    session.assertContextCurrent(context);
    return {
      contents: result.contents.map((content) => ({
        ...content,
        // This handler serializes JSON before returning. Redact decoded values
        // so quotes and escapes in a credential cannot bypass the boundary.
        ...(legacyUri === 'foundry://system/diagnostics'
          ? {
              text: JSON.stringify(
                this.diagnosticPayload(context, JSON.parse(content.text)),
                null,
                2,
              ),
            }
          : {}),
        uri,
      })),
      _meta: this.provenance(context),
    };
  }

  private validate(schema: object, args: Record<string, unknown>): void {
    // A schema resource belongs to its target. Two generations may legitimately
    // reuse an $id with different contracts, so never share an Ajv resource cache.
    const ajv = createContractAjv();
    let validate = this.validators.get(schema);
    if (!validate) {
      validate = ajv.compile(schema);
      this.validators.set(schema, validate);
    }
    if (!validate(args)) {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Invalid arguments: ${ajv.errorsText(validate.errors)}`,
      );
    }
  }

  private provenance(context: SessionContext): Record<string, unknown> {
    return {
      target_id: context.target_id,
      world_id: context.world_id,
      session_generation: context.session_generation,
    };
  }

  private diagnosticPayload<T>(context: SessionContext, payload: T): T {
    const configuration = this.sessions.get(context.target_id)?.config.provider;
    return JSON.parse(
      JSON.stringify(payload, (_key, value: unknown) =>
        typeof value === 'string' ? redactConfiguredSecrets(value, configuration) : value,
      ),
    ) as T;
  }

  private attribute(context: SessionContext, result: ToolResult, toolName?: string): ToolResult {
    // A successful diagnostic can contain upstream error bodies or log entries.
    // Only diagnostic content is sanitized; game results and provenance retain
    // their original values, even when they happen to match a configured secret.
    const diagnostic = toolName !== undefined && isDiagnosticTool(toolName);
    return {
      ...result,
      ...(diagnostic
        ? {
            content: this.diagnosticPayload(context, result.content),
            ...(result.structuredContent === undefined
              ? {}
              : {
                  structuredContent: this.diagnosticPayload(context, result.structuredContent),
                }),
          }
        : {}),
      // Provenance is additive: existing clients keep their content[0] and payload shape.
      _meta: { ...result._meta, ...this.provenance(context) },
    };
  }

  private error(context: SessionContext, code: string, message: string): ToolResult {
    const configuration = this.sessions.get(context.target_id)?.config.provider;
    const result = this.attribute(
      context,
      jsonResult({
        error: {
          code: redactConfiguredSecrets(code, configuration),
          message: redactConfiguredSecrets(message, configuration),
        },
      }),
    );
    // SDK clients validate any structuredContent against the success output schema,
    // including errors. Error details stay in content and provenance stays in _meta.
    delete result.structuredContent;
    return { ...result, isError: true };
  }

  private redactedException(context: SessionContext, error: unknown): unknown {
    const configuration = this.sessions.get(context.target_id)?.config.provider;
    if (error instanceof McpError) {
      const message = redactConfiguredSecrets(error.message, configuration);
      let data: unknown;
      let dataChanged = false;
      if (error.data !== undefined) {
        try {
          const original = JSON.stringify(error.data);
          const sanitized = JSON.stringify(error.data, (_key, value: unknown) =>
            typeof value === 'string' ? redactConfiguredSecrets(value, configuration) : value,
          );
          dataChanged = original !== sanitized;
          data = sanitized === undefined ? undefined : JSON.parse(sanitized);
        } catch {
          // Non-JSON diagnostics cannot cross MCP; do not propagate an arbitrary
          // provider object or a circular graph containing private configuration.
          dataChanged = true;
        }
      }
      if (message !== error.message || dataChanged) {
        const prefix = `MCP error ${error.code}: `;
        return new McpError(
          error.code,
          message.startsWith(prefix) ? message.slice(prefix.length) : message,
          data,
        );
      }
      return error;
    }
    if (error instanceof Error) {
      const message = redactConfiguredSecrets(error.message, configuration);
      const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined;
      const publicCode =
        code === undefined ? undefined : redactConfiguredSecrets(code, configuration);
      if (message !== error.message || publicCode !== code) {
        const publicError = new Error(message);
        if (publicCode !== undefined) {
          Reflect.set(publicError, 'code', publicCode);
        }
        return publicError;
      }
    }
    return typeof error === 'string' ? redactConfiguredSecrets(error, configuration) : error;
  }

  private executionError(context: SessionContext, error: unknown): ToolResult {
    if (error instanceof McpError) {
      throw this.redactedException(context, error);
    }
    const code =
      isRecord(error) && typeof error.code === 'string' ? error.code : 'execution_failed';
    return this.error(context, code, error instanceof Error ? error.message : 'Operation failed');
  }
}
