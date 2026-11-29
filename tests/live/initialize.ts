import { withInertLoggerConfiguration } from './config.js';

// This isolated Vitest project never bootstraps from an ordinary targets file.
// The cached global configuration is used only by the logger; the session
// live checks receive exclusively their explicit FOUNDRY_LIVE_* configuration.
await withInertLoggerConfiguration(process.env, async () => {
  await import('../../src/utils/logger.js');
});
