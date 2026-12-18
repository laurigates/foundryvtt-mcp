/**
 * Integration tests for the token manipulation write tools (FR-019):
 * move_token and apply_status_effect over the FoundryVTT `modifyDocument`
 * Socket.IO protocol.
 *
 * Unlike the handler unit tests (which mock the client), these drive real
 * game-state mutations against a live world, so they require:
 *   - a launched world with a scene that has at least one token, and
 *   - the connected user to hold GM/owner permission (writes are GM-gated).
 *
 * A launched, authenticated test world is required. Individual cases skip
 * when it lacks a token whose original state can be restored and read back.
 *
 * Finally blocks restore coordinates or remove the acknowledged effect and
 * verify cleanup by read-back. Lost create IDs and cleanup failures cannot
 * establish restoration; uncertain writes are not automatically retried.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FoundryClient } from '../../src/foundry/client.js';
import type { WorldScene } from '../../src/foundry/types.js';
import { createConnectedClient } from './setup.js';

interface LocatedToken {
  scene: WorldScene;
  token: { _id: string; x: number; y: number; actorId?: string; actorLink?: boolean };
}

describe('Token write operations', () => {
  let client: FoundryClient;
  let located: LocatedToken | null = null;

  beforeAll(async () => {
    // This suite explicitly enables native writes against the configured test world.
    client = await createConnectedClient({ writeEnabled: true });

    // First scene with a token doubles as the skip gate.
    for (const scene of client.getScenes()) {
      const token = scene.tokens?.[0] as LocatedToken['token'] | undefined;
      if (token?._id) {
        located = { scene, token };
        break;
      }
    }
  });

  afterAll(async () => {
    if (client) {
      await client.disconnect();
    }
  });

  it('move_token moves a token then restores its coordinates', async (ctx) => {
    if (!located) {
      return ctx.skip('Requires a scene with a test token');
    }
    const { scene, token } = located;
    if (!Number.isFinite(token.x) || !Number.isFinite(token.y)) {
      return ctx.skip('Requires finite token coordinates for exact restoration');
    }
    const originalX = token.x;
    const originalY = token.y;
    const readToken = () =>
      client
        .getScenes()
        .find((entry) => entry._id === scene._id)
        ?.tokens?.find((entry) => entry._id === token._id);
    try {
      await client.moveToken(scene._id, token._id, originalX + 50, originalY + 50);
      await client.refreshWorldData();
      expect(readToken()).toMatchObject({ x: originalX + 50, y: originalY + 50 });
    } finally {
      await client.moveToken(scene._id, token._id, originalX, originalY);
      await client.refreshWorldData();
      expect(readToken()).toMatchObject({ x: originalX, y: originalY });
    }
  });

  it('apply_status_effect applies then removes a status on the token actor', async (ctx) => {
    if (!located?.token.actorId || located.token.actorLink !== true) {
      return ctx.skip('Requires a linked test token actor for an authoritative effect read-back');
    }
    const actorId = located.token.actorId;
    const parentUuid = `Actor.${actorId}`;
    let effectId: string | undefined;
    try {
      const effect = await client.createActorStatusEffect(parentUuid, 'prone');
      effectId = effect._id;
      expect(effectId).toBeTruthy();
      await client.refreshWorldData();
      const applied = client.getRawActor(actorId)?.effects?.find((entry) => entry._id === effectId);
      expect(applied?.statuses).toContain('prone');
    } finally {
      if (effectId) {
        await client.deleteActorEffect(parentUuid, effectId);
        await client.refreshWorldData();
        expect(client.getRawActor(actorId)?.effects?.some((entry) => entry._id === effectId)).toBe(
          false,
        );
      }
    }
  });
});
