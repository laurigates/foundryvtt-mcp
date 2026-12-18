import type { Dirent } from 'node:fs';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  IntegrationError,
  type IntegrationKind,
  isIntegrationVersion,
  matchesVersionRange,
} from './types.js';

const Identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
const RelativeFile = z
  .string()
  .min(1)
  .refine(
    (value) => !isAbsolute(value) && !value.includes('\\') && !value.split('/').includes('..'),
    'Entrypoints and bindings must be relative paths within the integration directory',
  );
/**
 * Bindings and probes are JavaScript reference/fixture resources. Runtime
 * dispatch uses independently implemented names, never their source text.
 */
const JavaScriptBinding = RelativeFile.refine(
  (value) => value.toLowerCase().endsWith('.js'),
  'Bindings and probes must be .js files inside the integration directory',
);

const OperationSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9_]*$/),
    description: z.string().min(1),
    inputSchema: z.record(z.string(), z.unknown()),
    outputSchema: z.record(z.string(), z.unknown()),
    binding: JavaScriptBinding,
    probe: JavaScriptBinding,
    readOnly: z.boolean(),
  })
  .strict();

const Version = z.string().refine(isIntegrationVersion, 'Expected a dotted numeric version');
const VersionRangeSchema = z
  .object({
    minimum: Version.optional(),
    verified: Version.nullable().optional(),
    maximum: Version.optional(),
  })
  .strict()
  .superRefine((range, ctx) => {
    if (
      range.minimum &&
      range.maximum &&
      !matchesVersionRange({ maximum: range.maximum }, range.minimum)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['maximum'],
        message: 'Maximum must not precede minimum',
      });
    }
    if (range.verified && !matchesVersionRange(range, range.verified)) {
      ctx.addIssue({
        code: 'custom',
        path: ['verified'],
        message: 'Verified version must be inside the declared range',
      });
    }
  });

/** Each entry explicitly authorizes one package identity and its local location. */
export const IntegrationPackageLocationSchema = z
  .object({
    kind: z.enum(['system', 'module']),
    id: Identifier,
    path: z
      .string()
      .min(1)
      .refine((value) => !value.includes('\0'), 'Invalid package path'),
    foundryGeneration: z.number().int().min(13).max(Number.MAX_SAFE_INTEGER).optional(),
  })
  .strict();

export type IntegrationPackageLocation = z.infer<typeof IntegrationPackageLocationSchema>;

export const IntegrationManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    protocolVersion: z.literal(1),
    kind: z.enum(['system', 'module']),
    id: Identifier,
    foundryGeneration: z.number().int().min(13).max(Number.MAX_SAFE_INTEGER).optional(),
    adapterVersion: z.string().min(1),
    updatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: z.enum(['experimental', 'supported']),
    upstream: z
      .object({
        repository: z.string().nullable(),
        reference: z.string().nullable(),
        updatedAt: z.string().nullable(),
        verifiedAt: z.string().nullable(),
      })
      .strict(),
    compatibility: z
      .object({
        foundry: VersionRangeSchema,
        upstream: VersionRangeSchema,
        systems: z.array(z.string()).optional(),
        tested: z.array(
          z
            .object({
              foundry: z.string(),
              integration: z.string(),
              system: z.string().optional(),
              systemVersion: z.string().optional(),
            })
            .strict(),
        ),
      })
      .strict()
      .superRefine((compatibility, ctx) => {
        for (const [axis, field] of [
          ['foundry', 'foundry'],
          ['upstream', 'integration'],
        ] as const) {
          const verified = compatibility[axis].verified;
          if (verified && !compatibility.tested.some((entry) => entry[field] === verified)) {
            ctx.addIssue({
              code: 'custom',
              path: [axis, 'verified'],
              message: 'A verified version requires a recorded live test combination',
            });
          }
        }
      }),
    operations: z.array(OperationSchema).min(1),
  })
  .strict();

export type IntegrationManifest = z.infer<typeof IntegrationManifestSchema>;
export type IntegrationOperation = z.infer<typeof OperationSchema>;

export interface IntegrationPackage {
  root: string;
  manifest: IntegrationManifest;
  bindings: Map<string, { script: string; probe: string }>;
}

export interface IntegrationLoadFailure {
  kind: IntegrationKind;
  id: string;
  /** Folder generation, even when that variant's manifest failed validation. */
  foundryGeneration?: number;
  adapterVersion: string;
  operations: string[];
  error: IntegrationError;
}

export interface IntegrationLoadOptions {
  /** Omitted or empty means no packages are authorized for runtime loading. */
  packages?: readonly IntegrationPackageLocation[];
  /** Runtime discovery can isolate bad packages; build/package checks remain strict by default. */
  onError?: (failure: IntegrationLoadFailure) => void;
}

/** Works from both src/integrations and the installed dist/integrations directory. */
export function defaultPackageRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '../..');
}

export function toolName(kind: IntegrationKind, id: string, operation: string): string {
  const name = `${kind}_${id}_${operation}`;
  if (!/^[A-Za-z0-9_.-]+$/.test(name) || name.length > 128) {
    throw new IntegrationError('invalid_tool_name', `Invalid integration tool name: ${name}`);
  }
  return name;
}

/**
 * Stable provider identity for a package operation. The generation distinguishes
 * variants; a backend must implement this exact name and its probe suffix.
 */
export function operationName(
  kind: IntegrationKind,
  id: string,
  generation: number | undefined,
  operation: string,
): string {
  const name = `${kind}.${id}.${generation === undefined ? '' : `${generation}.`}${operation}`;
  if (!/^[A-Za-z0-9_.-]+$/.test(name) || name.length > 128) {
    throw new IntegrationError('invalid_tool_name', `Invalid integration operation name: ${name}`);
  }
  return name;
}

async function containedFile(root: string, path: string): Promise<string> {
  const base = await realpath(root);
  const file = await realpath(resolve(root, path));
  const inside = relative(base, file);
  if (inside.startsWith('..') || isAbsolute(inside)) {
    throw new IntegrationError(
      'invalid_manifest',
      `Integration file escapes its directory: ${path}`,
    );
  }
  return file;
}

async function containedDirectory(root: string, directory: string): Promise<void> {
  // Structural directory aliases can turn /14 into /13 or one identity into
  // another. Keep the canonical paths the loader resolves for every variant.
  const expected = resolve(await realpath(root), basename(directory));
  if ((await realpath(directory)) !== expected) {
    throw new IntegrationError(
      'invalid_manifest',
      `Integration directory escapes or aliases its expected path: ${directory}`,
    );
  }
}

/** Explicit checkout inspection for packaging/tests. Runtime code uses loadIntegrations. */
export async function discoverIntegrations(
  packageRoot = defaultPackageRoot(),
  options: Omit<IntegrationLoadOptions, 'packages'> = {},
): Promise<IntegrationPackage[]> {
  const locations: IntegrationPackageLocation[] = [];
  for (const [directory, kind] of [
    ['systems', 'system'],
    ['modules', 'module'],
  ] as const) {
    const family = resolve(packageRoot, directory);
    let entries: Dirent[];
    try {
      entries = await readdir(family, { withFileTypes: true });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    for (const item of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const id = item.name;
      if (id.startsWith('.') || (!item.isDirectory() && !item.isSymbolicLink())) {
        continue;
      }
      locations.push({ kind, id, path: resolve(family, id) });
    }
  }
  return loadIntegrations(packageRoot, { ...options, packages: locations });
}

/** Load only named local packages. No allowlist means no filesystem discovery. */
export async function loadIntegrations(
  packageRoot = defaultPackageRoot(),
  options: IntegrationLoadOptions = {},
): Promise<IntegrationPackage[]> {
  const packages: IntegrationPackage[] = [];
  const failures: IntegrationLoadFailure[] = [];
  for (const location of options.packages ?? []) {
    const { kind, id } = location;
    const identityRoot = resolve(packageRoot, location.path);
    let variants: Array<{ root: string; foundryGeneration?: number }>;
    try {
      IntegrationPackageLocationSchema.parse(location);
      await containedDirectory(dirname(identityRoot), identityRoot);
      const contents = await readdir(identityRoot, { withFileTypes: true });
      const hasFlatManifest = contents.some((entry) => entry.name === 'manifest.json');
      const generationFolders = contents
        .filter(
          (entry) => /^\d+$/.test(entry.name) && (entry.isDirectory() || entry.isSymbolicLink()),
        )
        .sort((a, b) => a.name.localeCompare(b.name));
      if (hasFlatManifest && generationFolders.length > 0) {
        throw new IntegrationError(
          'ambiguous_layout',
          `Integration ${kind}:${id} contains both a flat manifest and generation directories`,
        );
      }
      if (location.foundryGeneration !== undefined && !hasFlatManifest) {
        throw new IntegrationError(
          'invalid_manifest',
          `A generation-specific package location must contain its manifest: ${identityRoot}`,
        );
      }
      const directGeneration =
        location.foundryGeneration ??
        (/^\d+$/.test(basename(identityRoot)) ? Number(basename(identityRoot)) : undefined);
      // No numeric folders retains the original flat contract. A missing flat
      // manifest remains an error rather than silently ignoring an empty package.
      variants = generationFolders.length
        ? generationFolders.map((entry) => ({
            root: resolve(identityRoot, entry.name),
            foundryGeneration: Number(entry.name),
          }))
        : [
            {
              root: identityRoot,
              ...(directGeneration === undefined ? {} : { foundryGeneration: directGeneration }),
            },
          ];
    } catch (error) {
      failures.push({
        kind,
        id,
        ...(location.foundryGeneration === undefined
          ? {}
          : { foundryGeneration: location.foundryGeneration }),
        adapterVersion: 'unknown',
        operations: [],
        error:
          error instanceof IntegrationError
            ? error
            : new IntegrationError(
                'invalid_manifest',
                `Cannot load ${kind}:${id} from ${location.path}: ${error instanceof Error ? error.message : String(error)}`,
              ),
      });
      continue;
    }
    for (const { root, foundryGeneration } of variants) {
      let manifest: IntegrationManifest | undefined;
      const names: string[] = [];
      try {
        if (foundryGeneration !== undefined) {
          if (
            !Number.isSafeInteger(foundryGeneration) ||
            foundryGeneration < 13 ||
            (root !== identityRoot && root !== resolve(identityRoot, String(foundryGeneration)))
          ) {
            throw new IntegrationError(
              'invalid_manifest',
              `Invalid Foundry generation directory: ${root}`,
            );
          }
          if (root !== identityRoot) {
            await containedDirectory(identityRoot, root);
          }
        }
        const data: unknown = JSON.parse(
          await readFile(await containedFile(root, 'manifest.json'), 'utf8'),
        );
        manifest = IntegrationManifestSchema.parse(data);
        if (
          manifest.kind !== kind ||
          manifest.id !== id ||
          manifest.foundryGeneration !== foundryGeneration
        ) {
          throw new IntegrationError(
            'invalid_manifest',
            `Folder and manifest identity/generation differ: ${root}`,
          );
        }
        await containedFile(root, 'README.md');
        const bindings = new Map<string, { script: string; probe: string }>();
        for (const operation of manifest.operations) {
          const name = toolName(kind, id, operation.id);
          if (bindings.has(operation.id)) {
            throw new IntegrationError('duplicate_tool', `Duplicate integration tool: ${name}`);
          }
          names.push(name);
          bindings.set(operation.id, {
            script: await readFile(await containedFile(root, operation.binding), 'utf8'),
            probe: await readFile(await containedFile(root, operation.probe), 'utf8'),
          });
        }
        packages.push({ root, manifest, bindings });
      } catch (error) {
        failures.push({
          kind,
          id,
          ...(foundryGeneration === undefined ? {} : { foundryGeneration }),
          adapterVersion: manifest?.adapterVersion ?? 'unknown',
          operations: [...new Set(names)],
          error:
            error instanceof IntegrationError
              ? error
              : new IntegrationError(
                  'invalid_manifest',
                  `Cannot load ${root}: ${error instanceof Error ? error.message : String(error)}`,
                ),
        });
      }
    }
  }

  // Two locations must not compete for the same package identity, even when
  // they declare disjoint operation names. Otherwise selection would pick one
  // arbitrarily according to configuration order.
  const ambiguousPackages = new Set<IntegrationPackage>();
  for (const entry of packages) {
    const overlaps = packages.some(
      (other) =>
        other !== entry &&
        other.manifest.kind === entry.manifest.kind &&
        other.manifest.id === entry.manifest.id &&
        (other.manifest.foundryGeneration === undefined ||
          entry.manifest.foundryGeneration === undefined ||
          other.manifest.foundryGeneration === entry.manifest.foundryGeneration),
    );
    if (overlaps) {
      ambiguousPackages.add(entry);
      failures.push({
        kind: entry.manifest.kind,
        id: entry.manifest.id,
        ...(entry.manifest.foundryGeneration === undefined
          ? {}
          : { foundryGeneration: entry.manifest.foundryGeneration }),
        adapterVersion: entry.manifest.adapterVersion,
        operations: entry.manifest.operations.map((operation) =>
          toolName(entry.manifest.kind, entry.manifest.id, operation.id),
        ),
        error: new IntegrationError(
          'duplicate_package',
          `Several locations declare overlapping variants of ${entry.manifest.kind}:${entry.manifest.id}`,
        ),
      });
    }
  }

  // Different exact generations cannot activate together in one target. Legacy
  // packages can, so they overlap every generation. All overlapping owners are
  // withheld; neither directory order nor a preferred layout chooses a winner.
  const owners = new Map<string, IntegrationPackage[]>();
  for (const entry of packages) {
    if (ambiguousPackages.has(entry)) {
      continue;
    }
    for (const operation of entry.manifest.operations) {
      const name = toolName(entry.manifest.kind, entry.manifest.id, operation.id);
      const existing = owners.get(name) ?? [];
      existing.push(entry);
      owners.set(name, existing);
    }
  }
  const conflicts = new Map<IntegrationPackage, string[]>();
  for (const [name, entries] of owners) {
    for (const entry of entries) {
      const overlaps = entries.some(
        (other) =>
          other !== entry &&
          (entry.manifest.foundryGeneration === undefined ||
            other.manifest.foundryGeneration === undefined ||
            entry.manifest.foundryGeneration === other.manifest.foundryGeneration),
      );
      if (!overlaps) {
        continue;
      }
      const names = conflicts.get(entry) ?? [];
      names.push(name);
      conflicts.set(entry, names);
    }
  }
  for (const [entry, names] of conflicts) {
    failures.push({
      kind: entry.manifest.kind,
      id: entry.manifest.id,
      ...(entry.manifest.foundryGeneration === undefined
        ? {}
        : { foundryGeneration: entry.manifest.foundryGeneration }),
      adapterVersion: entry.manifest.adapterVersion,
      operations: entry.manifest.operations.map((operation) =>
        toolName(entry.manifest.kind, entry.manifest.id, operation.id),
      ),
      error: new IntegrationError(
        'duplicate_tool',
        `Conflicting integration tools: ${names.join(', ')}`,
      ),
    });
  }
  for (const failure of failures) {
    if (!options.onError) {
      throw failure.error;
    }
    options.onError(failure);
  }
  return packages.filter((entry) => !ambiguousPackages.has(entry) && !conflicts.has(entry));
}
