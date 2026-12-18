import type { TransportMode } from '../foundry/transport.js';
import { parseFoundryGeneration } from '../integrations/types.js';
import { ProviderError } from './errors.js';
import { LocalRestApiProvider } from './local-rest-api.js';
import { RestApiProvider } from './rest-api.js';
import { SocketIOProvider } from './socketio.js';
import { ThreeHatsProvider } from './threehats.js';
import type {
  CompositeProviderConfig,
  ExecutionProviderConfig,
  FoundryEnvironment,
  FoundryProvider,
  ProviderKind,
} from './types.js';

function builtinExecution(config: ExecutionProviderConfig): FoundryProvider {
  switch (config.kind) {
    case 'local-rest-api':
      return new LocalRestApiProvider(config);
    case 'threehats':
      return new ThreeHatsProvider(config);
    case 'rest-api':
      return new RestApiProvider(config);
    case 'external':
      throw new Error('External execution requires a loaded provider registry');
  }
}

/** Explicit composition: native core operations and relay runtime operations, with no failover. */
export class CompositeProvider extends SocketIOProvider {
  private readonly execution: FoundryProvider;
  private observedGenerations: readonly [number, number];
  private compositeGeneration = 0;

  constructor(config: CompositeProviderConfig, execution?: FoundryProvider) {
    super(config.core);
    this.execution = execution ?? builtinExecution(config.execution);
    this.observedGenerations = [super.getGeneration(), this.execution.getGeneration()];
  }

  override get kind(): ProviderKind {
    return 'composite';
  }
  override get capabilities(): ReadonlySet<string> {
    return new Set([
      ...super.capabilities,
      ...(this.execution.capabilities.has('runtime.execute') ? ['runtime.execute'] : []),
      ...(this.execution.capabilities.has('runtime.named') ? ['runtime.named'] : []),
    ]);
  }
  override getTransportMode(): TransportMode {
    return 'dual';
  }
  supportsOperation(operation: string): boolean {
    return this.execution.supportsOperation?.(operation) === true;
  }
  override getGeneration(): number {
    const core = super.getGeneration();
    const execution = this.execution.getGeneration();
    if (core !== this.observedGenerations[0] || execution !== this.observedGenerations[1]) {
      this.observedGenerations = [core, execution];
      this.compositeGeneration++;
    }
    return this.compositeGeneration;
  }
  override isConnected(): boolean {
    return super.isConnected() && this.execution.isConnected();
  }
  override isWorldDataStale(): boolean {
    return super.isWorldDataStale() || this.execution.isWorldDataStale();
  }

  override async connect(): Promise<void> {
    const results = await Promise.allSettled([
      Promise.resolve().then(() => super.connect()),
      Promise.resolve().then(() => this.execution.connect()),
    ]);
    try {
      const failed = results.find((result) => result.status === 'rejected');
      if (failed?.status === 'rejected') {
        throw failed.reason;
      }
      await this.inspect();
    } catch (error) {
      // Connection already failed. Keep its original rejection when the
      // best-effort cleanup also fails; explicit disconnect still reports it.
      await this.disconnect().catch(() => {});
      throw error;
    }
  }

  override async disconnect(): Promise<void> {
    const results = await Promise.allSettled([
      Promise.resolve().then(() => super.disconnect()),
      Promise.resolve().then(() => this.execution.disconnect()),
    ]);
    const failures = results.flatMap((result) =>
      result.status === 'rejected' ? [result.reason] : [],
    );
    if (failures.length > 0) {
      throw new AggregateError(failures, 'One or more composed providers failed to disconnect');
    }
  }

  override async refreshWorldData(): Promise<void> {
    const results = await Promise.allSettled([
      super.refreshWorldData(),
      this.execution.refreshWorldData(),
    ]);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed?.status === 'rejected') {
      throw failed.reason;
    }
    await this.inspect();
  }

  override async inspect(): Promise<FoundryEnvironment> {
    const [core, runtime] = await Promise.all([super.inspect(), this.execution.inspect()]);
    const coreGeneration = parseFoundryGeneration(core.foundryVersion);
    const runtimeGeneration = parseFoundryGeneration(runtime.foundryVersion);
    if (
      core.world.id !== runtime.world.id ||
      (runtime.origin !== undefined && core.origin !== runtime.origin) ||
      core.system.id !== runtime.system.id ||
      core.system.version !== runtime.system.version ||
      // A generation-only release and a full build can identify the same generation.
      // Unknown legacy releases keep their existing behavior, without inventing an identity.
      (coreGeneration !== undefined &&
        runtimeGeneration !== undefined &&
        coreGeneration !== runtimeGeneration)
    ) {
      throw new ProviderError(
        'identity_mismatch',
        'Socket.IO and relay must identify the same Foundry origin, world, system and known generation',
      );
    }
    return {
      ...runtime,
      ready: core.ready && runtime.ready,
      ...(core.origin ? { origin: core.origin } : {}),
      ...(core.userId ? { coreUserId: core.userId } : {}),
    };
  }

  override async execute(
    operation: string,
    args: Record<string, unknown>,
    options: { readOnly: boolean },
  ): Promise<unknown> {
    if (!options.readOnly) {
      throw new ProviderError(
        'unsupported_operation',
        'Runtime providers supply reads; document writes use native Socket.IO',
      );
    }
    if (!this.supportsOperation(operation)) {
      throw new ProviderError(
        'unsupported_operation',
        `The composed runtime does not support ${operation}`,
      );
    }
    if (!this.isConnected()) {
      throw new ProviderError('target_offline', 'The composed target is disconnected');
    }
    if (super.isWorldDataStale()) {
      throw new ProviderError(
        'session_changed',
        'Refresh the target after its native connection changed',
      );
    }
    // A runtime binding never falls back to native document CRUD.
    return this.execution.execute(operation, args, options);
  }

  override async testConnection(): Promise<boolean> {
    await this.refreshWorldData();
    return true;
  }
}
