import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import roofData from '../data/roofs.json';
import { CATALOG } from '../src/data.ts';
import { readMap } from '../src/map/load.ts';
import { parseRoofs } from '../src/map/roofs.ts';
import { insidePolygon } from '../src/map/shape.ts';
import type { GameMap } from '../src/map/types.ts';
import { decodePng } from '../tools/png.ts';
import { info, load, road, TestTrack, tiled } from './helpers.ts';

const spawns = [{ type: 'player', x: 30, y: 30, point: true }];
const roof = (type: string, x: number, y: number, more: object = {}): object => ({ type, x, y, point: true, ...more });
const problemsOf = (layers: Record<string, object[]>, region?: string): string =>
  readMap('test', { ...info, region }, tiled({ spawns, ...layers }), CATALOG).problems.join('\n');
const solid = (map: GameMap, x: number, y: number): boolean => map.colliders.some(({ xs, ys }) =>
  insidePolygon(x, y, xs.map((px, i) => ({ x: px, y: ys[i] }))));

describe('finished roofs', () => {
  const folder = new URL('../assets/roofs/', import.meta.url);

  it('each have a picture of exactly their size, and every picture has data', () => {
    const files = readdirSync(folder).filter((file) => file.endsWith('.png'));
    expect(files.sort()).toEqual([...CATALOG.roofs.keys()].map((id) => `${id}.png`).sort());
    for (const file of files) {
      const { width, height } = decodePng(readFileSync(new URL(file, folder)));
      expect(CATALOG.roofs.get(file.replace('.png', ''))).toMatchObject({ width, depth: height });
    }
  });

  it('are solid where the picture shows a roof and open beside L-shaped wings', () => {
    const map = load({ buildings: [roof('orange_l_hip', 1000, 1000)], spawns });
    expect(solid(map, 1000, 1000)).toBe(true);
    expect(solid(map, 1080, 1100)).toBe(true);
    expect(solid(map, 920, 1100)).toBe(false);
  });

  it('take their solid parts along when turned or mirrored', () => {
    const turned = load({ buildings: [roof('orange_l_hip', 1000, 1000, { rotation: 180 })], spawns });
    expect([solid(turned, 920, 900), solid(turned, 1080, 900)]).toEqual([true, false]);
    const mirrored = load({ buildings: [roof('orange_l_hip', 1000, 1000, { properties: [{ name: 'mirrored', value: true }] })], spawns });
    expect([solid(mirrored, 920, 1100), solid(mirrored, 1080, 1100)]).toEqual([true, false]);
  });

  it('stop a car', () => {
    const { colliders } = load({ buildings: [roof('red_gable', 900, 1000)], spawns });
    const track = new TestTrack('aal', colliders);
    Object.assign(track.vehicle.body, { x: 400, y: 1000 });
    track.run(4, { throttle: 1 });
    expect(track.vehicle.body.x).toBeLessThan(900 - 118 - 35);
  });

  it('let a car pass under the canopy of the fuel station, but not through its pillars or the shop', () => {
    const { colliders } = load({ buildings: [roof('fuel_station', 1000, 1000)], spawns });
    const cross = (y: number): number => {
      const track = new TestTrack('aal', colliders);
      Object.assign(track.vehicle.body, { x: 500, y });
      track.run(4, { throttle: 1 });
      return track.vehicle.body.x;
    };
    expect(cross(1100)).toBeGreaterThan(1240);
    expect(cross(1050)).toBeLessThan(860);
    expect(cross(860)).toBeLessThan(840);
  });

  it('cast longer shadows as towers than as houses', () => {
    const { buildings } = load({ buildings: [roof('red_gable', 400, 1000), roof('tower_dome', 1200, 1000)], spawns });
    expect(buildings[1].height).toBeGreaterThan(buildings[0].height * 2.5);
  });
});

describe('map check for roofs', () => {
  it('reports quarter turns, copies side by side and overlaps', () => {
    expect(problemsOf({ buildings: [roof('red_gable', 1000, 1000, { rotation: 90 })] })).toMatch(/turned by 180/);
    expect(problemsOf({ buildings: [roof('red_gable', 600, 1000), roof('red_gable', 900, 1000)] })).toMatch(/same roof as its neighbour/);
    expect(problemsOf({ buildings: [roof('red_gable', 600, 1000), roof('slate_hip', 700, 1000)] })).toMatch(/overlaps slate_hip/);
    expect(problemsOf({ buildings: [roof('red_gable', 600, 1000), roof('slate_hip', 900, 1000), roof('red_gable', 1200, 1000)] })).toBe('');
  });

  it('allows a neighbour in the corner of an L', () => {
    expect(problemsOf({ buildings: [roof('orange_l_hip', 1000, 1000), roof('us_garage', 900, 1125)] })).toBe('');
  });

  it('reports roofs that do not suit the region, stand on roads or on props', () => {
    expect(problemsOf({ buildings: [roof('us_ranch', 1000, 1000)] }, 'munich')).toMatch(/does not suit munich \(only american\)/);
    expect(problemsOf({ buildings: [roof('us_ranch', 1000, 1000)] })).toBe('');
    const street = road('city', [[0, 1050], [2000, 1050]]);
    expect(problemsOf({ roads: [street], buildings: [roof('us_ranch', 1000, 1000)] })).toMatch(/stands on road/);
    expect(problemsOf({ props: [{ type: 'lamp', x: 1000, y: 1000, point: true }], buildings: [roof('us_ranch', 1000, 1000)] })).toMatch(/stands on prop "lamp"/);
  });

  it('names wrong roof data', () => {
    const [first] = roofData;
    expect(() => parseRoofs([{ ...first, width_m: 0 }, first, { ...first, id: 'x', collision_m: [[0, 0, -1, 2]] }]))
      .toThrow(/red_gable\.width_m[\s\S]*used twice[\s\S]*x\.collision_m/);
  });
});
