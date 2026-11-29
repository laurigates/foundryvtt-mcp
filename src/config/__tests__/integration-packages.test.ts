import { describe, expect, it } from 'vitest';
import { loadTargetConfiguration } from '../targets.js';

const provider = { kind: 'socketio', baseUrl: 'http://foundry.test' };

describe('target integration package configuration', () => {
  it('does not authorize packages by default, even when integrations are enabled', () => {
    const targets = loadTargetConfiguration({
      FOUNDRY_TARGETS_JSON: JSON.stringify([{ id: 'default', provider }]),
    });
    expect(targets?.[0]).toMatchObject({ integrationsEnabled: true, integrationPackages: [] });
  });

  it('preserves explicit per-target identities and locations without inheriting another target list', () => {
    const selected = { kind: 'module', id: 'item-piles', path: '/opt/adapters/item-piles' };
    const targets = loadTargetConfiguration({
      FOUNDRY_TARGETS_JSON: JSON.stringify([
        { id: 'one', expectedWorldId: 'world-one', provider, integrationPackages: [selected] },
        { id: 'two', expectedWorldId: 'world-two', provider },
      ]),
    });
    expect(targets?.[0]?.integrationPackages).toEqual([selected]);
    expect(targets?.[1]?.integrationPackages).toEqual([]);
  });

  it.each([
    { kind: 'other', id: 'example', path: 'modules/example' },
    { kind: 'module', id: '../example', path: 'modules/example' },
    { kind: 'module', id: 'example', path: '' },
    { kind: 'module', id: 'example', path: 'modules/example', foundryGeneration: 12 },
    { kind: 'module', id: 'example', path: 'modules/example', script: 'unlisted.js' },
  ])('rejects invalid package authorization %j', (selected) => {
    expect(() =>
      loadTargetConfiguration({
        FOUNDRY_TARGETS_JSON: JSON.stringify([
          { id: 'one', provider, integrationPackages: [selected] },
        ]),
      }),
    ).toThrow();
  });
});
