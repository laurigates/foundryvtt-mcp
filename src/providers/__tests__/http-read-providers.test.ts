import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { DiagnosticsClient } from '../../diagnostics/client.js';
import { routeToolRequest } from '../../tools/router.js';
import { DiagnosticSystem } from '../../utils/diagnostics.js';
import { LocalRestApiProvider } from '../local-rest-api.js';
import { ThreeHatsProvider } from '../threehats.js';

const servers: Server[] = [];
async function endpoint(handler: (url: URL, body: Record<string, unknown>) => unknown) {
  const requests: Array<{
    method: string;
    path: string;
    query: Record<string, string>;
    body: Record<string, unknown>;
    key: string | string[] | undefined;
  }> = [];
  const server = createServer((req, res) => {
    let text = '';
    req.on('data', (chunk) => {
      text += chunk;
    });
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const body = text ? JSON.parse(text) : {};
      requests.push({
        method: req.method ?? '',
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        body,
        key: req.headers['x-api-key'],
      });
      const result = handler(url, body);
      res.writeHead(result === undefined ? 404 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(result ?? { error: 'not found' }));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('No address');
  }
  return { url: `http://127.0.0.1:${address.port}`, requests };
}

afterEach(async () => {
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

const localWorld = (id = 'world-a') => ({
  id,
  title: 'Campaign',
  system: 'dnd5e',
  systemVersion: '5.0.0',
  coreVersion: '13.350',
  gameSystem: { id: 'dnd5e', version: '6.1.1' },
  foundryVersion: '14.370',
  modules: [{ id: 'item-piles', title: 'Item Piles', version: '3.3.4' }],
  session: { userId: 'gm-a' },
});

describe('actual local bridge contract', () => {
  it('dispatches core search and scene tools through the real routes with optional arguments absent', async () => {
    const service = await endpoint((url) => {
      if (url.pathname === '/api/world') {
        return { success: true, data: localWorld() };
      }
      if (url.pathname === '/api/actors') {
        return {
          success: true,
          data: [{ id: 'actorA', name: 'Fixture Hero', type: 'character' }],
          total: 1,
        };
      }
      if (url.pathname === '/api/items') {
        return {
          success: true,
          data: [{ id: 'itemA', name: 'Fixture Sword', type: 'weapon' }],
          total: 1,
        };
      }
      if (url.pathname === '/api/scenes/current') {
        return {
          success: true,
          data: {
            id: 'sceneA',
            name: 'Fixture Tavern',
            active: true,
            navigation: true,
            dimensions: { width: 1000, height: 800 },
          },
        };
      }
      return undefined;
    });
    const provider = new LocalRestApiProvider({
      kind: 'local-rest-api',
      baseUrl: service.url,
      apiKey: 'key',
    });
    await provider.connect();
    const diagnostics = new DiagnosticsClient(provider);
    const diagnosticSystem = new DiagnosticSystem(provider, { url: service.url });
    for (const [name, expected] of [
      ['search_actors', 'Fixture Hero'],
      ['search_items', 'Fixture Sword'],
      ['get_scene_info', 'Fixture Tavern'],
    ] as const) {
      expect(provider.supportsTool(name)).toBe(true);
      const result = await routeToolRequest(name, {}, provider, diagnostics, diagnosticSystem);
      expect(JSON.stringify(result)).toContain(expected);
    }
    await expect(
      provider.execute('actors.search', { query: 'Hero', type: undefined }, { readOnly: true }),
    ).resolves.toEqual([{ id: 'actorA', name: 'Fixture Hero', type: 'character' }]);
    expect(
      service.requests.filter((request) => request.path === '/api/actors').at(-1)?.query,
    ).toEqual({
      query: 'Hero',
    });
    const count = service.requests.length;
    await expect(
      provider.execute('actors.search', { source: undefined }, { readOnly: true }),
    ).rejects.toThrow(/Unexpected/);
    await expect(
      provider.execute('actors.search', { limit: 101 }, { readOnly: true }),
    ).rejects.toThrow(/1 to 100/);
    await expect(
      provider.execute('compendium.search', { spellLevel: 10 }, { readOnly: true }),
    ).rejects.toThrow(/0 to 9/);
    expect(service.requests).toHaveLength(count);
    await provider.disconnect();
  });

  it('uses the fixed actor route, actual runtime version and {success,data}', async () => {
    const service = await endpoint((url) => {
      if (url.pathname === '/api/world') {
        return { success: true, data: localWorld() };
      }
      if (url.pathname === '/api/actors/actorA') {
        return {
          success: true,
          data: {
            id: 'actorA',
            name: 'Hero',
            type: 'character',
            hp: { current: 0, max: 20 },
            ac: 15,
          },
        };
      }
      return undefined;
    });
    const provider = new LocalRestApiProvider({
      kind: 'local-rest-api',
      baseUrl: service.url,
      apiKey: 'local-key',
      expectedWorldId: 'world-a',
    });
    await provider.connect();
    expect(await provider.inspect()).toMatchObject({
      foundryVersion: '14.370',
      system: { version: '6.1.1' },
      modules: [{ active: true, version: '3.3.4' }],
    });
    expect((await provider.inspect()).origin).toBeUndefined();
    expect(await provider.getActor('actorA')).toMatchObject({
      _id: 'actorA',
      hp: { value: 0, max: 20 },
      ac: { value: 15 },
    });
    expect(
      service.requests.every(
        (request) =>
          request.method === 'GET' &&
          request.path.startsWith('/api/') &&
          request.key === 'local-key',
      ),
    ).toBe(true);
    expect(provider.hasWorldData()).toBe(false);
    expect(provider.capabilities.has('core.write')).toBe(false);
    expect(provider.supportsOperation('module.item-piles.14.get_items')).toBe(false);
    await provider.disconnect();
  });

  it('refuses unknown operations, source, writes and route arguments without I/O', async () => {
    const service = await endpoint(() => ({ success: true, data: localWorld() }));
    const provider = new LocalRestApiProvider({
      kind: 'local-rest-api',
      baseUrl: service.url,
      apiKey: 'key',
    });
    await provider.connect();
    const count = service.requests.length;
    for (const operation of [
      'return game.world;',
      'core.modify_document',
      'module.item-piles.14.get_items',
    ]) {
      await expect(provider.execute(operation, {}, { readOnly: true })).rejects.toMatchObject({
        code: 'unsupported_operation',
      });
    }
    await expect(
      provider.execute('world.info', { script: 'return 1' }, { readOnly: true }),
    ).rejects.toThrow(/Unexpected/);
    await expect(provider.execute('world.info', {}, { readOnly: false })).rejects.toMatchObject({
      code: 'unsupported_operation',
    });
    await expect(
      provider.deleteActorItem('abcdefghijklmnop', 'ponmlkjihgfedcba'),
    ).rejects.toMatchObject({ code: 'unsupported_operation' });
    expect(service.requests).toHaveLength(count);
  });

  it.each([
    ['actors.get', '.'],
    ['actors.get', '..'],
    ['items.get', '.'],
    ['items.get', '..'],
    ['scenes.get', '.'],
    ['scenes.get', '..'],
  ])('rejects the path segment %s / %s before any HTTP request', async (operation, id) => {
    const service = await endpoint(() => ({ success: true, data: localWorld() }));
    const provider = new LocalRestApiProvider({
      kind: 'local-rest-api',
      baseUrl: service.url,
      apiKey: 'key',
    });
    await provider.connect();
    const count = service.requests.length;
    try {
      await expect(provider.execute(operation, { id }, { readOnly: true })).rejects.toThrow(
        /document identifier/,
      );
      expect(service.requests).toHaveLength(count);
    } finally {
      await provider.disconnect();
    }
  });

  it('never invents origin evidence from a configured pin or the bridge URL', async () => {
    const service = await endpoint(() => ({ success: true, data: localWorld() }));
    const provider = new LocalRestApiProvider({
      kind: 'local-rest-api',
      baseUrl: service.url,
      apiKey: 'key',
      expectedOrigin: 'https://foundry.test',
    });
    await expect(provider.connect()).rejects.toMatchObject({ code: 'identity_mismatch' });
    expect(provider.isConnected()).toBe(false);
  });

  it('rejects the former {success,result} envelope instead of accepting another service', async () => {
    const service = await endpoint(() => ({ success: true, result: localWorld() }));
    const provider = new LocalRestApiProvider({
      kind: 'local-rest-api',
      baseUrl: service.url,
      apiKey: 'key',
    });
    await expect(provider.connect()).rejects.toThrow(/success, data/);
    expect(provider.isConnected()).toBe(false);
  });

  it('forces dice rolls to stay out of chat', async () => {
    const service = await endpoint((url, body) => {
      if (url.pathname === '/api/world') {
        return { success: true, data: localWorld() };
      }
      if (url.pathname === '/api/dice/roll') {
        expect(body).toEqual({ formula: '1d20', sendToChat: false });
        return { success: true, data: { total: 12, breakdown: [{ dice: '1d20', results: [12] }] } };
      }
      return undefined;
    });
    const provider = new LocalRestApiProvider({
      kind: 'local-rest-api',
      baseUrl: service.url,
      apiKey: 'key',
    });
    await provider.connect();
    expect(await provider.rollDice('1d20')).toMatchObject({ total: 12, source: 'server' });
    const count = service.requests.length;
    await expect(
      provider.execute('dice.roll', { formula: '1d20', sendToChat: true }, { readOnly: true }),
    ).rejects.toThrow(/cannot post/);
    expect(service.requests).toHaveLength(count);
  });

  it('withholds an answer when the world changes during a read', async () => {
    let world = 'world-a';
    const service = await endpoint((url) => {
      if (url.pathname === '/api/world') {
        return { success: true, data: localWorld(world) };
      }
      if (url.pathname === '/api/actors/actorA') {
        world = 'world-b';
        return { success: true, data: { id: 'actorA', name: 'Wrong world', type: 'character' } };
      }
      return undefined;
    });
    const provider = new LocalRestApiProvider({
      kind: 'local-rest-api',
      baseUrl: service.url,
      apiKey: 'key',
    });
    await provider.connect();
    await expect(provider.getActor('actorA')).rejects.toMatchObject({ code: 'identity_mismatch' });
    expect(provider.isConnected()).toBe(false);
  });
});

const threeWorld = (id = 'world-a') => ({
  world: { id, title: 'Campaign' },
  system: { id: 'dnd5e', version: '6.1.1' },
  foundryVersion: '14.370',
  modules: [],
});
const threeClients = (worldId = 'world-a') => ({
  clients: [
    {
      clientId: 'other-client',
      worldId: 'world-b',
      systemId: 'dnd5e',
      systemVersion: '6.1.1',
      publicUrl: 'https://other.test',
      isOnline: true,
    },
    {
      clientId: 'chosen-client',
      worldId,
      systemId: 'dnd5e',
      systemVersion: '6.1.1',
      publicUrl: 'https://foundry.test/game',
      isOnline: true,
    },
  ],
});

describe('actual ThreeHats read routes', () => {
  it('selects the exact client and reads actors without any generic dispatcher', async () => {
    const service = await endpoint((url) => {
      if (url.pathname === '/clients') {
        return threeClients();
      }
      expect(url.searchParams.get('clientId')).toBe('chosen-client');
      if (url.pathname === '/world-info') {
        return { type: 'world-info-result', data: threeWorld() };
      }
      if (url.pathname === '/get') {
        expect(url.searchParams.get('uuid')).toBe('Actor.actorA');
        return {
          type: 'entity-result',
          uuid: 'Actor.actorA',
          data: { _id: 'actorA', name: 'Hero', type: 'character', system: {} },
        };
      }
      if (url.pathname === '/search') {
        return {
          type: 'search-result',
          results: [
            {
              id: 'actorA',
              uuid: 'Actor.actorA',
              name: 'Hero',
              documentType: 'Actor',
              subType: 'character',
            },
          ],
        };
      }
      return undefined;
    });
    const provider = new ThreeHatsProvider({
      kind: 'threehats',
      relayUrl: service.url,
      apiKey: 'three-key',
      clientId: 'chosen-client',
      expectedWorldId: 'world-a',
      expectedOrigin: 'https://foundry.test',
    });
    await provider.connect();
    expect(await provider.inspect()).toMatchObject({
      world: { id: 'world-a' },
      origin: 'https://foundry.test',
    });
    expect(await provider.getActor('actorA')).toMatchObject({ _id: 'actorA', name: 'Hero' });
    expect(await provider.searchActors({ query: 'Hero' })).toMatchObject({
      actors: [{ _id: 'actorA', type: 'character' }],
    });
    expect(
      service.requests.every((request) => request.method === 'GET' && request.key === 'three-key'),
    ).toBe(true);
    expect(new Set(service.requests.map((request) => request.path))).toEqual(
      new Set(['/world-info', '/clients', '/get', '/search']),
    );
    expect(provider.supportsTool('roll_dice')).toBe(false);
    expect(provider.supportsOperation('module.item-piles.14.get_items')).toBe(false);
    await provider.disconnect();
  });

  it('refuses to fall back to another connected client or mismatch the runtime world', async () => {
    const service = await endpoint((url) =>
      url.pathname === '/clients'
        ? threeClients('wrong-world')
        : { type: 'world-info-result', data: threeWorld() },
    );
    const provider = new ThreeHatsProvider({
      kind: 'threehats',
      relayUrl: service.url,
      apiKey: 'key',
      clientId: 'chosen-client',
    });
    await expect(provider.connect()).rejects.toMatchObject({ code: 'identity_mismatch' });
    expect(provider.isConnected()).toBe(false);
  });

  it('rejects document writes, scripts and client-routing arguments before a request', async () => {
    const service = await endpoint((url) =>
      url.pathname === '/clients'
        ? threeClients()
        : { type: 'world-info-result', data: threeWorld() },
    );
    const provider = new ThreeHatsProvider({
      kind: 'threehats',
      relayUrl: service.url,
      apiKey: 'key',
      clientId: 'chosen-client',
    });
    await provider.connect();
    const count = service.requests.length;
    await expect(provider.execute('world.info', {}, { readOnly: false })).rejects.toMatchObject({
      code: 'unsupported_operation',
    });
    await expect(
      provider.execute('return game.world;', {}, { readOnly: true }),
    ).rejects.toMatchObject({ code: 'unsupported_operation' });
    await expect(
      provider.execute(
        'entity.get',
        { uuid: 'Actor.actorA', clientId: 'other-client' },
        { readOnly: true },
      ),
    ).rejects.toThrow(/Unexpected/);
    await expect(
      provider.deleteActorItem('abcdefghijklmnop', 'ponmlkjihgfedcba'),
    ).rejects.toMatchObject({ code: 'unsupported_operation' });
    expect(service.requests).toHaveLength(count);
  });
});
