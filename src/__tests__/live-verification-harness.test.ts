import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EnabledLiveConfiguration, LiveTarget } from '../../tests/live/config.js';
import {
  LiveHarnessRun,
  type LiveVerificationHarness,
  openLiveHarness,
} from '../../tests/live/harness.js';
import type { WorldData } from '../foundry/types.js';
import type { IntegrationTool } from '../integrations/types.js';
import type { FoundryProvider } from '../providers/types.js';
import type { SessionIntegrations } from '../sessions/session.js';

const opened: LiveVerificationHarness[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((harness) => harness.close()));
  vi.restoreAllMocks();
});

function fixture(id: string, options: { ready?: boolean; observedWorld?: string } = {}) {
  let connected = false;
  let generation = 0;
  const worldId = options.observedWorld ?? `world-${id}`;
  const snapshot: WorldData = {
    userId: 'fixture-user',
    release: { version: '14.369' },
    world: { id: worldId },
    system: { id: 'fixture-system', version: '1.2.3' },
    modules: [],
    demoMode: false,
    actors: [],
    items: [],
    scenes: [],
    journal: [],
    messages: [],
    combats: [],
    users: [],
    activeUsers: [],
    settings: [],
    folders: [],
    macros: [],
    playlists: [],
    tables: [],
    cards: [],
    packs: [],
  };
  const target: LiveTarget = {
    id,
    label: `Fixture ${id}`,
    expectedWorldId: `world-${id}`,
    writeEnabled: false,
    integrationsEnabled: true,
    integrationPackages: [],
    provider: {
      kind: 'local-rest-api',
      baseUrl: `http://${id}.example.invalid`,
      apiKey: 'fixture-sensitive-key',
    },
  };
  const methods: Partial<FoundryProvider> = {
    kind: 'local-rest-api',
    capabilities: new Set(['core.read', 'core.cache', 'runtime.named', 'runtime.execute']),
    connect: vi.fn(async () => {
      connected = true;
      generation++;
    }),
    disconnect: vi.fn(async () => {
      connected = false;
      generation++;
    }),
    isConnected: () => connected,
    getGeneration: () => generation,
    getTransportMode: () => 'rest',
    hasWorldData: () => true,
    isWorldDataStale: () => false,
    getWorldData: () => snapshot,
    refreshWorldData: vi.fn(async () => {}),
    inspect: vi.fn(async () => ({
      ready: options.ready ?? true,
      world: { id: worldId, title: 'Private fixture title' },
      system: { id: 'fixture-system', version: '1.2.3' },
      foundryVersion: '14.369',
      modules: [],
    })),
    getWorldInfo: vi.fn(async () => ({
      id: worldId,
      title: 'Private fixture title',
      description: 'Private fixture document text',
      system: 'fixture-system',
      coreVersion: '14.369',
      systemVersion: '1.2.3',
      playtime: 0,
      created: '',
      modified: '',
    })),
    supportsOperation: () => true,
    execute: vi.fn(async () => ({ fixture: true })),
  };
  // Unused ports deliberately stay absent: an accidental call fails locally
  // instead of inheriting any real network implementation.
  const provider = methods as FoundryProvider;
  return {
    target,
    provider,
    snapshot,
    drop: () => {
      connected = false;
      generation++;
    },
  };
}

const operation: IntegrationTool = {
  name: 'module_fixture_read',
  kind: 'module',
  id: 'fixture',
  foundryGeneration: 14,
  operation: 'read',
  description: 'Offline fixture read',
  readOnly: true,
  execution: 'named-read',
  inputSchema: { type: 'object', additionalProperties: false },
  outputSchema: { type: 'object' },
};

function integrations(tool: IntegrationTool = operation): SessionIntegrations {
  return {
    reconcile: vi.fn(async () => {}),
    getTools: () => [tool],
    list: () => [],
    has: (name) => name === tool.name,
    call: vi.fn(async () => ({ private: 'fixture-result' })),
    close: vi.fn(async () => {}),
  };
}

async function open(
  fixtures: ReturnType<typeof fixture>[],
  readCases: EnabledLiveConfiguration['readCases'] = [],
  adapter?: SessionIntegrations,
) {
  const harness = await openLiveHarness(
    { enabled: true, targets: fixtures.map((item) => item.target), readCases },
    {
      providerFactory: (config) => {
        const item = fixtures.find(
          ({ target }) =>
            config.kind === 'local-rest-api' &&
            target.provider.kind === 'local-rest-api' &&
            config.baseUrl === target.provider.baseUrl,
        );
        if (!item) {
          throw new Error('Unexpected offline fixture');
        }
        return item.provider;
      },
      ...(adapter ? { integrationFactory: () => adapter } : {}),
    },
  );
  opened.push(harness);
  return harness;
}

describe('live verification harness through real sessions and catalog, with offline providers', () => {
  it.each([{ ready: false }, { observedWorld: 'wrong-world' }])(
    'fails a configured unready or mismatched target and closes every provider',
    async (failure) => {
      const a = fixture('a');
      const b = fixture('b', failure);
      await expect(open([a, b])).rejects.toThrow(/preflight.*b/);
      expect(a.provider.isConnected()).toBe(false);
      expect(b.provider.isConnected()).toBe(false);
      expect(a.provider.disconnect).toHaveBeenCalled();
      expect(b.provider.disconnect).toHaveBeenCalled();
    },
  );

  it('fails startup instead of skipping and does not report credential-bearing transport errors', async () => {
    const a = fixture('a');
    vi.mocked(a.provider.connect).mockRejectedValue(
      new Error('Transport rejected fixture-sensitive-key with private response body'),
    );
    await expect(open([a])).rejects.toThrow(/preflight.*a/);
    try {
      await open([a]);
    } catch (error) {
      expect(String(error)).not.toContain('fixture-sensitive-key');
      expect(String(error)).not.toContain('private response body');
      expect(error).not.toHaveProperty('cause');
    }
  });

  it('reports cleanup rejection even after disconnect and still closes every other target', async () => {
    const a = fixture('a');
    const b = fixture('b');
    const harness = await open([a, b]);
    opened.splice(opened.indexOf(harness), 1);
    vi.mocked(a.provider.disconnect).mockImplementation(async () => {
      a.drop();
      throw new Error('Private fixture cleanup response');
    });
    await expect(harness.close()).rejects.toThrow(/cleanup/);
    expect(a.provider.isConnected()).toBe(false);
    expect(b.provider.disconnect).toHaveBeenCalled();
    expect(b.provider.isConnected()).toBe(false);
  });

  it('does not mask a cleanup rejection when startup preflight has already failed', async () => {
    const a = fixture('a', { ready: false });
    const b = fixture('b');
    vi.mocked(a.provider.disconnect).mockImplementation(async () => {
      a.drop();
      throw new Error('Private fixture cleanup response');
    });
    await expect(open([a, b])).rejects.toThrow(/cleanup/);
    expect(b.provider.disconnect).toHaveBeenCalled();
    expect(b.provider.isConnected()).toBe(false);
  });

  it('closes an opening connection when teardown starts before connect completes', async () => {
    const a = fixture('a');
    const connect = a.provider.connect;
    let resume: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => {
      resume = resolve;
    });
    a.provider.connect = vi.fn(async () => {
      await pending;
      await connect();
    });
    const run = new LiveHarnessRun();
    const starting = run.open(
      { enabled: true, targets: [a.target], readCases: [] },
      { providerFactory: () => a.provider },
    );
    // Observe rejection before releasing connect, so no late unhandled error
    // can be confused with a real test failure or leaked session.
    const startupOutcome = starting.then(
      () => 'opened',
      () => 'rejected',
    );
    await vi.waitFor(() => expect(a.provider.connect).toHaveBeenCalled());
    const closing = run.close();
    resume?.();
    await closing;
    expect(await startupOutcome).toBe('rejected');
    expect(a.provider.isConnected()).toBe(false);
    expect(a.provider.disconnect).toHaveBeenCalled();
  });

  it('checks single-target aliases and emits only essential version/identity evidence', async () => {
    const a = fixture('a');
    const harness = await open([a]);
    await harness.verifyTargetSelection();
    await harness.verifyWorldReads();
    const evidence = await harness.verifyStatus();
    expect(evidence).toEqual([
      {
        target_id: 'a',
        provider: 'local-rest-api',
        provider_id: 'local-rest-api',
        world_id: 'world-a',
        foundry_version: '14.369',
        system_id: 'fixture-system',
        system_version: '1.2.3',
        session_generation: 1,
      },
    ]);
    expect(JSON.stringify(evidence)).not.toMatch(/Private|private|sensitive/);
    expect(a.provider.getWorldInfo).toHaveBeenCalled();
  });

  it('routes concurrent repeated reads and requires selection across multiple configured targets', async () => {
    const a = fixture('a');
    const b = fixture('b');
    const c = fixture('c');
    const harness = await open([a, b, c]);
    await harness.verifyTargetSelection();
    await harness.verifyWorldReads();
    expect(a.provider.getWorldInfo).toHaveBeenCalledTimes(2);
    expect(b.provider.getWorldInfo).toHaveBeenCalledTimes(2);
    expect(c.provider.getWorldInfo).toHaveBeenCalledTimes(2);
    await harness.verifyClosedTargetIsolation();
    expect(a.provider.isConnected()).toBe(false);
    expect(b.provider.isConnected()).toBe(true);
    expect(c.provider.isConnected()).toBe(true);
  });

  it('fails a configured transport loss after preflight, without switching to another target', async () => {
    const a = fixture('a');
    const b = fixture('b');
    const harness = await open([a, b]);
    a.drop();
    await expect(harness.readWorld('a')).rejects.toThrow(/world-read.*a/);
    expect(b.provider.getWorldInfo).not.toHaveBeenCalled();
  });

  it('detects a world result sent from the wrong provider even if its metadata looks valid', async () => {
    const a = fixture('a');
    const harness = await open([a]);
    vi.mocked(a.provider.getWorldInfo).mockImplementation(async () => ({
      ...(await fixture('other').provider.getWorldInfo()),
      title: 'Private cross-target title',
    }));
    await expect(harness.readWorld('a')).rejects.toThrow(/world-identity.*a/);
  });

  it('detects incorrect provenance without printing the private resource', async () => {
    const harness = await open([fixture('a')]);
    const readResource = harness.catalog.readResource.bind(harness.catalog);
    vi.spyOn(harness.catalog, 'readResource').mockImplementation(async (uri) => {
      const result = await readResource(uri);
      return { ...result, _meta: { ...result._meta, target_id: 'wrong-target' } };
    });
    await expect(harness.readWorld('a')).rejects.toThrow(/provenance.*a/);
  });

  it('detects mutable collection sharing between otherwise distinct provider caches', async () => {
    const a = fixture('a');
    const b = fixture('b');
    b.snapshot.actors = a.snapshot.actors;
    const harness = await open([a, b]);
    await expect(harness.verifyWorldReads()).rejects.toThrow(/cache-isolation/);
  });

  it('does not require a snapshot from an HTTP provider that does not claim a cache', async () => {
    const a = fixture('a');
    a.provider = {
      ...a.provider,
      capabilities: new Set(['core.read']),
      hasWorldData: () => false,
      getWorldData: () => null,
    };
    const harness = await open([a]);
    await harness.verifyWorldReads();
    await harness.verifyClosedTargetIsolation();
  });

  it('runs an explicit available named read and verifies optional expected data without logging it', async () => {
    const adapter = integrations();
    const harness = await open(
      [fixture('a')],
      [
        {
          target_id: 'a',
          operation: operation.name,
          arguments: {},
          expectedResult: { private: 'fixture-result' },
        },
      ],
      adapter,
    );
    await harness.verifyReadCase(0);
    expect(adapter.call).toHaveBeenCalledWith(operation.name, {});
  });

  it.each(['unavailable', 'mutation', 'wrong-result'])(
    'fails a configured adapter case for %s instead of skipping it',
    async (mode) => {
      const adapter = integrations({ ...operation, readOnly: mode !== 'mutation' });
      const harness = await open(
        [fixture('a')],
        [
          {
            target_id: 'a',
            operation: mode === 'unavailable' ? 'module_fixture_missing' : operation.name,
            arguments: {},
            expectedResult: { private: 'different-private-fixture-result' },
          },
        ],
        adapter,
      );
      await expect(harness.verifyReadCase(0)).rejects.toThrow(/adapter-read/);
      if (mode !== 'wrong-result') {
        expect(adapter.call).not.toHaveBeenCalled();
      }
    },
  );
});
