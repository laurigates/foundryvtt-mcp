/** System-owned display/validation descriptors; unknown systems keep their raw data. */
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import type {
  DerivedActorField,
  FoundryActor,
  FoundryItem,
  WorldActor,
  WorldItem,
} from '../foundry/types.js';
import { defaultPackageRoot, IntegrationManifestSchema } from '../integrations/manifest.js';
import { parseFoundryGeneration } from '../integrations/types.js';
import type { AttributePatch } from './types.js';

const BoundSchema = z.object({
  path: z.string().optional(),
  pattern: z.string().optional(),
  label: z.string().default('attribute'),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  maximumPath: z.string().optional(),
  addPath: z.string().optional(),
  fallbackMaximum: z.string().optional(),
  fallbackAdd: z.string().optional(),
  maximumLabel: z.string().default('max'),
  overrides: z
    .array(
      z.object({ paths: z.array(z.string()), values: z.array(z.string()), maximum: z.number() }),
    )
    .default([]),
});
const ProjectionSchema = z.object({
  version: z.literal(1),
  fields: z.record(z.string(), z.string()).default({}),
  itemFields: z.record(z.string(), z.string()).default({}),
  abilities: z.string().optional(),
  /** Only system packages that declare compatible display fields accept prepared overlays. */
  preparedActorValues: z.boolean().default(false),
  derived: z
    .object({
      abilityModifier: z.object({ offset: z.number(), divisor: z.number().positive() }).optional(),
      level: z.object({ actorType: z.string(), itemType: z.string(), path: z.string() }).optional(),
      proficiency: z
        .object({
          path: z.string(),
          levelOffset: z.number(),
          step: z.number().positive(),
          base: z.number(),
        })
        .optional(),
      ac: z
        .object({
          calculationPath: z.string(),
          flatValuePath: z.string(),
          flatMode: z.string(),
        })
        .optional(),
      unavailable: z.object({ hpMax: z.string().optional(), ac: z.string().optional() }).optional(),
    })
    .optional(),
  bounds: z.array(BoundSchema).default([]),
});
type Projection = z.infer<typeof ProjectionSchema>;
const descriptors = new Map<string, { stamp: string; projection: Projection }>();

function descriptor(
  systemId: string,
  foundryVersion: string | undefined,
  packageRoot = defaultPackageRoot(),
  _systemVersion?: string,
): Projection | null {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(systemId)) {
    return null;
  }
  try {
    const familyPath = resolve(realpathSync(packageRoot), 'systems');
    const family = realpathSync(familyPath);
    const systemPath = resolve(family, systemId);
    const systemRoot = realpathSync(systemPath);
    const inside = (root: string, path: string) => {
      const suffix = relative(root, path);
      return suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix);
    };
    if (
      family !== resolve(familyPath) ||
      systemRoot !== systemPath ||
      !inside(family, systemRoot)
    ) {
      throw new Error('System projection directory escapes the systems directory');
    }
    const entries = readdirSync(systemRoot, { withFileTypes: true });
    const versioned = entries.some(
      (entry) => /^\d+$/.test(entry.name) && (entry.isDirectory() || entry.isSymbolicLink()),
    );
    const generation =
      foundryVersion === undefined ? undefined : parseFoundryGeneration(foundryVersion);
    // A versioned family never falls back to another generation or a flat descriptor.
    // Unknown generations retain raw document data; legacy flat packages still work.
    if (
      versioned &&
      (generation === undefined ||
        generation < 13 ||
        entries.some((entry) => entry.name === 'manifest.json'))
    ) {
      return null;
    }
    if (
      versioned &&
      !entries.some(
        (entry) =>
          entry.name === String(generation) && (entry.isDirectory() || entry.isSymbolicLink()),
      )
    ) {
      return null;
    }
    const expectedRoot = versioned ? resolve(systemRoot, String(generation)) : systemRoot;
    const root = realpathSync(expectedRoot);
    if (root !== expectedRoot) {
      throw new Error('A generation projection cannot alias a different directory');
    }
    const path = realpathSync(resolve(root, 'actor-projection.json'));
    const manifestPath = realpathSync(resolve(root, 'manifest.json'));
    if (!inside(systemRoot, root) || !inside(root, path) || !inside(root, manifestPath)) {
      throw new Error('System projection escapes its generation directory');
    }
    const stat = statSync(path, { bigint: true });
    const manifestStat = statSync(manifestPath, { bigint: true });
    const stamp = `${stat.ino}:${stat.mtimeNs}:${stat.size}:${manifestStat.ino}:${manifestStat.mtimeNs}:${manifestStat.size}`;
    const cached = descriptors.get(path);
    if (cached?.stamp === stamp) {
      return cached.projection;
    }
    // A missing or misidentified manifest cannot contribute system-specific fields
    // or validation bounds to a different generation.
    let source: unknown;
    try {
      source = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch {
      return null;
    }
    const manifest = IntegrationManifestSchema.safeParse(source);
    if (
      !manifest.success ||
      manifest.data.kind !== 'system' ||
      manifest.data.id !== systemId ||
      manifest.data.foundryGeneration !== (versioned ? generation : undefined)
    ) {
      return null;
    }
    // Executable adapter version ranges must not hide source fields or remove
    // existing native mutation safeguards. Core projections select only by
    // declared package identity and Foundry generation; runtime calls apply the
    // separate executable compatibility policy in IntegrationManager.
    const projectionText = readFileSync(path, 'utf8');
    let projectionSource: unknown;
    try {
      projectionSource = JSON.parse(projectionText);
    } catch {
      return null;
    }
    const parsed = ProjectionSchema.safeParse(projectionSource);
    if (!parsed.success) {
      return null;
    }
    descriptors.set(path, {
      stamp,
      projection: parsed.data,
    });
    return parsed.data;
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return null;
    }
    throw new Error(`Invalid actor projection for system '${systemId}'`, { cause: error });
  }
}

export function readPath(object: unknown, path: string | undefined): unknown {
  if (!path) {
    return undefined;
  }
  let value: unknown = object;
  for (const key of path.split('.')) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) {
      return undefined;
    }
    value = Reflect.get(value, key);
  }
  return value;
}

export function projectActor(
  raw: WorldActor,
  systemId: string,
  foundryVersion?: string,
  packageRoot?: string,
  systemVersion?: string,
): FoundryActor {
  const actor: FoundryActor = { _id: raw._id, name: raw.name, type: raw.type, data: raw.system };
  if (raw.img) {
    actor.img = raw.img;
  }
  const config = descriptor(systemId, foundryVersion, packageRoot, systemVersion);
  if (!config) {
    // Core reads historically expose numeric HP/AC already present in a document.
    // Missing an optional adapter must not discard that source data. This is not
    // a system projection: do not derive maxima, modifiers, levels or defaults.
    const hp: { value?: number; max?: number; temp?: number } = {};
    for (const field of ['value', 'max', 'temp'] as const) {
      const value = readPath(raw.system, `attributes.hp.${field}`);
      if (typeof value === 'number' && Number.isFinite(value)) {
        hp[field] = value;
      }
    }
    if (Object.keys(hp).length > 0) {
      actor.hp = hp;
    }
    const ac = readPath(raw.system, 'attributes.ac.value');
    if (typeof ac === 'number' && Number.isFinite(ac)) {
      actor.ac = { value: ac };
    }
    return actor;
  }
  const value = (field: string) => readPath(raw.system, config.fields[field]);
  const hpValue = value('hpValue');
  const hpMax = value('hpMax');
  const hpTemp = value('hpTemp');
  // Preserve partial numeric HP data; missing fields must not erase present values.
  const hp: { value?: number; max?: number; temp?: number } = {};
  if (typeof hpValue === 'number') {
    hp.value = hpValue;
  }
  if (typeof hpMax === 'number') {
    hp.max = hpMax;
  }
  if (typeof hpTemp === 'number') {
    hp.temp = hpTemp;
  }
  if (Object.keys(hp).length > 0) {
    actor.hp = hp;
  }
  let ac = value('ac');
  const acRule = config.derived?.ac;
  if (
    typeof ac !== 'number' &&
    acRule &&
    readPath(raw.system, acRule.calculationPath) === acRule.flatMode
  ) {
    ac = readPath(raw.system, acRule.flatValuePath);
  }
  if (typeof ac === 'number') {
    actor.ac = { value: ac };
  }
  let level = value('level');
  let derivedLevel = false;
  const levelRule = config.derived?.level;
  if (typeof level !== 'number' && levelRule && raw.type === levelRule.actorType) {
    const levels = (raw.items ?? [])
      .filter((item) => item.type === levelRule.itemType)
      .map((item) => readPath(item, levelRule.path))
      .filter((entry): entry is number => typeof entry === 'number' && Number.isFinite(entry));
    if (levels.length > 0) {
      level = levels.reduce((total, entry) => total + entry, 0);
      derivedLevel = true;
    }
  }
  if (typeof level === 'number') {
    actor.level = level;
  }
  const proficiencyRule = config.derived?.proficiency;
  if (proficiencyRule && raw.type === levelRule?.actorType) {
    const prepared = readPath(raw.system, proficiencyRule.path);
    // A source-provided level is not evidence that the system left proficiency
    // unset, so only a level reconstructed from class items licenses the derivation.
    if (typeof prepared === 'number') {
      actor.attributes = { prof: prepared };
    } else if (derivedLevel && typeof level === 'number') {
      actor.attributes = {
        prof:
          Math.floor((level - proficiencyRule.levelOffset) / proficiencyRule.step) +
          proficiencyRule.base,
      };
    }
  }
  const bio = value('biography');
  if (typeof bio === 'string') {
    actor.biography = bio;
  }
  const abilities = readPath(raw.system, config.abilities);
  if (abilities !== null && typeof abilities === 'object' && !Array.isArray(abilities)) {
    actor.abilities = {};
    for (const [key, entry] of Object.entries(abilities)) {
      const score = readPath(entry, 'value');
      let modifier = readPath(entry, 'mod');
      const save = readPath(entry, 'save');
      const modifierRule = config.derived?.abilityModifier;
      if (typeof modifier !== 'number' && typeof score === 'number' && modifierRule) {
        modifier = Math.floor((score - modifierRule.offset) / modifierRule.divisor);
      }
      if (typeof score !== 'number' || typeof modifier !== 'number') {
        continue;
      }
      actor.abilities[key] = { value: score, mod: modifier };
      if (typeof save === 'number') {
        actor.abilities[key].save = save;
      }
    }
  }
  const unavailable: DerivedActorField[] = [];
  if (
    config.derived?.unavailable?.hpMax &&
    readPath(raw.system, config.derived.unavailable.hpMax) &&
    typeof hpMax !== 'number'
  ) {
    unavailable.push('hpMax');
  }
  if (
    config.derived?.unavailable?.ac &&
    readPath(raw.system, config.derived.unavailable.ac) &&
    typeof ac !== 'number'
  ) {
    unavailable.push('ac');
  }
  if (unavailable.length > 0) {
    actor.derivedUnavailable = unavailable;
  }
  return actor;
}

export function supportsPreparedActorProjection(
  systemId: string,
  foundryVersion?: string,
  packageRoot?: string,
  systemVersion?: string,
): boolean {
  return (
    descriptor(systemId, foundryVersion, packageRoot, systemVersion)?.preparedActorValues === true
  );
}

export function projectItem(
  raw: WorldItem,
  systemId: string,
  foundryVersion?: string,
  packageRoot?: string,
  systemVersion?: string,
): FoundryItem {
  const item: FoundryItem = { _id: raw._id, name: raw.name, type: raw.type, data: raw.system };
  if (raw.img) {
    item.img = raw.img;
  }
  const config = descriptor(systemId, foundryVersion, packageRoot, systemVersion);
  if (!config) {
    return item;
  }
  const description = readPath(raw.system, config.itemFields.description);
  const rarity = readPath(raw.system, config.itemFields.rarity);
  if (typeof description === 'string') {
    item.description = description;
  }
  if (typeof rarity === 'string') {
    item.rarity = rarity;
  }
  return item;
}

export function validateSystemPatch(
  patch: AttributePatch,
  actor: FoundryActor,
  rawSystem: Record<string, unknown> | undefined,
  systemId: string,
  foundryVersion?: string,
  packageRoot?: string,
  systemVersion?: string,
): void {
  const config = descriptor(systemId, foundryVersion, packageRoot, systemVersion);
  for (const [path, value] of Object.entries(patch)) {
    const parts = path.split('.');
    if (
      parts.some(
        (part) =>
          !/^[a-zA-Z0-9_-]+$/.test(part) ||
          ['__proto__', 'constructor', 'prototype'].includes(part),
      )
    ) {
      throw new Error(`Invalid attribute path: ${path}`);
    }
    if (
      !['string', 'boolean', 'number'].includes(typeof value) ||
      (typeof value === 'number' && !Number.isFinite(value))
    ) {
      throw new Error(`Attribute '${path}' must be a finite scalar value`);
    }
    for (const rule of config?.bounds ?? []) {
      const match = rule.pattern ? new RegExp(rule.pattern).exec(path) : null;
      if (rule.path !== path && !match) {
        continue;
      }
      if (typeof value !== 'number') {
        continue;
      }
      const expand = (template: string | undefined) =>
        template?.replace(/\$(\d+)/g, (_all, index: string) => match?.[Number(index)] ?? '');
      let maximum = rule.maximum;
      const limit =
        readPath(rawSystem, expand(rule.maximumPath)) ?? readPath(actor, rule.fallbackMaximum);
      if (typeof limit === 'number') {
        maximum = limit;
      }
      const addPath = expand(rule.addPath);
      const addSource =
        (addPath ? patch[addPath] : undefined) ??
        readPath(rawSystem, addPath) ??
        readPath(actor, rule.fallbackAdd);
      const add = typeof addSource === 'number' ? addSource : 0;
      // Keep the additive component so a rejection explains the cap instead of
      // printing only the total, e.g. "max + temp (20 + 3 = 23)".
      let capDetail =
        typeof limit === 'number' && typeof addSource === 'number'
          ? `${limit} + ${addSource} = ${limit + addSource}`
          : undefined;
      if (maximum !== undefined) {
        maximum += add;
      }
      for (const override of rule.overrides) {
        if (
          override.paths.some((candidate) =>
            override.values.includes(String(readPath(rawSystem, candidate))),
          )
        ) {
          maximum = override.maximum;
          // An override replaces the whole cap, so the additive breakdown no longer applies.
          capDetail = undefined;
        }
      }
      if (
        (rule.minimum !== undefined && value < rule.minimum) ||
        (maximum !== undefined && value > maximum)
      ) {
        if (rule.minimum !== undefined && maximum !== undefined) {
          throw new Error(
            `Invalid ${rule.label} ${value}: must be between ${rule.minimum} and ${maximum}`,
          );
        }
        throw new Error(
          `Invalid ${rule.label} ${value}: exceeds ${rule.maximumLabel} (${capDetail ?? maximum})`,
        );
      }
    }
    // A real snapshot can validate the field; synthetic compatibility callers
    // with no system data remain shape-validated only.
    if (rawSystem && Object.keys(rawSystem).length > 0 && readPath(rawSystem, path) === undefined) {
      throw new Error(`Unknown attribute path: ${path}`);
    }
  }
}
