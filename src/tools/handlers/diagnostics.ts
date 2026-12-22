/**
 * @fileoverview Diagnostics and logging tool handlers
 *
 * Handles system diagnostics, logging, and health monitoring.
 */

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import type { DiagnosticsClient } from '../../diagnostics/client.js';
import type { LogEntry, LogSearchParams } from '../../diagnostics/types.js';
import { LogEntrySchema } from '../../diagnostics/types.js';
import type { ConnectionReport, FoundryClient } from '../../foundry/client.js';
import {
  type DiagnosticFinding,
  type DiagnosticSystem,
  formatRestPause,
} from '../../utils/diagnostics.js';
import { withToolError } from './utils.js';

/** Valid log levels recognized by the tool schema */
const VALID_LOG_LEVELS = new Set(['debug', 'info', 'warn', 'error', 'log', 'notification']);

/** Hard upper bound on entries returned; also the most the bridge buffers and returns */
const MAX_LOG_LIMIT = 1000;

/** Levels the bridge records and accepts as a filter; it rejects any other with HTTP 400 */
const BRIDGE_LOG_LEVELS: readonly LogEntry['level'][] = ['log', 'info', 'warn', 'error'];

/**
 * What to ask the bridge for. Without parameters it returns its newest 50
 * entries of any level, so filtering only afterwards misses older matches. It
 * filters by one level; for anything else, fetch the whole buffer.
 */
function recentLogsRequest(
  limit: number,
  levels: Set<string> | null,
  sinceMs: number | null,
): LogSearchParams {
  const level =
    levels?.size === 1 ? BRIDGE_LOG_LEVELS.find((candidate) => levels.has(candidate)) : undefined;
  return {
    lines: levels === null || level ? limit : MAX_LOG_LIMIT,
    ...(level && { level }),
    // The bridge excludes entries at exactly `since`; this tool includes them.
    ...(sinceMs !== null && { since: new Date(sinceMs - 1).toISOString() }),
  };
}

/** Default number of search hits rendered when the caller supplies no limit */
const DEFAULT_SEARCH_LIMIT = 50;

/**
 * Shown whenever `FoundryClient.isWorldDataStale()` is set (#217): the cached
 * world snapshot is still being served, but it stopped following live document
 * changes when the socket dropped and nothing replays the gap.
 */
const STALE_WORLD_DATA_NOTICE =
  '⚠️ **Stale:** this snapshot stopped following live changes when the connection dropped, ' +
  'and document changes made since are missing. Run `refresh_world_data` to resync.';

/**
 * Handles recent log retrieval requests
 *
 * The bridge filters where it can ({@link recentLogsRequest}); every filter is
 * applied again here:
 * - `limit`: keeps the newest entries (default 20, hard cap 1000)
 * - `level`: case-insensitive match against log entry level; unrecognized values are silently ignored
 * - `since`: ISO 8601 timestamp; entries older than this are excluded; unparseable values are silently ignored
 */
export async function handleGetRecentLogs(
  args: {
    limit?: number;
    level?: string | string[];
    since?: string;
  },
  diagnosticsClient: DiagnosticsClient,
) {
  const { limit = 20, level, since } = args;

  // Clamp limit to [1, MAX_LOG_LIMIT]
  const effectiveLimit = Math.min(Math.max(1, Math.floor(limit ?? 20)), MAX_LOG_LIMIT);

  // Normalize level filter: resolve to a Set of valid lowercase level strings, or null if none recognized
  let levelFilter: Set<string> | null = null;
  if (level !== undefined && level !== null) {
    const requested = (Array.isArray(level) ? level : [level])
      .map((l) => l.toLowerCase())
      .filter((l) => VALID_LOG_LEVELS.has(l));
    if (requested.length > 0) {
      levelFilter = new Set(requested);
    }
    // If no recognized levels, levelFilter stays null → all entries pass through
  }

  // Parse since timestamp; ignore if unparseable
  let sinceMs: number | null = null;
  if (since !== undefined && since !== null && since !== '') {
    const parsed = Date.parse(since);
    if (!Number.isNaN(parsed)) {
      sinceMs = parsed;
    }
  }

  return withToolError('get recent logs', async () => {
    const response = await diagnosticsClient.getRecentLogs(
      recentLogsRequest(effectiveLimit, levelFilter, sinceMs),
    );
    let entries = response.logs;

    // Apply level filter
    if (levelFilter !== null) {
      entries = entries.filter((entry) => levelFilter?.has(entry.level.toLowerCase()));
    }

    // Apply since filter
    if (sinceMs !== null) {
      const sinceThreshold = sinceMs;
      entries = entries.filter((entry) => {
        const entryMs = Date.parse(entry.timestamp);
        return !Number.isNaN(entryMs) && entryMs >= sinceThreshold;
      });
    }

    // Apply limit; entries arrive oldest first
    entries = entries.slice(-effectiveLimit);

    const logEntries = entries
      .map((entry) => `[${entry.timestamp}] **${entry.level.toUpperCase()}** ${entry.message}`)
      .join('\n');

    const levelLabel = level ? (Array.isArray(level) ? level.join(', ') : level) : 'All levels';

    return {
      content: [
        {
          type: 'text',
          text: `📋 **Recent Log Entries**
**Filter:** ${levelLabel}
**Limit:** ${effectiveLimit}
**Since:** ${since || 'Beginning'}

${logEntries || 'No log entries found.'}`,
        },
      ],
    };
  });
}

/**
 * Resolves a caller-supplied level string to a level the search endpoint accepts.
 *
 * The tool schema advertises `debug`, which has no counterpart in the log
 * entry level enum; such values are dropped rather than sent upstream.
 *
 * @returns the normalized level, or `undefined` when unsupported/absent
 */
function resolveSearchLevel(level: string | undefined): LogEntry['level'] | undefined {
  if (typeof level !== 'string' || level === '') {
    return undefined;
  }
  const parsed = LogEntrySchema.shape.level.safeParse(level.toLowerCase());
  return parsed.success ? parsed.data : undefined;
}

/**
 * Handles log search requests
 *
 * `searchLogs()` resolves to a `LogSearchResponse` object; matched entries live
 * under `response.logs` and the upstream match count under `response.matches`.
 *
 * - `level`: forwarded to the search request when it names a real log level
 * - `limit`: applied to the rendered entries (default 50, hard cap 1000); it
 *   does not shrink the reported `matches` total
 */
export async function handleSearchLogs(
  args: {
    query: string;
    level?: string;
    limit?: number;
  },
  diagnosticsClient: DiagnosticsClient,
) {
  const { query, level, limit } = args;

  if (!query || typeof query !== 'string') {
    throw new McpError(ErrorCode.InvalidParams, 'Query is required and must be a string');
  }

  const searchLevel = resolveSearchLevel(level);
  const effectiveLimit = Math.min(Math.max(1, limit ?? DEFAULT_SEARCH_LIMIT), MAX_LOG_LIMIT);

  let levelLabel = 'All levels';
  if (searchLevel !== undefined) {
    levelLabel = searchLevel;
  } else if (level) {
    levelLabel = `${level} (unsupported — not applied)`;
  }

  return withToolError('search logs', async () => {
    const response = await diagnosticsClient.searchLogs({
      pattern: query,
      ...(searchLevel !== undefined ? { level: searchLevel } : {}),
    });

    const shown = response.logs.slice(0, effectiveLimit);
    const logEntries = shown
      .map((entry) => `[${entry.timestamp}] **${entry.level.toUpperCase()}** ${entry.message}`)
      .join('\n');

    return {
      content: [
        {
          type: 'text',
          text: `🔍 **Log Search Results**
**Query:** "${query}"
**Level Filter:** ${levelLabel}
**Limit:** ${effectiveLimit}
**Timeframe:** ${response.searchTimeframe}
**Matches:** ${response.matches}
**Showing:** ${shown.length}

${logEntries || 'No matching log entries found.'}`,
        },
      ],
    };
  });
}

/**
 * Formats an uptime in seconds as a compact human-readable duration
 */
function formatUptime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${total % 60}s`;
  }
  return `${total}s`;
}

/**
 * Formats a byte count (as reported by `process.memoryUsage()`) in binary
 * megabytes (MiB, the unit Node.js tooling conventionally labels "MB")
 */
function formatMegabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

/**
 * Handles system health requests
 *
 * Every value rendered here is a field `SystemHealthSchema` actually declares.
 * The schema strips unknown keys, so metrics it does not model (CPU, disk,
 * response time, throughput) cannot be reported and are deliberately absent
 * rather than rendered as a permanent `N/A`. Optional fields (`server.uptime`,
 * `performance.memory`) are omitted when the server does not supply them.
 */
export async function handleGetSystemHealth(
  _args: Record<string, unknown>,
  diagnosticsClient: DiagnosticsClient,
) {
  return withToolError('get system health', async () => {
    const health = await diagnosticsClient.getSystemHealth();
    const { server, users, modules, performance, logs } = health;

    const serverLines = [
      `- **FoundryVTT Version:** ${server.foundryVersion}`,
      `- **Game System:** ${server.systemVersion}`,
      `- **World:** ${server.worldId}`,
    ];
    if (server.uptime !== undefined) {
      serverLines.push(`- **Uptime:** ${formatUptime(server.uptime)}`);
    }

    const performanceLines = [`- **Connected Clients:** ${performance.connectedClients}`];
    if (performance.memory) {
      performanceLines.push(
        `- **Memory (heap):** ${formatMegabytes(performance.memory.heapUsed)} used / ${formatMegabytes(performance.memory.heapTotal)} total`,
        `- **Memory (RSS):** ${formatMegabytes(performance.memory.rss)}`,
      );
    }

    return {
      content: [
        {
          type: 'text',
          text: `🏥 **System Health Status**
**Overall Status:** ${health.status}
**Reported At:** ${health.timestamp}

**Server:**
${serverLines.join('\n')}

**Sessions:**
- **Users:** ${users.active} active / ${users.total} total (${users.gm} GM)
- **Modules:** ${modules.active} active / ${modules.total} installed

**Performance:**
${performanceLines.join('\n')}

**Logs:**
- **Buffer:** ${logs.bufferSize} entries
- **Recent Errors:** ${logs.recentErrors}
- **Recent Warnings:** ${logs.recentWarnings}
- **Error Rate:** ${(logs.errorRate * 100).toFixed(1)}%`,
        },
      ],
    };
  });
}

type ErrorDiagnosis = Awaited<ReturnType<DiagnosticsClient['diagnoseErrors']>>;

/** How far back `diagnose_errors` looks in the bridge's log buffer. */
const DIAGNOSIS_TIMEFRAME_SECONDS = 3600;

function formatFinding(finding: DiagnosticFinding): string {
  const lines = [
    `${finding.severity === 'error' ? '❌' : '⚠️'} **${finding.area}:** ${finding.problem}`,
    ...finding.suggestions.map((suggestion) => `  - ${suggestion}`),
  ];
  if (finding.documentationUrl) {
    lines.push(`  - Guide: ${finding.documentationUrl}`);
  }
  return lines.join('\n');
}

/**
 * The bridge's error analysis. `category` narrows what is listed, not the
 * totals; the bridge returns at most its last 10 entries.
 */
function formatErrorAnalysis(diagnosis: ErrorDiagnosis, category: string | undefined): string {
  const wanted = category?.toLowerCase();
  const matches = (text: string) => wanted === undefined || text.toLowerCase().includes(wanted);
  const { totalErrors, uniqueErrors, categories } = diagnosis.summary;

  const counts = Object.entries(categories)
    .filter(([name]) => matches(name))
    .map(([name, count]) => `- ${name}: ${count}`);
  const entries = diagnosis.recentErrors
    .filter((entry) => matches(entry.message))
    .map((entry) => `- [${entry.timestamp}] ${entry.message}`);
  const suggestions = diagnosis.suggestions
    .filter((entry) => matches(entry.category))
    .map((entry) => `- ${entry.suggestion} (${entry.category}, ${entry.priority} priority)`);

  const sections = [`${totalErrors} error(s), ${uniqueErrors} distinct`];
  if (counts.length > 0) {
    sections.push(`**By category:**\n${counts.join('\n')}`);
  }
  if (entries.length > 0) {
    sections.push(`**Latest:**\n${entries.join('\n')}`);
  } else if (totalErrors > 0 && category !== undefined) {
    sections.push(`None of the latest entries match "${category}".`);
  }
  if (suggestions.length > 0) {
    sections.push(`**Suggestions:**\n${suggestions.join('\n')}`);
  }
  return sections.join('\n\n');
}

/**
 * Handles error diagnosis requests: problems with the MCP's own connections,
 * then the errors Foundry logged in the last hour. A part that could not be
 * checked says so, because "no errors found" would read as a clean result.
 */
export async function handleDiagnoseErrors(
  args: {
    category?: string;
  },
  diagnosticSystem: DiagnosticSystem,
  foundryClient: FoundryClient,
  diagnosticsClient: DiagnosticsClient,
) {
  const category = args.category?.trim() || undefined;

  return withToolError('diagnose errors', async () => {
    let foundryErrors: string;
    let bridgeError: string | undefined;
    if (foundryClient.getConnectionReport().rest.configured) {
      try {
        const diagnosis = await diagnosticsClient.diagnoseErrors(DIAGNOSIS_TIMEFRAME_SECONDS);
        foundryErrors = formatErrorAnalysis(diagnosis, category);
      } catch (error) {
        bridgeError = error instanceof Error ? error.message : 'The REST bridge did not answer';
        foundryErrors = `Not checked. ${bridgeError}`;
      }
    } else {
      foundryErrors =
        "Not checked. Reading Foundry's error log needs the REST bridge (FOUNDRY_API_KEY and FOUNDRY_REST_URL).";
    }

    // After the request above, so the bridge finding reflects it.
    const findings = await diagnosticSystem.diagnoseConnections(bridgeError);

    return {
      content: [
        {
          type: 'text',
          text: `🔧 **Error Diagnosis**
**Category Filter:** ${category ?? 'All categories'}

**Connections:**
${findings.map(formatFinding).join('\n') || '✅ No problems found'}

**Foundry errors in the last hour:**
${foundryErrors}`,
        },
      ],
    };
  });
}

/**
 * Handles comprehensive health status requests
 *
 * The system-health section reads the nested fields `SystemHealthSchema`
 * declares. Playtime is not reported: `getWorldInfo()` has no genuine source
 * for it and hard-codes 0.
 *
 * The world section carries {@link STALE_WORLD_DATA_NOTICE} whenever the cache
 * has stopped following live document changes (#217). Reads keep being served
 * from that snapshot, which is the right call — a flagged answer beats no
 * answer — but rendering it bare presents a point-in-time copy as though it
 * were live. It matters most right after an automatic reconnect, where the
 * connection line legitimately reads "✅ Connected" while the cache is still
 * missing every broadcast the outage swallowed.
 */
const TRANSPORT_LABELS: Readonly<Record<ConnectionReport['mode'], string>> = {
  socket: 'Socket.IO',
  dual: 'Socket.IO + REST bridge (dual)',
  rest: 'REST only (deprecated)',
};

/**
 * The REST line by the state of the last request: no answer at all
 * (unreachable) reads differently from an answer that was an error, so a bridge
 * that is up but has no GM client is not reported as down.
 */
function formatRestState(rest: ConnectionReport['rest']): string {
  const where = rest.baseUrl ? ` (${rest.baseUrl})` : '';
  const error = rest.lastError ?? 'last request failed';
  switch (rest.state) {
    case 'ok':
      return `✅ Reachable${where}`;
    case 'unreachable':
      return `❌ Unreachable: ${error}`;
    case 'no-foundry-answer':
      return (
        `⚠️ Reachable, but Foundry did not answer through it${where}: ${error}. ` +
        'Check that a Gamemaster is logged in through a browser with the module enabled'
      );
    case 'server-error':
      return `⚠️ Reachable, answering with errors${where}: ${error}`;
    case 'rejected':
      return `⚠️ Reachable, last request rejected${where}: ${error}`;
    case 'invalid-response':
      return `⚠️ Reachable, unusable response${where}: ${error}`;
    default:
      return `⏳ Not checked yet${where}`;
  }
}

/**
 * The connection lines of `get_health_status`. The report is read after the
 * world and system-health requests, so the REST line reflects them.
 */
function formatConnectionReport(report: ConnectionReport): string {
  const socket = !report.socket.used
    ? 'not used'
    : report.socket.connected
      ? '✅ Connected'
      : report.socket.unauthenticated
        ? '⚠️ Reconnected, not authenticated: logging in again'
        : '❌ Disconnected';
  const relogin = report.socket.reloginError;

  const lines = [
    `**Transport:** ${TRANSPORT_LABELS[report.mode]}`,
    `**Socket.IO:** ${socket}${relogin === undefined ? '' : ` (last re-login failed: ${relogin})`}`,
    `**REST bridge:** ${report.rest.configured ? formatRestState(report.rest) : 'not configured'}`,
  ];
  const paused = report.rest.paused ?? [];
  if (paused.length > 0) {
    lines.push(`**REST bridge paused:** ${paused.map(formatRestPause).join('; ')}`);
  }
  return lines.join('\n');
}

export async function handleGetHealthStatus(
  _args: Record<string, unknown>,
  foundryClient: FoundryClient,
  diagnosticsClient: DiagnosticsClient,
) {
  return withToolError('get health status', async () => {
    const [worldInfo, systemHealth] = await Promise.all([
      foundryClient.getWorldInfo().catch(() => null),
      diagnosticsClient.getSystemHealth().catch(() => null),
    ]);

    // Tells a bridge that is down from one still waiting for a GM browser.
    await foundryClient.checkUnansweredRest();

    const worldLines = worldInfo
      ? [
          `- **Title:** ${worldInfo.title}`,
          `- **System:** ${worldInfo.system}`,
          `- **Core Version:** ${worldInfo.coreVersion}`,
        ]
      : ['ℹ️ Not available'];
    if (foundryClient.isWorldDataStale()) {
      worldLines.unshift(STALE_WORLD_DATA_NOTICE);
    }

    let healthSection = 'ℹ️ Not available';
    if (systemHealth) {
      const healthLines = [
        `- **Status:** ${systemHealth.status}`,
        `- **Users:** ${systemHealth.users.active} active / ${systemHealth.users.total} total`,
      ];
      if (systemHealth.server.uptime !== undefined) {
        healthLines.push(`- **Uptime:** ${formatUptime(systemHealth.server.uptime)}`);
      }
      if (systemHealth.performance.memory) {
        healthLines.push(
          `- **Memory (heap used):** ${formatMegabytes(systemHealth.performance.memory.heapUsed)}`,
        );
      }
      healthLines.push(
        `- **Recent Errors:** ${systemHealth.logs.recentErrors} (warnings: ${systemHealth.logs.recentWarnings})`,
      );
      healthSection = `\n${healthLines.join('\n')}`;
    }

    return {
      content: [
        {
          type: 'text',
          text: `\u{1FA7A} **Comprehensive Health Status**

**FoundryVTT Connection:**
${foundryClient.isConnected() ? '✅ Connected' : '❌ Disconnected'}
${formatConnectionReport(foundryClient.getConnectionReport())}

**World Information:**
${worldLines.join('\n')}

**System Health:**
${healthSection}`,
        },
      ],
    };
  });
}
