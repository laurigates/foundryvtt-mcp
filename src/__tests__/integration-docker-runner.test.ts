import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

/** Every subprocess is Node running a local fixture; Docker and Vitest are never launched. */
async function fixture(options: {
  up?: number;
  tests?: number;
  down?: number;
  wait?: boolean;
  missingTestCommand?: boolean;
}) {
  const directory = await mkdtemp(join(tmpdir(), 'integration runner '));
  directories.push(directory);
  const fake = join(directory, 'fake-command.mjs');
  const driver = join(directory, 'driver.mjs');
  const log = join(directory, 'calls.jsonl');
  await writeFile(
    fake,
    `
import { appendFileSync } from 'node:fs';
const args = process.argv.slice(2);
const phase = args[0] === 'compose' ? (args.includes('up') ? 'up' : 'down') : 'tests';
appendFileSync(process.env.FIXTURE_LOG, JSON.stringify({phase,args}) + '\\n');
if (phase === 'tests' && process.env.FIXTURE_WAIT === '1') {
  process.on('SIGTERM', () => process.exit(143));
  process.on('SIGINT', () => process.exit(130));
  console.log('fixture test waiting');
  setInterval(() => {}, 1000);
} else {
  process.exit(Number(process.env['FIXTURE_' + phase.toUpperCase()]));
}
`,
  );
  await writeFile(
    driver,
    `
import { runIntegrationDocker } from ${JSON.stringify(new URL('../../scripts/test-integration-docker.mjs', import.meta.url).href)};
process.exitCode = await runIntegrationDocker({
  cwd: ${JSON.stringify(directory)},
  compose: {command: process.execPath, args: [${JSON.stringify(fake)}, 'compose']},
  tests: {
    command: ${options.missingTestCommand ? JSON.stringify(join(directory, 'missing-command')) : 'process.execPath'},
    args: [${JSON.stringify(fake)}, 'tests', 'one literal argument; no shell']
  }
});
`,
  );
  const child = spawn(process.execPath, [driver], {
    cwd: directory,
    // Deliberately do not inherit Foundry credentials or service configuration.
    env: {
      FIXTURE_LOG: log,
      FIXTURE_UP: String(options.up ?? 0),
      FIXTURE_TESTS: String(options.tests ?? 0),
      FIXTURE_DOWN: String(options.down ?? 0),
      FIXTURE_WAIT: options.wait ? '1' : '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += String(chunk);
  });
  child.stderr.on('data', (chunk) => {
    output += String(chunk);
  });
  const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    },
  );
  return {
    child,
    closed,
    output: () => output,
    calls: async () =>
      (await readFile(log, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { phase: string; args: string[] }),
  };
}

describe('integration Docker runner (offline subprocesses)', () => {
  it.each([
    [{}, 0, ['up', 'tests', 'down']],
    [{ up: 31 }, 31, ['up', 'down']],
    [{ tests: 7 }, 7, ['up', 'tests', 'down']],
    [{ tests: 7, down: 8 }, 7, ['up', 'tests', 'down']],
    [{ down: 8 }, 8, ['up', 'tests', 'down']],
    [{ missingTestCommand: true }, 127, ['up', 'down']],
  ] as const)(
    'preserves the failure and always attempts cleanup: %j',
    async (options, code, phases) => {
      const run = await fixture(options);
      expect(await run.closed, run.output()).toEqual({ code, signal: null });
      const calls = await run.calls();
      expect(calls.map((call) => call.phase)).toEqual(phases);
      expect(calls.at(-1)?.args).toEqual(['compose', 'down', '-v']);
      const tests = calls.find((call) => call.phase === 'tests');
      if (tests) {
        expect(tests.args).toEqual(['tests', 'one literal argument; no shell']);
      }
    },
  );

  it('cleans up after SIGTERM and preserves the interrupted status', async () => {
    const run = await fixture({ wait: true });
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Fixture did not reach the test phase')),
          5000,
        );
        const ready = () => {
          if (run.output().includes('fixture test waiting')) {
            clearTimeout(timer);
            run.child.stdout.off('data', ready);
            resolve();
          }
        };
        run.child.stdout.on('data', ready);
        ready();
      });
      run.child.kill('SIGTERM');
      expect(await run.closed, run.output()).toEqual({ code: 143, signal: null });
      expect((await run.calls()).map((call) => call.phase)).toEqual(['up', 'tests', 'down']);
    } finally {
      if (run.child.exitCode === null && run.child.signalCode === null) {
        run.child.kill('SIGTERM');
        await run.closed;
      }
    }
  });
});
