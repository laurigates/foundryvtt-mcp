export type IntegrationKind = 'system' | 'module';

/** Read a Foundry release generation without guessing from a malformed version. */
export function parseFoundryGeneration(version: string): number | undefined {
  const match = /^([1-9]\d*)(?:\.\d+)*(?:[-+][0-9A-Za-z.-]+)?$/.exec(version.trim());
  if (!match) {
    return undefined;
  }
  const generation = Number(match[1]);
  return Number.isSafeInteger(generation) ? generation : undefined;
}

/** Declared support bounds; verified records evidence, never an extra execution pin. */
export interface IntegrationVersionRange {
  minimum?: string | undefined;
  verified?: string | null | undefined;
  maximum?: string | undefined;
}

/** Execution compatibility belongs to adapters, not to generic core document reads. */
export interface IntegrationCompatibility {
  systems?: readonly string[] | undefined;
  foundry: IntegrationVersionRange;
  upstream: IntegrationVersionRange;
}

interface ParsedVersion {
  numbers: number[];
  prerelease: string[];
}

function parseVersion(value: string): ParsedVersion | undefined {
  const match =
    /^(0|[1-9]\d*)((?:\.(?:0|[1-9]\d*))*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(
      value,
    );
  if (!match) {
    return undefined;
  }
  const numbers = `${match[1]}${match[2]}`.split('.').map(Number);
  if (!numbers.every(Number.isSafeInteger)) {
    return undefined;
  }
  return { numbers, prerelease: match[3]?.split('.') ?? [] };
}

export function isIntegrationVersion(value: string): boolean {
  return parseVersion(value) !== undefined;
}

function comparePrerelease(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) {
    return a.length === b.length ? 0 : a.length === 0 ? 1 : -1;
  }
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const left = a[index];
    const right = b[index];
    if (left === undefined || right === undefined) {
      return left === right ? 0 : left === undefined ? -1 : 1;
    }
    if (left === right) {
      continue;
    }
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) {
      const leftNumber = BigInt(left);
      const rightNumber = BigInt(right);
      if (leftNumber === rightNumber) {
        continue;
      }
      return leftNumber < rightNumber ? -1 : 1;
    }
    return leftNumeric !== rightNumeric ? (leftNumeric ? -1 : 1) : left < right ? -1 : 1;
  }
  return 0;
}

function compareVersion(actual: ParsedVersion, bound: ParsedVersion, upper = false): number {
  const generationMaximum = upper && bound.numbers.length === 1 && bound.prerelease.length === 0;
  const length = generationMaximum ? 1 : Math.max(actual.numbers.length, bound.numbers.length);
  for (let index = 0; index < length; index += 1) {
    const left = actual.numbers[index] ?? 0;
    const right = bound.numbers[index] ?? 0;
    if (left !== right) {
      return left < right ? -1 : 1;
    }
  }
  // A shorter maximum such as "14" covers its entire generation.
  if (generationMaximum && actual.numbers.length > 1) {
    return 0;
  }
  return comparePrerelease(actual.prerelease, bound.prerelease);
}

/** Dotted numeric ordering; bounds are inclusive and omitted bounds are open. */
export function matchesVersionRange(
  range: IntegrationVersionRange,
  observed: string | undefined,
): boolean {
  if (range.minimum === undefined && range.maximum === undefined) {
    return true;
  }
  const actual = observed === undefined ? undefined : parseVersion(observed);
  if (!actual) {
    return false;
  }
  const minimum = range.minimum === undefined ? undefined : parseVersion(range.minimum);
  const maximum = range.maximum === undefined ? undefined : parseVersion(range.maximum);
  return (
    (range.minimum === undefined ||
      (minimum !== undefined && compareVersion(actual, minimum) >= 0)) &&
    (range.maximum === undefined ||
      (maximum !== undefined && compareVersion(actual, maximum, true) <= 0))
  );
}

export function matchesIntegrationCompatibility(
  compatibility: IntegrationCompatibility,
  observed: {
    systemId: string;
    foundryVersion?: string | undefined;
    integrationVersion?: string | undefined;
  },
): boolean {
  return (
    (!compatibility.systems || compatibility.systems.includes(observed.systemId)) &&
    matchesVersionRange(compatibility.foundry, observed.foundryVersion) &&
    matchesVersionRange(compatibility.upstream, observed.integrationVersion)
  );
}

export interface IntegrationEnvironment {
  foundryVersion: string;
  system: { id: string; version: string };
  modules: Array<{ id: string; version: string; active: boolean }>;
  ready?: boolean;
  runtimeAvailable?: boolean;
}

export interface IntegrationTool {
  name: string;
  kind?: IntegrationKind;
  id?: string;
  foundryGeneration?: number;
  /** Package operation ID, independent of its public MCP discovery name. */
  operation?: string;
  execution?: 'named-read' | 'socket-write';
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  readOnly: boolean;
}

export type IntegrationState =
  | 'ready'
  | 'absent'
  | 'inactive'
  | 'incompatible'
  | 'unsupported'
  | 'not-ready'
  | 'error';

export interface IntegrationStatus {
  kind: IntegrationKind;
  id: string;
  adapterVersion: string;
  installedVersion?: string;
  /** Selected versioned package; absent for a flat package or no selection. */
  foundryGeneration?: number;
  /** Generations with locally valid packages, not a live compatibility claim. */
  availableGenerations?: number[];
  /** Other broken variants remain diagnosable without disabling a healthy selection. */
  variantErrors?: Array<{ foundryGeneration?: number; reason: string }>;
  state: IntegrationState;
  reason?: string;
  operations: Array<{ name: string; available: boolean; reason?: string }>;
}

export class IntegrationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'IntegrationError';
  }
}
