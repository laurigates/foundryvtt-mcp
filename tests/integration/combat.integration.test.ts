/**
 * Integration tests for the combat control write tools (FR-018):
 * set_initiative and next_turn over the FoundryVTT `modifyDocument` Socket.IO
 * protocol.
 *
 * Unlike the handler unit tests (which mock the client), these drive real
 * game-state mutations against a live world, so they require:
 *   - a launched world with an *active* combat that has at least one combatant,
 *     and
 *   - the connected user to hold GM/owner permission (writes are GM-gated).
 *
 * A launched, authenticated test world is required. Individual cases skip
 * when it lacks reversible combat fixtures; null initiative/turn values are
 * not replaced with numeric defaults because the public API cannot restore null.
 *
 * Finally blocks restore numeric state and verify it by read-back; failures
 * remain failed tests. Only a new encounter with an acknowledged ID is deleted.
 * A lost create acknowledgement cannot establish cleanup, and is not retried.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FoundryClient } from '../../src/foundry/client.js';
import type { WorldCombat, WorldScene } from '../../src/foundry/types.js';
import { createConnectedClient } from './setup.js';

describe('Combat write operations', () => {
  let client: FoundryClient;
  let combat: WorldCombat | null = null;
  // Gate for start_combat: an active scene with at least one token AND no
  // pre-existing active combat (so we don't disturb a running encounter).
  let startableScene: WorldScene | null = null;

  beforeAll(async () => {
    // This suite explicitly enables native writes against the configured test world.
    client = await createConnectedClient({ writeEnabled: true });

    // The active combat doubles as the fixture gate after successful connection.
    const active = client.getCombatState();
    if (active && active.combatants.length > 0) {
      combat = active;
    }

    if (!active) {
      const scene = client.getScenes().find((s) => s.active && (s.tokens?.length ?? 0) > 0);
      if (scene) {
        startableScene = scene;
      }
    }
  });

  afterAll(async () => {
    if (client) {
      await client.disconnect();
    }
  });

  it('set_initiative sets a combatant initiative then restores it', async (ctx) => {
    if (!combat) {
      return ctx.skip('Requires an active test combat with combatants');
    }
    const combatant = combat.combatants.find((entry) => Number.isFinite(entry.initiative));
    if (!combatant || typeof combatant.initiative !== 'number') {
      return ctx.skip('Requires numeric initiative; the public API cannot restore null initiative');
    }
    const combatId = combat._id;
    const original = combatant.initiative;
    const changed = original === 99 ? 98 : 99;
    try {
      await client.setCombatantInitiative(combatId, combatant._id, changed);
      await client.refreshWorldData();
      expect(
        client.getCombatState()?.combatants.find((entry) => entry._id === combatant._id)
          ?.initiative,
      ).toBe(changed);
    } finally {
      await client.setCombatantInitiative(combatId, combatant._id, original);
      await client.refreshWorldData();
      expect(
        client.getCombatState()?.combatants.find((entry) => entry._id === combatant._id)
          ?.initiative,
      ).toBe(original);
    }
  });

  it('next_turn advances the active combat then restores turn/round', async (ctx) => {
    if (!combat || typeof combat.turn !== 'number') {
      return ctx.skip(
        'Requires a numeric active combat turn; the public API cannot restore null turn',
      );
    }
    const combatId = combat._id;
    const original = { turn: combat.turn, round: combat.round };
    const next = original.turn + 1;
    const advanced =
      next >= combat.combatants.length
        ? { turn: 0, round: original.round + 1 }
        : { turn: next, round: original.round };
    try {
      await client.updateCombat(combatId, advanced);
      await client.refreshWorldData();
      expect(client.getCombatState()).toMatchObject({ _id: combatId, ...advanced });
    } finally {
      await client.updateCombat(combatId, original);
      await client.refreshWorldData();
      expect(client.getCombatState()).toMatchObject({ _id: combatId, ...original });
    }
  });

  it('start_combat creates an encounter from scene tokens then cleans it up', async (ctx) => {
    if (!startableScene) {
      return ctx.skip('Requires an active test scene with tokens and no existing active combat');
    }
    const scene = startableScene;
    const token = scene.tokens?.[0];
    const tokenId = token?._id;
    const actorId = token?.actorId;
    if (typeof tokenId !== 'string') {
      return ctx.skip('Requires a test token with a document ID');
    }

    let combatId: string | undefined;
    try {
      const seeds = [
        { tokenId, sceneId: scene._id, ...(typeof actorId === 'string' ? { actorId } : {}) },
      ];
      const created = await client.startCombat(scene._id, seeds);
      combatId = created.combatId;

      expect(created.combatId).toBeTruthy();

      // worldData is stale after a write — refresh, then confirm the new
      // encounter and its persisted combatants, independently of the returned count.
      await client.refreshWorldData();
      const active = client.getCombatState();
      expect(active?._id).toBe(combatId);
      expect(active?.combatants).toHaveLength(seeds.length);
      const combatants = active?.combatants ?? [];
      expect(new Set(combatants.map((entry) => entry._id)).size).toBe(seeds.length);
      for (const combatant of combatants) {
        expect(combatant._id).toMatch(/^[A-Za-z0-9]{16}$/);
      }
      for (const seed of seeds) {
        expect(combatants).toContainEqual(expect.objectContaining(seed));
      }
      expect(created.combatantCount).toBe(combatants.length);
    } finally {
      // Remove the encounter whose creation was acknowledged, then verify it.
      if (combatId) {
        await client.endCombat(combatId);
        await client.refreshWorldData();
        expect(client.getCombatState()?._id).not.toBe(combatId);
      }
    }
  });
});
