/**
 * What the client does after its socket drops and comes back (#347), and how it
 * asks for a world snapshot. A server restart destroys Foundry's in-memory
 * sessions, so the socket socket.io-client brings back is anonymous.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('socket.io-client', () => ({ io: vi.fn() }));
vi.mock('../auth.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../auth.js')>()),
  authenticateFoundry: vi.fn(),
}));

const { io } = await import('socket.io-client');
const { authenticateFoundry } = await import('../auth.js');
const { FoundryClient } = await import('../client.js');
const { handleGetHealthStatus } = await import('../../tools/handlers/diagnostics.js');

type Handler = (...args: unknown[]) => void;

function world(title: string) {
  return {
    userId: 'user',
    world: { id: 'w', title },
    system: {},
    release: {},
    actors: [],
    scenes: [],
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

/** A socket whose `world` acks are taken from `answers`, one per request. */
function fakeSocket(...answers: unknown[]) {
  const handlers = new Map<string, Set<Handler>>();
  const socket = {
    connected: true,
    on: vi.fn((event: string, handler: Handler) => {
      handlers.set(event, (handlers.get(event) ?? new Set()).add(handler));
    }),
    off: vi.fn((event: string, handler: Handler) => handlers.get(event)?.delete(handler)),
    emit: vi.fn((event: string, ack?: Handler) => {
      if (event === 'world' && answers.length > 0) {
        ack?.(answers.shift());
      }
    }),
    disconnect: vi.fn(() => {
      socket.connected = false;
    }),
    fire(event: string, ...args: unknown[]) {
      for (const handler of [...(handlers.get(event) ?? [])]) {
        handler(...args);
      }
    },
    listenerCount: () => [...handlers.values()].reduce((sum, set) => sum + set.size, 0),
  };
  vi.mocked(io).mockReturnValueOnce(socket as never);
  return socket;
}
type FakeSocket = ReturnType<typeof fakeSocket>;

const flush = () => vi.advanceTimersByTimeAsync(0);

async function connectOn(socket: FakeSocket, expectedWorldId?: string) {
  const client = new FoundryClient({
    baseUrl: 'http://localhost:30000',
    ...(expectedWorldId && { expectedWorldId }),
    username: 'gm',
    password: 'secret',
    writeEnabled: true,
    timeout: 1000,
  });
  const connecting = client.connect();
  await flush();
  socket.fire('session', { userId: 'user' });
  await connecting;
  return client;
}

function dropAndReconnect(socket: FakeSocket) {
  socket.connected = false;
  socket.fire('disconnect', 'transport close');
  socket.connected = true;
  socket.fire('connect');
}

const title = (client: InstanceType<typeof FoundryClient>) => client.getWorldData()?.world.title;

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(io).mockReset();
  vi.mocked(authenticateFoundry)
    .mockReset()
    .mockResolvedValue({ session: 'session-1', userId: 'user' });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('configured world identity', () => {
  it('refuses the first snapshot when the configured id differs and detaches the socket', async () => {
    const socket = fakeSocket(world('First seen'));
    await expect(connectOn(socket, 'another')).rejects.toThrow('expectedWorldId');
    expect(socket.disconnect).toHaveBeenCalled();
    expect(socket.listenerCount()).toBe(0);
  });

  it('closes the session before publishing a different world on refresh', async () => {
    const socket = fakeSocket(world('old'), { ...world('other'), world: { id: 'different' } });
    const client = await connectOn(socket, 'w');
    await expect(client.refreshWorldData()).rejects.toThrow('expectedWorldId');
    expect(client.isConnected()).toBe(false);
    expect(client.getWorldData()).toBeNull();
    expect(socket.listenerCount()).toBe(0);
  });

  it('blocks writes until a reconnected socket confirms the configured world', async () => {
    const socket = fakeSocket(world('old'));
    const client = await connectOn(socket, 'w');
    dropAndReconnect(socket);
    socket.fire('session', { userId: 'user' });
    const write = expect(client.startCombat('a'.repeat(16), [])).rejects.toThrow('world');
    await vi.advanceTimersByTimeAsync(1000);
    await write;
    expect(socket.emit.mock.calls.some(([event]) => event === 'modifyDocument')).toBe(false);
    await client.disconnect();
  });
});

describe('world snapshot requests', () => {
  it('refreshes from the acknowledgement, which is the only answer Foundry sends', async () => {
    const socket = fakeSocket(world('old'), world('new'));
    const client = await connectOn(socket);

    await client.refreshWorldData();

    expect(title(client)).toBe('new');
  });

  it('times out when the server never acknowledges, and keeps the cache', async () => {
    const socket = fakeSocket(world('old'));
    const client = await connectOn(socket);

    const refresh = expect(client.refreshWorldData()).rejects.toThrow('Refresh timeout');
    await vi.advanceTimersByTimeAsync(1000);
    await refresh;

    expect(title(client)).toBe('old');
  });

  it('asks again after a v14 retryAfter answer', async () => {
    const socket = fakeSocket(world('old'), { retryAfter: 200 }, world('new'));
    const client = await connectOn(socket);

    const refresh = client.refreshWorldData();
    await vi.advanceTimersByTimeAsync(200);
    await refresh;

    expect(title(client)).toBe('new');
  });

  it('rejects an answer without world data instead of replacing the cache with it', async () => {
    const socket = fakeSocket(world('old'), { error: 'busy' });
    const client = await connectOn(socket);

    await expect(client.refreshWorldData()).rejects.toThrow('without world data');

    expect(title(client)).toBe('old');
  });
});

describe('reconnect (#347)', () => {
  it('keeps the login when the server still knows the session', async () => {
    const socket = fakeSocket(world('old'), world('after the gap'));
    const client = await connectOn(socket);

    dropAndReconnect(socket);
    expect(client.isConnected()).toBe(false);
    socket.fire('session', { userId: 'user' });
    await flush();

    expect(client.isConnected()).toBe(true);
    expect(client.isWorldDataStale()).toBe(false);
    expect(title(client)).toBe('after the gap');
    expect(authenticateFoundry).toHaveBeenCalledTimes(1);
  });

  it('logs in again on a new socket when the session is anonymous', async () => {
    const dead = fakeSocket(world('old'));
    const client = await connectOn(dead);
    vi.mocked(authenticateFoundry).mockResolvedValue({ session: 'session-2', userId: 'user' });
    const fresh = fakeSocket(world('restarted'));

    dropAndReconnect(dead);
    dead.fire('session', null);
    await flush();
    expect(client.isConnected()).toBe(false);
    fresh.fire('session', { userId: 'user' });
    await flush();

    expect(client.isConnected()).toBe(true);
    expect(client.isWorldDataStale()).toBe(false);
    expect(title(client)).toBe('restarted');
    expect(vi.mocked(io).mock.calls[1]?.[1]).toMatchObject({ query: { session: 'session-2' } });
    expect(dead.disconnect).toHaveBeenCalled();
    expect(dead.listenerCount()).toBe(0);
  });

  it('logs in again when no session event arrives', async () => {
    const dead = fakeSocket(world('old'));
    const client = await connectOn(dead);
    const fresh = fakeSocket(world('restarted'));

    dropAndReconnect(dead);
    await vi.advanceTimersByTimeAsync(1000);
    fresh.fire('session', { userId: 'user' });
    await flush();

    expect(client.isConnected()).toBe(true);
  });

  it('reports the unauthenticated socket, and refuses writes on it', async () => {
    const dead = fakeSocket(world('old'));
    const client = await connectOn(dead);
    vi.mocked(authenticateFoundry).mockRejectedValue(new Error('ECONNREFUSED'));

    dropAndReconnect(dead);
    dead.fire('session', null);
    await flush();

    const diagnostics = { getSystemHealth: vi.fn().mockRejectedValue(new Error('none')) };
    const health = await handleGetHealthStatus({}, client, diagnostics as never);
    const text = (health.content[0] as { text: string }).text;
    expect(text).toContain('❌ Disconnected');
    expect(text).toContain('Reconnected, not authenticated');
    expect(text).toContain('last re-login failed: ECONNREFUSED');
    await expect(client.endCombat('combat0000000001')).rejects.toThrow('active Socket.IO');
  });

  it('retries a failed re-login with a growing delay', async () => {
    const dead = fakeSocket(world('old'));
    const client = await connectOn(dead);
    vi.mocked(authenticateFoundry)
      .mockRejectedValueOnce(new Error('world not started'))
      .mockRejectedValueOnce(new Error('world not started'));
    const fresh = fakeSocket(world('restarted'));

    dropAndReconnect(dead);
    dead.fire('session', null);
    await flush();
    expect(authenticateFoundry).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(authenticateFoundry).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(authenticateFoundry).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    fresh.fire('session', { userId: 'user' });
    await flush();

    expect(client.isConnected()).toBe(true);
    expect(client.getConnectionReport().socket.reloginError).toBeUndefined();
  });

  it('stops retrying a rejected password, and refresh_world_data tries once more', async () => {
    const dead = fakeSocket(world('old'));
    const client = await connectOn(dead);
    vi.mocked(authenticateFoundry).mockRejectedValue(
      new Error('FoundryVTT authentication failed (HTTP 401): JOIN.ErrorInvalidPassword'),
    );

    dropAndReconnect(dead);
    dead.fire('session', null);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(authenticateFoundry).toHaveBeenCalledTimes(2);

    await expect(client.refreshWorldData()).rejects.toThrow('HTTP 401');
    expect(authenticateFoundry).toHaveBeenCalledTimes(3);
  });

  it('stays unauthenticated and keeps retrying when a connection test fails', async () => {
    const dead = fakeSocket(world('old'));
    const client = await connectOn(dead);
    vi.mocked(authenticateFoundry).mockRejectedValue(new Error('world not started'));
    dropAndReconnect(dead);
    dead.fire('session', null);
    await flush();

    await expect(client.testConnection()).rejects.toThrow('world not started');

    await expect(client.endCombat('combat0000000001')).rejects.toThrow('active Socket.IO');
    expect(client.getConnectionReport().socket.unauthenticated).toBe(true);
    const fresh = fakeSocket(world('restarted'));
    vi.mocked(authenticateFoundry).mockResolvedValue({ session: 'session-2', userId: 'user' });
    await vi.advanceTimersByTimeAsync(5_000);
    fresh.fire('session', { userId: 'user' });
    await flush();
    expect(client.isConnected()).toBe(true);
  });

  it('leaves a live connection alone when a second login fails', async () => {
    const socket = fakeSocket(world('old'));
    const client = await connectOn(socket);
    vi.mocked(authenticateFoundry).mockRejectedValue(new Error('refused'));

    await expect(client.testConnection()).rejects.toThrow('refused');
    await vi.advanceTimersByTimeAsync(3_600_000);

    expect(client.isConnected()).toBe(true);
    expect(authenticateFoundry).toHaveBeenCalledTimes(2);
  });

  it('does not schedule retries after a failed first connect', async () => {
    vi.mocked(authenticateFoundry).mockRejectedValue(new Error('refused'));
    const client = new FoundryClient({
      baseUrl: 'http://localhost:30000',
      username: 'gm',
      password: 'secret',
    });

    await expect(client.connect()).rejects.toThrow('refused');
    await vi.advanceTimersByTimeAsync(3_600_000);

    expect(authenticateFoundry).toHaveBeenCalledTimes(1);
  });

  it('does not reconnect after an explicit disconnect during a re-login', async () => {
    const dead = fakeSocket(world('old'));
    const client = await connectOn(dead);
    let finishLogin: (value: { session: string; userId: string }) => void = () => {};
    vi.mocked(authenticateFoundry).mockReturnValue(
      new Promise((resolve) => {
        finishLogin = resolve;
      }),
    );

    dropAndReconnect(dead);
    dead.fire('session', null);
    await client.disconnect();
    finishLogin({ session: 'session-2', userId: 'user' });
    await vi.advanceTimersByTimeAsync(3_600_000);

    expect(io).toHaveBeenCalledTimes(1);
    expect(client.isConnected()).toBe(false);
  });
});

describe('configuration', () => {
  it('says that an empty password counts as unset (#275)', async () => {
    const client = new FoundryClient({
      baseUrl: 'http://localhost:30000',
      username: 'gm',
      password: '',
    });

    await expect(client.testConnection()).rejects.toThrow(
      'An empty FOUNDRY_PASSWORD counts as unset',
    );
    expect(authenticateFoundry).not.toHaveBeenCalled();
  });

  it('makes no retry with retryAttempts 0', async () => {
    const client = new FoundryClient({ baseUrl: 'http://localhost:30000', retryAttempts: 0 });
    const get = vi.fn().mockRejectedValue(new Error('down'));
    (client as unknown as { http: { get: typeof get } }).http = { get };

    await expect(client.get('/x')).rejects.toThrow('down');

    expect(get).toHaveBeenCalledTimes(1);
  });
});
