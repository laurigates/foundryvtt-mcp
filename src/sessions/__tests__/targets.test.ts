import { afterEach, describe, expect, it, vi } from 'vitest';
import { config, resetConfig } from '../../config/index.js';
import { FoundryClient } from '../../foundry/client.js';
import { getAvailableResources, getAvailableTools } from '../../tools/index.js';
import { TargetSessions } from '../targets.js';

const north = {
  id: 'north',
  expectedWorldId: 'n',
  url: 'http://north',
  username: 'gm',
  password: 'private',
};
const southSocket = {
  ...north,
  id: 'south',
  expectedWorldId: 's',
  url: 'http://south',
  writeEnabled: true,
};
const south = {
  ...southSocket,
  restUrl: 'http://bridge',
  apiKey: 'private-key',
};
const actorId = 'a'.repeat(16);

function clientAt(clients: FoundryClient[], index: number) {
  const client = clients[index];
  if (!client) {
    throw new Error('Session did not create its client');
  }
  return client;
}

function setup(targets = [north, south]) {
  if (targets.length) {
    vi.stubEnv('FOUNDRY_TARGETS_JSON', JSON.stringify({ targets }));
  }
  const clients: FoundryClient[] = [];
  vi.spyOn(FoundryClient.prototype, 'connect').mockImplementation(async function (
    this: FoundryClient,
  ) {
    const target = targets[clients.length] ?? north;
    clients.push(this);
    if (target.id === 'lost') {
      throw new Error('private connection details');
    }
    Object.assign(this, {
      _isConnected: true,
      socket: { connected: true, off: vi.fn(), disconnect: vi.fn() },
      worldData: {
        world: { id: target.expectedWorldId, title: target.id },
        system: {},
        release: {},
        actors: [{ _id: actorId, name: target.id, type: 'npc', system: {} }],
        items: [],
        scenes: [],
      },
    });
  });
  return { sessions: new TargetSessions(config), clients };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetConfig();
});

describe('target routing over the existing availability gates', () => {
  it('keeps the legacy tool schemas, unqualified resources and single-world dispatch', async () => {
    const { sessions } = setup([]);
    expect(sessions.listTools()).toEqual(
      getAvailableTools({ transport: 'socket', writeEnabled: false }),
    );
    expect(sessions.listResources()).toEqual(getAvailableResources('socket'));
    await sessions.connect();
    expect((await sessions.readResource('foundry://actors')).contents[0]?.uri).toBe(
      'foundry://actors',
    );
    await expect(sessions.readResource('foundry://targets')).rejects.toThrow();
    await expect(sessions.callTool('search_actors', { target_id: 'invalid' })).rejects.toThrow();
    await sessions.close();
  });

  it('still fails startup when the legacy connection fails', async () => {
    const { sessions } = setup([]);
    vi.mocked(FoundryClient.prototype.connect).mockRejectedValueOnce(new Error('offline'));
    await expect(sessions.connect()).rejects.toThrow('offline');
    await sessions.close();
  });

  it('closes a connection that opens late during shutdown', async () => {
    const { sessions } = setup([north]);
    let opened!: () => void;
    vi.mocked(FoundryClient.prototype.connect).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          opened = resolve;
        }),
    );
    const disconnect = vi.spyOn(FoundryClient.prototype, 'disconnect');
    const connecting = sessions.connect();
    await sessions.close();
    opened();
    await connecting;
    expect(disconnect).toHaveBeenCalledTimes(2);
    await expect(sessions.connect()).rejects.toThrow('closed');
  });

  it('routes identical ids to independent snapshots and returns qualified resource URIs', async () => {
    const { sessions, clients } = setup([north, southSocket]);
    await sessions.connect();
    expect(clients[0]).not.toBe(clients[1]);
    for (const id of ['north', 'south']) {
      const result = await sessions.callTool('get_actor_details', { target_id: id, actorId });
      expect(result.content[0]?.text).toContain(id);
      expect(result).toMatchObject({
        _meta: { target_id: id, world_id: id === 'north' ? 'n' : 's' },
      });
      const uri = `foundry://targets/${id}/actors`;
      expect(sessions.listResources().map((r) => r.uri)).toContain(uri);
      const resource = await sessions.readResource(uri);
      expect(resource.contents[0]?.uri).toBe(uri);
      expect(JSON.parse(resource.contents[0]?.text ?? '{}').actors[0].name).toBe(id);
    }
    await expect(sessions.readResource('foundry://actors')).rejects.toThrow();
    await expect(sessions.readResource('foundry://targets/other/actors')).rejects.toThrow();
    for (const target_id of [undefined, '', 'missing', null, 2]) {
      await expect(sessions.callTool('get_actor_details', { target_id, actorId })).rejects.toThrow(
        /target_id/,
      );
    }
    await sessions.close();
  });

  it('advertises the union once and rechecks writes and bridge availability on the selected session', async () => {
    const { sessions } = setup();
    await sessions.connect();
    const tools = sessions.listTools();
    expect(new Set(tools.map((t) => t.name)).size).toBe(33);
    expect(tools).toHaveLength(33);
    for (const name of ['start_combat', 'search_compendium']) {
      expect(tools.find((t) => t.name === name)?.inputSchema).toMatchObject({
        properties: { target_id: { enum: ['south'] } },
        required: expect.arrayContaining(['target_id']),
      });
    }
    await expect(sessions.callTool('start_combat', { target_id: 'north' })).rejects.toThrow(
      /write/i,
    );
    await expect(sessions.callTool('search_compendium', { target_id: 'north' })).rejects.toThrow(
      /REST bridge/,
    );
    await expect(
      sessions.readResource('foundry://targets/north/system/diagnostics'),
    ).rejects.toThrow(/REST bridge/);
    await expect(sessions.callTool('unknown', { target_id: 'south' })).rejects.toThrow(
      /Unknown tool/,
    );
    await sessions.close();
  });

  it('allows omission only for one configured target and strips routing fields before dispatch', async () => {
    const { sessions, clients } = setup([north]);
    await sessions.connect();
    const search = vi.spyOn(clientAt(clients, 0), 'searchActors');
    await sessions.callTool('search_actors', { query: 'north' });
    await sessions.callTool('search_actors', { query: 'north', target_id: 'north' });
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls.at(-1)?.[0]).not.toHaveProperty('target_id');
    await sessions.close();
  });

  it('keeps failed sessions visible without leaking secrets or falling through to a healthy target', async () => {
    const { sessions, clients } = setup([north, { ...south, id: 'lost' }]);
    await sessions.connect();
    const status = (await sessions.readResource('foundry://targets')).contents[0]?.text ?? '';
    expect(status).not.toContain('private');
    expect(JSON.parse(status).targets).toMatchObject([
      { target_id: 'north', state: 'ready' },
      { target_id: 'lost', state: 'offline' },
    ]);
    await expect(sessions.callTool('search_actors', { target_id: 'lost' })).rejects.toThrow(
      /offline/,
    );
    expect(
      (await sessions.callTool('search_actors', { target_id: 'north' })).content[0]?.text,
    ).toContain('north');
    Object.assign(clientAt(clients, 0), { worldDataStale: true });
    await expect(sessions.readResource('foundry://targets/north/actors')).rejects.toThrow(
      /offline/,
    );
    await sessions.close();
  });

  it('attempts every disconnect and preserves failures', async () => {
    const { sessions, clients } = setup();
    await sessions.connect();
    vi.spyOn(clientAt(clients, 0), 'disconnect').mockImplementation(() => {
      throw new Error('close failed');
    });
    const closeSouth = vi.spyOn(clientAt(clients, 1), 'disconnect');
    await expect(sessions.close()).rejects.toThrow(AggregateError);
    expect(closeSouth).toHaveBeenCalledOnce();
    await expect(sessions.callTool('search_actors', { target_id: 'south' })).rejects.toThrow(
      /closed/,
    );
  });
});
