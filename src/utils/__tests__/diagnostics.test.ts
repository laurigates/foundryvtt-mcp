import { describe, expect, it, vi } from 'vitest';

vi.mock('../logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../config/index.js', () => ({
  config: { logLevel: 'info', foundry: { apiKey: 'test-api-key' } },
}));

const { DiagnosticSystem } = await import('../diagnostics.js');
const { FoundryClient } = await import('../../foundry/client.js');

/** A real REST-mode FoundryClient whose `get` is replaced; no request leaves the process. */
function clientWithGet(get: (url: string) => Promise<{ status: number; data: unknown }>) {
  const client = new FoundryClient({
    baseUrl: 'http://localhost:30000',
    apiKey: 'test-api-key',
  });
  vi.spyOn(client, 'get').mockImplementation(get as typeof client.get);
  return client;
}

/** `testRestApiAvailability` is private; reach it reflectively. */
function probe(system: InstanceType<typeof DiagnosticSystem>): Promise<boolean> {
  const fn = Reflect.get(system, 'testRestApiAvailability') as () => Promise<boolean>;
  return fn.call(system);
}

describe('DiagnosticSystem.testRestApiAvailability (#230)', () => {
  it('is true when /api/world answers with the module envelope', async () => {
    const client = clientWithGet(async () => ({
      status: 200,
      data: { success: true, data: { id: 'w', title: 'World' } },
    }));
    await expect(probe(new DiagnosticSystem(client))).resolves.toBe(true);
    expect(client.get).toHaveBeenCalledWith('/api/world');
    expect(client.get).not.toHaveBeenCalledWith('/api/status');
  });

  it('is false when /api/world answers 200 with HTML (no REST module)', async () => {
    const client = clientWithGet(async () => ({ status: 200, data: '<html></html>' }));
    await expect(probe(new DiagnosticSystem(client))).resolves.toBe(false);
  });

  it('is false when the key is rejected', async () => {
    const client = clientWithGet(async () => {
      throw Object.assign(new Error('Request failed with status code 401'), {
        response: { status: 401 },
      });
    });
    await expect(probe(new DiagnosticSystem(client))).resolves.toBe(false);
  });

  it('is false when /api/world answers 200 with a null body', async () => {
    // Guards against a probe that only checks "some 2xx came back".
    const client = clientWithGet(async () => ({ status: 200, data: null }));
    await expect(probe(new DiagnosticSystem(client))).resolves.toBe(false);
  });
});

type AuthResult = { valid: boolean; error?: string };

/** `testAuthentication` is private; reach it reflectively. */
function authenticate(system: InstanceType<typeof DiagnosticSystem>): Promise<AuthResult> {
  const fn = Reflect.get(system, 'testAuthentication') as () => Promise<AuthResult>;
  return fn.call(system);
}

describe('DiagnosticSystem.testAuthentication, REST mode (#230)', () => {
  it('is valid when /api/world answers with the module envelope', async () => {
    const client = clientWithGet(async () => ({
      status: 200,
      data: { success: true, data: { id: 'w', title: 'World' } },
    }));
    await expect(authenticate(new DiagnosticSystem(client))).resolves.toEqual({ valid: true });
    expect(client.get).toHaveBeenCalledWith('/api/world');
  });

  it('is not valid when /api/world answers 200 with HTML (no REST module)', async () => {
    const client = clientWithGet(async () => ({ status: 200, data: '<html></html>' }));
    const result = await authenticate(new DiagnosticSystem(client));
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/did not answer \/api\/world with JSON/);
  });

  it('is not valid and names the key when /api/world answers 401', async () => {
    const client = clientWithGet(async () => {
      throw Object.assign(new Error('Request failed with status code 401'), {
        response: { status: 401 },
      });
    });
    const result = await authenticate(new DiagnosticSystem(client));
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/FOUNDRY_API_KEY was rejected.*HTTP 401/);
  });
});

describe('DiagnosticSystem authentication stays target-scoped', () => {
  it('checks the native connection even when compatibility settings contain another target key', async () => {
    const provider = new FoundryClient({ baseUrl: 'http://native.test' });
    vi.spyOn(provider, 'isConnected').mockReturnValue(true);
    const get = vi
      .spyOn(provider, 'get')
      .mockRejectedValue(new Error('Native HTTP must not be probed'));
    const connect = vi.spyOn(provider, 'connect').mockResolvedValue(undefined);
    const system = new DiagnosticSystem(provider, {
      url: 'http://native.test',
      apiKey: 'stale-key',
    });

    await expect(authenticate(system)).resolves.toEqual({ valid: true });
    expect(get).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('does not probe REST availability for a native provider without diagnostics capability', async () => {
    const provider = new FoundryClient({ baseUrl: 'http://native.test' });
    const get = vi.spyOn(provider, 'get').mockRejectedValue(new Error('Unexpected request'));

    await expect(
      probe(new DiagnosticSystem(provider, { url: 'http://native.test' })),
    ).resolves.toBe(false);
    expect(get).not.toHaveBeenCalled();
  });

  it('reports the configured bridge URL for a REST-only connection failure', async () => {
    const provider = new FoundryClient({
      baseUrl: 'http://native.test:30000',
      apiKey: 'bridge-key',
      restUrl: 'http://bridge.test:3030',
    });
    vi.spyOn(provider, 'testConnection').mockResolvedValue(false);
    const system = new DiagnosticSystem(provider, {
      url: 'http://native.test:30000',
      apiKey: 'bridge-key',
    });

    const result = await system.diagnoseFeatureProblem('actors');

    expect(result.suggestions).toContain('http://bridge.test:3030');
    expect(result.suggestions).not.toContain('http://native.test:30000');
  });
});

/**
 * A REST-mode client whose transport answers /api/world with `status`, so
 * `testConnection()` rejects through the real `connect()` → `probeRestModule`.
 */
function clientRejectingConnect(status: number) {
  const client = new FoundryClient({ baseUrl: 'http://localhost:30000', apiKey: 'test-api-key' });
  const http = Reflect.get(client, 'rest') as { get: (url: string) => Promise<unknown> };
  vi.spyOn(http, 'get').mockRejectedValue(
    Object.assign(new Error(`Request failed with status code ${status}`), {
      response: { status },
    }),
  );
  return client;
}

describe('DiagnosticSystem.diagnoseFeatureProblem, rejected API key (#301)', () => {
  it.each([401, 403])('keeps the rejection cause for HTTP %i (#288)', async (status) => {
    const result = await new DiagnosticSystem(
      clientRejectingConnect(status),
    ).diagnoseFeatureProblem('actors');
    expect(result.explanation).toMatch(new RegExp(`FOUNDRY_API_KEY was rejected.*HTTP ${status}`));
  });

  it('reports an API-key authentication failure, not an unexpected error', async () => {
    const result = await new DiagnosticSystem(clientRejectingConnect(401)).diagnoseFeatureProblem(
      'actors',
    );
    expect(result.explanation).toMatch(/^Authentication failed using API key/);
    expect(result.explanation).not.toMatch(/unexpected error/);
    expect(result.suggestions).toMatch(/Check API key/);
    expect(result.suggestions).toMatch(/module is enabled, the bridge server is running/);
    expect(result.suggestions).not.toMatch(/Restart services/);
    expect(result.documentationUrl).toMatch(/#authentication-issues$/);
  });

  it('still uses the generic diagnostic when the module is missing (HTTP 404)', async () => {
    const result = await new DiagnosticSystem(clientRejectingConnect(404)).diagnoseFeatureProblem(
      'actors',
    );
    expect(result.explanation).toMatch(/unexpected error.*did not answer \/api\/world with JSON/);
  });
});

/** `testDiceRolling` is private; reach it reflectively. */
function rollCheck(system: InstanceType<typeof DiagnosticSystem>): Promise<boolean> {
  const fn = Reflect.get(system, 'testDiceRolling') as () => Promise<boolean>;
  return fn.call(system);
}

/** A REST-mode client whose `rollDice` answers with the given source. */
function clientRolling(source: 'server' | 'local', rest = true) {
  const client = new FoundryClient({
    baseUrl: 'http://localhost:30000',
    ...(rest ? { apiKey: 'test-api-key' } : {}),
  });
  vi.spyOn(client, 'rollDice').mockResolvedValue({
    formula: '1d20',
    total: 11,
    breakdown: '1d20: [11]',
    timestamp: new Date().toISOString(),
    source,
  });
  return client;
}

describe('DiagnosticSystem.testDiceRolling, REST mode (#265)', () => {
  it('passes on a server roll', async () => {
    await expect(rollCheck(new DiagnosticSystem(clientRolling('server')))).resolves.toBe(true);
  });

  it('fails on a local fallback roll', async () => {
    await expect(rollCheck(new DiagnosticSystem(clientRolling('local')))).resolves.toBe(false);
  });
});

describe('DiagnosticSystem.testDiceRolling, Socket.IO mode (#265)', () => {
  it('passes on a local roll, which is the only kind this mode makes', async () => {
    const provider = clientRolling('local', false);
    // The first/global target has a REST key; this native target must ignore it.
    const diagnostic = new DiagnosticSystem(provider, { url: 'http://native.test' });
    await expect(rollCheck(diagnostic)).resolves.toBe(true);
  });

  it('uses the selected provider even when a compatibility connection includes a stale key', async () => {
    const provider = clientRolling('local', false);
    const diagnostic = new DiagnosticSystem(provider, {
      url: 'http://native.test',
      apiKey: 'unused-key',
    });
    await expect(rollCheck(diagnostic)).resolves.toBe(true);
  });

  it('does not confuse composite native dice with standalone relay dice', async () => {
    const provider = clientRolling('local', false);
    vi.spyOn(provider, 'kind', 'get').mockReturnValue('composite');
    await expect(rollCheck(new DiagnosticSystem(provider))).resolves.toBe(true);
    vi.spyOn(provider, 'kind', 'get').mockReturnValue('rest-api');
    await expect(rollCheck(new DiagnosticSystem(provider))).resolves.toBe(false);
  });
});

/** Every install hint names the real module repo, the bridge URL variable, and no install source that does not exist (#327). */
describe('DiagnosticSystem REST bridge install hints (#327)', () => {
  const MODULE_REPO = 'https://github.com/laurigates/foundryvtt-local-rest-api';
  const MANIFEST_URL = `${MODULE_REPO}/releases/latest/download/module.json`;
  const system = new DiagnosticSystem(clientRejectingConnect(404));

  it('points the feature diagnostic at the module repo and FOUNDRY_REST_URL', () => {
    const create = Reflect.get(system, 'createRestApiDiagnostic') as (feature: string) => {
      explanation: string;
      suggestions: string;
      documentationUrl?: string;
    };
    const result = create.call(system, 'compendium');
    expect(result.explanation).toMatch(/REST bridge/);
    expect(result.suggestions).toContain(MODULE_REPO);
    expect(result.suggestions).toContain('FOUNDRY_REST_URL');
    expect(result.suggestions).toContain(MANIFEST_URL);
    expect(result.suggestions).not.toMatch(/no published release|install from a checkout/);
    expect(result.suggestions).not.toMatch(/module browser/);
    expect(result.documentationUrl).toMatch(/configuration\.md#optional-rest-bridge-augment$/);
  });

  it('points the health report hint at the module repo and FOUNDRY_REST_URL', () => {
    const output = system.formatHealthReport({
      connectivity: { status: 'limited', emoji: '⚠️', details: 'limited' },
      authentication: { method: 'credentials', status: 'valid', emoji: '✅' },
      features: {
        diceRolling: true,
        actorSearch: true,
        itemSearch: true,
        sceneData: true,
        diagnostics: false,
      },
      restApiAvailable: false,
      websocketAvailable: true,
    });
    expect(output).toContain(MODULE_REPO);
    expect(output).toContain('FOUNDRY_REST_URL');
    expect(output).toContain(MANIFEST_URL);
    expect(output).not.toMatch(/no published release/);
    expect(output).not.toMatch(/Install the "Foundry Local REST API" module/);
  });
});

describe('DiagnosticSystem explicit provider ports', () => {
  const health = {
    timestamp: '2026-01-01T00:00:00.000Z',
    server: { foundryVersion: '14.343', systemVersion: '6.1.1', worldId: 'world' },
    users: { total: 1, active: 1, gm: 1 },
    modules: { total: 0, active: 0 },
    performance: { connectedClients: 1 },
    logs: { bufferSize: 0, recentErrors: 0, recentWarnings: 0, errorRate: 0 },
    status: 'healthy',
  };

  function provider(kind: 'local-rest-api' | 'threehats' | 'rest-api' | 'external') {
    const tools = new Set(['search_actors', 'search_items']);
    const capabilities = new Set(['core.read']);
    if (kind === 'local-rest-api') {
      tools.add('get_system_health').add('get_scene_info').add('roll_dice');
      capabilities.add('diagnostics.read');
    }
    return {
      kind,
      capabilities,
      supportsTool: (name: string) => tools.has(name),
      testConnection: vi.fn().mockResolvedValue(true),
      isConnected: () => true,
      getTransportMode: () => 'rest' as const,
      getConnectionReport: () => ({
        mode: 'rest' as const,
        socket: { used: false, connected: false },
        rest: { configured: true, baseUrl: 'http://selected-provider.test', reachable: true },
      }),
      get: vi.fn(async (url: string) => {
        if (kind === 'local-rest-api' && url === '/api/diagnostics/health') {
          return { status: 200, data: { success: true, data: health } };
        }
        throw new Error(`Unsupported route: ${url}`);
      }),
      rollDice: vi.fn().mockResolvedValue({ total: 11, source: 'server' }),
      searchActors: vi.fn().mockResolvedValue({ actors: [] }),
      searchItems: vi.fn().mockResolvedValue({ items: [] }),
      getCurrentScene: vi.fn().mockResolvedValue({ name: 'Scene' }),
    };
  }

  function diagnostic(selected: ReturnType<typeof provider>) {
    return new DiagnosticSystem(
      selected as unknown as ConstructorParameters<typeof DiagnosticSystem>[0],
      { url: 'http://unrelated-native.test', apiKey: 'stale-global-key' },
    );
  }

  it.each(['local-rest-api', 'threehats', 'rest-api', 'external'] as const)(
    'uses observed %s connectivity and authentication without a legacy /api/world probe',
    async (kind) => {
      const selected = provider(kind);
      await expect(probe(diagnostic(selected))).resolves.toBe(true);
      await expect(authenticate(diagnostic(selected))).resolves.toEqual({ valid: true });
      expect(selected.get).not.toHaveBeenCalled();
    },
  );

  it('reports ThreeHats API-key authentication without probing unsupported dice, scenes or diagnostics', async () => {
    const selected = provider('threehats');
    const system = diagnostic(selected);
    const report = await system.performHealthCheck();
    expect(report.authentication).toMatchObject({ method: 'api-key', status: 'valid' });
    expect(report.restApiAvailable).toBe(true);
    expect(report.websocketAvailable).toBe(false);
    expect(report.features).toEqual({
      diceRolling: false,
      actorSearch: true,
      itemSearch: true,
      sceneData: false,
      diagnostics: false,
    });
    expect(selected.get).not.toHaveBeenCalled();
    expect(selected.rollDice).not.toHaveBeenCalled();
    expect(selected.getCurrentScene).not.toHaveBeenCalled();
    const result = await system.diagnoseFeatureProblem('diagnostics');
    expect(result.explanation).toContain('threehats provider does not support diagnostics');
    expect(result.suggestions).not.toContain('FOUNDRY_REST_URL');
  });

  it('checks the implemented local bridge health route and reports its actual feature set', async () => {
    const selected = provider('local-rest-api');
    const report = await diagnostic(selected).performHealthCheck();
    expect(report.authentication).toMatchObject({ method: 'api-key', status: 'valid' });
    expect(report.features.diagnostics).toBe(true);
    expect(report.features.diceRolling).toBe(true);
    expect(selected.get).toHaveBeenCalledExactlyOnceWith('/api/diagnostics/health');
    expect(selected.get).not.toHaveBeenCalledWith('/api/world');
  });

  it('does not equate HTTP reachability with a valid system-health response', async () => {
    const selected = provider('local-rest-api');
    selected.get.mockResolvedValue({
      status: 200,
      data: { success: true, data: {} as typeof health },
    });
    const system = diagnostic(selected);
    const report = await system.performHealthCheck();
    expect(report.restApiAvailable).toBe(true);
    expect(report.features.diagnostics).toBe(false);
    const result = await system.diagnoseFeatureProblem('diagnostics');
    expect(result.explanation).toContain('system-health operation is unavailable');
  });

  it('does not claim username/password authentication for an external provider', async () => {
    const selected = provider('external');
    const report = await diagnostic(selected).performHealthCheck();
    expect(report.authentication).toMatchObject({ method: 'provider', status: 'valid' });
    expect(selected.get).not.toHaveBeenCalled();
  });

  it('rejects an unexpected local fallback from the local REST dice port', async () => {
    const selected = provider('local-rest-api');
    selected.rollDice.mockResolvedValue({ total: 11, source: 'local' });
    await expect(rollCheck(diagnostic(selected))).resolves.toBe(false);
  });
});
