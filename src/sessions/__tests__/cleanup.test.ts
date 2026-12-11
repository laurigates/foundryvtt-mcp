import { afterEach, describe, expect, it, vi } from 'vitest';
import { SocketIOProvider } from '../../providers/socketio.js';
import { FoundrySession, type SessionIntegrations } from '../session.js';

function sessionFixture() {
  const provider = new SocketIOProvider({ kind: 'socketio', baseUrl: 'http://native.test' });
  const integrations: SessionIntegrations = {
    reconcile: vi.fn(async () => {}),
    getTools: () => [],
    list: () => [],
    has: () => false,
    call: vi.fn(async () => null),
    close: vi.fn(async () => {}),
  };
  const session = new FoundrySession(
    {
      id: 'fixture',
      provider: { kind: 'socketio', baseUrl: 'http://native.test' },
      writeEnabled: false,
      integrationsEnabled: false,
    },
    provider,
    { integrationFactory: () => integrations, monitorIntervalMs: 0 },
  );
  return { session, provider, integrations };
}

afterEach(() => vi.restoreAllMocks());

describe('Session cleanup failures', () => {
  it('reports an integration cleanup failure even when both provider disconnects succeed', async () => {
    const { session, provider, integrations } = sessionFixture();
    const failure = new Error('Integration cleanup failed');
    vi.mocked(integrations.close).mockRejectedValue(failure);
    const disconnect = vi.spyOn(provider, 'disconnect').mockResolvedValue();
    const first = session.close();
    const second = session.close();
    expect(second).toBe(first);
    await expect(first).rejects.toMatchObject({ errors: [failure] });
    await expect(second).rejects.toMatchObject({ errors: [failure] });
    expect(session.state).toBe('closed');
    expect(disconnect).toHaveBeenCalledTimes(2);
    expect(integrations.close).toHaveBeenCalledOnce();
  });

  it('retains an initial disconnect failure when the final disconnect succeeds', async () => {
    const { session, provider } = sessionFixture();
    const failure = new Error('Initial cleanup failed');
    const disconnect = vi
      .spyOn(provider, 'disconnect')
      .mockRejectedValueOnce(failure)
      .mockResolvedValue();
    await expect(session.close()).rejects.toMatchObject({ errors: [failure] });
    expect(disconnect).toHaveBeenCalledTimes(2);
  });

  it('attempts provider cleanup when integration cleanup throws synchronously', async () => {
    const { session, provider, integrations } = sessionFixture();
    const failure = new Error('Synchronous integration cleanup failure');
    vi.mocked(integrations.close).mockImplementation(() => {
      throw failure;
    });
    const disconnect = vi.spyOn(provider, 'disconnect').mockResolvedValue();
    await expect(session.close()).rejects.toMatchObject({ errors: [failure] });
    expect(disconnect).toHaveBeenCalledTimes(2);
  });

  it('retains all cleanup failures including the final disconnect', async () => {
    const { session, provider, integrations } = sessionFixture();
    const failures = [new Error('Integration cleanup'), new Error('Initial disconnect')];
    const finalFailure = new Error('Final disconnect');
    vi.mocked(integrations.close).mockRejectedValue(failures[0]);
    const disconnect = vi
      .spyOn(provider, 'disconnect')
      .mockRejectedValueOnce(failures[1])
      .mockRejectedValueOnce(finalFailure);
    await expect(session.close()).rejects.toMatchObject({ errors: [...failures, finalFailure] });
    expect(disconnect).toHaveBeenCalledTimes(2);
  });
});
