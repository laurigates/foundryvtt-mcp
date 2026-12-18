import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { describe, it } from 'vitest';
import { LiveVerificationError } from './config.js';
import { loadNativeStdioConfiguration, nativeStdioTargetsJson } from './native-stdio-config.js';
import { verifyNativeStdio } from './native-stdio-harness.js';

const configuration = loadNativeStdioConfiguration();

describe('built MCP native stdio fixture verification', () => {
  if (!configuration.enabled) {
    it.skip(configuration.reason, () => {});
    return;
  }
  it('isolates colliding IDs and verifies explicitly configured write/read/restoration', async ({
    annotate,
  }) => {
    const cwd = await mkdtemp(join(tmpdir(), 'foundry-native-stdio-')).catch(() => {
      throw new LiveVerificationError(
        'temporary-directory',
        'Could not prepare the stdio test directory.',
      );
    });
    const client = new Client({ name: 'native-stdio-verification', version: '1.0.0' });
    let protocolErrors = 0;
    client.onerror = () => {
      protocolErrors += 1;
    };
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (
        value === undefined ||
        /^(FOUNDRY_|MCP_|DOTENV_)/.test(key) ||
        key === 'NODE_OPTIONS' ||
        key === 'LOG_LEVEL'
      ) {
        continue;
      }
      env[key] = value;
    }
    env.FOUNDRY_TARGETS_JSON = nativeStdioTargetsJson(configuration);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('../../dist/index.js', import.meta.url))],
      cwd,
      env,
      stderr: 'pipe',
    });
    // Drain diagnostics without publishing private world/configuration data.
    transport.stderr?.on('data', () => {});
    const failures: string[] = [];
    let evidence: Awaited<ReturnType<typeof verifyNativeStdio>> | undefined;
    try {
      await client.connect(transport, { timeout: configuration.timeoutMs });
      evidence = await verifyNativeStdio(configuration, {
        listTools: () => client.listTools(),
        listResources: () => client.listResources(),
        call: async (name, args) =>
          (await client.callTool({ name, arguments: args }, undefined, {
            timeout: configuration.timeoutMs,
          })) as CallToolResult,
        read: (uri) => client.readResource({ uri }, { timeout: configuration.timeoutMs }),
        protocolErrors: () => protocolErrors,
        close: () => client.close(),
      });
    } catch (error) {
      failures.push(error instanceof LiveVerificationError ? error.code : 'native-stdio');
    } finally {
      try {
        await client.close();
      } catch {
        failures.push('close');
      }
      // Read back persisted values after failed or successful verification,
      // independently of the closed MCP process and its in-memory snapshots.
      try {
        const { SocketIOProvider } = await import('../../src/providers/socketio.js');
        const results = await Promise.allSettled(
          configuration.actors.map(async (actor) => {
            const target = configuration.targets.find((entry) => entry.id === actor.targetId);
            if (!target) {
              throw new Error('Missing fixture target');
            }
            const provider = new SocketIOProvider(target.provider);
            try {
              await provider.connect();
              const info = await provider.inspect();
              const document = await provider.getActor(actor.actorId);
              if (
                info.world.id !== target.expectedWorldId ||
                document.name !== actor.name ||
                document.hp?.value !== actor.hp ||
                document.hp?.max !== actor.maxHp
              ) {
                throw new LiveVerificationError(
                  'persisted-restoration',
                  'Independent persisted-state restoration check failed.',
                );
              }
            } finally {
              await provider.disconnect();
            }
          }),
        );
        if (results.some((result) => result.status === 'rejected')) {
          failures.push('persisted-restoration');
        }
      } catch {
        failures.push('persisted-restoration');
      }
      try {
        await rm(cwd, { recursive: true, force: true });
      } catch {
        failures.push('temporary-directory-cleanup');
      }
    }
    if (protocolErrors > 0) {
      failures.push('protocol-output');
    }
    if (failures.length || !evidence) {
      throw new LiveVerificationError(
        'native-stdio',
        `Native stdio fixture verification failed (${[...new Set(failures)].join(';')}). Response details are withheld.`,
      );
    }
    await annotate(
      JSON.stringify({ ...evidence, protocolErrors, persistedRestoration: true }),
      'native-stdio-results',
    );
  }, 600000);
});
