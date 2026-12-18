import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const entrypoint = fileURLToPath(new URL('../index.ts', import.meta.url));
const tsxLoader = createRequire(import.meta.url).resolve('tsx');

describe('MCP process startup diagnostics', () => {
  it('redacts configured external credentials from a real factory failure and its stack', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'foundry-startup-'));
    try {
      const modulePath = join(directory, 'provider.mjs');
      await writeFile(
        modulePath,
        `export const providerPlugin = {
        apiVersion: 1,
        id: 'startup-fixture',
        createProvider(config) {
          const key = config.options.apiKey;
          const error = new Error('Factory rejected key ' + key + ' encoded ' + encodeURIComponent(key));
          error.stack += '\\nFixture stack credential: ' + key;
          throw error;
        }
      };`,
      );
      const apiKey = 'startup-fixture-private-key?/%';
      const environment = { ...process.env };
      for (const key of Object.keys(environment)) {
        if (key.startsWith('FOUNDRY_') || key.startsWith('MCP_')) {
          delete environment[key];
        }
      }
      Object.assign(environment, {
        NODE_ENV: 'test',
        LOG_LEVEL: 'error',
        FOUNDRY_TARGETS_JSON: JSON.stringify({
          version: 1,
          targets: [
            {
              id: 'fixture',
              integrationsEnabled: false,
              provider: {
                kind: 'external',
                id: 'startup-fixture',
                modulePath,
                options: { apiKey },
              },
            },
          ],
        }),
      });

      // Execute the actual entry point, registry loader and logger. The local
      // factory fails before any transport exists; no network is involved.
      const result = spawnSync(process.execPath, ['--import', tsxLoader, entrypoint], {
        cwd: directory,
        env: environment,
        encoding: 'utf8',
        timeout: 10000,
      });

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain('Server startup failed');
      expect(result.stderr).toContain('Factory rejected key [redacted] encoded [redacted]');
      expect(result.stderr).toContain('Fixture stack credential: [redacted]');
      expect(result.stderr).not.toContain(apiKey);
      expect(result.stderr).not.toContain(encodeURIComponent(apiKey));
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
