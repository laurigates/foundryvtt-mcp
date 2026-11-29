import type { AxiosRequestConfig, AxiosResponse } from 'axios';
import { z } from 'zod';
import {
  decodeCursor,
  mapRestActor,
  mapRestActorSearch,
  mapRestCompendiumSearch,
  mapRestDiceRoll,
  mapRestItemSearch,
  mapRestScene,
  mapRestWorld,
  unwrapRestEnvelope,
} from '../foundry/rest-mappers.js';
import type { DiceRoll, FoundryScene, FoundryWorld } from '../foundry/types.js';
import { ProviderError } from './errors.js';
import { HttpReadProvider } from './http-read-provider.js';
import { LOCAL_OPERATION_NAMES, localOperationRequest } from './local-operation-routes.js';
import type {
  CompendiumSearchParams,
  FoundryEnvironment,
  LocalRestApiProviderConfig,
  ProviderKind,
  SearchActorsParams,
  SearchItemsParams,
} from './types.js';

const WorldSchema = z.looseObject({
  id: z.string().min(1),
  title: z.string(),
  system: z.string(),
  coreVersion: z.string().optional(),
  systemVersion: z.string().optional(),
  foundryVersion: z.string().optional(),
  gameSystem: z.object({ id: z.string(), version: z.string() }).optional(),
  origin: z.string().url().optional(),
  session: z.object({ userId: z.string() }).optional(),
  modules: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        version: z.string(),
        active: z.boolean().default(true),
      }),
    )
    .default([]),
});

const TOOLS = new Set([
  'get_world_info',
  'search_actors',
  'get_actor_details',
  'search_items',
  'get_scene_info',
  'roll_dice',
  'search_compendium',
  'get_system_health',
  'get_health_status',
  'test_connection',
]);

/** laurigates/foundryvtt-local-rest-api: fixed /api routes and {success, data}. */
export class LocalRestApiProvider extends HttpReadProvider {
  constructor(config: LocalRestApiProviderConfig) {
    super(config);
  }

  override get kind(): ProviderKind {
    return 'local-rest-api';
  }

  override get capabilities(): ReadonlySet<string> {
    return new Set([...super.capabilities, 'compendium.read', 'diagnostics.read']);
  }

  supportsTool(name: string): boolean {
    return TOOLS.has(name);
  }

  supportsOperation(operation: string): boolean {
    return LOCAL_OPERATION_NAMES.includes(operation);
  }

  protected override async readEnvironment(): Promise<FoundryEnvironment> {
    const raw = await this.request(localOperationRequest('world.info', {}));
    const world = WorldSchema.parse(unwrapRestEnvelope(raw, '/api/world'));
    return {
      world: { id: world.id, title: world.title },
      system: {
        id: world.gameSystem?.id ?? world.system,
        version: world.gameSystem?.version ?? world.systemVersion ?? 'unknown',
      },
      foundryVersion: world.foundryVersion ?? world.coreVersion ?? 'unknown',
      modules: world.modules,
      ready: true,
      ...(world.session ? { userId: world.session.userId } : {}),
      // The current bridge does not report origin. Never turn its URL or a
      // configured expected value into an allegedly observed Foundry identity.
      ...(world.origin ? { origin: world.origin } : {}),
    };
  }

  private async perform(operation: string, args: Record<string, unknown>): Promise<unknown> {
    if (!this.supportsOperation(operation)) {
      throw new ProviderError(
        'unsupported_operation',
        `The local bridge has no registered operation ${operation}`,
      );
    }
    const request = localOperationRequest(operation, args);
    return this.readBound(async () => {
      const envelope = await this.request(request);
      unwrapRestEnvelope(envelope, request.url);
      return envelope;
    });
  }

  override async execute(
    operation: string,
    args: Record<string, unknown>,
    options: { readOnly: boolean },
  ): Promise<unknown> {
    if (!options.readOnly) {
      throw new ProviderError(
        'unsupported_operation',
        'The local bridge only supplies reads; document writes use Socket.IO',
      );
    }
    return unwrapRestEnvelope(await this.perform(operation, args), operation);
  }

  override async searchActors(params: SearchActorsParams) {
    return mapRestActorSearch(
      await this.perform('actors.search', { ...params }),
      params.limit ?? 50,
    );
  }

  override async getActor(actorId: string) {
    return mapRestActor(
      await this.perform('actors.get', { id: actorId }),
      `/api/actors/${actorId}`,
    );
  }

  override async searchItems(params: SearchItemsParams) {
    return mapRestItemSearch(await this.perform('items.search', { ...params }), params.limit ?? 50);
  }

  override async getCurrentScene(sceneId?: string): Promise<FoundryScene> {
    const operation = sceneId ? 'scenes.get' : 'scenes.current';
    return mapRestScene(
      await this.perform(operation, sceneId ? { id: sceneId } : {}),
      '/api/scenes',
    );
  }

  override async getScene(sceneId: string): Promise<FoundryScene> {
    return this.getCurrentScene(sceneId);
  }

  override async getWorldInfo(): Promise<FoundryWorld> {
    const envelope = await this.perform('world.info', {});
    const world = WorldSchema.parse(unwrapRestEnvelope(envelope, '/api/world'));
    return mapRestWorld({
      success: true,
      data: {
        ...world,
        coreVersion: world.foundryVersion ?? world.coreVersion,
        system: world.gameSystem?.id ?? world.system,
        systemVersion: world.gameSystem?.version ?? world.systemVersion,
      },
    });
  }

  override async searchCompendium(params: CompendiumSearchParams) {
    const { cursor, ...query } = params;
    const paging = { limit: params.limit ?? 20, offset: decodeCursor(cursor) };
    return mapRestCompendiumSearch(
      await this.perform('compendium.search', { ...query, ...paging }),
      paging,
    );
  }

  override async rollDice(formula: string, reason?: string): Promise<DiceRoll> {
    return mapRestDiceRoll(
      await this.perform('dice.roll', {
        formula,
        sendToChat: false,
        ...(reason ? { reason } : {}),
      }),
      formula,
      reason,
    );
  }

  override async get<T = unknown>(
    url: string,
    _config?: AxiosRequestConfig,
  ): Promise<AxiosResponse<T>> {
    if (url !== '/api/diagnostics/health') {
      throw new ProviderError(
        'unsupported_operation',
        'This local bridge provider does not expose that diagnostics operation',
      );
    }
    const data = await this.perform('diagnostics.health', {});
    return {
      data,
      status: 200,
      statusText: 'OK',
      headers: {},
      config: { headers: {} },
    } as AxiosResponse<T>;
  }
}
