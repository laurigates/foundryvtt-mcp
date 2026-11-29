import { CompositeProvider } from './composite.js';
import { LegacyRestProvider } from './legacy-rest.js';
import { LocalRestApiProvider } from './local-rest-api.js';
import { RestApiProvider } from './rest-api.js';
import { SocketIOProvider } from './socketio.js';
import { ThreeHatsProvider } from './threehats.js';
import type { FoundryProvider, ProviderConfig } from './types.js';

export function createProvider(config: ProviderConfig): FoundryProvider {
  switch (config.kind) {
    case 'socketio':
      return new SocketIOProvider(config);
    case 'legacy-rest':
      return new LegacyRestProvider(config);
    case 'rest-api':
      return new RestApiProvider(config);
    case 'local-rest-api':
      return new LocalRestApiProvider(config);
    case 'threehats':
      return new ThreeHatsProvider(config);
    case 'external':
      throw new Error(
        'External provider factories must be loaded with loadProviderRegistry before creating sessions',
      );
    case 'composite':
      return new CompositeProvider(config);
  }
}
