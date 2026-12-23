import { z } from 'zod';
import type { FoundryScene, WorldScene } from './types.js';

// Keep these optional: some payloads omit the grid instead of reporting defaults.
const SceneGridSchema = z.object({
  type: z.number().int().nonnegative(),
  size: z.number().nonnegative(),
  color: z.string(),
  alpha: z.number(),
  distance: z.number().nonnegative(),
  units: z.string(),
});
const SceneEnvironmentSchema = z.object({
  darknessLevel: z.number().optional().catch(undefined),
  globalLight: z.object({ enabled: z.boolean() }).optional().catch(undefined),
});
const SceneBackgroundSchema = z.object({
  src: z.string().refine((value) => value.trim().length > 0),
});

export function readSceneGrid(value: unknown): FoundryScene['grid'] {
  return SceneGridSchema.safeParse(value).data;
}

export function readSceneBackground(value: unknown): string | undefined {
  return SceneBackgroundSchema.safeParse(value).data?.src;
}

/**
 * Scene lighting from the source document: under `environment` in v13 and v14,
 * at the top level in older builds (#344). `darkness` is left out when the
 * scene has neither, so the caller can say so.
 */
function sceneLighting(s: WorldScene): Pick<FoundryScene, 'globalLight' | 'darkness'> {
  const environment = SceneEnvironmentSchema.safeParse(s.environment).data;
  const lighting: Pick<FoundryScene, 'globalLight' | 'darkness'> = {
    globalLight: environment?.globalLight?.enabled ?? s.globalLight === true,
  };
  const darkness = environment?.darknessLevel ?? s.darkness;
  if (typeof darkness === 'number') {
    lighting.darkness = darkness;
  }
  return lighting;
}

export function worldSceneToFoundry(s: WorldScene): FoundryScene {
  const scene: FoundryScene = {
    _id: s._id,
    name: s.name,
    active: s.active,
    navigation: s.navigation,
    width: s.width,
    height: s.height,
    padding: s.padding,
    shiftX: 0,
    shiftY: 0,
    ...sceneLighting(s),
  };
  const levels = Array.isArray(s.levels) ? s.levels : [];
  const initialLevel = s.initialLevel
    ? levels.find((level) => level?._id === s.initialLevel)
    : levels[0];
  // v14 moved backgrounds to levels. Never substitute a different level for
  // an initial level that's missing or has no configured background.
  const hasLevels = levels.length > 0 || Boolean(s.initialLevel);
  if (!hasLevels && s.img) {
    scene.img = s.img;
  }
  const background = readSceneBackground(hasLevels ? initialLevel?.background : s.background);
  if (background !== undefined) {
    scene.background = background;
  }
  const grid = readSceneGrid(s.grid);
  if (grid !== undefined) {
    scene.grid = grid;
  }
  const desc = s.flags?.description;
  if (typeof desc === 'string') {
    scene.description = desc;
  }
  return scene;
}
