import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { deserializeMessage, serializeMessage } from '@modelcontextprotocol/sdk/shared/stdio.js';
import {
  InitializeResultSchema,
  type JSONRPCMessage,
  LATEST_PROTOCOL_VERSION,
  ListToolsResultSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { describe, expect, it } from 'vitest';

const entrypoint = fileURLToPath(new URL('../index.ts', import.meta.url));
const loggerUrl = new URL('../utils/logger.ts', import.meta.url).href;
const tsxLoader = createRequire(import.meta.url).resolve('tsx');

async function exchangeProtocol(directory: string, environment: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, ['--import', tsxLoader, entrypoint], {
    cwd: directory,
    env: environment,
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 10000,
    killSignal: 'SIGKILL',
  });
  const messages: JSONRPCMessage[] = [];
  const invalidLines: string[] = [];
  let stderr = '';
  let inputError: Error | undefined;
  const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    },
  );
  const output = createInterface({ input: child.stdout, crlfDelay: Infinity });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
  });
  child.stdin.on('error', (error) => {
    inputError = error;
  });
  output.on('line', (line) => {
    let message: JSONRPCMessage;
    try {
      // Use the installed SDK's actual framing/parser, including schema checks.
      message = deserializeMessage(line);
    } catch {
      invalidLines.push(line);
      return;
    }
    messages.push(message);
    if ('id' in message && message.id === 1) {
      child.stdin.write(serializeMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }));
      child.stdin.write(
        serializeMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      );
    } else if ('id' in message && message.id === 2) {
      child.kill('SIGTERM');
    }
  });
  child.stdin.write(
    serializeMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: LATEST_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'stdio-protocol-fixture', version: '1' },
      },
    }),
  );
  try {
    return { ...(await closed), messages, invalidLines, stderr, inputError };
  } finally {
    output.close();
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await closed.catch(() => {});
    }
  }
}

describe('actual MCP entrypoint over stdio', () => {
  it.each([
    { label: 'default info', logLevel: undefined },
    { label: 'debug', logLevel: 'debug' },
  ])(
    'keeps every stdout line valid JSON-RPC at $label level',
    async ({ logLevel }) => {
      const directory = await mkdtemp(join(tmpdir(), 'foundry-stdio-'));
      try {
        const modulePath = join(directory, 'provider.mjs');
        await writeFile(
          modulePath,
          `import { logger } from ${JSON.stringify(loggerUrl)};
export const providerPlugin = {
  apiVersion: 1,
  id: 'stdio-fixture',
  createProvider() {
    let connected = false;
    return {
      kind: 'external',
      capabilities: new Set(),
      getTransportMode: () => 'rest',
      connect: async () => {
        connected = true;
        logger.debug('Offline provider connected');
      },
      disconnect: async () => { connected = false; },
      isConnected: () => connected,
      isWorldDataStale: () => false,
      hasWorldData: () => false,
      getWorldData: () => null,
      refreshWorldData: async () => {},
      getGeneration: () => 1,
      supportsOperation: () => false,
      supportsTool: () => false,
      execute: async () => { throw new Error('No fixture operations'); },
      inspect: async () => ({
        world: { id: 'stdio-world', title: 'Stdio fixture' },
        system: { id: 'fixture', version: '1.0.0' },
        foundryVersion: '14.0',
        modules: [],
        ready: connected
      })
    };
  }
};`,
        );
        const environment = { ...process.env };
        for (const key of Object.keys(environment)) {
          if (
            key.startsWith('FOUNDRY_') ||
            key.startsWith('MCP_') ||
            key.startsWith('DOTENV_') ||
            key === 'LOG_LEVEL' ||
            key === 'NODE_OPTIONS'
          ) {
            delete environment[key];
          }
        }
        Object.assign(environment, {
          NODE_ENV: 'test',
          FOUNDRY_TARGETS_JSON: JSON.stringify({
            version: 1,
            targets: [
              {
                id: 'fixture',
                expectedWorldId: 'stdio-world',
                integrationsEnabled: false,
                provider: { kind: 'external', id: 'stdio-fixture', modulePath },
              },
            ],
          }),
        });
        if (logLevel !== undefined) {
          environment.LOG_LEVEL = logLevel;
        }

        // This provider is entirely in memory: no sockets or HTTP clients exist.
        const result = await exchangeProtocol(directory, environment);
        expect(result.inputError).toBeUndefined();
        expect(result.signal).toBeNull();
        expect(result.code).toBe(0);
        expect(result.invalidLines).toEqual([]);
        const initialized = result.messages.find((message) => 'id' in message && message.id === 1);
        expect(initialized).toHaveProperty('result');
        const initialization = InitializeResultSchema.parse(
          initialized && 'result' in initialized ? initialized.result : undefined,
        );
        expect(initialization.protocolVersion).toBe(LATEST_PROTOCOL_VERSION);
        const listed = result.messages.find((message) => 'id' in message && message.id === 2);
        expect(listed).toHaveProperty('result');
        const tools = ListToolsResultSchema.parse(
          listed && 'result' in listed ? listed.result : undefined,
        );
        expect(tools.tools.some((tool) => tool.name === 'list_targets')).toBe(true);
        expect(result.stderr).toContain('INFO: FoundryVTT MCP Server started');
        if (logLevel === 'debug') {
          expect(result.stderr).toContain('DEBUG: Offline provider connected');
        } else {
          expect(result.stderr).not.toContain('Offline provider connected');
        }
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
    15000,
  );
});
