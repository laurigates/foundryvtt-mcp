import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { describe, expect, it, vi } from 'vitest';
import {
  loadNativeStdioConfiguration,
  type NativeStdioConfiguration,
  nativeStdioTargetsJson,
} from '../../tests/live/native-stdio-config.js';
import {
  expectStdioRejection,
  type NativeStdioPeer,
  verifyNativeStdio,
} from '../../tests/live/native-stdio-harness.js';
import { loadTargetConfiguration } from '../config/targets.js';

function required<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('Missing test fixture value');
  }
  return value;
}

function fixture() {
  return {
    version: 1,
    targets: ['one', 'two'].map((id) => ({
      id,
      expectedWorldId: `world-${id}`,
      integrationsEnabled: false,
      writeEnabled: id === 'two',
      provider: {
        kind: 'socketio',
        baseUrl: `http://${id}.invalid`,
        username: 'fixture',
        password: 'fixture-secret',
      },
    })),
    actors: ['one', 'two'].map((targetId) => ({
      targetId,
      actorId: 'AAAAAAAAAAAAAAAA',
      name: `Actor ${targetId}`,
      hp: 10,
      maxHp: 20,
    })),
    write: { targetId: 'two', hp: 9 },
  };
}

function parsed(): NativeStdioConfiguration {
  const result = loadNativeStdioConfiguration({
    FOUNDRY_LIVE_STDIO_JSON: JSON.stringify(fixture()),
  });
  if (!result.enabled) {
    throw new Error('Expected enabled fixture');
  }
  return result;
}

describe('explicit native stdio fixture configuration', () => {
  it('does not inherit ordinary or read-only live target opt-ins', () => {
    expect(
      loadNativeStdioConfiguration({
        FOUNDRY_TARGETS_FILE: '/missing-private-file',
        FOUNDRY_LIVE_TARGETS_JSON: 'invalid',
      }).enabled,
    ).toBe(false);
  });

  it('accepts the production native target schema and exact explicit write case', () => {
    expect(parsed()).toMatchObject({ enabled: true, write: { targetId: 'two', hp: 9 } });
  });

  it('round-trips resolved targets through the subprocess input schema without runtime-only fields', () => {
    const configuration = parsed();
    expect(
      loadTargetConfiguration({ FOUNDRY_TARGETS_JSON: nativeStdioTargetsJson(configuration) }),
    ).toEqual(configuration.targets);
    expect(configuration.targets[1]?.provider.writeEnabled).toBe(true);
    expect(
      JSON.parse(nativeStdioTargetsJson(configuration)).targets[1].provider,
    ).not.toHaveProperty('writeEnabled');
  });

  it.each([
    [
      'both sources',
      { FOUNDRY_LIVE_STDIO_JSON: '{}', FOUNDRY_LIVE_STDIO_FILE: '/missing-private-file' },
    ],
    ['missing file', { FOUNDRY_LIVE_STDIO_FILE: '/missing-private-file' }],
    ['invalid payload', { FOUNDRY_LIVE_STDIO_JSON: 'fixture-secret' }],
  ])('rejects %s without reporting private source details', (_label, env) => {
    expect(() => loadNativeStdioConfiguration(env)).toThrow('stdio fixture configuration');
    try {
      loadNativeStdioConfiguration(env);
    } catch (error) {
      expect(String(error)).not.toMatch(/fixture-secret|missing-private-file/);
    }
  });

  it.each([
    [
      'same world',
      (input: ReturnType<typeof fixture>) => {
        required(input.targets[1]).expectedWorldId = 'world-one';
      },
    ],
    [
      'different document IDs',
      (input: ReturnType<typeof fixture>) => {
        required(input.actors[1]).actorId = 'BBBBBBBBBBBBBBBB';
      },
    ],
    [
      'indistinguishable actor names',
      (input: ReturnType<typeof fixture>) => {
        required(input.actors[1]).name = 'Actor one';
      },
    ],
    [
      'different initial HP',
      (input: ReturnType<typeof fixture>) => {
        required(input.actors[1]).hp = 9;
      },
    ],
    [
      'unconfigured write target',
      (input: ReturnType<typeof fixture>) => {
        input.write.targetId = 'missing';
      },
    ],
    [
      'unapproved second writer',
      (input: ReturnType<typeof fixture>) => {
        required(input.targets[0]).writeEnabled = true;
      },
    ],
    [
      'unchanged write value',
      (input: ReturnType<typeof fixture>) => {
        input.write.hp = 10;
      },
    ],
    [
      'out-of-range HP',
      (input: ReturnType<typeof fixture>) => {
        input.write.hp = 21;
      },
    ],
    [
      'unbound actor target',
      (input: ReturnType<typeof fixture>) => {
        required(input.actors[0]).targetId = 'missing';
      },
    ],
    [
      'duplicate actor target',
      (input: ReturnType<typeof fixture>) => {
        required(input.actors[1]).targetId = 'one';
      },
    ],
    [
      'enabled integrations',
      (input: ReturnType<typeof fixture>) => {
        required(input.targets[0]).integrationsEnabled = true;
      },
    ],
  ])('rejects %s before starting a process', (_label, mutate) => {
    const input = fixture();
    mutate(input);
    expect(() =>
      loadNativeStdioConfiguration({ FOUNDRY_LIVE_STDIO_JSON: JSON.stringify(input) }),
    ).toThrow('stdio fixture configuration');
  });
});

function peerFixture(configuration: NativeStdioConfiguration) {
  const hp = new Map(configuration.actors.map((actor) => [actor.targetId, actor.hp]));
  const writes: number[] = [];
  let uncertainWrite = false;
  let staleRead = false;
  const meta = (id: string) => ({ target_id: id, world_id: `world-${id}`, session_generation: 1 });
  const peer: NativeStdioPeer = {
    listTools: async () => ({
      tools: [
        'list_targets',
        'get_target_status',
        'get_actor_details',
        'update_actor_attributes',
      ].map((name) => ({ name })),
    }),
    listResources: async () => ({
      resources: configuration.actors.map((actor) => ({
        uri: `foundry://targets/${actor.targetId}/world/settings`,
      })),
    }),
    call: async (name, args) => {
      if (name === 'list_targets') {
        return {
          structuredContent: {
            targets: configuration.targets.map((target) => ({ target_id: target.id })),
          },
        };
      }
      const target = configuration.targets.find((entry) => entry.id === args.target_id);
      if (!target) {
        throw new McpError(
          ErrorCode.InvalidParams,
          args.target_id === undefined
            ? 'target_id is required when more than one target is configured; use list_targets'
            : `Unknown target: ${args.target_id}`,
        );
      }
      if (name === 'get_target_status') {
        return {
          structuredContent: {
            target: {
              state: 'ready',
              provider: 'socketio',
              world: { id: target.expectedWorldId },
              generation: 1,
              writeEnabled: target.writeEnabled,
            },
          },
        };
      }
      const actor = configuration.actors.find((entry) => entry.targetId === target.id);
      if (!actor) {
        throw new Error('Missing actor');
      }
      if (name === 'update_actor_attributes') {
        if (!target.writeEnabled) {
          return {
            isError: true,
            _meta: meta(target.id),
            content: [
              { type: 'text', text: JSON.stringify({ error: { code: 'writes_disabled' } }) },
            ],
          };
        }
        const value = required((args.patch as Record<string, number>)['attributes.hp.value']);
        writes.push(value);
        hp.set(target.id, value);
        if (uncertainWrite && value !== actor.hp) {
          throw new Error('private uncertain write details');
        }
        return { _meta: meta(target.id), content: [] };
      }
      const value = staleRead && hp.get(target.id) !== actor.hp ? actor.hp : hp.get(target.id);
      return {
        _meta: meta(target.id),
        content: [
          {
            type: 'text',
            text: `**Actor Details: ${actor.name}**\n**Hit Points:** ${value}/${actor.maxHp}`,
          },
        ],
      };
    },
    read: async (uri) => {
      const id = required(uri.split('/')[3]);
      return {
        _meta: meta(id),
        contents: [{ text: JSON.stringify({ world: { id: `world-${id}` } }) }],
      };
    },
    protocolErrors: () => 0,
    close: vi.fn(async () => {}),
  };
  return {
    peer,
    writes,
    hp,
    setUncertain: () => {
      uncertainWrite = true;
    },
    setStale: () => {
      staleRead = true;
    },
  };
}

describe('native stdio verification failure and cleanup boundaries', () => {
  it('runs routing/write/read checks and restores before closing', async () => {
    const configuration = parsed();
    const fixture = peerFixture(configuration);
    await expect(verifyNativeStdio(configuration, fixture.peer)).resolves.toMatchObject({
      liveTargets: 2,
      writeRoundTrip: true,
    });
    expect(fixture.writes).toEqual([9, 10]);
    expect([...fixture.hp.values()]).toEqual([10, 10]);
    expect(fixture.peer.close).toHaveBeenCalledOnce();
  });

  it.each(['uncertain', 'stale'] as const)(
    'restores an attempted write after a %s failure without replaying it',
    async (mode) => {
      const configuration = parsed();
      const fixture = peerFixture(configuration);
      if (mode === 'uncertain') {
        fixture.setUncertain();
      } else {
        fixture.setStale();
      }
      await expect(verifyNativeStdio(configuration, fixture.peer)).rejects.toThrow(
        mode === 'uncertain' ? 'stdio-exchange' : 'actor-readback',
      );
      expect(fixture.writes).toEqual([9, 10]);
      expect([...fixture.hp.values()]).toEqual([10, 10]);
      expect(fixture.peer.close).toHaveBeenCalledOnce();
    },
  );

  it('reports a failed restoration and still closes the peer', async () => {
    const configuration = parsed();
    const fixture = peerFixture(configuration);
    const original = fixture.peer.call;
    fixture.peer.call = async (name, args) => {
      if (
        name === 'update_actor_attributes' &&
        args.target_id === 'two' &&
        (args.patch as Record<string, unknown>)['attributes.hp.value'] === 10
      ) {
        return { isError: true };
      }
      return original(name, args);
    };
    await expect(verifyNativeStdio(configuration, fixture.peer)).rejects.toThrow('restore');
    expect(fixture.peer.close).toHaveBeenCalledOnce();
  });

  it('reports a rejected close even when the game assertions pass', async () => {
    const configuration = parsed();
    const fixture = peerFixture(configuration);
    fixture.peer.close = vi.fn(async () => {
      throw new Error('private close details');
    });
    await expect(verifyNativeStdio(configuration, fixture.peer)).rejects.toThrow('close');
    expect(fixture.writes).toEqual([9, 10]);
  });

  it('rejects protocol contamination after successful cleanup', async () => {
    const configuration = parsed();
    const fixture = peerFixture(configuration);
    fixture.peer.protocolErrors = () => 1;
    await expect(verifyNativeStdio(configuration, fixture.peer)).rejects.toThrow('protocol-output');
    expect(fixture.writes).toEqual([9, 10]);
  });

  it('does not mistake a transport timeout for an expected rejection', async () => {
    await expect(
      expectStdioRejection(
        async () => {
          throw new Error('timeout');
        },
        { rpcMessage: 'request rejected' },
      ),
    ).rejects.toThrow('rejection-transport');
    await expect(
      expectStdioRejection(
        async () => {
          throw new McpError(ErrorCode.RequestTimeout, 'timeout');
        },
        { rpcMessage: 'request rejected' },
      ),
    ).rejects.toThrow('rejection-transport');
    await expect(
      expectStdioRejection(
        async () => {
          throw new McpError(ErrorCode.InvalidParams, 'request rejected');
        },
        { rpcMessage: 'request rejected' },
      ),
    ).resolves.toBeUndefined();
    await expect(
      expectStdioRejection(async () => ({ isError: true }), { errorCode: 'writes_disabled' }),
    ).rejects.toThrow('rejection-contract');
    await expect(
      expectStdioRejection(async () => ({ content: [] }), { errorCode: 'writes_disabled' }),
    ).rejects.toThrow('request-not-rejected');
  });

  it.each(['timeout', 'outcome_unknown', 'invalid_arguments'])(
    'does not accept a resolved %s error as a disabled-write check',
    async (code) => {
      await expect(
        expectStdioRejection(
          async () => ({
            isError: true,
            content: [{ type: 'text', text: JSON.stringify({ error: { code } }) }],
          }),
          { errorCode: 'writes_disabled' },
        ),
      ).rejects.toThrow('rejection-contract');
    },
  );

  it('supports an explicitly read-only fixture whose catalog hides mutation tools', async () => {
    const configuration = parsed();
    delete configuration.write;
    for (const target of configuration.targets) {
      target.writeEnabled = false;
    }
    const fixture = peerFixture(configuration);
    fixture.peer.listTools = async () => ({
      tools: ['list_targets', 'get_target_status', 'get_actor_details'].map((name) => ({ name })),
    });
    await expect(verifyNativeStdio(configuration, fixture.peer)).resolves.toMatchObject({
      writeRoundTrip: false,
    });
    expect(fixture.writes).toEqual([]);
  });

  it('rejects a wrong target list even when its count and uniqueness match', async () => {
    const configuration = parsed();
    const fixture = peerFixture(configuration);
    const original = fixture.peer.call;
    fixture.peer.call = async (name, args) =>
      name === 'list_targets'
        ? {
            structuredContent: {
              targets: [{ target_id: 'wrong-one' }, { target_id: 'wrong-two' }],
            },
          }
        : original(name, args);
    await expect(verifyNativeStdio(configuration, fixture.peer)).rejects.toThrow(
      'target-discovery',
    );
    expect(fixture.writes).toEqual([]);
    expect(fixture.peer.close).toHaveBeenCalledOnce();
  });

  it('compares the complete HP line rather than accepting a longer numeric prefix', async () => {
    const configuration = parsed();
    const fixture = peerFixture(configuration);
    const original = fixture.peer.call;
    fixture.peer.call = async (name, args) => {
      const result = await original(name, args);
      if (name === 'get_actor_details') {
        result.content = result.content?.map((entry) => ({
          ...entry,
          text: entry.text?.replace('/20', '/200'),
        }));
      }
      return result;
    };
    await expect(verifyNativeStdio(configuration, fixture.peer)).rejects.toThrow('actor-readback');
    expect(fixture.writes).toEqual([]);
  });
});
