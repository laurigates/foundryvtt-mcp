/**
 * @fileoverview Actor management tool handlers
 *
 * Handles searching for actors and retrieving detailed actor information.
 */

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import type { FoundryClient } from '../../foundry/client.js';
import type { FoundryActor } from '../../foundry/types.js';
import { withToolError } from './utils.js';

/**
 * Printed for a value the game system computes client-side and the Socket.IO
 * source data does not carry (#308). `Unknown` or `+0` would read as real data.
 */
const DERIVED_UNAVAILABLE =
  'not available in Socket.IO mode (computed client-side by the game system)';

function formatBonus(value: number): string {
  return `${value >= 0 ? '+' : ''}${value}`;
}

/** Challenge ratings below 1 are written as fractions in D&D. */
const CR_FRACTIONS: Readonly<Record<number, string>> = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' };

/** The label and value for how strong an actor is: CR when it has one, else level. */
function powerRating(actor: FoundryActor): { label: 'CR' | 'Level'; value: string } {
  return actor.cr === undefined
    ? { label: 'Level', value: String(actor.level ?? 'Unknown') }
    : { label: 'CR', value: CR_FRACTIONS[actor.cr] ?? String(actor.cr) };
}

function isDerivedUnavailable(
  actor: FoundryActor,
  field: NonNullable<FoundryActor['derivedUnavailable']>[number],
): boolean {
  return actor.derivedUnavailable?.includes(field) ?? false;
}

/**
 * Handles actor search requests
 */
export async function handleSearchActors(
  args: {
    query?: string;
    type?: string;
    limit?: number;
  },
  foundryClient: FoundryClient,
) {
  const { query, type, limit = 10 } = args;

  return withToolError('search actors', async () => {
    const searchParams: { query: string; type?: string; limit: number } = {
      query: query || '',
      limit,
    };
    if (type) {
      searchParams.type = type;
    }
    const result = await foundryClient.searchActors(searchParams);

    const actorList = result.actors
      .map((actor) => {
        const hpText = isDerivedUnavailable(actor, 'hpMax')
          ? `${actor.hp?.value ?? 'Unknown'} (max not available in Socket.IO mode)`
          : `${actor.hp?.value ?? 'Unknown'}/${actor.hp?.max ?? 'Unknown'}`;
        const power = powerRating(actor);
        return `- **${actor.name}** (${actor.type}) - ${power.label} ${power.value} - HP: ${hpText}`;
      })
      .join('\n');

    return {
      content: [
        {
          type: 'text',
          text: `🎭 **Actor Search Results**
**Query:** ${query || 'All actors'}
**Type Filter:** ${type || 'All types'}
**Results:** ${result.actors.length}/${result.total} total

${actorList || 'No actors found matching the criteria.'}

**Page:** ${result.page} | **Limit:** ${result.limit}`,
        },
      ],
    };
  });
}

/**
 * Handles detailed actor information requests
 */
export async function handleGetActorDetails(
  args: {
    actorId: string;
  },
  foundryClient: FoundryClient,
) {
  const { actorId } = args;

  if (!actorId || typeof actorId !== 'string') {
    throw new McpError(ErrorCode.InvalidParams, 'Actor ID is required and must be a string');
  }

  return withToolError('get actor details', async () => {
    const actor = await foundryClient.getActor(actorId);

    const abilities = actor.abilities
      ? Object.entries(actor.abilities)
          .map(
            ([key, ability]: [string, { value: number; mod: number }]) =>
              `**${key.toUpperCase()}:** ${ability.value} (${ability.mod >= 0 ? '+' : ''}${ability.mod})`,
          )
          .join('\n')
      : 'No ability scores available';

    const hitPoints = isDerivedUnavailable(actor, 'hpMax')
      ? `${actor.hp?.value ?? 'Unknown'}, max ${DERIVED_UNAVAILABLE}`
      : `${actor.hp?.value ?? 'Unknown'}/${actor.hp?.max ?? 'Unknown'}`;
    const armorClass = isDerivedUnavailable(actor, 'ac')
      ? DERIVED_UNAVAILABLE
      : (actor.ac?.value ?? 'Unknown');
    const power = powerRating(actor);
    const prof = actor.attributes?.prof;
    const proficiencyLine =
      typeof prof === 'number' ? `\n**Proficiency Bonus:** ${formatBonus(prof)}` : '';
    // Save totals are prepared values: only the REST bridge reports them. An
    // answer that has none and no label (an older bridge) gets no line.
    const saves = Object.entries(actor.abilities ?? {}).flatMap(([key, ability]) =>
      typeof ability.save === 'number' ? [`${key.toUpperCase()} ${formatBonus(ability.save)}`] : [],
    );
    const savesText =
      saves.length === 0 && isDerivedUnavailable(actor, 'saves')
        ? DERIVED_UNAVAILABLE
        : saves.join(', ');
    const savesLine = savesText ? `\n**Saving Throws:** ${savesText}` : '';

    return {
      content: [
        {
          type: 'text',
          text: `🎭 **Actor Details: ${actor.name}**
**Type:** ${actor.type}
**${power.label}:** ${power.value}${proficiencyLine}
**Hit Points:** ${hitPoints}
**Armor Class:** ${armorClass}

**Ability Scores:**
${abilities}${savesLine}

**Description:** ${(actor as { description?: string }).description || 'No description available.'}`,
        },
      ],
    };
  });
}
