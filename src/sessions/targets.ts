import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import type { Config, TargetConfig } from '../config/index.js';
import { DiagnosticsClient } from '../diagnostics/client.js';
import { TOOL_CAPABILITIES } from '../foundry/capabilities.js';
import { FoundryClient } from '../foundry/client.js';
import {
  assertResourceAvailable,
  assertToolAvailable,
  getAvailableResources,
  getAvailableTools,
  routeResourceRequest,
  routeToolRequest,
} from '../tools/index.js';
import { statusResource } from '../tools/resources.js';
import { DiagnosticSystem } from '../utils/diagnostics.js';
import { logger } from '../utils/logger.js';

function createSession(settings: NonNullable<Config['foundry']> | TargetConfig) {
  const target = 'id' in settings ? settings : undefined;
  const client = new FoundryClient({
    baseUrl: settings.url,
    socketPath: settings.socketPath,
    timeout: settings.timeout,
    retryAttempts: settings.retryAttempts,
    retryDelay: settings.retryDelay,
    writeEnabled: settings.writeEnabled,
    ...(settings.username && { username: settings.username }),
    ...(settings.userId && { userId: settings.userId }),
    ...(settings.password && { password: settings.password }),
    ...(settings.apiKey && { apiKey: settings.apiKey }),
    ...(settings.restUrl && { restUrl: settings.restUrl }),
    ...(target && { expectedWorldId: target.expectedWorldId }),
  });
  for (const warning of client.getTransportWarnings()) {
    logger.warn(warning);
  }
  return {
    id: target?.id,
    expectedWorldId: target?.expectedWorldId,
    client,
    diagnostics: new DiagnosticsClient(client),
    system: new DiagnosticSystem(client),
    availability: { transport: client.getTransportMode(), writeEnabled: settings.writeEnabled },
  };
}

type Session = ReturnType<typeof createSession>;

function ready(session: Session) {
  return (
    session.client.isConnected() &&
    !session.client.isWorldDataStale() &&
    session.client.getWorldData()?.world?.id === session.expectedWorldId
  );
}

/** One client, snapshot and pair of diagnostics helpers per configured world. */
export class TargetSessions {
  private readonly sessions: Session[];
  private readonly named: boolean;
  private closed = false;

  constructor(settings: Config) {
    this.named = settings.targets !== undefined;
    this.sessions = settings.targets
      ? settings.targets.map(createSession)
      : [createSession(settings.foundry)];
  }

  async connect(): Promise<void> {
    if (this.closed) {
      throw new Error('Target sessions are closed');
    }
    await Promise.all(
      this.sessions.map(async ({ client, id }) => {
        try {
          await client.connect();
        } catch (error) {
          if (!this.named) {
            throw error;
          }
          logger.warn('Target connection failed', { target_id: id });
          await client.disconnect();
          return;
        }
        if (this.closed) {
          await client.disconnect();
        }
      }),
    );
  }

  async close(): Promise<void> {
    this.closed = true;
    const results = await Promise.allSettled(
      this.sessions.map(async ({ client }) => client.disconnect()),
    );
    const errors = results.flatMap((result) =>
      result.status === 'rejected' ? [result.reason] : [],
    );
    if (errors.length) {
      throw new AggregateError(errors, 'Failed to close target sessions');
    }
  }

  private select(id: unknown): Session {
    if (this.closed) {
      throw new McpError(ErrorCode.InvalidRequest, 'Target sessions are closed');
    }
    const session =
      id === undefined && this.sessions.length === 1
        ? this.sessions[0]
        : this.sessions.find((item) => item.id === id);
    if (!session) {
      throw new McpError(ErrorCode.InvalidParams, 'Specify a valid target_id for this request');
    }
    return session;
  }

  private checkReady(session: Session): void {
    if (this.named && !ready(session)) {
      throw new McpError(
        ErrorCode.InvalidRequest,
        `Target ${session.id} is offline. Check foundry://targets.`,
      );
    }
  }

  listTools() {
    if (!this.named) {
      return getAvailableTools(this.select(undefined).availability);
    }
    const byName = new Map<
      string,
      { tool: ReturnType<typeof getAvailableTools>[number]; ids: string[] }
    >();
    for (const session of this.sessions) {
      for (const tool of getAvailableTools(session.availability)) {
        const entry = byName.get(tool.name) ?? { tool, ids: [] };
        if (session.id) {
          entry.ids.push(session.id);
        }
        byName.set(tool.name, entry);
      }
    }
    return Array.from(byName.values(), ({ tool, ids }) => {
      const schema = tool.inputSchema;
      const required =
        'required' in schema && Array.isArray(schema.required) ? schema.required : [];
      return {
        ...tool,
        inputSchema: {
          ...schema,
          properties: {
            ...schema.properties,
            target_id: { type: 'string', enum: ids, description: 'Configured Foundry target' },
          },
          required: this.sessions.length > 1 ? [...required, 'target_id'] : required,
        },
      };
    });
  }

  async callTool(name: string, args: Record<string, unknown>) {
    const { target_id, ...parameters } = args;
    const session = this.select(target_id);
    assertToolAvailable(name, session.availability);
    const capability = TOOL_CAPABILITIES[name]?.[0];
    const refreshing = name === 'refresh_world_data' && session.client.hasWorldData();
    if (capability !== 'local' && !refreshing) {
      this.checkReady(session);
    }
    const result = await routeToolRequest(
      name,
      parameters,
      session.client,
      session.diagnostics,
      session.system,
    );
    if (capability !== 'local' && capability !== 'writes') {
      this.checkReady(session);
    }
    return this.named
      ? { ...result, _meta: { target_id: session.id, world_id: session.expectedWorldId } }
      : result;
  }

  listResources() {
    if (!this.named) {
      return getAvailableResources(this.select(undefined).availability.transport);
    }
    // The host owns the local status resource. List it once across all targets.
    return this.sessions.flatMap((session, index) =>
      getAvailableResources(session.availability.transport, index === 0).map((resource) =>
        resource.uri === statusResource.uri
          ? resource
          : {
              ...resource,
              uri: `foundry://targets/${session.id}/${resource.uri.slice('foundry://'.length)}`,
              name: `${session.id} / ${resource.name}`,
            },
      ),
    );
  }

  async readResource(uri: string) {
    if (this.named && uri === statusResource.uri && this.sessions[0]) {
      assertResourceAvailable(uri, this.sessions[0].availability.transport, true);
      const targets = this.sessions.map((session) => ({
        target_id: session.id,
        expectedWorldId: session.expectedWorldId,
        state: this.closed ? 'closed' : ready(session) ? 'ready' : 'offline',
        ...session.availability,
      }));
      return {
        contents: [{ uri, mimeType: statusResource.mimeType, text: JSON.stringify({ targets }) }],
      };
    }
    const match = this.named ? /^foundry:\/\/targets\/([^/]+)\/(.+)$/.exec(uri) : null;
    if (this.named && !match) {
      throw new McpError(ErrorCode.InvalidParams, 'Use a target-qualified resource URI');
    }
    const session = this.select(match?.[1]);
    const original = match ? `foundry://${match[2]}` : uri;
    assertResourceAvailable(original, session.availability.transport);
    this.checkReady(session);
    const result = await routeResourceRequest(original, session.client, session.diagnostics);
    this.checkReady(session);
    return { contents: result.contents.map((content) => ({ ...content, uri })) };
  }
}
