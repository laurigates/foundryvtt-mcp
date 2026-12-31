import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { config, resetConfig } from '../index.js';

const defaultError = z.config().customError;

beforeEach(() => {
  vi.stubEnv('FOUNDRY_TARGETS_FILE', undefined);
  vi.stubEnv('FOUNDRY_TARGETS_JSON', undefined);
  vi.stubEnv('FOUNDRY_URL', 'https://foundry.example');
});

afterEach(() => {
  z.config({ customError: defaultError });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetConfig();
});

function startupFailure() {
  vi.stubEnv('NODE_ENV', 'production');
  const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
  const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
    throw new Error('exit');
  });
  expect(() => config.targets).toThrow('exit');
  expect(exit).toHaveBeenCalledWith(1);
  return stderr.mock.calls.flat().join('\n');
}

describe('configuration diagnostics', () => {
  it('names the invalid setting without printing Zod messages or environment values', () => {
    vi.stubEnv('LOG_LEVEL', 'private-input');
    z.config({ customError: () => 'private-validation-detail' });
    const output = startupFailure();
    expect(output).not.toContain('private-validation-detail');
    expect(output).not.toContain('private-input');
    expect(output).toContain('LOG_LEVEL');
  });

  it('uses a fixed fallback if a validator throws an unexpected error', () => {
    vi.stubEnv('LOG_LEVEL', 'private-input');
    z.config({
      customError: () => {
        throw new Error('private-error-detail');
      },
    });
    const output = startupFailure();
    expect(output).not.toContain('private-');
    expect(output).toContain('Failed to load configuration');
  });

  it('reports a duplicate target without printing its ID or resolved credentials', () => {
    const target = {
      id: 'private-target',
      expectedWorldId: 'private-world',
      url: 'https://foundry.example',
      username: 'gm',
      passwordEnv: 'TEST_PASSWORD',
      apiKeyEnv: 'TEST_BRIDGE_KEY',
      restUrl: 'https://bridge.example',
    };
    vi.stubEnv('TEST_PASSWORD', 'private-password');
    vi.stubEnv('TEST_BRIDGE_KEY', 'private-key');
    vi.stubEnv('FOUNDRY_TARGETS_JSON', JSON.stringify({ targets: [target, target] }));
    const output = startupFailure();
    expect(output).toMatch(/duplicate target id/i);
    expect(output).not.toContain('private-');
    expect(output).not.toContain('TEST_PASSWORD');
    expect(output).not.toContain('TEST_BRIDGE_KEY');
  });
});
