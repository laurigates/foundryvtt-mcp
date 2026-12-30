/**
 * The MCP's own writes reach its cache (#323). Foundry answers the writer only
 * through the acknowledgement and broadcasts to everyone else.
 */

import { describe, expect, it, vi } from 'vitest';
import type { WorldData } from '../types.js';

vi.mock('../../utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
const { FoundryClient } = await import('../client.js');

const ACTOR = 'actorAAAAAAAAAAA';
const ITEM = 'itemAAAAAAAAAAAA';
const COMBAT = 'combatAAAAAAAAAA';
const OLD_COMBAT = 'combatOLDOLDOLD1';
const COMBATANT = 'combatantAAAAAAA';
const SCENE = 'sceneAAAAAAAAAAA';

/** A write-enabled client over `cache`, whose socket acks each write with the next answer. */
function clientOver(cache: Record<string, unknown>, ...acks: unknown[]) {
  const client = new FoundryClient({ baseUrl: 'http://localhost:30000', writeEnabled: true });
  const world = {
    actors: [],
    items: [],
    scenes: [],
    combats: [],
    ...cache,
  } as unknown as WorldData;
  Object.assign(client, {
    worldData: world,
    socket: {
      connected: true,
      emit: (_event: string, _request: unknown, ack: (answer: unknown) => void) =>
        ack(acks.shift()),
    },
  });
  return { client, world };
}

const actorWithItem = () => ({
  _id: ACTOR,
  name: 'Tanis',
  type: 'character',
  system: { attributes: { hp: { value: 20, max: 30 } } },
  items: [{ _id: ITEM, name: 'Sword', type: 'weapon', system: { quantity: 1, equipped: true } }],
});

describe('own writes (#323)', () => {
  it('a read after an attribute update sees the new value', async () => {
    const { client } = clientOver(
      { actors: [actorWithItem()] },
      { result: [{ _id: ACTOR, system: { attributes: { hp: { value: 7 } } } }] },
    );

    await client.updateActorAttribute(ACTOR, { 'attributes.hp.value': 7 });

    expect((await client.getActor(ACTOR)).hp).toEqual({ value: 7, max: 30 });
  });

  it('applies embedded creates, updates and deletes to the parent', async () => {
    const { client, world } = clientOver(
      { actors: [actorWithItem()] },
      { result: [{ _id: ITEM, system: { quantity: 3 } }] },
      { result: [{ _id: 'itemBBBBBBBBBBBB', name: 'Shield', type: 'equipment' }] },
      { result: [ITEM] },
    );

    await client.updateActorItem(ACTOR, ITEM, { quantity: 3 });
    expect(world.actors[0]?.items?.[0]?.system).toEqual({ quantity: 3, equipped: true });

    await client.createActorItem(ACTOR, { type: 'inline', item: { name: 'Shield' } });
    await client.deleteActorItem(ACTOR, ITEM);
    expect(world.actors[0]?.items?.map((item) => item.name)).toEqual(['Shield']);
  });

  it('names the updated item although Foundry answers with the changed fields only', async () => {
    const { client } = clientOver(
      { actors: [actorWithItem()] },
      { result: [{ _id: ITEM, system: { quantity: 3 } }] },
      { result: [] },
    );

    const named = { name: 'Sword', type: 'weapon' };
    expect(await client.updateActorItem(ACTOR, ITEM, { quantity: 3 })).toEqual({
      changed: true,
      ...named,
    });
    expect(await client.updateActorItem(ACTOR, ITEM, { quantity: 3 })).toEqual({
      changed: false,
      ...named,
    });
  });

  it('applies every entry of a v14 { results } acknowledgement', async () => {
    const { client, world } = clientOver(
      { combats: [{ _id: OLD_COMBAT, active: true }] },
      {
        results: [
          {
            type: 'Combat',
            action: 'update',
            operation: {},
            result: [{ _id: OLD_COMBAT, active: false }],
            sideEffect: true,
          },
          { type: 'Combat', action: 'create', result: [{ _id: COMBAT, active: true }] },
        ],
      },
    );

    await client.startCombat(SCENE, []);

    expect(world.combats.map(({ _id, active }) => [_id, active])).toEqual([
      [OLD_COMBAT, false],
      [COMBAT, true],
    ]);
  });

  it('applies the entries that succeeded when another was rejected', async () => {
    const { client, world } = clientOver(
      { combats: [{ _id: COMBAT, round: 1 }] },
      {
        results: [
          {
            type: 'Combat',
            action: 'update',
            operation: {},
            result: [{ _id: COMBAT, round: 2 }],
            sideEffect: true,
          },
          { error: { message: 'denied' } },
        ],
      },
    );

    await expect(client.updateCombat(COMBAT, { turn: 0 })).rejects.toThrow('denied');

    expect(world.combats[0]).toEqual({ _id: COMBAT, round: 2 });
  });

  it('does not overwrite a newer broadcast that arrives right after the ack', async () => {
    const { client, world } = clientOver({ combats: [{ _id: COMBAT, round: 1 }] });
    const internals = client as unknown as {
      socket: { emit: (event: string, request: unknown, ack: (answer: unknown) => void) => void };
      onDocumentBroadcast: (payload: unknown) => void;
    };
    internals.socket.emit = (_event, _request, ack) => {
      ack({ result: [{ _id: COMBAT, round: 2 }] });
      internals.onDocumentBroadcast({
        type: 'Combat',
        action: 'update',
        result: [{ _id: COMBAT, round: 3 }],
      });
    };

    await client.updateCombat(COMBAT, { round: 2 });

    expect(world.combats[0]?.round).toBe(3);
  });

  it('leaves the cache alone when the write is rejected', async () => {
    const { client, world } = clientOver(
      { combats: [{ _id: COMBAT, round: 1 }] },
      { error: { message: 'denied' } },
    );

    await expect(client.endCombat(COMBAT)).rejects.toThrow('denied');

    expect(world.combats).toHaveLength(1);
  });

  it('updates a combatant inside its combat', async () => {
    const { client, world } = clientOver(
      { combats: [{ _id: COMBAT, combatants: [{ _id: COMBATANT, initiative: null }] }] },
      { result: [{ _id: COMBATANT, initiative: 17 }] },
    );

    await client.setCombatantInitiative(COMBAT, COMBATANT, 17);

    expect(world.combats[0]?.combatants?.[0]).toMatchObject({ initiative: 17 });
  });
});
