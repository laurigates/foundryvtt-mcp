import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompositeProvider } from '../composite.js';
import { createProvider } from '../factory.js';
import { projectActor, projectItem, validateSystemPatch } from '../projections.js';
import { RestApiProvider } from '../rest-api.js';
import { SocketIOProvider } from '../socketio.js';

const snapshot = () => ({
  userId: 'user-a',
  world: { id: 'world-a', title: 'A' },
  system: { id: 'dnd5e', version: 'test' },
  release: { version: 'test' },
  modules: [{ id: 'item-piles', title: 'Item Piles', version: 'test', active: true }],
  actors: [],
  items: [],
  scenes: [],
  journal: [],
  messages: [],
  combats: [],
  users: [],
  activeUsers: [],
  macros: [],
  playlists: [],
  tables: [],
  folders: [],
  cards: [],
  packs: [],
  settings: [],
  demoMode: false,
});
const envelope = () => ({ snapshot: snapshot(), origin: 'https://foundry.example', ready: true });
const successful = <T>(result: T) => ({
  success: true,
  result,
  identity: { worldId: 'world-a', origin: 'https://foundry.example' },
});
const servers: Server[] = [];
async function relay(
  handler: (
    body: Record<string, unknown>,
    respond: (body: unknown, status?: number) => void,
  ) => void,
) {
  const requests: Array<Record<string, unknown>> = [];
  const server = createServer((req, res) => {
    let content = '';
    req.on('data', (chunk) => {
      content += chunk;
    });
    req.on('end', () => {
      const body = JSON.parse(content) as Record<string, unknown>;
      requests.push(body);
      handler(body, (value, status = 200) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(value));
      });
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('No listen address');
  }
  return { url: `http://127.0.0.1:${address.port}`, requests };
}
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
});

describe('Named-only provider boundary', () => {
  const named = (endpoint: { url: string }, extra: Record<string, unknown> = {}) =>
    new RestApiProvider({
      kind: 'rest-api',
      contract: 'foundry-mcp-named-v1',
      runtimePath: '/named',
      relayUrl: endpoint.url,
      clientId: 'paired-a',
      apiKey: 'test-key',
      operations: ['module.item-piles.13.get_items', 'module.item-piles.13.get_items#probe'],
      ...extra,
    });

  it('hydrates a declared snapshot and sends operation names with data only', async () => {
    const endpoint = await relay((body, respond) =>
      respond(successful(body.operation === 'core.snapshot' ? envelope() : body.args)),
    );
    const provider = named(endpoint);
    await provider.connect();
    expect((await provider.inspect()).modules[0]?.id).toBe('item-piles');
    expect(provider.hasWorldData()).toBe(true);
    const value = "'); throw new Error('injected'); //";
    await expect(
      provider.execute('module.item-piles.13.get_items', { value }, { readOnly: true }),
    ).resolves.toEqual({ value });
    expect(endpoint.requests).toEqual([
      { clientId: 'paired-a', operation: 'core.snapshot', args: {}, write: false },
      {
        clientId: 'paired-a',
        operation: 'module.item-piles.13.get_items',
        args: { value },
        write: false,
      },
    ]);
    expect(provider.capabilities.has('core.write')).toBe(false);
    await provider.disconnect();
    expect(provider.getWorldData()).toBeNull();
  });

  it('rejects an unexpected world before exposing a connected session', async () => {
    const endpoint = await relay((_body, respond) => respond(successful(envelope())));
    const provider = named(endpoint, { expectedWorldId: 'wrong-world' });
    await expect(provider.connect()).rejects.toMatchObject({ code: 'identity_mismatch' });
    expect(provider.isConnected()).toBe(false);
    expect(provider.getWorldData()).toBeNull();
  });

  it('rejects every REST write and unregistered operation before dispatch', async () => {
    const endpoint = await relay((_body, respond) => respond(successful(envelope())));
    const provider = named(endpoint);
    await provider.connect();
    for (const operation of [
      'core.modify_document',
      'return game.actors.contents;',
      'unknown.operation',
    ]) {
      await expect(provider.execute(operation, {}, { readOnly: true })).rejects.toMatchObject({
        code: 'unsupported_operation',
      });
    }
    await expect(
      provider.execute('module.item-piles.13.get_items', {}, { readOnly: false }),
    ).rejects.toMatchObject({ code: 'unsupported_operation' });
    await expect(
      provider.deleteActorItem('abcdefghijklmnop', 'ponmlkjihgfedcba'),
    ).rejects.toMatchObject({ code: 'unsupported_operation' });
    expect(endpoint.requests).toHaveLength(1);
  });

  it('requires an explicitly implemented contract and rejects old script configuration', () => {
    expect(() => named({ url: 'http://relay.test' }, { contract: undefined })).toThrow(/explicit/);
    expect(() => named({ url: 'http://relay.test' }, { runtimeMode: 'execute-js' })).toThrow(
      /Script execution/,
    );
    expect(() => named({ url: 'http://relay.test' }, { executeJsPath: '/execute-js' })).toThrow(
      /Script execution/,
    );
    expect(() => named({ url: 'http://relay.test' }, { runtimePath: '//other.test/path' })).toThrow(
      /explicit absolute path/,
    );
    expect(() =>
      named({ url: 'http://relay.test' }, { operations: ['core.modify_document'] }),
    ).toThrow(/writes use Socket.IO/);
    expect(() => named({ url: 'https://user:password@relay.test' })).toThrow(/credentials/);
    expect(named({ url: 'https://relay.test' }).supportsTool('roll_dice')).toBe(false);
    expect(
      named({ url: 'https://relay.test' }, { operations: ['core.roll_dice'] }).supportsTool(
        'roll_dice',
      ),
    ).toBe(true);
  });

  it('validates the result envelope and keeps confirmed rejections distinct from transport loss', async () => {
    let count = 0;
    const endpoint = await relay((_body, respond) =>
      respond(++count === 1 ? successful(envelope()) : { success: false, error: 'Denied' }),
    );
    const provider = named(endpoint);
    await provider.connect();
    await expect(
      provider.execute('module.item-piles.13.get_items', {}, { readOnly: true }),
    ).rejects.toMatchObject({ code: 'execution_rejected' });
    expect(provider.isConnected()).toBe(true);
    expect(endpoint.requests).toHaveLength(2);
  });

  it('never retries a timed-out HTTP operation', async () => {
    const endpoint = await relay((body, respond) => {
      if (body.operation === 'core.snapshot') {
        respond(successful(envelope()));
      }
    });
    const provider = named(endpoint, { timeout: 30 });
    await provider.connect();
    await expect(
      provider.execute('module.item-piles.13.get_items', {}, { readOnly: true }),
    ).rejects.toMatchObject({ code: 'target_offline' });
    expect(endpoint.requests).toHaveLength(2);
    expect(provider.isConnected()).toBe(false);
  });

  it('invalidates identity when an answer belongs to another world', async () => {
    const endpoint = await relay((body, respond) =>
      respond(
        body.operation === 'core.snapshot'
          ? successful(envelope())
          : {
              success: true,
              result: [],
              identity: { worldId: 'world-b', origin: 'https://foundry.example' },
            },
      ),
    );
    const provider = named(endpoint);
    await provider.connect();
    const generation = provider.getGeneration();
    await expect(
      provider.execute('module.item-piles.13.get_items', {}, { readOnly: true }),
    ).rejects.toMatchObject({ code: 'identity_mismatch' });
    expect(provider.getGeneration()).toBe(generation + 1);
    expect(provider.isConnected()).toBe(false);
    await expect(provider.inspect()).rejects.toMatchObject({ code: 'target_offline' });
  });

  it('withholds successful results that omit their world identity', async () => {
    const endpoint = await relay((body, respond) =>
      respond(
        body.operation === 'core.snapshot'
          ? successful(envelope())
          : { success: true, result: ['unbound-world-data'] },
      ),
    );
    const provider = named(endpoint);
    await provider.connect();
    const generation = provider.getGeneration();
    await expect(
      provider.execute('module.item-piles.13.get_items', {}, { readOnly: true }),
    ).rejects.toMatchObject({ code: 'invalid_response' });
    expect(provider.isConnected()).toBe(false);
    expect(provider.getGeneration()).toBeGreaterThan(generation);
  });

  it.each(['omitted', 'world', 'origin'])(
    'rejects a snapshot with %s identity evidence before caching it',
    async (problem) => {
      const body = successful(envelope());
      if (problem === 'world') {
        body.result.snapshot.world.id = 'world-b';
      } else if (problem === 'origin') {
        body.result.origin = 'https://different.example';
      }
      const endpoint = await relay((_request, respond) => {
        const reply: Record<string, unknown> = { ...body };
        if (problem === 'omitted') {
          delete reply.identity;
        }
        respond(reply);
      });
      const provider = named(endpoint);
      await expect(provider.connect()).rejects.toMatchObject({
        code: problem === 'omitted' ? 'invalid_response' : 'identity_mismatch',
      });
      expect(provider.isConnected()).toBe(false);
      expect(provider.hasWorldData()).toBe(false);
    },
  );

  it('does not infer runtime execution capability from a Socket.IO connection', async () => {
    const provider = new SocketIOProvider({ kind: 'socketio', baseUrl: 'http://localhost:30000' });
    expect(provider.capabilities.has('runtime.execute')).toBe(false);
    await expect(provider.execute('return 1;', {}, { readOnly: true })).rejects.toMatchObject({
      code: 'unsupported_operation',
    });
  });

  it('selects the historical REST contract explicitly', () => {
    const provider = createProvider({
      kind: 'legacy-rest',
      baseUrl: 'http://localhost:30000',
      apiKey: 'test',
    });
    expect(provider.kind).toBe('legacy-rest');
    expect(provider.capabilities.has('diagnostics.read')).toBe(true);
    expect(provider.capabilities.has('runtime.execute')).toBe(false);
  });

  it('rejects composition of clients from different worlds', async () => {
    const endpoint = await relay((_body, respond) => respond(successful(envelope())));
    vi.spyOn(SocketIOProvider.prototype, 'connect').mockResolvedValue();
    vi.spyOn(SocketIOProvider.prototype, 'disconnect').mockResolvedValue();
    vi.spyOn(SocketIOProvider.prototype, 'inspect').mockResolvedValue({
      world: { id: 'world-b', title: 'B' },
      system: { id: 'dnd5e', version: 'test' },
      foundryVersion: 'test',
      modules: [],
      ready: true,
      origin: 'https://foundry.example',
    });
    const provider = new CompositeProvider({
      kind: 'composite',
      core: { kind: 'socketio', baseUrl: 'https://foundry.example' },
      execution: {
        kind: 'rest-api',
        contract: 'foundry-mcp-named-v1',
        runtimePath: '/named',
        relayUrl: endpoint.url,
        apiKey: 'test-key',
        clientId: 'paired-a',
      },
    });
    await expect(provider.connect()).rejects.toMatchObject({ code: 'identity_mismatch' });
  });

  it.each([
    ['13.350', '14.370', false],
    ['14.370', '13.350', false],
    ['14.370', '15.400', false],
    ['14', '14.370', true],
    ['14.370', '14', true],
    ['14.370', '14.371', true],
    ['unknown', '14.370', true],
    ['14.370', 'unknown', true],
    ['unknown', 'unknown', true],
  ])(
    'checks composite generation identity for core %s and relay %s',
    async (coreVersion, runtimeVersion, compatible) => {
      const identity = {
        world: { id: 'world-a', title: 'A' },
        system: { id: 'dnd5e', version: 'test' },
        modules: [],
        ready: true,
        origin: 'https://foundry.example',
      };
      vi.spyOn(SocketIOProvider.prototype, 'inspect').mockResolvedValue({
        ...identity,
        foundryVersion: coreVersion,
      });
      vi.spyOn(RestApiProvider.prototype, 'inspect').mockResolvedValue({
        ...identity,
        foundryVersion: runtimeVersion,
      });
      const provider = new CompositeProvider({
        kind: 'composite',
        core: { kind: 'socketio', baseUrl: 'https://foundry.example' },
        execution: {
          kind: 'rest-api',
          contract: 'foundry-mcp-named-v1',
          runtimePath: '/named',
          relayUrl: 'http://localhost:30001',
          apiKey: 'test-key',
          clientId: 'paired-a',
        },
      });
      if (compatible) {
        await expect(provider.inspect()).resolves.toMatchObject({ foundryVersion: runtimeVersion });
      } else {
        await expect(provider.inspect()).rejects.toMatchObject({ code: 'identity_mismatch' });
      }
    },
  );

  it('discards a native snapshot that arrives after disconnect', async () => {
    const provider = new SocketIOProvider({ kind: 'socketio', baseUrl: 'http://localhost:30000' });
    let response: ((data: unknown) => void) | undefined;
    const socket = {
      connected: true,
      once: vi.fn(),
      off: vi.fn(),
      emit: vi.fn((event: string, callback: (data: unknown) => void) => {
        if (event === 'world') {
          response = callback;
        }
      }),
      disconnect: vi.fn(),
    };
    Reflect.set(provider, 'socket', socket);
    const refresh = provider.refreshWorldData();
    expect(socket.emit).toHaveBeenCalledWith('world', expect.any(Function));
    expect(response).toBeTypeOf('function');
    const rejected = expect(refresh).rejects.toMatchObject({ code: 'session_changed' });
    await provider.disconnect();
    await rejected;
    response?.(snapshot());
    expect(provider.getWorldData()).toBeNull();
    expect(socket.once).not.toHaveBeenCalled();
  });

  it('marks an interrupted native mutation as unknown and never resends it', async () => {
    const provider = new SocketIOProvider({
      kind: 'socketio',
      baseUrl: 'http://localhost:30000',
      writeEnabled: true,
    });
    const socket = { connected: true, off: vi.fn(), emit: vi.fn(), disconnect: vi.fn() };
    Reflect.set(provider, 'socket', socket);
    const write = provider.deleteActorItem('abcdefghijklmnop', 'ponmlkjihgfedcba');
    const rejected = expect(write).rejects.toMatchObject({ code: 'outcome_unknown' });
    await provider.disconnect();
    await rejected;
    expect(socket.emit).toHaveBeenCalledTimes(1);
  });

  it('invalidates the native snapshot when an acknowledgement times out on a live socket', async () => {
    const provider = new SocketIOProvider({
      kind: 'socketio',
      baseUrl: 'http://localhost:30000',
      writeEnabled: true,
      timeout: 20,
    });
    const socket = { connected: true, off: vi.fn(), emit: vi.fn(), disconnect: vi.fn() };
    Reflect.set(provider, 'socket', socket);
    Reflect.set(provider, '_isConnected', true);
    Reflect.set(provider, 'worldData', snapshot());
    expect(provider.isWorldDataStale()).toBe(false);
    await expect(
      provider.deleteActorItem('abcdefghijklmnop', 'ponmlkjihgfedcba'),
    ).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(provider.isConnected()).toBe(true);
    expect(provider.isWorldDataStale()).toBe(true);
    expect(socket.emit).toHaveBeenCalledTimes(1);
    await provider.disconnect();
  });

  it('reports staleness from either side of a composed provider', () => {
    const runtimeStale = vi
      .spyOn(RestApiProvider.prototype, 'isWorldDataStale')
      .mockReturnValue(false);
    const provider = new CompositeProvider({
      kind: 'composite',
      core: { kind: 'socketio', baseUrl: 'https://foundry.example' },
      execution: {
        kind: 'rest-api',
        contract: 'foundry-mcp-named-v1',
        runtimePath: '/named',
        relayUrl: 'http://localhost:30001',
        apiKey: 'test-key',
        clientId: 'paired-a',
      },
    });
    expect(provider.isWorldDataStale()).toBe(false);
    runtimeStale.mockReturnValue(true);
    expect(provider.isWorldDataStale()).toBe(true);
    runtimeStale.mockReturnValue(false);
    Reflect.set(provider, 'worldDataStale', true);
    expect(provider.isWorldDataStale()).toBe(true);
  });

  it('cannot cancel a native epoch change with a runtime epoch reset', () => {
    let coreGeneration = 4;
    let runtimeGeneration = 9;
    vi.spyOn(SocketIOProvider.prototype, 'getGeneration').mockImplementation(() => coreGeneration);
    vi.spyOn(RestApiProvider.prototype, 'getGeneration').mockImplementation(
      () => runtimeGeneration,
    );
    const provider = new CompositeProvider({
      kind: 'composite',
      core: { kind: 'socketio', baseUrl: 'https://foundry.example' },
      execution: {
        kind: 'rest-api',
        contract: 'foundry-mcp-named-v1',
        runtimePath: '/named',
        relayUrl: 'https://relay.example',
        apiKey: 'test-key',
        clientId: 'paired-a',
      },
    });
    const initial = provider.getGeneration();
    coreGeneration++;
    runtimeGeneration--;
    expect(provider.getGeneration()).toBe(initial + 1);
    expect(provider.getGeneration()).toBe(initial + 1);
    runtimeGeneration = 0;
    expect(provider.getGeneration()).toBe(initial + 2);
  });

  it('keeps raw HP without inventing rules for an unknown system', () => {
    const actor = {
      _id: 'actor',
      name: 'Hero',
      type: 'character',
      system: { attributes: { hp: { value: 10, max: 20 } } },
    };
    expect(projectActor(actor, 'unknown-system').hp).toEqual({ value: 10, max: 20 });
    expect(projectActor(actor, 'unknown-system').data).toEqual(actor.system);
    expect(projectActor(actor, 'dnd5e', '14.370').hp).toEqual({ value: 10, max: 20 });
    expect(() =>
      validateSystemPatch(
        { 'attributes.hp.value': 25 },
        projectActor(actor, 'unknown-system'),
        actor.system,
        'unknown-system',
      ),
    ).not.toThrow();
    expect(() =>
      validateSystemPatch(
        { 'attributes.hp.value': 25 },
        projectActor(actor, 'dnd5e', '14.370'),
        actor.system,
        'dnd5e',
        '14.370',
      ),
    ).toThrow(/exceeds max/);
  });

  it('selects projections by Foundry generation without borrowing another variant', () => {
    const actor = {
      _id: 'actor',
      name: 'Hero',
      type: 'character',
      system: { attributes: { hp: { value: 10, max: 20 } } },
    };
    const item = {
      _id: 'item',
      name: 'Sword',
      type: 'weapon',
      system: { description: { value: 'Description' }, rarity: 'rare' },
    };
    for (const version of ['13.350', '14.370']) {
      expect(projectActor(actor, 'dnd5e', version).hp).toEqual({ value: 10, max: 20 });
      expect(projectItem(item, 'dnd5e', version).rarity).toBe('rare');
    }
    for (const version of ['12.331', '15.400', 'unknown', undefined]) {
      const projected = projectActor(actor, 'dnd5e', version);
      expect(projected.hp).toEqual({ value: 10, max: 20 });
      expect(projected.data).toEqual(actor.system);
      expect(projectItem(item, 'dnd5e', version).rarity).toBeUndefined();
      expect(() =>
        validateSystemPatch(
          { 'attributes.hp.value': 25 },
          projected,
          actor.system,
          'dnd5e',
          version,
        ),
      ).not.toThrow();
      expect(() =>
        validateSystemPatch(
          { 'attributes.hp.value': Number.NaN },
          projected,
          actor.system,
          'dnd5e',
          version,
        ),
      ).toThrow(/finite scalar/);
    }
    // A cached descriptor for 13/14 must not change the decision for another target.
    expect(projectActor(actor, 'dnd5e', '13.350').hp).toEqual({ value: 10, max: 20 });
  });

  it.each([
    [{ generation: 14 }, '14', true],
    [{ generation: '13' }, '13', true],
    [{ version: '14.370', generation: 13 }, '14.370', true],
    [{ version: 'unknown', generation: 14 }, 'unknown', false],
    [{ generation: 15 }, '15', false],
    [{ generation: Number.NaN }, 'unknown', false],
  ])(
    'uses the same release identity for discovery and projections: %j',
    async (release, expected, projected) => {
      const provider = new SocketIOProvider({
        kind: 'socketio',
        baseUrl: 'https://foundry.example',
      });
      const actor = {
        _id: 'aaaaaaaaaaaaaaaa',
        name: 'Hero',
        type: 'character',
        system: { attributes: { hp: { value: 10, max: 20 } }, abilities: { str: { value: 18 } } },
      };
      Reflect.set(provider, 'worldData', { ...snapshot(), release, actors: [actor] });
      vi.spyOn(provider, 'isConnected').mockReturnValue(true);
      expect((await provider.getWorldInfo()).coreVersion).toBe(expected);
      expect((await provider.inspect()).foundryVersion).toBe(expected);
      const result = await provider.getActor(actor._id);
      expect(result.hp).toEqual({ value: 10, max: 20 });
      expect(result.abilities?.str?.mod).toBe(projected ? 4 : undefined);
    },
  );
});
