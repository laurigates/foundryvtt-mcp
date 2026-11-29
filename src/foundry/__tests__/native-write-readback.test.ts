import axios from 'axios';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SocketIOProvider } from '../../providers/socketio.js';
import { FoundrySessionManager } from '../../sessions/manager.js';
import { ToolCatalog } from '../../tools/catalog.js';
import { authenticateFoundry } from '../auth.js';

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
const SCENE_ID = 'sceneAAAAAAAAAAA';
const OLD_COMBAT_ID = 'combatOLDOLDOLD1';
const NEW_COMBAT_ID = 'combatNEWNEWNEW1';

function initialWorld() {
  return {
    userId: 'fixture-gm',
    world: { id: 'fixture-world', title: 'Fixture World' },
    system: { id: 'fixture', version: '1.0.0' },
    release: { version: '14.0' },
    modules: [],
    actors: [
      {
        _id: ACTOR_ID,
        name: 'Fixture Actor',
        type: 'character',
        system: { attributes: { hp: { value: 10, max: 10 } } },
        items: [],
      },
    ],
    scenes: [{ _id: SCENE_ID, name: 'Fixture Scene', active: true, tokens: [] }],
    combats: [{ _id: OLD_COMBAT_ID, active: true, round: 1, turn: 0, combatants: [] }],
    items: [],
    journal: [],
    messages: [],
    users: [],
    activeUsers: [],
    settings: [],
    macros: [],
    playlists: [],
    tables: [],
    folders: [],
  };
}

interface MutationRequest {
  type: string;
  action: string;
  operation: {
    updates?: Array<Record<string, unknown>>;
    data?: Array<Record<string, unknown>>;
    parentUuid?: string;
  };
}

const managers = new Set<FoundrySessionManager>();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(axios.create).mockReturnValue({} as ReturnType<typeof axios.create>);
  vi.mocked(authenticateFoundry).mockResolvedValue({
    session: 'fixture-session',
    userId: 'fixture-gm',
  });
});

afterEach(async () => {
  await Promise.all([...managers].map((manager) => manager.close()));
  managers.clear();
  vi.resetAllMocks();
});

async function nativeSession(
  world: ReturnType<typeof initialWorld>,
  respond: (request: MutationRequest) => unknown,
) {
  const transport = {
    holdAcknowledgements: false,
    holdWorldAcknowledgements: false,
    pending: [] as Array<() => void>,
    pendingWorld: [] as Array<() => void>,
    beforeWorldAcknowledgement: undefined as (() => void) | undefined,
    broadcast: (_payload: unknown) => {},
    worldRequests: 0,
    writes: [] as MutationRequest[],
  };
  vi.mocked(io).mockImplementation(() => {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const fire = (event: string, ...args: unknown[]) => {
      for (const listener of [...(listeners.get(event) ?? [])]) {
        listener(...args);
      }
    };
    transport.broadcast = (payload) => fire('modifyDocument', payload);
    const socket = {
      connected: true,
      on(event: string, listener: (...args: unknown[]) => void) {
        const group = listeners.get(event) ?? new Set();
        group.add(listener);
        listeners.set(event, group);
        if (event === 'session') {
          queueMicrotask(() => fire('session', { userId: 'fixture-gm' }));
        }
        return socket;
      },
      once(event: string, listener: (...args: unknown[]) => void) {
        const once = (...args: unknown[]) => {
          socket.off(event, once);
          listener(...args);
        };
        return socket.on(event, once);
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
            throw new Error('The native world request requires an acknowledgement callback');
          }
          // Every snapshot is independent of the simulated server's data.
          const snapshot = structuredClone(world);
          const reply = () => {
            transport.beforeWorldAcknowledgement?.();
            acknowledge(snapshot);
          };
          if (transport.holdWorldAcknowledgements) {
            transport.pendingWorld.push(reply);
          } else {
            queueMicrotask(reply);
          }
        } else if (event === 'modifyDocument') {
          const request = args[0] as MutationRequest;
          const acknowledge = args[1];
          transport.writes.push(request);
          const response = respond(request);
          if (typeof acknowledge === 'function') {
            if (transport.holdAcknowledgements) {
              transport.pending.push(() => acknowledge(response));
            } else {
              acknowledge(response);
            }
          }
          // Foundry broadcasts to other sockets, not the requesting socket.
        }
        return socket;
      },
      disconnect() {
        socket.connected = false;
        return socket;
      },
    };
    return socket as unknown as ReturnType<typeof io>;
  });
  const configuration = {
    kind: 'socketio' as const,
    baseUrl: 'http://localhost:30000',
    username: 'GM',
    password: 'fixture-password',
    writeEnabled: true,
  };
  const provider = new SocketIOProvider(configuration);
  const manager = new FoundrySessionManager(
    [
      {
        id: 'fixture',
        expectedWorldId: 'fixture-world',
        provider: configuration,
        writeEnabled: true,
        integrationsEnabled: false,
      },
    ],
    { providerFactory: () => provider, monitorIntervalMs: 0 },
  );
  managers.add(manager);
  await manager.start();
  expect(manager.resolve().state).toBe('ready');
  return { provider, manager, catalog: new ToolCatalog(manager), transport };
}

function actorResponder(world: ReturnType<typeof initialWorld>, request: MutationRequest) {
  const value = request.operation.updates?.[0]?.['system.attributes.hp.value'];
  if (typeof value !== 'number' || !world.actors[0]) {
    throw new Error('Unexpected fixture actor update');
  }
  world.actors[0].system.attributes.hp.value = value;
  return {
    type: 'Actor',
    action: 'update',
    operation: {},
    result: [{ _id: ACTOR_ID, system: { attributes: { hp: { value } } } }],
  };
}

describe('native acknowledgement without broadcast echo', () => {
  it('invalidates a pending snapshot inside the write acknowledgement before async continuations', async () => {
    const world = initialWorld();
    const { provider, catalog, transport } = await nativeSession(world, (request) =>
      actorResponder(world, request),
    );
    transport.holdWorldAcknowledgements = true;
    transport.holdAcknowledgements = true;
    const refresh = provider.refreshWorldData();
    const write = catalog.call('update_actor_attributes', {
      actorId: ACTOR_ID,
      patch: { 'attributes.hp.value': 6 },
    });
    await vi.waitFor(() => expect(transport.pending).toHaveLength(1));
    expect(transport.pendingWorld).toHaveLength(1);

    // No await between these replies: the write continuation cannot hide a
    // stale snapshot accepted in the acknowledgement-to-continuation window.
    transport.pending.shift()?.();
    transport.pendingWorld.shift()?.();
    expect(provider.isWorldDataStale()).toBe(true);
    transport.holdWorldAcknowledgements = false;

    expect((await write).isError).not.toBe(true);
    await refresh;
    expect(provider.getRawActor(ACTOR_ID)?.system).toMatchObject({
      attributes: { hp: { value: 6 } },
    });
    expect(provider.isWorldDataStale()).toBe(false);
    expect(transport.worldRequests).toBe(3);
    expect(transport.writes).toHaveLength(1);
  });

  it('recovers with the next ordinary catalog read after snapshots stay busy without reconnecting', async () => {
    const world = initialWorld();
    const { provider, manager, catalog, transport } = await nativeSession(world, (request) =>
      actorResponder(world, request),
    );
    const write = await catalog.call('update_actor_attributes', {
      actorId: ACTOR_ID,
      patch: { 'attributes.hp.value': 6 },
    });
    expect(write.isError).not.toBe(true);
    transport.beforeWorldAcknowledgement = () => {
      const actor = world.actors[0];
      if (!actor) {
        throw new Error('Missing fixture actor');
      }
      actor.system.attributes.hp.value++;
      transport.broadcast({
        type: 'Actor',
        action: 'update',
        result: [{ _id: ACTOR_ID, system: structuredClone(actor.system) }],
      });
    };
    const busy = await catalog.call('get_actor_details', { actorId: ACTOR_ID });
    expect(busy.isError).toBe(true);
    expect(JSON.stringify(busy.content)).toContain('snapshot_busy');
    expect(provider.isWorldDataStale()).toBe(true);
    expect(provider.isConnected()).toBe(true);
    expect(manager.resolve().state).toBe('ready');
    expect(transport.worldRequests).toBe(5);

    transport.beforeWorldAcknowledgement = undefined;
    const recovered = await catalog.call('get_actor_details', { actorId: ACTOR_ID });
    expect(recovered.isError).not.toBe(true);
    expect(JSON.stringify(recovered.content)).toContain('10/10');
    expect(provider.isWorldDataStale()).toBe(false);
    expect(manager.resolve().state).toBe('ready');
    expect(transport.worldRequests).toBe(6);
    expect(vi.mocked(io)).toHaveBeenCalledTimes(1);
    expect(transport.writes).toHaveLength(1);
  });

  it('refreshes a normal catalog read after a successful write without an explicit refresh tool', async () => {
    const world = initialWorld();
    const { provider, catalog, transport } = await nativeSession(world, (request) =>
      actorResponder(world, request),
    );
    const updated = await catalog.call('update_actor_attributes', {
      actorId: ACTOR_ID,
      patch: { 'attributes.hp.value': 6 },
    });
    expect(updated.isError).not.toBe(true);

    const read = await catalog.call('get_actor_details', { actorId: ACTOR_ID });
    expect(read.isError).not.toBe(true);
    expect(JSON.stringify(read.content)).toContain('6/10');
    expect(provider.getRawActor(ACTOR_ID)?.system).toMatchObject({
      attributes: { hp: { value: 6 } },
    });
    expect(provider.isWorldDataStale()).toBe(false);
    expect(transport.worldRequests).toBe(2);
    expect(transport.writes).toHaveLength(1);

    await catalog.call('get_actor_details', { actorId: ACTOR_ID });
    expect(transport.worldRequests).toBe(2);
  });

  it('observes both primary and side-effect changes after a v14 batch acknowledgement', async () => {
    const world = initialWorld();
    const { provider, catalog, transport } = await nativeSession(world, () => {
      if (!world.combats[0]) {
        throw new Error('Missing fixture combat');
      }
      world.combats[0].active = false;
      const created = { _id: NEW_COMBAT_ID, active: true, round: 0, turn: 0, combatants: [] };
      world.combats.push(created);
      return {
        results: [
          {
            type: 'Combat',
            action: 'update',
            operation: {},
            result: [{ _id: OLD_COMBAT_ID, active: false }],
            sideEffect: true,
          },
          {
            type: 'Combat',
            action: 'create',
            operation: {},
            result: [structuredClone(created)],
            sideEffect: false,
          },
        ],
      };
    });
    const created = await catalog.call('start_combat', { sceneId: SCENE_ID });
    expect(created.isError).not.toBe(true);

    const read = await catalog.call('get_combat_state', {});
    expect(read.isError).not.toBe(true);
    expect(provider.getCombatState()?._id).toBe(NEW_COMBAT_ID);
    expect(provider.getWorldData()?.combats).toEqual([
      expect.objectContaining({ _id: OLD_COMBAT_ID, active: false }),
      expect.objectContaining({ _id: NEW_COMBAT_ID, active: true }),
    ]);
    expect(transport.worldRequests).toBe(2);
    expect(transport.writes).toHaveLength(1);
  });

  it('reconciles a successful batch side effect even when the requested operation is rejected', async () => {
    const world = initialWorld();
    const { provider, catalog, transport } = await nativeSession(world, () => {
      if (!world.combats[0]) {
        throw new Error('Missing fixture combat');
      }
      world.combats[0].active = false;
      return {
        results: [
          {
            type: 'Combat',
            action: 'update',
            result: [{ _id: OLD_COMBAT_ID, active: false }],
            sideEffect: true,
          },
          {
            type: 'Combat',
            action: 'create',
            result: [],
            error: { message: 'Fixture creation rejected' },
          },
        ],
      };
    });

    const rejected = await catalog.call('start_combat', { sceneId: SCENE_ID });
    expect(rejected.isError).toBe(true);
    expect(JSON.stringify(rejected.content)).toContain('execution_rejected');
    const read = await catalog.call('get_combat_state', {});
    expect(read.isError).not.toBe(true);
    expect(JSON.stringify(read.content)).toContain('No active combat encounter.');
    expect(provider.getWorldData()?.combats).toEqual([
      expect.objectContaining({ _id: OLD_COMBAT_ID, active: false }),
    ]);
    expect(transport.worldRequests).toBe(2);
    expect(transport.writes).toHaveLength(1);
  });

  it('does not invalidate a fresh snapshot for a single confirmed rejection', async () => {
    const { provider, catalog, transport } = await nativeSession(initialWorld(), () => ({
      result: [],
      error: { message: 'Fixture creation rejected' },
    }));

    const rejected = await catalog.call('start_combat', { sceneId: SCENE_ID });
    expect(rejected.isError).toBe(true);
    expect(JSON.stringify(rejected.content)).toContain('execution_rejected');
    expect(provider.isWorldDataStale()).toBe(false);
    const read = await catalog.call('get_combat_state', {});
    expect(read.isError).not.toBe(true);
    expect(provider.getCombatState()?._id).toBe(OLD_COMBAT_ID);
    expect(transport.worldRequests).toBe(1);
    expect(transport.writes).toHaveLength(1);
  });

  it('keeps an old write uncertain and does not invalidate a replacement session on its late ack', async () => {
    const world = initialWorld();
    const { provider, manager, catalog, transport } = await nativeSession(world, (request) =>
      actorResponder(world, request),
    );
    transport.holdAcknowledgements = true;
    const write = catalog.call('update_actor_attributes', {
      actorId: ACTOR_ID,
      patch: { 'attributes.hp.value': 6 },
    });
    await vi.waitFor(() => expect(transport.pending).toHaveLength(1));
    await manager.reconnect();
    const response = await write;
    expect(response.isError).toBe(true);
    expect(JSON.stringify(response.content)).toContain('outcome_unknown');
    const currentSnapshot = provider.getWorldData();
    expect(provider.isWorldDataStale()).toBe(false);

    for (const acknowledge of transport.pending) {
      acknowledge();
    }
    await Promise.resolve();
    expect(provider.getWorldData()).toBe(currentSnapshot);
    expect(provider.isWorldDataStale()).toBe(false);
    expect(provider.getRawActor(ACTOR_ID)?.system).toMatchObject({
      attributes: { hp: { value: 6 } },
    });
    expect(transport.writes).toHaveLength(1);
  });
});
