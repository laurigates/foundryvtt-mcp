import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { IntegrationManager } from '../manager.js';
import { discoverIntegrations, toolName } from '../manifest.js';

const packageRoot = fileURLToPath(new URL('../../../', import.meta.url));
const integrationPackages = [
  { kind: 'system' as const, id: 'dnd5e', path: 'systems/dnd5e' },
  { kind: 'system' as const, id: 'pf2e', path: 'systems/pf2e' },
  { kind: 'module' as const, id: 'item-piles', path: 'modules/item-piles' },
];

describe('integration packages', () => {
  it('preserves upstream IDs and loads both families', async () => {
    expect(toolName('module', 'item-piles', 'get_items')).toBe('module_item-piles_get_items');
    const packages = await discoverIntegrations(packageRoot);
    expect(
      [...new Set(packages.map((entry) => `${entry.manifest.kind}:${entry.manifest.id}`))].sort(),
    ).toEqual(['module:item-piles', 'system:dnd5e', 'system:pf2e']);
  });

  it('declares no Python entrypoint in any packaged manifest', async () => {
    const packages = await discoverIntegrations(packageRoot);
    expect(packages.every((entry) => !('entrypoint' in entry.manifest))).toBe(true);
  });
});

describe('session integration isolation', () => {
  it('publishes target-independent input, output and descriptive contracts', async () => {
    const create = (targetId: string) =>
      new IntegrationManager({
        targetId,
        packageRoot,
        packages: integrationPackages,
        execute: async () => ({ ready: true }),
      });
    const a = create('one');
    const b = create('two');
    const environment = {
      foundryVersion: '14.370',
      system: { id: 'dnd5e', version: '6.1.1' },
      modules: [],
    };
    try {
      await Promise.all([a.reconcile(environment), b.reconcile(environment)]);
      expect(a.getTools()).toEqual(b.getTools());
      expect(
        a.getTools().find((tool) => tool.name === 'system_dnd5e_get_actor_data')?.outputSchema,
      ).toMatchObject({ type: 'object' });
      await a.close();
      expect(a.getTools()).toEqual([]);
      const closedStatus = a.list().find((entry) => entry.id === 'dnd5e');
      expect(closedStatus).toMatchObject({ state: 'not-ready' });
      expect(closedStatus?.operations.length).toBeGreaterThan(0);
      expect(closedStatus?.operations.every((operation) => !operation.available)).toBe(true);
      expect(b.has('system_dnd5e_get_actor_data')).toBe(true);
    } finally {
      await Promise.all([a.close(), b.close()]);
    }
  });

  it('selects one system and only active modules; dispatches only the registered operation name', async () => {
    const calls: Array<{
      target: string;
      args: Record<string, unknown>;
      operation: string;
      readOnly: boolean;
    }> = [];
    const make = (target: string) =>
      new IntegrationManager({
        targetId: target,
        packageRoot,
        packages: integrationPackages,
        execute: async (operation, args, options) => {
          calls.push({
            target,
            args,
            operation,
            readOnly: options.readOnly,
          });
          if (operation.endsWith('#probe')) {
            return { ready: true };
          }
          return {
            target,
            id: 'same-id',
            uuid: 'Actor.same-id',
            name: target,
            type: 'character',
            system: {},
          };
        },
      });
    const a = make('a');
    const b = make('b');
    try {
      await Promise.all([
        a.reconcile({
          foundryVersion: '14.370',
          system: { id: 'dnd5e', version: '6.1.1' },
          modules: [],
        }),
        b.reconcile({
          foundryVersion: '14.370',
          system: { id: 'pf2e', version: '8.7.1' },
          modules: [],
        }),
      ]);
      expect(a.has('system_dnd5e_get_actor_data')).toBe(true);
      expect(a.has('system_pf2e_get_actor_data')).toBe(false);
      expect(a.has('module_item-piles_get_items')).toBe(false);
      const [ar, br] = await Promise.all([
        a.call('system_dnd5e_get_actor_data', { actor_uuid: 'Actor.same-id' }),
        b.call('system_pf2e_get_actor_data', { actor_uuid: 'Actor.same-id' }),
      ]);
      expect(ar).toMatchObject({ target: 'a' });
      expect(br).toMatchObject({ target: 'b' });
      expect(calls.filter((call) => !call.operation.endsWith('#probe'))).toHaveLength(2);
      // The relay receives a package-owned identity, never a caller-supplied name.
      expect(calls.map((call) => call.operation)).toEqual(
        expect.arrayContaining([
          'system.dnd5e.14.get_actor_data#probe',
          'system.dnd5e.14.get_actor_data',
          'system.pf2e.14.get_actor_data#probe',
          'system.pf2e.14.get_actor_data',
        ]),
      );
      expect(
        calls
          .filter((call) => call.operation === 'system.dnd5e.14.get_actor_data')
          .every((call) => call.readOnly),
      ).toBe(true);
      await expect(a.call('system_dnd5e_get_actor_data', { actor_uuid: '' })).rejects.toThrow();
    } finally {
      await Promise.all([a.close(), b.close()]);
    }
  });

  it('allows an independent module without a local system adapter', async () => {
    const manager = new IntegrationManager({
      targetId: 'custom',
      packageRoot,
      packages: integrationPackages,
      execute: async (operation) => (operation.endsWith('#probe') ? { ready: true } : []),
    });
    try {
      await manager.reconcile({
        foundryVersion: '14.370',
        system: { id: 'custom-system', version: 'test' },
        modules: [{ id: 'item-piles', version: '3.3.4', active: true }],
      });
      expect(manager.has('module_item-piles_get_items')).toBe(true);
      expect(await manager.call('module_item-piles_get_items', { actor_uuid: 'Actor.x' })).toEqual(
        [],
      );
      await manager.reconcile({
        foundryVersion: '14.370',
        system: { id: 'custom-system', version: 'test' },
        modules: [{ id: 'item-piles', version: '3.3.4', active: false }],
      });
      expect(manager.has('module_item-piles_get_items')).toBe(false);
      await expect(
        manager.call('module_item-piles_get_items', { actor_uuid: 'Actor.x' }),
      ).rejects.toThrow();
    } finally {
      await manager.close();
    }
  });

  it('reports unavailable runtimes and a failing probe without claiming success', async () => {
    let probe: { ready: boolean; reason?: string } = { ready: true };
    const manager = new IntegrationManager({
      targetId: 'offline',
      packageRoot,
      packages: integrationPackages,
      execute: async () => probe,
    });
    try {
      const env = {
        foundryVersion: '14.370',
        system: { id: 'dnd5e', version: '6.1.1' },
        modules: [],
      };
      await manager.reconcile({ ...env, runtimeAvailable: false });
      expect(manager.getTools()).toEqual([]);
      expect(manager.list().find((entry) => entry.id === 'dnd5e')?.state).toBe('unsupported');
      await manager.reconcile({ ...env, ready: false });
      expect(manager.list().find((entry) => entry.id === 'dnd5e')?.state).toBe('not-ready');
      probe = { ready: false, reason: 'API removed' };
      await manager.reconcile(env);
      expect(manager.getTools()).toEqual([]);
      expect(manager.list().find((entry) => entry.id === 'dnd5e')).toMatchObject({
        state: 'not-ready',
        reason: 'API removed',
      });
    } finally {
      await manager.close();
    }
  });

  it('removes an operation when a previously ready API disappears', async () => {
    let ready = true;
    const manager = new IntegrationManager({
      targetId: 'changed',
      packageRoot,
      packages: integrationPackages,
      execute: async () => ({ ready, reason: ready ? undefined : 'API removed' }),
    });
    try {
      await manager.reconcile({
        foundryVersion: '14.370',
        system: { id: 'pf2e', version: '8.7.1' },
        modules: [],
      });
      expect(manager.has('system_pf2e_get_actor_data')).toBe(true);
      ready = false;
      await expect(
        manager.call('system_pf2e_get_actor_data', { actor_uuid: 'Actor.x' }),
      ).rejects.toThrow('API removed');
      expect(manager.has('system_pf2e_get_actor_data')).toBe(false);
      expect(
        manager
          .list()
          .find((entry) => entry.id === 'pf2e')
          ?.operations.find((operation) => operation.name === 'system_pf2e_get_actor_data'),
      ).toMatchObject({ available: false, reason: 'API removed' });
    } finally {
      await manager.close();
    }
  });

  it('preserves provider outcome codes and never resends the binding', async () => {
    let executions = 0;
    const manager = new IntegrationManager({
      targetId: 'errors',
      packageRoot,
      packages: integrationPackages,
      execute: async (operation) => {
        if (operation.endsWith('#probe')) {
          return { ready: true };
        }
        executions += 1;
        throw Object.assign(new Error('Response lost after dispatch'), { code: 'outcome_unknown' });
      },
    });
    try {
      await manager.reconcile({
        foundryVersion: '14.370',
        system: { id: 'dnd5e', version: '6.1.1' },
        modules: [],
      });
      await expect(
        manager.call('system_dnd5e_get_actor_data', { actor_uuid: 'Actor.x' }),
      ).rejects.toMatchObject({ code: 'outcome_unknown' });
      expect(executions).toBe(1);
    } finally {
      await manager.close();
    }
  });
});
