/**
 * The MCP stdio transport shuts a server down by closing its stdin; signals are
 * only the client's fallback (#317). Runs the real entrypoint against a loopback
 * HTTP fixture in REST-only mode, so no Foundry server is needed.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const entrypoint = fileURLToPath(new URL('../index.ts', import.meta.url));
const tsxLoader = createRequire(import.meta.url).resolve('tsx');
const STARTED = 'FoundryVTT MCP Server started successfully';
const SHUTDOWN = 'FoundryVTT MCP Server shutdown completed';

describe('stdio shutdown (#317)', () => {
  let fixture: Server;
  /** Empty working directory, so no developer .env is loaded. */
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'foundry-stdin-'));
    fixture = createServer((_request, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ success: true, data: { id: 'w', title: 'Fixture' } }));
    });
    await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve));
  });

  afterEach(async () => {
    fixture.closeAllConnections();
    await new Promise((resolve) => fixture.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });

  /** Starts the server and calls `stop` once it is serving; SIGKILL after 10 s. */
  async function runUntilStarted(stop: (child: ReturnType<typeof spawn>) => void) {
    const { port } = fixture.address() as AddressInfo;
    const child = spawn(process.execPath, ['--import', tsxLoader, entrypoint], {
      cwd: directory,
      env: {
        PATH: process.env.PATH,
        FOUNDRY_URL: `http://127.0.0.1:${port}`,
        FOUNDRY_API_KEY: 'fixture-key',
        LOG_LEVEL: 'info',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 10000,
      killSignal: 'SIGKILL',
    });
    // Log lines may arrive on either stream.
    let output = '';
    let stopped = false;
    const onData = (chunk: Buffer) => {
      output += chunk.toString();
      if (!stopped && output.includes(STARTED)) {
        stopped = true;
        stop(child);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
      (resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code, signal) => resolve({ code, signal }));
      },
    );
    return { ...exit, output };
  }

  it('exits 0 through the normal shutdown path when stdin closes', async () => {
    const result = await runUntilStarted((child) => child.stdin?.end());

    expect(result, result.output).toMatchObject({ code: 0, signal: null });
    expect(result.output).toContain(SHUTDOWN);
  }, 15000);

  it('shuts down once when a signal follows the stdin close', async () => {
    const result = await runUntilStarted((child) => {
      child.stdin?.end();
      child.kill('SIGTERM');
    });

    expect(result, result.output).toMatchObject({ code: 0, signal: null });
    expect(result.output.split(SHUTDOWN)).toHaveLength(2);
  }, 15000);
});
