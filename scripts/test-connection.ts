#!/usr/bin/env node

/** Read-only connectivity checks for every configured target. */
import '../src/load-env.js';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { TargetConfig } from '../src/config/targets.js';
import { redactConfiguredSecrets } from '../src/utils/redaction.js';

function errorMessage(error: unknown, targets: readonly TargetConfig[] = []): string {
  let inlineTargets: unknown;
  try {
    inlineTargets = JSON.parse(process.env.FOUNDRY_TARGETS_JSON ?? 'null');
  } catch {
    // The configuration loader reports malformed JSON without echoing its tokens.
  }
  return redactConfiguredSecrets(
    error instanceof Error ? error.message : 'Connection checks failed',
    { targets, environment: process.env, inlineTargets },
  );
}

export async function testConnection(): Promise<void> {
  console.log('FoundryVTT MCP connection checks\n');
  let targets: readonly TargetConfig[] = [];
  try {
    // Keep configuration and provider imports inside the error boundary: even
    // startup failures must use the same credential redaction as live checks.
    const { config } = await import('../src/config/index.js');
    targets = config.targets;
    const [{ loadProviderRegistry }, { FoundrySessionManager }] = await Promise.all([
      import('../src/providers/registry.js'),
      import('../src/sessions/index.js'),
    ]);
    const registry = await loadProviderRegistry(targets.map((target) => target.provider));
    const sessions = new FoundrySessionManager([...targets], {
      monitorIntervalMs: 0,
      providerFactory: registry.create,
    });
    await checkSessions(sessions, targets);
  } catch (error) {
    throw new Error(errorMessage(error, targets));
  }
}

async function checkSessions(
  sessions: import('../src/sessions/index.js').FoundrySessionManager,
  targets: readonly TargetConfig[],
): Promise<void> {
  let failures = 0;
  try {
    await sessions.start();
    for (const session of sessions.all()) {
      const status = session.status();
      console.log(`Target: ${status.target_id} (${status.providerDetails.label})`);
      console.log(`State: ${status.state}`);
      if (status.world) {
        console.log(`World: ${status.world.id} / system: ${status.system?.id ?? 'unknown'}`);
      }
      if (status.state !== 'ready') {
        failures++;
        console.log(
          `Connection failed: ${redactConfiguredSecrets(status.error ?? 'Target is unavailable', targets)}\n`,
        );
        continue;
      }
      console.log(`Capabilities: ${status.capabilities.join(', ')}`);
      if (
        session.provider.capabilities.has('core.read') &&
        session.provider.supportsTool?.('search_actors') !== false
      ) {
        try {
          const actors = await session.run((provider) => provider.searchActors({ limit: 3 }));
          console.log(`Actor read succeeded: ${actors.actors.length} result(s)`);
          if (actors.total === 0) {
            console.log('No actors found (the world may have none)');
          }
        } catch (error) {
          failures++;
          console.log(`Actor read failed: ${errorMessage(error, targets)}`);
        }
      }
      // The historical REST transport must roll on the authenticated server.
      // A local fallback indicates the REST dice endpoint was unavailable.
      if (session.config.provider.kind === 'legacy-rest') {
        try {
          const roll = await session.run((provider) => provider.rollDice('1d20'));
          if (roll.source !== 'server') {
            failures++;
            console.log('REST dice roll failed: the provider fell back to local rolling');
          }
        } catch (error) {
          failures++;
          console.log(`REST dice roll failed: ${errorMessage(error, targets)}`);
        }
      }
      console.log(`Integration status: ${JSON.stringify(status.integrations)}`);
      if (status.integrationError) {
        console.log(
          `Optional integrations unavailable: ${redactConfiguredSecrets(status.integrationError, targets)}`,
        );
      }
      console.log('');
    }
  } finally {
    await sessions.close();
  }
  console.log(`Checked ${targets.length} target(s); ${failures} connection/read failure(s).`);
  process.exitCode = failures > 0 ? 1 : 0;
}

const entrypoint = process.argv[1];
if (entrypoint && realpathSync(entrypoint) === fileURLToPath(import.meta.url)) {
  testConnection().catch((error: unknown) => {
    console.error(errorMessage(error));
    process.exitCode = 1;
  });
}
