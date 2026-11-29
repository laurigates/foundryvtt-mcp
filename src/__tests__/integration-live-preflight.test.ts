import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isJoinResponse,
  liveConfiguration,
  waitForJoinEndpoint,
} from '../../tests/integration/global-setup.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.doUnmock('../../src/foundry/client.js');
  vi.resetModules();
  vi.useRealTimers();
});

describe('live test preconditions without network', () => {
  it('requires explicit world credentials instead of a fictional default user', () => {
    expect(() => liveConfiguration({})).toThrow(/explicit world-user/);
    expect(() => liveConfiguration({ FOUNDRY_USERNAME: 'fixture' })).toThrow(/FOUNDRY_PASSWORD/);
    expect(
      liveConfiguration({
        FOUNDRY_URL: 'http://127.0.0.1:32123/foundry/',
        FOUNDRY_USER_ID: 'fixture-user-id',
        FOUNDRY_PASSWORD: 'fixture-password',
        FOUNDRY_SOCKET_PATH: '/foundry/socket.io/',
      }),
    ).toEqual({
      baseUrl: 'http://127.0.0.1:32123/foundry',
      userId: 'fixture-user-id',
      password: 'fixture-password',
      socketPath: '/foundry/socket.io/',
      timeout: 15000,
    });
  });

  it.each([1, 30000])('accepts a positive integer timeout of %s milliseconds', (timeout) => {
    expect(
      liveConfiguration({
        FOUNDRY_USERNAME: 'fixture-user',
        FOUNDRY_PASSWORD: 'fixture-password',
        FOUNDRY_TIMEOUT: String(timeout),
      }).timeout,
    ).toBe(timeout);
  });

  it.each(['', '0', '-1', '1.5', '3e4', ' 30000 ', '30000ms', 'Infinity', '9007199254740993'])(
    'rejects an invalid live timeout: %j',
    (timeout) => {
      expect(() =>
        liveConfiguration({
          FOUNDRY_USERNAME: 'fixture-user',
          FOUNDRY_PASSWORD: 'fixture-password',
          FOUNDRY_TIMEOUT: timeout,
        }),
      ).toThrow('FOUNDRY_TIMEOUT to be a positive integer in milliseconds');
    },
  );

  it('does not include invalid timeout input in the validation error', () => {
    const sentinel = 'private-timeout-sentinel';
    let caught: unknown;
    try {
      liveConfiguration({
        FOUNDRY_USERNAME: 'fixture-user',
        FOUNDRY_PASSWORD: 'fixture-password',
        FOUNDRY_TIMEOUT: sentinel,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(String(caught)).toContain('FOUNDRY_TIMEOUT');
    expect(String(caught)).not.toContain(sentinel);
    expect(JSON.stringify(caught)).not.toContain(sentinel);
    expect(caught).not.toHaveProperty('input');
    expect(caught).not.toHaveProperty('cause');
  });

  it.each([
    ['http://user:private@localhost', 'without credentials'],
    ['http://localhost/?token=private', 'without credentials'],
    ['file:///tmp/runtime', 'HTTP'],
  ])('rejects a URL the HTTP auth path cannot safely use: %s', (url, expected) => {
    expect(() => liveConfiguration({ FOUNDRY_URL: url })).toThrow(expected);
  });

  it('does not retain credential-bearing input from a URL parse error', () => {
    const sentinel = 'private-invalid-url-sentinel';
    let caught: unknown;
    try {
      liveConfiguration({ FOUNDRY_URL: `http://user:${sentinel}@[invalid` });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(String(caught)).toContain('valid HTTP(S) FOUNDRY_URL');
    expect(String(caught)).not.toContain(sentinel);
    expect(JSON.stringify(caught)).not.toContain(sentinel);
    expect(caught).not.toHaveProperty('input');
    expect(caught).not.toHaveProperty('cause');
  });

  it('does not mistake setup redirects or generic success pages for a join session', () => {
    const join = 'http://localhost:30001/foundry/join';
    const cookie = { 'set-cookie': 'session=fixture-session; Path=/; HttpOnly' };
    expect(isJoinResponse(new Response('setup page'), join)).toBe(false);
    expect(
      isJoinResponse(
        new Response(null, { status: 302, headers: { ...cookie, location: '/foundry/setup' } }),
        join,
      ),
    ).toBe(false);
    expect(
      isJoinResponse(
        new Response(null, {
          status: 302,
          headers: { ...cookie, location: 'http://other.test/foundry/join' },
        }),
        join,
      ),
    ).toBe(false);
    expect(isJoinResponse(new Response('join page', { headers: cookie }), join)).toBe(true);
    expect(
      isJoinResponse(
        new Response(null, { status: 302, headers: { ...cookie, location: '/foundry/join' } }),
        join,
      ),
    ).toBe(true);
  });

  it('retains the route prefix and disables automatic redirect following', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response('join page', {
        headers: { 'set-cookie': 'session=fixture-session; Path=/' },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    await waitForJoinEndpoint('http://localhost:32123/foundry/');
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:32123/foundry/join',
      expect.objectContaining({
        redirect: 'manual',
        signal: expect.any(AbortSignal),
        headers: { Origin: 'http://localhost:32123' },
      }),
    );
  });

  it('aborts hung probes within the total startup budget', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(
      (_url: string, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => reject(new Error('fixture request aborted')),
            { once: true },
          );
        }),
    );
    vi.stubGlobal('fetch', fetch);
    const pending = waitForJoinEndpoint('http://localhost:30001', {
      maxWaitMs: 20,
      requestTimeoutMs: 5,
      pollIntervalMs: 5,
    });
    const rejected = expect(pending).rejects.toThrow(/launch the test world/);
    await vi.advanceTimersByTimeAsync(25);
    await rejected;
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.every(([, options]) => options.signal.aborted)).toBe(true);
  });

  it.each([false, true])(
    'closes a failed connection and surfaces cleanup failure=%s',
    async (cleanupFails) => {
      vi.stubEnv('FOUNDRY_URL', 'http://127.0.0.1:32123');
      vi.stubEnv('FOUNDRY_USERNAME', 'fixture-user');
      vi.stubEnv('FOUNDRY_USER_ID', 'fixture-user-id');
      vi.stubEnv('FOUNDRY_PASSWORD', 'fixture-password');
      vi.stubEnv('FOUNDRY_SOCKET_PATH', undefined);
      vi.stubEnv('FOUNDRY_TIMEOUT', '30000');
      const connect = vi.fn().mockRejectedValue(new Error('Fixture connect failed'));
      const disconnect = cleanupFails
        ? vi.fn().mockRejectedValue(new Error('Fixture disconnect failed'))
        : vi.fn().mockResolvedValue(undefined);
      const seen: object[] = [];
      vi.doMock('../../src/foundry/client.js', () => ({
        FoundryClient: class {
          constructor(config: object) {
            seen.push(config);
          }
          connect = connect;
          disconnect = disconnect;
        },
      }));
      const { createTestClient, createConnectedClient } = await import(
        '../../tests/integration/setup.js'
      );
      createTestClient({ username: 'wrong-fixture-user' });
      expect(seen[0]).not.toHaveProperty('userId');
      createTestClient({ userId: 'direct-fixture-id' });
      expect(seen[1]).not.toHaveProperty('username');
      expect(seen).toEqual([
        expect.objectContaining({ timeout: 30000 }),
        expect.objectContaining({ timeout: 30000 }),
      ]);
      await expect(createConnectedClient()).rejects.toThrow(
        cleanupFails ? 'Live connection and its cleanup both failed' : 'Fixture connect failed',
      );
      expect(disconnect).toHaveBeenCalledTimes(1);
    },
  );
});
