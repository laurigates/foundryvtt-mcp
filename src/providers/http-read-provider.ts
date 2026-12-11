import axios, { type AxiosInstance, type AxiosRequestConfig, type AxiosResponse } from 'axios';
import type { TransportMode } from '../foundry/transport.js';
import { DocumentProvider } from './document-provider.js';
import { ProviderError } from './errors.js';
import { assertOperationCurrent, trackOperation } from './operation-context.js';
import type { ConnectionReport, FoundryEnvironment } from './types.js';

interface HttpReadConfig {
  baseUrl: string;
  apiKey: string;
  timeout?: number;
  expectedWorldId?: string;
  expectedOrigin?: string;
}

/** Shared lifecycle for fixed read APIs. It never fabricates a native world snapshot. */
export abstract class HttpReadProvider extends DocumentProvider {
  protected readonly readHttp: AxiosInstance;
  protected readonly readConfig: HttpReadConfig;
  private readonly pending = new Set<AbortController>();
  private identity: FoundryEnvironment | undefined;

  constructor(config: HttpReadConfig) {
    super({
      baseUrl: config.baseUrl,
      ...(config.timeout === undefined ? {} : { timeout: config.timeout }),
      writeEnabled: false,
    });
    const url = new URL(config.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new Error('Provider URLs must be HTTP(S) URLs without embedded credentials');
    }
    if (!config.apiKey) {
      throw new Error('The HTTP provider requires an API key');
    }
    this.readConfig = config;
    this.readHttp = axios.create({
      baseURL: config.baseUrl,
      timeout: config.timeout ?? 10000,
      headers: { 'x-api-key': config.apiKey, 'Content-Type': 'application/json' },
      maxRedirects: 0,
      maxContentLength: 50 * 1024 * 1024,
      maxBodyLength: 50 * 1024 * 1024,
    });
  }

  protected abstract readEnvironment(): Promise<FoundryEnvironment>;

  override get capabilities(): ReadonlySet<string> {
    return new Set(['core.read', 'runtime.execute', 'runtime.named']);
  }

  override getTransportMode(): TransportMode {
    return 'rest';
  }

  override getTransportWarnings(): readonly string[] {
    return [];
  }

  override getConnectionReport(): ConnectionReport {
    const url = new URL(this.readConfig.baseUrl);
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

  override async connect(): Promise<void> {
    assertOperationCurrent();
    const generation = ++this.generation;
    this._isConnected = false;
    this.identity = undefined;
    const environment = await this.readEnvironment();
    assertOperationCurrent();
    if (generation !== this.generation) {
      throw new ProviderError('session_changed', 'The connection attempt was superseded');
    }
    this.validateIdentity(environment);
    this.identity = environment;
    this._isConnected = true;
  }

  override async disconnect(): Promise<void> {
    for (const pending of this.pending) {
      pending.abort();
    }
    this.pending.clear();
    this.identity = undefined;
    await super.disconnect();
  }

  override async inspect(): Promise<FoundryEnvironment> {
    if (!this.isConnected()) {
      throw new ProviderError('target_offline', 'The HTTP target is disconnected');
    }
    try {
      const environment = await this.readEnvironment();
      assertOperationCurrent();
      this.validateIdentity(environment);
      return environment;
    } catch (error) {
      if (
        error instanceof ProviderError &&
        error.code === 'identity_mismatch' &&
        this._isConnected
      ) {
        this.generation++;
        this._isConnected = false;
        for (const pending of this.pending) {
          pending.abort();
        }
      }
      throw error;
    }
  }

  override async refreshWorldData(): Promise<void> {
    await this.inspect();
  }

  override async testConnection(): Promise<boolean> {
    await this.inspect();
    return true;
  }

  protected override assertWriteable(): never {
    throw new ProviderError(
      'unsupported_operation',
      'Document writes use the native Socket.IO provider',
    );
  }

  /** Read identity before and after a response when the upstream has no identity echo. */
  protected async readBound<T>(operation: () => Promise<T>): Promise<T> {
    assertOperationCurrent();
    const generation = this.generation;
    await this.inspect();
    if (generation !== this.generation) {
      throw new ProviderError(
        'session_changed',
        'The HTTP identity probe belongs to an expired connection',
      );
    }
    const result = await operation();
    assertOperationCurrent();
    await this.inspect();
    if (generation !== this.generation) {
      throw new ProviderError('session_changed', 'The HTTP read belongs to an expired connection');
    }
    return result;
  }

  protected async request(config: AxiosRequestConfig): Promise<unknown> {
    assertOperationCurrent();
    const generation = this.generation;
    const controller = new AbortController();
    this.pending.add(controller);
    try {
      const response = await trackOperation(
        this.readHttp.request({
          ...config,
          signal: controller.signal,
          maxRedirects: 0,
        }),
      );
      assertOperationCurrent();
      if (generation !== this.generation) {
        throw new ProviderError(
          'session_changed',
          'The HTTP response belongs to an expired connection',
        );
      }
      return response.data;
    } catch (error) {
      if (error instanceof ProviderError) {
        throw error;
      }
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status !== undefined && status >= 400 && status < 500) {
        throw new ProviderError(
          status === 404 ? 'unsupported_operation' : 'execution_rejected',
          `The HTTP provider rejected the request (HTTP ${status})`,
        );
      }
      if (generation === this.generation) {
        if (this._isConnected) {
          this.generation++;
        }
        this._isConnected = false;
        for (const pending of this.pending) {
          if (pending !== controller) {
            pending.abort();
          }
        }
      }
      throw new ProviderError('target_offline', 'The HTTP provider request failed');
    } finally {
      this.pending.delete(controller);
    }
  }

  private validateIdentity(environment: FoundryEnvironment): void {
    const expectedWorld = this.readConfig.expectedWorldId ?? this.identity?.world.id;
    const expectedOrigin = this.readConfig.expectedOrigin ?? this.identity?.origin;
    const origin = environment.origin ? new URL(environment.origin).origin : undefined;
    if (
      !environment.ready ||
      !environment.world.id.trim() ||
      (expectedWorld !== undefined && environment.world.id !== expectedWorld) ||
      (expectedOrigin !== undefined && origin !== new URL(expectedOrigin).origin) ||
      (this.identity !== undefined &&
        (environment.system.id !== this.identity.system.id ||
          environment.system.version !== this.identity.system.version))
    ) {
      this.generation++;
      this._isConnected = false;
      for (const pending of this.pending) {
        pending.abort();
      }
      throw new ProviderError(
        'identity_mismatch',
        'The HTTP provider cannot verify the configured world, system and origin',
      );
    }
  }

  override async get<T = unknown>(
    _url: string,
    _config?: AxiosRequestConfig,
  ): Promise<AxiosResponse<T>> {
    throw new ProviderError(
      'unsupported_operation',
      'This provider has no local diagnostics route',
    );
  }

  override async requestRestDiagnostics<T = unknown>(
    url: string,
    config?: AxiosRequestConfig,
  ): Promise<AxiosResponse<T>> {
    return this.get<T>(url, config);
  }
}
