import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { readPack, type CityIndex } from '../src/city/tile.ts';
import { CITIES } from '../src/config.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { CATALOG } from '../src/data.ts';

vi.stubEnv('CITY', 'heidelberg');
const { CityLab, INDEX: HERE } = await import('./city-lab.ts');
const FOLDER = 'public/heidelberg/';
const INDEX = JSON.parse(readFileSync(`${FOLDER}index.json`, 'utf8')) as CityIndex;
const START = CITIES.heidelberg.start;

describe('the second city', () => {
  it('covers 20 x 20 km without a gap and names its source', { timeout: 120_000 }, () => {
    expect(HERE).toEqual(INDEX);
    expect([INDEX.right - INDEX.left, INDEX.bottom - INDEX.top]).toEqual([20_000, 20_000]);
    let [streets, houses, trees] = [0, 0, 0];
    for (let y = INDEX.top; y < INDEX.bottom; y += INDEX.pack) {
      for (let x = INDEX.left; x < INDEX.right; x += INDEX.pack) {
        const file = `${FOLDER}${x / INDEX.pack}_${y / INDEX.pack}.bin`;
        expect(existsSync(file), file).toBe(true);
        for (const tile of readPack(gunzipSync(readFileSync(file)), INDEX, (x - INDEX.left) / INDEX.tile, (y - INDEX.top) / INDEX.tile, INDEX.tile * M)) {
          streets += tile.edges.length;
          houses += tile.houses.length;
          trees += tile.props.length;
        }
      }
    }
    expect(streets).toBeGreaterThan(20_000);
    expect(houses).toBeGreaterThan(80_000);
    expect(trees).toBeGreaterThan(200_000);
    const readme = readFileSync(`${FOLDER}README.md`, 'utf8');
    expect(readme).toContain('OpenStreetMap contributors');
    expect(readme).toContain('ODbL');
  });

  it('speaks of the same things as the game', () => {
    for (const kind of INDEX.props) expect(CATALOG.props[kind], kind).toBeDefined();
  });

  it('starts on a street, with room to drive and others around', { timeout: 60_000 }, () => {
    const lab = new CityLab(START.x, START.y, START.angle);
    expect(lab.world.surfaceAt(START.x, START.y).texture).toMatch(/asphalt|concrete|setts|cobble/);
    for (let i = 0; i < 240; i++) lab.step({ steer: 0, throttle: i < 60 ? 0.6 : 0, brake: i < 60 ? 0 : 1, handbrake: false });
    const { x, y } = lab.world.player.body;
    expect(Math.hypot(x - START.x, y - START.y)).toBeGreaterThan(2 * M);
    expect(lab.world.driver.health).toBe(100);
    expect(lab.world.traffic?.motorists.length).toBeGreaterThan(4);
  });
});
