import { afterEach, describe, expect, it, vi } from 'vitest';

type FixtureCase = (context: { skip: (reason?: string) => never }) => unknown;
const loaders = {
  actors: () => import('../../tests/integration/mutations.integration.test.js'),
  combat: () => import('../../tests/integration/combat.integration.test.js'),
  tokens: () => import('../../tests/integration/tokens.integration.test.js'),
};

/** Collect live callbacks with a fake provider; never run their network setup. */
async function collect(kind: keyof typeof loaders, provider: object) {
  vi.resetModules();
  const before: Array<() => Promise<void>> = [];
  const after: Array<() => Promise<void>> = [];
  const cases = new Map<string, FixtureCase>();
  vi.doMock('vitest', () => ({
    describe: (_name: string, register: () => void) => register(),
    beforeAll: (run: () => Promise<void>) => before.push(run),
    afterAll: (run: () => Promise<void>) => after.push(run),
    it: (name: string, run: FixtureCase) => cases.set(name, run),
    expect,
  }));
  vi.doMock('../../tests/integration/setup.js', () => ({
    createConnectedClient: async () => provider,
  }));
  await loaders[kind]();
  vi.doUnmock('vitest');
  for (const prepare of before) {
    await prepare();
  }
  return {
    async run(prefix: string) {
      const callback = [...cases].find(([name]) => name.startsWith(prefix))?.[1];
      if (!callback) {
        throw new Error(`Missing live fixture case: ${prefix}`);
      }
      return callback({
        skip: (reason) => {
          throw new Error(`Skipped: ${reason}`);
        },
      });
    },
    async close() {
      for (const cleanup of after) {
        await cleanup();
      }
    },
  };
}

afterEach(() => {
  vi.doUnmock('vitest');
  vi.doUnmock('../../tests/integration/setup.js');
  vi.resetModules();
});

function fakeWorld() {
  const actor = {
    _id: 'actor-fixture',
    system: { currency: { gp: 10 } },
    items: [] as Array<{ _id: string; name: string; system: { quantity: number } }>,
    effects: [] as Array<{ _id: string; statuses: string[] }>,
  };
  const token = { _id: 'token-fixture', x: 100, y: 200, actorId: actor._id, actorLink: true };
  const scene = { _id: 'scene-fixture', active: true, tokens: [token] };
  const combat = {
    _id: 'combat-fixture',
    turn: 0 as number | null,
    round: 1,
    combatants: [{ _id: 'combatant-fixture', initiative: 12 as number | null }],
  };
  const provider = {
    disconnect: vi.fn().mockResolvedValue(undefined),
    searchActors: vi.fn().mockResolvedValue({ actors: [{ _id: actor._id, name: 'Fixture' }] }),
    getRawActor: vi.fn(() => actor),
    getScenes: vi.fn(() => [scene]),
    getCombatState: vi.fn(() => combat),
    refreshWorldData: vi.fn().mockResolvedValue(undefined),
    updateActorAttribute: vi.fn(async (_id: string, patch: Record<string, number>) => {
      actor.system.currency.gp = patch['currency.gp'] ?? actor.system.currency.gp;
      return { success: true, updatedAttributes: patch };
    }),
    createActorItem: vi.fn(async () => {
      const item = {
        _id: 'item-fixture',
        name: 'MCP integration test item',
        system: { quantity: 1 },
      };
      actor.items.push(item);
      return item;
    }),
    updateActorItem: vi.fn(
      async (_actorId: string, itemId: string, patch: { quantity: number }) => {
        const item = actor.items.find((entry) => entry._id === itemId);
        if (item) {
          item.system.quantity = patch.quantity;
        }
        return item;
      },
    ),
    deleteActorItem: vi.fn(async (_actorId: string, itemId: string) => {
      actor.items = actor.items.filter((entry) => entry._id !== itemId);
    }),
    setCombatantInitiative: vi.fn(async (_combatId: string, id: string, initiative: number) => {
      const combatant = combat.combatants.find((entry) => entry._id === id);
      if (combatant) {
        combatant.initiative = initiative;
      }
    }),
    updateCombat: vi.fn(async (_id: string, patch: { turn: number; round: number }) => {
      Object.assign(combat, patch);
    }),
    moveToken: vi.fn(async (_sceneId: string, _tokenId: string, x: number, y: number) => {
      Object.assign(token, { x, y });
    }),
    createActorStatusEffect: vi.fn(async () => {
      const effect = { _id: 'effect-fixture', statuses: ['prone'] };
      actor.effects.push(effect);
      return effect;
    }),
    deleteActorEffect: vi.fn(async (_parentUuid: string, effectId: string) => {
      actor.effects = actor.effects.filter((entry) => entry._id !== effectId);
    }),
  };
  return { provider, actor, combat, token };
}

const persistedCombatant = {
  _id: 'ABCDEFGH12345678',
  tokenId: 'token-fixture',
  sceneId: 'scene-fixture',
  actorId: 'actor-fixture',
};

function fakeStartWorld(combatants: Array<typeof persistedCombatant>) {
  const world = fakeWorld();
  let active: { _id: string; combatants: Array<typeof persistedCombatant> } | null = null;
  return {
    getActive: () => active,
    provider: {
      ...world.provider,
      getCombatState: vi.fn(() => active),
      startCombat: vi.fn(async () => {
        active = { _id: 'created-combat-fixture', combatants };
        return { combatId: active._id, combatantCount: 1 };
      }),
      endCombat: vi.fn(async () => {
        active = null;
      }),
    },
  };
}

describe('live mutation cleanup with offline fake providers', () => {
  it('confirms persisted combatants and their identities before removing a new encounter', async () => {
    const world = fakeStartWorld([{ ...persistedCombatant }]);
    const suite = await collect('combat', world.provider);
    try {
      await suite.run('start_combat');
      expect(world.provider.startCombat).toHaveBeenCalledWith('scene-fixture', [
        {
          tokenId: 'token-fixture',
          sceneId: 'scene-fixture',
          actorId: 'actor-fixture',
        },
      ]);
      expect(world.provider.endCombat).toHaveBeenCalledWith('created-combat-fixture');
      expect(world.provider.refreshWorldData).toHaveBeenCalledTimes(2);
      expect(world.getActive()).toBeNull();
    } finally {
      await suite.close();
    }
  });

  it.each([
    { defect: 'missing persisted combatants', combatants: [] },
    {
      defect: 'wrong persisted token identity',
      combatants: [{ ...persistedCombatant, tokenId: 'different-token' }],
    },
    {
      defect: 'missing combatant document identity',
      combatants: [{ ...persistedCombatant, _id: '' }],
    },
  ])(
    'rejects $defect despite a successful returned count, then cleans up',
    async ({ combatants }) => {
      const world = fakeStartWorld(combatants);
      const suite = await collect('combat', world.provider);
      try {
        await expect(suite.run('start_combat')).rejects.toThrow();
        expect(world.provider.startCombat).toHaveBeenCalledTimes(1);
        expect(world.provider.endCombat).toHaveBeenCalledWith('created-combat-fixture');
        expect(world.provider.refreshWorldData).toHaveBeenCalledTimes(2);
        expect(world.getActive()).toBeNull();
      } finally {
        await suite.close();
      }
    },
  );

  it.each([
    ['actors', 'update_actor_attributes', 'currency'],
    ['combat', 'set_initiative', 'initiative'],
    ['combat', 'next_turn', 'turn'],
    ['tokens', 'move_token', 'position'],
    ['tokens', 'apply_status_effect', 'effect'],
  ] as const)('restores %s/%s after a failed read-back', async (kind, prefix, changed) => {
    const world = fakeWorld();
    world.provider.refreshWorldData.mockRejectedValueOnce(new Error('Fixture read-back failed'));
    const suite = await collect(kind, world.provider);
    try {
      await expect(suite.run(prefix)).rejects.toThrow('Fixture read-back failed');
      expect(world.actor.system.currency.gp).toBe(10);
      expect(world.combat.combatants[0]?.initiative).toBe(12);
      expect(world.combat).toMatchObject({ turn: 0, round: 1 });
      expect(world.token).toMatchObject({ x: 100, y: 200 });
      expect(world.actor.effects).toEqual([]);
      expect(world.provider.refreshWorldData, changed).toHaveBeenCalledTimes(2);
    } finally {
      await suite.close();
    }
  });

  it('deletes only the temporary item after an update failure', async () => {
    const world = fakeWorld();
    world.actor.items.push({ _id: 'existing-item', name: 'Keep', system: { quantity: 4 } });
    world.provider.updateActorItem.mockRejectedValueOnce(new Error('Fixture update failed'));
    const suite = await collect('actors', world.provider);
    try {
      await expect(suite.run('creates, updates')).rejects.toThrow('Fixture update failed');
      expect(world.actor.items).toEqual([
        { _id: 'existing-item', name: 'Keep', system: { quantity: 4 } },
      ]);
      expect(world.provider.deleteActorItem).toHaveBeenCalledWith('actor-fixture', 'item-fixture');
    } finally {
      await suite.close();
    }
  });

  it('fails visibly when cleanup cannot delete the temporary item', async () => {
    const world = fakeWorld();
    world.provider.deleteActorItem.mockRejectedValueOnce(new Error('Fixture cleanup failed'));
    const suite = await collect('actors', world.provider);
    try {
      await expect(suite.run('creates, updates')).rejects.toThrow('Fixture cleanup failed');
    } finally {
      await suite.close();
    }
    expect(world.provider.disconnect).toHaveBeenCalled();
  });

  it.each(['initiative', 'turn'] as const)('skips null %s before any mutation', async (field) => {
    const world = fakeWorld();
    if (field === 'initiative') {
      const combatant = world.combat.combatants[0];
      if (combatant) {
        combatant.initiative = null;
      }
    } else {
      world.combat.turn = null;
    }
    const suite = await collect('combat', world.provider);
    try {
      await expect(
        suite.run(field === 'initiative' ? 'set_initiative' : 'next_turn'),
      ).rejects.toThrow(/cannot restore null/);
      expect(world.provider.setCombatantInitiative).not.toHaveBeenCalled();
      expect(world.provider.updateCombat).not.toHaveBeenCalled();
    } finally {
      await suite.close();
    }
  });
});
