import { describe, expect, it, vi } from 'vitest';
import type { ConnectionReport, FoundryClient } from '../../foundry/client.js';
import { DiagnosticSystem } from '../diagnostics.js';

function diagnose(report: ConnectionReport, stale = false) {
  const client = {
    isWorldDataStale: () => stale,
    getConnectionReport: () => report,
    checkUnansweredRest: vi.fn(),
    connect: vi.fn(),
    testConnection: vi.fn(),
  };
  const system = new DiagnosticSystem(client as unknown as FoundryClient);
  return system.diagnoseConnections().then((findings) => ({ findings, client }));
}

function dual(rest: Partial<ConnectionReport['rest']>, connected = true): ConnectionReport {
  return {
    mode: 'dual',
    socket: { used: true, connected },
    rest: { configured: true, baseUrl: 'http://bridge:3030', ...rest },
  };
}

const socketOnly = (connected: boolean): ConnectionReport => ({
  mode: 'socket',
  socket: { used: true, connected },
  rest: { configured: false },
});

describe('DiagnosticSystem.diagnoseConnections', () => {
  it.each([
    ['Socket.IO mode', socketOnly(true)],
    ['dual mode', dual({ state: 'ok', reachable: true })],
    ['dual mode before the first bridge request', dual({})],
  ])('finds nothing in a healthy %s', async (_name, report) => {
    expect((await diagnose(report)).findings).toEqual([]);
  });

  it('never logs in again, which would replace the live socket', async () => {
    const { client } = await diagnose(dual({ state: 'ok' }));
    expect(client.connect).not.toHaveBeenCalled();
    expect(client.testConnection).not.toHaveBeenCalled();
  });

  it('asks why a bridge request went unanswered before reading the report', async () => {
    const { client } = await diagnose(dual({ state: 'ok' }));
    expect(client.checkUnansweredRest).toHaveBeenCalled();
  });

  it('reports a dropped socket and the stale snapshot it leaves', async () => {
    const { findings } = await diagnose(socketOnly(false), true);
    expect(findings.map(({ area, severity }) => [area, severity])).toEqual([
      ['Socket.IO', 'error'],
      ['World data', 'warning'],
    ]);
  });

  it('reports Socket.IO and the bridge separately in dual mode (#329)', async () => {
    const { findings } = await diagnose(
      dual({ state: 'unreachable', lastError: 'connect ECONNREFUSED' }, false),
    );
    expect(findings.map((finding) => finding.area)).toEqual(['Socket.IO', 'REST bridge']);
    expect(findings[1]?.problem).toContain('connect ECONNREFUSED');
  });

  it('reports a rejected key as an authentication failure, not as offline (#318)', async () => {
    const { findings } = await diagnose(
      dual({ state: 'rejected', reachable: true, keyRejected: true, lastError: 'HTTP 401' }),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.problem).toBe('Authentication failed: HTTP 401');
    expect(findings[0]?.suggestions.join(' ')).toContain('FOUNDRY_API_KEY');
    expect(findings[0]?.documentationUrl).toMatch(/#authentication-issues$/);
  });

  it.each([
    ['no-foundry-answer', /Gamemaster logged in through a browser/],
    ['server-error', /Gamemaster logged in through a browser/],
    ['rejected', /same release/],
    ['invalid-response', /points at the bridge server, not at Foundry/],
  ] as const)('suggests a fix for the bridge state %s', async (state, suggestion) => {
    const { findings } = await diagnose(dual({ state, reachable: true }));
    expect(findings[0]?.suggestions.join(' ')).toMatch(suggestion);
    expect(findings[0]?.documentationUrl).toMatch(/#optional-rest-bridge-augment$/);
  });

  it('is an error in REST-only mode, where nothing works without the bridge', async () => {
    const report = {
      mode: 'rest',
      socket: { used: false, connected: false },
      rest: { configured: true, state: 'unreachable' },
    } satisfies ConnectionReport;
    const { findings } = await diagnose(report);
    expect(findings.map(({ area, severity }) => [area, severity])).toEqual([
      ['REST bridge', 'error'],
    ]);
  });
});
