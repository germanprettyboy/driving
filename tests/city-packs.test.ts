import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readPack, type CityIndex } from '../src/city/tile.ts';
import type { TimetableData } from '../src/city/timetable.ts';
import { CITIES } from '../src/config.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { check, checkTrams, nothing } from './city-check.ts';

/** What the surveys and maps say about the two cities, as a check that nothing got lost on the way into the packs. */
const EXPECTED: Record<string, { houses: number; dormers: number; trees: number; hedges: number; tracks: number; wide: number }> = {
  munich: { houses: 500_000, dormers: 200_000, trees: 2_500_000, hedges: 1_000_000, tracks: 1000, wide: 130_000 },
  heidelberg: { houses: 200_000, dormers: 30_000, trees: 900_000, hedges: 400_000, tracks: 500, wide: 15_000 },
};

describe.each(Object.keys(CITIES))('the packs of %s', (id) => {
  const folder = `public/${id}/`;
  const index = JSON.parse(readFileSync(`${folder}index.json`, 'utf8')) as CityIndex;

  it('hold no mistakes, and everything that was measured', { timeout: 600_000 }, () => {
    const count = nothing();
    const wrong: string[] = [];
    for (let y = index.top; y < index.bottom; y += index.pack) {
      for (let x = index.left; x < index.right; x += index.pack) {
        const file = `${folder}${x / index.pack}_${y / index.pack}.bin`;
        expect(existsSync(file), file).toBe(true);
        for (const tile of readPack(gunzipSync(readFileSync(file)), index, (x - index.left) / index.tile, (y - index.top) / index.tile, index.tile * M)) wrong.push(...check(tile, index, count));
      }
    }
    expect(wrong.slice(0, 20)).toEqual([]);
    const expected = EXPECTED[id];
    // Motorways with three lanes and more for each direction are what one sees first.
    const wide = [...count.lanes].filter(([kind]) => /^motorway [3-9]\+0/.test(kind)).reduce((sum, [, metres]) => sum + metres, 0);
    expect(count.houses).toBeGreaterThan(expected.houses);
    expect(count.dormers).toBeGreaterThan(expected.dormers);
    expect(count.trees).toBeGreaterThan(expected.trees);
    expect(count.hedges).toBeGreaterThan(expected.hedges);
    expect(count.tracks.size).toBeGreaterThan(expected.tracks);
    expect(wide).toBeGreaterThan(expected.wide);
    // Every way of every tram leads over tracks that the tiles know.
    expect(checkTrams(JSON.parse(readFileSync(`${folder}trams.json`, 'utf8')) as TimetableData, count.tracks)).toEqual([]);
  });
});
