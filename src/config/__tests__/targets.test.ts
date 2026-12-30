import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { config, resetConfig } from '../index.js';

const target = {
  id: 'north',
  expectedWorldId: 'campaign-north',
  url: 'https://north.example',
  username: 'gm',
  passwordEnv: 'NORTH_PASSWORD',
};

afterEach(() => {
  resetConfig();
  vi.unstubAllEnvs();
});

describe('explicit targets', () => {
  it('uses only named credentials and per-target write permissions, without a legacy URL', () => {
    vi.stubEnv('FOUNDRY_URL', undefined);
    vi.stubEnv('FOUNDRY_WRITE_ENABLED', 'true');
    vi.stubEnv('FOUNDRY_API_KEY', 'legacy');
    vi.stubEnv('NORTH_PASSWORD', 'own');
    vi.stubEnv('FOUNDRY_TARGETS_JSON', JSON.stringify({ targets: [target] }));
    expect(config.targets?.[0]).toMatchObject({
      password: 'own',
      writeEnabled: false,
      timeout: 10000,
    });
    expect(config.targets?.[0]?.apiKey).toBeUndefined();
    expect(config.foundry).toBeUndefined();
  });

  it('accepts a versioned file with separate dual-mode credentials', () => {
    const dir = mkdtempSync(join(tmpdir(), 'target-config-'));
    try {
      const file = join(dir, 'targets.json');
      writeFileSync(
        file,
        JSON.stringify({
          version: 1,
          targets: [{ ...target, restUrl: 'http://bridge', apiKeyEnv: 'BRIDGE_KEY' }],
        }),
      );
      vi.stubEnv('NORTH_PASSWORD', 'own');
      vi.stubEnv('BRIDGE_KEY', 'key');
      vi.stubEnv('FOUNDRY_TARGETS_FILE', file);
      expect(config.targets?.[0]?.apiKey).toBe('key');
      resetConfig();
      vi.stubEnv('FOUNDRY_TARGETS_JSON', '{}');
      expect(() => config.targets).toThrow(/only one/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    [],
    [target, target],
    [{ ...target, id: '../other' }],
    [{ ...target, expectedWorldId: ' ' }],
    [{ ...target, passwordEnv: 'MISSING_SECRET' }],
    [{ ...target, apiKey: 'secret' }],
    [{ ...target, restUrl: 'http://bridge' }],
    [{ ...target, writeEnabled: 'true' }],
    [{ ...target, provider: {} }],
    [{ ...target, url: 'file:///path' }],
  ])('refuses invalid targets %#', (...targets) => {
    vi.stubEnv('NORTH_PASSWORD', 'own');
    vi.stubEnv('FOUNDRY_TARGETS_JSON', JSON.stringify({ targets }));
    expect(() => config.targets).toThrow(/target/i);
  });

  it('keeps secrets out of parse errors and never falls back to the environment', () => {
    vi.stubEnv('FOUNDRY_TARGETS_JSON', '{"password":"do-not-print"');
    expect(() => config.targets).toThrow(/^Invalid FOUNDRY_TARGETS_JSON$/);
  });
});
