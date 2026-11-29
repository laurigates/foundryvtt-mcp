#!/usr/bin/env node

/** Run the disposable integration container, preserving failures through cleanup. */
import { spawn } from 'node:child_process';
import { constants } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const filename = fileURLToPath(import.meta.url);
const repository = resolve(dirname(filename), '..');

/**
 * Command overrides are used by offline subprocess regressions. CLI callers
 * use the fixed local compose file and installed Vitest executable below.
 * @param {{cwd?: string, compose?: {command: string, args: string[]}, tests?: {command: string, args: string[]}, testArgs?: string[]}} options
 */
export async function runIntegrationDocker(options = {}) {
  const cwd = options.cwd ?? repository;
  const compose = options.compose ?? {
    command: 'docker',
    args: ['compose', '-f', resolve(repository, 'docker-compose.test.yml')],
  };
  const tests = options.tests ?? {
    command: process.execPath,
    args: [
      resolve(repository, 'node_modules/vitest/vitest.mjs'),
      'run',
      '--config',
      resolve(repository, 'vitest.integration.config.ts'),
      ...(options.testArgs ?? []),
    ],
  };
  /** @type {import('node:child_process').ChildProcess | undefined} */
  let active;
  let cleaning = false;
  let interrupted = 0;
  const interrupt = (signal) => {
    interrupted ||= 128 + constants.signals[signal];
    // A second interrupt must not skip teardown after the tests have stopped.
    if (!cleaning) {
      active?.kill(signal);
    }
  };
  const onInterrupt = () => interrupt('SIGINT');
  const onTerminate = () => interrupt('SIGTERM');
  process.on('SIGINT', onInterrupt);
  process.on('SIGTERM', onTerminate);

  const run = (specification, extra = []) =>
    new Promise((settle) => {
      const child = spawn(specification.command, [...specification.args, ...extra], {
        cwd,
        stdio: 'inherit',
        shell: false,
      });
      active = child;
      child.once('error', () => {
        console.error('Unable to start an integration command');
        settle(127);
      });
      child.once('close', (code, signal) => {
        if (active === child) {
          active = undefined;
        }
        settle(code ?? (signal ? 128 + constants.signals[signal] : 1));
      });
    });

  let status = 1;
  try {
    status = await run(compose, ['up', '-d', '--wait']);
    if (status === 0 && interrupted === 0) {
      status = await run(tests);
    }
  } finally {
    cleaning = true;
    try {
      const cleanupStatus = await run(compose, ['down', '-v']);
      // Preserve the original start/test failure. A teardown failure still
      // fails the run when the tests themselves succeeded.
      if (status === 0) {
        status = cleanupStatus;
      }
    } finally {
      process.off('SIGINT', onInterrupt);
      process.off('SIGTERM', onTerminate);
    }
  }
  return interrupted || status;
}

if (process.argv[1] && resolve(process.argv[1]) === filename) {
  runIntegrationDocker({ testArgs: process.argv.slice(2) }).then(
    (status) => {
      process.exitCode = status;
    },
    () => {
      console.error('Integration container runner failed');
      process.exitCode = 1;
    },
  );
}
