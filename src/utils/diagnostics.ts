/**
 * @fileoverview Connection diagnosis for the `diagnose_errors` tool
 *
 * Turns the client's connection report into findings: what is wrong, on which
 * of the two connections, and what to do about it. What went wrong *inside*
 * Foundry is the bridge's error analysis (`DiagnosticsClient.diagnoseErrors`).
 */

import type { ConnectionReport, FoundryClient, RestPause } from '../foundry/client.js';

const REPO_DOCS = 'https://github.com/laurigates/foundryvtt-mcp/blob/main';
const CONNECTION_DOCS = `${REPO_DOCS}/TROUBLESHOOTING.md#connection-issues`;
const AUTHENTICATION_DOCS = `${REPO_DOCS}/TROUBLESHOOTING.md#authentication-issues`;
const BRIDGE_DOCS = `${REPO_DOCS}/docs/guides/configuration.md#optional-rest-bridge-augment`;

/** One problem with a connection, and what to do about it. */
export interface DiagnosticFinding {
  area: 'Socket.IO' | 'REST bridge' | 'World data';
  /** `error`: the connection does not work; `warning`: it works with limits. */
  severity: 'warning' | 'error';
  problem: string;
  suggestions: string[];
  documentationUrl?: string;
}

/**
 * Diagnoses the connections of the configured transport mode.
 *
 * It reads state the client already has and never logs in again: a second
 * login replaces the live socket, so testing one that way would disturb it. A
 * connected socket is itself proof that the login worked. The one request it
 * may cause is the bridge status check after a timeout (`checkUnansweredRest`).
 */
export class DiagnosticSystem {
  constructor(private readonly foundryClient: FoundryClient) {}

  /**
   * Every problem found, Socket.IO first. Empty when there is none.
   *
   * `unreadableAnswer` is the error of a bridge call the caller made just
   * before. The client counts a call as a success once HTTP does, so an answer
   * of the wrong shape is known only to the caller that parsed it.
   */
  async diagnoseConnections(unreadableAnswer?: string): Promise<DiagnosticFinding[]> {
    await this.foundryClient.checkUnansweredRest();
    const report = this.foundryClient.getConnectionReport();
    const findings: DiagnosticFinding[] = [];

    if (report.socket.used && !report.socket.connected) {
      findings.push({
        area: 'Socket.IO',
        severity: 'error',
        problem: 'Not connected to Foundry. Reads come from the last snapshot; writes are refused.',
        suggestions: [
          'Check that Foundry is running at FOUNDRY_URL and has an active world',
          'Check FOUNDRY_USERNAME (or FOUNDRY_USER_ID) and FOUNDRY_PASSWORD',
          'Run `bun run test-connection` in a checkout, then restart the MCP server if the connection does not come back',
        ],
        documentationUrl: CONNECTION_DOCS,
      });
    }
    if (this.foundryClient.isWorldDataStale()) {
      findings.push({
        area: 'World data',
        severity: 'warning',
        problem: 'The world snapshot missed the changes made while the connection was down.',
        suggestions: ['Run `refresh_world_data` once Socket.IO is connected'],
      });
    }
    const paused = pausedCapabilities(report);
    const bridge = diagnoseBridge(report);
    if (bridge) {
      findings.push(bridge);
    } else if (unreadableAnswer !== undefined && !paused) {
      const rest = {
        ...report.rest,
        state: 'invalid-response',
        lastError: unreadableAnswer,
      } as const;
      const unreadable = diagnoseBridge({ ...report, rest });
      if (unreadable) {
        findings.push(unreadable);
      }
    }
    if (paused) {
      findings.push(paused);
    }
    return findings;
  }
}

/** One pause, as `actor-derived for 30 s (HTTP 500: ...)`. */
export function formatRestPause(pause: RestPause): string {
  const scope = pause.scope === 'bridge' ? 'all bridge calls' : pause.scope;
  return `${scope} for ${pause.retryInSeconds} s (${pause.error})`;
}

/**
 * The capabilities that skip the bridge for now. The last request may have
 * succeeded for another capability, so the bridge state alone hides them. A
 * pause of the whole bridge always comes with a failed last request, which
 * `diagnoseBridge` reports.
 */
function pausedCapabilities({ rest }: ConnectionReport): DiagnosticFinding | undefined {
  const paused = (rest.paused ?? []).filter((pause) => pause.scope !== 'bridge');
  if (paused.length === 0) {
    return undefined;
  }
  return {
    area: 'REST bridge',
    severity: 'warning',
    problem: `Paused after a server error: ${paused.map(formatRestPause).join('; ')}`,
    suggestions: [
      'Keep a Gamemaster logged in through a browser: the module answers from that client',
    ],
    documentationUrl: BRIDGE_DOCS,
  };
}

/** The bridge finding for the last REST request, or undefined when it needs none. */
function diagnoseBridge({ mode, rest }: ConnectionReport): DiagnosticFinding | undefined {
  if (!rest.configured || rest.state === undefined || rest.state === 'ok') {
    return undefined;
  }
  const urlVariable = mode === 'dual' ? 'FOUNDRY_REST_URL' : 'FOUNDRY_REST_URL (or FOUNDRY_URL)';
  const error = rest.lastError ?? 'last request failed';
  const finding = (
    problem: string,
    suggestions: string[],
    documentationUrl = BRIDGE_DOCS,
  ): DiagnosticFinding => ({
    area: 'REST bridge',
    // In dual mode Socket.IO keeps working without the bridge.
    severity: mode === 'dual' ? 'warning' : 'error',
    problem,
    suggestions,
    documentationUrl,
  });

  if (rest.keyRejected) {
    return finding(
      `Authentication failed: ${error}`,
      [
        'Compare FOUNDRY_API_KEY with the key in the module settings in Foundry',
        'Restart the MCP server after changing the key',
      ],
      AUTHENTICATION_DOCS,
    );
  }
  switch (rest.state) {
    case 'unreachable':
      return finding(`The bridge server does not answer: ${error}`, [
        'Check that the bridge server is running',
        `Check ${urlVariable}`,
      ]);
    case 'no-foundry-answer':
    case 'server-error':
      return finding(`The bridge server is up but got no usable answer from Foundry: ${error}`, [
        'Keep a Gamemaster logged in through a browser: the module answers from that client',
        "Check that the module is enabled in the world and its REST API is turned on in the module's settings",
      ]);
    case 'rejected':
      return finding(`The bridge refused the last request: ${error}`, [
        'Update the module and the bridge server to the same release',
      ]);
    case 'invalid-response':
      return finding(`The bridge sent an answer this server cannot read: ${error}`, [
        `Check that ${urlVariable} points at the bridge server, not at Foundry`,
        'Update the module and the bridge server to the same release',
      ]);
  }
}
