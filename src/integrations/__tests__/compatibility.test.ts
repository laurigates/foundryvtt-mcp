import { describe, expect, it } from 'vitest';
import { IntegrationManifestSchema } from '../manifest.js';
import { matchesIntegrationCompatibility, matchesVersionRange } from '../types.js';

describe('declared compatibility ranges', () => {
  it('uses numeric version ordering and inclusive boundaries', () => {
    const range = { minimum: '8.7.1', maximum: '8.10.2', verified: null };
    expect(matchesVersionRange(range, '8.7.0')).toBe(false);
    expect(matchesVersionRange(range, '8.7.1')).toBe(true);
    expect(matchesVersionRange(range, '8.9.9')).toBe(true);
    expect(matchesVersionRange(range, '8.10.2')).toBe(true);
    expect(matchesVersionRange(range, '8.10.3')).toBe(false);
  });

  it('treats a generation maximum as the entire generation without accepting the next', () => {
    const range = { minimum: '14', maximum: '14' };
    expect(matchesVersionRange(range, '13.999')).toBe(false);
    expect(matchesVersionRange(range, '14.369')).toBe(true);
    expect(matchesVersionRange(range, '14.999')).toBe(true);
    expect(matchesVersionRange(range, '15.1')).toBe(false);
  });

  it('keeps verified informational and rejects malformed observed versions when bounded', () => {
    const range = { minimum: '14.369', verified: '14.370', maximum: '14' };
    expect(matchesVersionRange(range, '14.371')).toBe(true);
    expect(matchesVersionRange(range, undefined)).toBe(false);
    expect(matchesVersionRange(range, '14garbage')).toBe(false);
    expect(matchesVersionRange(range, '014.370')).toBe(false);
  });

  it('orders prereleases before their release and ignores build metadata', () => {
    const range = { minimum: '8.7.1', maximum: '8.7.1' };
    expect(matchesVersionRange(range, '8.7.1-beta.1')).toBe(false);
    expect(matchesVersionRange(range, '8.7.1+build.3')).toBe(true);
    expect(matchesVersionRange(range, '8.7.1.1')).toBe(false);
    expect(matchesVersionRange({ minimum: '8.7.1-beta.2' }, '8.7.1-beta.10')).toBe(true);
  });

  it('checks Foundry, upstream and system restrictions independently', () => {
    const compatibility = {
      foundry: { minimum: '14', maximum: '14' },
      upstream: { minimum: '3.3.4', maximum: '3.3.4' },
      systems: ['dnd5e'],
    };
    const observed = { systemId: 'dnd5e', foundryVersion: '14.370', integrationVersion: '3.3.4' };
    expect(matchesIntegrationCompatibility(compatibility, observed)).toBe(true);
    expect(matchesIntegrationCompatibility(compatibility, { ...observed, systemId: 'pf2e' })).toBe(
      false,
    );
    expect(
      matchesIntegrationCompatibility(compatibility, { ...observed, integrationVersion: '3.3.5' }),
    ).toBe(false);
    expect(
      matchesIntegrationCompatibility(compatibility, { ...observed, foundryVersion: '13.348' }),
    ).toBe(false);
  });
});

describe('compatibility manifest evidence', () => {
  const base = {
    schemaVersion: 1,
    protocolVersion: 1,
    kind: 'module',
    id: 'example',
    adapterVersion: '1.0.0',
    updatedAt: '2026-11-29',
    status: 'experimental',
    upstream: { repository: null, reference: null, updatedAt: null, verifiedAt: null },
    operations: [
      {
        id: 'read',
        description: 'Read fixture',
        inputSchema: {},
        outputSchema: {},
        binding: 'read.js',
        probe: 'probe.js',
        readOnly: true,
      },
    ],
  };

  it('allows unverified packages without inventing a verified version', () => {
    const manifest = IntegrationManifestSchema.parse({
      ...base,
      compatibility: {
        foundry: { minimum: '14', maximum: '14', verified: null },
        upstream: { minimum: '3.3.4', maximum: '3.3.4', verified: null },
        tested: [],
      },
    });
    expect(manifest.compatibility.foundry.verified).toBeNull();
  });

  it('rejects inverted ranges and verified values outside the declared range', () => {
    for (const foundry of [
      { minimum: '15', maximum: '14' },
      { minimum: '14', maximum: '14', verified: '15.1' },
      { minimum: '14garbage' },
    ]) {
      expect(
        IntegrationManifestSchema.safeParse({
          ...base,
          compatibility: { foundry, upstream: {}, tested: [] },
        }).success,
      ).toBe(false);
    }
  });

  it('requires a recorded live combination for a verified claim', () => {
    const compatibility = {
      foundry: { minimum: '14', maximum: '14', verified: '14.370' },
      upstream: { minimum: '3.3.4', verified: '3.3.4' },
      tested: [],
    };
    expect(IntegrationManifestSchema.safeParse({ ...base, compatibility }).success).toBe(false);
    expect(
      IntegrationManifestSchema.safeParse({
        ...base,
        compatibility: { ...compatibility, tested: [{ foundry: '14.370', integration: '3.3.4' }] },
      }).success,
    ).toBe(true);
  });
});
