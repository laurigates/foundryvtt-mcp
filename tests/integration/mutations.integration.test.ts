/**
 * Integration tests for the actor write tools (#142–144): item CRUD and
 * attribute mutation over the FoundryVTT `modifyDocument` Socket.IO protocol.
 *
 * Unlike the handler unit tests (which mock the client), these drive real
 * game-state mutations against a live world, so they require:
 *   - a launched world with at least one actor exposing a numeric
 *     `system.currency.gp` (dnd5e), and
 *   - the connected user to hold GM/owner permission (writes are GM-gated).
 *
 * A launched, authenticated test world is required. Individual cases skip
 * when that world has no actor with the reversible data they need.
 *
 * Cleanup runs in finally and is verified by read-back. Missing create
 * acknowledgement IDs or failed cleanup fail the test; they cannot establish
 * that the world was restored. Uncertain writes are not automatically retried.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FoundryClient } from '../../src/foundry/client.js';
import { createConnectedClient } from './setup.js';

interface MutableTarget {
  id: string;
  name: string;
  gp: number;
}

describe('Actor write operations', () => {
  let client: FoundryClient;
  let target: MutableTarget | null = null;

  beforeAll(async () => {
    // This suite explicitly enables native writes against the configured test world.
    client = await createConnectedClient({ writeEnabled: true });

    // Find an actor with a numeric system.currency.gp to safely poke. This
    // doubles as the skip gate for an empty or incompatible test world.
    const { actors } = await client.searchActors({ limit: 500 });
    for (const actor of actors) {
      const raw = client.getRawActor(actor._id) as
        | { system?: { currency?: { gp?: unknown } } }
        | undefined;
      const gp = raw?.system?.currency?.gp;
      if (typeof gp === 'number' && Number.isFinite(gp)) {
        target = { id: actor._id, name: actor.name, gp };
        break;
      }
    }
  });

  afterAll(async () => {
    if (client) {
      await client.disconnect();
    }
  });

  it('creates, updates and deletes a temporary actor item with read-back', async (ctx) => {
    if (!target) {
      return ctx.skip('Requires a test actor with finite system.currency.gp');
    }
    const actorId = target.id;
    let createdItemId: string | undefined;
    try {
      const created = await client.createActorItem(actorId, {
        type: 'inline',
        item: {
          name: 'MCP integration test item',
          type: 'loot',
          system: { quantity: 1 },
        } as never,
      });
      createdItemId = (created as { _id?: string })._id;
      expect(createdItemId).toBeTruthy();
      expect(created).toMatchObject({ name: 'MCP integration test item' });
      if (!createdItemId) {
        throw new Error('Created item acknowledgement omitted its identifier');
      }
      await client.refreshWorldData();
      expect(client.getRawActor(actorId)?.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ _id: createdItemId, name: 'MCP integration test item' }),
        ]),
      );

      await client.updateActorItem(actorId, createdItemId, { quantity: 3 });
      await client.refreshWorldData();
      expect(
        client.getRawActor(actorId)?.items?.find((item) => item._id === createdItemId),
      ).toMatchObject({
        system: { quantity: 3 },
      });
    } finally {
      if (createdItemId) {
        await client.deleteActorItem(actorId, createdItemId);
        await client.refreshWorldData();
        expect(client.getRawActor(actorId)?.items?.some((item) => item._id === createdItemId)).toBe(
          false,
        );
      }
    }
  });

  it('update_actor_attributes mutates then restores currency.gp', async (ctx) => {
    if (!target) {
      return ctx.skip('Requires a test actor with finite system.currency.gp');
    }
    const { id, gp } = target;
    try {
      const set = await client.updateActorAttribute(id, { 'currency.gp': gp + 1 });
      expect(set.success).toBe(true);
      expect(set.updatedAttributes).toHaveProperty('currency.gp');
      await client.refreshWorldData();
      expect(client.getRawActor(id)).toMatchObject({ system: { currency: { gp: gp + 1 } } });
    } finally {
      const restored = await client.updateActorAttribute(id, { 'currency.gp': gp });
      expect(restored.success).toBe(true);
      await client.refreshWorldData();
      expect(client.getRawActor(id)).toMatchObject({ system: { currency: { gp } } });
    }
  });
});
