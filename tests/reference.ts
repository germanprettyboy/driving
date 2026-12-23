import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect } from 'vitest';
import { CATALOG } from '../src/data.ts';
import type { GameMap } from '../src/map/types.ts';
import type { Paint } from '../src/markings/paint.ts';
import { rasterise } from '../src/markings/raster.ts';
import { decodePng, encodePng } from '../tools/png.ts';

const FOLDER = 'tests/reference';
const RESULTS = 'test-results';
const GROUND: Record<string, string> = {
  asphalt: '#3e4044', pavement: '#9c988e', setts: '#7d7a75', kerb: '#c6c0b2', gutter: '#6c6a68', grass: '#4e7040', dirt: '#8a7048',
  concrete: '#8c8a84', cobble: '#75716b', paving: '#a39a8a',
};

export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Draws roads and markings of a map, without textures. */
export function drawRoads(map: GameMap, { x, y, width, height }: Frame): Uint8Array {
  const { colours } = CATALOG.markings;
  const rgba = new Uint8Array(width * height * 4);
  const flat = (shapes: Paint['points'][], colour: string): void => {
    const paints = shapes.map((points): Paint => ({ points, colour: 'patch', layer: 0, wear: 0 }));
    rasterise(rgba, width, height, x, y, paints, { ...colours, patch: colour });
  };
  flat([[{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]], '#4e7040');
  for (const { surface, polygons } of map.ground) flat(polygons, GROUND[surface] ?? '#ff00ff');
  rasterise(rgba, width, height, x, y, map.markings.paints, colours);
  return rgba;
}

/**
 * Compares with the picture in tests/reference. After an intended change run
 * `UPDATE_PICTURES=1 npm test` and look at the new pictures before committing them.
 */
export function expectPicture(name: string, { width, height }: Frame, rgba: Uint8Array): void {
  const file = `${FOLDER}/${name}.png`;
  if (process.env.UPDATE_PICTURES) {
    mkdirSync(FOLDER, { recursive: true });
    writeFileSync(file, encodePng(width, height, rgba));
    return;
  }
  expect(existsSync(file), `${file} is missing`).toBe(true);
  const wanted = decodePng(readFileSync(file));
  expect([wanted.width, wanted.height]).toEqual([width, height]);
  let different = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i] !== wanted.rgba[i] || rgba[i + 1] !== wanted.rgba[i + 1] || rgba[i + 2] !== wanted.rgba[i + 2]) different++;
  }
  if (different > 0) {
    mkdirSync(RESULTS, { recursive: true });
    writeFileSync(`${RESULTS}/${name}.png`, encodePng(width, height, rgba));
  }
  expect(different, `pixels differ, see ${RESULTS}/${name}.png`).toBe(0);
}
