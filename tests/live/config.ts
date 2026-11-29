import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { loadTargetConfiguration, type TargetConfig } from '../../src/config/targets.js';

export interface LiveTarget extends TargetConfig {
  expectedWorldId: string;
}

const ReadCaseSchema = z
  .object({
    target_id: z.string().min(1),
    operation: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/),
    arguments: z.record(z.string(), z.unknown()),
    expectedResult: z.unknown().optional(),
  })
  .strict();

export type LiveReadCase = z.infer<typeof ReadCaseSchema>;
export interface EnabledLiveConfiguration {
  enabled: true;
  targets: LiveTarget[];
  readCases: LiveReadCase[];
}
export type LiveConfiguration = EnabledLiveConfiguration | { enabled: false; reason: string };

/** Deliberately omits causes and response/configuration dumps from test reports. */
export class LiveVerificationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'LiveVerificationError';
  }
}

function configurationError(message: string): never {
  throw new LiveVerificationError('configuration', message);
}

function worldPin(target: TargetConfig): string | undefined {
  const provider =
    target.provider.kind === 'composite' ? target.provider.execution : target.provider;
  return (
    target.expectedWorldId ??
    (provider.kind !== 'socketio' && provider.kind !== 'legacy-rest'
      ? provider.expectedWorldId
      : undefined)
  );
}

/** Ordinary server configuration never opts a process into live tests. */
export function loadLiveConfiguration(env: NodeJS.ProcessEnv = process.env): LiveConfiguration {
  const inline = env.FOUNDRY_LIVE_TARGETS_JSON;
  const file = env.FOUNDRY_LIVE_TARGETS_FILE;
  const casesInline = env.FOUNDRY_LIVE_READ_CASES_JSON;
  const casesFile = env.FOUNDRY_LIVE_READ_CASES_FILE;
  if (inline === undefined && file === undefined) {
    if (casesInline !== undefined || casesFile !== undefined) {
      configurationError('Live read cases require explicit live targets.');
    }
    return {
      enabled: false,
      reason: 'Set FOUNDRY_LIVE_TARGETS_FILE or FOUNDRY_LIVE_TARGETS_JSON to opt in.',
    };
  }
  if (inline !== undefined && file !== undefined) {
    configurationError('Live target configuration requires exactly one FILE or JSON source.');
  }

  // Keep environment references intact, but remove both ordinary sources before
  // delegating to the production parser. No ordinary target file is read.
  const isolated = { ...env };
  delete isolated.FOUNDRY_TARGETS_FILE;
  delete isolated.FOUNDRY_TARGETS_JSON;
  if (inline !== undefined) {
    isolated.FOUNDRY_TARGETS_JSON = inline;
  } else {
    isolated.FOUNDRY_TARGETS_FILE = file;
  }
  let parsed: TargetConfig[] | undefined;
  try {
    parsed = loadTargetConfiguration(isolated);
  } catch {
    configurationError(
      'Invalid live target configuration; check the target schema and explicit environment references. Input details are withheld.',
    );
  }
  if (!parsed?.length) {
    configurationError('Live target configuration must contain at least one target.');
  }
  const targets = parsed.map((target): LiveTarget => {
    const expectedWorldId = worldPin(target);
    if (!expectedWorldId?.trim()) {
      configurationError('Every live target, including a single target, requires expectedWorldId.');
    }
    if (target.writeEnabled) {
      configurationError(
        'The read-only live harness requires writeEnabled: false on every target.',
      );
    }
    return { ...target, expectedWorldId };
  });

  if (casesInline !== undefined && casesFile !== undefined) {
    configurationError('Live read cases require exactly one FILE or JSON source.');
  }
  let readCases: LiveReadCase[] = [];
  if (casesInline !== undefined || casesFile !== undefined) {
    try {
      readCases = z
        .array(ReadCaseSchema)
        .min(1)
        .parse(JSON.parse(casesInline ?? readFileSync(casesFile ?? '', 'utf8')));
    } catch {
      configurationError(
        'Invalid live read cases; expected a readable nonempty JSON array of read cases.',
      );
    }
    const targetIds = new Set(targets.map((target) => target.id));
    if (readCases.some((entry) => !targetIds.has(entry.target_id))) {
      configurationError('Live read cases must name a configured live target.');
    }
  }
  return { enabled: true, targets, readCases };
}

/**
 * The logger imports the server's lazy global configuration. Bootstrap that
 * logger from the same inert localhost URL as the unit tier, without opening a
 * provider. Restore every override before resolving live credential references.
 */
export async function withInertLoggerConfiguration<T>(
  env: NodeJS.ProcessEnv,
  initialize: () => Promise<T>,
): Promise<T> {
  const overrides: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
    CACHE_TTL_SECONDS: '300',
    CACHE_MAX_SIZE: '1000',
    FOUNDRY_TARGETS_FILE: undefined,
    FOUNDRY_TARGETS_JSON: JSON.stringify([
      {
        id: 'live-bootstrap',
        provider: { kind: 'socketio', baseUrl: 'http://localhost:30000' },
        writeEnabled: false,
        integrationsEnabled: false,
      },
    ]),
  };
  const previous = new Map(Object.keys(overrides).map((key) => [key, env[key]]));
  const assign = (key: string, value: string | undefined) => {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  };
  for (const [key, value] of Object.entries(overrides)) {
    assign(key, value);
  }
  try {
    return await initialize();
  } finally {
    for (const [key, value] of previous) {
      assign(key, value);
    }
  }
}
