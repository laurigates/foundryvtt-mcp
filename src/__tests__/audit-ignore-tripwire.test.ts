/**
 * Tripwire for the `bun audit --ignore` exceptions in .github/workflows/security.yml (#247, #278).
 *
 * The Dependency Audit job ignores two minimatch advisories, GHSA-g3hv-75wg-m249 (ReDoS,
 * fixed in 11.0.1) and GHSA-c859-jr93-m5j4 (`escape()` output, fixed in 11.0.8), because
 * their only path is the devDependency typedoc, whose 0.28.x line declares minimatch ^10
 * and crashes on minimatch 11 (TypeStrong/typedoc#3150). An ignore covers the advisory for
 * every package, so it stays correct only while typedoc is the sole lock entry that asks
 * for a pre-11 minimatch and every minimatch 11 in the lock is a fixed one.
 *
 * Resolutions when this test fails:
 * - typedoc no longer asks for minimatch < 11 (Renovate bumped it): remove both `--ignore`s
 *   from security.yml and delete this file. Updating the test instead leaves a stale
 *   exception in CI.
 * - another package now asks for minimatch < 11: bump or override that package; the
 *   `--ignore` would otherwise hide its advisory. Widening the allowed list here does not
 *   make that path safe.
 * - the lock resolves a minimatch 11 below 11.0.8: update it.
 * - security.yml no longer carries the `--ignore`s: delete this file.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Ranges: >=7.0.0 <11.0.1 and >=7.4.0 <=11.0.7. */
const ADVISORIES = ['GHSA-g3hv-75wg-m249', 'GHSA-c859-jr93-m5j4'];
/** minimatch major with a release outside both ranges, and the first such 11.0.x patch. */
const FIXED_MAJOR = 11;
const FIXED_PATCH = 8;
/** The one package the exception is meant for. */
const EXPECTED_DEPENDENT = 'typedoc';

const repoFile = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** Advisory IDs passed to `--ignore` on non-comment `bun audit` lines of a workflow. */
function ignoredAdvisories(workflow: string): string[] {
  return workflow
    .split('\n')
    .filter((line) => !line.trim().startsWith('#') && line.includes('bun audit'))
    .flatMap((line) => [...line.matchAll(/--ignore[= ](\S+)/g)])
    .flatMap((match) => (match[1] ?? '').split(','))
    .filter((id) => id.length > 0);
}

type LockEntry = [string, string, Record<string, Record<string, string> | undefined>?];

/** bun.lock is JSON with trailing commas. */
function parseBunLock(text: string): { packages: Record<string, LockEntry> } {
  return JSON.parse(text.replace(/,(\s*[}\]])/g, '$1'));
}

/** Lowest major a semver range admits, read from its first number ("^10.2.5" -> 10). */
function floorMajor(range: string): number {
  const match = range.match(/\d+/);
  return match ? Number(match[0]) : Number.NaN;
}

/** The minimatch major the lock installs for the package at `key`, looked up as Node would. */
function installedMinimatchMajor(packages: Record<string, LockEntry>, key: string): number {
  for (let path = key; path !== ''; path = path.slice(0, Math.max(0, path.lastIndexOf('/')))) {
    const nested = packages[`${path}/minimatch`];
    if (nested) {
      return floorMajor(nested[0]);
    }
  }
  return floorMajor(packages.minimatch?.[0] ?? '');
}

/**
 * Names of lock packages that declare a minimatch range below FIXED_MAJOR and have no
 * override in package.json that installs a newer one for them.
 */
function vulnerableMinimatchDependents(lockText: string): string[] {
  const { packages } = parseBunLock(lockText);
  const names = Object.entries(packages).flatMap(([key, [ident, , meta]]) => {
    const range = meta?.dependencies?.minimatch ?? meta?.optionalDependencies?.minimatch;
    if (range === undefined || floorMajor(range) >= FIXED_MAJOR) {
      return [];
    }
    if (installedMinimatchMajor(packages, key) >= FIXED_MAJOR) {
      return [];
    }
    return [ident.slice(0, ident.lastIndexOf('@'))];
  });
  return [...new Set(names)].sort();
}

/** Resolved minimatch 11.0.x versions that an ignored advisory still covers. */
function vulnerableMinimatch11(lockText: string): string[] {
  const { packages } = parseBunLock(lockText);
  return Object.values(packages)
    .map(([ident]) => ident)
    .filter((ident) => {
      const patch = ident.match(/^minimatch@11\.0\.(\d+)$/)?.[1];
      return patch !== undefined && Number(patch) < FIXED_PATCH;
    });
}

/** Reasons the `--ignore` exceptions are no longer justified; empty while they still are. */
function staleIgnoreProblems(workflow: string, lockText: string): string[] {
  const ignored = ignoredAdvisories(workflow).filter((id) => ADVISORIES.includes(id));
  if (ignored.length === 0) {
    return [];
  }
  const dependents = vulnerableMinimatchDependents(lockText);
  const problems: string[] = [];
  if (!dependents.includes(EXPECTED_DEPENDENT)) {
    problems.push(
      `${EXPECTED_DEPENDENT} no longer declares minimatch < ${FIXED_MAJOR}: remove ` +
        `--ignore=${ignored.join(', ')} from .github/workflows/security.yml and delete this test`,
    );
  }
  const others = dependents.filter((name) => name !== EXPECTED_DEPENDENT);
  if (others.length > 0) {
    problems.push(
      `minimatch < ${FIXED_MAJOR} is also declared by ${others.join(', ')}; ` +
        `--ignore=${ignored.join(', ')} would hide that path, so bump or override it`,
    );
  }
  const outdated = vulnerableMinimatch11(lockText);
  if (outdated.length > 0) {
    problems.push(`the lock resolves ${outdated.join(', ')}; update it to 11.0.${FIXED_PATCH}+`);
  }
  return problems;
}

describe('bun audit --ignore tripwire (#247, #278)', () => {
  const workflow = repoFile('.github/workflows/security.yml');
  const lock = repoFile('bun.lock');

  it('security.yml ignores exactly these advisories, so this tripwire covers every ignore', () => {
    // If the ignores were removed on purpose, delete this file.
    expect(ignoredAdvisories(workflow).sort()).toEqual([...ADVISORIES].sort());
  });

  it(`the ignores are still justified: only ${EXPECTED_DEPENDENT} declares minimatch < ${FIXED_MAJOR}`, () => {
    expect(staleIgnoreProblems(workflow, lock)).toEqual([]);
  });

  describe('meta: the check fires on constructed inputs', () => {
    const ignoringWorkflow = [
      '# bun audit --ignore=GHSA-comment-only must not count',
      `        run: bun audit --audit-level=moderate ${ADVISORIES.map((id) => `--ignore=${id}`).join(' ')}`,
    ].join('\n');
    const lockWith = (deps: Record<string, string>): string =>
      `{\n  "lockfileVersion": 1,\n  "packages": {\n${Object.entries(deps)
        .map(
          ([name, range]) =>
            `    "${name}": ["${name}@1.0.0", "", { "dependencies": { "minimatch": "${range}", }, }, "sha512-x"],\n`,
        )
        .join('')}  },\n}\n`;

    it('reads --ignore only from non-comment bun audit lines', () => {
      expect(ignoredAdvisories(ignoringWorkflow)).toEqual(ADVISORIES);
    });

    it('passes while typedoc is the only pre-11 dependent', () => {
      expect(
        staleIgnoreProblems(ignoringWorkflow, lockWith({ typedoc: '^10.2.5', other: '^11.0.5' })),
      ).toEqual([]);
    });

    it('fires once typedoc declares minimatch ^11', () => {
      const problems = staleIgnoreProblems(ignoringWorkflow, lockWith({ typedoc: '^11.0.5' }));
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(`remove --ignore=${ADVISORIES[0]}`);
    });

    it('fires when another package declares minimatch < 11', () => {
      const problems = staleIgnoreProblems(
        ignoringWorkflow,
        lockWith({ typedoc: '^10.2.5', glob: '^10.2.2' }),
      );
      expect(problems).toEqual([expect.stringContaining('also declared by glob;')]);
    });

    it('passes for a package that an override gives minimatch 11, and only for that one', () => {
      const deps = lockWith({ typedoc: '^10.2.5', '@scope/tool': '~10.2.4', glob: '^10.2.2' });
      const lockAt = (path: string): string =>
        deps.replace(
          '"packages": {',
          `"packages": { "${path}": ["minimatch@11.0.10", "", {}, "sha512-x"], "minimatch": ["minimatch@10.2.6", "", {}, "sha512-x"],`,
        );
      expect(staleIgnoreProblems(ignoringWorkflow, lockAt('@scope/tool/minimatch'))).toEqual([
        expect.stringContaining('also declared by glob;'),
      ]);
      expect(staleIgnoreProblems(ignoringWorkflow, lockAt('glob/minimatch'))).toEqual([
        expect.stringContaining('also declared by @scope/tool;'),
      ]);
    });

    it('fires when the lock resolves a minimatch 11 that is still vulnerable', () => {
      const lockAt = (version: string): string =>
        lockWith({ typedoc: '^10.2.5' }).replace(
          '"packages": {',
          `"packages": { "glob/minimatch": ["minimatch@${version}", "", {}, "sha512-x"],`,
        );
      expect(staleIgnoreProblems(ignoringWorkflow, lockAt('11.0.8'))).toEqual([]);
      expect(staleIgnoreProblems(ignoringWorkflow, lockAt('11.0.7'))).toEqual([
        expect.stringContaining('minimatch@11.0.7'),
      ]);
    });

    it('stays silent when the workflow carries no ignore', () => {
      expect(
        staleIgnoreProblems('run: bun audit --audit-level=moderate', lockWith({ glob: '^10.0.0' })),
      ).toEqual([]);
    });
  });
});
