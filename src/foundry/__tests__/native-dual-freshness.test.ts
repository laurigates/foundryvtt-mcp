import axios from 'axios';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagnosticsClient } from '../../diagnostics/client.js';
import { routeToolRequest } from '../../tools/router.js';
import type { DiagnosticSystem } from '../../utils/diagnostics.js';
import { authenticateFoundry } from '../auth.js';
import { FoundryClient } from '../client.js';

vi.mock('axios');
vi.mock('socket.io-client');
vi.mock('../auth.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../auth.js')>()),
  authenticateFoundry: vi.fn(),
}));
vi.mock('../../utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const ACTOR_ID = 'actorAAAAAAAAAAA';
const BRIDGE_URL = 'http://bridge.example:3030';
const clients = new Set<FoundryClient>();

function httpFixture() {
  return {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(authenticateFoundry).mockResolvedValue({
    session: 'dual-fixture-session',
    userId: 'fixture-gm',
  });
});

afterEach(async () => {
  for (const client of clients) {
    await client.disconnect();
  }
  clients.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

async function dualFixture() {
  const world = {
    userId: 'fixture-gm',
    world: { id: 'dual-world', title: 'Dual Fixture World' },
    system: { id: 'dnd5e', version: '6.0.6' },
    release: { version: '14.369' },
    actors: [
      {
        _id: ACTOR_ID,
        name: 'Dual Fixture Actor',
        type: 'character',
        system: { attributes: { hp: { value: 10, max: 10 } } },
        items: [],
      },
    ],
    scenes: [],
    items: [],
    journal: [],
    messages: [],
    combats: [],
    users: [],
    activeUsers: [],
    macros: [],
    playlists: [],
    tables: [],
    folders: [],
  };
  const http = httpFixture();
  const rest = httpFixture();
  vi.mocked(axios.create).mockImplementation(
    (config) =>
      (config?.baseURL === BRIDGE_URL ? rest : http) as unknown as ReturnType<typeof axios.create>,
  );
  rest.get.mockImplementation(async (url: string) => {
    if (url === '/api/world') {
      return { data: { success: true, data: world.world } };
    }
    if (url === `/api/actors/${ACTOR_ID}`) {
      return {
        data: {
          success: true,
          data: {
            id: ACTOR_ID,
            name: 'Dual Fixture Actor',
            type: 'character',
            hp: { current: world.actors[0]?.system.attributes.hp.value, max: 10 },
          },
        },
      };
    }
    if (url === '/api/compendium/search') {
      return {
        data: {
          success: true,
          data: [
            {
              compendiumId: 'fixture.spells',
              itemId: 'spellAAAAAAAAAAA',
              name: 'Fixture Shield',
              type: 'spell',
            },
          ],
          total: 1,
        },
      };
    }
    throw new Error(`Unexpected bridge request: ${url}`);
  });
  const transport = { worldRequests: 0, writes: 0 };
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const socket = {
    connected: true,
    on(event: string, listener: (...args: unknown[]) => void) {
      const group = listeners.get(event) ?? new Set();
      group.add(listener);
      listeners.set(event, group);
      if (event === 'session') {
        queueMicrotask(() => listener({ userId: 'fixture-gm' }));
      }
      return socket;
    },
    off(event: string, listener: (...args: unknown[]) => void) {
      listeners.get(event)?.delete(listener);
      return socket;
    },
    emit(event: string, ...args: unknown[]) {
      if (event === 'world') {
        transport.worldRequests++;
        const acknowledge = args[0];
        if (typeof acknowledge !== 'function') {
          throw new Error('World callback missing');
        }
        acknowledge(structuredClone(world));
      } else if (event === 'modifyDocument') {
        transport.writes++;
        const request = args[0] as {
          operation: { updates: Array<Record<string, unknown>> };
        };
        const value = request.operation.updates[0]?.['system.attributes.hp.value'];
        const actor = world.actors[0];
        if (typeof value !== 'number' || !actor) {
          throw new Error('Unexpected native update');
        }
        actor.system.attributes.hp.value = value;
        const acknowledge = args[1];
        if (typeof acknowledge === 'function') {
          acknowledge({ result: [{ _id: ACTOR_ID, system: { attributes: { hp: { value } } } }] });
        }
        // The originating socket receives only the acknowledgement, not a broadcast.
      }
      return socket;
    },
    disconnect() {
      socket.connected = false;
      return socket;
    },
  };
  vi.mocked(io).mockReturnValue(socket as unknown as ReturnType<typeof io>);
  const client = new FoundryClient({
    baseUrl: 'http://foundry.example:30000',
    restUrl: BRIDGE_URL,
    apiKey: 'dual-fixture-key',
    username: 'GM',
    password: 'fixture-password',
    writeEnabled: true,
    timeout: 100,
    retryAttempts: 0,
  });
  clients.add(client);
  await client.connect();
  expect(client.getTransportMode()).toBe('dual');
  const call = (name: string, args: Record<string, unknown> = {}) =>
    routeToolRequest(name, args, client, {} as DiagnosticsClient, {} as DiagnosticSystem);
  return { client, transport, rest, call };
}

describe('native snapshot freshness with the dual transport', () => {
  it('reconciles a routed document read after an acknowledged native write with a bridge key', async () => {
    const { client, transport, rest, call } = await dualFixture();
    await call('update_actor_attributes', {
      actorId: ACTOR_ID,
      patch: { 'attributes.hp.value': 6 },
    });
    expect(client.isWorldDataStale()).toBe(true);
    expect(client.getRawActor(ACTOR_ID)?.system).toMatchObject({
      attributes: { hp: { value: 10 } },
    });

    const result = await call('get_actor_details', { actorId: ACTOR_ID });

    expect(JSON.stringify(result)).toContain('6/10');
    expect(client.getRawActor(ACTOR_ID)?.system).toMatchObject({
      attributes: { hp: { value: 6 } },
    });
    expect(client.isWorldDataStale()).toBe(false);
    expect(transport.worldRequests).toBe(2);
    expect(transport.writes).toBe(1);
    expect(rest.post).not.toHaveBeenCalled();
  });

  it('keeps bridge-only compendium search available when native reconciliation would fail', async () => {
    const { client, transport, rest, call } = await dualFixture();
    await call('update_actor_attributes', {
      actorId: ACTOR_ID,
      patch: { 'attributes.hp.value': 6 },
    });
    expect(client.isWorldDataStale()).toBe(true);
    const reconciliation = vi
      .spyOn(client, 'ensureFreshWorldData')
      .mockRejectedValue(new Error('Native snapshot unavailable'));

    const result = await call('search_compendium', { query: 'shield' });

    expect(JSON.stringify(result)).toContain('Fixture Shield');
    expect(reconciliation).not.toHaveBeenCalled();
    expect(rest.get).toHaveBeenCalledWith('/api/compendium/search', {
      params: { query: 'shield', limit: 20, offset: 0 },
    });
    expect(client.isWorldDataStale()).toBe(true);
    expect(transport.worldRequests).toBe(1);
    expect(transport.writes).toBe(1);
  });
});
