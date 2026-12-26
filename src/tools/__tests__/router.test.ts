/**
 * Every tool in tools/list reaches its own handler with the caller's arguments,
 * and the router enforces what the tool's input schema requires.
 *
 * Handlers are mocked; `roll_dice` goes through the registry and stays real.
 */

import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import type { DiagnosticsClient } from '../../diagnostics/client.js';
import type { FoundryClient } from '../../foundry/client.js';
import type { DiagnosticSystem } from '../../utils/diagnostics.js';

vi.mock('../../utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../handlers/actor-mutations.js');
vi.mock('../handlers/actors.js');
vi.mock('../handlers/chat.js');
vi.mock('../handlers/combat-mutations.js');
vi.mock('../handlers/combat.js');
vi.mock('../handlers/compendium.js');
vi.mock('../handlers/diagnostics.js');
vi.mock('../handlers/generation.js');
vi.mock('../handlers/item-mutations.js');
vi.mock('../handlers/items.js');
vi.mock('../handlers/journal-mutations.js');
vi.mock('../handlers/journals.js');
vi.mock('../handlers/resources.js');
vi.mock('../handlers/scenes.js');
vi.mock('../handlers/token-mutations.js');
vi.mock('../handlers/users.js');
vi.mock('../handlers/world.js');

const handlers: Record<string, unknown> = {
  ...(await import('../handlers/actor-mutations.js')),
  ...(await import('../handlers/actors.js')),
  ...(await import('../handlers/chat.js')),
  ...(await import('../handlers/combat-mutations.js')),
  ...(await import('../handlers/combat.js')),
  ...(await import('../handlers/compendium.js')),
  ...(await import('../handlers/diagnostics.js')),
  ...(await import('../handlers/generation.js')),
  ...(await import('../handlers/item-mutations.js')),
  ...(await import('../handlers/items.js')),
  ...(await import('../handlers/journal-mutations.js')),
  ...(await import('../handlers/journals.js')),
  ...(await import('../handlers/scenes.js')),
  ...(await import('../handlers/token-mutations.js')),
  ...(await import('../handlers/users.js')),
  ...(await import('../handlers/world.js')),
};
const { handleReadResource } = await import('../handlers/resources.js');
const { getAllTools } = await import('../definitions.js');
const { routeResourceRequest, routeToolRequest } = await import('../router.js');

/** Stand-ins, told apart by identity. */
const rollDice = vi.fn();
const foundry = { rollDice } as unknown as FoundryClient;
const diagnostics = { name: 'diagnostics' } as unknown as DiagnosticsClient;
const system = { name: 'system' } as unknown as DiagnosticSystem;

const FOUNDRY = [foundry];
const DIAGNOSTICS = [diagnostics];

/** Tool -> its handler and the clients that handler gets after the arguments. */
const ROUTES: Record<string, [handler: string, clients: unknown[]]> = {
  search_actors: ['handleSearchActors', FOUNDRY],
  get_actor_details: ['handleGetActorDetails', FOUNDRY],
  update_actor_attributes: ['handleUpdateActorAttribute', FOUNDRY],
  search_items: ['handleSearchItems', FOUNDRY],
  search_compendium: ['handleSearchCompendium', FOUNDRY],
  create_actor_item: ['handleCreateActorItem', FOUNDRY],
  update_actor_item: ['handleUpdateActorItem', FOUNDRY],
  delete_actor_item: ['handleDeleteActorItem', FOUNDRY],
  get_scene_info: ['handleGetSceneInfo', FOUNDRY],
  get_combat_state: ['handleGetCombatState', FOUNDRY],
  next_turn: ['handleNextTurn', FOUNDRY],
  end_combat: ['handleEndCombat', FOUNDRY],
  set_initiative: ['handleSetInitiative', FOUNDRY],
  start_combat: ['handleStartCombat', FOUNDRY],
  move_token: ['handleMoveToken', FOUNDRY],
  apply_status_effect: ['handleApplyStatusEffect', FOUNDRY],
  get_chat_messages: ['handleGetChatMessages', FOUNDRY],
  get_users: ['handleGetUsers', FOUNDRY],
  search_journals: ['handleSearchJournals', FOUNDRY],
  get_journal: ['handleGetJournal', FOUNDRY],
  create_journal_entry: ['handleCreateJournalEntry', FOUNDRY],
  search_world: ['handleSearchWorld', FOUNDRY],
  get_world_summary: ['handleGetWorldSummary', FOUNDRY],
  refresh_world_data: ['handleRefreshWorldData', FOUNDRY],
  generate_npc: ['handleGenerateNPC', FOUNDRY],
  generate_loot: ['handleGenerateLoot', FOUNDRY],
  lookup_rule: ['handleLookupRule', FOUNDRY],
  get_recent_logs: ['handleGetRecentLogs', DIAGNOSTICS],
  search_logs: ['handleSearchLogs', DIAGNOSTICS],
  get_system_health: ['handleGetSystemHealth', DIAGNOSTICS],
  diagnose_errors: ['handleDiagnoseErrors', [system, foundry, diagnostics]],
  get_health_status: ['handleGetHealthStatus', [foundry, diagnostics]],
};

interface InputSchema {
  properties: Record<string, { type: string }>;
  required?: string[];
}

const schemas = new Map(getAllTools().map((t) => [t.name, t.inputSchema as InputSchema]));

const SAMPLES: Record<string, unknown> = {
  string: 'text',
  number: 7,
  integer: 7,
  object: { key: 'value' },
  array: [{ key: 'value' }],
};

/** Arguments that satisfy what the tool's schema requires, plus one extra. */
function validArgs(tool: string): Record<string, unknown> {
  const schema = schemas.get(tool);
  const args: Record<string, unknown> = { extra: 'passed through' };
  for (const name of schema?.required ?? []) {
    args[name] = SAMPLES[schema?.properties[name]?.type ?? ''];
    expect(args[name], `sample for ${tool}.${name}`).toBeDefined();
  }
  return args;
}

const route = (tool: string, args: Record<string, unknown>) =>
  routeToolRequest(tool, args, foundry, diagnostics, system);

const handlerOf = (tool: string) => handlers[ROUTES[tool]?.[0] ?? ''] as Mock;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('routeToolRequest', () => {
  it('has a route here for every listed tool', () => {
    expect(['roll_dice', ...Object.keys(ROUTES)].sort()).toEqual([...schemas.keys()].sort());
  });

  it.each(Object.entries(ROUTES))('%s reaches %s', async (tool, [_handler, clients]) => {
    const result = { content: [{ type: 'text', text: tool }] };
    handlerOf(tool).mockResolvedValue(result);
    const args = validArgs(tool);
    await expect(route(tool, args)).resolves.toBe(result);
    expect(handlerOf(tool)).toHaveBeenCalledExactlyOnceWith(args, ...clients);
  });

  const required = Object.keys(ROUTES).flatMap((tool) =>
    (schemas.get(tool)?.required ?? []).map((name) => [tool, name] as const),
  );

  it.each(required)('%s refuses a missing or mistyped %s', async (tool, name) => {
    const { [name]: _omitted, ...without } = validArgs(tool);
    const isText = schemas.get(tool)?.properties[name]?.type === 'string';
    for (const args of [without, { ...without, [name]: isText ? 7 : 'text' }]) {
      await expect(route(tool, args)).rejects.toThrow(`Missing required parameter: ${name}`);
    }
    expect(handlerOf(tool)).not.toHaveBeenCalled();
  });

  it.each([
    ['update_actor_attributes', 'patch'],
    ['create_actor_item', 'source'],
    ['update_actor_item', 'patch'],
  ])('%s refuses a null %s', async (tool, name) => {
    await expect(route(tool, { ...validArgs(tool), [name]: null })).rejects.toThrow(
      `Missing required parameter: ${name}`,
    );
  });

  it('rejects an unknown tool as MethodNotFound', async () => {
    await expect(route('cast_fireball', {})).rejects.toMatchObject({
      code: ErrorCode.MethodNotFound,
      message: expect.stringContaining('Unknown tool: cast_fireball'),
    });
  });

  it('rolls dice through the registry', async () => {
    rollDice.mockResolvedValue({
      formula: '1d20',
      total: 17,
      breakdown: '17',
      timestamp: '2026-01-01T00:00:00Z',
    });
    const result = await route('roll_dice', { formula: '1d20' });
    expect(rollDice).toHaveBeenCalledOnce();
    expect(JSON.stringify(result)).toContain('17');
  });

  it('refuses roll_dice without a formula', async () => {
    await expect(route('roll_dice', {})).rejects.toThrow(/formula/);
    expect(rollDice).not.toHaveBeenCalled();
  });
});

describe('routeResourceRequest', () => {
  it('passes the URI and both clients to the resource handler', async () => {
    const contents = { contents: [] };
    vi.mocked(handleReadResource).mockResolvedValue(contents);
    await expect(routeResourceRequest('foundry://actors', foundry, diagnostics)).resolves.toBe(
      contents,
    );
    expect(handleReadResource).toHaveBeenCalledExactlyOnceWith(
      'foundry://actors',
      foundry,
      diagnostics,
    );
  });
});
