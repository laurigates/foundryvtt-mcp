/**
 * Which session and which user the login ends up with, and how it fails.
 */

import axios from 'axios';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('axios');
vi.mock('socket.io-client');
vi.mock('../../utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { authenticateFoundry } = await import('../auth.js');

const URL = 'http://localhost:30000';
const USERS = [
  { _id: 'gmgmgmgmgmgmgmgm', name: 'Gamemaster' },
  { _id: 'aliceAAAAAAAAAAA', name: 'Alice' },
];

type Handler = (...args: unknown[]) => void;

/** A socket whose server sends `event`, and answers getJoinData with `answer`. */
function socketThat(event: string | null, answer?: unknown, payload?: unknown) {
  const handlers = new Map<string, Handler>();
  const socket = {
    on: vi.fn((name: string, handler: Handler) => {
      handlers.set(name, handler);
      if (name === event) {
        queueMicrotask(() => handler(payload));
      }
      return socket;
    }),
    off: vi.fn((name: string, handler: Handler) => {
      if (handlers.get(name) === handler) {
        handlers.delete(name);
      }
    }),
    emit: vi.fn((_event: string, ack: Handler) => ack(answer)),
    disconnect: vi.fn(),
  };
  vi.mocked(io).mockReturnValue(socket as never);
  return { socket, handlers };
}

function cookieFromJoin(cookies: unknown) {
  axios.get = vi.fn().mockResolvedValue({ status: 200, headers: { 'set-cookie': cookies } });
}

beforeEach(() => {
  vi.clearAllMocks();
  cookieFromJoin(['session=abc; Path=/']);
  axios.post = vi.fn().mockResolvedValue({ status: 200, data: { status: 'success' } });
});
afterEach(() => vi.useRealTimers());

describe('session cookie', () => {
  it.each([
    ['a single header', 'session=one; Path=/', 'one'],
    ['the last of several', ['session=old', 'theme=dark', 'session=new; HttpOnly'], 'new'],
  ])('is read from %s', async (_name, cookies, session) => {
    cookieFromJoin(cookies);
    expect((await authenticateFoundry(URL, USERS[1]._id, 'pw')).session).toBe(session);
  });

  it.each([
    ['none is set', undefined, 'No session cookie returned'],
    ['only others are set', ['mysession=x', 'theme=dark'], 'Could not extract session cookie'],
  ])('fails the login when %s', async (_name, cookies, message) => {
    cookieFromJoin(cookies);
    await expect(authenticateFoundry(URL, USERS[1]._id, 'pw')).rejects.toThrow(message);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('accepts the join page or a redirect, nothing else', async () => {
    await authenticateFoundry(URL, USERS[1]._id, 'pw');
    const accepts = vi.mocked(axios.get).mock.calls[0]?.[1]?.validateStatus;
    expect([200, 302, 301, 404, 500].map((status) => accepts?.(status))).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});

describe('display name to user id', () => {
  it('finds the named user, not the first one, and closes the lookup socket', async () => {
    const { socket, handlers } = socketThat('session', { users: USERS });
    expect((await authenticateFoundry(URL, 'aLICE', 'pw')).userId).toBe('aliceAAAAAAAAAAA');
    expect(socket.disconnect).toHaveBeenCalledOnce();
    expect([...handlers.keys()]).toEqual([]);
  });

  it.each(['aliceAAAAAAAAAAAx', 'x-aliceAAAAAAAAAAA'])(
    'looks up %s, which only resembles an id',
    async (name) => {
      socketThat('session', { users: USERS });
      await expect(authenticateFoundry(URL, name, 'pw')).rejects.toThrow(
        `User "${name}" not found`,
      );
      expect(axios.post).not.toHaveBeenCalled();
    },
  );

  it.each([[undefined], [{}], [{ users: 'Alice' }]])('fails on the answer %j', async (answer) => {
    socketThat('session', answer);
    await expect(authenticateFoundry(URL, 'Alice', 'pw')).rejects.toThrow(
      'getJoinData returned no users',
    );
  });

  it('reports a refused connection and closes the socket', async () => {
    const { socket, handlers } = socketThat('connect_error', undefined, new Error('refused'));
    await expect(authenticateFoundry(URL, 'Alice', 'pw')).rejects.toThrow(
      'connection failed during user resolution: refused',
    );
    expect(socket.disconnect).toHaveBeenCalledOnce();
    expect([...handlers.keys()]).toEqual([]);
  });

  it('gives up on a server that never answers', async () => {
    vi.useFakeTimers();
    const { socket, handlers } = socketThat(null);
    const login = expect(authenticateFoundry(URL, 'Alice', 'pw')).rejects.toThrow(
      'Timeout resolving user ID',
    );
    await vi.advanceTimersByTimeAsync(10_000);
    await login;
    expect(socket.disconnect).toHaveBeenCalledOnce();
    expect([...handlers.keys()]).toEqual([]);
  });
});

describe('POST /join answer', () => {
  it('counts a redirect to the game as success', async () => {
    axios.post = vi.fn().mockResolvedValue({ status: 200, data: { redirect: '/game' } });
    expect((await authenticateFoundry(URL, USERS[1]._id, 'pw')).userId).toBe(USERS[1]._id);
  });

  it.each([
    [{ redirect: '/join' }, 'Unknown error'],
    [undefined, 'Unknown error'],
    [' JOIN.ErrorInvalidPassword\n', '(HTTP 401): JOIN.ErrorInvalidPassword'],
  ])('rejects %j', async (data, message) => {
    axios.post = vi.fn().mockResolvedValue({ status: 401, data });
    await expect(authenticateFoundry(URL, USERS[1]._id, 'pw')).rejects.toThrow(message);
  });
});
