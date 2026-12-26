/**
 * Every write method refuses before anything reaches Foundry: when writes are
 * not switched on, when the session is gone, and when an id is malformed.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
const { FoundryClient } = await import('../client.js');
type Client = InstanceType<typeof FoundryClient>;

const ID = 'aaaaAAAA00001111';
const BAD = '../etc/passwd';
const UUID = `Actor.${ID}`;

function clientWith({ writeEnabled = true, connected = true } = {}) {
  const client = new FoundryClient({ baseUrl: 'http://localhost:30000', writeEnabled });
  const emit = vi.fn((_event: string, _request: unknown, ack: (answer: unknown) => void) =>
    ack({ result: [] }),
  );
  Object.assign(client, {
    worldData: { actors: [], items: [], scenes: [], combats: [] },
    socket: { connected, emit },
  });
  return { client, emit };
}

const item = { type: 'inline', item: { name: 'Sword' } } as const;
const page = [{ name: 'Page', content: 'Text' }];

/** One valid call of each write method, so only the guard can refuse it. */
const WRITES: Record<string, (client: Client) => Promise<unknown>> = {
  updateActorAttribute: (c) => c.updateActorAttribute(ID, { 'attributes.hp.value': 1 }),
  createActorItem: (c) => c.createActorItem(ID, item),
  updateActorItem: (c) => c.updateActorItem(ID, ID, { quantity: 1 }),
  deleteActorItem: (c) => c.deleteActorItem(ID, ID),
  updateCombat: (c) => c.updateCombat(ID, { turn: 1 }),
  endCombat: (c) => c.endCombat(ID),
  setCombatantInitiative: (c) => c.setCombatantInitiative(ID, ID, 12),
  startCombat: (c) => c.startCombat(ID, [{ tokenId: ID, sceneId: ID }]),
  moveToken: (c) => c.moveToken(ID, ID, 0, 0),
  createActorStatusEffect: (c) => c.createActorStatusEffect(UUID, 'prone'),
  deleteActorEffect: (c) => c.deleteActorEffect(UUID, ID),
  createJournalEntry: (c) => c.createJournalEntry('Notes', page),
};

describe.each(Object.entries(WRITES))('%s', (_name, write) => {
  it('is refused while writes are switched off', async () => {
    const { client, emit } = clientWith({ writeEnabled: false });
    await expect(write(client)).rejects.toThrow('FOUNDRY_WRITE_ENABLED=true');
    expect(emit).not.toHaveBeenCalled();
  });

  it('is refused without a live connection', async () => {
    const { client, emit } = clientWith({ connected: false });
    await expect(write(client)).rejects.toThrow('require an active Socket.IO connection');
    expect(emit).not.toHaveBeenCalled();
  });
});

const MALFORMED: Array<[string, (client: Client) => Promise<unknown>, string]> = [
  ['updateActorAttribute', (c) => c.updateActorAttribute(BAD, { hp: 1 }), 'Invalid actorId'],
  ['updateActorAttribute, no change', (c) => c.updateActorAttribute(ID, {}), 'patch is required'],
  ['createActorItem', (c) => c.createActorItem(BAD, item), 'Invalid actorId'],
  ['updateActorItem, actor', (c) => c.updateActorItem(BAD, ID, {}), 'Invalid actorId'],
  ['updateActorItem, item', (c) => c.updateActorItem(ID, BAD, {}), 'Invalid itemId'],
  ['deleteActorItem, actor', (c) => c.deleteActorItem(BAD, ID), 'Invalid actorId'],
  ['deleteActorItem, item', (c) => c.deleteActorItem(ID, BAD), 'Invalid itemId'],
  ['updateCombat', (c) => c.updateCombat(BAD, { turn: 1 }), 'Invalid combatId'],
  ['endCombat', (c) => c.endCombat(BAD), 'Invalid combatId'],
  ['setCombatantInitiative', (c) => c.setCombatantInitiative(BAD, ID, 1), 'Invalid combatId'],
  ['the combatant', (c) => c.setCombatantInitiative(ID, BAD, 1), 'Invalid combatantId'],
  ['the initiative', (c) => c.setCombatantInitiative(ID, ID, Number.NaN), 'Invalid initiative'],
  ['startCombat, scene', (c) => c.startCombat(BAD, []), 'Invalid sceneId'],
  [
    'startCombat, token',
    (c) => c.startCombat(ID, [{ tokenId: BAD, sceneId: ID }]),
    'Invalid tokenId',
  ],
  ['moveToken, scene', (c) => c.moveToken(BAD, ID, 0, 0), 'Invalid sceneId'],
  ['moveToken, token', (c) => c.moveToken(ID, BAD, 0, 0), 'Invalid tokenId'],
  ['createActorStatusEffect', (c) => c.createActorStatusEffect(BAD, 'prone'), 'Invalid actor UUID'],
  ['deleteActorEffect, actor', (c) => c.deleteActorEffect(BAD, ID), 'Invalid actor UUID'],
  ['deleteActorEffect, effect', (c) => c.deleteActorEffect(UUID, BAD), 'Invalid effectId'],
  ['createJournalEntry, folder', (c) => c.createJournalEntry('N', page, BAD), 'Invalid folder'],
];

describe('malformed input is refused before it is sent', () => {
  it.each(MALFORMED)('%s', async (_name, write, message) => {
    const { client, emit } = clientWith();
    await expect(write(client)).rejects.toThrow(message);
    expect(emit).not.toHaveBeenCalled();
  });

  it('a combat Foundry did not name gets no combatants', async () => {
    const { client, emit } = clientWith();
    await expect(client.startCombat(ID, [{ tokenId: ID, sceneId: ID }])).rejects.toThrow(
      'did not return a Combat id',
    );
    expect(emit).toHaveBeenCalledTimes(1);
  });
});

describe('searchItems over the cached world', () => {
  const names = async (params: Parameters<Client['searchItems']>[0]) => {
    const { client } = clientWith();
    const items = [
      { _id: '1', name: 'Longsword', type: 'weapon', system: {} },
      { _id: '2', name: 'Shortsword', type: 'weapon', system: {} },
      { _id: '3', name: 'Sword of Lore', type: 'loot', system: {} },
    ];
    Object.assign(client, { worldData: { actors: [], items, scenes: [], combats: [] } });
    const found = await client.searchItems(params);
    return { names: found.items.map((i) => i.name), total: found.total, limit: found.limit };
  };

  it('filters by name and exact type, whatever the case', async () => {
    expect((await names({ query: 'LONG' })).names).toEqual(['Longsword']);
    expect((await names({ type: 'Weapon' })).names).toEqual(['Longsword', 'Shortsword']);
    expect((await names({ query: 'sword', type: 'loot' })).names).toEqual(['Sword of Lore']);
    expect((await names({ type: 'weap' })).names).toEqual([]);
  });

  it('cuts to the limit but counts every match', async () => {
    expect(await names({ limit: 1 })).toEqual({ names: ['Longsword'], total: 3, limit: 1 });
    expect((await names({})).limit).toBe(10);
  });
});
