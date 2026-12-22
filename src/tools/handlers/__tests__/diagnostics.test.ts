/**
 * @fileoverview Unit tests for diagnostics handlers — get_recent_logs
 * filtering plus the get_system_health / get_health_status reports.
 */

import { describe, expect, it, vi } from 'vitest';
import type { DiagnosticsClient } from '../../../diagnostics/client.js';
import type { LogEntry, LogSearchParams, SystemHealth } from '../../../diagnostics/types.js';
import { SystemHealthSchema } from '../../../diagnostics/types.js';
import type { ConnectionReport, FoundryClient } from '../../../foundry/client.js';
import { DiagnosticSystem } from '../../../utils/diagnostics.js';
import {
  handleDiagnoseErrors,
  handleGetHealthStatus,
  handleGetRecentLogs,
  handleGetSystemHealth,
} from '../diagnostics.js';

// Minimal LogEntry factory
function makeEntry(
  level: LogEntry['level'],
  timestamp: string,
  message = 'test message',
): LogEntry {
  return { timestamp, level, message, source: 'foundry' };
}

// Build a mock DiagnosticsClient that returns a fixed log list
function mockClient(logs: LogEntry[]): DiagnosticsClient {
  return {
    getRecentLogs: vi.fn().mockResolvedValue({ logs, total: logs.length }),
  } as unknown as DiagnosticsClient;
}

// Extract log lines from the MCP response text
function extractLines(result: Awaited<ReturnType<typeof handleGetRecentLogs>>): string[] {
  const text =
    (result as { content: Array<{ type: string; text: string }> }).content[0]?.text ?? '';
  // Lines after the header block (the blank line following "Since:")
  const body = text.split('\n\n').slice(1).join('\n\n').trim();
  return body === 'No log entries found.' ? [] : body.split('\n').filter(Boolean);
}

const now = new Date('2024-06-01T12:00:00.000Z').getTime();

// Sample dataset — 10 entries spanning different levels and times
const SAMPLE_LOGS: LogEntry[] = [
  makeEntry('error', new Date(now - 9000).toISOString(), 'error msg 1'),
  makeEntry('warn', new Date(now - 8000).toISOString(), 'warn msg 1'),
  makeEntry('info', new Date(now - 7000).toISOString(), 'info msg 1'),
  makeEntry('log', new Date(now - 6000).toISOString(), 'log msg 1'),
  makeEntry('error', new Date(now - 5000).toISOString(), 'error msg 2'),
  makeEntry('warn', new Date(now - 4000).toISOString(), 'warn msg 2'),
  makeEntry('info', new Date(now - 3000).toISOString(), 'info msg 2'),
  makeEntry('error', new Date(now - 2000).toISOString(), 'error msg 3'),
  makeEntry('info', new Date(now - 1000).toISOString(), 'info msg 3'),
  makeEntry('warn', new Date(now - 500).toISOString(), 'warn msg 3'),
];

describe('handleGetRecentLogs', () => {
  describe('default behavior (no filters)', () => {
    it('returns all entries when no args supplied', async () => {
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({}, client);
      const lines = extractLines(result);
      expect(lines).toHaveLength(SAMPLE_LOGS.length);
    });
  });

  describe('limit', () => {
    it('slices to the requested limit', async () => {
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ limit: 3 }, client);
      const lines = extractLines(result);
      expect(lines).toHaveLength(3);
    });

    it('returns all entries when limit exceeds dataset size', async () => {
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ limit: 500 }, client);
      const lines = extractLines(result);
      expect(lines).toHaveLength(SAMPLE_LOGS.length);
    });

    it('clamps to hard upper bound of 1000', async () => {
      // Build 1100 entries
      const bigLogs = Array.from({ length: 1100 }, (_, i) =>
        makeEntry('info', new Date(now + i * 1000).toISOString(), `msg ${i}`),
      );
      const client = mockClient(bigLogs);
      const result = await handleGetRecentLogs({ limit: 9999 }, client);
      const lines = extractLines(result);
      expect(lines).toHaveLength(1000);
    });
  });

  describe('level filter', () => {
    it('returns only error entries when level is "error"', async () => {
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ level: 'error' }, client);
      const lines = extractLines(result);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).toMatch(/\*\*ERROR\*\*/);
      }
    });

    it('returns only warn entries when level is "warn"', async () => {
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ level: 'warn' }, client);
      const lines = extractLines(result);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).toMatch(/\*\*WARN\*\*/);
      }
    });

    it('handles level as array, returning only matching entries', async () => {
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ level: ['error', 'warn'] }, client);
      const lines = extractLines(result);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).toMatch(/\*\*(ERROR|WARN)\*\*/);
      }
    });

    it('ignores unrecognized level and returns all entries', async () => {
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ level: 'bogus' }, client);
      const lines = extractLines(result);
      // unrecognized level → no filter applied → all entries returned (up to default limit 20)
      expect(lines).toHaveLength(SAMPLE_LOGS.length);
    });

    it('does not throw when level is unrecognized', async () => {
      const client = mockClient(SAMPLE_LOGS);
      await expect(handleGetRecentLogs({ level: 'INVALID_LEVEL' }, client)).resolves.toBeDefined();
    });
  });

  describe('since filter', () => {
    it('returns empty array when since is a future timestamp', async () => {
      const futureTimestamp = new Date(now + 99_999_000).toISOString();
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ since: futureTimestamp }, client);
      const lines = extractLines(result);
      expect(lines).toHaveLength(0);
    });

    it('returns only entries at or after the since timestamp', async () => {
      // Only the last 3 entries are within -3000ms of now
      const sinceTimestamp = new Date(now - 3000).toISOString();
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ since: sinceTimestamp }, client);
      const lines = extractLines(result);
      // entries at -3000, -2000, -1000, -500 should pass (timestamp >= since)
      expect(lines.length).toBeGreaterThanOrEqual(1);
      // none of the earlier entries should appear
      for (const line of lines) {
        const match = line.match(/\[([^\]]+)\]/);
        if (match?.[1]) {
          const entryMs = Date.parse(match[1]);
          expect(entryMs).toBeGreaterThanOrEqual(Date.parse(sinceTimestamp));
        }
      }
    });

    it('ignores unparseable since and returns all entries', async () => {
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ since: 'not-a-date' }, client);
      const lines = extractLines(result);
      expect(lines).toHaveLength(SAMPLE_LOGS.length);
    });

    it('does not throw when since is unparseable', async () => {
      const client = mockClient(SAMPLE_LOGS);
      await expect(handleGetRecentLogs({ since: '!!invalid!!' }, client)).resolves.toBeDefined();
    });
  });

  describe('combined filters', () => {
    it('applies level and limit together', async () => {
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ level: 'error', limit: 2 }, client);
      const lines = extractLines(result);
      expect(lines).toHaveLength(2);
      for (const line of lines) {
        expect(line).toMatch(/\*\*ERROR\*\*/);
      }
    });

    it('applies since and level together', async () => {
      // Only errors at or after -5000ms
      const sinceTimestamp = new Date(now - 5000).toISOString();
      const client = mockClient(SAMPLE_LOGS);
      const result = await handleGetRecentLogs({ level: 'error', since: sinceTimestamp }, client);
      const lines = extractLines(result);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).toMatch(/\*\*ERROR\*\*/);
      }
    });
  });

  describe('request to the bridge (foundryvtt-local-rest-api#44)', () => {
    /** Filters like `DiagnosticsAPI.getRecentLogs`: filter first, then the newest `lines`. */
    function bridgeClient(buffer: LogEntry[]) {
      const getRecentLogs = vi.fn(async (params: LogSearchParams = {}) => {
        const { lines = 50, level, since } = params;
        const logs = buffer
          .filter((entry) => !level || entry.level === level)
          .filter((entry) => !since || Date.parse(entry.timestamp) > Date.parse(since))
          .slice(-lines);
        return { logs, total: logs.length };
      });
      return { client: { getRecentLogs } as unknown as DiagnosticsClient, getRecentLogs };
    }
    const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000).toISOString();
    const buffer = [
      makeEntry('error', at(400), 'old error'),
      makeEntry('warn', at(399), 'old warning'),
      ...Array.from({ length: 100 }, (_, i) => makeEntry('info', at(300 - i), `info ${i}`)),
    ];

    it('finds an error that is older than the 50 newest entries', async () => {
      const { client, getRecentLogs } = bridgeClient(buffer);
      const lines = extractLines(await handleGetRecentLogs({ level: 'error' }, client));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('old error');
      expect(getRecentLogs).toHaveBeenCalledWith({ lines: 20, level: 'error' });
    });

    it('searches the whole buffer for several levels, which the bridge cannot filter', async () => {
      const { client, getRecentLogs } = bridgeClient(buffer);
      const lines = extractLines(await handleGetRecentLogs({ level: ['error', 'warn'] }, client));
      expect(lines).toHaveLength(2);
      expect(getRecentLogs).toHaveBeenCalledWith({ lines: 1000 });
    });

    it('does not send a level the bridge rejects', async () => {
      const { client, getRecentLogs } = bridgeClient(buffer);
      await handleGetRecentLogs({ level: 'debug' }, client);
      expect(getRecentLogs).toHaveBeenCalledWith({ lines: 1000 });
    });

    it('returns the newest entries, not the oldest', async () => {
      const lines = extractLines(await handleGetRecentLogs({ limit: 2 }, mockClient(SAMPLE_LOGS)));
      expect(lines[0]).toContain('info msg 3');
      expect(lines[1]).toContain('warn msg 3');
    });

    it('includes an entry at exactly `since`, which the bridge excludes', async () => {
      const { client } = bridgeClient(SAMPLE_LOGS);
      const lines = extractLines(
        await handleGetRecentLogs({ since: new Date(now - 1000).toISOString() }, client),
      );
      expect(lines).toHaveLength(2);
    });
  });

  describe('empty source', () => {
    it('returns "No log entries found." when source has no logs', async () => {
      const client = mockClient([]);
      const result = await handleGetRecentLogs({}, client);
      const text =
        (result as { content: Array<{ type: string; text: string }> }).content[0]?.text ?? '';
      expect(text).toContain('No log entries found.');
    });
  });
});

// ============================================================================
// System health handlers (#216)
//
// `SystemHealthSchema.parse()` strips unknown keys, so the fixtures below are
// deliberately run through the real schema: anything the handlers read must be
// a field the schema actually declares, or it will be `undefined` here just as
// it is in production.
// ============================================================================

function makeHealth(overrides: Record<string, unknown> = {}): SystemHealth {
  return SystemHealthSchema.parse({
    timestamp: '2024-06-01T12:00:00.000Z',
    server: {
      foundryVersion: '12.331',
      systemVersion: 'dnd5e 3.3.1',
      worldId: 'test-world',
      uptime: 7320, // 2h 2m
    },
    users: { total: 5, active: 3, gm: 1 },
    modules: { total: 50, active: 35 },
    performance: {
      memory: {
        rss: 209_715_200, // 200 MB
        heapTotal: 67_108_864, // 64 MB
        heapUsed: 47_185_920, // 45 MB
        external: 1_048_576,
        arrayBuffers: 524_288,
      },
      connectedClients: 3,
    },
    logs: { bufferSize: 500, recentErrors: 2, recentWarnings: 5, errorRate: 0.004 },
    status: 'healthy',
    ...overrides,
  });
}

function healthClient(health: SystemHealth): DiagnosticsClient {
  return {
    getSystemHealth: vi.fn().mockResolvedValue(health),
  } as unknown as DiagnosticsClient;
}

function getText(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content[0]?.text ?? '';
}

describe('handleGetSystemHealth', () => {
  it('renders the nested values the schema actually defines', async () => {
    const text = getText(await handleGetSystemHealth({}, healthClient(makeHealth())));

    expect(text).toContain('**Overall Status:** healthy');
    expect(text).toContain('**Reported At:** 2024-06-01T12:00:00.000Z');
    // server.*
    expect(text).toContain('12.331');
    expect(text).toContain('dnd5e 3.3.1');
    expect(text).toContain('test-world');
    expect(text).toContain('**Uptime:** 2h 2m');
    // users.* / modules.*
    expect(text).toContain('3 active / 5 total');
    expect(text).toContain('1 GM');
    expect(text).toContain('35 active / 50 installed');
    // performance.*
    expect(text).toContain('**Connected Clients:** 3');
    expect(text).toContain('45 MB used / 64 MB total');
    expect(text).toContain('200 MB');
    // logs.*
    expect(text).toContain('**Recent Errors:** 2');
    expect(text).toContain('**Recent Warnings:** 5');
    expect(text).toContain('**Buffer:** 500 entries');
    expect(text).toContain('**Error Rate:** 0.4%');
  });

  it('prints the bridge error-rate fraction as a rounded percentage (#348)', async () => {
    const logs = {
      bufferSize: 399,
      recentErrors: 4,
      recentWarnings: 0,
      errorRate: 0.010025062656641603,
    };
    const text = getText(await handleGetSystemHealth({}, healthClient(makeHealth({ logs }))));
    expect(text).toContain('**Error Rate:** 1.0%');
  });

  it('renders no "N/A" placeholders for a fully populated payload', async () => {
    const text = getText(await handleGetSystemHealth({}, healthClient(makeHealth())));
    expect(text).not.toContain('N/A');
  });

  it('drops metrics the diagnostics schema has no field for', async () => {
    const text = getText(await handleGetSystemHealth({}, healthClient(makeHealth())));

    // No CPU/disk/throughput/response-time field exists anywhere in SystemHealthSchema
    expect(text).not.toMatch(/CPU/i);
    expect(text).not.toMatch(/Disk/i);
    expect(text).not.toMatch(/Throughput/i);
    expect(text).not.toMatch(/Response Time/i);
  });

  it('omits optional server uptime rather than printing a placeholder', async () => {
    const health = makeHealth({
      server: { foundryVersion: '12.331', systemVersion: 'dnd5e 3.3.1', worldId: 'test-world' },
    });

    const text = getText(await handleGetSystemHealth({}, healthClient(health)));

    expect(text).not.toContain('**Uptime:**');
    expect(text).not.toContain('N/A');
    expect(text).toContain('**Overall Status:** healthy');
  });

  it('omits memory lines when performance.memory is absent', async () => {
    const health = makeHealth({ performance: { connectedClients: 7 } });

    const text = getText(await handleGetSystemHealth({}, healthClient(health)));

    expect(text).toContain('**Connected Clients:** 7');
    expect(text).not.toContain('MB');
    expect(text).not.toContain('N/A');
  });

  it('reports a critical status verbatim', async () => {
    const text = getText(
      await handleGetSystemHealth({}, healthClient(makeHealth({ status: 'critical' }))),
    );
    expect(text).toContain('**Overall Status:** critical');
  });
});

describe('handleGetHealthStatus', () => {
  function worldClient(
    connected: boolean,
    stale = false,
    report: ConnectionReport = {
      mode: 'socket',
      socket: { used: true, connected },
      rest: { configured: false },
    },
  ): FoundryClient {
    return {
      isConnected: () => connected,
      isWorldDataStale: () => stale,
      getConnectionReport: () => report,
      checkUnansweredRest: vi.fn(),
      getWorldInfo: vi.fn().mockResolvedValue({
        id: 'test-world',
        title: 'Test World',
        description: '',
        system: 'dnd5e',
        coreVersion: '12.331',
        systemVersion: '3.3.1',
        playtime: 0,
        created: '2024-01-01T00:00:00.000Z',
        modified: '2024-06-01T00:00:00.000Z',
      }),
    } as unknown as FoundryClient;
  }

  it('renders real world and system-health values, not placeholders', async () => {
    const text = getText(
      await handleGetHealthStatus({}, worldClient(true), healthClient(makeHealth())),
    );

    expect(text).toContain('✅ Connected');
    expect(text).toContain('**Title:** Test World');
    expect(text).toContain('**System:** dnd5e');
    expect(text).toContain('**Core Version:** 12.331');
    expect(text).toContain('**Status:** healthy');
    expect(text).toContain('**Uptime:** 2h 2m');
    expect(text).toContain('3 active / 5 total');
    expect(text).toContain('45 MB');
    expect(text).toContain('**Recent Errors:** 2');
    expect(text).not.toContain('N/A');
  });

  it('drops the unbacked CPU and playtime lines', async () => {
    const text = getText(
      await handleGetHealthStatus({}, worldClient(true), healthClient(makeHealth())),
    );

    expect(text).not.toMatch(/CPU/i);
    expect(text).not.toMatch(/Playtime/i);
  });

  it('degrades gracefully when system health is unavailable', async () => {
    const failing = {
      getSystemHealth: vi.fn().mockRejectedValue(new Error('no REST module')),
    } as unknown as DiagnosticsClient;

    const text = getText(await handleGetHealthStatus({}, worldClient(false), failing));

    expect(text).toContain('❌ Disconnected');
    expect(text).toContain('**Title:** Test World');
    expect(text).toContain('ℹ️ Not available');
  });

  it('degrades gracefully when world info is unavailable', async () => {
    const failingWorld = {
      isConnected: () => false,
      isWorldDataStale: () => false,
      checkUnansweredRest: vi.fn(),
      getConnectionReport: (): ConnectionReport => ({
        mode: 'socket',
        socket: { used: true, connected: false },
        rest: { configured: false },
      }),
      getWorldInfo: vi.fn().mockRejectedValue(new Error('not connected')),
    } as unknown as FoundryClient;

    const text = getText(await handleGetHealthStatus({}, failingWorld, healthClient(makeHealth())));

    expect(text).toContain('ℹ️ Not available');
    expect(text).toContain('**Status:** healthy');
  });

  /**
   * #217's second impact bullet: after the socket drops, reads keep being
   * served from the cache. Rendering that snapshot with no marker presents a
   * point-in-time copy as though it were live — and after an automatic
   * reconnect the connection line reads "✅ Connected" again while the cache is
   * still missing every broadcast from the outage.
   */
  it('marks the world section stale when the cache is no longer being kept live', async () => {
    const text = getText(
      await handleGetHealthStatus({}, worldClient(true, true), healthClient(makeHealth())),
    );

    expect(text).toMatch(/stale/i);
    expect(text).toContain('refresh_world_data');
    // Still rendered — a flagged answer beats no answer.
    expect(text).toContain('**Title:** Test World');
  });

  it('leaves the world section unmarked while the cache is live', async () => {
    const text = getText(
      await handleGetHealthStatus({}, worldClient(true), healthClient(makeHealth())),
    );

    expect(text).not.toMatch(/stale/i);
    expect(text).not.toContain('refresh_world_data');
  });

  describe('both connections (dual transport)', () => {
    it('reports Socket.IO and the REST bridge separately', async () => {
      const text = getText(
        await handleGetHealthStatus(
          {},
          worldClient(true, false, {
            mode: 'dual',
            socket: { used: true, connected: true },
            rest: { configured: true, baseUrl: 'http://bridge:3030', reachable: true, state: 'ok' },
          }),
          healthClient(makeHealth()),
        ),
      );

      expect(text).toContain('**Transport:** Socket.IO + REST bridge (dual)');
      expect(text).toContain('**Socket.IO:** ✅ Connected');
      expect(text).toContain('**REST bridge:** ✅ Reachable (http://bridge:3030)');
    });

    it('reports an unreachable bridge with its last error, Socket.IO still connected', async () => {
      const text = getText(
        await handleGetHealthStatus(
          {},
          worldClient(true, false, {
            mode: 'dual',
            socket: { used: true, connected: true },
            rest: {
              configured: true,
              baseUrl: 'http://bridge:3030',
              reachable: false,
              state: 'unreachable',
              lastError: 'connect ECONNREFUSED',
            },
          }),
          {
            getSystemHealth: vi.fn().mockRejectedValue(new Error('down')),
          } as unknown as DiagnosticsClient,
        ),
      );

      expect(text).toContain('**Socket.IO:** ✅ Connected');
      expect(text).toContain('**REST bridge:** ❌ Unreachable: connect ECONNREFUSED');
    });

    function dualReport(rest: ConnectionReport['rest']): ConnectionReport {
      return { mode: 'dual', socket: { used: true, connected: true }, rest };
    }

    it('reports a bridge answering 5xx as reachable but erroring, with its pauses', async () => {
      const text = getText(
        await handleGetHealthStatus(
          {},
          worldClient(
            true,
            false,
            dualReport({
              configured: true,
              baseUrl: 'http://bridge:3030',
              reachable: true,
              state: 'server-error',
              lastError: 'HTTP 500: Failed to communicate with FoundryVTT server',
              paused: [
                {
                  scope: 'system-health',
                  error: 'HTTP 500: Failed to communicate with FoundryVTT server',
                  retryInSeconds: 30,
                },
              ],
            }),
          ),
          {
            getSystemHealth: vi.fn().mockRejectedValue(new Error('500')),
          } as unknown as DiagnosticsClient,
        ),
      );

      expect(text).not.toContain('Unreachable');
      expect(text).toContain(
        '**REST bridge:** ⚠️ Reachable, answering with errors (http://bridge:3030): HTTP 500: Failed to communicate with FoundryVTT server',
      );
      expect(text).toContain(
        '**REST bridge paused:** system-health for 30 s (HTTP 500: Failed to communicate with FoundryVTT server)',
      );
    });

    it('names the missing GM browser when the bridge is up but Foundry never answered (#338)', async () => {
      const client = worldClient(
        true,
        false,
        dualReport({
          configured: true,
          baseUrl: 'http://bridge:3030',
          reachable: true,
          state: 'no-foundry-answer',
          lastError: 'ECONNABORTED: timeout of 15000ms exceeded',
        }),
      );
      const text = getText(
        await handleGetHealthStatus({}, client, {
          getSystemHealth: vi.fn().mockRejectedValue(new Error('timeout')),
        } as unknown as DiagnosticsClient),
      );

      expect(client.checkUnansweredRest).toHaveBeenCalled();
      expect(text).not.toContain('Unreachable');
      expect(text).toContain(
        '⚠️ Reachable, but Foundry did not answer through it (http://bridge:3030): ECONNABORTED: timeout of 15000ms exceeded.',
      );
      expect(text).toContain('Gamemaster is logged in through a browser');
    });

    it('reports a 4xx as a rejected request, not an unreachable bridge', async () => {
      const text = getText(
        await handleGetHealthStatus(
          {},
          worldClient(
            true,
            false,
            dualReport({
              configured: true,
              baseUrl: 'http://bridge:3030',
              reachable: true,
              state: 'rejected',
              lastError: 'HTTP 404',
            }),
          ),
          healthClient(makeHealth()),
        ),
      );

      expect(text).not.toContain('Unreachable');
      expect(text).toContain(
        '**REST bridge:** ⚠️ Reachable, last request rejected (http://bridge:3030): HTTP 404',
      );
      expect(text).not.toContain('REST bridge paused');
    });

    it('reports an incompatible answer as an unusable response', async () => {
      const text = getText(
        await handleGetHealthStatus(
          {},
          worldClient(
            true,
            false,
            dualReport({
              configured: true,
              baseUrl: 'http://bridge:3030',
              reachable: true,
              state: 'invalid-response',
              lastError: 'no envelope',
            }),
          ),
          healthClient(makeHealth()),
        ),
      );

      expect(text).toContain(
        '**REST bridge:** ⚠️ Reachable, unusable response (http://bridge:3030): no envelope',
      );
    });

    it('names a whole-bridge pause', async () => {
      const text = getText(
        await handleGetHealthStatus(
          {},
          worldClient(
            true,
            false,
            dualReport({
              configured: true,
              baseUrl: 'http://bridge:3030',
              reachable: false,
              state: 'unreachable',
              lastError: 'connect ECONNREFUSED',
              paused: [{ scope: 'bridge', error: 'connect ECONNREFUSED', retryInSeconds: 12 }],
            }),
          ),
          healthClient(makeHealth()),
        ),
      );

      expect(text).toContain(
        '**REST bridge paused:** all bridge calls for 12 s (connect ECONNREFUSED)',
      );
    });

    it('says when the bridge is not configured', async () => {
      const text = getText(
        await handleGetHealthStatus({}, worldClient(true), healthClient(makeHealth())),
      );

      expect(text).toContain('**Transport:** Socket.IO');
      expect(text).toContain('**REST bridge:** not configured');
    });

    it('marks REST-only mode as deprecated and Socket.IO as unused', async () => {
      const text = getText(
        await handleGetHealthStatus(
          {},
          worldClient(true, false, {
            mode: 'rest',
            socket: { used: false, connected: false },
            rest: { configured: true, baseUrl: 'http://bridge:3030', reachable: true, state: 'ok' },
          }),
          healthClient(makeHealth()),
        ),
      );

      expect(text).toContain('REST only (deprecated)');
      expect(text).toContain('**Socket.IO:** not used');
    });
  });
});

describe('handleDiagnoseErrors (#318)', () => {
  const bridge = { configured: true, baseUrl: 'http://bridge:3030' } as const;
  const DIAGNOSIS = {
    timestamp: '2026-12-22T12:00:00.000Z',
    timeframe: '3600 seconds',
    summary: {
      totalErrors: 3,
      uniqueErrors: 2,
      categories: { TypeError: 2, 'Network Error': 1 },
    },
    recentErrors: [
      {
        timestamp: '2026-12-22T11:58:00.000Z',
        level: 'error' as const,
        message: 'TypeError: x is undefined',
        source: 'module' as const,
      },
      {
        timestamp: '2026-12-22T11:59:00.000Z',
        level: 'error' as const,
        message: 'Network Error while loading tiles',
        source: 'foundry' as const,
      },
    ],
    suggestions: [
      { category: 'TypeError', suggestion: 'Check for undefined variables', priority: 'high' },
    ],
    healthScore: 95,
  };

  function diagnose(
    report: ConnectionReport,
    diagnoseErrors: () => Promise<unknown> = async () => DIAGNOSIS,
    args: { category?: string } = {},
    stale = false,
  ) {
    const client = {
      isWorldDataStale: () => stale,
      getConnectionReport: () => report,
      checkUnansweredRest: vi.fn(),
    } as unknown as FoundryClient;
    const spy = vi.fn(diagnoseErrors);
    const diagnosticsClient = { diagnoseErrors: spy } as unknown as DiagnosticsClient;
    return handleDiagnoseErrors(args, new DiagnosticSystem(client), client, diagnosticsClient).then(
      (result) => ({ text: getText(result), spy }),
    );
  }

  const healthyDual: ConnectionReport = {
    mode: 'dual',
    socket: { used: true, connected: true },
    rest: { ...bridge, reachable: true, state: 'ok' },
  };

  it('reports the errors Foundry logged and no connection problem', async () => {
    const { text, spy } = await diagnose(healthyDual);

    expect(spy).toHaveBeenCalledWith(3600);
    expect(text).toContain('✅ No problems found');
    expect(text).toContain('3 error(s), 2 distinct');
    expect(text).toContain('- TypeError: 2');
    expect(text).toContain('Network Error while loading tiles');
    expect(text).toContain('Check for undefined variables (TypeError, high priority)');
  });

  it('narrows the listing, not the totals, to a category', async () => {
    const { text } = await diagnose(healthyDual, undefined, { category: 'network' });

    expect(text).toContain('**Category Filter:** network');
    expect(text).toContain('3 error(s), 2 distinct');
    expect(text).toContain('Network Error while loading tiles');
    expect(text).not.toContain('TypeError');
  });

  it('says when no listed entry matches the category', async () => {
    const { text } = await diagnose(healthyDual, undefined, { category: 'permission' });
    expect(text).toContain('None of the latest entries match "permission".');
  });

  it('names no category when none was given and the bridge lists no entries', async () => {
    const { text } = await diagnose(healthyDual, async () => ({ ...DIAGNOSIS, recentErrors: [] }));
    expect(text).toContain('3 error(s), 2 distinct');
    expect(text).not.toContain('undefined"');
  });

  it('says the error log was not checked without a bridge, instead of reporting none', async () => {
    const { text, spy } = await diagnose({
      mode: 'socket',
      socket: { used: true, connected: true },
      rest: { configured: false },
    });

    expect(spy).not.toHaveBeenCalled();
    expect(text).toContain('Not checked.');
    expect(text).toContain('FOUNDRY_REST_URL');
    expect(text).not.toContain('0 error(s)');
  });

  it('does not call the connections healthy when the bridge answer was unreadable', async () => {
    const { text } = await diagnose(healthyDual, async () => {
      throw new Error('Failed to diagnose errors: summary is required');
    });

    expect(text).toContain('Not checked. Failed to diagnose errors: summary is required');
    expect(text).toContain('The bridge sent an answer this server cannot read');
    expect(text).not.toContain('No problems found');
  });

  it('reports a failed bridge call in both parts', async () => {
    const { text } = await diagnose(
      {
        ...healthyDual,
        rest: {
          ...bridge,
          reachable: false,
          state: 'unreachable',
          lastError: 'connect ECONNREFUSED',
        },
      },
      async () => {
        throw new Error('Failed to diagnose errors: The REST bridge is unavailable');
      },
    );

    expect(text).toContain(
      '⚠️ **REST bridge:** The bridge server does not answer: connect ECONNREFUSED',
    );
    expect(text).toContain('Not checked. Failed to diagnose errors');
    expect(text).not.toContain('No problems found');
  });
});
