/**
 * @fileoverview Applies FoundryVTT `modifyDocument` broadcasts to the cached world state.
 *
 * `worldData` is loaded once at connect time (ADR-004) and was, until #205, never
 * updated afterwards — so a write followed by a read returned pre-write data, and
 * changes made by other users (a player moving a token, the GM editing in the
 * Foundry UI) were invisible for the life of the connection.
 *
 * FoundryVTT broadcasts every accepted document mutation to connected clients on
 * the `modifyDocument` event. This module turns one such broadcast into an
 * in-place edit of the cached snapshot.
 *
 * FoundryVTT does not broadcast a write back to the socket that made it, so
 * `client.ts` feeds the acknowledgement of its own writes through here too (#323).
 *
 * **Idempotent by construction.** `create` upserts by `_id` rather than pushing,
 * and `delete` tolerates an id that is already gone, so applying the same change
 * twice lands on the same state as applying it once.
 */

import { z } from 'zod';
import type { WorldActor, WorldCombat, WorldData, WorldScene } from './types.js';

/** A `modifyDocument` broadcast, once validated. */
export interface DocumentBroadcast {
  /** Document name — "Actor", "JournalEntry", "Token", … */
  type: string;
  action: 'create' | 'update' | 'delete';
  /** Created/updated document data, or deleted ids. */
  result: unknown[];
  /** Present for embedded documents: "Actor.<id>", "Scene.<id>", … */
  parentUuid?: string;
  /** The change drops a token delta's own record, so the world actor's shows again. */
  restoreDelta?: boolean;
}

/**
 * Document name → the `WorldData` collection holding it.
 *
 * Types absent here (Setting, Adventure, …) are not cached, so broadcasts about
 * them are ignored rather than mishandled.
 */
const TOP_LEVEL_COLLECTIONS: Record<string, keyof WorldData> = {
  Actor: 'actors',
  Item: 'items',
  Scene: 'scenes',
  JournalEntry: 'journal',
  Combat: 'combats',
  ChatMessage: 'messages',
  User: 'users',
  Folder: 'folders',
  Macro: 'macros',
  Playlist: 'playlists',
  RollTable: 'tables',
  Cards: 'cards',
};

/** Parent document name → embedded document name → the parent's array field. */
const EMBEDDED_COLLECTIONS: Record<string, Record<string, string>> = {
  Actor: { Item: 'items', ActiveEffect: 'effects' },
  Scene: {
    Token: 'tokens',
    AmbientLight: 'lights',
    Wall: 'walls',
    Drawing: 'drawings',
    Note: 'notes',
    // v14 only; holds the scene background that `scene-metadata.ts` reads.
    Level: 'levels',
  },
  JournalEntry: { JournalEntryPage: 'pages' },
  Combat: { Combatant: 'combatants' },
  Item: { ActiveEffect: 'effects' },
  ActorDelta: { Item: 'items', ActiveEffect: 'effects' },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates a raw socket payload as a `modifyDocument` broadcast.
 *
 * Returns `null` for anything unrecognized — a payload shape we do not model is
 * dropped rather than guessed at, leaving the cache untouched (and stale) rather
 * than corrupted.
 */
export function parseDocumentBroadcast(payload: unknown): DocumentBroadcast | null {
  if (!isRecord(payload)) {
    return null;
  }

  const { type, action, result, operation } = payload;
  if (typeof type !== 'string' || !type) {
    return null;
  }
  if (action !== 'create' && action !== 'update' && action !== 'delete') {
    return null;
  }
  if (!Array.isArray(result)) {
    return null;
  }
  // A rejected operation is broadcast to nobody, but be explicit about it.
  if (payload.error) {
    return null;
  }

  const broadcast: DocumentBroadcast = { type, action, result };

  const parentUuid = isRecord(operation) ? operation.parentUuid : undefined;
  if (typeof parentUuid === 'string' && parentUuid) {
    broadcast.parentUuid = parentUuid;
  }
  if (isRecord(operation) && operation.restoreDelta === true) {
    broadcast.restoreDelta = true;
  }
  return broadcast;
}

/**
 * Validates a raw `modifyDocumentBatch` socket payload (FoundryVTT v14, #232).
 *
 * From v14 the server delivers a write that had server-side side effects (for
 * example, creating an active Combat deactivates the previously active one) to
 * other clients as a `modifyDocumentBatch` event carrying `{ results: [...] }`:
 * one entry per side effect plus the primary change, each shaped like a
 * single `modifyDocument` broadcast. Writes without side effects still arrive
 * on `modifyDocument`.
 *
 * Each entry goes through {@link parseDocumentBroadcast}; malformed entries are
 * dropped individually, and an unrecognized payload yields `[]`.
 */
export function parseDocumentBroadcastBatch(payload: unknown): DocumentBroadcast[] {
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    return [];
  }
  const broadcasts: DocumentBroadcast[] = [];
  for (const entry of payload.results) {
    const parsed = parseDocumentBroadcast(entry);
    if (parsed) {
      broadcasts.push(parsed);
    }
  }
  return broadcasts;
}

/**
 * Keys that must never be copied out of a broadcast payload.
 *
 * Broadcast data arrives off the network from whatever FoundryVTT relays, so it
 * is untrusted input; writing these would reach `Object.prototype` and poison
 * every object in the process. ADR-010 already mandates hard-failing these in
 * mutation patches — the same rule applies on the way back in.
 */
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Copies own, safe keys out of an untrusted object.
 *
 * Applied to created documents before they enter the cache, so a hostile
 * payload cannot smuggle a `__proto__` key in through the create path either.
 */
function sanitize(doc: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc)) {
    if (FORBIDDEN_KEYS.has(key)) {
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

/** Marks a serialized v14 `DataFieldOperator` in an update. */
const OPERATOR_KEY = '__$OPERATOR$__';

/**
 * Recursively merges `patch` into `target`, matching FoundryVTT's own update
 * semantics: keys merge, arrays replace wholesale, `-=key` deletes `key`. v14
 * sends `{ [OPERATOR_KEY]: 'ForcedDeletion' }` as the value of `key` instead,
 * and `ForcedReplacement` with a `value` that replaces rather than merges.
 * `null` is a value (an unrolled initiative, a combat with no current turn).
 *
 * Prototype-polluting keys are dropped rather than merged (see
 * {@link FORBIDDEN_KEYS}).
 */
function mergePatch(target: Record<string, unknown>, patch: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(patch)) {
    if (FORBIDDEN_KEYS.has(key)) {
      continue;
    }
    const dot = key.indexOf('.');
    if (dot > 0) {
      // A flattened path (`system.attributes.hp.value`), which Foundry's update
      // objects allow: descend instead of storing the path as a field name.
      const head = key.slice(0, dot);
      if (!FORBIDDEN_KEYS.has(head)) {
        const nested = isRecord(target[head]) ? target[head] : {};
        mergePatch(nested, { [key.slice(dot + 1)]: value });
        target[head] = nested;
      }
      continue;
    }
    if (key.startsWith('-=')) {
      delete target[key.slice(2)];
      continue;
    }
    const operator = isRecord(value) ? value[OPERATOR_KEY] : undefined;
    if (operator === 'ForcedDeletion') {
      delete target[key];
      continue;
    }
    if (operator === 'ForcedReplacement' && isRecord(value)) {
      target[key] = value.value;
      continue;
    }
    if (isRecord(value) && isRecord(target[key])) {
      mergePatch(target[key] as Record<string, unknown>, value);
      continue;
    }
    target[key] = value;
  }
}

/**
 * Applies one broadcast to a document array in place.
 *
 * @returns true if the collection changed
 */
function applyToCollection(
  collection: Array<Record<string, unknown>>,
  action: DocumentBroadcast['action'],
  result: unknown[],
): boolean {
  let changed = false;

  if (action === 'delete') {
    // `result` is an array of deleted document ids.
    for (const id of result) {
      if (typeof id !== 'string') {
        continue;
      }
      const index = collection.findIndex((doc) => doc._id === id);
      if (index !== -1) {
        collection.splice(index, 1);
        changed = true;
      }
    }
    return changed;
  }

  for (const doc of result) {
    if (!isRecord(doc) || typeof doc._id !== 'string') {
      continue;
    }
    const existing = collection.find((d) => d._id === doc._id);

    if (action === 'create') {
      // Upsert, not push — re-applying a create must not duplicate the document.
      if (existing) {
        mergePatch(existing, doc);
      } else {
        collection.push(sanitize(doc));
      }
      changed = true;
      continue;
    }

    // update: FoundryVTT broadcasts the diff, so merge rather than replace.
    if (existing) {
      mergePatch(existing, doc);
      changed = true;
    }
  }

  return changed;
}

/**
 * Applies a change to one of an unlinked token's delta collections (#395).
 *
 * A delta collection records differences from the world actor's collection, so
 * it needs what Foundry's own delta collection does on top of a plain one:
 * deleting an inherited document leaves a tombstone, creating over a tombstone
 * replaces it, and updating an inherited document first copies it in. A create
 * or update flagged `restoreDelta` drops the delta's record, tombstone or not.
 *
 * @returns true if the collection changed
 */
function applyToDeltaCollection(
  records: Array<Record<string, unknown>>,
  inherited: Array<Record<string, unknown>>,
  { action, result, restoreDelta }: DocumentBroadcast,
): boolean {
  if (action === 'delete') {
    const isTombstoned = (id: unknown) =>
      records.some((record) => record._id === id && record._tombstone);
    const ids = result.filter((id) => !isTombstoned(id));
    let changed = applyToCollection(records, action, ids);
    for (const id of ids) {
      if (inherited.some((doc) => doc._id === id)) {
        records.push({ _id: id, _tombstone: true });
        changed = true;
      }
    }
    return changed;
  }

  if (restoreDelta) {
    const ids = result.map((doc) => (isRecord(doc) ? doc._id : undefined));
    return applyToCollection(records, 'delete', ids);
  }

  for (const doc of result) {
    if (!isRecord(doc)) {
      continue;
    }
    const index = records.findIndex((record) => record._id === doc._id);
    if (action === 'create' && records[index]?._tombstone) {
      records.splice(index, 1);
    }
    const base = inherited.find((candidate) => candidate._id === doc._id);
    if (action === 'update' && index === -1 && base) {
      records.push(structuredClone(base));
    }
  }
  return applyToCollection(records, action, result);
}

/**
 * Applies a change parented to `Scene.<sid>.Token.<tid>.ActorDelta.<did>`: an
 * item or effect on an unlinked token's actor.
 *
 * @returns true if the cache changed
 */
function applyToTokenDelta(
  worldData: WorldData,
  ids: { sceneId: string | undefined; tokenId: string | undefined; deltaId: string | undefined },
  broadcast: DocumentBroadcast,
): boolean {
  const field = EMBEDDED_COLLECTIONS.ActorDelta?.[broadcast.type];
  const scene = worldData.scenes?.find((s) => s._id === ids.sceneId);
  const token = scene?.tokens?.find((t) => t._id === ids.tokenId);
  if (!field || !token) {
    return false;
  }

  // Foundry stores no delta until the token's actor first diverges.
  const delta = isRecord(token.delta) ? token.delta : { _id: ids.deltaId };
  const records = Array.isArray(delta[field]) ? delta[field] : [];
  const actor = worldData.actors?.find((a) => a._id === token.actorId);
  const inherited = (actor as Record<string, unknown> | undefined)?.[field];

  const changed = applyToDeltaCollection(
    records,
    Array.isArray(inherited) ? inherited : [],
    broadcast,
  );
  if (changed) {
    delta[field] = records;
    token.delta = delta;
  }
  return changed;
}

/**
 * Applies an unlinked token's reset to its world actor: Foundry deletes the
 * `ActorDelta`, whose parent is `Scene.<sid>.Token.<tid>`.
 *
 * @returns true if the cache changed
 */
function clearTokenDelta(
  worldData: WorldData,
  sceneId: string | undefined,
  tokenId: string | undefined,
): boolean {
  const scene = worldData.scenes?.find((s) => s._id === sceneId);
  const token = scene?.tokens?.find((t) => t._id === tokenId);
  if (!token?.delta) {
    return false;
  }
  delete token.delta;
  return true;
}

/**
 * Resolves the parent document a broadcast targets.
 *
 * Handles the simple `<Type>.<id>` form; an unlinked token's delta goes through
 * {@link applyToTokenDelta} instead. Deeper parents (an effect on an item, for
 * example) are not resolved: those broadcasts are dropped and the document
 * stays stale until `refresh_world_data`.
 */
function resolveParent(
  worldData: WorldData,
  parentUuid: string,
): { parentType: string; parent: Record<string, unknown> } | null {
  const segments = parentUuid.split('.');
  if (segments.length !== 2) {
    return null;
  }

  const parentType = segments[0];
  const parentId = segments[1];
  if (!parentType || !parentId) {
    return null;
  }

  const collectionKey = TOP_LEVEL_COLLECTIONS[parentType];
  if (!collectionKey) {
    return null;
  }

  const collection = worldData[collectionKey];
  if (!Array.isArray(collection)) {
    return null;
  }

  const parent = (collection as Array<WorldActor | WorldScene | WorldCombat>).find(
    (doc) => doc._id === parentId,
  );
  if (!parent) {
    return null;
  }

  return { parentType, parent: parent as unknown as Record<string, unknown> };
}

/**
 * Applies a validated broadcast to the cached world state, in place.
 *
 * @returns true if the cache changed; false when the broadcast targets something
 *   not cached (an unmodelled document type, an unknown parent), in which case
 *   the cache is left untouched.
 */
export function applyDocumentBroadcast(
  worldData: WorldData,
  broadcast: DocumentBroadcast,
): boolean {
  const { type, action, result, parentUuid } = broadcast;
  if (result.length === 0) {
    return false;
  }

  if (parentUuid) {
    const segments = parentUuid.split('.');
    if (segments.length === 6 && segments[0] === 'Scene' && segments[4] === 'ActorDelta') {
      const [, sceneId, , tokenId, , deltaId] = segments;
      return applyToTokenDelta(worldData, { sceneId, tokenId, deltaId }, broadcast);
    }
    if (segments.length === 4 && type === 'ActorDelta' && action === 'delete') {
      return clearTokenDelta(worldData, segments[1], segments[3]);
    }

    const resolved = resolveParent(worldData, parentUuid);
    if (!resolved) {
      return false;
    }

    const field = EMBEDDED_COLLECTIONS[resolved.parentType]?.[type];
    if (!field) {
      return false;
    }

    // The field is optional on several world types (an actor with no effects
    // omits `effects` entirely), so materialize it before a create.
    if (!Array.isArray(resolved.parent[field])) {
      if (action !== 'create') {
        return false;
      }
      resolved.parent[field] = [];
    }

    return applyToCollection(
      resolved.parent[field] as Array<Record<string, unknown>>,
      action,
      result,
    );
  }

  const collectionKey = TOP_LEVEL_COLLECTIONS[type];
  if (!collectionKey) {
    return false;
  }

  const collection = worldData[collectionKey];
  if (!Array.isArray(collection)) {
    return false;
  }

  return applyToCollection(collection as Array<Record<string, unknown>>, action, result);
}

// ============================================================================
// User presence (`userActivity`) — #218
// ============================================================================

/** A validated `userActivity` broadcast: who, and whether they are present. */
export interface UserActivity {
  userId: string;
  active: boolean;
}

/**
 * FoundryVTT's `userActivity` payload, as far as presence is concerned.
 *
 * The event carries a grab-bag of ephemeral state (cursor position, ruler,
 * targets, active scene). Only `active` matters here; everything else is
 * accepted and ignored. The flag is absent on ordinary activity pings — Foundry
 * itself treats "no flag" as "present", so the parser defaults to `true`.
 */
const UserActivityDataSchema = z.object({ active: z.boolean().optional() });

/**
 * Validates a raw `userActivity` socket payload (#218).
 *
 * This is untrusted network data, so it is schema-checked rather than cast.
 * Returns `null` for anything unrecognized, leaving presence as it was.
 */
export function parseUserActivity(userId: unknown, activityData: unknown): UserActivity | null {
  if (typeof userId !== 'string' || !userId) {
    return null;
  }
  if (activityData === undefined || activityData === null) {
    return { userId, active: true };
  }

  const parsed = UserActivityDataSchema.safeParse(activityData);
  if (!parsed.success) {
    return null;
  }
  return { userId, active: parsed.data.active ?? true };
}

/**
 * Applies a presence change to `worldData.activeUsers`, in place.
 *
 * `activeUsers` is a top-level `WorldData` field rather than a document
 * collection, which is exactly why `modifyDocument` broadcasts never reached it
 * and presence stayed frozen at the connect-time snapshot (#218).
 *
 * @returns true if the active-user list changed
 */
export function applyUserActivity(worldData: WorldData, activity: UserActivity): boolean {
  if (!Array.isArray(worldData.activeUsers)) {
    worldData.activeUsers = [];
  }

  const index = worldData.activeUsers.indexOf(activity.userId);

  if (activity.active) {
    if (index !== -1) {
      return false;
    }
    worldData.activeUsers.push(activity.userId);
    return true;
  }

  if (index === -1) {
    return false;
  }
  worldData.activeUsers.splice(index, 1);
  return true;
}
