import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import axios from 'axios';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProviderError } from '../../providers/errors.js';
import { captureOperationContext } from '../../providers/operation-context.js';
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

const SCENE_ID = 'sceneAAAAAAAAAAA';
const COMBAT_ID = 'combatAAAAAAAAAA';
const TOKEN_IDS = ['tokenAAAAAAAAAAA', 'tokenBBBBBBBBBBB'];
const COMBATANT_IDS = ['combatantAAAAAAA', 'combatantBBBBBBB'];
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

interface CreationRequest {
  type: string;
  action: string;
  operation: { data: Array<Record<string, unknown>>; parentUuid?: string };
}

async function fixture(childResponse: unknown) {
  const world = {
    userId: 'fixture-gm',
    world: { id: 'fixture-world', title: 'Fixture World' },
    system: { id: 'fixture', version: '1.0.0' },
    release: { version: '14.0' },
    modules: [],
    actors: [],
    scenes: [
      {
        _id: SCENE_ID,
        name: 'Fixture Scene',
        active: true,
        tokens: TOKEN_IDS.map((_id) => ({ _id })),
      },
    ],
    combats: [] as Array<Record<string, unknown>>,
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
  const transport = {
    parentResponse: { result: [{ _id: COMBAT_ID }] } as unknown,
    holdChildren: false,
    afterParentAck: undefined as (() => void) | undefined,
    pending: [] as Array<() => void>,
    writes: [] as CreationRequest[],
  };
  vi.mocked(io).mockImplementation(() => {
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
          const acknowledge = args[0];
          if (typeof acknowledge !== 'function') {
            throw new Error('A world request requires an acknowledgement callback');
          }
          const snapshot = structuredClone(world);
          queueMicrotask(() => acknowledge(snapshot));
        } else if (event === 'modifyDocument') {
          const request = args[0] as CreationRequest;
          const acknowledge = args[1];
          if (typeof acknowledge !== 'function') {
            throw new Error('A mutation requires an acknowledgement callback');
          }
          transport.writes.push(request);
          if (request.type === 'Combat') {
            world.combats.push({
              _id: COMBAT_ID,
              scene: SCENE_ID,
              active: true,
              round: 0,
              turn: null,
              combatants: [],
            });
            acknowledge(transport.parentResponse);
            transport.afterParentAck?.();
          } else if (transport.holdChildren) {
            transport.pending.push(() => acknowledge(childResponse));
          } else {
            acknowledge(childResponse);
          }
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
  const config = {
    kind: 'socketio' as const,
    baseUrl: 'http://localhost:30000',
    username: 'GM',
    password: 'fixture-password',
    writeEnabled: true,
    timeout: 1000,
  };
  const provider = new SocketIOProvider(config);
  const manager = new FoundrySessionManager(
    [
      {
        id: 'fixture',
        expectedWorldId: 'fixture-world',
        provider: config,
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

function responseError(response: Awaited<ReturnType<ToolCatalog['call']>>) {
  expect(response.isError).toBe(true);
  const text = response.content.find((entry) => entry.type === 'text');
  if (!text || typeof text.text !== 'string') {
    throw new Error('Expected a textual tool error');
  }
  return (JSON.parse(text.text) as { error: { code: string; message: string } }).error;
}

describe('native Combat creation outcomes', () => {
  it('reports a confirmed subset as partial failure with actual and requested counts', async () => {
    const { catalog, transport } = await fixture({ result: [{ _id: COMBATANT_IDS[0] }] });
    const error = responseError(await catalog.call('start_combat', { sceneId: SCENE_ID }));
    expect(error.code).toBe('partial_failure');
    expect(error.message).toContain(`Combat.${COMBAT_ID}`);
    expect(error.message).toContain('1 of 2 combatants');
    expect(transport.writes.map(({ type, action }) => ({ type, action }))).toEqual([
      { type: 'Combat', action: 'create' },
      { type: 'Combatant', action: 'create' },
    ]);
  });

  it('reports a rejected second write as partial failure and retains the created Combat id', async () => {
    const { catalog, transport } = await fixture({
      result: [],
      error: { message: 'Fixture combatant creation rejected' },
    });
    const error = responseError(await catalog.call('start_combat', { sceneId: SCENE_ID }));
    expect(error.code).toBe('partial_failure');
    expect(error.message).toContain(`Combat.${COMBAT_ID}`);
    expect(error.message).toContain('Fixture combatant creation rejected');
    expect(transport.writes).toHaveLength(2);
  });

  it.each([
    ['empty', { result: [] }],
    ['missing id', { result: [{ tokenId: TOKEN_IDS[0] }] }],
    ['invalid id', { result: [{ _id: 'short' }] }],
    ['duplicate ids', { result: COMBATANT_IDS.map(() => ({ _id: COMBATANT_IDS[0] })) }],
    ['too many ids', { result: [...COMBATANT_IDS, 'combatantCCCCCCC'].map((_id) => ({ _id })) }],
  ])(
    'keeps %s Combatant acknowledgements uncertain with the parent id preserved',
    async (_case, ack) => {
      const { catalog, transport } = await fixture(ack);
      const error = responseError(await catalog.call('start_combat', { sceneId: SCENE_ID }));
      expect(error.code).toBe('outcome_unknown');
      expect(error.message).toContain(`Combat.${COMBAT_ID}`);
      expect(error.message).toContain('combatant');
      expect(transport.writes).toHaveLength(2);
    },
  );

  it('returns complete success only for distinct valid Combatant acknowledgements', async () => {
    const { provider, transport } = await fixture({
      result: COMBATANT_IDS.map((_id) => ({ _id })),
    });
    await expect(
      provider.startCombat(
        SCENE_ID,
        TOKEN_IDS.map((tokenId) => ({ tokenId, sceneId: SCENE_ID })),
      ),
    ).resolves.toEqual({ combatId: COMBAT_ID, combatantCount: 2 });
    expect(transport.writes).toHaveLength(2);
  });

  it('preserves the parent id when a reconnect cancels the pending second write', async () => {
    const { catalog, manager, transport } = await fixture({
      result: COMBATANT_IDS.map((_id) => ({ _id })),
    });
    transport.holdChildren = true;
    const response = catalog.call('start_combat', { sceneId: SCENE_ID });
    await vi.waitFor(() => expect(transport.pending).toHaveLength(1));
    await manager.reconnect();
    const error = responseError(await response);
    expect(error.code).toBe('outcome_unknown');
    expect(error.message).toContain(`Combat.${COMBAT_ID}`);
    for (const acknowledge of transport.pending) {
      acknowledge();
    }
    await Promise.resolve();
    expect(transport.writes).toHaveLength(2);
    await expect(
      manager.resolve().run(() => {
        throw new Error('Unrelated fixture failure');
      }),
    ).rejects.toThrow(/^Unrelated fixture failure$/);
  });

  it('records the parent acknowledgement before an immediate reconnect wins the public race', async () => {
    const { catalog, manager, transport } = await fixture({
      result: COMBATANT_IDS.map((_id) => ({ _id })),
    });
    let reconnecting: Promise<void> | undefined;
    transport.afterParentAck = () => {
      reconnecting = manager.reconnect();
    };
    const error = responseError(await catalog.call('start_combat', { sceneId: SCENE_ID }));
    await reconnecting;
    expect(error.code).toBe('outcome_unknown');
    expect(error.message).toContain(`Combat.${COMBAT_ID}`);
    expect(transport.writes).toHaveLength(1);
  });

  it('does not continue a direct provider creation across a changed transport generation', async () => {
    const { provider, transport } = await fixture({
      result: COMBATANT_IDS.map((_id) => ({ _id })),
    });
    transport.afterParentAck = () => {
      Reflect.set(provider, 'generation', provider.getGeneration() + 1);
    };
    await expect(
      provider.startCombat(
        SCENE_ID,
        TOKEN_IDS.map((tokenId) => ({ tokenId, sceneId: SCENE_ID })),
      ),
    ).rejects.toMatchObject({
      code: 'outcome_unknown',
      message: expect.stringContaining(`Combat.${COMBAT_ID}`),
    });
    expect(transport.writes).toHaveLength(1);
  });

  it('does not propagate an invalid parent id from an acknowledgement into recovery metadata', async () => {
    const { catalog, transport } = await fixture({ result: [] });
    transport.parentResponse = { result: [{ _id: 'invalid-private-fixture-value' }] };
    const error = responseError(await catalog.call('start_combat', { sceneId: SCENE_ID }));
    expect(error.code).toBe('outcome_unknown');
    expect(error.message).not.toContain('invalid-private-fixture-value');
    expect(transport.writes).toHaveLength(1);
  });

  it('does not attribute a different acknowledged document type to a Combat creation', async () => {
    const { catalog, transport } = await fixture({ result: [] });
    transport.parentResponse = {
      type: 'Actor',
      action: 'create',
      result: [{ _id: COMBAT_ID }],
    };
    const error = responseError(await catalog.call('start_combat', { sceneId: SCENE_ID }));
    expect(error.code).toBe('outcome_unknown');
    expect(error.message).not.toContain(`Combat.${COMBAT_ID}`);
    expect(transport.writes).toHaveLength(1);
  });

  it('retains confirmed references when the final catalog generation check rejects a completed run', async () => {
    const { catalog, manager, transport } = await fixture({
      result: COMBATANT_IDS.map((_id) => ({ _id })),
    });
    const session = manager.resolve();
    const run = session.run.bind(session);
    vi.spyOn(session, 'run').mockImplementation(async (operation, options) => {
      const result = await run(operation, options);
      await manager.reconnect();
      return result;
    });

    const error = responseError(await catalog.call('start_combat', { sceneId: SCENE_ID }));
    expect(error.code).toBe('outcome_unknown');
    expect(error.message).toContain(`Combat.${COMBAT_ID}`);
    expect(transport.writes).toHaveLength(2);
  });

  it('does not mutate or leak annotations through an error reused by another operation', async () => {
    const { manager } = await fixture({ result: [] });
    const shared = new ProviderError('outcome_unknown', 'Fixture response lost');
    const first = await manager
      .resolve()
      .run(() => {
        captureOperationContext()?.recordConfirmedCreation('Combat', COMBAT_ID);
        throw shared;
      })
      .catch((error: unknown) => error);

    expect(first).toBeInstanceOf(ProviderError);
    expect(first).toMatchObject({ code: 'outcome_unknown' });
    expect(String(first)).toContain(`Combat.${COMBAT_ID}`);
    expect(first).not.toBe(shared);
    expect(shared.message).toBe('Fixture response lost');
    await expect(
      manager.resolve().run(() => {
        throw shared;
      }),
    ).rejects.toBe(shared);
  });

  it('preserves outcome_unknown while decorating a frozen provider error', async () => {
    const { manager } = await fixture({ result: [] });
    const frozen = Object.freeze(new ProviderError('outcome_unknown', 'Fixture response lost'));
    const failure = await manager
      .resolve()
      .run(() => {
        captureOperationContext()?.recordConfirmedCreation('Combat', COMBAT_ID);
        throw frozen;
      })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ProviderError);
    expect(failure).toMatchObject({ code: 'outcome_unknown' });
    expect(String(failure)).toContain(`Combat.${COMBAT_ID}`);
    expect(frozen.message).toBe('Fixture response lost');
  });

  it('preserves the MCP error class, code and data without duplicating its message prefix', async () => {
    const { manager } = await fixture({ result: [] });
    const original = Object.freeze(
      new McpError(ErrorCode.InternalError, 'Fixture failure', { fixture: true }),
    );
    const failure = await manager
      .resolve()
      .run(() => {
        captureOperationContext()?.recordConfirmedCreation('Combat', COMBAT_ID);
        throw original;
      })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(McpError);
    expect(failure).toMatchObject({ code: ErrorCode.InternalError, data: { fixture: true } });
    expect(failure).toHaveProperty(
      'message',
      `MCP error ${ErrorCode.InternalError}: Fixture failure Confirmed created documents: Combat.${COMBAT_ID}.`,
    );
  });
});
