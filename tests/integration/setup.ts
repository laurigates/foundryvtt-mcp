/**
 * Shared setup utilities for integration tests.
 */

import { FoundryClient, type FoundryClientConfig } from '../../src/foundry/client.js';
import { liveConfiguration } from './global-setup.js';

/**
 * Creates a configured FoundryClient for integration tests.
 */
export function createTestClient(overrides?: Partial<FoundryClientConfig>): FoundryClient {
  const config = { ...liveConfiguration(process.env), ...overrides };
  // An explicit username test must not authenticate with an inherited userId.
  if (overrides && Object.hasOwn(overrides, 'username') && !Object.hasOwn(overrides, 'userId')) {
    delete config.userId;
  }
  if (overrides && Object.hasOwn(overrides, 'userId') && !Object.hasOwn(overrides, 'username')) {
    delete config.username;
  }
  return new FoundryClient(config);
}

/**
 * Creates a client, connects it, and returns it.
 * Caller is responsible for disconnecting.
 */
export async function createConnectedClient(
  overrides?: Partial<FoundryClientConfig>,
): Promise<FoundryClient> {
  const client = createTestClient(overrides);
  try {
    await client.connect();
    return client;
  } catch (error) {
    try {
      await client.disconnect();
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        'Live connection and its cleanup both failed',
      );
    }
    throw error;
  }
}
