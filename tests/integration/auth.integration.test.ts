/**
 * Integration tests for FoundryVTT authentication flow.
 */

import { afterEach, describe, expect, it } from 'vitest';
import type { FoundryClient } from '../../src/foundry/client.js';
import { createConnectedClient, createTestClient } from './setup.js';

describe('Authentication', () => {
  let client: FoundryClient | null = null;

  afterEach(async () => {
    if (client) {
      await client.disconnect();
      client = null;
    }
  });

  it('connects with valid credentials and receives worldData', async () => {
    client = createTestClient();
    await client.connect();

    expect(client.isConnected()).toBe(true);
    expect(client.hasWorldData()).toBe(true);
  });

  it('rejects invalid password', async () => {
    client = createTestClient({ password: 'wrong-password' });

    await expect(client.connect()).rejects.toThrow();
    expect(client.isConnected()).toBe(false);
  });

  it('rejects invalid username', async () => {
    client = createTestClient({ username: 'nonexistent-user' });

    await expect(client.connect()).rejects.toThrow();
    expect(client.isConnected()).toBe(false);
  });

  it('connects with direct userId bypass', async () => {
    // First connect to discover the userId
    const discoveryClient = await createConnectedClient();
    let userId: string | undefined;
    try {
      userId = discoveryClient
        .getUsers()
        .users.find((user) =>
          process.env.FOUNDRY_USER_ID
            ? user._id === process.env.FOUNDRY_USER_ID
            : user.name === process.env.FOUNDRY_USERNAME,
        )?._id;
    } finally {
      await discoveryClient.disconnect();
    }
    if (!userId) {
      throw new Error('The configured test user was absent from the world snapshot');
    }

    // Connect using direct userId
    client = createTestClient({ userId });
    await client.connect();

    expect(client.isConnected()).toBe(true);
    expect(client.hasWorldData()).toBe(true);
  });
});
