import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type IntegrationLoadFailure, loadIntegrations } from '../manifest.js';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function root(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'foundry-allowlist-'));
  roots.push(directory);
  return directory;
}

async function fixture(directory: string, id: string, foundryGeneration?: number): Promise<void> {
  await mkdir(directory, { recursive: true });
  await Promise.all([
    writeFile(join(directory, 'README.md'), 'Test-only package'),
    writeFile(join(directory, 'binding.js'), 'return {};'),
    writeFile(join(directory, 'probe.js'), 'return {ready: true};'),
    writeFile(
      join(directory, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        protocolVersion: 1,
        kind: 'module',
        id,
        ...(foundryGeneration === undefined ? {} : { foundryGeneration }),
        adapterVersion: '1.0.0',
        updatedAt: '2026-11-29',
        status: 'experimental',
        upstream: { repository: null, reference: null, updatedAt: null, verifiedAt: null },
        compatibility: { foundry: {}, upstream: {}, tested: [] },
        operations: [
          {
            id: 'read',
            description: 'Read fixture',
            inputSchema: {},
            outputSchema: {},
            binding: 'binding.js',
            probe: 'probe.js',
            readOnly: true,
          },
        ],
      }),
    ),
  ]);
}

describe('runtime package allowlist', () => {
  it('does not inspect even an invalid root when no package was authorized', async () => {
    expect(await loadIntegrations('/no-such-integration-root')).toEqual([]);
    expect(await loadIntegrations('/no-such-integration-root', { packages: [] })).toEqual([]);
  });

  it('loads only authorized identities and ignores an unknown broken directory', async () => {
    const base = await root();
    await fixture(join(base, 'modules/allowed'), 'allowed');
    await mkdir(join(base, 'modules/unknown'), { recursive: true });
    await writeFile(join(base, 'modules/unknown/manifest.json'), '{invalid');
    const failures: IntegrationLoadFailure[] = [];
    const packages = await loadIntegrations(base, {
      packages: [{ kind: 'module', id: 'allowed', path: 'modules/allowed' }],
      onError: (failure) => failures.push(failure),
    });
    expect(packages.map((entry) => entry.manifest.id)).toEqual(['allowed']);
    expect(failures).toEqual([]);
  });

  it('supports an explicit external package location without requiring a central directory', async () => {
    const base = await root();
    const external = await root();
    await fixture(external, 'outside', 14);
    const packages = await loadIntegrations(base, {
      packages: [{ kind: 'module', id: 'outside', path: external, foundryGeneration: 14 }],
    });
    expect(packages[0]?.manifest).toMatchObject({ id: 'outside', foundryGeneration: 14 });
    expect(packages[0]?.root).toBe(external);
  });

  it('validates configured identity against the actual manifest', async () => {
    const base = await root();
    await fixture(join(base, 'package'), 'actual');
    await expect(
      loadIntegrations(base, {
        packages: [{ kind: 'module', id: 'claimed', path: 'package' }],
      }),
    ).rejects.toMatchObject({ code: 'invalid_manifest' });
  });

  it('loads an explicitly selected generation without inspecting its siblings', async () => {
    const base = await root();
    await fixture(join(base, 'modules/example/14'), 'example', 14);
    await mkdir(join(base, 'modules/example/13'), { recursive: true });
    await writeFile(join(base, 'modules/example/13/manifest.json'), '{invalid');
    const packages = await loadIntegrations(base, {
      packages: [{ kind: 'module', id: 'example', path: 'modules/example/14' }],
    });
    expect(packages).toHaveLength(1);
    expect(packages[0]?.manifest.foundryGeneration).toBe(14);
  });

  it('keeps different allowlists independent and never trusts a changed manifest identity', async () => {
    const base = await root();
    await fixture(join(base, 'modules/a'), 'a');
    await fixture(join(base, 'modules/b'), 'b');
    const [a, b] = await Promise.all(
      ['a', 'b'].map((id) =>
        loadIntegrations(base, {
          packages: [{ kind: 'module', id, path: `modules/${id}` }],
        }),
      ),
    );
    expect(a?.map((entry) => entry.manifest.id)).toEqual(['a']);
    expect(b?.map((entry) => entry.manifest.id)).toEqual(['b']);
    const path = join(base, 'modules/a/manifest.json');
    const manifest = JSON.parse(await readFile(path, 'utf8'));
    manifest.id = 'b';
    await writeFile(path, JSON.stringify(manifest));
    await expect(
      loadIntegrations(base, {
        packages: [{ kind: 'module', id: 'a', path: 'modules/a' }],
      }),
    ).rejects.toMatchObject({ code: 'invalid_manifest' });
  });

  it('rejects competing locations for one identity even when their operations do not collide', async () => {
    const base = await root();
    await fixture(join(base, 'first'), 'example', 14);
    await fixture(join(base, 'second'), 'example', 14);
    const path = join(base, 'second/manifest.json');
    const manifest = JSON.parse(await readFile(path, 'utf8'));
    manifest.operations[0].id = 'other';
    await writeFile(path, JSON.stringify(manifest));
    await expect(
      loadIntegrations(base, {
        packages: ['first', 'second'].map((path) => ({
          kind: 'module',
          id: 'example',
          path,
          foundryGeneration: 14,
        })),
      }),
    ).rejects.toMatchObject({ code: 'duplicate_package' });
  });
});
