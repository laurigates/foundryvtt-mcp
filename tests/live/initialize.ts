import { withInertLoggerConfiguration } from './config.js';

// This isolated Vitest project never bootstraps from an ordinary targets file.
// The cached global configuration is used only by the logger; the session
// manager receives exclusively the explicit FOUNDRY_LIVE_TARGETS_* targets.
await withInertLoggerConfiguration(process.env, async () => {
  await import('../../src/utils/logger.js');
});
