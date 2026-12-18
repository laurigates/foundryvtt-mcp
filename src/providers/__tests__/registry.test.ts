import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadProviderRegistry, ProviderRegistry } from '../registry.js';
import type { ExternalProviderConfig, FoundryProvider } from '../types.js';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function fake(): FoundryProvider {
  return {
    kind: 'external',
    capabilities: new Set(['runtime.execute', 'runtime.named']),
    getTransportMode: () => 'rest',
    connect: async () => {},
    disconnect: async () => {},
    inspect: async () => ({
      world: { id: 'world-a', title: 'A' },
      system: { id: 'generic', version: '1' },
      foundryVersion: '14',
      modules: [],
      ready: true,
    }),
    isConnected: () => true,
    isWorldDataStale: () => false,
    hasWorldData: () => false,
    getWorldData: () => null,
    refreshWorldData: async () => {},
    getGeneration: () => 1,
    supportsOperation: (name: string) => name === 'example.read',
    supportsTool: () => false,
    execute: async (name: string, args: Record<string, unknown>) => ({ name, args }),
  } as FoundryProvider;
}

describe('explicit local provider registry', () => {
  const config: ExternalProviderConfig = {
    kind: 'external',
    id: 'example',
    modulePath: '/installed/example.mjs',
    options: { target: 'a' },
  };

  it('creates isolated instances and keeps runtime calls named and read-only', async () => {
    const registry = new ProviderRegistry();
    registry.register({ apiVersion: 1, id: 'example', createProvider: () => fake() });
    const a = registry.create(config);
    const b = registry.create({ ...config, options: { target: 'b' } });
    expect(a).not.toBe(b);
    await expect(a.execute('example.read', { value: 'data' }, { readOnly: true })).resolves.toEqual(
      { name: 'example.read', args: { value: 'data' } },
    );
    await expect(a.execute('example.read', {}, { readOnly: false })).rejects.toMatchObject({
      code: 'unsupported_operation',
    });
    await expect(a.execute('return game.world;', {}, { readOnly: true })).rejects.toMatchObject({
      code: 'unsupported_operation',
    });
  });

  it('rejects shared singleton instances, missing names and document-write ownership', () => {
    const registry = new ProviderRegistry();
    const singleton = fake();
    registry.register({ apiVersion: 1, id: 'example', createProvider: () => singleton });
    registry.create(config);
    expect(() => registry.create(config)).toThrow(/separate instance/);
    expect(() =>
      registry.create({
        kind: 'composite',
        core: { kind: 'socketio', baseUrl: 'https://foundry.example' },
        execution: config,
      }),
    ).toThrow(/separate instance/);
    expect(() =>
      registry.register({ apiVersion: 1, id: 'example', createProvider: () => fake() }),
    ).toThrow(/already registered/);
    expect(() => registry.create({ ...config, id: 'unconfigured' })).toThrow(/not loaded/);
    const unsafe = new ProviderRegistry();
    unsafe.register({
      apiVersion: 1,
      id: 'example',
      createProvider: () => ({ ...fake(), capabilities: new Set(['core.write']) }),
    });
    expect(() => unsafe.create(config)).toThrow(/cannot own document writes/);
  });

  it('rejects source strings and native writes even if a plugin claims every operation', async () => {
    const registry = new ProviderRegistry();
    registry.register({
      apiVersion: 1,
      id: 'example',
      createProvider: () => ({ ...fake(), supportsOperation: () => true }),
    });
    const provider = registry.create(config);
    for (const operation of ['return game.world;', 'core.modify_document']) {
      await expect(provider.execute(operation, {}, { readOnly: true })).rejects.toMatchObject({
        code: 'unsupported_operation',
      });
    }
  });

  it('loads an exact installed module once and invokes its factory separately per target', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'foundry-provider-'));
    directories.push(directory);
    const modulePath = join(directory, 'provider.mjs');
    await writeFile(
      modulePath,
      `export const providerPlugin = {
      apiVersion: 1, id: 'example', createProvider(config) {
        return {
          kind: 'external', capabilities: new Set(['runtime.execute','runtime.named']),
          getTransportMode: () => 'rest', connect: async()=>{}, disconnect: async()=>{},
          inspect: async()=>({world:{id:config.options.world,title:'A'},system:{id:'generic',version:'1'},foundryVersion:'14',modules:[],ready:true}),
          isConnected:()=>true,isWorldDataStale:()=>false,hasWorldData:()=>false,getWorldData:()=>null,refreshWorldData:async()=>{},getGeneration:()=>1,
          supportsOperation:name=>name==='example.read', supportsTool:()=>false,
          execute:async(name,args)=>({name,args,world:config.options.world})
        };
      }
    };`,
    );
    const a = { ...config, modulePath, options: { world: 'world-a' } };
    const b = { ...config, modulePath, options: { world: 'world-b' } };
    const registry = await loadProviderRegistry([a, b]);
    const pa = registry.create(a);
    const pb = registry.create(b);
    expect(pa).not.toBe(pb);
    await expect(pa.execute('example.read', {}, { readOnly: true })).resolves.toMatchObject({
      world: 'world-a',
    });
    await expect(pb.execute('example.read', {}, { readOnly: true })).resolves.toMatchObject({
      world: 'world-b',
    });
  });

  it.each([
    'https://example.test/provider.mjs',
    'file:///tmp/provider.mjs',
    './provider.mjs',
    '//server/provider.mjs',
  ])('never imports the non-local or relative locator %s', async (modulePath) => {
    await expect(loadProviderRegistry([{ ...config, modulePath }])).rejects.toThrow(
      /absolute local/,
    );
  });

  it('fails closed when two configured locations claim the same provider id', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'foundry-provider-'));
    directories.push(directory);
    const first = join(directory, 'first.mjs');
    const second = join(directory, 'second.mjs');
    const body =
      "export const providerPlugin={apiVersion:1,id:'example',createProvider(){throw new Error('unused')}}";
    await writeFile(first, body);
    await writeFile(second, body);
    await expect(
      loadProviderRegistry([
        { ...config, modulePath: first },
        { ...config, modulePath: second },
      ]),
    ).rejects.toThrow(/different files/);
  });
});
