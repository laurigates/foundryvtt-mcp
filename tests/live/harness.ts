import { isDeepStrictEqual } from 'node:util';
import { loadProviderRegistry } from '../../src/providers/registry.js';
import type { ProviderConfig } from '../../src/providers/types.js';
import { FoundrySessionManager, type SessionManagerOptions } from '../../src/sessions/manager.js';
import type { SessionContext } from '../../src/sessions/session.js';
import { ToolCatalog } from '../../src/tools/catalog.js';
import { redactConfiguredSecrets } from '../../src/utils/redaction.js';
import { type EnabledLiveConfiguration, type LiveTarget, LiveVerificationError } from './config.js';

export interface LiveTargetEvidence {
  target_id: string;
  provider: string;
  provider_id: string;
  execution_provider_id?: string;
  world_id: string;
  foundry_version: string;
  system_id: string;
  system_version: string;
  session_generation: number;
}

type LiveHarnessOptions = Pick<SessionManagerOptions, 'providerFactory' | 'integrationFactory'>;

function fail(code: string, targetId?: string): never {
  throw new LiveVerificationError(
    code,
    `Live verification failed (${code})${targetId ? ` for target ${targetId}` : ''}. Response details are withheld.`,
  );
}

function check(condition: unknown, code: string, targetId?: string): asserts condition {
  if (!condition) {
    fail(code, targetId);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown, code: string, targetId?: string): Record<string, unknown> {
  check(isRecord(value), code, targetId);
  return value;
}

async function guarded<T>(code: string, targetId: string | undefined, action: () => Promise<T>) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof LiveVerificationError) {
      throw error;
    }
    // Provider errors may contain HTTP bodies, local paths, arguments or keys.
    // Keep neither the original message nor its cause/stack in the test report.
    return fail(code, targetId);
  }
}

function providerId(config: ProviderConfig): string {
  return config.kind === 'external' ? config.id : config.kind;
}

function checkProviderDetails(value: unknown, config: ProviderConfig, targetId: string): void {
  const details = record(value, 'provider-identity', targetId);
  check(
    details.kind === config.kind &&
      details.id === providerId(config) &&
      typeof details.label === 'string' &&
      details.label.trim().length > 0,
    'provider-identity',
    targetId,
  );
  if (config.kind === 'composite') {
    checkProviderDetails(details.core, config.core, targetId);
    checkProviderDetails(details.execution, config.execution, targetId);
  }
}

function evidenceValue(value: unknown, target: LiveTarget): string {
  // Only identifiers/version tokens are evidence. A missing or unexpected value
  // is not turned into a compatibility claim, nor copied into an annotation.
  if (typeof value !== 'string') {
    return 'unreported';
  }
  const safe = redactConfiguredSecrets(value, target.provider);
  return /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/.test(safe) ? safe : 'unreported';
}

function worldUri(targetId: string): string {
  return `foundry://targets/${encodeURIComponent(targetId)}/world/settings`;
}

function checkProvenance(value: unknown, context: SessionContext, target: LiveTarget): void {
  const meta = record(value, 'provenance', target.id);
  check(
    meta.target_id === target.id &&
      meta.world_id === target.expectedWorldId &&
      meta.session_generation === context.session_generation,
    'provenance',
    target.id,
  );
}

async function closeSessions(sessions: FoundrySessionManager): Promise<void> {
  const all = sessions.all();
  // The production manager tolerates individual shutdown failures. A live test
  // must attempt every cleanup and report any rejection, even if disconnected.
  const results = await Promise.allSettled(
    all.map((session) => Promise.resolve().then(() => session.close())),
  );
  for (const [index, result] of results.entries()) {
    check(result.status === 'fulfilled', 'cleanup', all[index]?.config.id);
  }
  for (const session of all) {
    check(!session.provider.isConnected(), 'cleanup', session.config.id);
  }
}

/** Live execution and offline regressions share the actual manager/catalog path. */
export class LiveVerificationHarness {
  readonly catalog: ToolCatalog;

  constructor(
    readonly configuration: EnabledLiveConfiguration,
    readonly sessions: FoundrySessionManager,
  ) {
    this.catalog = new ToolCatalog(sessions);
  }

  async verifyStatus(): Promise<LiveTargetEvidence[]> {
    return guarded('target-status', undefined, async () => {
      const listed = await this.catalog.call('list_targets', {});
      check(!listed.isError, 'target-status');
      const data = record(listed.structuredContent, 'target-status');
      check(Array.isArray(data.targets), 'target-status');
      check(data.targets.length === this.configuration.targets.length, 'target-status');
      const ids = data.targets.map((entry) => record(entry, 'target-status').target_id);
      check(new Set(ids).size === ids.length, 'target-status');
      const evidence: LiveTargetEvidence[] = [];
      for (const target of this.configuration.targets) {
        const session = this.sessions.resolve(target.id);
        check(ids.includes(target.id), 'target-status', target.id);
        check(
          session.state === 'ready' &&
            session.provider.isConnected() &&
            session.environment?.world.id === target.expectedWorldId,
          'preflight',
          target.id,
        );
        const result = await this.catalog.call('get_target_status', { target_id: target.id });
        check(!result.isError, 'target-status', target.id);
        const status = record(
          record(result.structuredContent, 'target-status', target.id).target,
          'target-status',
          target.id,
        );
        check(
          status.target_id === target.id &&
            status.label === (target.label ?? target.id) &&
            status.provider === target.provider.kind &&
            status.state === 'ready' &&
            status.writeEnabled === false &&
            status.generation === session.generation,
          'target-status',
          target.id,
        );
        checkProviderDetails(status.providerDetails, target.provider, target.id);
        const world = record(status.world, 'world-identity', target.id);
        check(world.id === target.expectedWorldId, 'world-identity', target.id);
        const system = record(status.system, 'target-status', target.id);
        evidence.push({
          target_id: evidenceValue(target.id, target),
          provider: target.provider.kind,
          provider_id: evidenceValue(providerId(target.provider), target),
          ...(target.provider.kind === 'composite'
            ? {
                execution_provider_id: evidenceValue(providerId(target.provider.execution), target),
              }
            : {}),
          world_id: evidenceValue(target.expectedWorldId, target),
          foundry_version: evidenceValue(status.foundryVersion, target),
          system_id: evidenceValue(system.id, target),
          system_version: evidenceValue(system.version, target),
          session_generation: session.generation,
        });
      }
      return evidence;
    });
  }

  async readWorld(targetId: string, uri = worldUri(targetId)): Promise<void> {
    await guarded('world-read', targetId, async () => {
      const target = this.configuration.targets.find((entry) => entry.id === targetId);
      check(target, 'world-read', targetId);
      const session = this.sessions.resolve(targetId);
      const context = session.captureContext();
      const result = await this.catalog.readResource(uri);
      session.assertContextCurrent(context);
      checkProvenance(result._meta, context, target);
      check(result.contents.length === 1, 'world-read', targetId);
      const content = result.contents[0];
      check(
        content?.uri === uri && content.mimeType === 'application/json',
        'world-read',
        targetId,
      );
      const data = record(JSON.parse(content.text), 'world-read', targetId);
      check(
        record(data.world, 'world-identity', targetId).id === target.expectedWorldId,
        'world-identity',
        targetId,
      );
    });
  }

  async verifyWorldReads(): Promise<void> {
    // Read every target concurrently, then in reverse order, and check each
    // world's identity and provenance without inspecting private game documents.
    await Promise.all(this.configuration.targets.map((target) => this.readWorld(target.id)));
    await Promise.all(
      [...this.configuration.targets].reverse().map((target) => this.readWorld(target.id)),
    );
    await guarded('cache-isolation', undefined, async () => {
      const owners = new Map<object, string>();
      for (const target of this.configuration.targets) {
        const provider = this.sessions.resolve(target.id).provider;
        const snapshot = provider.getWorldData();
        if (provider.capabilities.has('core.cache')) {
          check(provider.hasWorldData() && snapshot !== null, 'cache-isolation', target.id);
        }
        if (snapshot === null) {
          continue;
        }
        check(snapshot.world.id === target.expectedWorldId, 'cache-isolation', target.id);
        // No mutation is needed to detect shared snapshot/collection ownership.
        for (const value of [snapshot, ...Object.values(snapshot)]) {
          if (value !== null && typeof value === 'object') {
            const owner = owners.get(value);
            check(owner === undefined || owner === target.id, 'cache-isolation', target.id);
            owners.set(value, target.id);
          }
        }
      }
    });
  }

  private async rejectsSelection(action: () => Promise<unknown>, expectedCode: string) {
    try {
      await action();
    } catch (error) {
      check(
        error instanceof Error && 'code' in error && error.code === expectedCode,
        'target-selection',
      );
      return;
    }
    fail('target-selection');
  }

  async verifyTargetSelection(): Promise<void> {
    await guarded('target-selection', undefined, async () => {
      // This string cannot be a configured ID under the production target schema.
      const unknown = '__live_verification_unknown_target__';
      await this.rejectsSelection(
        () => this.catalog.call('get_target_status', { target_id: unknown }),
        'unknown_target',
      );
      await this.rejectsSelection(
        () => this.catalog.readResource(worldUri(unknown)),
        'unknown_target',
      );
      if (this.configuration.targets.length > 1) {
        await this.rejectsSelection(
          () => this.catalog.call('get_target_status', {}),
          'ambiguous_target',
        );
        await this.rejectsSelection(
          () => this.catalog.readResource('foundry://world/settings'),
          'ambiguous_target',
        );
      } else {
        const target = this.configuration.targets[0];
        check(target, 'target-selection');
        const result = await this.catalog.call('get_target_status', {});
        const status = record(
          record(result.structuredContent, 'target-selection').target,
          'target-selection',
        );
        check(status.target_id === target.id, 'target-selection', target.id);
        await this.readWorld(target.id, 'foundry://world/settings');
      }
    });
  }

  async verifyReadCase(index: number): Promise<void> {
    await guarded('adapter-read', undefined, async () => {
      const entry = this.configuration.readCases[index];
      check(entry, 'adapter-read');
      const target = this.configuration.targets.find((item) => item.id === entry.target_id);
      check(target, 'adapter-read');
      const session = this.sessions.resolve(target.id);
      const context = session.captureContext();
      const indexResult = await this.catalog.call('list_operations', {
        target_id: target.id,
        operation: entry.operation,
      });
      check(!indexResult.isError, 'adapter-read', target.id);
      checkProvenance(indexResult._meta, context, target);
      const indexData = record(indexResult.structuredContent, 'adapter-read', target.id);
      check(
        Array.isArray(indexData.operations) && indexData.operations.length === 1,
        'adapter-read',
        target.id,
      );
      const operation = record(indexData.operations[0], 'adapter-read', target.id);
      check(
        operation.name === entry.operation &&
          operation.available === true &&
          operation.readOnly === true,
        'adapter-read',
        target.id,
      );
      const response = await this.catalog.call('read_operation', {
        target_id: target.id,
        operation: entry.operation,
        arguments: entry.arguments,
      });
      check(!response.isError, 'adapter-read', target.id);
      session.assertContextCurrent(context);
      checkProvenance(response._meta, context, target);
      const data = record(response.structuredContent, 'adapter-read', target.id);
      checkProvenance(data, context, target);
      if ('expectedResult' in entry) {
        check(
          isDeepStrictEqual(data.result, entry.expectedResult),
          'adapter-read-result',
          target.id,
        );
      }
    });
  }

  /** Close only a test connection; no world documents are changed. Run this last. */
  async verifyClosedTargetIsolation(): Promise<void> {
    await guarded('closed-target-routing', undefined, async () => {
      const first = this.configuration.targets[0];
      check(first, 'closed-target-routing');
      const remaining = this.configuration.targets.slice(1);
      const contexts = remaining.map((target) => this.sessions.resolve(target.id).captureContext());
      await this.sessions.resolve(first.id).close();
      check(
        !this.sessions.resolve(first.id).provider.isConnected(),
        'closed-target-routing',
        first.id,
      );
      let rejected = false;
      try {
        await this.catalog.readResource(worldUri(first.id));
      } catch {
        rejected = true;
      }
      check(rejected, 'closed-target-routing', first.id);
      if (remaining.length > 0) {
        await this.rejectsSelection(
          () => this.catalog.readResource('foundry://world/settings'),
          'ambiguous_target',
        );
      }
      await Promise.all(remaining.map((target) => this.readWorld(target.id)));
      for (const context of contexts) {
        this.sessions.resolve(context.target_id).assertContextCurrent(context);
      }
    });
  }

  async close(): Promise<void> {
    await guarded('cleanup', undefined, () => closeSessions(this.sessions));
  }
}

/** Startup allSettled is intentional in the server; live verification must check every target. */
export async function openLiveHarness(
  configuration: EnabledLiveConfiguration,
  options: LiveHarnessOptions = {},
  onAllocated?: (harness: LiveVerificationHarness) => void,
): Promise<LiveVerificationHarness> {
  let sessions: FoundrySessionManager | undefined;
  return guarded('startup', undefined, async () => {
    try {
      const providerFactory =
        options.providerFactory ??
        (await loadProviderRegistry(configuration.targets.map((target) => target.provider))).create;
      sessions = new FoundrySessionManager(configuration.targets, {
        ...options,
        providerFactory,
        monitorIntervalMs: 0,
      });
      const harness = new LiveVerificationHarness(configuration, sessions);
      onAllocated?.(harness);
      await sessions.start();
      await harness.verifyStatus();
      return harness;
    } catch (error) {
      if (sessions) {
        await closeSessions(sessions);
      }
      throw error;
    }
  });
}

/** Own sessions before connect settles, including a timed-out beforeAll hook. */
export class LiveHarnessRun {
  private opening: Promise<LiveVerificationHarness> | undefined;
  private harness: LiveVerificationHarness | undefined;
  private closed = false;

  open(configuration: EnabledLiveConfiguration, options: LiveHarnessOptions = {}) {
    check(!this.opening && !this.closed, 'startup');
    this.opening = openLiveHarness(configuration, options, (harness) => {
      this.harness = harness;
      // A slow trusted plugin import may finish after teardown. Do not connect.
      check(!this.closed, 'startup-cancelled');
    }).then((harness) => {
      check(!this.closed, 'startup-cancelled');
      return harness;
    });
    return this.opening;
  }

  async close(): Promise<void> {
    this.closed = true;
    // Start closing allocated sessions immediately, without waiting for their
    // in-flight connect. Also own any allocation that completes later.
    const results = await Promise.allSettled([
      this.harness?.close(),
      this.opening?.then(
        (harness) => harness.close(),
        (error: unknown) => {
          // Startup already owns cleanup on failure; retain cleanup failures.
          if (error instanceof LiveVerificationError && error.code === 'cleanup') {
            throw error;
          }
        },
      ),
    ]);
    check(
      results.every((result) => result.status === 'fulfilled'),
      'cleanup',
    );
  }
}
