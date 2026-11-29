import { describe, expect, it } from 'vitest';
import { getAllTools } from '../definitions.js';

/**
 * The REST bridge rejects a search `limit` outside 1..100 with a Validation
 * Error (foundryvtt-local-rest-api ValidationSchemas.LIMITS.MAX_RESULTS), so
 * the tool schemas advertise the same bounds to the model.
 */
const BRIDGE_MAX_RESULTS = 100;

describe('search tool limit bounds match the bridge', () => {
  it.each(['search_actors', 'search_items', 'search_compendium'])('%s', (name) => {
    const tool = getAllTools().find((t) => t.name === name);
    if (!tool) {
      throw new Error(`${name} is not defined`);
    }
    const { properties } = tool.inputSchema as {
      properties: Record<string, Record<string, unknown>>;
    };
    const limit = properties.limit;

    expect(limit).toMatchObject({ minimum: 1, maximum: BRIDGE_MAX_RESULTS });
  });
});
