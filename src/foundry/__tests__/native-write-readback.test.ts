import axios from 'axios';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagnosticsClient } from '../../diagnostics/client.js';
import { routeResourceRequest, routeToolRequest } from '../../tools/router.js';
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
const SCENE_ID = 'sceneAAAAAAAAAAA';
const COMBAT_ID = 'combatAAAAAAAAAA';
const TOKEN_ID = 'tokenAAAAAAAAAAA';
const COMBATANT_IDS = ['combatantAAAAAAA', 'combatantBBBBBBB'];

interface MutationRequest {
  type: string;
  action: string;
  operation: {
    updates?: Array<Record<string, unknown>>;
    data?: Array<Record<string, unknown>>;
    parentUuid?: string;
  };
}

function initialWorld() {
  return {
    userId: 'fixture-gm',
    world: { id: 'fixture-world', title: 'Fixture World' },
    system: { id: 'fixture', version: '1.0.0' },
    release: { version: '14.0' },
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
    items: [],
    journal: [],
    messages: [],
    combats: [],
    users: [],
    activeUsers: [],
    settings: [],
    macros: [],
    playlists: [],
    tables: [],
    folders: [],
  };
}

const clients = new Set<FoundryClient>();
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(axios.create).mockReturnValue({} as ReturnType<typeof axios.create>);
  vi.mocked(authenticateFoundry).mockResolvedValue({
    session: 'fixture-session',
    userId: 'fixture-gm',
  });
});
afterEach(async () => {
  for (const client of clients) {
    await client.disconnect();
  }
  clients.clear();
  vi.useRealTimers();
  vi.resetAllMocks();
});

async function fixture(respond?: (request: MutationRequest) => unknown) {
  const world = initialWorld();
  const transport = {
    holdWrites: false,
    holdWorld: false,
    failWorld: false,
    worldRequests: 0,
    pendingWrites: [] as Array<() => void>,
    pendingWorld: [] as Array<() => void>,
    writes: [] as MutationRequest[],
    afterWriteAck: undefined as (() => void) | undefined,
  };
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
        if (transport.failWorld) {
          throw new Error('Fixture snapshot request failed');
        }
        const acknowledge = args[0];
        if (typeof acknowledge !== 'function') {
          throw new Error('World callback missing');
        }
        const snapshot = structuredClone(world);
        const reply = () => acknowledge(snapshot);
        if (transport.holdWorld) {
          transport.pendingWorld.push(reply);
        } else {
          reply();
        }
      } else if (event === 'modifyDocument') {
        const request = args[0] as MutationRequest;
        transport.writes.push(request);
        const acknowledge = args[1];
        let response: unknown;
        if (respond) {
          response = respond(request);
        } else {
          const value = request.operation.updates?.[0]?.['system.attributes.hp.value'];
          if (typeof value !== 'number' || !world.actors[0]) {
            throw new Error('Unexpected update');
          }
          world.actors[0].system.attributes.hp.value = value;
          response = { result: [{ _id: ACTOR_ID, system: { attributes: { hp: { value } } } }] };
        }
        if (typeof acknowledge === 'function') {
          const reply = () => {
            acknowledge(response);
            transport.afterWriteAck?.();
          };
          if (transport.holdWrites) {
            transport.pendingWrites.push(reply);
          } else {
            reply();
          }
        }
        // The originating socket receives no mutation broadcast.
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
    baseUrl: 'http://localhost:30000',
    username: 'GM',
    password: 'fixture-password',
    writeEnabled: true,
    timeout: 100,
  });
  clients.add(client);
  await client.connect();
  const call = (name: string, args: Record<string, unknown> = {}) =>
    routeToolRequest(
      name,
      args,
      client,
      {
        getSystemHealth: vi.fn().mockRejectedValue(new Error('REST unavailable')),
      } as unknown as DiagnosticsClient,
      {} as DiagnosticSystem,
    );
  return { client, transport, world, socket, call };
}

const patch = { 'attributes.hp.value': 6 };
const seeds = COMBATANT_IDS.map(() => ({ tokenId: TOKEN_ID, sceneId: SCENE_ID }));
const outcome = <T>(request: Promise<T>) => request.catch((error: unknown) => error);

describe('native write acknowledgement and subsequent MCP reads', () => {
  it('reconciles the next routed tool read after a write without a broadcast echo', async () => {
    const { client, transport, call } = await fixture();
    await call('update_actor_attributes', { actorId: ACTOR_ID, patch });
    expect(client.isWorldDataStale()).toBe(true);
    const result = await call('get_actor_details', { actorId: ACTOR_ID });
    expect(JSON.stringify(result)).toContain('6/10');
    expect(client.getRawActor(ACTOR_ID)?.system).toMatchObject({
      attributes: { hp: { value: 6 } },
    });
    expect(client.isWorldDataStale()).toBe(false);
    expect(transport.worldRequests).toBe(2);
    expect(transport.writes).toHaveLength(1);
  });

  it('also reconciles a resource read', async () => {
    const { client, transport } = await fixture();
    await client.updateActorAttribute(ACTOR_ID, patch);
    const result = await routeResourceRequest('foundry://actors', client, {} as DiagnosticsClient);
    expect(JSON.stringify(result)).toContain('6');
    expect(client.isWorldDataStale()).toBe(false);
    expect(transport.worldRequests).toBe(2);
  });

  it('coalesces simultaneous freshness requests into one snapshot', async () => {
    const { client, transport } = await fixture();
    await client.updateActorAttribute(ACTOR_ID, patch);
    transport.holdWorld = true;
    const first = client.ensureFreshWorldData();
    const second = client.ensureFreshWorldData();
    expect(transport.pendingWorld).toHaveLength(1);
    transport.pendingWorld.shift()?.();
    await Promise.all([first, second]);
    expect(transport.worldRequests).toBe(2);
  });

  it('rejects freshness if its acknowledged snapshot is disconnected before await resumes', async () => {
    const { client, transport } = await fixture();
    await client.updateActorAttribute(ACTOR_ID, patch);
    transport.holdWorld = true;
    const result = outcome(client.ensureFreshWorldData());
    transport.pendingWorld.shift()?.();
    await client.disconnect();
    expect(await result).toMatchObject({ code: 'connection_changed' });
  });

  it('fails a routed read if reconciliation fails instead of serving stale success', async () => {
    const { client, transport, call } = await fixture();
    await client.updateActorAttribute(ACTOR_ID, patch);
    transport.failWorld = true;
    await expect(call('get_actor_details', { actorId: ACTOR_ID })).rejects.toThrow(
      'snapshot request failed',
    );
    expect(client.isWorldDataStale()).toBe(true);
    transport.failWorld = false;
    await expect(call('get_actor_details', { actorId: ACTOR_ID })).resolves.toBeDefined();
    expect(client.isWorldDataStale()).toBe(false);
    expect(transport.writes).toHaveLength(1);
  });

  it('invalidates before a pending older snapshot can publish in the same call stack', async () => {
    const { client, transport } = await fixture();
    transport.holdWorld = true;
    transport.holdWrites = true;
    const refresh = client.refreshWorldData();
    const write = client.updateActorAttribute(ACTOR_ID, patch);
    await Promise.resolve();
    transport.pendingWrites.shift()?.();
    transport.pendingWorld.shift()?.();
    expect(client.isWorldDataStale()).toBe(true);
    expect(client.getRawActor(ACTOR_ID)?.system).toMatchObject({
      attributes: { hp: { value: 10 } },
    });
    transport.holdWorld = false;
    await vi.advanceTimersByTimeAsync(10);
    await Promise.all([refresh, write]);
    expect(client.getRawActor(ACTOR_ID)?.system).toMatchObject({
      attributes: { hp: { value: 6 } },
    });
    expect(transport.writes).toHaveLength(1);
  });

  it('does not report a fresh read if a write invalidates its just-acknowledged snapshot', async () => {
    const { client, transport } = await fixture();
    await client.updateActorAttribute(ACTOR_ID, patch);
    transport.holdWorld = true;
    transport.holdWrites = true;
    const read = outcome(client.ensureFreshWorldData());
    const write = client.updateActorAttribute(ACTOR_ID, { 'attributes.hp.value': 4 });
    await Promise.resolve();
    transport.pendingWorld.shift()?.();
    transport.pendingWrites.shift()?.();
    await write;
    expect(await read).toMatchObject({ code: 'snapshot_busy' });
    expect(client.isWorldDataStale()).toBe(true);
  });

  it('keeps local dice and health diagnostics available while snapshots are stale', async () => {
    const { client, transport, call } = await fixture();
    await client.updateActorAttribute(ACTOR_ID, patch);
    transport.failWorld = true;
    await expect(call('roll_dice', { formula: '1d1' })).resolves.toBeDefined();
    await expect(call('get_health_status')).resolves.toBeDefined();
    expect(transport.worldRequests).toBe(1);
    expect(client.isWorldDataStale()).toBe(true);
  });

  it('invalidates a partial batch success even when another entry is rejected', async () => {
    const { client } = await fixture(() => ({
      results: [
        { sideEffect: true, result: [{ _id: ACTOR_ID }] },
        { error: { message: 'Fixture rejection' } },
      ],
    }));
    await expect(client.updateActorAttribute(ACTOR_ID, patch)).rejects.toMatchObject({
      code: 'execution_rejected',
    });
    expect(client.isWorldDataStale()).toBe(true);
  });

  it('does not invalidate a pure confirmed rejection', async () => {
    const { client } = await fixture(() => ({ error: { message: 'Fixture rejection' } }));
    await expect(client.updateActorAttribute(ACTOR_ID, patch)).rejects.toMatchObject({
      code: 'execution_rejected',
    });
    expect(client.isWorldDataStale()).toBe(false);
  });

  it('marks a timed-out mutation unknown and ignores its late acknowledgement without replay', async () => {
    const { client, transport } = await fixture();
    transport.holdWrites = true;
    const result = outcome(client.updateActorAttribute(ACTOR_ID, patch));
    await vi.advanceTimersByTimeAsync(100);
    expect(await result).toMatchObject({ code: 'outcome_unknown' });
    expect(client.isWorldDataStale()).toBe(true);
    transport.pendingWrites.shift()?.();
    expect(transport.writes).toHaveLength(1);
    await client.ensureFreshWorldData();
    expect(client.isWorldDataStale()).toBe(false);
  });
});

describe('native Combat creation recovery', () => {
  function combatReply(children: unknown, parent: unknown = { result: [{ _id: COMBAT_ID }] }) {
    return (request: MutationRequest) => (request.type === 'Combat' ? parent : children);
  }

  it('returns the acknowledged Combat and distinct Combatant count', async () => {
    const { client, transport } = await fixture(
      combatReply({ result: COMBATANT_IDS.map((_id) => ({ _id })) }),
    );
    await expect(client.startCombat(SCENE_ID, seeds)).resolves.toEqual({
      combatId: COMBAT_ID,
      combatantCount: 2,
    });
    expect(transport.writes[1]?.operation.parentUuid).toBe(`Combat.${COMBAT_ID}`);
  });

  it('preserves the parent id when Combatant creation is rejected', async () => {
    const { client, transport } = await fixture(
      combatReply({ error: { message: 'No permission' } }),
    );
    await expect(client.startCombat(SCENE_ID, seeds)).rejects.toMatchObject({
      code: 'partial_failure',
      message: expect.stringContaining(`Combat.${COMBAT_ID} was created`),
    });
    expect(transport.writes).toHaveLength(2);
  });

  it('reports a confirmed subset as partial failure, not the requested count', async () => {
    const { client } = await fixture(combatReply({ result: [{ _id: COMBATANT_IDS[0] }] }));
    await expect(client.startCombat(SCENE_ID, seeds)).rejects.toMatchObject({
      code: 'partial_failure',
      message: expect.stringContaining('Only 1 of 2 combatants were confirmed'),
    });
  });

  it.each([
    { result: [{ _id: COMBATANT_IDS[0] }, { _id: COMBATANT_IDS[0] }] },
    { result: [{ _id: 'invalid' }] },
    { result: [] },
    { type: 'Item', action: 'update', result: COMBATANT_IDS.map((_id) => ({ _id })) },
    {
      results: COMBATANT_IDS.map((_id) => ({
        type: 'Combatant',
        action: 'create',
        result: [{ _id }],
      })),
    },
    { result: COMBATANT_IDS.concat('combatantCCCCCCC').map((_id) => ({ _id })) },
  ])('preserves the parent id with an ambiguous child acknowledgement %j', async (children) => {
    const { client, transport } = await fixture(combatReply(children));
    await expect(client.startCombat(SCENE_ID, seeds)).rejects.toMatchObject({
      code: 'outcome_unknown',
      message: expect.stringContaining(`Combat.${COMBAT_ID}`),
    });
    expect(transport.writes).toHaveLength(2);
  });

  it('preserves the parent id on timeout without automatic retry or deletion', async () => {
    const { client, transport } = await fixture(
      combatReply({ result: COMBATANT_IDS.map((_id) => ({ _id })) }),
    );
    transport.afterWriteAck = () => {
      transport.holdWrites = true;
    };
    const result = outcome(client.startCombat(SCENE_ID, seeds));
    await vi.advanceTimersByTimeAsync(100);
    expect(await result).toMatchObject({
      code: 'outcome_unknown',
      message: expect.stringContaining(`Combat.${COMBAT_ID}`),
    });
    transport.pendingWrites.shift()?.();
    expect(transport.writes).toHaveLength(2);
  });

  it('records the parent id before disconnect in the acknowledgement continuation gap', async () => {
    const { client, transport } = await fixture(combatReply({ result: [] }));
    transport.afterWriteAck = () => {
      void client.disconnect();
    };
    await expect(client.startCombat(SCENE_ID, seeds)).rejects.toMatchObject({
      code: 'outcome_unknown',
      message: expect.stringContaining(`Combat.${COMBAT_ID}`),
    });
    expect(transport.writes).toHaveLength(1);
  });

  it.each([
    { result: [{ _id: 'invalid-parent-id' }] },
    { type: 'Actor', action: 'create', result: [{ _id: COMBAT_ID }] },
    { result: [{ _id: COMBAT_ID }, { _id: 'combatBBBBBBBBBB' }] },
  ])(
    'does not manufacture a confirmed Combat id from ambiguous parent response %j',
    async (parent) => {
      const { client, transport } = await fixture(combatReply({ result: [] }, parent));
      const error = await outcome(client.startCombat(SCENE_ID, seeds));
      expect(error).toMatchObject({ code: 'outcome_unknown' });
      expect(String(error)).not.toContain(`Combat.${COMBAT_ID} was created`);
      expect(transport.writes).toHaveLength(1);
    },
  );

  it('retains a confirmed parent despite a rejected batch side effect', async () => {
    const { client, transport } = await fixture(
      combatReply(
        { result: [] },
        {
          results: [
            { sideEffect: true, error: { message: 'Side-effect failed' } },
            { type: 'Combat', action: 'create', result: [{ _id: COMBAT_ID }] },
          ],
        },
      ),
    );
    await expect(client.startCombat(SCENE_ID, seeds)).rejects.toMatchObject({
      code: 'partial_failure',
      message: expect.stringContaining(`Combat.${COMBAT_ID}`),
    });
    expect(transport.writes).toHaveLength(1);
  });
});
