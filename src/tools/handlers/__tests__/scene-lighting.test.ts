/** Scene lighting in `get_scene_info`, from raw scene documents of either shape (#344). */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
const { FoundryClient } = await import('../../../foundry/client.js');
const { handleGetSceneInfo } = await import('../scenes.js');

async function sceneText(lighting: Record<string, unknown>): Promise<string> {
  const client = new FoundryClient({ baseUrl: 'http://localhost:30000' });
  const scene = { _id: 'sceneaaaaaaaaaaa', name: 'Level 8', active: true, padding: 0, ...lighting };
  Object.assign(client, { worldData: { scenes: [scene] } });
  const { content } = await handleGetSceneInfo({}, client);
  return content[0]?.text ?? '';
}

describe('get_scene_info lighting', () => {
  it('reads environment.darknessLevel and environment.globalLight.enabled', async () => {
    const text = await sceneText({
      environment: { darknessLevel: 0.35, globalLight: { enabled: true } },
    });
    expect(text).toContain('**Darkness Level:** 35%');
    expect(text).toContain('**Global Light:** Enabled');
  });

  it('prefers environment over leftover top-level fields', async () => {
    const text = await sceneText({
      darkness: 1,
      globalLight: true,
      environment: { darknessLevel: 0, globalLight: { enabled: false } },
    });
    expect(text).toContain('**Darkness Level:** 0%');
    expect(text).toContain('**Global Light:** Disabled');
  });

  it('falls back to the top-level fields of older builds', async () => {
    const text = await sceneText({ darkness: 0.5, globalLight: true });
    expect(text).toContain('**Darkness Level:** 50%');
    expect(text).toContain('**Global Light:** Enabled');
  });

  it('says Unavailable, never NaN, when the scene reports no darkness', async () => {
    const text = await sceneText({});
    expect(text).toContain('**Darkness Level:** Unavailable');
    expect(text).not.toContain('NaN');
  });
});
