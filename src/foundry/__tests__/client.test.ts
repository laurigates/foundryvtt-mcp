import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock dependencies
vi.mock('axios');
vi.mock('socket.io-client');
vi.mock('../auth.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../auth.js')>();
  return {
    authenticateFoundry: vi
      .fn()
      .mockResolvedValue({ session: 'test-session', userId: 'test-user-id' }),
    // The real implementations, not copies — connectAndLoadWorld's handshake
    // URL and options are the subject of the #206/#231 handshake tests below.
    sessionSocketOptions: actual.sessionSocketOptions,
    socketOrigin: actual.socketOrigin,
  };
});
vi.mock('../../utils/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));
vi.mock('../../config/index.js', () => ({
  config: {
    logLevel: 'info',
  },
}));

const { FoundryClient } = await import('../client.js');
const { logger } = await import('../../utils/logger.js');

const mockAxios = vi.mocked(axios);

describe('FoundryClient', () => {
  let client: InstanceType<typeof FoundryClient>;
  let mockAxiosInstance: any;

  beforeEach(() => {
    mockAxiosInstance = {
      get: vi.fn(),
      post: vi.fn(),
      put: vi.fn(),
      delete: vi.fn(),
      request: vi.fn(),
      interceptors: {
        request: { use: vi.fn() },
        response: { use: vi.fn() },
      },
    };

    vi.clearAllMocks();
    mockAxios.create = vi.fn().mockReturnValue(mockAxiosInstance);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('constructor', () => {
    it('should create instance with default config', () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      expect(client).toBeDefined();
      expect(client.isConnected()).toBe(false);
    });

    it('should throw on empty baseUrl', () => {
      expect(() => new FoundryClient({ baseUrl: '' })).toThrow('baseUrl is required');
    });

    it('should throw on invalid baseUrl', () => {
      expect(() => new FoundryClient({ baseUrl: 'not-a-url' })).toThrow('Invalid baseUrl');
    });

    it('should configure axios with apiKey interceptor when provided', () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000', apiKey: 'test-key' });
      expect(mockAxios.create).toHaveBeenCalled();
    });
  });

  describe('testConnection authentication', () => {
    it('probes /api/world for a valid REST key without username/password', async () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000', apiKey: 'test-api-key' });
      mockAxiosInstance.get.mockResolvedValue({
        status: 200,
        data: { success: true, data: { id: 'world-1', title: 'Test World' } },
      });

      await expect(client.testConnection()).resolves.toBe(true);

      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(1);
      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/api/world');
      expect(mockAxiosInstance.get).not.toHaveBeenCalledWith('/');
      expect(client.isConnected()).toBe(true);
    });

    it.each([401, 403])('rejects REST API key failures (HTTP %i)', async (status) => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000', apiKey: 'invalid-key' });
      mockAxiosInstance.get.mockRejectedValue(
        Object.assign(new Error('Unauthorized'), {
          response: { status, data: { error: 'Unauthorized' } },
        }),
      );

      await expect(client.testConnection()).rejects.toThrow('FOUNDRY_API_KEY was rejected');
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(1);
      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/api/world');
      expect(mockAxiosInstance.get).not.toHaveBeenCalledWith('/');
      expect(client.isConnected()).toBe(false);
    });

    it('rejects a 200 HTML response instead of treating it as a valid REST API', async () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000', apiKey: 'test-api-key' });
      mockAxiosInstance.get.mockResolvedValue({
        status: 200,
        data: '<html>Foundry Virtual Tabletop</html>',
      });

      await expect(client.testConnection()).rejects.toThrow(
        'REST module did not answer /api/world with JSON',
      );
      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/api/world');
      expect(mockAxiosInstance.get).not.toHaveBeenCalledWith('/');
    });

    it('does not fall back to the public root page when the REST route is missing', async () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000', apiKey: 'test-api-key' });
      mockAxiosInstance.get.mockImplementation(async (url: string) => {
        if (url === '/') {
          return { status: 200, data: '<html>Foundry</html>' };
        }
        throw Object.assign(new Error('HTTP 404'), { response: { status: 404 } });
      });

      await expect(client.testConnection()).rejects.toThrow('HTTP 404');
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(1);
      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/api/world');
      expect(mockAxiosInstance.get).not.toHaveBeenCalledWith('/');
    });

    it('prefers REST authentication when both an API key and credentials are configured', async () => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
        username: 'gm',
        password: 'gm-password',
      });
      mockAxiosInstance.get.mockResolvedValue({
        status: 200,
        data: { success: true, data: { id: 'world-1' } },
      });

      await expect(client.testConnection()).resolves.toBe(true);
      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/api/world');
      expect(mockAxiosInstance.get).not.toHaveBeenCalledWith('/');
    });

    it('requires credentials in Socket.IO mode instead of testing the public root page', async () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      mockAxiosInstance.get.mockResolvedValue({ status: 200, data: '<html>Foundry</html>' });

      await expect(client.testConnection()).rejects.toThrow(
        'Socket.IO mode requires username/userId and password',
      );
      expect(mockAxiosInstance.get).not.toHaveBeenCalled();
    });

    it('continues to use the authenticated Socket.IO connect path', async () => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        username: 'gm',
        password: 'gm-password',
      });
      const connect = vi.spyOn(client, 'connect').mockResolvedValue();

      await expect(client.testConnection()).resolves.toBe(true);
      expect(connect).toHaveBeenCalledOnce();
      expect(mockAxiosInstance.get).not.toHaveBeenCalledWith('/');
    });

    it('authenticates via connect() for the userId + password path instead of GET /', async () => {
      // This config used to fall through to the unauthenticated GET /; it now
      // routes through the authenticated connect() path (#288).
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        userId: 'gm-user-id',
        password: 'gm-password',
      });
      const connect = vi.spyOn(client, 'connect').mockResolvedValue();

      await expect(client.testConnection()).resolves.toBe(true);
      expect(connect).toHaveBeenCalledOnce();
      expect(mockAxiosInstance.get).not.toHaveBeenCalledWith('/');
    });
  });

  describe('REST API mode (with apiKey)', () => {
    beforeEach(() => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
      });
    });

    // #230: `/api/status` is served unauthenticated by Foundry core, so a 200
    // there proves neither the REST module nor the key. The probe must hit an
    // authenticated module route and validate the body shape.
    it('should connect via REST API when /api/world answers with the module envelope', async () => {
      mockAxiosInstance.get.mockResolvedValue({
        status: 200,
        data: { success: true, data: { id: 'world-1', title: 'Test World', system: 'dnd5e' } },
      });
      await client.connect();
      expect(client.isConnected()).toBe(true);
      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/api/world');
      expect(mockAxiosInstance.get).not.toHaveBeenCalledWith('/api/status');
    });

    it('should reject a bare JSON object: it is not the module envelope (#310)', async () => {
      mockAxiosInstance.get.mockResolvedValue({
        status: 200,
        data: { id: 'world-1', title: 'Test World', system: 'dnd5e' },
      });
      await expect(client.connect()).rejects.toThrow(/\{success: true, data\} envelope/);
      expect(client.isConnected()).toBe(false);
    });

    it('should reject a success: false envelope', async () => {
      mockAxiosInstance.get.mockResolvedValue({
        status: 200,
        data: { success: false, error: 'Unauthorized', message: 'Valid API key required' },
      });
      await expect(client.connect()).rejects.toThrow(/envelope/);
      expect(client.isConnected()).toBe(false);
    });

    it('should reject and stay disconnected when /api/world answers 200 with HTML', async () => {
      mockAxiosInstance.get.mockResolvedValue({
        status: 200,
        data: '<!DOCTYPE html><html><body>Foundry Virtual Tabletop</body></html>',
      });
      await expect(client.connect()).rejects.toThrow(
        /FOUNDRY_API_KEY is set but the REST module did not answer \/api\/world with JSON/,
      );
      expect(client.isConnected()).toBe(false);
    });

    it.each([
      ['an array', []],
      ['null', null],
      ['a string', 'ok'],
    ])('should reject a /api/world body that is %s', async (_label, data) => {
      mockAxiosInstance.get.mockResolvedValue({ status: 200, data });
      await expect(client.connect()).rejects.toThrow(/did not answer \/api\/world with JSON/);
      expect(client.isConnected()).toBe(false);
    });

    it.each([401, 403])('should report a rejected key on /api/world %i', async (status) => {
      mockAxiosInstance.get.mockRejectedValue(
        Object.assign(new Error(`Request failed with status code ${status}`), {
          response: { status, data: { error: 'Unauthorized' } },
        }),
      );
      await expect(client.connect()).rejects.toThrow(
        new RegExp(`FOUNDRY_API_KEY was rejected.*HTTP ${status}`),
      );
      expect(client.isConnected()).toBe(false);
    });

    it.each([404, 500])('should report a missing module on /api/world %i', async (status) => {
      mockAxiosInstance.get.mockRejectedValue(
        Object.assign(new Error(`Request failed with status code ${status}`), {
          response: { status, data: 'Not Found' },
        }),
      );
      await expect(client.connect()).rejects.toThrow(
        new RegExp(`did not answer /api/world with JSON.*: HTTP ${status}$`),
      );
      expect(client.isConnected()).toBe(false);
    });

    it('should rethrow a transport error (no HTTP response) unchanged', async () => {
      // "Server unreachable" must stay visible, not be relabelled as a key or
      // module problem.
      const transportError = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:30000'), {
        code: 'ECONNREFUSED',
      });
      mockAxiosInstance.get.mockRejectedValue(transportError);
      await expect(client.connect()).rejects.toBe(transportError);
      expect(client.isConnected()).toBe(false);
    });

    it('should send the configured key in the x-api-key header', () => {
      const onRequest = mockAxiosInstance.interceptors.request.use.mock.calls[0]?.[0];
      expect(onRequest).toBeTypeOf('function');
      const reqConfig = onRequest({ headers: {} });
      expect(reqConfig.headers['x-api-key']).toBe('test-api-key');
    });

    it('should search actors via REST API and map the module summary (#310)', async () => {
      mockAxiosInstance.get.mockResolvedValue({
        data: {
          success: true,
          data: [
            {
              id: 'heroaaaaaaaaaaaa',
              name: 'Hero',
              type: 'character',
              hp: { current: 7, max: 12 },
              ac: 15,
            },
          ],
          total: 1,
        },
      });

      const result = await client.searchActors({ query: 'Hero' });
      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/api/actors', {
        params: { query: 'Hero' },
      });
      expect(result.actors).toEqual([
        {
          _id: 'heroaaaaaaaaaaaa',
          name: 'Hero',
          type: 'character',
          hp: { value: 7, max: 12 },
          ac: { value: 15 },
        },
      ]);
    });

    it('should search items via REST API and map the module summary', async () => {
      mockAxiosInstance.get.mockResolvedValue({
        data: {
          success: true,
          data: [{ id: 'swordaaaaaaaaaaa', name: 'Sword', type: 'weapon' }],
          total: 1,
        },
      });

      const result = await client.searchItems({ query: 'Sword', type: 'weapon', limit: 10 });
      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/api/items', {
        params: { query: 'Sword', type: 'weapon', limit: 10 },
      });
      expect(result.items).toEqual([{ _id: 'swordaaaaaaaaaaa', name: 'Sword', type: 'weapon' }]);
    });

    it('should get world info via REST API and map it', async () => {
      mockAxiosInstance.get.mockResolvedValue({
        data: { success: true, data: { id: 'world-1', title: 'Test World', system: 'dnd5e' } },
      });

      const result = await client.getWorldInfo();
      expect(mockAxiosInstance.get).toHaveBeenCalledWith('/api/world');
      expect(result).toMatchObject({ id: 'world-1', title: 'Test World', system: 'dnd5e' });
    });

    it('should reject an unmapped REST actor shape with a clear error', async () => {
      mockAxiosInstance.get.mockResolvedValue({
        data: { actors: [{ _id: '1', name: 'Hero', type: 'character' }] },
      });

      await expect(client.searchActors({ query: 'Hero' })).rejects.toThrow(
        /unexpected response shape/,
      );
    });

    it('should retry failed requests', async () => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
        retryAttempts: 2,
        retryDelay: 10,
      });

      mockAxiosInstance.get
        .mockRejectedValueOnce(new Error('Network error'))
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce({ data: { success: true, data: [], total: 0 } });

      const result = await client.searchActors({ query: 'test' });
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(3);
      expect(result.actors).toEqual([]);
    });

    it('should fail after max retry attempts', async () => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
        retryAttempts: 1,
        retryDelay: 10,
      });

      mockAxiosInstance.get.mockRejectedValue(new Error('Persistent error'));

      await expect(client.searchActors({ query: 'test' })).rejects.toThrow('Persistent error');
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(2); // Initial + 1 retry
    });

    /**
     * #217, in the transport that still had it: `_isConnected` latched true at
     * the connect probe and cleared only inside `disconnect()`, so a server
     * restart went on reading as "✅ Connected" forever. There is no socket to
     * ask here, so liveness follows the outcome of the REST requests that do
     * happen — no extra I/O, and `isConnected()` stays synchronous.
     */
    describe('liveness after the connect probe', () => {
      /** The response interceptor the client registered, as axios would call it. */
      function interceptor() {
        const [onFulfilled, onRejected] = mockAxiosInstance.interceptors.response.use.mock
          .calls[0] as [
          (response: unknown) => unknown,
          (error: unknown) => Promise<never>,
          ...unknown[],
        ];
        return { onFulfilled, onRejected };
      }

      /** An axios rejection with no HTTP response — the server never answered. */
      function transportFailure() {
        return Object.assign(new Error('connect ECONNREFUSED'), { isAxiosError: true });
      }

      /** An axios rejection carrying a reply — the server answered, badly. */
      function httpError(status: number) {
        return Object.assign(new Error(`HTTP ${status}`), {
          isAxiosError: true,
          response: { status },
        });
      }

      beforeEach(async () => {
        mockAxiosInstance.get.mockResolvedValue({ status: 200, data: { success: true, data: {} } });
        await client.connect();
        expect(client.isConnected()).toBe(true);
      });

      it('reports disconnected once a request finds the server gone', async () => {
        const { onRejected } = interceptor();

        await expect(onRejected(transportFailure())).rejects.toThrow('ECONNREFUSED');

        expect(client.isConnected()).toBe(false);
      });

      it('reports connected again once a request succeeds', async () => {
        const { onFulfilled, onRejected } = interceptor();
        await expect(onRejected(transportFailure())).rejects.toThrow('ECONNREFUSED');

        onFulfilled({ status: 200, data: {} });

        expect(client.isConnected()).toBe(true);
      });

      it('treats an error status as reachable — the server answered', async () => {
        const { onRejected } = interceptor();

        await expect(onRejected(httpError(500))).rejects.toThrow('HTTP 500');

        expect(client.isConnected()).toBe(true);
      });
    });
  });

  /**
   * CN-6: retry/backoff matrix (Issue #136).
   *
   * Verifies the documented exception list:
   *   - 4xx errors (except 429) fail fast — no retry.
   *   - 429 is retried alongside 5xx and transport errors.
   *   - Backoff delays follow baseDelay * 2^(attempt-1) (within jitter).
   */
  describe('retry/backoff matrix (CN-6)', () => {
    /** Construct a 4xx-shaped AxiosError so executeWithRetry recognises it. */
    function build4xxError(status: number) {
      const err = new Error(`HTTP ${status}`) as Error & {
        isAxiosError: boolean;
        response: { status: number };
      };
      err.isAxiosError = true;
      err.response = { status };
      return err;
    }

    beforeEach(() => {
      // Make the mocked axios.isAxiosError honour our flagged errors so
      // executeWithRetry's status-based fail-fast branch is exercised.
      mockAxios.isAxiosError = ((e: unknown): e is { response?: { status?: number } } =>
        typeof e === 'object' &&
        e !== null &&
        (e as { isAxiosError?: boolean }).isAxiosError === true) as typeof axios.isAxiosError;
    });

    it('does NOT retry on 400 Bad Request', async () => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
        retryAttempts: 3,
        retryDelay: 10,
      });

      mockAxiosInstance.get.mockRejectedValue(build4xxError(400));

      await expect(client.searchActors({ query: 'x' })).rejects.toThrow('HTTP 400');
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(1);
    });

    it('does NOT retry on 404 Not Found', async () => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
        retryAttempts: 3,
        retryDelay: 10,
      });

      mockAxiosInstance.get.mockRejectedValue(build4xxError(404));

      await expect(client.searchActors({ query: 'x' })).rejects.toThrow('HTTP 404');
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(1);
    });

    it('does NOT retry on 401 Unauthorized', async () => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
        retryAttempts: 3,
        retryDelay: 10,
      });

      mockAxiosInstance.get.mockRejectedValue(build4xxError(401));

      await expect(client.searchActors({ query: 'x' })).rejects.toThrow('HTTP 401');
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(1);
    });

    it('DOES retry on 429 Too Many Requests (documented exception)', async () => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
        retryAttempts: 2,
        retryDelay: 10,
      });

      mockAxiosInstance.get
        .mockRejectedValueOnce(build4xxError(429))
        .mockRejectedValueOnce(build4xxError(429))
        .mockResolvedValueOnce({ data: { success: true, data: [], total: 0 } });

      const result = await client.searchActors({ query: 'x' });
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(3);
      expect(result.actors).toEqual([]);
    });

    it('DOES retry on 500 Internal Server Error', async () => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
        retryAttempts: 1,
        retryDelay: 10,
      });

      mockAxiosInstance.get
        .mockRejectedValueOnce(build4xxError(500))
        .mockResolvedValueOnce({ data: { success: true, data: [], total: 0 } });

      const result = await client.searchActors({ query: 'x' });
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(2);
      expect(result.actors).toEqual([]);
    });

    it('DOES retry on 503 Service Unavailable', async () => {
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
        retryAttempts: 1,
        retryDelay: 10,
      });

      mockAxiosInstance.get
        .mockRejectedValueOnce(build4xxError(503))
        .mockResolvedValueOnce({ data: { success: true, data: [], total: 0 } });

      await client.searchActors({ query: 'x' });
      expect(mockAxiosInstance.get).toHaveBeenCalledTimes(2);
    });

    it('uses exponential backoff (baseDelay * 2^(attempt-1), within jitter)', async () => {
      const baseDelay = 100;
      client = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
        retryAttempts: 3,
        retryDelay: baseDelay,
      });

      // Fail twice, succeed third — produces two backoff waits.
      mockAxiosInstance.get
        .mockRejectedValueOnce(new Error('transient'))
        .mockRejectedValueOnce(new Error('transient'))
        .mockResolvedValueOnce({ data: { success: true, data: [], total: 0 } });

      const start = Date.now();
      await client.searchActors({ query: 'x' });
      const elapsed = Date.now() - start;

      // Expected minimum delay: 100ms (attempt 1) + 200ms (attempt 2) = 300ms.
      // Allow generous upper bound for jitter + scheduler noise.
      expect(elapsed).toBeGreaterThanOrEqual(290);
      expect(elapsed).toBeLessThan(600);
    });
  });

  describe('worldData mode (no apiKey)', () => {
    it('should return empty results when no worldData', async () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });

      const actors = await client.searchActors({ query: 'test' });
      expect(actors.actors).toEqual([]);
      expect(actors.total).toBe(0);

      const items = await client.searchItems({ query: 'test' });
      expect(items.items).toEqual([]);
    });

    it('should return default world info when no worldData', async () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      const info = await client.getWorldInfo();
      expect(info.id).toBe('unknown');
      expect(info.title).toBe('Not connected');
    });

    it('should require credentials for connect in Socket.IO mode', async () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      await expect(client.connect()).rejects.toThrow('Socket.IO mode requires');
    });

    it('should return null combat state when no worldData', () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      expect(client.getCombatState()).toBeNull();
    });

    it('should return empty chat messages when no worldData', () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      expect(client.getChatMessages()).toEqual([]);
    });

    it('should return empty users when no worldData', () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      const { users, activeUsers } = client.getUsers();
      expect(users).toEqual([]);
      expect(activeUsers).toEqual([]);
    });

    it('should return empty journals when no worldData', () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      expect(client.getJournals()).toEqual([]);
    });

    it('should return empty world search when no worldData', () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      const results = client.searchWorld('test');
      expect(results.actors).toEqual([]);
      expect(results.items).toEqual([]);
    });

    it('should return empty summary when no worldData', () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      expect(client.getWorldSummary()).toEqual({});
    });
  });

  describe('dice rolling', () => {
    beforeEach(() => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
    });

    it('should validate dice formula', async () => {
      await expect(client.rollDice('')).rejects.toThrow('Invalid dice formula');
      await expect(client.rollDice('DROP TABLE')).rejects.toThrow('Invalid dice formula');
    });

    it('should perform fallback dice roll', async () => {
      const result = await client.rollDice('1d20+5', 'Attack roll');
      expect(result.formula).toBe('1d20+5');
      expect(result.total).toBeGreaterThanOrEqual(6);
      expect(result.total).toBeLessThanOrEqual(25);
      expect(result.reason).toBe('Attack roll');
      expect(result.timestamp).toBeDefined();
    });

    it('should perform fallback roll for multiple dice', async () => {
      const result = await client.rollDice('3d6');
      expect(result.formula).toBe('3d6');
      expect(result.total).toBeGreaterThanOrEqual(3);
      expect(result.total).toBeLessThanOrEqual(18);
    });

    /**
     * Issue #219 — the old parser only captured a modifier glued directly to a
     * dice term, so every formula below returned a plausible-but-wrong total
     * with the unparsed part silently dropped. RNG is pinned so the totals are
     * exact rather than ranges.
     */
    describe('formulas that used to be silently mis-totalled (#219)', () => {
      beforeEach(() => {
        // Math.floor(0.5 * sides) + 1 — the middle-ish face of every die.
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
      });

      afterEach(() => {
        vi.restoreAllMocks();
      });

      it.each([
        { formula: '1d20+5', total: 16, breakdown: '1d20: [11] + 5 = 16' },
        { formula: '1d20 + 5', total: 16, breakdown: '1d20: [11] + 5 = 16' },
        { formula: '1d20+5+3', total: 19, breakdown: '1d20: [11] + 5 + 3 = 19' },
        { formula: 'd20', total: 11, breakdown: '1d20: [11] = 11' },
        { formula: '2d6+1d4', total: 11, breakdown: '2d6: [4, 4] + 1d4: [3] = 11' },
        { formula: '2d6 - 1', total: 7, breakdown: '2d6: [4, 4] - 1 = 7' },
      ])('rolls $formula for exactly $total', async ({ formula, total, breakdown }) => {
        const result = await client.rollDice(formula);
        expect(result.total).toBe(total);
        expect(result.breakdown).toBe(breakdown);
        // The rendered breakdown must agree with the total it claims.
        expect(result.breakdown.endsWith(` = ${result.total}`)).toBe(true);
      });

      /**
       * The message has to name the problem, not just the formula: `roll_dice`
       * advertises `4d6kh3` and `1d20r1` by name as notation that "is rejected
       * with an error naming the problem". A generic `Invalid dice formula:
       * 4d6kh3` does not tell the caller which character was not understood.
       */
      it.each([
        { formula: '(1d20+5)', match: /parenthes/i },
        { formula: '(1d20+5)*2', match: /parenthes/i },
        { formula: '4d6kh3', match: /unexpected "k" at position 3/ },
        { formula: '1d20r1', match: /unexpected "r" at position 4/ },
        { formula: '1d20*2', match: /unexpected "\*" at position 4/ },
        { formula: '1d20+STR', match: /unexpected "S" at position 5/ },
        { formula: '1d20+', match: /ends with/i },
        { formula: '1d20 5', match: /unexpected/i },
        { formula: '1d0', match: /at least 1 side/i },
      ])('rejects $formula instead of dropping part of it', async ({ formula, match }) => {
        await expect(client.rollDice(formula)).rejects.toThrow(match);
      });
    });

    /**
     * The transports do not accept the same grammar, and that is deliberate.
     * REST hands the formula to FoundryVTT's own `Roll` engine, which
     * understands more than the local fallback parser does; capping REST at
     * the fallback's grammar would drop a capability #219 never asked to lose.
     * Both transports still refuse anything outside the dice alphabet.
     */
    describe('per-transport formula grammar', () => {
      function restClient() {
        return new FoundryClient({
          baseUrl: 'http://localhost:30000',
          apiKey: 'test-api-key',
        });
      }

      it('lets a parenthesised formula through to FoundryVTT over REST', async () => {
        mockAxiosInstance.post.mockResolvedValue({
          data: {
            success: true,
            data: { total: 21, breakdown: [{ dice: '1d20', results: [16], total: 16 }] },
          },
        });

        const result = await restClient().rollDice('(1d20+5)', 'Attack');

        expect(mockAxiosInstance.post).toHaveBeenCalledWith('/api/dice/roll', {
          formula: '(1d20+5)',
          reason: 'Attack',
        });
        expect(result.total).toBe(21);
      });

      /**
       * The REST body is external input. A 200 that carries no numeric `total`
       * must not become a `DiceRoll` whose `total` is `undefined` while the
       * type promises `number` — `roll_dice` would render that to the caller.
       * A malformed body is treated like any other REST failure: fall through
       * to the local roller, which produces a real total.
       */
      it('falls back to the local roller when the REST body has no numeric total', async () => {
        mockAxiosInstance.post.mockResolvedValue({
          data: { error: 'something went sideways' },
        });

        const result = await restClient().rollDice('1d20+5');

        expect(mockAxiosInstance.post).toHaveBeenCalled();
        expect(typeof result.total).toBe('number');
        expect(Number.isNaN(result.total)).toBe(false);
        expect(result.total).toBeGreaterThanOrEqual(6);
        expect(result.total).toBeLessThanOrEqual(25);
      });

      /**
       * REST accepts a wider grammar, but when it does refuse the message has
       * to be as specific as the local path's: `roll_dice` promises `4d6kh3`
       * and `1d20r1` are "rejected with an error naming the problem", and that
       * promise is not scoped to a transport. A bare `Invalid dice formula:
       * 4d6kh3` names nothing.
       */
      it('names the offending character when REST refuses notation outside the dice alphabet', async () => {
        const rest = restClient();
        await expect(rest.rollDice('4d6kh3')).rejects.toThrow(/unexpected "k" at position 3/);
        await expect(rest.rollDice('1d20r1')).rejects.toThrow(/unexpected "r" at position 4/);
        await expect(rest.rollDice('1d20*2')).rejects.toThrow(/unexpected "\*" at position 4/);
        await expect(rest.rollDice('1d20+STR')).rejects.toThrow(/unexpected "S" at position 5/);
        await expect(rest.rollDice('')).rejects.toThrow(/the formula is empty/);
        await expect(rest.rollDice('1d20'.repeat(30))).rejects.toThrow(/Invalid dice formula/);
        expect(mockAxiosInstance.post).not.toHaveBeenCalled();
      });

      it('does not blame parentheses, which REST supports, for an unrelated bad character', async () => {
        // Delegating to the local parser here would report the parentheses —
        // the wrong problem, since FoundryVTT evaluates those fine.
        const rest = restClient();
        await expect(rest.rollDice('(1d20+5)*2')).rejects.toThrow(/unexpected "\*" at position 8/);
        await expect(rest.rollDice('(1d20+5)*2')).rejects.not.toThrow(
          /parentheses are not supported/i,
        );
        expect(mockAxiosInstance.post).not.toHaveBeenCalled();
      });

      it('rejects a parenthesised formula on the local path — nothing there can roll it', async () => {
        await expect(client.rollDice('(1d20+5)')).rejects.toThrow(/parenthes/i);
      });

      it('reports the parse error when REST is unreachable and the fallback cannot roll it', async () => {
        mockAxiosInstance.post.mockRejectedValue(new Error('ECONNREFUSED'));

        await expect(restClient().rollDice('(1d20+5)')).rejects.toThrow(/parenthes/i);
      });
    });

    /**
     * Issue #254 — a REST failure used to fall through to the local roller in
     * silence: nothing at warn level, and a result indistinguishable from a
     * server roll. The fallback stays; it just has to be visible.
     */
    describe('where the roll was made (#254)', () => {
      const API_KEY = 'secret-api-key-254';

      function restClient() {
        return new FoundryClient({ baseUrl: 'http://localhost:30000', apiKey: API_KEY });
      }

      it('marks a roll FoundryVTT evaluated as source "server" and warns about nothing', async () => {
        mockAxiosInstance.post.mockResolvedValue({
          data: {
            success: true,
            data: { total: 21, breakdown: [{ dice: '1d20', results: [16], total: 16 }] },
          },
        });

        const result = await restClient().rollDice('1d20+5');

        expect(result.source).toBe('server');
        expect(result.total).toBe(21);
        expect(logger.warn).not.toHaveBeenCalled();
      });

      it('warns with the HTTP status and marks the result "local" when the REST call is rejected', async () => {
        mockAxiosInstance.post.mockRejectedValue(
          Object.assign(new Error('Request failed with status code 503'), {
            isAxiosError: true,
            code: 'ERR_BAD_RESPONSE',
            response: { status: 503, data: 'Service Unavailable' },
            config: { headers: { 'x-api-key': API_KEY } },
          }),
        );

        const result = await restClient().rollDice('1d20+5');

        expect(result.source).toBe('local');
        expect(result.total).toBeGreaterThanOrEqual(6);
        expect(result.total).toBeLessThanOrEqual(25);
        expect(logger.warn).toHaveBeenCalledTimes(1);
        const [message, meta] = vi.mocked(logger.warn).mock.calls[0] ?? [];
        expect(String(message)).toMatch(/REST dice roll failed/i);
        expect(meta).toMatchObject({ status: 503, code: 'ERR_BAD_RESPONSE' });
        // The request config carries the API key header; it must not be logged.
        expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain(API_KEY);
      });

      it('warns with the error code when the REST server cannot be reached', async () => {
        mockAxiosInstance.post.mockRejectedValue(
          Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:30000'), {
            isAxiosError: true,
            code: 'ECONNREFUSED',
          }),
        );

        const result = await restClient().rollDice('3d6');

        expect(result.source).toBe('local');
        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(vi.mocked(logger.warn).mock.calls[0]?.[1]).toMatchObject({ code: 'ECONNREFUSED' });
      });

      it('warns and marks the result "local" when the REST body fails validation', async () => {
        mockAxiosInstance.post.mockResolvedValue({ status: 200, data: { error: 'nope' } });

        const result = await restClient().rollDice('1d20');

        expect(result.source).toBe('local');
        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(vi.mocked(logger.warn).mock.calls[0]?.[1]).toMatchObject({
          reason: expect.stringMatching(/schema|body/i),
        });
      });

      it('marks a Socket.IO / no-API-key roll as source "local" — nothing remote evaluates it', async () => {
        const result = await new FoundryClient({ baseUrl: 'http://localhost:30000' }).rollDice(
          '1d20',
        );

        expect(result.source).toBe('local');
        expect(mockAxiosInstance.post).not.toHaveBeenCalled();
        // Rolling locally is the normal path here, not a failure worth a warning.
        expect(logger.warn).not.toHaveBeenCalled();
      });
    });
  });

  describe('disconnect', () => {
    it('should reset state on disconnect', async () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      await client.disconnect();
      expect(client.isConnected()).toBe(false);
      expect(client.hasWorldData()).toBe(false);
    });
  });

  describe('refreshWorldData listener cleanup', () => {
    /**
     * Builds a minimal mock socket that records `once`/`off`/`emit` calls and
     * lets the test trigger the registered 'world' handler manually.
     */
    function buildMockSocket() {
      const listeners = new Map<string, (...args: unknown[]) => void>();
      const socket = {
        connected: true,
        once: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
          listeners.set(event, handler);
          return socket;
        }),
        off: vi.fn((event: string, _handler: (...args: unknown[]) => void) => {
          listeners.delete(event);
          return socket;
        }),
        emit: vi.fn(),
        disconnect: vi.fn(),
      };
      return { socket, listeners };
    }

    it('removes the world listener on the success path', async () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000', timeout: 50 });
      const { socket, listeners } = buildMockSocket();
      // Inject the mock socket — bypasses the real Socket.IO connect path.
      (client as unknown as { socket: typeof socket }).socket = socket;

      const refresh = client.refreshWorldData();

      // Trigger the 'world' event handler with a minimal valid WorldData payload.
      const handler = listeners.get('world');
      expect(handler).toBeDefined();
      handler?.({
        userId: 'test-user',
        actors: [],
        scenes: [],
        items: [],
        journal: [],
        messages: [],
        combats: [],
        users: [],
        activeUsers: [],
        macros: [],
        playlists: [],
        tables: [],
        folders: [],
      });

      await refresh;

      expect(socket.once).toHaveBeenCalledWith('world', expect.any(Function));
      const registeredHandler = socket.once.mock.calls[0]?.[1];
      expect(socket.off).toHaveBeenCalledWith('world', registeredHandler);
      expect(listeners.has('world')).toBe(false);
    });

    it('removes the world listener on the timeout path', async () => {
      // Short timeout so the test runs fast; never trigger the 'world' event.
      client = new FoundryClient({ baseUrl: 'http://localhost:30000', timeout: 25 });
      const { socket, listeners } = buildMockSocket();
      (client as unknown as { socket: typeof socket }).socket = socket;

      await expect(client.refreshWorldData()).rejects.toThrow('Refresh timeout');

      expect(socket.once).toHaveBeenCalledWith('world', expect.any(Function));
      const registeredHandler = socket.once.mock.calls[0]?.[1];
      expect(socket.off).toHaveBeenCalledWith('world', registeredHandler);
      expect(listeners.has('world')).toBe(false);
    });
  });

  /**
   * Issue #217 — liveness must come from the socket, not a latched flag.
   *
   * `_isConnected` used to be cleared only by an explicit `disconnect()`, so a
   * socket that dropped on its own (server restart, network loss) still read as
   * connected and `get_health_status` still printed "✅ Connected".
   */
  describe('socket liveness (#217) and live presence (#218)', () => {
    /** Mock socket that records listeners and lets the test fire them. */
    function buildHandshakeSocket(worldData: Record<string, unknown>) {
      const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
      const socket = {
        connected: true,
        on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
          const existing = listeners.get(event) ?? [];
          existing.push(handler);
          listeners.set(event, existing);
          return socket;
        }),
        once: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
          const existing = listeners.get(event) ?? [];
          existing.push(handler);
          listeners.set(event, existing);
          return socket;
        }),
        off: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
          const remaining = (listeners.get(event) ?? []).filter((h) => h !== handler);
          listeners.set(event, remaining);
          return socket;
        }),
        emit: vi.fn((event: string, ack?: (payload: unknown) => void) => {
          if (event === 'world' && typeof ack === 'function') {
            ack(worldData);
          }
          return socket;
        }),
        disconnect: vi.fn(() => {
          socket.connected = false;
          return socket;
        }),
      };
      const fire = (event: string, ...args: unknown[]) => {
        for (const handler of [...(listeners.get(event) ?? [])]) {
          handler(...args);
        }
      };
      return { socket, listeners, fire };
    }

    const WORLD_DATA = {
      userId: 'test-user-id',
      world: { id: 'w', title: 'Test World' },
      system: { id: 'dnd5e', version: '3.3.1' },
      release: { version: '12.331' },
      actors: [],
      scenes: [],
      items: [],
      journal: [],
      messages: [],
      combats: [],
      users: [
        { _id: 'user-aaaaaaaaaaaaaa', name: 'GM', role: 4 },
        { _id: 'user-bbbbbbbbbbbbbb', name: 'Player', role: 1 },
      ],
      activeUsers: ['user-aaaaaaaaaaaaaa'],
      settings: [],
      macros: [],
      playlists: [],
      tables: [],
      folders: [],
    };

    async function connectWithMockSocket(
      existing?: FoundryClient,
      worldData?: Record<string, unknown>,
    ) {
      const { io } = await import('socket.io-client');
      const { authenticateFoundry } = await import('../auth.js');
      // afterEach's resetAllMocks() clears the module-factory resolved value.
      vi.mocked(authenticateFoundry).mockResolvedValue({
        session: 'test-session',
        userId: 'test-user-id',
      });
      const harness = buildHandshakeSocket(structuredClone(worldData ?? WORLD_DATA));
      vi.mocked(io).mockReturnValue(harness.socket as never);

      const connected =
        existing ??
        new FoundryClient({
          baseUrl: 'http://localhost:30000',
          username: 'gm',
          password: 'secret',
        });

      const connecting = connected.connect();
      // connect() awaits authentication before attaching the handshake
      // listeners, so wait for the 'session' listener before firing it.
      await vi.waitFor(() => expect(harness.listeners.get('session')?.length).toBe(1));
      harness.fire('session', { userId: 'test-user-id' });
      await connecting;

      return { client: connected, ...harness };
    }

    it('reports connected after a successful handshake', async () => {
      const { client: connected } = await connectWithMockSocket();
      expect(connected.isConnected()).toBe(true);
    });

    it('searchWorld returns a content match from a loaded snapshot', async () => {
      const journal = {
        _id: 'journal1',
        name: 'Campaign Timeline',
        pages: [
          {
            _id: 'page1',
            name: 'Chapter One',
            type: 'text',
            text: { content: '<p>Ask about the <strong>silver key</strong>.</p>', format: 1 },
          },
        ],
      };
      const { client: connected } = await connectWithMockSocket(undefined, {
        ...WORLD_DATA,
        journal: [journal],
      });
      expect(connected.hasWorldData()).toBe(true);
      const snapshot = structuredClone(connected.getWorldData());

      const result = connected.searchWorld('SILVER KEY');

      expect(result.journals).toEqual([journal]);
      expect(result.actors).toEqual([]);
      expect(result.items).toEqual([]);
      expect(result.scenes).toEqual([]);
      expect(result.matchDetails.journals.journal1).toEqual({
        field: 'pages[0].text.content',
        excerpt: 'Ask about the silver key.',
      });
      expect(connected.getWorldData()).toEqual(snapshot);
      await connected.disconnect();
    });

    it('maps a null HP maximum to an absent max, not 0 (#289)', async () => {
      const wounded = {
        _id: 'actor0000000000a',
        name: 'Wounded',
        type: 'character',
        system: { attributes: { hp: { value: 20, max: null } } },
      };
      const { client: connected } = await connectWithMockSocket(
        undefined,
        structuredClone({ ...WORLD_DATA, actors: [wounded] }),
      );

      const actor = await connected.getActor('actor0000000000a');

      expect(actor.hp?.value).toBe(20);
      expect(actor.hp?.max).toBeUndefined();
    });

    describe('dnd5e source data without derived values (#308)', () => {
      /**
       * A character as the `world` payload carries it under dnd5e 6.x: source
       * data only. `details.level`, ability `mod`, `attributes.ac.value` and
       * `attributes.prof` are computed client-side in `prepareData` and absent.
       */
      function sourceCharacter(overrides: Record<string, unknown> = {}) {
        return {
          _id: 'actor0000000000c',
          name: 'Source Paladin',
          type: 'character',
          system: {
            details: { level: null },
            abilities: {
              str: { value: 18 },
              dex: { value: 11 },
              con: { value: 14 },
              int: { value: 9 },
              wis: { value: 10 },
              cha: { value: 1 },
            },
            attributes: {
              ac: { flat: 16, calc: 'default', formula: '' },
              hp: { value: 51, max: null, temp: 0 },
            },
          },
          items: [
            { _id: 'class000000000p1', name: 'Paladin', type: 'class', system: { levels: 7 } },
            { _id: 'class000000000w1', name: 'Warlock', type: 'class', system: { levels: 3 } },
            { _id: 'weapon0000000001', name: 'Longsword', type: 'weapon', system: {} },
          ],
          ...overrides,
        };
      }

      async function mapActor(raw: Record<string, unknown>) {
        const { client: connected } = await connectWithMockSocket(
          undefined,
          structuredClone({ ...WORLD_DATA, actors: [raw] }),
        );
        return connected.getActor(String(raw._id));
      }

      it('computes ability modifiers from the score when mod is absent', async () => {
        const actor = await mapActor(sourceCharacter());

        expect(actor.abilities).toEqual({
          str: { value: 18, mod: 4 },
          dex: { value: 11, mod: 0 },
          con: { value: 14, mod: 2 },
          int: { value: 9, mod: -1 },
          wis: { value: 10, mod: 0 },
          cha: { value: 1, mod: -5 },
        });
      });

      it('keeps a source-provided ability mod', async () => {
        const raw = sourceCharacter();
        raw.system.abilities.str = { value: 18, mod: 7 } as { value: number };

        const actor = await mapActor(raw);

        expect(actor.abilities?.str).toEqual({ value: 18, mod: 7 });
      });

      it('sums class levels across multiclass items and derives the proficiency bonus', async () => {
        const actor = await mapActor(sourceCharacter());

        expect(actor.level).toBe(10);
        expect(actor.attributes).toEqual({ prof: 4 });
      });

      it('keeps a source-provided details.level and does not compute proficiency', async () => {
        const raw = sourceCharacter();
        raw.system.details = { level: 5 } as { level: null };

        const actor = await mapActor(raw);

        expect(actor.level).toBe(5);
        expect(actor.attributes).toBeUndefined();
      });

      it('shows a flat AC, which dnd5e uses as-is', async () => {
        const raw = sourceCharacter();
        raw.system.attributes.ac = { flat: 17, calc: 'flat', formula: '' };

        const actor = await mapActor(raw);

        expect(actor.ac).toEqual({ value: 17 });
        expect(actor.derivedUnavailable).not.toContain('ac');
      });

      it('marks a non-flat AC unavailable instead of using the stored flat value', async () => {
        const actor = await mapActor(sourceCharacter());

        expect(actor.ac).toBeUndefined();
        expect(actor.derivedUnavailable).toContain('ac');
      });

      it('marks a null HP maximum unavailable', async () => {
        const actor = await mapActor(sourceCharacter());

        expect(actor.hp).toEqual({ value: 51, temp: 0 });
        expect(actor.derivedUnavailable).toContain('hpMax');
      });

      it('leaves derivedUnavailable unset when every displayed value is present', async () => {
        const raw = sourceCharacter();
        raw.system.attributes = {
          ac: { value: 15, flat: null, calc: 'default', formula: '' },
          hp: { value: 51, max: 79, temp: 0 },
        } as typeof raw.system.attributes;

        const actor = await mapActor(raw);

        expect(actor.ac).toEqual({ value: 15 });
        expect(actor.hp?.max).toBe(79);
        expect(actor.derivedUnavailable).toBeUndefined();
      });

      it('omits an ability with no score instead of reporting 10 (#311)', async () => {
        const raw = sourceCharacter();
        raw.system.abilities.str = { value: null } as unknown as { value: number };

        const actor = await mapActor(raw);

        expect(actor.abilities).not.toHaveProperty('str');
        expect(actor.abilities?.dex).toEqual({ value: 11, mod: 0 });
      });

      it('reports level 0 for a dnd5e character without class items (#339)', async () => {
        const classless = { items: [], _stats: { systemId: 'dnd5e' } };

        expect((await mapActor(sourceCharacter(classless))).level).toBe(0);
        const otherSystem = { ...classless, _stats: { systemId: 'pf2e' } };
        expect((await mapActor(sourceCharacter(otherSystem))).level).toBeUndefined();
      });

      it.each([
        [0.125, 2],
        [1, 2],
        [4, 2],
        [5, 3],
        [17, 6],
        [30, 9],
      ])('derives the proficiency bonus of a CR %d NPC as %i', async (cr, prof) => {
        const actor = await mapActor({
          _id: 'actor0000000000n',
          name: 'NPC',
          type: 'npc',
          system: { details: { cr } },
          items: [],
        });

        expect(actor.cr).toBe(cr);
        expect(actor.attributes).toEqual({ prof });
      });

      it('keeps a source-provided proficiency bonus of an NPC', async () => {
        const actor = await mapActor({
          _id: 'actor0000000000n',
          name: 'NPC',
          type: 'npc',
          system: { details: { cr: 1 }, attributes: { prof: 5 } },
        });

        expect(actor.attributes).toEqual({ prof: 5 });
      });

      it('reports CR, not a level, for an NPC', async () => {
        const npc = {
          _id: 'actor0000000000n',
          name: 'Source Ogre',
          type: 'npc',
          system: {
            details: { cr: 2 },
            abilities: { str: { value: 19 }, int: { value: 5 } },
            attributes: { hp: { value: 59, max: 59 } },
          },
          items: [],
        };

        const actor = await mapActor(npc);

        expect(actor.level).toBeUndefined();
        expect(actor.cr).toBe(2);
        expect(actor.hp).toEqual({ value: 59, max: 59 });
        expect(actor.abilities).toEqual({
          str: { value: 19, mod: 4 },
          int: { value: 5, mod: -3 },
        });
        expect(actor.derivedUnavailable).toBeUndefined();
      });
    });

    it('handshakes with the session cookie and the default socket path (#206, #231)', async () => {
      const { io } = await import('socket.io-client');
      await connectWithMockSocket();

      expect(vi.mocked(io)).toHaveBeenCalledWith(
        'http://localhost:30000',
        expect.objectContaining({
          path: '/socket.io/',
          extraHeaders: { Cookie: 'session=test-session' },
          query: { session: 'test-session' },
        }),
      );
    });

    it('connects to the origin with the configured socketPath behind a routePrefix (#231)', async () => {
      const { io } = await import('socket.io-client');
      const { authenticateFoundry } = await import('../auth.js');
      const prefixed = new FoundryClient({
        baseUrl: 'https://host.example/foundry',
        username: 'gm',
        password: 'secret',
        socketPath: '/foundry/socket.io/',
      });

      await connectWithMockSocket(prefixed);

      // The URL pathname would be read as a namespace, so io() gets the origin.
      expect(vi.mocked(io)).toHaveBeenCalledWith(
        'https://host.example',
        expect.objectContaining({ path: '/foundry/socket.io/' }),
      );
      // /join stays on the prefixed baseUrl; the socket path rides along.
      expect(vi.mocked(authenticateFoundry)).toHaveBeenCalledWith(
        'https://host.example/foundry',
        'gm',
        'secret',
        '/foundry/socket.io/',
      );
    });

    it('reports disconnected once the socket drops without disconnect()', async () => {
      const { client: connected, socket, fire } = await connectWithMockSocket();

      // Simulate the server going away: Socket.IO flips `connected` and emits
      // 'disconnect'. `disconnect()` is deliberately NOT called.
      socket.connected = false;
      fire('disconnect', 'transport close');

      expect(connected.isConnected()).toBe(false);
    });

    it('reports disconnected on a silent drop even without a disconnect event', async () => {
      const { client: connected, socket } = await connectWithMockSocket();
      socket.connected = false;
      expect(connected.isConnected()).toBe(false);
    });

    it('get_health_status reports the dropped socket', async () => {
      const { handleGetHealthStatus } = await import('../../tools/handlers/diagnostics.js');
      const { client: connected, socket, fire } = await connectWithMockSocket();
      const diagnosticsClient = {
        getSystemHealth: vi.fn().mockRejectedValue(new Error('no REST module')),
      };

      const before = await handleGetHealthStatus(
        {},
        connected,
        diagnosticsClient as unknown as Parameters<typeof handleGetHealthStatus>[2],
      );
      expect((before.content[0] as { text: string }).text).toContain('✅ Connected');

      socket.connected = false;
      fire('disconnect', 'transport close');

      const after = await handleGetHealthStatus(
        {},
        connected,
        diagnosticsClient as unknown as Parameters<typeof handleGetHealthStatus>[2],
      );
      expect((after.content[0] as { text: string }).text).toContain('❌ Disconnected');
    });

    it('marks the cached world data stale after a drop, but keeps serving it', async () => {
      const { client: connected, socket, fire } = await connectWithMockSocket();
      expect(connected.isWorldDataStale()).toBe(false);

      socket.connected = false;
      fire('disconnect', 'transport close');

      expect(connected.isWorldDataStale()).toBe(true);
      // The snapshot is retained — a stale answer beats no answer.
      expect(connected.hasWorldData()).toBe(true);
      expect(connected.getUsers().users).toHaveLength(2);
    });

    /**
     * socket.io-client reconnects with `reconnection: true` by default and
     * `sessionSocketOptions` does not turn it off, so after a transient drop
     * the manager brings the SAME socket back up and re-emits 'connect'.
     * Liveness has to follow it back up, not latch off for the rest of the
     * process while broadcasts and writes are working again.
     */
    it('reports connected again when the socket auto-reconnects', async () => {
      const { client: connected, socket, fire } = await connectWithMockSocket();

      socket.connected = false;
      fire('disconnect', 'transport close');
      expect(connected.isConnected()).toBe(false);

      // What socket.io does on an automatic reconnect of the same instance.
      socket.connected = true;
      fire('connect');

      expect(connected.isConnected()).toBe(true);
      // The gap was not replayed: broadcasts missed while the socket was down
      // are gone, so the cache stays flagged until an explicit refresh.
      expect(connected.isWorldDataStale()).toBe(true);
    });

    /**
     * And the flag has to reach a human. A reconnected client that reports
     * "✅ Connected" while serving a cache that missed every broadcast from the
     * outage is the sharper version of #217's second impact bullet.
     */
    it('get_health_status marks the cache stale after a drop and a reconnect', async () => {
      const { handleGetHealthStatus } = await import('../../tools/handlers/diagnostics.js');
      const { client: connected, socket, fire } = await connectWithMockSocket();
      const diagnosticsClient = {
        getSystemHealth: vi.fn().mockRejectedValue(new Error('no REST module')),
      } as unknown as Parameters<typeof handleGetHealthStatus>[2];

      const before = await handleGetHealthStatus({}, connected, diagnosticsClient);
      expect((before.content[0] as { text: string }).text).not.toMatch(/stale/i);

      socket.connected = false;
      fire('disconnect', 'transport close');
      socket.connected = true;
      fire('connect');

      const after = (await handleGetHealthStatus({}, connected, diagnosticsClient)).content[0] as {
        text: string;
      };

      expect(after.text).toContain('✅ Connected');
      expect(after.text).toMatch(/stale/i);
      expect(after.text).toContain('refresh_world_data');
    });

    it('removes the persistent connect listener on explicit disconnect()', async () => {
      const { client: connected, socket, listeners } = await connectWithMockSocket();

      const registered = socket.on.mock.calls
        .filter(([event]) => event === 'connect')
        .map(([, handler]) => handler);
      expect(registered).toHaveLength(1);

      await connected.disconnect();

      expect(socket.off).toHaveBeenCalledWith('connect', registered[0]);
      expect(listeners.get('connect') ?? []).toHaveLength(0);
    });

    /**
     * `DiagnosticsClient.testAuthentication()` calls `connect()` on a client
     * that is already connected. The superseded socket used to keep the same
     * bound 'disconnect' handler, so when it closed it cleared liveness for the
     * live socket that had replaced it.
     */
    it('a superseded socket cannot clear liveness for its replacement', async () => {
      const first = await connectWithMockSocket();
      const second = await connectWithMockSocket(first.client);
      expect(second.socket).not.toBe(first.socket);
      expect(first.client.isConnected()).toBe(true);

      // The orphaned socket finally closes.
      first.socket.connected = false;
      first.fire('disconnect', 'transport close');

      expect(first.client.isConnected()).toBe(true);
      expect(first.client.isWorldDataStale()).toBe(false);
    });

    it('removes the persistent disconnect listener on explicit disconnect()', async () => {
      const { client: connected, socket, listeners } = await connectWithMockSocket();

      const registered = socket.on.mock.calls
        .filter(([event]) => event === 'disconnect')
        .map(([, handler]) => handler);
      expect(registered).toHaveLength(1);

      await connected.disconnect();

      expect(socket.off).toHaveBeenCalledWith('disconnect', registered[0]);
      expect(listeners.get('disconnect') ?? []).toHaveLength(0);
    });

    /**
     * Issue #218 — presence used to be frozen at the world snapshot: nothing
     * subscribed to `userActivity`, and `modifyDocument` maps onto document
     * collections, never the top-level `activeUsers` field.
     */
    it('applies a userActivity login to the cache and to get_users', async () => {
      const { handleGetUsers } = await import('../../tools/handlers/users.js');
      const { client: connected, fire } = await connectWithMockSocket();

      expect(connected.getUsers().activeUsers).toEqual(['user-aaaaaaaaaaaaaa']);
      const before = await handleGetUsers({}, connected);
      expect((before.content[0] as { text: string }).text).toContain('(1/2 online)');

      fire('userActivity', 'user-bbbbbbbbbbbbbb', { active: true });

      expect(connected.getUsers().activeUsers).toEqual([
        'user-aaaaaaaaaaaaaa',
        'user-bbbbbbbbbbbbbb',
      ]);
      const after = await handleGetUsers({}, connected);
      const text = (after.content[0] as { text: string }).text;
      expect(text).toContain('(2/2 online)');
      expect(text).toContain('**Player** (Player) — Online');
    });

    it('applies a userActivity logout to the cache and to get_users', async () => {
      const { handleGetUsers } = await import('../../tools/handlers/users.js');
      const { client: connected, fire } = await connectWithMockSocket();

      fire('userActivity', 'user-aaaaaaaaaaaaaa', { active: false });

      expect(connected.getUsers().activeUsers).toEqual([]);
      const after = await handleGetUsers({}, connected);
      const text = (after.content[0] as { text: string }).text;
      expect(text).toContain('(0/2 online)');
      expect(text).toContain('**GM** (Game Master) — Offline');
    });

    it('ignores a malformed userActivity payload rather than corrupting the cache', async () => {
      const { client: connected, fire } = await connectWithMockSocket();

      fire('userActivity', 42, { active: false });
      fire('userActivity', 'user-bbbbbbbbbbbbbb', { active: 'yes' });

      expect(connected.getUsers().activeUsers).toEqual(['user-aaaaaaaaaaaaaa']);
    });

    it('removes the userActivity listener on disconnect()', async () => {
      const { client: connected, socket, listeners } = await connectWithMockSocket();

      const registered = socket.on.mock.calls
        .filter(([event]) => event === 'userActivity')
        .map(([, handler]) => handler);
      expect(registered).toHaveLength(1);

      await connected.disconnect();

      expect(socket.off).toHaveBeenCalledWith('userActivity', registered[0]);
      expect(listeners.get('userActivity') ?? []).toHaveLength(0);
    });

    /**
     * REST mode has no socket to consult, so the socket clause must not apply
     * to it. Its own liveness signal — the last observed request outcome — is
     * covered in "liveness after the connect probe" above.
     */
    it('does not require a socket in REST API mode', async () => {
      const restClient = new FoundryClient({
        baseUrl: 'http://localhost:30000',
        apiKey: 'test-api-key',
      });
      mockAxiosInstance.get.mockResolvedValue({ status: 200, data: { success: true, data: {} } });

      await restClient.connect();
      expect(restClient.isConnected()).toBe(true);
    });
  });

  describe('searchWorld', () => {
    it('delegates to the world search and returns empty results without a snapshot', () => {
      client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
      const results = client.searchWorld('silver key');
      expect(results.actors).toEqual([]);
      expect(results.journals).toEqual([]);
      expect(results.matchDetails.actors).toEqual({});
    });
  });
});
