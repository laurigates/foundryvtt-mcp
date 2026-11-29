import { realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CompositeProvider } from './composite.js';
import { ProviderError } from './errors.js';
import { createProvider } from './factory.js';
import type { ExternalProviderConfig, FoundryProvider, ProviderConfig } from './types.js';

export interface ProviderPlugin {
  apiVersion: 1;
  id: string;
  createProvider(config: ExternalProviderConfig): FoundryProvider;
}

/** Session-local instances from explicitly loaded, trusted Node modules. */
export class ProviderRegistry {
  private readonly plugins = new Map<string, ProviderPlugin>();
  private readonly instances = new WeakSet<FoundryProvider>();

  register(plugin: ProviderPlugin): void {
    if (
      plugin.apiVersion !== 1 ||
      !/^[a-z0-9][a-z0-9._-]{0,127}$/.test(plugin.id) ||
      typeof plugin.createProvider !== 'function'
    ) {
      throw new Error('Provider plugins require apiVersion 1, a stable id and createProvider');
    }
    if (this.plugins.has(plugin.id)) {
      throw new Error(`Provider plugin already registered: ${plugin.id}`);
    }
    this.plugins.set(plugin.id, plugin);
  }

  create = (config: ProviderConfig): FoundryProvider => {
    if (config.kind === 'composite') {
      return new CompositeProvider(config, this.create(config.execution));
    }
    if (config.kind !== 'external') {
      return createProvider(config);
    }
    const plugin = this.plugins.get(config.id);
    if (!plugin) {
      throw new Error(`Provider plugin is not loaded: ${config.id}`);
    }
    const provider = plugin.createProvider(structuredClone(config));
    if (
      provider?.kind !== 'external' ||
      !(provider.capabilities instanceof Set) ||
      typeof provider.getTransportMode !== 'function'
    ) {
      throw new Error(`Provider plugin ${config.id} returned an invalid provider`);
    }
    for (const method of [
      'connect',
      'disconnect',
      'inspect',
      'isConnected',
      'isWorldDataStale',
      'hasWorldData',
      'getWorldData',
      'refreshWorldData',
      'getGeneration',
      'execute',
      'supportsOperation',
      'supportsTool',
    ] as const) {
      if (typeof provider[method] !== 'function') {
        throw new Error(`Provider plugin ${config.id} must implement ${method}`);
      }
    }
    if (provider.capabilities.has('core.write')) {
      throw new Error(
        `Provider plugin ${config.id} cannot own document writes; compose it with Socket.IO`,
      );
    }
    if (
      provider.capabilities.has('runtime.execute') &&
      !provider.capabilities.has('runtime.named')
    ) {
      throw new Error(`Provider plugin ${config.id} must implement named runtime operations`);
    }
    if (this.instances.has(provider)) {
      throw new Error(
        `Provider plugin ${config.id} must create a separate instance for every target`,
      );
    }
    this.instances.add(provider);
    const execute = provider.execute.bind(provider);
    provider.execute = async (operation, args, options) => {
      if (
        !options.readOnly ||
        !/^[A-Za-z][A-Za-z0-9_.-]*(?:#probe)?$/.test(operation) ||
        operation === 'core.modify_document' ||
        provider.supportsOperation?.(operation) !== true
      ) {
        throw new ProviderError(
          'unsupported_operation',
          'The external provider does not support this read operation',
        );
      }
      return execute(operation, args, options);
    };
    return provider;
  };
}

/** Import only exact absolute local files declared by configured targets. */
export async function loadProviderRegistry(
  configs: readonly ProviderConfig[],
): Promise<ProviderRegistry> {
  const registry = new ProviderRegistry();
  const files = new Map<string, string>();
  for (const outer of configs) {
    const config = outer.kind === 'composite' ? outer.execution : outer;
    if (config.kind !== 'external') {
      continue;
    }
    if (
      !isAbsolute(config.modulePath) ||
      config.modulePath.startsWith('//') ||
      !['.js', '.mjs', '.cjs'].includes(extname(config.modulePath))
    ) {
      throw new Error('Provider modulePath must be an absolute local JavaScript file path');
    }
    const path = await realpath(config.modulePath);
    if (!(await stat(path)).isFile()) {
      throw new Error(`Provider plugin ${config.id} must identify a file`);
    }
    const previous = files.get(config.id);
    if (previous !== undefined) {
      if (previous !== path) {
        throw new Error(`Provider plugin ${config.id} names different files across targets`);
      }
      continue;
    }
    const module: unknown = await import(pathToFileURL(path).href);
    const plugin =
      module !== null && typeof module === 'object'
        ? (Reflect.get(module, 'providerPlugin') as ProviderPlugin | undefined)
        : undefined;
    if (!plugin || plugin.id !== config.id) {
      throw new Error(`Provider plugin ${config.id} must export a matching providerPlugin`);
    }
    registry.register(plugin);
    files.set(config.id, path);
  }
  return registry;
}
