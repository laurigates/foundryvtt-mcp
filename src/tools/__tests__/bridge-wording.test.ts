import { describe, expect, it } from 'vitest';
import { CAPABILITY_SOURCES, TOOL_CAPABILITIES } from '../../foundry/capabilities.js';
import { getAllTools } from '../definitions.js';
import { getAllResources } from '../resources.js';

/**
 * A model reads these strings to decide what to call. `FOUNDRY_API_KEY` alone
 * has not selected a transport since dual mode (#330), so no string may say so
 * (#334). JSON.stringify covers the parameter descriptions too.
 */
describe('REST bridge wording in tool and resource descriptions (#334)', () => {
  const described = [
    ...getAllTools().map((tool) => ({ name: tool.name, text: JSON.stringify(tool) })),
    ...getAllResources().map((resource) => ({
      name: resource.uri,
      text: JSON.stringify(resource),
    })),
  ];

  it.each(described)(
    '$name names FOUNDRY_REST_URL wherever it names FOUNDRY_API_KEY',
    ({ text }) => {
      expect(text).not.toMatch(/REST API module/i);
      expect(text.includes('FOUNDRY_API_KEY')).toBe(text.includes('FOUNDRY_REST_URL'));
    },
  );

  it('says so in every tool that only the bridge can serve', () => {
    const bridgeOnly = getAllTools().filter((tool) => {
      const primary = TOOL_CAPABILITIES[tool.name]?.[0];
      const sources = primary === undefined ? [] : CAPABILITY_SOURCES[primary].sources;
      return sources.length === 1 && sources[0] === 'rest';
    });
    expect(bridgeOnly.map((tool) => tool.name).sort()).toEqual([
      'get_recent_logs',
      'get_system_health',
      'search_compendium',
      'search_logs',
    ]);
    for (const tool of bridgeOnly) {
      expect(tool.description, tool.name).toContain('Requires the REST bridge');
    }
  });

  it('does not promise the rarity filter outside REST-only mode', () => {
    const searchItems = getAllTools().find((tool) => tool.name === 'search_items');
    expect(searchItems?.description).toContain('only the deprecated REST-only mode applies it');
  });
});
