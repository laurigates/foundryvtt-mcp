import { z } from 'zod';
import type {
  ActorSearchResult,
  FoundryActor,
  FoundryWorld,
  ItemSearchResult,
  WorldActor,
} from '../foundry/types.js';
import { ProviderError } from './errors.js';
import { HttpReadProvider } from './http-read-provider.js';
import { projectActor } from './projections.js';
import {
  THREEHATS_OPERATION_NAMES,
  threeHatsOperationRequest,
} from './threehats-operation-routes.js';
import type {
  FoundryEnvironment,
  ProviderKind,
  SearchActorsParams,
  SearchItemsParams,
  ThreeHatsProviderConfig,
} from './types.js';

const WorldSchema = z.object({
  world: z.object({ id: z.string().min(1), title: z.string() }),
  system: z.object({ id: z.string(), version: z.string() }),
  foundryVersion: z.string(),
  modules: z.array(
    z.object({ id: z.string(), title: z.string(), version: z.string(), active: z.boolean() }),
  ),
});
const ClientsSchema = z.object({
  clients: z.array(
    z.object({
      clientId: z.string(),
      worldId: z.string(),
      systemId: z.string(),
      systemVersion: z.string(),
      publicUrl: z.string().optional(),
      isOnline: z.boolean().optional(),
    }),
  ),
});
const SearchSchema = z.array(
  z.object({
    id: z.string(),
    uuid: z.string(),
    name: z.string(),
    documentType: z.string(),
    subType: z.string().optional(),
    icon: z.string().optional(),
    img: z.string().optional(),
  }),
);
const ActorSchema = z.looseObject({
  _id: z.string(),
  name: z.string(),
  type: z.string(),
  system: z.record(z.string(), z.unknown()),
});
const TOOLS = new Set([
  'get_world_info',
  'search_actors',
  'get_actor_details',
  'search_items',
  'get_health_status',
  'test_connection',
]);

function result(body: unknown, type: string, field = 'data'): unknown {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ProviderError('invalid_response', 'The ThreeHats response is not an object');
  }
  if (Object.hasOwn(body, 'error')) {
    throw new ProviderError(
      'execution_rejected',
      'The ThreeHats module rejected the read operation',
    );
  }
  if (Reflect.get(body, 'type') !== type || !Object.hasOwn(body, field)) {
    throw new ProviderError('invalid_response', `The ThreeHats response does not match ${type}`);
  }
  return Reflect.get(body, field);
}

function documentFilter(type: 'Actor' | 'Item', subtype?: string): string {
  if (!subtype) {
    return type;
  }
  if (!/^[A-Za-z][A-Za-z0-9._-]{0,127}$/.test(subtype)) {
    throw new Error('type must be a document subtype identifier');
  }
  return `documentType:${type},subType:${subtype}`;
}

/** Genuine ThreeHats read APIs. No arbitrary JavaScript or remote document writes. */
export class ThreeHatsProvider extends HttpReadProvider {
  private readonly clientId: string;

  constructor(config: ThreeHatsProviderConfig) {
    super({ ...config, baseUrl: config.relayUrl });
    if (!config.clientId) {
      throw new Error('The ThreeHats provider requires an explicit clientId');
    }
    this.clientId = config.clientId;
  }

  override get kind(): ProviderKind {
    return 'threehats';
  }
  supportsTool(name: string): boolean {
    return TOOLS.has(name);
  }
  supportsOperation(operation: string): boolean {
    return THREEHATS_OPERATION_NAMES.includes(operation);
  }

  protected override async readEnvironment(): Promise<FoundryEnvironment> {
    const body = await this.request({
      method: 'GET',
      url: '/world-info',
      params: { clientId: this.clientId },
    });
    const world = WorldSchema.parse(result(body, 'world-info-result'));
    const clients = ClientsSchema.parse(
      await this.request({ method: 'GET', url: '/clients' }),
    ).clients;
    const matches = clients.filter((entry) => entry.clientId === this.clientId);
    const client = matches.length === 1 ? matches[0] : undefined;
    if (
      !client ||
      client.isOnline === false ||
      client.worldId !== world.world.id ||
      client.systemId !== world.system.id ||
      client.systemVersion !== world.system.version
    ) {
      throw new ProviderError(
        'identity_mismatch',
        'The selected ThreeHats client does not identify the returned world and system',
      );
    }
    let origin: string | undefined;
    if (client.publicUrl) {
      try {
        const url = new URL(client.publicUrl);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
          throw new Error('Invalid Foundry URL');
        }
        origin = url.origin;
      } catch {
        throw new ProviderError(
          'invalid_response',
          'The ThreeHats client reported an invalid public URL',
        );
      }
    }
    return { ...world, ready: true, ...(origin ? { origin } : {}) };
  }

  override async execute(
    operation: string,
    args: Record<string, unknown>,
    options: { readOnly: boolean },
  ): Promise<unknown> {
    if (!options.readOnly) {
      throw new ProviderError(
        'unsupported_operation',
        'ThreeHats runtime access is read-only; document writes use Socket.IO',
      );
    }
    if (!this.supportsOperation(operation)) {
      throw new ProviderError(
        'unsupported_operation',
        `ThreeHats has no supported named read operation ${operation}`,
      );
    }
    const route = threeHatsOperationRequest(operation, args);
    return this.readBound(async () => {
      const body = await this.request({
        ...route,
        params: { ...route.params, clientId: this.clientId },
      });
      if (operation === 'entities.search') {
        return SearchSchema.parse(result(body, 'search-result', 'results'));
      }
      return result(body, operation === 'world.info' ? 'world-info-result' : 'entity-result');
    });
  }

  override async getWorldInfo(): Promise<FoundryWorld> {
    const world = WorldSchema.parse(await this.execute('world.info', {}, { readOnly: true }));
    const now = new Date().toISOString();
    return {
      id: world.world.id,
      title: world.world.title,
      description: '',
      system: world.system.id,
      coreVersion: world.foundryVersion,
      systemVersion: world.system.version,
      playtime: 0,
      created: now,
      modified: now,
      modules: world.modules,
    };
  }

  override async getActor(actorId: string): Promise<FoundryActor> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(actorId)) {
      throw new Error('Invalid actor ID');
    }
    const raw = ActorSchema.parse(
      await this.execute('entity.get', { uuid: `Actor.${actorId}` }, { readOnly: true }),
    );
    if (raw._id !== actorId) {
      throw new ProviderError(
        'invalid_response',
        'The ThreeHats response identifies a different actor',
      );
    }
    const environment = await this.inspect();
    return projectActor(
      raw as WorldActor,
      environment.system.id,
      environment.foundryVersion,
      undefined,
      environment.system.version,
    );
  }

  override async searchActors(params: SearchActorsParams): Promise<ActorSearchResult> {
    const limit = Math.min(params.limit ?? 50, 500);
    const filter = documentFilter('Actor', params.type);
    const entries = SearchSchema.parse(
      await this.execute(
        'entities.search',
        {
          ...(params.query ? { query: params.query } : {}),
          filter,
          limit,
          excludeCompendiums: true,
        },
        { readOnly: true },
      ),
    );
    const actors: FoundryActor[] = entries
      .filter((entry) => entry.documentType === 'Actor' && entry.uuid === `Actor.${entry.id}`)
      .map((entry) => {
        const img = entry.icon ?? entry.img;
        return {
          _id: entry.id,
          name: entry.name,
          type: entry.subType ?? params.type ?? 'unknown',
          ...(img ? { img } : {}),
        };
      });
    return { actors, total: actors.length, page: 1, limit };
  }

  override async searchItems(params: SearchItemsParams): Promise<ItemSearchResult> {
    if (params.rarity) {
      throw new ProviderError(
        'unsupported_operation',
        'The ThreeHats search route does not provide a rarity filter',
      );
    }
    const limit = Math.min(params.limit ?? 50, 500);
    const filter = documentFilter('Item', params.type);
    const entries = SearchSchema.parse(
      await this.execute(
        'entities.search',
        {
          ...(params.query ? { query: params.query } : {}),
          filter,
          limit,
          excludeCompendiums: true,
        },
        { readOnly: true },
      ),
    );
    const items = entries
      .filter((entry) => entry.documentType === 'Item' && entry.uuid === `Item.${entry.id}`)
      .map((entry) => {
        const img = entry.icon ?? entry.img;
        return {
          _id: entry.id,
          name: entry.name,
          type: entry.subType ?? params.type ?? 'unknown',
          ...(img ? { img } : {}),
        };
      });
    return { items, total: items.length, page: 1, limit };
  }
}
