/**
 * @fileoverview Configuration management for FoundryVTT MCP Server
 *
 * This module handles loading and validating configuration from environment variables
 * using Zod schemas for type safety and runtime validation.
 *
 * @version 0.1.0
 * @author FoundryVTT MCP Team
 */

import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * An integer setting with a lower bound, whose validation messages name its
 * environment variable. Without the bound an unusable value such as a
 * negative timeout loads silently and surfaces far from its cause (#319).
 */
function integerFromEnv(name: string, minimum: number) {
  const error = `${name} must be an integer of at least ${minimum}`;
  return z.number({ error }).int({ error }).min(minimum, { error });
}

/**
 * Parse an integer environment variable. Anything other than an optionally
 * signed run of decimal digits becomes NaN, which the schema rejects;
 * parseInt would read '5abc' as 5 and '1.9' as 1 (#293).
 */
function parseIntegerEnv(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  return /^\s*[+-]?\d+\s*$/.test(value) ? Number(value) : Number.NaN;
}

/**
 * An optional http(s) URL setting whose validation messages name its
 * environment variable.
 */
function httpUrlFromEnv(name: string) {
  const error = `${name} must be an http:// or https:// URL`;
  return z.string({ error }).refine((value) => {
    try {
      const { protocol } = new URL(value);
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  }, error);
}

/**
 * Zod schema for validating server configuration
 *
 * Defines the structure and validation rules for all configuration options,
 * including server settings, FoundryVTT connection details, and caching options.
 */
const ConfigSchema = z.object({
  serverName: z.string().default('foundryvtt-mcp'),
  serverVersion: z.string().default('0.1.0'),
  logLevel: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  nodeEnv: z.enum(['development', 'production', 'test']).default('development'),

  foundry: z.object({
    url: z
      .string()
      .url('Invalid FoundryVTT URL - must include protocol (http:// or https://)')
      .refine((url) => {
        try {
          const parsed = new URL(url);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      }, 'URL must use http:// or https:// protocol')
      .refine((url) => {
        try {
          const parsed = new URL(url);
          // Warning for localhost in production
          if (
            process.env.NODE_ENV === 'production' &&
            (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
          ) {
            console.warn('⚠️  Warning: Using localhost URL in production environment');
          }
          return true;
        } catch {
          return false;
        }
      }, 'URL validation failed'),
    apiKey: z.string().optional(),
    /**
     * The REST bridge server (foundryvtt-local-rest-api's Node server, :3030
     * by default). With FOUNDRY_API_KEY and Socket.IO credentials it enables
     * dual mode; see `src/foundry/transport.ts`.
     */
    restUrl: httpUrlFromEnv('FOUNDRY_REST_URL').optional(),
    username: z.string().optional(),
    password: z.string().optional(),
    userId: z.string().optional(),
    socketPath: z.string().default('/socket.io/'),
    timeout: integerFromEnv('FOUNDRY_TIMEOUT', 1).default(10000),
    retryAttempts: integerFromEnv('FOUNDRY_RETRY_ATTEMPTS', 0).default(3),
    retryDelay: integerFromEnv('FOUNDRY_RETRY_DELAY', 1).default(1000),
    writeEnabled: z.boolean().default(false),
  }),

  cache: z.object({
    enabled: z.boolean().default(true),
    ttlSeconds: integerFromEnv('CACHE_TTL_SECONDS', 1).default(300), // 5 minutes
    // A bound below 1 lets CacheService.set() insert past it (#267).
    maxSize: integerFromEnv('CACHE_MAX_SIZE', 1).default(1000),
  }),
});

/**
 * TypeScript type derived from the ConfigSchema
 *
 * This type provides compile-time type checking for configuration objects
 * and ensures consistency between the schema and type definitions.
 */
type SingleConfig = z.infer<typeof ConfigSchema>;
const TargetSchema = ConfigSchema.shape.foundry
  .extend({
    id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
    expectedWorldId: z.string().trim().min(1),
    passwordEnv: z.string().min(1).optional(),
    apiKeyEnv: z.string().min(1).optional(),
  })
  .strict();
const TargetsSchema = z.strictObject({
  version: z.literal(1).default(1),
  targets: z.array(TargetSchema).min(1),
});

export type TargetConfig = z.infer<typeof TargetSchema>;
type Config =
  | (SingleConfig & { targets?: never })
  | (Omit<SingleConfig, 'foundry'> & { targets: TargetConfig[]; foundry?: never });

// Only these fixed diagnostics may reach stderr. Target IDs, paths and
// validation messages can all originate in a credential-bearing document.
const TARGET_ERRORS = {
  sources: 'Set only one of FOUNDRY_TARGETS_JSON and FOUNDRY_TARGETS_FILE',
  file: 'Invalid FOUNDRY_TARGETS_FILE',
  json: 'Invalid FOUNDRY_TARGETS_JSON',
  schema: 'Invalid target configuration. Check the target fields and schema version.',
  duplicate: 'Duplicate target id. Give each target a unique id.',
  password: 'Missing or conflicting password for target. Check password and passwordEnv.',
  apiKey: 'Missing or conflicting API key for target. Check apiKey and apiKeyEnv.',
  credentials: 'Each target requires Socket.IO credentials',
  bridge: 'Each target requires both restUrl and apiKey for dual mode',
} as const;

class TargetConfigError extends Error {
  constructor(readonly reason: keyof typeof TARGET_ERRORS) {
    super(TARGET_ERRORS[reason]);
  }
}

/** An explicit target never inherits credentials or write permissions from another world. */
function readTargets(): TargetConfig[] | undefined {
  const { FOUNDRY_TARGETS_JSON: json, FOUNDRY_TARGETS_FILE: file } = process.env;
  if (json === undefined && file === undefined) {
    return undefined;
  }
  if (json !== undefined && file !== undefined) {
    throw new TargetConfigError('sources');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(file !== undefined ? readFileSync(file, 'utf8') : (json ?? ''));
  } catch {
    // JSON.parse can include credentials from the input in its error message.
    throw new TargetConfigError(file !== undefined ? 'file' : 'json');
  }
  const parsed = TargetsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new TargetConfigError('schema');
  }
  const ids = new Set<string>();
  for (const target of parsed.data.targets) {
    if (ids.has(target.id)) {
      throw new TargetConfigError('duplicate');
    }
    ids.add(target.id);
    for (const key of ['password', 'apiKey'] as const) {
      const variable = target[`${key}Env`];
      if (!variable) {
        continue;
      }
      if (target[key] !== undefined || !process.env[variable]) {
        throw new TargetConfigError(key);
      }
      target[key] = process.env[variable];
    }
    if (!(target.userId || target.username) || !target.password) {
      throw new TargetConfigError('credentials');
    }
    if (Boolean(target.apiKey) !== Boolean(target.restUrl)) {
      throw new TargetConfigError('bridge');
    }
  }
  return parsed.data.targets;
}

// Use the schema path only to select a trusted hint. Never print the path or
// the validator's message, even if a future validator includes the input.
const CONFIG_HINTS = new Map([
  ['logLevel', 'LOG_LEVEL must be debug, info, warn or error'],
  ['nodeEnv', 'NODE_ENV must be development, production or test'],
  ['foundry.url', 'FOUNDRY_URL must be an http:// or https:// URL'],
  ['foundry.restUrl', 'FOUNDRY_REST_URL must be an http:// or https:// URL'],
  ['foundry.timeout', 'FOUNDRY_TIMEOUT must be an integer of at least 1'],
  ['foundry.retryAttempts', 'FOUNDRY_RETRY_ATTEMPTS must be an integer of at least 0'],
  ['foundry.retryDelay', 'FOUNDRY_RETRY_DELAY must be an integer of at least 1'],
  ['cache.ttlSeconds', 'CACHE_TTL_SECONDS must be an integer of at least 1'],
  ['cache.maxSize', 'CACHE_MAX_SIZE must be an integer of at least 1'],
]);

/**
 * Loads and validates configuration from environment variables
 *
 * Reads configuration from process.env, applies defaults where appropriate,
 * and validates the result against the ConfigSchema. In test environments,
 * throws errors instead of exiting the process to allow proper test handling.
 *
 * @returns Validated configuration object
 * @throws Error in test environment, process exits with code 1 in production
 * @example
 * ```typescript
 * const config = loadConfig();
 * console.log(`Server: ${config.serverName} v${config.serverVersion}`);
 * console.log(`FoundryVTT URL: ${config.foundry.url}`);
 * ```
 */
function loadConfig(): Config {
  const rawConfig = {
    serverName: process.env.MCP_SERVER_NAME,
    serverVersion: process.env.MCP_SERVER_VERSION,
    logLevel: process.env.LOG_LEVEL,
    nodeEnv: process.env.NODE_ENV,

    foundry: {
      url: process.env.FOUNDRY_URL,
      apiKey: process.env.FOUNDRY_API_KEY,
      restUrl: process.env.FOUNDRY_REST_URL || undefined,
      username: process.env.FOUNDRY_USERNAME,
      password: process.env.FOUNDRY_PASSWORD,
      userId: process.env.FOUNDRY_USER_ID,
      socketPath: process.env.FOUNDRY_SOCKET_PATH,
      timeout: parseIntegerEnv(process.env.FOUNDRY_TIMEOUT),
      retryAttempts: parseIntegerEnv(process.env.FOUNDRY_RETRY_ATTEMPTS),
      retryDelay: parseIntegerEnv(process.env.FOUNDRY_RETRY_DELAY),
      writeEnabled:
        process.env.FOUNDRY_WRITE_ENABLED !== undefined
          ? process.env.FOUNDRY_WRITE_ENABLED === 'true'
          : undefined,
    },

    cache: {
      enabled:
        process.env.CACHE_ENABLED !== undefined ? process.env.CACHE_ENABLED === 'true' : undefined,
      ttlSeconds: parseIntegerEnv(process.env.CACHE_TTL_SECONDS),
      maxSize: parseIntegerEnv(process.env.CACHE_MAX_SIZE),
    },
  };

  try {
    const targets = readTargets();
    if (targets) {
      return { ...ConfigSchema.omit({ foundry: true }).parse(rawConfig), targets };
    }
    return ConfigSchema.parse(rawConfig);
  } catch (error) {
    if (error instanceof z.ZodError) {
      console.error('❌ Configuration validation failed:');
      error.issues.forEach((err) => {
        console.error(CONFIG_HINTS.get(err.path.join('.')) ?? 'Invalid configuration setting');

        // Provide specific guidance for common URL errors
        if (err.path.includes('url')) {
          console.error('  💡 URL Examples:');
          console.error('     • Local: http://localhost:30000');
          console.error('     • Reverse Proxy: https://foundry.example.com');
          console.error('     • Network IP: http://192.168.1.100:30000');
          console.error('     • Custom Port: https://foundry.example.com:8443');
        }
      });
      console.error('\n📋 Configuration Help:');
      console.error('  • Check your environment variables and .env file');
      console.error('  • Ensure FOUNDRY_URL includes protocol (http:// or https://)');
      console.error('  • For setup guidance, see: SETUP_GUIDE.md');
      console.error('  • Run the setup wizard: npm run setup');
    } else if (error instanceof TargetConfigError) {
      console.error(TARGET_ERRORS[error.reason]);
    } else {
      console.error('Failed to load configuration. Check your environment settings.');
    }

    // In test environment, throw error instead of exiting process
    if (process.env.NODE_ENV === 'test') {
      throw error;
    }

    process.exit(1);
  }
}

/**
 * Cached configuration instance
 */
let _config: Config | null = null;

/**
 * Gets the global configuration instance
 *
 * This loads and caches the configuration on first access, allowing tests
 * to set environment variables before triggering configuration validation.
 *
 * @returns Validated configuration object
 * @example
 * ```typescript
 * import { config } from './config/index.js';
 *
 * console.log(`Connecting to ${config.foundry.url}`);
 * if (config.foundry.apiKey) {
 *   console.log('Using local REST API module with API key');
 * } else {
 *   console.log('Using WebSocket connection with username/password');
 * }
 * ```
 */
export const config = new Proxy({} as Config, {
  get(_target, prop) {
    if (_config === null) {
      _config = loadConfig();
    }
    return _config[prop as keyof Config];
  },
});

/**
 * Resets the cached configuration - used for testing
 * @internal
 */
export function resetConfig(): void {
  _config = null;
}

/**
 * Export the Config type for use in other modules
 *
 * @example
 * ```typescript
 * import type { Config } from './config/index.js';
 *
 * function processConfig(cfg: Config) {
 *   // Process configuration
 * }
 * ```
 */
export type { Config };
