import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadLiveConfiguration, withInertLoggerConfiguration } from '../../tests/live/config.js';
import { loadTargetConfiguration } from '../config/targets.js';

const target = {
  id: 'bridge',
  label: 'Read-only bridge',
  expectedWorldId: 'fixture-world',
  provider: {
    kind: 'local-rest-api',
    baseUrl: 'http://bridge.example.invalid',
    apiKeyEnv: 'FIXTURE_LIVE_API_KEY',
  },
};

function environment(targets: unknown[] = [target]): NodeJS.ProcessEnv {
  return {
    FOUNDRY_LIVE_TARGETS_JSON: JSON.stringify({ version: 1, targets }),
    FIXTURE_LIVE_API_KEY: 'fixture-value-never-logged',
  };
}

describe('explicit live verification configuration', () => {
  it('skips without opt-in and ignores ordinary production target settings', () => {
    const configuration = loadLiveConfiguration({
      FOUNDRY_TARGETS_FILE: '/must-not-read/ordinary-targets.json',
      FOUNDRY_TARGETS_JSON: '{ invalid ordinary settings',
      FOUNDRY_URL: 'http://must-not-contact.example.invalid',
    });
    expect(configuration).toEqual({
      enabled: false,
      reason: 'Set FOUNDRY_LIVE_TARGETS_FILE or FOUNDRY_LIVE_TARGETS_JSON to opt in.',
    });
  });

  it('uses the real target parser and only explicitly referenced credentials', () => {
    const env = environment();
    const configuration = loadLiveConfiguration({
      ...env,
      FOUNDRY_TARGETS_FILE: '/must-not-read/ordinary-targets.json',
      FOUNDRY_TARGETS_JSON: '{ invalid ordinary settings',
      FOUNDRY_WRITE_ENABLED: 'true',
    });
    if (!configuration.enabled) {
      throw new Error('Explicit fixture targets were skipped');
    }
    expect(configuration.targets).toEqual(
      loadTargetConfiguration({ ...env, FOUNDRY_TARGETS_JSON: env.FOUNDRY_LIVE_TARGETS_JSON }),
    );
    expect(configuration.targets[0]?.writeEnabled).toBe(false);
    expect(configuration.readCases).toEqual([]);
  });

  it('reads only the explicitly selected live file', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'foundry-live-config-'));
    try {
      const path = join(directory, 'targets.json');
      await writeFile(path, JSON.stringify([target]), { mode: 0o600 });
      const configuration = loadLiveConfiguration({
        FOUNDRY_LIVE_TARGETS_FILE: path,
        FOUNDRY_TARGETS_FILE: '/must-not-read/ordinary-targets.json',
        FIXTURE_LIVE_API_KEY: 'fixture-key',
      });
      expect(configuration.enabled).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('validates the published multi-provider template through the production parser', async () => {
    const json = await readFile(
      new URL('../../examples/live-targets.example.json', import.meta.url),
      'utf8',
    );
    const configuration = loadLiveConfiguration({
      FOUNDRY_LIVE_TARGETS_JSON: json,
      LIVE_NATIVE_USERNAME: 'fixture-user',
      LIVE_NATIVE_PASSWORD: 'fixture-password',
      LIVE_LOCAL_API_KEY: 'fixture-local-key',
      LIVE_THREEHATS_API_KEY: 'fixture-relay-key',
    });
    if (!configuration.enabled) {
      throw new Error('Explicit fixture targets were skipped');
    }
    expect(configuration.targets.map((entry) => entry.provider.kind)).toEqual([
      'socketio',
      'local-rest-api',
      'threehats',
    ]);
    expect(configuration.targets.every((entry) => !entry.writeEnabled)).toBe(true);
  });

  it('requires a configured world identity even for a single live target', () => {
    const { expectedWorldId: _pin, ...unpinned } = target;
    expect(() => loadLiveConfiguration(environment([unpinned]))).toThrow(/expectedWorldId/);
    expect(() =>
      loadLiveConfiguration(environment([{ ...target, expectedWorldId: '   ' }])),
    ).toThrow(/expectedWorldId/);
  });

  it('accepts and normalizes an explicit provider-level world pin', () => {
    const { expectedWorldId, ...unpinned } = target;
    const configuration = loadLiveConfiguration(
      environment([{ ...unpinned, provider: { ...target.provider, expectedWorldId } }]),
    );
    if (!configuration.enabled) {
      throw new Error('Explicit fixture targets were skipped');
    }
    expect(configuration.targets[0]?.expectedWorldId).toBe('fixture-world');
  });

  it('rejects a write-enabled target instead of silently changing its permissions', () => {
    expect(() => loadLiveConfiguration(environment([{ ...target, writeEnabled: true }]))).toThrow(
      /writeEnabled/,
    );
  });

  it.each([
    { FOUNDRY_LIVE_TARGETS_JSON: '' },
    { FOUNDRY_LIVE_TARGETS_JSON: '{ private-malformed-fixture-value' },
    { FOUNDRY_LIVE_TARGETS_JSON: '[]' },
    { FOUNDRY_LIVE_TARGETS_FILE: '' },
    {
      FOUNDRY_LIVE_TARGETS_JSON: '[]',
      FOUNDRY_LIVE_TARGETS_FILE: '/must-not-read/ambiguous.json',
    },
  ])('fails an explicitly configured invalid source without echoing its input', (env) => {
    expect(() => loadLiveConfiguration(env)).toThrow(/live target configuration/i);
    try {
      loadLiveConfiguration(env);
    } catch (error) {
      expect(String(error)).not.toContain('private-malformed-fixture-value');
      expect(String(error)).not.toContain('/must-not-read/');
    }
  });

  it('fails missing credentials and invalid provider fields with redacted diagnostics', () => {
    const env = environment();
    delete env.FIXTURE_LIVE_API_KEY;
    expect(() => loadLiveConfiguration(env)).toThrow(/target schema.*environment references/);
    const invalid = environment([
      { ...target, provider: { ...target.provider, privateUnknownField: 'private-fixture-value' } },
    ]);
    expect(() => loadLiveConfiguration(invalid)).toThrow(/target schema/);
    try {
      loadLiveConfiguration(invalid);
    } catch (error) {
      expect(String(error)).not.toContain('private-fixture-value');
    }
  });

  it('treats configured adapter cases without targets as a failure, not a skip', () => {
    expect(() => loadLiveConfiguration({ FOUNDRY_LIVE_READ_CASES_JSON: '[]' })).toThrow(
      /require explicit live targets/,
    );
  });

  it('validates explicit adapter cases without inventing operation handlers', () => {
    const configuration = loadLiveConfiguration({
      ...environment(),
      FOUNDRY_LIVE_READ_CASES_JSON: JSON.stringify([
        {
          target_id: 'bridge',
          operation: 'module_example_get_items',
          arguments: { actor_uuid: 'Actor.fixture' },
          expectedResult: [],
        },
      ]),
    });
    if (!configuration.enabled) {
      throw new Error('Explicit fixture targets were skipped');
    }
    expect(configuration.readCases).toHaveLength(1);
    expect(configuration.readCases[0]?.expectedResult).toEqual([]);
    for (const cases of [
      [],
      [{ target_id: 'unknown', operation: 'operation', arguments: {} }],
      [{ target_id: 'bridge', operation: 'operation', arguments: [], readOnly: false }],
      'private-invalid-fixture-case',
    ]) {
      expect(() =>
        loadLiveConfiguration({
          ...environment(),
          FOUNDRY_LIVE_READ_CASES_JSON: JSON.stringify(cases),
        }),
      ).toThrow(/live read cases/i);
    }
  });

  it('isolates logger bootstrap without consuming ordinary files or changing credential references', async () => {
    const env: NodeJS.ProcessEnv = {
      ...environment(),
      FOUNDRY_TARGETS_FILE: '/must-not-read/ordinary-targets.json',
      FOUNDRY_TARGETS_JSON: 'ordinary-fixture-value',
      CACHE_MAX_SIZE: 'invalid-ordinary-cache-setting',
    };
    const before = { ...env };
    await withInertLoggerConfiguration(env, async () => {
      const bootstrap = loadTargetConfiguration(env);
      expect(bootstrap?.[0]?.id).toBe('live-bootstrap');
      expect(bootstrap?.[0]?.writeEnabled).toBe(false);
      expect(env.FIXTURE_LIVE_API_KEY).toBe(before.FIXTURE_LIVE_API_KEY);
      expect(env.FOUNDRY_LIVE_TARGETS_JSON).toBe(before.FOUNDRY_LIVE_TARGETS_JSON);
    });
    expect(env).toEqual(before);
    await expect(
      withInertLoggerConfiguration(env, async () => {
        throw new Error('fixture bootstrap failure');
      }),
    ).rejects.toThrow('fixture bootstrap failure');
    expect(env).toEqual(before);
  });
});
