/**
 * @fileoverview Tool routing and handler coordination
 * 
 * This module routes tool requests to appropriate handlers and manages
 * the coordination between different tool categories.
 */

import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { FoundryClient } from '../foundry/client.js';
import { DiagnosticsClient } from '../diagnostics/client.js';
import { DiagnosticSystem } from '../utils/diagnostics.js';
import { logger } from '../utils/logger.js';
import { toolRegistry } from './registry.js';
import { ToolContext } from './base.js';

// Import all tool handlers
import { handleRollDice } from './handlers/dice.js';
import { handleSearchActors, handleGetActorDetails, handleEnsureActor } from './handlers/actors.js';
import { handleSearchItems } from './handlers/items.js';
import {
  handleListScenes,
  handleGetSceneInfo,
  handleActivateScene,
  handlePlaceTokens,
  handleUpdateTokens,
  handleDeleteTokens,
} from './handlers/scenes.js';
import { handleGenerateNPC, handleGenerateLoot, handleLookupRule } from './handlers/generation.js';
import { 
  handleGetRecentLogs, 
  handleSearchLogs, 
  handleGetSystemHealth,
  handleDiagnoseErrors,
  handleGetHealthStatus 
} from './handlers/diagnostics.js';
import { handleReadResource } from './handlers/resources.js';

/**
 * Routes tool requests to appropriate handlers
 */
export async function routeToolRequest(
  name: string,
  args: Record<string, unknown>,
  foundryClient: FoundryClient,
  diagnosticsClient: DiagnosticsClient,
  diagnosticSystem: DiagnosticSystem
) {
  logger.debug(`Routing tool request: ${name}`, { args });

  // Try the new registry system first
  if (toolRegistry.has(name)) {
    const context: ToolContext = {
      foundryClient,
      diagnosticsClient,
      diagnosticSystem,
    };
    
    try {
      return await toolRegistry.execute(name, args, context);
    } catch (error) {
      if (error instanceof McpError) {
        throw error;
      }
      throw new McpError(
        ErrorCode.InternalError,
        `Tool execution failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  // Fall back to legacy switch statement for tools not yet converted
  switch (name) {
    // Dice tools
    case 'roll_dice':
      if (!('formula' in args) || typeof args.formula !== 'string') {
        throw new Error('Missing required parameter: formula');
      }
      return handleRollDice(args as { formula: string; reason?: string }, foundryClient);

    // Actor tools
    case 'search_actors':
      return handleSearchActors(args, foundryClient);
    case 'get_actor_details':
      if (!('actorId' in args) || typeof args.actorId !== 'string') {
        throw new Error('Missing required parameter: actorId');
      }
      return handleGetActorDetails(args as { actorId: string }, foundryClient);
    case 'ensure_actor':
      return handleEnsureActor(args, foundryClient);

    // Item tools
    case 'search_items':
      return handleSearchItems(args, foundryClient);

    // Scene tools
    case 'list_scenes':
      return handleListScenes(args as { query?: string; limit?: number }, foundryClient);
    case 'get_scene_info':
      return handleGetSceneInfo(args as { sceneId?: string }, foundryClient);
    case 'activate_scene':
      if (!('sceneId' in args) || typeof args.sceneId !== 'string') {
        throw new Error('Missing required parameter: sceneId');
      }
      return handleActivateScene(args as { sceneId: string }, foundryClient);
    case 'place_tokens':
      return handlePlaceTokens(
        args as { sceneId?: string; tokens: Record<string, unknown>[] },
        foundryClient
      );
    case 'update_tokens':
      return handleUpdateTokens(
        args as { sceneId?: string; updates: Record<string, unknown>[] },
        foundryClient
      );
    case 'delete_tokens':
      return handleDeleteTokens(
        args as { sceneId?: string; ids?: string[]; deleteAll?: boolean },
        foundryClient
      );

    // Generation tools
    case 'generate_npc':
      return handleGenerateNPC(args as { level?: number; race?: string; class?: string }, foundryClient);
    case 'generate_loot':
      return handleGenerateLoot(args as { challengeRating?: number; treasureType?: string }, foundryClient);
    case 'lookup_rule':
      if (!('query' in args) || typeof args.query !== 'string') {
        throw new Error('Missing required parameter: query');
      }
      return handleLookupRule(args as { query: string; system?: string }, foundryClient);

    // Diagnostics tools
    case 'get_recent_logs':
      return handleGetRecentLogs(args, diagnosticsClient);
    case 'search_logs':
      if (!('query' in args) || typeof args.query !== 'string') {
        throw new Error('Missing required parameter: query');
      }
      return handleSearchLogs(args as { query: string; level?: string; limit?: number }, diagnosticsClient);
    case 'get_system_health':
      return handleGetSystemHealth(args, diagnosticsClient);
    case 'diagnose_errors':
      return handleDiagnoseErrors(args as { category?: string }, diagnosticSystem);
    case 'get_health_status':
      return handleGetHealthStatus(args, foundryClient, diagnosticsClient);

    default:
      throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
  }
}

/**
 * Routes resource requests to appropriate handlers
 */
export async function routeResourceRequest(
  uri: string,
  foundryClient: FoundryClient,
  diagnosticsClient: DiagnosticsClient
) {
  logger.debug(`Routing resource request: ${uri}`);
  return handleReadResource(uri, foundryClient, diagnosticsClient);
}