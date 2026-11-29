import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TargetConfig } from '../../config/targets.js';
import type { IntegrationTool } from '../../integrations/types.js';
import { ProviderError } from '../../providers/errors.js';
import type { FoundryProvider } from '../../providers/types.js';
import { FoundrySessionManager, type SessionIntegrations } from '../../sessions/index.js';
import { ToolCatalog } from '../catalog.js';
import * as definitions from '../definitions.js';

const managers: FoundrySessionManager[] = [];
afterEach(async () => {
  await Promise.all(managers.splice(0).map((manager) => manager.close()));
  vi.restoreAllMocks();
});

function fixture(
  id: string,
  options: {
    offline?: boolean;
    module?: boolean;
    write?: boolean;
    outputType?: string;
    stale?: boolean;
    /** Configure the REST bridge augment, so REST-only capabilities are servable. */
    dual?: boolean;
    system?: string;
    readOnly?: boolean;
    inputType?: 'string' | 'number';
  } = {},
) {
  let connected = false;
  let generation = 0;
  let stale = options.stale ?? false;
  const dual = options.dual || options.module;
  const provider = {
    kind: 'socketio',
    capabilities: new Set([
      'core.read',
      'core.cache',
      'core.write',
      ...(dual ? ['diagnostics.read', 'compendium.read'] : []),
      ...(options.module ? ['runtime.named', 'runtime.execute'] : []),
    ]),
    connect: async () => {
      if (options.offline) {
        throw new Error('offline');
      }
      connected = true;
      generation++;
    },
    disconnect: async () => {
      connected = false;
      generation++;
    },
    getGeneration: () => generation,
    isConnected: () => connected,
    isWorldDataStale: () => stale,
    inspect: async () => ({
      world: { id, title: id },
      system: { id: options.system ?? 'dnd5e', version: 'fixture' },
      foundryVersion: 'fixture',
      modules: [],
      ready: true,
    }),
    refreshWorldData: vi.fn(async () => {
      stale = false;
    }),
    getActor: vi.fn(async (actorId: string) => ({
      _id: actorId,
      name: 'Actor in ' + id,
      type: 'character',
    })),
    getScenes: () => [{ _id: 'same-scene', name: id, active: true }],
    getWorldSummary: () => ({ actors: 1, scenes: 1 }),
    deleteActorItem: vi.fn(async () => {}),
  } as FoundryProvider;
  const tool: IntegrationTool = {
    name: 'module_item-piles_get_items',
    description: 'Item inventory',
    inputSchema: {
      $id: 'https://schemas.example.invalid/item-piles-input',
      type: 'object',
      properties: { actor_uuid: { type: options.inputType ?? 'string' } },
      required: ['actor_uuid'],
      additionalProperties: false,
    },
    outputSchema: { type: options.outputType ?? 'array' },
    readOnly: options.readOnly ?? true,
    execution: 'named-read',
    kind: 'module',
    id: 'item-piles',
    foundryGeneration: 14,
    operation: 'get_items',
  };
  const integrations: SessionIntegrations = {
    reconcile: vi.fn(async () => {}),
    getTools: () => (options.module ? [tool] : []),
    list: () => [],
    has: (name) => options.module === true && name === tool.name,
    call: vi.fn(async () => [{ name: id }]),
    close: vi.fn(async () => {}),
  };
  const target: TargetConfig = {
    id,
    provider: dual
      ? {
          kind: 'socketio',
          baseUrl: `http://${id}.test`,
          restUrl: `http://${id}.test/bridge`,
          restApiKey: 'fixture-key',
        }
      : { kind: 'socketio', baseUrl: `http://${id}.test` },
    writeEnabled: options.write ?? false,
    integrationsEnabled: true,
  };
  return {
    provider,
    integrations,
    tool,
    target,
    drop: () => {
      connected = false;
      generation++;
    },
  };
}

async function setup(...fixtures: ReturnType<typeof fixture>[]) {
  const manager = new FoundrySessionManager(
    fixtures.map(({ target }) => target),
    {
      providerFactory: (config) => {
        const item = fixtures.find(
          ({ target }) =>
            config.kind === 'socketio' &&
            target.provider.kind === 'socketio' &&
            target.provider.baseUrl === config.baseUrl,
        );
        if (!item) {
          throw new Error('Unknown fixture provider');
        }
        return item.provider;
      },
      integrationFactory: (options) => {
        const item = fixtures.find(({ target }) => target.id === options.targetId);
        if (!item) {
          throw new Error('Unknown fixture integrations');
        }
        return item.integrations;
      },
      monitorIntervalMs: 0,
    },
  );
  managers.push(manager);
  await manager.start();
  return { manager, catalog: new ToolCatalog(manager) };
}

const text = (result: { content: Array<{ text?: string }> }) =>
  result.content.map((entry) => entry.text ?? '').join('\n');

describe('MCP target catalog', () => {
  it('keeps the legacy single-target text at content[0] and adds only metadata', async () => {
    const { catalog } = await setup(fixture('a'));
    const result = await catalog.call('get_actor_details', { actorId: 'same-id' });
    expect(result.content).toEqual([
      {
        type: 'text',
        text: `🎭 **Actor Details: Actor in a**
**Type:** character
**Level:** Unknown
**Hit Points:** Unknown/Unknown
**Armor Class:** Unknown

**Ability Scores:**
No ability scores available

**Description:** No description available.`,
      },
    ]);
    expect(result.structuredContent).toBeUndefined();
    expect(result._meta).toEqual({ target_id: 'a', world_id: 'a', session_generation: 1 });
    const schema = catalog.list().find((tool) => tool.name === 'get_actor_details')?.inputSchema;
    expect(schema?.required).toContain('actorId');
    expect(schema?.required).not.toContain('target_id');
  });

  it('preserves the refresh response and refreshes its session exactly once', async () => {
    const a = fixture('a');
    const { catalog, manager } = await setup(a);
    const previous = manager.resolve().generation;
    const result = await catalog.call('refresh_world_data', {});
    expect(result.content).toEqual([
      {
        type: 'text',
        text:
          'World data refreshed successfully.\n\n**Collection Counts:**\n' +
          '- **actors**: 1\n- **scenes**: 1',
      },
    ]);
    expect(result.structuredContent).toBeUndefined();
    expect(result._meta?.session_generation).toBeGreaterThan(previous);
    expect(a.provider.refreshWorldData).toHaveBeenCalledTimes(1);
  });

  it('lists and reads legacy resource aliases with one configured target', async () => {
    const { catalog } = await setup(fixture('a'));
    expect(catalog.listResources()).toContainEqual({
      uri: 'foundry://scenes',
      name: 'All Scenes',
      description: 'List of all scenes in the current world',
      mimeType: 'application/json',
    });
    expect(catalog.listResources().some((item) => item.uri === 'foundry://targets/a/scenes')).toBe(
      true,
    );
    const result = await catalog.readResource('foundry://scenes');
    expect(result.contents[0]?.uri).toBe('foundry://scenes');
    expect(JSON.parse(result.contents[0]?.text ?? '{}')).toMatchObject({
      scenes: [{ _id: 'same-scene', name: 'a', active: true }],
      total: 1,
    });
    expect(result._meta).toEqual({ target_id: 'a', world_id: 'a', session_generation: 1 });
    expect(catalog.listResources().some((item) => item.uri.includes('system/diagnostics'))).toBe(
      false,
    );
  });

  it('keeps aliases unavailable when a second configured target is offline', async () => {
    const { catalog } = await setup(fixture('a'), fixture('b', { offline: true }));
    expect(catalog.listResources().every((item) => item.uri.startsWith('foundry://targets/'))).toBe(
      true,
    );
    await expect(catalog.readResource('foundry://scenes')).rejects.toMatchObject({
      code: 'ambiguous_target',
    });
  });

  it('preserves MethodNotFound for unknown tool names before selecting a target', async () => {
    const { catalog } = await setup(fixture('a'), fixture('b'));
    await expect(catalog.call('no_such_tool', {})).rejects.toMatchObject({
      code: ErrorCode.MethodNotFound,
      message: expect.stringContaining('Unknown tool: no_such_tool'),
    });
  });

  it('preserves typed MCP handler errors', async () => {
    const a = fixture('a');
    const error = new McpError(ErrorCode.InvalidParams, 'Actor does not exist');
    vi.mocked(a.provider.getActor).mockRejectedValue(error);
    const { catalog } = await setup(a);
    await expect(catalog.call('get_actor_details', { actorId: 'missing' })).rejects.toBe(error);
  });

  it('classifies all core tools and blocks unclassified additions', async () => {
    const a = fixture('a', { write: true, dual: true });
    const existing = definitions.getAllTools();
    const template = existing[0];
    if (!template) {
      throw new Error('Expected at least one core tool');
    }
    vi.spyOn(definitions, 'getAllTools').mockReturnValue([
      ...existing,
      { ...template, name: 'unclassified_tool' },
    ]);
    const { catalog } = await setup(a);
    const listed = new Set(catalog.list().map((tool) => tool.name));
    for (const tool of existing) {
      expect(listed.has(tool.name), tool.name).toBe(true);
    }
    expect(listed.has('unclassified_tool')).toBe(false);
    const blocked = await catalog.call('unclassified_tool', {});
    expect(blocked.isError).toBe(true);
    expect(text(blocked)).toContain('unsupported_operation');
  });

  it.each(['core', 'integration', 'write'] as const)(
    'does not return or relabel a stale %s result if reconnect happens after session.run settles',
    async (kind) => {
      const a = fixture('a', { module: true, write: true });
      const { catalog, manager } = await setup(a);
      const session = manager.resolve();
      const generation = session.generation;
      const run = session.run.bind(session);
      // Model the real microtask boundary between session validation and MCP response creation.
      vi.spyOn(session, 'run').mockImplementation(async (operation, options) => {
        const result = await run(operation, options);
        await session.reconnect();
        return result;
      });
      const result =
        kind === 'core'
          ? await catalog.call('get_actor_details', { actorId: 'same-id' })
          : kind === 'integration'
            ? await catalog.call('read_operation', {
                operation: 'module_item-piles_get_items',
                arguments: { actor_uuid: 'Actor.same' },
              })
            : await catalog.call('delete_actor_item', {
                actorId: 'abcdefABCDEF0123',
                itemId: '0123456789abcdef',
              });
      expect(result.isError).toBe(true);
      expect(result._meta?.session_generation).toBe(generation);
      expect(text(result)).toContain(kind === 'write' ? 'outcome_unknown' : 'session_changed');
      expect(result.structuredContent).toBeUndefined();
      expect(session.generation).toBeGreaterThan(generation);
      if (kind === 'write') {
        expect(a.provider.deleteActorItem).toHaveBeenCalledTimes(1);
      }
    },
  );

  it('rejects a resource response if its session changes before response creation', async () => {
    const { catalog, manager } = await setup(fixture('a'));
    const session = manager.resolve();
    const run = session.run.bind(session);
    vi.spyOn(session, 'run').mockImplementation(async (operation, options) => {
      const result = await run(operation, options);
      await session.reconnect();
      return result;
    });
    await expect(catalog.readResource('foundry://scenes')).rejects.toMatchObject({
      code: 'session_changed',
    });
  });

  it('rejects a reconnect before emitting a refresh result', async () => {
    const { catalog, manager } = await setup(fixture('a'));
    const session = manager.resolve();
    const refresh = session.refreshWithContext.bind(session);
    let refreshedGeneration = 0;
    vi.spyOn(session, 'refreshWithContext').mockImplementation(async () => {
      const context = await refresh();
      refreshedGeneration = context.session_generation;
      await session.reconnect();
      return context;
    });
    const result = await catalog.call('refresh_world_data', {});
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('session_changed');
    expect(result._meta?.session_generation).toBe(refreshedGeneration);
    expect(session.generation).toBeGreaterThan(refreshedGeneration);
  });

  it('lists management and local tools while all destinations are offline', async () => {
    const { catalog } = await setup(fixture('a', { offline: true }));
    // Local generators need no Foundry connection; every other tool does.
    expect(catalog.list().map((tool) => tool.name)).toEqual([
      'list_targets',
      'list_operations',
      'get_target_status',
      'list_modules',
      'list_systems',
      'reconnect_target',
      'generate_npc',
      'generate_loot',
      'lookup_rule',
      'diagnose_errors',
    ]);
    expect(text(await catalog.call('list_targets', {}))).toContain('error');
    // A local generator is dispatchable even though the target is offline.
    const generated = await catalog.call('generate_npc', {});
    expect(generated.isError).toBeUndefined();
    expect(text(generated)).toContain('Generated NPC');
  });

  it.each(['local-rest-api', 'threehats'] as const)(
    'serves local helpers without connecting a %s provider',
    async (kind) => {
      const target: TargetConfig = {
        id: 'offline-http',
        writeEnabled: false,
        integrationsEnabled: false,
        provider:
          kind === 'local-rest-api'
            ? { kind, baseUrl: 'http://127.0.0.1:1', apiKey: 'fixture-key' }
            : {
                kind,
                relayUrl: 'http://127.0.0.1:1',
                apiKey: 'fixture-key',
                clientId: 'fixture-client',
              },
      };
      const manager = new FoundrySessionManager([target], { monitorIntervalMs: 0 });
      managers.push(manager);
      const provider = manager.resolve(target.id).provider;
      const connect = vi.spyOn(provider, 'connect');
      const inspect = vi.spyOn(provider, 'inspect');
      const catalog = new ToolCatalog(manager);
      expect(catalog.list().map((tool) => tool.name)).toEqual(
        expect.arrayContaining(['generate_npc', 'generate_loot', 'lookup_rule']),
      );
      for (const [name, args] of [
        ['generate_npc', {}],
        ['generate_loot', {}],
        ['lookup_rule', { query: 'grappling' }],
      ] as const) {
        const result = await catalog.call(name, args);
        expect(result.isError).toBeUndefined();
        expect(result._meta?.target_id).toBe(target.id);
      }
      expect(connect).not.toHaveBeenCalled();
      expect(inspect).not.toHaveBeenCalled();
    },
  );

  it('keeps legacy local demos available on a non-dnd5e target', async () => {
    const { catalog } = await setup(fixture('pf2e', { system: 'pf2e' }));
    const names = catalog.list().map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(['generate_npc', 'generate_loot', 'lookup_rule']));
    const generated = await catalog.call('generate_npc', {});
    expect(generated.isError).toBeUndefined();
    expect(text(generated)).toContain('Generated NPC');
  });

  it('resolves the same document ID independently and attributes results', async () => {
    const { catalog } = await setup(fixture('a'), fixture('b'));
    const a = await catalog.call('get_actor_details', { target_id: 'a', actorId: 'same-id' });
    const b = await catalog.call('get_actor_details', { target_id: 'b', actorId: 'same-id' });
    expect(text(a)).toContain('Actor in a');
    expect(text(b)).toContain('Actor in b');
    expect(a._meta).toMatchObject({ target_id: 'a', world_id: 'a' });
    expect(b._meta).toMatchObject({ target_id: 'b', world_id: 'b' });
  });

  it('requires the target even when only one of two configured worlds is online', async () => {
    const { catalog } = await setup(fixture('a'), fixture('b', { offline: true }));
    await expect(catalog.call('get_actor_details', { actorId: 'same-id' })).rejects.toMatchObject({
      code: 'ambiguous_target',
    });
    expect(
      catalog.list().find((tool) => tool.name === 'get_actor_details')?.inputSchema.required,
    ).toContain('target_id');
  });

  it('keeps exact package IDs in the operation index and scopes calls to the target', async () => {
    const a = fixture('a', { module: true });
    const b = fixture('b');
    const { catalog } = await setup(a, b);
    const tools = catalog.list();
    expect(tools.some((tool) => tool.name === 'module_item-piles_get_items')).toBe(false);
    expect(tools.find((tool) => tool.name === 'read_operation')?.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
    });
    const index = await catalog.call('list_operations', {
      target_id: 'a',
      operation: 'module_item-piles_get_items',
    });
    expect(index.structuredContent).toMatchObject({
      target_id: 'a',
      operations: [
        {
          name: 'module_item-piles_get_items',
          kind: 'module',
          id: 'item-piles',
          operation: 'get_items',
          available: true,
          inputSchema: a.tool.inputSchema,
        },
      ],
    });
    const result = await catalog.call('read_operation', {
      target_id: 'a',
      operation: 'module_item-piles_get_items',
      arguments: { actor_uuid: 'Actor.same' },
    });
    expect(result.structuredContent).toMatchObject({ target_id: 'a', result: [{ name: 'a' }] });
    const unsupported = await catalog.call('read_operation', {
      target_id: 'b',
      operation: 'module_item-piles_get_items',
      arguments: { actor_uuid: 'Actor.same' },
    });
    expect(unsupported.isError).toBe(true);
    expect(unsupported.structuredContent).toBeUndefined();
    expect(b.integrations.call).not.toHaveBeenCalled();
    await expect(
      catalog.call('module_item-piles_get_items', {
        target_id: 'a',
        actor_uuid: 'Actor.same',
      }),
    ).rejects.toMatchObject({ code: ErrorCode.MethodNotFound });
  });

  it('keeps the read dispatcher listed if another target still provides operations', async () => {
    const a = fixture('a', { module: true });
    const b = fixture('b', { module: true });
    const { catalog } = await setup(a, b);
    a.drop();
    expect(catalog.list().some((tool) => tool.name === 'read_operation')).toBe(true);
    expect(
      (
        await catalog.call('read_operation', {
          target_id: 'b',
          operation: 'module_item-piles_get_items',
          arguments: { actor_uuid: 'Actor.same' },
        })
      ).isError,
    ).not.toBe(true);
    expect(
      (
        await catalog.call('read_operation', {
          target_id: 'a',
          operation: 'module_item-piles_get_items',
          arguments: { actor_uuid: 'Actor.same' },
        })
      ).isError,
    ).toBe(true);
    expect(a.integrations.call).not.toHaveBeenCalled();
  });

  it('uses each target schema even when the same operation and $id differ between generations', async () => {
    const a = fixture('a', { module: true });
    const b = fixture('b', { module: true, inputType: 'number', outputType: 'object' });
    const { catalog } = await setup(a, b);
    expect(catalog.list().some((tool) => tool.name === 'read_operation')).toBe(true);
    for (const [target_id, actor_uuid] of [
      ['a', 'Actor.same'],
      ['b', 42],
    ] as const) {
      expect(
        (
          await catalog.call('read_operation', {
            target_id,
            operation: 'module_item-piles_get_items',
            arguments: { actor_uuid },
          })
        ).isError,
      ).not.toBe(true);
    }
    await expect(
      catalog.call('read_operation', {
        target_id: 'b',
        operation: 'module_item-piles_get_items',
        arguments: { actor_uuid: 'Actor.same' },
      }),
    ).rejects.toThrow('Invalid arguments');
    expect(a.integrations.call).toHaveBeenCalledTimes(1);
    expect(b.integrations.call).toHaveBeenCalledTimes(1);
    const index = await catalog.call('list_operations', { target_id: 'b', operation: b.tool.name });
    expect(index.structuredContent).toMatchObject({
      operations: [
        {
          inputSchema: { properties: { actor_uuid: { type: 'number' } } },
          outputSchema: { properties: { result: { type: 'object' } } },
        },
      ],
    });
  });

  it('bounds tools/list independently of operation count and paginates the target index', async () => {
    const a = fixture('a', { module: true });
    const { catalog } = await setup(a);
    const initialCount = catalog.list().length;
    a.integrations.getTools = () =>
      Array.from({ length: 120 }, (_, index) => ({
        ...a.tool,
        name: `module_item-piles_read_${index}`,
        operation: `read_${index}`,
      }));
    expect(catalog.list()).toHaveLength(initialCount);
    const index = await catalog.call('list_operations', { limit: 100 });
    expect(index.structuredContent).toMatchObject({ total: 120, offset: 0, next_offset: 100 });
    expect(index.structuredContent?.operations).toHaveLength(100);
    const last = await catalog.call('list_operations', { offset: 100, limit: 100 });
    expect(last.structuredContent?.operations).toHaveLength(20);
    await expect(catalog.call('list_operations', { limit: 101 })).rejects.toThrow(
      'Invalid arguments',
    );
    expect(index.structuredContent?.operations).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ inputSchema: expect.anything() })]),
    );
  });

  it('reports unavailable operations and never disguises an adapter write as a read', async () => {
    const a = fixture('a', { module: true, write: true, readOnly: false });
    a.integrations.list = () => [
      {
        kind: 'module',
        id: 'unavailable-module',
        adapterVersion: '1',
        state: 'not-ready',
        operations: [
          {
            name: 'module_unavailable-module_read',
            available: false,
            reason: 'Missing runtime API',
          },
        ],
      },
    ];
    const { catalog } = await setup(a);
    expect(catalog.list().some((tool) => tool.name === 'read_operation')).toBe(false);
    const index = await catalog.call('list_operations', {});
    expect(text(index)).toContain('Missing runtime API');
    expect(text(index)).toContain('Socket.IO modifyDocument');
    const rejected = await catalog.call('read_operation', {
      operation: a.tool.name,
      arguments: { actor_uuid: 'Actor.same' },
    });
    expect(rejected.isError).toBe(true);
    expect(a.integrations.call).not.toHaveBeenCalled();
  });

  it('requires an explicit named-read registration and the target runtime capabilities', async () => {
    const a = fixture('a', { module: true });
    const { catalog } = await setup(a);
    delete a.tool.execution;
    expect(catalog.list().some((tool) => tool.name === 'read_operation')).toBe(false);
    a.tool.execution = 'named-read';
    Reflect.set(a.provider, 'capabilities', new Set(['core.read']));
    expect(catalog.list().some((tool) => tool.name === 'read_operation')).toBe(false);
    const rejected = await catalog.call('read_operation', {
      operation: a.tool.name,
      arguments: { actor_uuid: 'Actor.same' },
    });
    expect(rejected.isError).toBe(true);
    expect(a.integrations.call).not.toHaveBeenCalled();
  });

  it('never lets an integration override a core name or provider narrowing gate', async () => {
    const a = fixture('a', { module: true });
    a.tool.name = 'get_actor_details';
    Reflect.set(a.provider, 'supportsTool', (name: string) => name !== 'get_actor_details');
    const { catalog } = await setup(a);
    expect(catalog.list().some((tool) => tool.name === 'get_actor_details')).toBe(false);
    const result = await catalog.call('get_actor_details', { actorId: 'same-id' });
    expect(result.isError).toBe(true);
    expect(a.provider.getActor).not.toHaveBeenCalled();
    expect(a.integrations.call).not.toHaveBeenCalled();
  });

  it('does not inherit core authorization for an adapter operation with a colliding name', async () => {
    const a = fixture('a', { module: true });
    a.tool.name = 'get_actor_details';
    const { catalog } = await setup(a);
    expect(catalog.list().some((tool) => tool.name === 'get_actor_details')).toBe(true);
    expect(catalog.list().some((tool) => tool.name === 'read_operation')).toBe(false);
    const result = await catalog.call('read_operation', {
      operation: 'get_actor_details',
      arguments: { actor_uuid: 'Actor.same' },
    });
    expect(result.isError).toBe(true);
    expect(a.integrations.call).not.toHaveBeenCalled();
  });

  it('narrows resources as well as tools when a provider cannot serve that read', async () => {
    const a = fixture('a');
    Reflect.set(a.provider, 'supportsTool', (name: string) => name !== 'get_scene_info');
    const { catalog } = await setup(a);
    expect(
      catalog.listResources().some((resource) => resource.uri.endsWith('scenes/current')),
    ).toBe(false);
    await expect(catalog.readResource('foundry://scenes/current')).rejects.toThrow('unsupported');
  });

  it('redacts configured credentials from status, operation reasons and execution errors', async () => {
    const a = fixture('a', { module: true });
    const secret = 'fixture/private-api-key';
    if (a.target.provider.kind !== 'socketio') {
      throw new Error('Expected native fixture');
    }
    a.target.provider.restApiKey = secret;
    a.integrations.list = () => [
      {
        kind: 'module',
        id: 'blocked-module',
        adapterVersion: '1',
        state: 'error',
        reason: `Rejected ${secret}`,
        operations: [
          {
            name: 'module_blocked-module_read',
            available: false,
            reason: `Probe rejected ${encodeURIComponent(secret)}`,
          },
        ],
      },
    ];
    const { catalog } = await setup(a);
    for (const name of ['get_target_status', 'list_modules', 'list_operations']) {
      const result = await catalog.call(name, {});
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain(secret);
      expect(serialized).not.toContain(encodeURIComponent(secret));
      expect(serialized).toContain('[redacted]');
    }
    vi.mocked(a.integrations.call).mockRejectedValue(
      new ProviderError(`rejected_${secret}`, `Rejected ${secret}`),
    );
    const result = await catalog.call('read_operation', {
      operation: a.tool.name,
      arguments: { actor_uuid: 'Actor.same' },
    });
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(text(result)).toContain('[redacted]');
  });

  it('redacts typed MCP diagnostics without changing successful operation payloads', async () => {
    const a = fixture('a', { module: true });
    const secret = 'fixture-api-key';
    if (a.target.provider.kind !== 'socketio') {
      throw new Error('Expected native fixture');
    }
    a.target.provider.restApiKey = secret;
    const { catalog } = await setup(a);
    const error = new McpError(ErrorCode.InvalidParams, `Rejected ${secret}`, {
      upstream: { authorization: secret },
    });
    vi.mocked(a.integrations.call)
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce({ text: secret });
    const args = { operation: a.tool.name, arguments: { actor_uuid: 'Actor.same' } };
    try {
      await catalog.call('read_operation', args);
      throw new Error('Expected typed error');
    } catch (caught) {
      expect(caught).toBeInstanceOf(McpError);
      expect(caught).toMatchObject({ code: ErrorCode.InvalidParams });
      expect(String(caught)).not.toContain(secret);
      expect(JSON.stringify(caught)).not.toContain(secret);
    }
    const success = await catalog.call('read_operation', args);
    expect(success.structuredContent?.result).toEqual({ text: secret });
    Reflect.set(a.provider, 'searchActors', vi.fn().mockRejectedValue(error));
    await expect(catalog.readResource('foundry://actors')).rejects.toMatchObject({
      code: ErrorCode.InvalidParams,
      data: { upstream: { authorization: '[redacted]' } },
    });
  });

  it.each(['external', 'socketio'] as const)(
    'redacts successful %s diagnostics while preserving game data and provenance',
    async (kind) => {
      const a = fixture('a', { dual: true, module: true });
      const secret = 'fixture/private-key"tail';
      if (kind === 'external') {
        a.target.provider = {
          kind,
          id: 'diagnostic-fixture',
          modulePath: '/unused-fixture.mjs',
          options: { apiKey: secret },
        };
        Reflect.set(a.provider, 'kind', kind);
        Reflect.set(
          a.provider,
          'capabilities',
          new Set([
            'core.read',
            'core.cache',
            'diagnostics.read',
            'runtime.execute',
            'runtime.named',
          ]),
        );
      } else if (a.target.provider.kind === 'socketio') {
        a.target.provider.restApiKey = secret;
      }
      a.provider.getTransportMode = () => (kind === 'external' ? 'rest' : 'dual');
      a.provider.getConnectionReport = () => ({
        mode: kind === 'external' ? 'rest' : 'dual',
        socket: { used: kind === 'socketio', connected: kind === 'socketio' },
        rest: {
          configured: true,
          reachable: true,
          state: 'rejected',
          lastError: `Rejected ${secret}; encoded ${encodeURIComponent(secret)}`,
        },
      });
      a.provider.inspect = async () => ({
        world: { id: secret, title: 'World' },
        system: { id: 'dnd5e', version: 'fixture' },
        foundryVersion: '14',
        modules: [],
        ready: true,
      });
      a.provider.getWorldInfo = vi.fn().mockResolvedValue({
        id: secret,
        title: 'World',
        system: 'dnd5e',
        coreVersion: '14',
      });
      vi.mocked(a.provider.getActor).mockResolvedValue({
        _id: 'actor',
        name: `Actor ${secret}`,
        type: 'character',
      });
      a.provider.getScenes = () => [{ _id: 'scene', name: secret, active: true }];
      vi.mocked(a.integrations.call).mockResolvedValue({ text: secret });
      const manager = new FoundrySessionManager([a.target], {
        providerFactory: () => a.provider,
        integrationFactory: () => a.integrations,
        monitorIntervalMs: 0,
      });
      managers.push(manager);
      await manager.start();
      const catalog = new ToolCatalog(manager);
      const diagnostics = manager.resolve().diagnosticsClient;
      vi.spyOn(diagnostics, 'getSystemHealth').mockResolvedValue({
        timestamp: '2026-01-01T00:00:00.000Z',
        server: { foundryVersion: '14', systemVersion: `Diagnostic ${secret}`, worldId: 'world' },
        users: { total: 1, active: 1, gm: 1 },
        modules: { total: 0, active: 0 },
        performance: { connectedClients: 1 },
        logs: { bufferSize: 0, recentErrors: 0, recentWarnings: 0, errorRate: 0 },
        status: 'healthy',
      });
      const logs = [
        {
          timestamp: '2026-01-01T00:00:00.000Z',
          level: 'error' as const,
          source: 'api' as const,
          message: `Rejected ${secret}`,
        },
      ];
      vi.spyOn(diagnostics, 'getRecentLogs').mockResolvedValue({ logs, total: 1 });
      vi.spyOn(diagnostics, 'searchLogs').mockResolvedValue({
        logs,
        matches: 1,
        pattern: 'Rejected',
        searchTimeframe: 'all',
      });

      for (const name of [
        'get_health_status',
        'get_system_health',
        'get_recent_logs',
        'search_logs',
      ]) {
        const result = await catalog.call(
          name,
          name === 'search_logs' ? { query: 'Rejected' } : {},
        );
        expect(result.isError).toBeUndefined();
        expect(text(result)).toContain('[redacted]');
        expect(text(result)).not.toContain(secret);
        expect(text(result)).not.toContain(encodeURIComponent(secret));
        expect(result._meta).toEqual({ target_id: 'a', world_id: secret, session_generation: 1 });
      }
      for (const uri of [
        'foundry://system/diagnostics',
        'foundry://targets/a/system/diagnostics',
      ]) {
        const result = await catalog.readResource(uri);
        expect(JSON.parse(result.contents[0]?.text ?? '{}').systemHealth.server.systemVersion).toBe(
          'Diagnostic [redacted]',
        );
        expect(result.contents[0]?.uri).toBe(uri);
        expect(result._meta).toEqual({ target_id: 'a', world_id: secret, session_generation: 1 });
      }

      expect(text(await catalog.call('get_actor_details', { actorId: 'actor' }))).toContain(secret);
      const scenes = await catalog.readResource('foundry://scenes');
      expect(JSON.parse(scenes.contents[0]?.text ?? '{}').scenes[0].name).toBe(secret);
      const operation = await catalog.call('read_operation', {
        operation: a.tool.name,
        arguments: { actor_uuid: 'Actor.same' },
      });
      expect(operation.structuredContent?.result).toEqual({ text: secret });
    },
  );

  it('qualifies resources and refuses ambiguous legacy aliases', async () => {
    const { catalog } = await setup(fixture('a'), fixture('b'));
    expect(
      catalog.listResources().some((resource) => resource.uri === 'foundry://targets/a/scenes'),
    ).toBe(true);
    const resource = await catalog.readResource('foundry://targets/b/scenes');
    expect(resource.contents[0]?.uri).toBe('foundry://targets/b/scenes');
    expect(resource.contents[0]?.text).toContain('"name": "b"');
    expect(resource._meta).toMatchObject({ target_id: 'b' });
    await expect(catalog.readResource('foundry://scenes')).rejects.toMatchObject({
      code: 'ambiguous_target',
    });
  });

  it('rejects unknown arguments before dispatching to an integration', async () => {
    const a = fixture('a', { module: true });
    const { catalog } = await setup(a);
    await expect(
      catalog.call('read_operation', {
        operation: 'module_item-piles_get_items',
        arguments: { actor_uuid: 'Actor.same', script: 'untrusted' },
      }),
    ).rejects.toThrow('Invalid arguments');
    expect(a.integrations.call).not.toHaveBeenCalled();
  });

  it('applies per-target writes and preserves unknown outcomes through core wrappers', async () => {
    const a = fixture('a', { write: true });
    const b = fixture('b');
    vi.mocked(a.provider.deleteActorItem).mockRejectedValue(
      new ProviderError('outcome_unknown', 'Response lost after dispatch'),
    );
    const { catalog } = await setup(a, b);
    const args = { actorId: 'abcdefABCDEF0123', itemId: '0123456789abcdef' };
    const blocked = await catalog.call('delete_actor_item', { ...args, target_id: 'b' });
    expect(text(blocked)).toContain('writes_disabled');
    expect(b.provider.deleteActorItem).not.toHaveBeenCalled();
    const unknown = await catalog.call('delete_actor_item', { ...args, target_id: 'a' });
    expect(text(unknown)).toContain('outcome_unknown');
    expect(a.provider.deleteActorItem).toHaveBeenCalledTimes(1);
  });

  it('refreshes stale data before a core read and never retries a write', async () => {
    const a = fixture('a', { stale: true });
    const { catalog } = await setup(a);
    await catalog.call('get_actor_details', { actorId: 'same' });
    expect(a.provider.refreshWorldData).toHaveBeenCalledTimes(1);
    expect(a.provider.getActor).toHaveBeenCalledTimes(1);
  });
});
