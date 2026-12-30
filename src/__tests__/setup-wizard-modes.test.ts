import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import dotenv from 'dotenv';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTransportPlan } from '../foundry/transport.js';

/** The setup wizard writes an `.env` that selects the mode the user chose (#329). */

const axiosGet = vi.fn();
vi.mock('axios', () => ({
  default: { get: (...args: unknown[]) => axiosGet(...args), isAxiosError: () => false },
}));
const spawn = vi.fn();
vi.mock('node:child_process', () => ({ spawn: (...args: unknown[]) => spawn(...args) }));
vi.mock('node:readline', () => ({
  createInterface: () => ({ question: vi.fn(), close: vi.fn() }),
}));

const { SetupWizard } = await import('../../scripts/setup-wizard.js');

const PASSWORD = 'pa$&ss';

describe('scripts/setup-wizard.ts transport modes', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wizard-'));
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    axiosGet.mockReset();
    axiosGet.mockResolvedValue({ data: { success: true, data: { title: 'World' } } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Runs steps 3-6 with scripted answers and returns the parsed `.env`. */
  async function setUp(answers: string[]): Promise<Record<string, string>> {
    const wizard = new SetupWizard();
    Reflect.set(wizard, 'config', { foundryUrl: 'http://foundry.test:30000' });
    Reflect.set(wizard, 'question', async () => answers.shift() ?? '');
    Reflect.set(wizard, 'questionHidden', async () => PASSWORD);
    for (const step of [
      'chooseAuthMethod',
      'configureAuthentication',
      'testAuthentication',
      'generateEnvFile',
    ]) {
      await Reflect.apply(Reflect.get(wizard, step), wizard, []);
    }
    return dotenv.parse(readFileSync(join(dir, '.env'), 'utf-8'));
  }

  const modeOf = (env: Record<string, string>) =>
    resolveTransportPlan({
      url: env.FOUNDRY_URL ?? '',
      apiKey: env.FOUNDRY_API_KEY,
      restUrl: env.FOUNDRY_REST_URL,
      username: env.FOUNDRY_USERNAME,
      password: env.FOUNDRY_PASSWORD,
    }).mode;

  it('writes a dual-mode configuration and probes the bridge, not Foundry', async () => {
    const env = await setUp(['2', 'gm', 'http://bridge.test:3030/', 'the-key']);

    expect(env).toMatchObject({
      FOUNDRY_URL: 'http://foundry.test:30000',
      FOUNDRY_USERNAME: 'gm',
      FOUNDRY_API_KEY: 'the-key',
      FOUNDRY_REST_URL: 'http://bridge.test:3030',
    });
    expect(modeOf(env)).toBe('dual');
    expect(axiosGet).toHaveBeenCalledWith(
      'http://bridge.test:3030/api/world',
      expect.objectContaining({ headers: { 'x-api-key': 'the-key' } }),
    );
  });

  it('defaults the bridge URL and still writes the file when the bridge is down', async () => {
    axiosGet.mockRejectedValue(new Error('connect ECONNREFUSED'));
    const env = await setUp(['2', 'gm', '', 'the-key']);

    expect(env.FOUNDRY_REST_URL).toBe('http://localhost:3030');
    expect(modeOf(env)).toBe('dual');
  });

  it('writes Socket.IO mode for credentials only, dropping leftover bridge settings', async () => {
    writeFileSync(
      join(dir, '.env.example'),
      'FOUNDRY_USER_ID=old\nFOUNDRY_PASSWORD=old\nFOUNDRY_API_KEY=old\nFOUNDRY_REST_URL=http://old:3030\n',
    );
    const env = await setUp(['1', 'gm']);

    expect(env).not.toHaveProperty('FOUNDRY_USER_ID');
    expect(env).not.toHaveProperty('FOUNDRY_API_KEY');
    expect(env).not.toHaveProperty('FOUNDRY_REST_URL');
    expect(env.FOUNDRY_PASSWORD).toBe(PASSWORD);
    expect(modeOf(env)).toBe('socket');
  });

  it('defaults an invalid choice to Socket.IO, not to the deprecated mode', async () => {
    expect(modeOf(await setUp(['x', 'gm']))).toBe('socket');
  });

  it('keeps REST-only mode available', async () => {
    const env = await setUp(['3', 'the-key']);
    expect(modeOf(env)).toBe('rest');
    expect(env).not.toHaveProperty('FOUNDRY_USERNAME');
  });

  describe('final validation', () => {
    const validate = async () => {
      const wizard = new SetupWizard();
      await Reflect.apply(Reflect.get(wizard, 'runFinalValidation'), wizard, []);
      return vi.mocked(console.log).mock.calls.flat().join('\n');
    };
    const exitWith = (code: number) =>
      spawn.mockImplementation(() => {
        const child = new EventEmitter();
        queueMicrotask(() => child.emit('exit', code));
        return child;
      });

    afterEach(() => {
      vi.unstubAllEnvs();
      spawn.mockReset();
    });

    it('tests the written .env in a new process, without inherited FOUNDRY_* values', async () => {
      vi.stubEnv('FOUNDRY_USER_ID', 'old-user');
      vi.stubEnv('FOUNDRY_API_KEY', 'old-key');
      exitWith(0);

      const output = await validate();

      const [, args, options] = spawn.mock.calls[0] ?? [];
      expect(args.at(-1)).toMatch(/scripts\/test-connection\.ts$/);
      expect(Object.keys(options.env).filter((key) => key.startsWith('FOUNDRY_'))).toEqual([]);
      expect(options.env.PATH).toBe(process.env.PATH);
      expect(output).toMatch(/Already set in this environment: .*FOUNDRY_USER_ID/);
      expect(output).not.toContain('old-key');
      expect(output).toContain('All systems operational');
    });

    it('does not claim success when the connection test fails', async () => {
      exitWith(1);
      const output = await validate();
      expect(output).toContain('test-connection.ts exited with code 1');
      expect(output).not.toContain('All systems operational');
    });

    it.each([
      [0, undefined, true],
      [1, 1, false],
    ])('ends the setup by the outcome: test exit %i', async (code, exitCode, success) => {
      const previous = process.exitCode;
      process.exitCode = undefined;
      exitWith(code);
      const wizard = new SetupWizard();
      for (const step of [
        'detectFoundryVTT',
        'chooseAuthMethod',
        'configureAuthentication',
        'testAuthentication',
        'generateEnvFile',
      ]) {
        Reflect.set(wizard, step, async () => {});
      }
      Reflect.set(wizard, 'testConnectivity', async () => true);
      try {
        await wizard.run();
        expect(process.exitCode).toBe(exitCode);
      } finally {
        process.exitCode = previous;
      }
      const output = vi.mocked(console.log).mock.calls.flat().join('\n');
      expect(output.includes('Setup completed successfully')).toBe(success);
    });
  });
});
