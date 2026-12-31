/**
 * Resource definitions for FoundryVTT MCP Server, and which of them a
 * transport mode offers.
 *
 * Like tools (see availability.ts), a resource is offered when the mode
 * configures a source for its primary capability in `RESOURCE_CAPABILITIES`.
 * One without a source is left out of resources/list and a direct read is
 * rejected with the reason: an empty list would read as an empty world (#333).
 */

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { RESOURCE_CAPABILITIES, sourceOrder } from '../foundry/capabilities.js';
import type { TransportMode } from '../foundry/transport.js';

export const statusResource = {
  uri: 'foundry://targets',
  name: 'Target sessions',
  description: 'Configured worlds, connection states and write permissions',
  mimeType: 'application/json',
};

export const resourceDefinitions = [
  {
    uri: 'foundry://actors',
    name: 'All Actors',
    description: 'List of all actors in the current world',
    mimeType: 'application/json',
  },
  {
    uri: 'foundry://items',
    name: 'All Items',
    description: 'List of all items in the current world',
    mimeType: 'application/json',
  },
  {
    uri: 'foundry://scenes',
    name: 'All Scenes',
    description: 'List of all scenes in the current world',
    mimeType: 'application/json',
  },
  {
    uri: 'foundry://scenes/current',
    name: 'Current Scene',
    description: 'Information about the currently active scene',
    mimeType: 'application/json',
  },
  {
    uri: 'foundry://journals',
    name: 'All Journals',
    description: 'List of all journal entries in the current world',
    mimeType: 'application/json',
  },
  {
    uri: 'foundry://users',
    name: 'Users',
    description: 'List of users and their online status',
    mimeType: 'application/json',
  },
  {
    uri: 'foundry://combat',
    name: 'Active Combat',
    description: 'Current active combat encounter state',
    mimeType: 'application/json',
  },
  {
    uri: 'foundry://world/settings',
    name: 'Game Settings',
    description: 'Current world and game system settings',
    mimeType: 'application/json',
  },
  {
    uri: 'foundry://system/diagnostics',
    name: 'System Diagnostics',
    description:
      'System health and diagnostic information (requires the REST bridge: FOUNDRY_API_KEY and FOUNDRY_REST_URL)',
    mimeType: 'application/json',
  },
];

export function getAllResources() {
  return resourceDefinitions;
}

/** Whether a resource belongs in resources/list and can be read in this mode. */
export function isResourceAvailable(uri: string, transport: TransportMode, named = false): boolean {
  if (uri === statusResource.uri && !named) {
    return false;
  }
  const primary = RESOURCE_CAPABILITIES[uri]?.[0];
  return primary !== undefined && sourceOrder(primary, transport).length > 0;
}

/** The resources that the configured MCP server can meaningfully offer. */
export function getAvailableResources(
  transport: TransportMode,
  named = false,
): typeof resourceDefinitions {
  const definitions = named ? [statusResource, ...resourceDefinitions] : resourceDefinitions;
  return definitions.filter((resource) => isResourceAvailable(resource.uri, transport, named));
}

/**
 * The ReadResource gate: returns when `uri` may be read, throws otherwise.
 *
 * @throws McpError `InvalidParams` for an unknown resource, `InvalidRequest`
 *   with the reason for one this mode cannot serve.
 */
export function assertResourceAvailable(
  uri: string,
  transport: TransportMode,
  named = false,
): void {
  if (RESOURCE_CAPABILITIES[uri] === undefined || (uri === statusResource.uri && !named)) {
    throw new McpError(ErrorCode.InvalidParams, `Unknown resource URI: ${uri}`);
  }
  if (isResourceAvailable(uri, transport, named)) {
    return;
  }
  throw new McpError(
    ErrorCode.InvalidRequest,
    transport === 'rest'
      ? `Resource "${uri}" requires the Socket.IO transport and is unavailable in REST mode.`
      : `Resource "${uri}" requires the REST bridge (FOUNDRY_API_KEY with FOUNDRY_REST_URL) and is unavailable in Socket.IO mode.`,
  );
}
