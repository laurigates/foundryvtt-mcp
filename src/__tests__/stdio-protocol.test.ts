import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { deserializeMessage, serializeMessage } from '@modelcontextprotocol/sdk/shared/stdio.js';
import {
  CallToolResultSchema,
  InitializeResultSchema,
  type JSONRPCMessage,
  LATEST_PROTOCOL_VERSION,
  ListToolsResultSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { describe, expect, it } from 'vitest';

const entrypoint = fileURLToPath(new URL('../index.ts', import.meta.url));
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
      // Parse every stdout line with the SDK, including its JSON-RPC schema checks.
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
      child.stdin.write(
        serializeMessage({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'roll_dice', arguments: { formula: '1d1' } },
        }),
      );
    } else if ('id' in message && message.id === 3) {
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
      const requests: string[] = [];
      // Exercise the existing REST transport against an isolated loopback fixture.
      const fixture = createServer((request, response) => {
        const route = `${request.method} ${request.url}`;
        requests.push(route);
        request.resume();
        response.setHeader('Content-Type', 'application/json');
        if (request.headers['x-api-key'] !== 'stdio-fixture-key') {
          response.writeHead(401).end('{}');
        } else if (route === 'GET /api/world') {
          response.end(
            JSON.stringify({
              success: true,
              data: { id: 'stdio-world', title: 'Stdio fixture' },
            }),
          );
        } else if (route === 'POST /api/dice/roll') {
          response.end(
            JSON.stringify({
              success: true,
              data: { total: 1, breakdown: [{ dice: '1d1', results: [1] }] },
            }),
          );
        } else {
          response.writeHead(404).end('{}');
        }
      });
      try {
        await new Promise<void>((resolve, reject) => {
          fixture.once('error', reject);
          fixture.listen(0, '127.0.0.1', () => {
            fixture.off('error', reject);
            resolve();
          });
        });
        const address = fixture.address();
        if (address === null || typeof address === 'string') {
          throw new Error('Expected a loopback TCP fixture address');
        }

        const environment = { ...process.env };
        for (const key of Object.keys(environment)) {
          if (
            key.startsWith('FOUNDRY_') ||
            key.startsWith('MCP_') ||
            key.startsWith('CACHE_') ||
            key.startsWith('DOTENV_') ||
            key === 'LOG_LEVEL' ||
            key === 'NODE_OPTIONS' ||
            /^(http|https|all|no)_proxy$/i.test(key)
          ) {
            delete environment[key];
          }
        }
        Object.assign(environment, {
          NODE_ENV: 'test',
          FOUNDRY_URL: `http://127.0.0.1:${address.port}`,
          FOUNDRY_API_KEY: 'stdio-fixture-key',
          FOUNDRY_TIMEOUT: '2000',
        });
        if (logLevel !== undefined) {
          environment.LOG_LEVEL = logLevel;
        }

        const result = await exchangeProtocol(directory, environment);
        expect(result.inputError).toBeUndefined();
        expect(result.signal, result.stderr.slice(-4000)).toBeNull();
        expect(result.code, result.stderr.slice(-4000)).toBe(0);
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
        expect(tools.tools.some((tool) => tool.name === 'roll_dice')).toBe(true);
        const called = result.messages.find((message) => 'id' in message && message.id === 3);
        expect(called).toHaveProperty('result');
        const roll = CallToolResultSchema.parse(
          called && 'result' in called ? called.result : undefined,
        );
        expect(roll.isError).not.toBe(true);
        expect(roll.content).toEqual([
          expect.objectContaining({ type: 'text', text: expect.stringContaining('**Total:** 1') }),
        ]);
        expect(roll.content).toEqual([
          expect.objectContaining({
            type: 'text',
            text: expect.stringContaining('**Source:** FoundryVTT server'),
          }),
        ]);
        expect(roll.content).toEqual([
          expect.objectContaining({
            type: 'text',
            text: expect.stringContaining('**Breakdown:** 1d1: 1'),
          }),
        ]);
        expect(requests).toEqual(['GET /api/world', 'POST /api/dice/roll']);
        expect(result.stderr).toContain('INFO: FoundryVTT MCP Server started successfully');
        expect(result.stderr).toContain('INFO: FoundryVTT MCP Server shutdown completed');
        if (logLevel === 'debug') {
          expect(result.stderr).toContain('DEBUG: Routing tool request: roll_dice');
        } else {
          expect(result.stderr).not.toContain('DEBUG:');
        }
      } finally {
        fixture.closeAllConnections();
        if (fixture.listening) {
          await new Promise<void>((resolve, reject) => {
            fixture.close((error) => (error ? reject(error) : resolve()));
          });
        }
        await rm(directory, { recursive: true, force: true });
      }
    },
    15000,
  );
});
