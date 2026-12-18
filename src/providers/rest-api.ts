import axios, { type AxiosInstance, type AxiosRequestConfig, type AxiosResponse } from 'axios';
import { z } from 'zod';
import type { TransportMode } from '../foundry/transport.js';
import type { DiceRoll } from '../foundry/types.js';
import { DocumentProvider } from './document-provider.js';
import { ProviderError } from './errors.js';
import { assertOperationCurrent, trackOperation } from './operation-context.js';
import { parseSnapshot } from './snapshot.js';
import type {
  ConnectionReport,
  FoundryEnvironment,
  ProviderKind,
  RestApiProviderConfig,
} from './types.js';

const IdentitySchema = z.object({
  worldId: z.string().min(1),
  origin: z.string().refine((value) => {
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) && url.origin === value;
    } catch {
      return false;
    }
  }, 'Identity origin must be an HTTP(S) origin'),
});
const EnvelopeSchema = z.discriminatedUnion('success', [
  z.object({ success: z.literal(true), result: z.unknown(), identity: IdentitySchema }),
  z.object({ success: z.literal(false), error: z.unknown().optional() }),
]);

const SNAPSHOT_OPERATION = 'core.snapshot';
const ROLL_DICE_OPERATION = 'core.roll_dice';
const OPERATION_NAME = /^[A-Za-z][A-Za-z0-9_.-]*(?:#probe)?$/;

/** A declared custom contract. Neither the local bridge nor ThreeHats implements this implicitly. */
export class RestApiProvider extends DocumentProvider {
  private readonly relay: AxiosInstance;
  private readonly relayConfig: RestApiProviderConfig;
  private readonly operations: ReadonlySet<string>;
  private readonly pending = new Set<AbortController>();
  private boundIdentity: { worldId: string; origin: string } | undefined;
  private runtimeReady = false;

  constructor(config: RestApiProviderConfig) {
    super({
      baseUrl: config.relayUrl,
      ...(config.timeout === undefined ? {} : { timeout: config.timeout }),
      writeEnabled: false,
    });
    if (config.contract !== 'foundry-mcp-named-v1') {
      throw new Error(
        'rest-api requires the explicit foundry-mcp-named-v1 contract; use a backend-specific provider for an existing bridge',
      );
    }
    if (!config.apiKey || !config.clientId) {
      throw new Error('The named REST provider requires apiKey and clientId');
    }
    const endpoint = new URL(config.relayUrl);
    if (!/^https?:$/.test(endpoint.protocol) || endpoint.username || endpoint.password) {
      throw new Error('The named REST endpoint must be HTTP(S) without embedded credentials');
    }
    if (Object.hasOwn(config, 'runtimeMode') || Object.hasOwn(config, 'executeJsPath')) {
      throw new Error('Script execution is not a supported provider transport');
    }
    if (
      !config.runtimePath?.startsWith('/') ||
      config.runtimePath.startsWith('//') ||
      /[?#]|:\/\//.test(config.runtimePath)
    ) {
      throw new Error('runtimePath must be an explicit absolute path on the configured endpoint');
    }
    if (
      (config.operations ?? []).some(
        (operation) => !OPERATION_NAME.test(operation) || operation === 'core.modify_document',
      )
    ) {
      throw new Error(
        'Named REST operations must be read operations; document writes use Socket.IO',
      );
    }
    this.operations = new Set([SNAPSHOT_OPERATION, ...(config.operations ?? [])]);
    this.relayConfig = config;
    this.relay = axios.create({
      baseURL: config.relayUrl,
      timeout: this.config.timeout ?? 10000,
      headers: { 'x-api-key': config.apiKey, 'Content-Type': 'application/json' },
      maxRedirects: 0,
      maxContentLength: 50 * 1024 * 1024,
      maxBodyLength: 50 * 1024 * 1024,
    });
  }

  override get kind(): ProviderKind {
    return 'rest-api';
  }
  override get capabilities(): ReadonlySet<string> {
    return new Set(['core.read', 'core.cache', 'runtime.execute', 'runtime.named']);
  }
  override getTransportMode(): TransportMode {
    return 'rest';
  }
  override getConnectionReport(): ConnectionReport {
    const url = new URL(this.relayConfig.relayUrl);
    return {
      mode: 'rest',
      socket: { used: false, connected: false },
      rest: {
        configured: true,
        baseUrl: `${url.origin}${url.pathname === '/' ? '' : url.pathname}`,
        reachable: this._isConnected,
      },
    };
  }
  override isConnected(): boolean {
    return this._isConnected;
  }
  supportsOperation(operation: string): boolean {
    return this.operations.has(operation);
  }
  supportsTool(name: string): boolean {
    return name !== 'roll_dice' || this.supportsOperation(ROLL_DICE_OPERATION);
  }

  override async connect(): Promise<void> {
    assertOperationCurrent();
    const epoch = ++this.generation;
    this._isConnected = false;
    this.boundIdentity = undefined;
    this.worldData = null;
    try {
      await this.readSnapshot();
      assertOperationCurrent();
      if (epoch !== this.generation) {
        throw new ProviderError(
          'session_changed',
          'The connection changed while loading the world',
        );
      }
      this._isConnected = true;
    } catch (error) {
      if (epoch === this.generation) {
        this.worldData = null;
        this.runtimeReady = false;
      }
      throw error;
    }
  }

  override async disconnect(): Promise<void> {
    for (const request of this.pending) {
      request.abort();
    }
    this.pending.clear();
    this.boundIdentity = undefined;
    this.runtimeReady = false;
    await super.disconnect();
  }

  private async readSnapshot(): Promise<void> {
    const epoch = this.generation;
    // requestOperation validates this operation's payload and cross-checks its
    // world and origin with the identity required on every successful response.
    const parsed = (await this.requestOperation(SNAPSHOT_OPERATION, {})) as ReturnType<
      typeof parseSnapshot
    >;
    assertOperationCurrent();
    const worldId = parsed.snapshot.world.id;
    if (typeof worldId !== 'string' || !worldId.trim() || !parsed.ready) {
      throw new ProviderError('invalid_response', 'The runtime did not identify a ready world');
    }
    if (this.relayConfig.expectedWorldId && this.relayConfig.expectedWorldId !== worldId) {
      throw new ProviderError('identity_mismatch', 'The runtime is running a different world');
    }
    if (
      this.relayConfig.expectedOrigin &&
      new URL(this.relayConfig.expectedOrigin).origin !== parsed.origin
    ) {
      throw new ProviderError(
        'identity_mismatch',
        'The runtime belongs to a different Foundry origin',
      );
    }
    if (epoch !== this.generation) {
      throw new ProviderError('session_changed', 'Discarded a snapshot from an expired connection');
    }
    this.worldData = parsed.snapshot;
    this.worldDataStale = false;
    this.runtimeReady = parsed.ready;
    this.boundIdentity = { worldId, origin: parsed.origin };
  }

  override async refreshWorldData(): Promise<void> {
    if (!this.isConnected()) {
      throw new ProviderError('target_offline', 'The REST target is disconnected');
    }
    await this.readSnapshot();
  }
  override async inspect(): Promise<FoundryEnvironment> {
    return {
      ...(await super.inspect()),
      ready: this.runtimeReady && !this.worldDataStale,
      origin: this.boundIdentity?.origin ?? '',
    };
  }
  override async testConnection(): Promise<boolean> {
    await this.refreshWorldData();
    return true;
  }

  override async execute(
    operation: string,
    args: Record<string, unknown>,
    options: { readOnly: boolean },
  ): Promise<unknown> {
    assertOperationCurrent();
    if (!options.readOnly) {
      throw new ProviderError(
        'unsupported_operation',
        'HTTP runtime operations are read-only; document writes use Socket.IO',
      );
    }
    if (!this.supportsOperation(operation)) {
      throw new ProviderError(
        'unsupported_operation',
        `The endpoint does not declare the named operation ${operation}`,
      );
    }
    if (!this.isConnected()) {
      throw new ProviderError('target_offline', 'The REST target is disconnected');
    }
    return this.requestOperation(operation, args);
  }

  protected override assertWriteable(): never {
    throw new ProviderError(
      'unsupported_operation',
      'Document writes use the native Socket.IO provider',
    );
  }

  private dropBoundIdentity(controller: AbortController): void {
    this.generation++;
    this._isConnected = false;
    this.runtimeReady = false;
    this.boundIdentity = undefined;
    this.worldDataStale = this.worldData !== null;
    for (const pending of this.pending) {
      if (pending !== controller) {
        pending.abort();
      }
    }
  }

  private async requestOperation(
    operation: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    assertOperationCurrent();
    const epoch = this.generation;
    const controller = new AbortController();
    this.pending.add(controller);
    try {
      const response = await trackOperation(
        this.relay.post(
          this.relayConfig.runtimePath,
          {
            clientId: this.relayConfig.clientId,
            operation,
            args,
            write: false,
          },
          { signal: controller.signal },
        ),
      );
      assertOperationCurrent();
      if (epoch !== this.generation) {
        throw new ProviderError(
          'session_changed',
          'The connection changed while the operation was in flight',
        );
      }
      const parsed = EnvelopeSchema.safeParse(response.data);
      if (!parsed.success || (parsed.data.success && !Object.hasOwn(parsed.data, 'result'))) {
        this.dropBoundIdentity(controller);
        throw new ProviderError(
          'invalid_response',
          'The endpoint returned an invalid named-operation envelope or omitted its identity',
        );
      }
      if (!parsed.data.success) {
        throw new ProviderError(
          'execution_rejected',
          typeof parsed.data.error === 'string' ? parsed.data.error : 'Remote operation failed',
        );
      }
      const reported = parsed.data.identity;
      if (
        this.boundIdentity &&
        (reported.worldId !== this.boundIdentity.worldId ||
          reported.origin !== this.boundIdentity.origin)
      ) {
        this.dropBoundIdentity(controller);
        throw new ProviderError(
          'identity_mismatch',
          'The runtime changed world or origin; reconnect explicitly',
        );
      }
      if (operation === SNAPSHOT_OPERATION) {
        let snapshot: ReturnType<typeof parseSnapshot>;
        try {
          snapshot = parseSnapshot(parsed.data.result);
        } catch (error) {
          this.dropBoundIdentity(controller);
          throw new ProviderError(
            'invalid_response',
            'The endpoint returned an invalid world snapshot',
            { cause: error },
          );
        }
        if (
          snapshot.snapshot.world.id !== reported.worldId ||
          snapshot.origin !== reported.origin
        ) {
          this.dropBoundIdentity(controller);
          throw new ProviderError(
            'identity_mismatch',
            'The world snapshot does not match its response identity',
          );
        }
        return snapshot;
      }
      return parsed.data.result;
    } catch (error) {
      if (error instanceof ProviderError) {
        throw error;
      }
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status !== undefined && [400, 401, 403, 404, 422].includes(status)) {
        throw new ProviderError(
          status === 404 ? 'unsupported_operation' : 'execution_rejected',
          `The named endpoint rejected the request (HTTP ${status})`,
        );
      }
      if (epoch === this.generation) {
        if (this._isConnected) {
          this.generation++;
        }
        this._isConnected = false;
        this.worldDataStale = this.worldData !== null;
      }
      throw new ProviderError('target_offline', 'The named endpoint request failed');
    } finally {
      this.pending.delete(controller);
    }
  }

  override async rollDice(formula: string, reason?: string): Promise<DiceRoll> {
    if (typeof formula !== 'string' || formula.length > 100 || !/^[0-9d\s+\-()]+$/.test(formula)) {
      throw new Error('Invalid dice formula');
    }
    const result = await this.execute(
      ROLL_DICE_OPERATION,
      { formula, sendToChat: false },
      { readOnly: true },
    );
    const roll = z.object({ total: z.number(), breakdown: z.string() }).parse(result);
    return {
      formula,
      ...roll,
      source: 'server',
      timestamp: new Date().toISOString(),
      ...(reason ? { reason } : {}),
    };
  }
  override async get<T = unknown>(
    _url: string,
    _config?: AxiosRequestConfig,
  ): Promise<AxiosResponse<T>> {
    throw new ProviderError(
      'unsupported_operation',
      'This named endpoint does not implement local bridge diagnostics',
    );
  }
}
