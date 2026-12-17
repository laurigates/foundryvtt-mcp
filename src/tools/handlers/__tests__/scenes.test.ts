import { describe, expect, it, vi } from 'vitest';
import type { FoundryClient } from '../../../foundry/client.js';
import { worldSceneToFoundry } from '../../../foundry/scene-metadata.js';
import type { WorldScene } from '../../../foundry/types.js';
import { handleGetSceneInfo } from '../scenes.js';

const source: WorldScene = {
  _id: 'sceneaaaaaaaaaaa',
  name: 'North Gate',
  active: false,
  navigation: true,
  width: 1800,
  height: 1200,
  padding: 0.25,
  globalLight: false,
  darkness: 0,
  img: 'maps/legacy.webp',
  background: { src: 'maps/north-gate.webp' },
  grid: { type: 1, size: 100, color: '#000000', alpha: 0.2, distance: 5, units: 'ft' },
};

function fixture(scene: WorldScene) {
  const getCurrentScene = vi.fn().mockResolvedValue(worldSceneToFoundry(scene));
  const activateScene = vi.fn();
  const client = { getCurrentScene, activateScene } as unknown as FoundryClient;
  return { getCurrentScene, activateScene, client };
}

describe('get_scene_info metadata', () => {
  it('inspects a specified inactive scene without activating it and prefers background.src over img', async () => {
    const { client, getCurrentScene, activateScene } = fixture(source);
    const result = await handleGetSceneInfo({ sceneId: source._id }, client);
    const text = result.content[0]?.text;
    expect(getCurrentScene).toHaveBeenCalledWith(source._id);
    expect(activateScene).not.toHaveBeenCalled();
    expect(text).toContain('**Active:** No');
    expect(text).toContain('1800 x 1200 pixels');
    expect(text).toContain('**Background Image:** maps/north-gate.webp');
    expect(text).not.toContain('maps/legacy.webp');
    expect(text).toContain('100 px per cell, 5 ft per cell');
  });

  it('falls back to the legacy image path and does not invent an absent grid', async () => {
    const { background: _background, grid: _grid, ...olderScene } = source;
    const { client, getCurrentScene } = fixture(olderScene);
    const { content } = await handleGetSceneInfo({}, client);
    expect(getCurrentScene).toHaveBeenCalledWith(undefined);
    expect(content[0]?.text).toContain('maps/legacy.webp');
    expect(content[0]?.text).not.toContain('**Grid:**');
  });

  it('reports only the configured initial level background in v14', async () => {
    const { client } = fixture({
      ...source,
      initialLevel: 'entry',
      levels: [
        { _id: 'other', background: { src: 'maps/other-level.webp' } },
        { _id: 'entry', background: { src: 'maps/initial-level.webp' } },
      ],
    });
    const { content } = await handleGetSceneInfo({}, client);
    const text = content[0]?.text;
    expect(text).toContain('maps/initial-level.webp');
    expect(text).not.toContain('maps/other-level.webp');
    expect(text).not.toContain('maps/legacy.webp');
  });

  it('does not use a different level or legacy path when the initial level is unavailable', async () => {
    const { client } = fixture({
      ...source,
      initialLevel: 'unavailable',
      levels: [{ _id: 'other', background: { src: 'maps/other-level.webp' } }],
    });
    const { content } = await handleGetSceneInfo({}, client);
    expect(content[0]?.text).not.toContain('**Background Image:**');
  });

  it('does not present gridless scenes as a grid of cells', async () => {
    const { client } = fixture({ ...source, grid: { ...source.grid, type: 0 } });
    const { content } = await handleGetSceneInfo({}, client);
    expect(content[0]?.text).toContain('**Grid:** Gridless');
    expect(content[0]?.text).not.toContain('px per cell');
  });
});
