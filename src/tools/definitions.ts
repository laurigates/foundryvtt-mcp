/**
 * @fileoverview Tool definitions for FoundryVTT MCP Server
 * 
 * This module contains all tool schema definitions organized by category.
 * Tools are separated into logical groups for better maintainability.
 */

/**
 * Dice rolling tool definitions
 */
export const diceTools = [
  {
    name: 'roll_dice',
    description: 'Roll dice using standard RPG notation (e.g., 1d20, 3d6+4)',
    inputSchema: {
      type: 'object',
      properties: {
        formula: {
          type: 'string',
          description: 'Dice formula (e.g., "1d20+5", "3d6")',
        },
        reason: {
          type: 'string',
          description: 'Optional reason for the roll',
        },
      },
      required: ['formula'],
    },
  },
];

/**
 * Actor management tool definitions
 */
export const actorTools = [
  {
    name: 'search_actors',
    description: 'Search for actors (characters, NPCs) in FoundryVTT',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query for actor names',
        },
        type: {
          type: 'string',
          description: 'Actor type filter (character, npc, etc.)',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results to return',
          default: 10,
        },
      },
    },
  },
  {
    name: 'get_actor_details',
    description: 'Get detailed information about a specific actor',
    inputSchema: {
      type: 'object',
      properties: {
        actorId: {
          type: 'string',
          description: 'The ID of the actor to retrieve',
        },
      },
      required: ['actorId'],
    },
  },
  {
    name: 'ensure_actor',
    description:
      'Find an actor in the world by name, import it from compendiums if not in the world yet, or create an NPC with the specified size/stats if not found in any compendium.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Creature or NPC name (e.g. "Goblin", "Bugbear", "Red Dragon Wyrmling")',
        },
        type: {
          type: 'string',
          description: 'Actor type (default: "npc")',
          default: 'npc',
        },
        size: {
          type: 'string',
          description: 'Creature size if creating fallback: tiny, small, medium, large, huge, gargantuan',
          default: 'medium',
        },
        hp: {
          type: 'number',
          description: 'Hit points if creating a new actor',
        },
        ac: {
          type: 'number',
          description: 'Armor class if creating a new actor',
        },
        cr: {
          type: 'number',
          description: 'Challenge Rating if creating a new actor',
        },
        img: {
          type: 'string',
          description: 'Optional token/actor image path inside Foundry data',
        },
        createIfMissing: {
          type: 'boolean',
          description: 'Create a fallback NPC actor if not found in world or compendiums (default: true)',
          default: true,
        },
      },
      required: ['name'],
    },
  },
];

/**
 * Item management tool definitions
 */
export const itemTools = [
  {
    name: 'search_items',
    description: 'Search for items in FoundryVTT',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query for item names',
        },
        type: {
          type: 'string',
          description: 'Item type filter (weapon, armor, consumable, etc.)',
        },
        rarity: {
          type: 'string',
          description: 'Item rarity filter (common, uncommon, rare, etc.)',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results to return',
          default: 10,
        },
      },
    },
  },
];

/**
 * Scene management tool definitions
 */
export const sceneTools = [
  {
    name: 'list_scenes',
    description: 'List or search scenes (maps/battlemaps) in the FoundryVTT world',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional substring filter on scene name',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of scenes to return (default: 50)',
          default: 50,
        },
      },
    },
  },
  {
    name: 'get_scene_info',
    description:
      'Get full details about a scene (by sceneId, scene name, or "current"), including grid dimensions, background image path, existing tokens, journal pins/notes, and walls',
    inputSchema: {
      type: 'object',
      properties: {
        sceneId: {
          type: 'string',
          description: 'Optional scene ID or scene name. If omitted, returns the currently active scene.',
        },
      },
    },
  },
  {
    name: 'activate_scene',
    description: 'Set a scene as the active scene in FoundryVTT by ID or name',
    inputSchema: {
      type: 'object',
      properties: {
        sceneId: {
          type: 'string',
          description: 'Scene ID or scene name to activate',
        },
      },
      required: ['sceneId'],
    },
  },
  {
    name: 'place_tokens',
    description:
      'Place one or more creature/NPC tokens onto a scene using grid coordinates (gridCol, gridRow) or pixel coordinates (x, y). Automatically resolves or imports the actor by name if actorId is omitted.',
    inputSchema: {
      type: 'object',
      properties: {
        sceneId: {
          type: 'string',
          description: 'Scene ID, scene name, or "current" (defaults to "current")',
          default: 'current',
        },
        tokens: {
          type: 'array',
          description: 'List of tokens to place on the scene',
          items: {
            type: 'object',
            properties: {
              name: {
                type: 'string',
                description: 'Display name for the token (e.g. "Goblin 1", "Klarg")',
              },
              actorName: {
                type: 'string',
                description: 'Canonical monster/actor name to resolve/import (e.g. "Goblin", "Bugbear"). Defaults to name.',
              },
              actorId: {
                type: 'string',
                description: 'Optional explicit Foundry Actor ID',
              },
              gridCol: {
                type: 'number',
                description: '0-indexed grid column (X square from left edge of scene)',
              },
              gridRow: {
                type: 'number',
                description: '0-indexed grid row (Y square from top edge of scene)',
              },
              x: {
                type: 'number',
                description: 'Optional top-left pixel X coordinate (used if gridCol is not provided)',
              },
              y: {
                type: 'number',
                description: 'Optional top-left pixel Y coordinate (used if gridRow is not provided)',
              },
              width: {
                type: 'number',
                description: 'Token width in grid squares (default: from actor prototype token or 1)',
              },
              height: {
                type: 'number',
                description: 'Token height in grid squares (default: from actor prototype token or 1)',
              },
              count: {
                type: 'number',
                description: 'Number of copies to place starting at this square (default: 1)',
                default: 1,
              },
              hidden: {
                type: 'boolean',
                description: 'Whether the token starts hidden from players (default: false)',
                default: false,
              },
              disposition: {
                type: 'number',
                description: 'Token disposition: -1 = Hostile (default), 0 = Neutral, 1 = Friendly',
                default: -1,
              },
              elevation: {
                type: 'number',
                description: 'Token elevation in feet (default: 0)',
                default: 0,
              },
              rotation: {
                type: 'number',
                description: 'Token rotation in degrees (default: 0)',
                default: 0,
              },
            },
          },
        },
      },
      required: ['tokens'],
    },
  },
  {
    name: 'update_tokens',
    description: 'Move or update existing tokens on a scene by token ID',
    inputSchema: {
      type: 'object',
      properties: {
        sceneId: {
          type: 'string',
          description: 'Scene ID, scene name, or "current"',
          default: 'current',
        },
        updates: {
          type: 'array',
          description: 'List of token updates (each requires id or _id)',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Token ID to update' },
              name: { type: 'string' },
              gridCol: { type: 'number', description: 'New 0-indexed grid column' },
              gridRow: { type: 'number', description: 'New 0-indexed grid row' },
              x: { type: 'number' },
              y: { type: 'number' },
              hidden: { type: 'boolean' },
              elevation: { type: 'number' },
              rotation: { type: 'number' },
              disposition: { type: 'number' },
            },
            required: ['id'],
          },
        },
      },
      required: ['updates'],
    },
  },
  {
    name: 'delete_tokens',
    description: 'Delete specific tokens by ID (or clear all tokens when deleteAll=true) from a scene',
    inputSchema: {
      type: 'object',
      properties: {
        sceneId: {
          type: 'string',
          description: 'Scene ID, scene name, or "current"',
          default: 'current',
        },
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of token IDs to delete',
        },
        deleteAll: {
          type: 'boolean',
          description: 'If true, removes all tokens from the scene',
          default: false,
        },
      },
    },
  },
];

/**
 * Content generation tool definitions
 */
export const generationTools = [
  {
    name: 'generate_npc',
    description: 'Generate a random NPC with stats and background',
    inputSchema: {
      type: 'object',
      properties: {
        level: {
          type: 'number',
          description: 'Character level (1-20)',
          minimum: 1,
          maximum: 20,
          default: 1,
        },
        race: {
          type: 'string',
          description: 'Character race (optional)',
        },
        class: {
          type: 'string',
          description: 'Character class (optional)',
        },
      },
    },
  },
  {
    name: 'generate_loot',
    description: 'Generate random loot for encounters',
    inputSchema: {
      type: 'object',
      properties: {
        challengeRating: {
          type: 'number',
          description: 'Challenge rating for loot generation',
          minimum: 0,
          maximum: 30,
        },
        treasureType: {
          type: 'string',
          description: 'Type of treasure (hoard, individual, etc.)',
        },
      },
    },
  },
  {
    name: 'lookup_rule',
    description: 'Look up game rules and mechanics',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Rule or mechanic to look up',
        },
        system: {
          type: 'string',
          description: 'Game system (D&D 5e, Pathfinder, etc.)',
        },
      },
      required: ['query'],
    },
  },
];

/**
 * Diagnostics and logging tool definitions
 */
export const diagnosticsTools = [
  {
    name: 'get_recent_logs',
    description: 'Get recent log entries from FoundryVTT',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Number of log entries to retrieve',
          default: 20,
          minimum: 1,
          maximum: 100,
        },
        level: {
          type: 'string',
          description: 'Log level filter (debug, info, warn, error)',
          enum: ['debug', 'info', 'warn', 'error'],
        },
        since: {
          type: 'string',
          description: 'Get logs since this timestamp (ISO format)',
        },
      },
    },
  },
  {
    name: 'search_logs',
    description: 'Search through FoundryVTT logs',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query for log contents',
        },
        level: {
          type: 'string',
          description: 'Log level filter',
          enum: ['debug', 'info', 'warn', 'error'],
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results',
          default: 50,
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_system_health',
    description: 'Get system health and performance metrics',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'diagnose_errors',
    description: 'Diagnose and analyze system errors',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: 'Error category to focus on',
        },
      },
    },
  },
  {
    name: 'get_health_status',
    description: 'Get comprehensive health status of FoundryVTT server',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

/**
 * Get all tool definitions combined
 */
export function getAllTools() {
  return [
    ...diceTools,
    ...actorTools,
    ...itemTools,
    ...sceneTools,
    ...generationTools,
    ...diagnosticsTools,
  ];
}

/**
 * Get modernized tool definitions from registry (when available)
 */
export async function getModernizedTools() {
  try {
    const { toolRegistry } = await import('./registry.js');
    const modernTools = toolRegistry.getToolDefinitions();
    
    // Filter out tools that have been modernized to avoid duplicates
    const modernToolNames = new Set(modernTools.map(tool => tool.name));
    const legacyTools = getAllTools().filter(tool => !modernToolNames.has(tool.name));
    
    return [
      ...modernTools,
      ...legacyTools,
    ];
  } catch (error) {
    // Fallback to legacy definitions if registry is not available
    return getAllTools();
  }
}