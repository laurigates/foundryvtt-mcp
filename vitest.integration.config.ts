import { configDefaults, defineConfig } from 'vitest/config';

/**
 * Live tiers are separate projects. Only the legacy `live` project has the
 * server-wait global setup. `parity` has its own opt-in environment, while
 * `providers-live` uses exclusively FOUNDRY_LIVE_TARGETS_FILE/JSON and performs
 * read-only session/catalog checks. Select --project providers-live to avoid
 * the legacy mutation suite and its setup. `native-stdio-live` has its own
 * explicit fixture opt-in and starts only the built MCP client/server pair.
 */
const PARITY_SPEC = 'tests/integration/parity.integration.test.ts';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 120000,
    pool: 'forks',
    // Vitest 4 removed test.poolOptions; the previous
    // poolOptions.forks.singleFork is now maxWorkers + isolate (run the
    // integration suite serially in one process against the single shared
    // FoundryVTT instance). See https://vitest.dev/guide/migration#pool-rework
    maxWorkers: 1,
    isolate: false,
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
    },
    // Backend logs can contain response bodies. These suites report only
    // sanitized harness errors and selected evidence annotations.
    onConsoleLog: (_log, _type, entity) =>
      !['providers-live', 'native-stdio-live'].includes(entity?.project.name ?? ''),
    // Inline projects inherit the options above (`extends` defaults to true
    // since Vitest 5); a root-level globalSetup would run for every project.
    projects: [
      {
        test: {
          name: 'live',
          include: ['tests/integration/**/*.test.ts'],
          exclude: [...configDefaults.exclude, PARITY_SPEC],
          env: { FOUNDRY_URL: process.env.FOUNDRY_URL || 'http://localhost:30001' },
          globalSetup: ['tests/integration/global-setup.ts'],
        },
      },
      {
        test: {
          name: 'parity',
          include: [PARITY_SPEC],
        },
      },
      {
        test: {
          name: 'providers-live',
          include: ['tests/live/providers.live.test.ts'],
          setupFiles: ['tests/live/initialize.ts'],
          isolate: true,
          testTimeout: 120000,
          sequence: { shuffle: false },
        },
      },
      {
        test: {
          name: 'native-stdio-live',
          include: ['tests/live/native-stdio.live.test.ts'],
          setupFiles: ['tests/live/initialize.ts'],
          isolate: true,
          sequence: { shuffle: false },
        },
      },
    ],
  },
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
});
