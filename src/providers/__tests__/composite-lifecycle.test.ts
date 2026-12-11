import { setImmediate } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompositeProvider } from '../composite.js';
import { ProviderError } from '../errors.js';
import { RestApiProvider } from '../rest-api.js';
import { SocketIOProvider } from '../socketio.js';

function composite() {
  return new CompositeProvider({
    kind: 'composite',
    core: { kind: 'socketio', baseUrl: 'http://native.test' },
    execution: {
      kind: 'rest-api',
      contract: 'foundry-mcp-named-v1',
      runtimePath: '/named',
      relayUrl: 'http://runtime.test',
      apiKey: 'fixture-key',
      clientId: 'fixture-client',
    },
  });
}

afterEach(() => vi.restoreAllMocks());

describe('Composite provider cleanup', () => {
  it('reports runtime cleanup failure after the native cleanup has settled', async () => {
    let finishNative!: () => void;
    const nativeStopped = new Promise<void>((resolve) => {
      finishNative = resolve;
    });
    const native = vi
      .spyOn(SocketIOProvider.prototype, 'disconnect')
      .mockImplementation(() => nativeStopped);
    const failure = new Error('Runtime cleanup failed');
    const runtime = vi.spyOn(RestApiProvider.prototype, 'disconnect').mockRejectedValue(failure);
    const closing = composite().disconnect();
    const rejected = expect(closing).rejects.toMatchObject({ errors: [failure] });
    let settled = false;
    void closing.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    try {
      await setImmediate();
      expect(native).toHaveBeenCalledOnce();
      expect(runtime).toHaveBeenCalledOnce();
      expect(settled).toBe(false);
      finishNative();
      await rejected;
    } finally {
      finishNative();
      await Promise.allSettled([closing, rejected]);
    }
  });

  it('attempts both cleanups when the native provider throws synchronously', async () => {
    const failure = new Error('Synchronous native cleanup failure');
    vi.spyOn(SocketIOProvider.prototype, 'disconnect').mockImplementation(() => {
      throw failure;
    });
    const runtime = vi.spyOn(RestApiProvider.prototype, 'disconnect').mockResolvedValue();
    await expect(composite().disconnect()).rejects.toMatchObject({ errors: [failure] });
    expect(runtime).toHaveBeenCalledOnce();
  });

  it('retains both child failures rather than reporting successful cleanup', async () => {
    const nativeFailure = new Error('Native cleanup failed');
    const runtimeFailure = new Error('Runtime cleanup failed');
    vi.spyOn(SocketIOProvider.prototype, 'disconnect').mockRejectedValue(nativeFailure);
    vi.spyOn(RestApiProvider.prototype, 'disconnect').mockRejectedValue(runtimeFailure);
    await expect(composite().disconnect()).rejects.toMatchObject({
      errors: [nativeFailure, runtimeFailure],
    });
  });

  it('settles an in-flight native connection before cleaning up a synchronous runtime failure', async () => {
    let finishNative!: () => void;
    vi.spyOn(SocketIOProvider.prototype, 'connect').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishNative = resolve;
        }),
    );
    const failure = new Error('Runtime connect threw synchronously');
    vi.spyOn(RestApiProvider.prototype, 'connect').mockImplementation(() => {
      throw failure;
    });
    const native = vi.spyOn(SocketIOProvider.prototype, 'disconnect').mockResolvedValue();
    const runtime = vi.spyOn(RestApiProvider.prototype, 'disconnect').mockResolvedValue();
    const connecting = composite().connect();
    const rejected = expect(connecting).rejects.toBe(failure);
    let settled = false;
    void connecting.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    try {
      await setImmediate();
      expect(settled).toBe(false);
      expect(native).not.toHaveBeenCalled();
      finishNative();
      await rejected;
      expect(native).toHaveBeenCalledOnce();
      expect(runtime).toHaveBeenCalledOnce();
    } finally {
      finishNative();
      await Promise.allSettled([connecting, rejected]);
    }
  });

  it('preserves the connection rejection when best-effort cleanup also fails', async () => {
    const failure = new ProviderError('execution_rejected', 'Native connection rejected');
    vi.spyOn(SocketIOProvider.prototype, 'connect').mockRejectedValue(failure);
    vi.spyOn(RestApiProvider.prototype, 'connect').mockResolvedValue();
    const native = vi
      .spyOn(SocketIOProvider.prototype, 'disconnect')
      .mockRejectedValue(new Error('Native cleanup failed'));
    const runtime = vi.spyOn(RestApiProvider.prototype, 'disconnect').mockResolvedValue();
    await expect(composite().connect()).rejects.toBe(failure);
    expect(native).toHaveBeenCalledOnce();
    expect(runtime).toHaveBeenCalledOnce();
  });
});
