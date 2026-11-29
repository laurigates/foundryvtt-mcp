import axios from 'axios';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ProviderOperationContext,
  withOperationContext,
} from '../../providers/operation-context.js';
import { SocketIOProvider } from '../../providers/socketio.js';
import { authenticateFoundry } from '../auth.js';
import type { WorldData } from '../types.js';

vi.mock('axios');
vi.mock('socket.io-client');
vi.mock('../auth.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../auth.js')>()),
  authenticateFoundry: vi.fn(),
}));
vi.mock('../../utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function snapshot(title = 'Initial world'): WorldData {
  return {
    world: { id: 'world-a', title },
    system: { id: 'test-system', version: '1.0.0' },
    release: { version: '14.371' },
    userId: 'user-a',
    demoMode: false,
    modules: [],
    actors: [],
    items: [],
    scenes: [],
    journal: [],
    messages: [],
    combats: [],
    users: [],
    activeUsers: [],
    settings: [],
    folders: [],
    macros: [],
    playlists: [],
    tables: [],
    cards: [],
    packs: [],
  };
}

function socketHarness(responses: unknown[] = []) {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const acknowledgements: Array<(value: unknown) => void> = [];
  const socket = {
    connected: true,
    on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      const group = listeners.get(event) ?? new Set();
      group.add(listener);
      listeners.set(event, group);
      return socket;
    }),
    once: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      const once = (...args: unknown[]) => {
        socket.off(event, once);
        listener(...args);
      };
      return socket.on(event, once);
    }),
    off: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(listener);
      return socket;
    }),
    emit: vi.fn((event: string, ...args: unknown[]) => {
      if (event === 'world' && typeof args[0] === 'function') {
        const acknowledge = args[0] as (value: unknown) => void;
        acknowledgements.push(acknowledge);
        if (responses.length) {
          acknowledge(responses.shift());
        }
      }
      return socket;
    }),
    disconnect: vi.fn(() => {
      socket.connected = false;
      return socket;
    }),
  };
  return {
    socket,
    responses,
    acknowledgements,
    fire(event: string, ...args: unknown[]) {
      for (const listener of [...(listeners.get(event) ?? [])]) {
        listener(...args);
      }
    },
  };
}

/** Attach the rejection handler before advancing fake time or replying. */
function outcome(request: Promise<void>): Promise<unknown> {
  return request.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe('native world acknowledgement contract', () => {
  const clients = new Set<SocketIOProvider>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.mocked(axios.create).mockReturnValue({} as ReturnType<typeof axios.create>);
    vi.mocked(authenticateFoundry).mockResolvedValue({ session: 'session-a', userId: 'user-a' });
  });

  afterEach(async () => {
    for (const client of clients) {
      await client.disconnect();
    }
    clients.clear();
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  function provider(timeout = 100) {
    const client = new SocketIOProvider({
      kind: 'socketio',
      baseUrl: 'http://localhost:30000',
      username: 'GM',
      password: 'test-password',
      timeout,
    });
    clients.add(client);
    return client;
  }

  async function begin(responses: unknown[], client = provider()) {
    const harness = socketHarness(responses);
    vi.mocked(io).mockReturnValue(harness.socket as unknown as ReturnType<typeof io>);
    const result = outcome(client.connect());
    await Promise.resolve();
    harness.fire('session', { userId: 'user-a' });
    return { client, result, ...harness };
  }

  async function connected() {
    const connection = await begin([snapshot()]);
    expect(await connection.result).toBeUndefined();
    connection.socket.emit.mockClear();
    return connection;
  }

  it('waits for the v14 retry delay before requesting the startup snapshot again', async () => {
    const { client, socket, result } = await begin([{ retryAfter: 20 }, snapshot()]);
    expect(client.hasWorldData()).toBe(false);
    await vi.advanceTimersByTimeAsync(19);
    expect(socket.emit).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBeUndefined();
    expect(client.isConnected()).toBe(true);
    expect(socket.emit).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('refreshes using an acknowledgement without waiting for a world broadcast', async () => {
    const { client, socket, responses } = await connected();
    responses.push(snapshot('Refreshed world'));
    const result = outcome(client.refreshWorldData());
    await vi.advanceTimersByTimeAsync(100);
    expect(await result).toBeUndefined();
    expect(client.getWorldData()?.world.title).toBe('Refreshed world');
    expect(socket.emit).toHaveBeenCalledWith('world', expect.any(Function));
    expect(socket.once).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the previous snapshot until a retried refresh receives its acknowledgement', async () => {
    const { client, socket, responses } = await connected();
    responses.push({ retryAfter: 10 }, { retryAfter: 15 }, snapshot('Refreshed world'));
    const previous = client.getWorldData();
    const result = outcome(client.refreshWorldData());
    await vi.advanceTimersByTimeAsync(24);
    expect(client.getWorldData()).toBe(previous);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(75);
    expect(await result).toBeUndefined();
    expect(client.getWorldData()?.world.title).toBe('Refreshed world');
    expect(socket.emit).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  for (const phase of ['startup', 'refresh'] as const) {
    it(`${phase} retries remain inside one total request timeout`, async () => {
      const retries = Array.from({ length: 8 }, () => ({ retryAfter: 20 }));
      const state = phase === 'startup' ? await begin(retries) : await connected();
      if (phase === 'refresh') {
        state.responses.push(...retries);
      }
      const result = phase === 'startup' ? state.result : outcome(state.client.refreshWorldData());
      await vi.advanceTimersByTimeAsync(100);
      expect(await result).toMatchObject({
        message: phase === 'startup' ? 'Timeout waiting for world data' : 'Refresh timeout',
      });
      expect(state.socket.emit).toHaveBeenCalledTimes(5);
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(1000);
      expect(state.socket.emit).toHaveBeenCalledTimes(5);
    });

    it(`${phase} does not overflow timers when the server retry delay exceeds its budget`, async () => {
      const state =
        phase === 'startup'
          ? await begin([{ retryAfter: Number.MAX_SAFE_INTEGER }])
          : await connected();
      if (phase === 'refresh') {
        state.responses.push({ retryAfter: Number.MAX_SAFE_INTEGER });
      }
      const result = phase === 'startup' ? state.result : outcome(state.client.refreshWorldData());
      await vi.advanceTimersByTimeAsync(100);
      expect(await result).toMatchObject({
        message: phase === 'startup' ? 'Timeout waiting for world data' : 'Refresh timeout',
      });
      expect(state.socket.emit).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each([0, -1, '20', null, Number.NaN, Number.POSITIVE_INFINITY])(
      `${phase} rejects malformed retry delays (%s) without echoing server data`,
      async (retryAfter) => {
        const response = { retryAfter, diagnostic: 'private-server-response' };
        const state = phase === 'startup' ? await begin([response]) : await connected();
        if (phase === 'refresh') {
          state.responses.push(response);
        }
        const result =
          phase === 'startup' ? state.result : outcome(state.client.refreshWorldData());
        await vi.advanceTimersByTimeAsync(100);
        const error = await result;
        expect(error).toMatchObject({ code: 'invalid_response' });
        expect(String(error)).not.toContain('private-server-response');
        expect(state.socket.emit).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
      },
    );

    it(`${phase} cancels a scheduled retry when the provider closes`, async () => {
      const state = phase === 'startup' ? await begin([{ retryAfter: 20 }]) : await connected();
      if (phase === 'refresh') {
        state.responses.push({ retryAfter: 20 });
      }
      const result = phase === 'startup' ? state.result : outcome(state.client.refreshWorldData());
      await state.client.disconnect();
      expect(await result).toMatchObject({ code: 'session_changed' });
      await vi.advanceTimersByTimeAsync(100);
      expect(state.socket.emit).toHaveBeenCalledTimes(1);
      expect(state.client.hasWorldData()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });
  }

  it('does not resend a refresh after its caller operation expires', async () => {
    const { client, socket, responses } = await connected();
    responses.push({ retryAfter: 20 }, snapshot('Late world'));
    const previous = client.getWorldData();
    const context = new ProviderOperationContext(() => {});
    const result = outcome(withOperationContext(context, () => client.refreshWorldData()));
    context.finish();
    await vi.advanceTimersByTimeAsync(100);
    expect(await result).toMatchObject({ code: 'session_changed' });
    expect(socket.emit).toHaveBeenCalledTimes(1);
    expect(client.getWorldData()).toBe(previous);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores a late acknowledgement after reconnecting to a fresh socket', async () => {
    const { client, acknowledgements } = await connected();
    const result = outcome(client.refreshWorldData());
    const oldAcknowledgement = acknowledgements.at(-1);
    expect(oldAcknowledgement).toBeTypeOf('function');
    await client.disconnect();
    expect(await result).toMatchObject({ code: 'session_changed' });
    const next = await begin([snapshot('New connection')], client);
    expect(await next.result).toBeUndefined();
    oldAcknowledgement?.(snapshot('Stale connection'));
    await vi.advanceTimersByTimeAsync(100);
    expect(client.getWorldData()?.world.title).toBe('New connection');
  });

  it('ignores duplicate acknowledgements from an earlier retry attempt', async () => {
    const { client, acknowledgements, result } = await begin([{ retryAfter: 20 }, snapshot()]);
    const firstAcknowledgement = acknowledgements[0];
    firstAcknowledgement?.(snapshot('Duplicate response'));
    expect(client.hasWorldData()).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(await result).toBeUndefined();
    expect(client.getWorldData()?.world.title).toBe('Initial world');
  });
});
