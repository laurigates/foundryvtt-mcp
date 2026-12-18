import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { LiveVerificationError } from './config.js';
import type { NativeStdioActor, NativeStdioConfiguration } from './native-stdio-config.js';

export interface StdioToolResult {
  isError?: boolean | undefined;
  content?: Array<{ type: string; text?: string | undefined }> | undefined;
  structuredContent?: unknown;
  _meta?: Record<string, unknown> | undefined;
}
export interface StdioResourceResult {
  contents: Array<{ text?: string | undefined; [key: string]: unknown }>;
  _meta?: Record<string, unknown> | undefined;
}
export interface NativeStdioPeer {
  listTools(): Promise<{ tools: Array<{ name: string }> }>;
  listResources(): Promise<{ resources: Array<{ uri: string }> }>;
  call(name: string, args: Record<string, unknown>): Promise<StdioToolResult>;
  read(uri: string): Promise<StdioResourceResult>;
  protocolErrors(): number;
  close(): Promise<void>;
}

function check(condition: unknown, code: string): asserts condition {
  if (!condition) {
    throw new LiveVerificationError(code, `Native stdio verification failed (${code}).`);
  }
}

function record(value: unknown, code: string): Record<string, unknown> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), code);
  return value as Record<string, unknown>;
}

/** Transport failures/timeouts must never count as successful authorization checks. */
export async function expectStdioRejection(
  action: () => Promise<StdioToolResult>,
  expected: { rpcMessage: string } | { errorCode: string },
): Promise<StdioToolResult | undefined> {
  let result: StdioToolResult;
  try {
    result = await action();
  } catch (error) {
    check(
      'rpcMessage' in expected &&
        error instanceof McpError &&
        error.code === ErrorCode.InvalidParams &&
        error.message.includes(expected.rpcMessage),
      'rejection-transport',
    );
    return;
  }
  check(result.isError === true, 'request-not-rejected');
  check('errorCode' in expected, 'rejection-contract');
  let payload: unknown;
  try {
    payload = JSON.parse(result.content?.find((entry) => entry.type === 'text')?.text ?? '');
  } catch {
    check(false, 'rejection-contract');
  }
  const error = record(record(payload, 'rejection-contract').error, 'rejection-contract');
  check(error.code === expected.errorCode, 'rejection-contract');
  return result;
}

/**
 * Owns the connected peer through all failures. Only a configured fixture HP
 * field is modified; an uncertain write still requires an attempted restoration.
 */
export async function verifyNativeStdio(
  configuration: NativeStdioConfiguration,
  peer: NativeStdioPeer,
): Promise<{ liveTargets: number; writeRoundTrip: boolean; offlineTargetRejected: boolean }> {
  const generations = new Map<string, number>();
  const writer = configuration.actors.find(
    (actor) => actor.targetId === configuration.write?.targetId,
  );
  let attemptedWrite = false;
  let failure: string | undefined;
  const targetFor = (actor: NativeStdioActor) => {
    const target = configuration.targets.find((entry) => entry.id === actor.targetId);
    check(target, 'fixture-target');
    return target;
  };
  const provenance = (meta: unknown, actor: NativeStdioActor) => {
    const value = record(meta, 'provenance');
    check(
      value.target_id === actor.targetId &&
        value.world_id === targetFor(actor).expectedWorldId &&
        value.session_generation === generations.get(actor.targetId),
      'provenance',
    );
  };
  const readActor = async (actor: NativeStdioActor, hp = actor.hp) => {
    const result = await peer.call('get_actor_details', {
      target_id: actor.targetId,
      actorId: actor.actorId,
    });
    check(!result.isError, 'actor-read');
    provenance(result._meta, actor);
    const text =
      result.content
        ?.filter((entry) => entry.type === 'text')
        .map((entry) => entry.text ?? '')
        .join('\n') ?? '';
    check(text.includes(`**Actor Details: ${actor.name}**`), 'actor-routing');
    check(text.split('\n').includes(`**Hit Points:** ${hp}/${actor.maxHp}`), 'actor-readback');
  };
  const patch = (actor: NativeStdioActor, hp: number) =>
    peer.call('update_actor_attributes', {
      target_id: actor.targetId,
      actorId: actor.actorId,
      patch: { 'attributes.hp.value': hp },
    });
  const waitForStatus = async (targetId: string, offline: boolean) => {
    const deadline = Date.now() + configuration.timeoutMs;
    while (true) {
      const result = await peer.call('get_target_status', { target_id: targetId });
      check(!result.isError, 'target-status');
      const status = record(
        record(result.structuredContent, 'target-status').target,
        'target-status',
      );
      if (offline && (status.state === 'offline' || status.state === 'error')) {
        return status;
      }
      if (!offline && status.state === 'ready') {
        return status;
      }
      check(status.state === 'connecting' || status.state === 'idle', 'target-readiness');
      check(Date.now() < deadline, 'target-readiness-timeout');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  try {
    const listed = await peer.call('list_targets', {});
    check(!listed.isError, 'target-discovery');
    const targets = record(listed.structuredContent, 'target-discovery').targets;
    check(
      Array.isArray(targets) && targets.length === configuration.targets.length,
      'target-discovery',
    );
    check(
      new Set(targets.map((target) => record(target, 'target-discovery').target_id)).size ===
        targets.length,
      'target-discovery',
    );
    check(
      configuration.targets.every((target) =>
        targets.some((value) => record(value, 'target-discovery').target_id === target.id),
      ),
      'target-discovery',
    );
    await Promise.all(
      configuration.actors.map(async (actor) => {
        const status = await waitForStatus(actor.targetId, false);
        check(
          record(status.world, 'world-identity').id === targetFor(actor).expectedWorldId,
          'world-identity',
        );
        check(
          status.provider === 'socketio' && status.writeEnabled === (actor === writer),
          'provider-status',
        );
        check(typeof status.generation === 'number', 'session-generation');
        generations.set(actor.targetId, status.generation);
      }),
    );
    const tools = await peer.listTools();
    check(tools.tools.length <= 40, 'tool-count');
    for (const name of [
      'list_targets',
      'get_target_status',
      'get_actor_details',
      ...(writer ? ['update_actor_attributes'] : []),
    ]) {
      check(
        tools.tools.some((tool) => tool.name === name),
        'tool-discovery',
      );
    }
    const resources = await peer.listResources();
    for (const actor of configuration.actors) {
      const uri = `foundry://targets/${actor.targetId}/world/settings`;
      check(
        resources.resources.some((resource) => resource.uri === uri),
        'resource-discovery',
      );
      const resource = await peer.read(uri);
      provenance(resource._meta, actor);
      const data = record(JSON.parse(resource.contents[0]?.text ?? ''), 'world-resource');
      check(
        record(data.world, 'world-resource').id === targetFor(actor).expectedWorldId,
        'world-resource',
      );
    }
    await Promise.all(configuration.actors.map((actor) => readActor(actor)));
    await Promise.all([...configuration.actors].reverse().map((actor) => readActor(actor)));
    const actorId = configuration.actors[0]?.actorId;
    await expectStdioRejection(() => peer.call('get_actor_details', { actorId }), {
      rpcMessage: 'target_id is required when more than one target is configured',
    });
    let unknownId = 'unknown-native-stdio-target';
    while (configuration.targets.some((target) => target.id === unknownId)) {
      unknownId += '-unknown';
    }
    await expectStdioRejection(
      () => peer.call('get_actor_details', { target_id: unknownId, actorId }),
      { rpcMessage: `Unknown target: ${unknownId}` },
    );
    if (configuration.offlineTargetId) {
      await waitForStatus(configuration.offlineTargetId, true);
      const rejected = await expectStdioRejection(
        () => peer.call('get_actor_details', { target_id: configuration.offlineTargetId, actorId }),
        { errorCode: 'unsupported_operation' },
      );
      check(rejected?._meta?.target_id === configuration.offlineTargetId, 'offline-provenance');
    }
    for (const actor of configuration.actors.filter((entry) => entry !== writer)) {
      // A wrongly accepted authorization probe must not change the fixture value.
      const rejected = await expectStdioRejection(() => patch(actor, actor.hp), {
        errorCode: 'writes_disabled',
      });
      provenance(rejected?._meta, actor);
      await readActor(actor);
    }
    if (writer && configuration.write) {
      attemptedWrite = true;
      const result = await patch(writer, configuration.write.hp);
      check(!result.isError, 'write');
      provenance(result._meta, writer);
      // No refresh call is allowed between this write and its ordinary read.
      await readActor(writer, configuration.write.hp);
      await Promise.all(
        configuration.actors.filter((actor) => actor !== writer).map((actor) => readActor(actor)),
      );
    }
  } catch (error) {
    failure = error instanceof LiveVerificationError ? error.code : 'stdio-exchange';
  } finally {
    if (attemptedWrite && writer) {
      try {
        const result = await patch(writer, writer.hp);
        check(!result.isError, 'restore');
        provenance(result._meta, writer);
        await readActor(writer);
        await Promise.all(
          configuration.actors.filter((actor) => actor !== writer).map((actor) => readActor(actor)),
        );
      } catch {
        failure = failure ? `${failure};restore` : 'restore';
      }
    }
    try {
      await peer.close();
    } catch {
      failure = failure ? `${failure};close` : 'close';
    }
  }
  check(!failure, failure ?? 'stdio-exchange');
  check(peer.protocolErrors() === 0, 'protocol-output');
  return {
    liveTargets: configuration.actors.length,
    writeRoundTrip: !!writer,
    offlineTargetRejected: !!configuration.offlineTargetId,
  };
}
