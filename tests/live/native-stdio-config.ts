import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { loadTargetConfiguration, type TargetConfig } from '../../src/config/targets.js';
import type { SocketIOProviderConfig } from '../../src/providers/types.js';
import { LiveVerificationError } from './config.js';

const ActorCaseSchema = z
  .object({
    targetId: z.string().min(1),
    actorId: z.string().regex(/^[A-Za-z0-9]{16}$/),
    name: z.string().min(1),
    hp: z.number().finite().nonnegative(),
    maxHp: z.number().finite().positive(),
  })
  .strict()
  .refine((actor) => actor.hp <= actor.maxHp);

const FixtureSchema = z
  .object({
    version: z.literal(1),
    targets: z.array(z.unknown()).min(2),
    actors: z.array(ActorCaseSchema).min(2),
    write: z
      .object({ targetId: z.string().min(1), hp: z.number().finite().nonnegative() })
      .strict()
      .optional(),
    offlineTargetId: z.string().min(1).optional(),
    timeoutMs: z.number().int().min(1000).max(120000).default(45000),
  })
  .strict();

export type NativeStdioActor = z.infer<typeof ActorCaseSchema>;
export interface NativeStdioTarget extends TargetConfig {
  expectedWorldId: string;
  provider: SocketIOProviderConfig;
}
export interface NativeStdioConfiguration {
  enabled: true;
  targets: NativeStdioTarget[];
  actors: NativeStdioActor[];
  write?: { targetId: string; hp: number };
  offlineTargetId?: string;
  timeoutMs: number;
}

/** The parser adds runtime provider fields that are not valid configuration input. */
export function nativeStdioTargetsJson(configuration: NativeStdioConfiguration): string {
  return JSON.stringify({
    version: 1,
    targets: configuration.targets.map((target) => {
      const provider = { ...target.provider };
      delete provider.writeEnabled;
      return { ...target, provider };
    }),
  });
}

function invalid(): never {
  throw new LiveVerificationError(
    'stdio-configuration',
    'Invalid native stdio fixture configuration. Check explicit world pins, distinct worlds and actor names, matching document IDs, native providers and the optional write case. Input details are withheld.',
  );
}

/** Ordinary MCP/live configuration cannot opt into this fixture mutation test. */
export function loadNativeStdioConfiguration(
  env: NodeJS.ProcessEnv = process.env,
): NativeStdioConfiguration | { enabled: false; reason: string } {
  const inline = env.FOUNDRY_LIVE_STDIO_JSON;
  const file = env.FOUNDRY_LIVE_STDIO_FILE;
  if (inline === undefined && file === undefined) {
    return {
      enabled: false,
      reason: 'Set FOUNDRY_LIVE_STDIO_FILE or FOUNDRY_LIVE_STDIO_JSON to opt in.',
    };
  }
  if (inline !== undefined && file !== undefined) {
    invalid();
  }
  try {
    const fixture = FixtureSchema.parse(JSON.parse(inline ?? readFileSync(file ?? '', 'utf8')));
    const isolated = { ...env };
    delete isolated.FOUNDRY_TARGETS_FILE;
    isolated.FOUNDRY_TARGETS_JSON = JSON.stringify({ version: 1, targets: fixture.targets });
    const targets = loadTargetConfiguration(isolated);
    if (!targets || targets.length !== fixture.targets.length) {
      invalid();
    }
    const actorTargets = new Set(fixture.actors.map((actor) => actor.targetId));
    if (actorTargets.size !== fixture.actors.length) {
      invalid();
    }
    if (new Set(fixture.actors.map((actor) => actor.actorId)).size !== 1) {
      invalid();
    }
    // A misrouted read-only authorization probe must remain a no-op in every world.
    if (new Set(fixture.actors.map((actor) => actor.hp)).size !== 1) {
      invalid();
    }
    if (new Set(fixture.actors.map((actor) => actor.name)).size !== fixture.actors.length) {
      invalid();
    }
    if (fixture.offlineTargetId && actorTargets.has(fixture.offlineTargetId)) {
      invalid();
    }
    const worldIds = new Set<string>();
    for (const target of targets) {
      if (
        target.provider.kind !== 'socketio' ||
        target.provider.restUrl ||
        target.provider.restApiKey ||
        !target.expectedWorldId ||
        target.integrationsEnabled ||
        target.integrationPackages?.length
      ) {
        invalid();
      }
      if (target.id !== fixture.offlineTargetId) {
        if (!actorTargets.has(target.id) || worldIds.has(target.expectedWorldId)) {
          invalid();
        }
        worldIds.add(target.expectedWorldId);
      }
      if (target.writeEnabled !== (target.id === fixture.write?.targetId)) {
        invalid();
      }
    }
    const ids = new Set(targets.map((target) => target.id));
    if ([...actorTargets].some((id) => !ids.has(id))) {
      invalid();
    }
    if (fixture.offlineTargetId && !ids.has(fixture.offlineTargetId)) {
      invalid();
    }
    if (fixture.write) {
      const actor = fixture.actors.find((entry) => entry.targetId === fixture.write?.targetId);
      if (!actor || fixture.write.hp === actor.hp || fixture.write.hp > actor.maxHp) {
        invalid();
      }
    }
    return {
      enabled: true,
      targets: targets as NativeStdioTarget[],
      actors: fixture.actors,
      ...(fixture.write ? { write: fixture.write } : {}),
      ...(fixture.offlineTargetId ? { offlineTargetId: fixture.offlineTargetId } : {}),
      timeoutMs: fixture.timeoutMs,
    };
  } catch {
    return invalid();
  }
}
