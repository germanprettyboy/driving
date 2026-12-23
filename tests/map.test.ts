import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STEP } from '../src/config.ts';
import { CATALOG, GARAGE } from '../src/data.ts';
import { readMap } from '../src/map/load.ts';
import { convexParts, insidePolygon, isConvex, roundCorners } from '../src/map/shape.ts';
import type { MapInfo } from '../src/map/types.ts';
import { signedArea } from '../src/physics/polygon.ts';
import { World } from '../src/sim/world.ts';
import { info, load, road, tiled } from './helpers.ts';

const player = { type: 'player', x: 250, y: 750, point: true };
const street = road('city', [[0, 1000], [2000, 1000]]);
const crossing = road('city', [[1000, 0], [1000, 2000]]);

describe('every map in the project', () => {
  for (const id of readdirSync('maps')) {
    it(`${id} is valid`, () => {
      const read = (file: string): unknown => JSON.parse(readFileSync(`maps/${id}/${file}`, 'utf8'));
      const { map, problems } = readMap(id, read('map.json') as MapInfo, read('map.tmj'), CATALOG);
      expect(problems).toEqual([]);
      expect(map).not.toBeNull();
    });
  }
});

describe('map loading', () => {
  it('derives junctions and ground from road lines', () => {
    const map = load({ roads: [street, crossing], spawns: [player] });
    expect(map.junctions).toHaveLength(1);
    expect(map.junctions[0]).toMatchObject({ x: 1000, y: 1000 });
    expect(map.surfaces.at(500, 1000)).toBe('asphalt');
    expect(map.surfaces.at(500, 1100)).toBe('pavement');
    expect(map.surfaces.at(500, 1150)).toBe('grass');
    // Asphalt wins over the pavement of the crossing road.
    expect(map.surfaces.at(1000, 1100)).toBe('asphalt');
  });

  it('turns rectangles the way Tiled does', () => {
    const building = { type: 'flat', x: 200, y: 100, width: 100, height: 20, rotation: 90 };
    const map = load({ buildings: [building], spawns: [player] });
    const xs = map.buildings[0].parts[0].map((p) => p.x);
    const ys = map.buildings[0].parts[0].map((p) => p.y);
    expect([Math.min(...xs), Math.max(...xs)].map(Math.round)).toEqual([180, 200]);
    expect([Math.min(...ys), Math.max(...ys)].map(Math.round)).toEqual([100, 200]);
  });

  it('lets a single road override its class', () => {
    const wide = { ...street, properties: [{ name: 'lanes', value: 3 }, { name: 'surface', value: 'cobble' }] };
    const [found] = load({ roads: [wide], spawns: [player] }).roads;
    expect(found.width).toBe(65 * 6);
    expect(found.surface).toBe('cobble');
  });

  it('reports every mistake with the object it belongs to', () => {
    const { problems } = readMap('test', info, tiled({
      roads: [{ ...street, type: 'motorwya' }, street],
      buildings: [{ type: 'flat', x: 250, y: 950, width: 150, height: 150 }],
      props: [{ type: 'unicorn', x: 5, y: 5, point: true }],
      spawns: [],
      weather: [],
    }), CATALOG);
    const text = problems.join('\n');
    expect(text).toContain('unknown class "motorwya"');
    expect(text).toContain('unknown class "unicorn"');
    expect(text).toContain('Unknown layer "weather"');
    expect(text).toContain('player');
  });

  it('notices buildings on roads and spawns inside buildings', () => {
    const { problems } = readMap('test', info, tiled({
      roads: [street],
      buildings: [{ type: 'flat', x: 225, y: 725, width: 150, height: 250 }],
      spawns: [player],
    }), CATALOG);
    expect(problems.join('\n')).toMatch(/stands on road/);
    expect(problems.join('\n')).toMatch(/inside a building/);
  });

  it('explains wrong tags, bus lanes without room and crossings on an Autobahn', () => {
    const { problems } = readMap('test', info, tiled({
      roads: [
        road('autobahn', [[0, 1000], [2000, 1000]]),
        road('city', [[1000, 0], [1000, 2000]], { tags: 'bus_lane, flying' }),
      ],
      markings: [{ type: 'signals', x: 100, y: 100, point: true }, { type: 'line_solid', x: 5, y: 5, point: true }],
      spawns: [player],
    }), CATALOG);
    const text = problems.join('\n');
    expect(text).toContain('unknown tag "flying"');
    expect(text).toContain('a bus lane needs at least 2 lanes');
    expect(text).toContain('only one-way ramps may join an Autobahn');
    expect(text).toContain('no junction near "signals"');
    expect(text).toContain('line_solid must be a line');
  });

  it('explains why a zebra crossing may not be there', () => {
    const problem = (kind: string, properties: Record<string, string | number> = {}, extra: object[] = []): string => readMap('test', info, tiled({
      roads: [road(kind, [[0, 1000], [2000, 1000]], properties), ...extra],
      markings: [{ type: 'zebra', x: 700, y: 1000, point: true }],
      spawns: [player],
    }), CATALOG).problems.join();
    expect(problem('city')).toBe('');
    expect(problem('residential')).toBe('');
    expect(problem('rural')).toContain('only allowed in towns');
    expect(problem('city_main')).toContain('one lane per direction');
    expect(problem('city', { tags: 'tram' })).toContain('tram tracks');
    expect(problem('city', {}, [road('city', [[1000, 0], [1000, 2000]])])).toContain('traffic lights');
  });

  it('keeps the end of a wide road inside the narrower road it joins', () => {
    const map = load({
      roads: [road('rural', [[0, 1000], [2000, 1000]]), road('city_main', [[1000, 1000], [1000, 2000]])],
      spawns: [player],
    });
    expect(map.surfaces.at(1000, 1090)).toBe('asphalt');
    expect(map.surfaces.at(1000, 910)).toBe('grass');
  });

  it('survives a file that is no map at all', () => {
    expect(readMap('test', info, { hello: 1 }, CATALOG).map).toBeNull();
    expect(readMap('test', info, null, CATALOG).map).toBeNull();
  });
});

describe('shapes', () => {
  it('rounds corners but keeps ends and junctions', () => {
    const line = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
    const round = roundCorners(line, false, 40);
    expect(round.length).toBeGreaterThan(6);
    expect(round[0]).toEqual(line[0]);
    expect(round.at(-1)).toEqual(line[2]);
    expect(round.some((p) => p.x > 99.9 && p.y < 0.1)).toBe(false);
    expect(roundCorners(line, false, 40, () => true)).toEqual(line);
  });

  it('cuts an L-shape into convex pieces of the same area', () => {
    const shape = [[0, 0], [60, 0], [60, 20], [20, 20], [20, 60], [0, 60]].map(([x, y]) => ({ x, y }));
    const parts = convexParts(shape);
    expect(parts.every(isConvex)).toBe(true);
    const area = parts.reduce((sum, part) => sum + Math.abs(signedArea(part)), 0);
    expect(area).toBeCloseTo(2000);
    expect(insidePolygon(40, 40, shape)).toBe(false);
  });
});

describe('world', () => {
  it('drives, hits things and stays on the map for minutes', () => {
    const map = load({
      roads: [street],
      props: [{ type: 'crate', x: 550, y: 750, point: true }, { type: 'lamp', x: 750, y: 750, point: true }],
      spawns: [player],
    });
    const world = new World(map, CATALOG, GARAGE.specs);
    let crashes = 0;
    for (let i = 0; i < 60 * 120; i++) {
      const steer = Math.sin(i / 90) * Math.sign(Math.sin(i / 700)) * 0.3;
      const reverse = i % 300 < 80;
      world.step({ steer, throttle: reverse ? 0 : 1, brake: reverse ? 1 : 0, handbrake: i % 400 < 40 }, STEP);
      crashes += world.events.length;
      world.events.length = 0;
    }
    expect(crashes).toBeGreaterThan(5);
    for (const { x, y, angle } of world.bodies) {
      expect(Number.isFinite(x + y + angle)).toBe(true);
      expect(x > -12 && y > -12 && x < map.width + 12 && y < map.height + 12).toBe(true);
    }
  });
});
