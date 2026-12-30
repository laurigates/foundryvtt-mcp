import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectionReport } from '../foundry/client.js';
import { resolveTransportPlan, type TransportSettings } from '../foundry/transport.js';

/**
 * Pins how `bun run test-connection` constructs its FoundryClient and what it
 * reports per transport mode (#231, #329).
 */

const constructed: Array<Record<string, unknown>> = [];
let connected = false;
let restReport: Partial<ConnectionReport['rest']> = {};
let rollSource: 'server' | 'local' = 'local';

vi.mock('../foundry/client.js', () => ({
  FoundryClient: class {
    private readonly plan: ReturnType<typeof resolveTransportPlan>;
    constructor(settings: Record<string, unknown>) {
      constructed.push(settings);
      this.plan = resolveTransportPlan({
        ...settings,
        url: settings.baseUrl,
      } as unknown as TransportSettings);
    }
    getTransportMode = () => this.plan.mode;
    getTransportWarnings = () => this.plan.warnings;
    // False stops the script right after constructing the client.
    testConnection = async () => connected;
    rollDice = async () => ({ total: 12, breakdown: '1d20: [7] + 5', source: rollSource });
    searchActors = async () => ({ actors: [], total: 0 });
    getCurrentScene = async () => ({ name: 'Tavern', width: 100, height: 100 });
    disconnect = async () => {};
    getConnectionReport = (): ConnectionReport => ({
      mode: this.plan.mode,
      socket: { used: this.plan.mode !== 'rest', connected: this.plan.mode !== 'rest' },
      rest: { configured: this.plan.mode !== 'socket', ...restReport },
    });
  },
}));
vi.mock('../utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const foundry: Record<string, unknown> = {};
vi.mock('../config/index.js', () => ({ config: { logLevel: 'error', foundry } }));

const CREDENTIALS = {
  url: 'https://host.example/foundry',
  username: 'gm',
  password: 'secret',
  socketPath: '/foundry/socket.io/',
  timeout: 10000,
};
const DUAL = { ...CREDENTIALS, apiKey: 'key', restUrl: 'http://bridge.example:3030' };

async function run(settings: Record<string, unknown>): Promise<string> {
  Object.assign(foundry, settings);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const { testConnection } = await import('../../scripts/test-connection.js');
  await testConnection();
  return log.mock.calls.map((args) => args.map(String).join(' ')).join('\n');
}

describe('scripts/test-connection.ts', () => {
  beforeEach(() => {
    connected = true;
    restReport = {};
    rollSource = 'local';
  });

  afterEach(() => {
    process.exitCode = undefined;
    vi.restoreAllMocks();
    constructed.length = 0;
    for (const key of Object.keys(foundry)) {
      delete foundry[key];
    }
  });

  it('passes FOUNDRY_SOCKET_PATH to the FoundryClient it builds (#231)', async () => {
    connected = false;
    await run(CREDENTIALS);

    expect(constructed).toHaveLength(1);
    expect(constructed[0]).toMatchObject({
      baseUrl: 'https://host.example/foundry',
      socketPath: '/foundry/socket.io/',
    });
  });

  it('runs a dual configuration in dual mode and reports both connections (#329)', async () => {
    rollSource = 'server';
    restReport = { baseUrl: DUAL.restUrl, state: 'ok' };
    const output = await run(DUAL);

    expect(constructed[0]).toMatchObject({ restUrl: DUAL.restUrl, apiKey: 'key' });
    expect(output).toContain('Transport: 🔌 Socket.IO + 🌐 REST bridge (dual)');
    expect(output).toContain('Data access: ✅ Full worldData');
    expect(output).toContain('Socket.IO: ✅ Connected');
    expect(output).toContain(`REST bridge: ✅ Working (${DUAL.restUrl})`);
    expect(output).not.toContain('deprecated');
  });

  it('passes in dual mode with the bridge down, and names the bridge as the problem', async () => {
    restReport = {
      baseUrl: DUAL.restUrl,
      state: 'unreachable',
      lastError: 'connect ECONNREFUSED',
    };
    const output = await run(DUAL);

    expect(output).toContain('on the local roller');
    expect(output).toContain('Dice rolling: ✅');
    expect(process.exitCode).toBeUndefined();
    expect(output).toContain(`REST bridge: ❌ unreachable (${DUAL.restUrl}): connect ECONNREFUSED`);
  });

  it('warns that a key without FOUNDRY_REST_URL selects REST-only mode', async () => {
    const output = await run({ ...CREDENTIALS, apiKey: 'key' });

    expect(output).toContain('Transport: 🌐 REST only (deprecated)');
    expect(output).toContain('FOUNDRY_REST_URL is not');
    expect(output).toContain('Dice rolling: ❌');
    // The setup wizard reads the outcome from the exit code.
    expect(process.exitCode).toBe(1);
    expect(output).not.toContain('Socket.IO: ');
  });

  it('suggests the bridge only when none is configured', async () => {
    expect(await run(CREDENTIALS)).toContain('💡 Optional: the REST bridge');
    vi.restoreAllMocks();
    expect(await run(DUAL)).not.toContain('💡 Optional');
  });
});
