/**
 * @fileoverview Scene management tool handlers
 *
 * Handles scene information retrieval and management.
 */

import type { FoundryClient } from '../../foundry/client.js';
import { withToolError } from './utils.js';

/**
 * Handles scene information requests
 */
export async function handleGetSceneInfo(
  args: {
    sceneId?: string;
  },
  foundryClient: FoundryClient,
) {
  const { sceneId } = args;

  return withToolError('get scene info', async () => {
    const scene = await foundryClient.getCurrentScene(sceneId);
    const gridSize = scene.grid?.size ?? 100;
    const cols = Math.ceil(scene.width / gridSize);
    const rows = Math.ceil(scene.height / gridSize);
    const bgLine =
      scene.background || scene.img
        ? `\n**Background Image:** ${scene.background ?? scene.img}`
        : '';
    const gridLine = scene.grid
      ? `\n**Grid:** ${gridSize}px (${cols} cols x ${rows} rows, ${scene.grid.distance}${scene.grid.units} per square)`
      : '';
    const tokensSection =
      scene.tokens && scene.tokens.length > 0
        ? `\n\n**Tokens (${scene.tokens.length}):**\n` +
          scene.tokens
            .map(
              (t) =>
                `- **${t.name}** (\`${t._id}\`) at grid (${Math.round((t.x / gridSize) * 100) / 100}, ${Math.round((t.y / gridSize) * 100) / 100}) [px: ${t.x}, ${t.y}]${t.hidden ? ' [HIDDEN]' : ''}`,
            )
            .join('\n')
        : '';
    const roomAreasSection =
      scene.roomAreas && scene.roomAreas.length > 0
        ? `\n\n**Room Areas (wall-bounded flood-fill from map pins):**\n` +
          scene.roomAreas
            .map(
              (r) =>
                `- **${r.label}** (pin: ${r.pinCol}, ${r.pinRow}) — cols [${r.colRange[0]}..${r.colRange[1]}], rows [${r.rowRange[0]}..${r.rowRange[1]}], recommendedCells: ${JSON.stringify(r.recommendedCells.slice(0, 12))}`,
            )
            .join('\n')
        : '';

    return {
      content: [
        {
          type: 'text',
          text: `🗺️ **Scene Information**
**Name:** ${scene.name}
**ID:** ${scene._id}
**Active:** ${scene.active ? 'Yes' : 'No'}
**Navigation:** ${scene.navigation ? 'Enabled' : 'Disabled'}
**Dimensions:** ${scene.width} x ${scene.height} pixels
**Padding:** ${scene.padding * 100}%
**Global Light:** ${scene.globalLight ? 'Enabled' : 'Disabled'}
**Darkness Level:** ${scene.darkness * 100}%${gridLine}${bgLine}

**Description:** ${scene.description || 'No description available.'}${tokensSection}${roomAreasSection}`,
        },
      ],
    };
  });
}

/**
 * Lists all scenes in the world with ID, name, active status, dimensions, and grid size.
 */
export async function handleListScenes(
  args: { query?: string; limit?: number },
  foundryClient: FoundryClient,
) {
  const { query, limit = 50 } = args;

  return withToolError('list scenes', async () => {
    let scenes = foundryClient.getScenes();
    if (query) {
      const q = query.toLowerCase();
      scenes = scenes.filter((s) => s.name.toLowerCase().includes(q));
    }
    const sliced = scenes.slice(0, limit);
    const lines = sliced.map((s) => {
      const gridSize = typeof s.grid?.size === 'number' ? s.grid.size : 100;
      const cols = Math.ceil(s.width / gridSize);
      const rows = Math.ceil(s.height / gridSize);
      const tokenCount = Array.isArray(s.tokens) ? s.tokens.length : 0;
      const noteCount = Array.isArray(s.notes) ? s.notes.length : 0;
      return `- **${s.name}** (\`${s._id}\`)${s.active ? ' [ACTIVE]' : ''} — ${s.width}x${s.height}px, grid ${gridSize}px (${cols}x${rows}), ${tokenCount} tokens, ${noteCount} notes`;
    });

    return {
      content: [
        {
          type: 'text',
          text: `🗺️ **World Scenes (${sliced.length}/${scenes.length})**\n\n${lines.join('\n') || 'No scenes found.'}`,
        },
      ],
    };
  });
}

/**
 * Activates a scene by ID or name.
 */
export async function handleActivateScene(args: { sceneId: string }, foundryClient: FoundryClient) {
  const { sceneId } = args;
  return withToolError('activate scene', async () => {
    const scene = await foundryClient.activateScene(sceneId);
    return {
      content: [
        {
          type: 'text',
          text: `🗺️ **Scene Activated:** ${scene.name} (\`${scene._id}\`)`,
        },
      ],
    };
  });
}
