/**
 * @fileoverview Scene and token management tool handlers
 */

import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { FoundryClient } from '../../foundry/client.js';
import { logger } from '../../utils/logger.js';

export async function handleListScenes(
  args: { query?: string; limit?: number },
  foundryClient: FoundryClient
) {
  try {
    const result = await foundryClient.listScenes(args.query, args.limit ?? 50);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    logger.error('Failed to list scenes:', error);
    throw new McpError(
      ErrorCode.InternalError,
      `Failed to list scenes: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
  }
}

export async function handleGetSceneInfo(
  args: { sceneId?: string },
  foundryClient: FoundryClient
) {
  const { sceneId } = args;

  try {
    logger.info('Getting scene info', { sceneId });
    const scene = await foundryClient.getCurrentScene(sceneId);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(scene, null, 2),
        },
      ],
    };
  } catch (error) {
    logger.error('Failed to get scene info:', error);
    throw new McpError(
      ErrorCode.InternalError,
      `Failed to get scene info: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
  }
}

export async function handleActivateScene(
  args: { sceneId: string },
  foundryClient: FoundryClient
) {
  try {
    const result = await foundryClient.activateScene(args.sceneId);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    logger.error('Failed to activate scene:', error);
    throw new McpError(
      ErrorCode.InternalError,
      `Failed to activate scene: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
  }
}

export async function handlePlaceTokens(
  args: { sceneId?: string; tokens: Record<string, unknown>[] },
  foundryClient: FoundryClient
) {
  try {
    const sceneId = args.sceneId || 'current';
    const result = await foundryClient.placeTokens(sceneId, args.tokens || []);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    logger.error('Failed to place tokens:', error);
    throw new McpError(
      ErrorCode.InternalError,
      `Failed to place tokens: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
  }
}

export async function handleUpdateTokens(
  args: { sceneId?: string; updates: Record<string, unknown>[] },
  foundryClient: FoundryClient
) {
  try {
    const sceneId = args.sceneId || 'current';
    const result = await foundryClient.updateTokens(sceneId, args.updates || []);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    logger.error('Failed to update tokens:', error);
    throw new McpError(
      ErrorCode.InternalError,
      `Failed to update tokens: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
  }
}

export async function handleDeleteTokens(
  args: { sceneId?: string; ids?: string[]; deleteAll?: boolean },
  foundryClient: FoundryClient
) {
  try {
    const sceneId = args.sceneId || 'current';
    const result = await foundryClient.deleteTokens(
      sceneId,
      args.ids || [],
      Boolean(args.deleteAll)
    );
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    logger.error('Failed to delete tokens:', error);
    throw new McpError(
      ErrorCode.InternalError,
      `Failed to delete tokens: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
  }
}
