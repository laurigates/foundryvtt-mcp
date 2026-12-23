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
    const background = scene.background ?? scene.img;
    const grid = scene.grid;
    const backgroundLine = background ? `\n**Background Image:** ${background}` : '';
    const gridLine = grid
      ? grid.type === 0
        ? '\n**Grid:** Gridless'
        : `\n**Grid:** Type ${grid.type}, ${grid.size} px per cell, ${grid.distance}${grid.units ? ` ${grid.units}` : ''} per cell`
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
**Dimensions:** ${scene.width} x ${scene.height} pixels${backgroundLine}${gridLine}
**Padding:** ${scene.padding * 100}%
**Global Light:** ${scene.globalLight ? 'Enabled' : 'Disabled'}
**Darkness Level:** ${typeof scene.darkness === 'number' ? `${Math.round(scene.darkness * 100)}%` : 'Unavailable'}

**Description:** ${scene.description || 'No description available.'}`,
        },
      ],
    };
  });
}
