import { afterAll, beforeAll, describe, it } from 'vitest';
import { LiveVerificationError, loadLiveConfiguration } from './config.js';
import type { LiveHarnessRun, LiveVerificationHarness } from './harness.js';

const configuration = loadLiveConfiguration();

if (!configuration.enabled) {
  describe('live provider/session/catalog verification', () => {
    it.skip(configuration.reason, () => {});
  });
} else {
  describe('live provider/session/catalog verification (read-only)', {
    concurrent: false,
    shuffle: false,
  }, () => {
    let harness: LiveVerificationHarness | undefined;
    let run: LiveHarnessRun | undefined;
    let teardownRequested = false;
    const current = () => {
      if (!harness) {
        throw new LiveVerificationError('startup', 'Live verification did not complete startup.');
      }
      return harness;
    };

    beforeAll(async () => {
      // No runtime imports, provider registry or connections without explicit opt-in.
      const { LiveHarnessRun } = await import('./harness.js');
      if (teardownRequested) {
        throw new LiveVerificationError(
          'startup-cancelled',
          'Live startup was cancelled by teardown.',
        );
      }
      run = new LiveHarnessRun();
      harness = await run.open(configuration);
    });

    afterAll(async () => {
      teardownRequested = true;
      await run?.close();
    });

    it('reports every configured target, backend identity and pinned world as ready', async ({
      annotate,
    }) => {
      const evidence = await current().verifyStatus();
      // This allowlisted summary excludes URLs, credentials, labels, world titles,
      // game documents, case arguments and operation results.
      await annotate(JSON.stringify(evidence), 'live-identities-and-versions');
    });

    it('preserves single-target aliases and requires selection for multiple targets', async () => {
      await current().verifyTargetSelection();
    });

    it('keeps concurrent repeated world reads, provenance and available caches target-local', async () => {
      await current().verifyWorldReads();
    });

    if (configuration.readCases.length === 0) {
      it.skip('adapter reads were not configured with FOUNDRY_LIVE_READ_CASES_FILE/JSON', () => {});
    } else {
      for (const index of configuration.readCases.keys()) {
        it(`executes configured adapter read case ${index + 1} with target provenance`, async () => {
          await current().verifyReadCase(index);
        });
      }
    }

    it('rejects a closed target without substituting another configured target', async () => {
      await current().verifyClosedTargetIsolation();
    });
  });
}
