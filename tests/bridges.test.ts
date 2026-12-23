import { describe, expect, it } from 'vitest';
import { Senses } from '../src/ai/senses.ts';
import { Streets } from '../src/ai/streets.ts';
import { MapTerrain } from '../src/ai/terrain.ts';
import { TravelMap } from '../src/ai/travel-map.ts';
import { STEP } from '../src/config.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { CATALOG, GARAGE } from '../src/data.ts';
import { cutAway } from '../src/map/bridges.ts';
import { readMap } from '../src/map/load.ts';
import { createPolygon, signedArea } from '../src/physics/polygon.ts';
import { NO_INPUT } from '../src/physics/vehicle.ts';
import { World } from '../src/sim/world.ts';
import { info, load, road, tiled } from './helpers.ts';

const SIZE = 300;
const autobahn = road('autobahn', [[100, 1000], [5900, 1000]]);
const bridge = road('city', [[3000, 40], [3000, 1960]], { bridge: true });
const player = { type: 'player', x: 200, y: 200, point: true };
const map = load({ roads: [autobahn, bridge], spawns: [player] }, SIZE);

function drive(x: number, y: number, vx: number, vy: number, seconds: number): World {
  const world = new World(map, CATALOG, GARAGE.specs);
  const { body } = world.player;
  Object.assign(body, { x, y, previousX: x, previousY: y, angle: Math.atan2(vy, vx), vx: vx * M, vy: vy * M });
  for (let t = 0; t < seconds; t += STEP) {
    Object.assign(body, { vx: vx * M, vy: vy * M, spin: 0 });
    world.step(NO_INPUT, STEP);
  }
  return world;
}

describe('bridges', () => {
  it('lead over an Autobahn without a junction', () => {
    expect(map.junctions).toHaveLength(0);
    expect(map.bridges).toHaveLength(1);
    const [{ over, under, from, to }] = map.bridges;
    expect([over.kind, under.kind]).toEqual(['city', 'autobahn']);
    expect((to - from) / M).toBeGreaterThan(20);
    expect((to - from) / M).toBeLessThan(40);
  });

  it('are asked for by the map: without them a crossing is still a mistake', () => {
    const { problems } = readMap('test', info, tiled({ roads: [autobahn, road('city', [[3000, 40], [3000, 1960]])], spawns: [player] }, SIZE), CATALOG);
    expect(problems.join('\n')).toMatch(/crosses Autobahn/);
  });

  it('let an Autobahn pass over other roads', () => {
    const high = load({ roads: [road('autobahn', [[100, 1000], [5900, 1000]], { bridge: true }), road('city', [[3000, 40], [3000, 1960]])], spawns: [player] }, SIZE);
    expect(high.bridges[0].over.kind).toBe('autobahn');
  });

  it('carry cars across and let others pass below, without a scratch', () => {
    const across = drive(3000 + 33, 300, 0, 15, 4.2);
    expect(across.player.body.y).toBeGreaterThan(1400);
    expect(across.player.damage.version).toBe(0);
    const below = drive(2300, 1000 + 80, 30, 0, 2.4);
    expect(below.player.body.x).toBeGreaterThan(3600);
    expect(below.player.damage.version).toBe(0);
  });

  it('keep cars on the deck: parapets stop them, and nobody drives through the abutments', () => {
    const world = drive(3000, 960, 0, 5, 0.1);
    expect(world.player.body.up).toBe(false);
    // Coming along the road above it is up, and stays on the bridge.
    const high = drive(3000, 700, 0, 12, 1.2);
    expect(high.player.body.up).toBe(true);
    for (let i = 0; i < 90; i++) {
      Object.assign(high.player.body, { vx: 10 * M });
      high.step(NO_INPUT, STEP);
    }
    expect(high.player.body.x).toBeLessThan(3000 + map.bridges[0].half);
    const low = drive(2700, 1060, 15, 0, 1);
    expect(low.player.body.up).toBe(false);
    for (let i = 0; i < 90; i++) {
      Object.assign(low.player.body, { vx: 0, vy: 10 * M });
      low.step(NO_INPUT, STEP);
    }
    expect(low.player.body.y).toBeLessThan(map.bridges[0].to + 40);
  });

  it('keep cars above and below apart', () => {
    const world = new World(map, CATALOG, GARAGE.specs);
    const spec = GARAGE.spec('aal');
    const above = world.addVehicle(spec, 3000, 1080, Math.PI / 2);
    expect(above.body.up).toBe(true);
    const { body } = world.player;
    Object.assign(body, { x: 2300, previousX: 2300, y: 1080, previousY: 1080, angle: 0 });
    let closest = Infinity;
    for (let i = 0; i < 150; i++) {
      Object.assign(body, { vx: 30 * M, vy: 0, spin: 0 });
      world.step(NO_INPUT, STEP);
      closest = Math.min(closest, Math.hypot(body.x - above.body.x, body.y - above.body.y));
    }
    expect(closest).toBeLessThan(20);
    expect(world.player.damage.version).toBe(0);
    expect(above.body.x).toBe(3000);
  });

  it('do not bother drivers: those above and those below see a free way', () => {
    const world = new World(map, CATALOG, GARAGE.specs);
    const { body } = world.player;
    const senses = new Senses(world.physics);
    const free = (x: number, y: number, angle: number): number => {
      Object.assign(body, { x, y, angle });
      world.levels.update(body);
      senses.look(body, 60 * M, null);
      return senses.timeToHit(angle, 20 * M, 2);
    };
    expect(free(3033, 500, Math.PI / 2)).toBe(2);
    expect(free(2600, 1080, 0)).toBe(2);
  });

  it('are painted once: nothing of the road below shows on the deck', () => {
    const [{ over, from, to }] = map.bridges;
    const { x, y } = over.path.at((from + to) / 2);
    const own = map.markings.paints.filter(({ points, road: id }) => id !== over.id && signedArea(points) !== 0
      && points.every((p) => Math.abs(p.x - x) < 60 && Math.abs(p.y - y) < 200));
    expect(own).toEqual([]);
    expect(map.surfaces.at(x, y)).toBe('asphalt');
  });

  it('can be found by the police, above as well as below', () => {
    const terrain = new MapTerrain(map, CATALOG, []);
    const travel = new TravelMap(terrain);
    travel.begin({ x: 4500, y: 1080 }, 1e6);
    travel.advance(1e7);
    const way = travel.way(1500, 1080, 200 * M);
    expect(way.at(-1)?.x).toBeGreaterThan(4400);
    expect(way.every(({ y }) => Math.abs(y - 1000) < 260)).toBe(true);
    travel.begin({ x: 3033, y: 1900 }, 1e6);
    travel.advance(1e7);
    const across = travel.way(3033, 100, 100 * M);
    expect(across.length).toBeGreaterThan(0);
    expect(across.every(({ x }) => Math.abs(x - 3000) < 130)).toBe(true);
    // Somebody below is already on the way out.
    expect(terrain.standing({ x: 3000, y: 1080, vx: 100, vy: 0, up: false, span: true }).x).toBeGreaterThan(3100);
    expect(new Streets(map).at(3000, 1080, 100, 0)?.road.kind).toBe('autobahn');
  });
});

describe('cutAway', () => {
  const square = (x: number, y: number, size: number): { x: number; y: number }[] => [{ x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size }];
  const area = (pieces: { x: number; y: number }[][]): number => pieces.reduce((sum, points) => sum + Math.abs(signedArea(points)), 0);

  it('leaves everything but the hole', () => {
    expect(area(cutAway(square(0, 0, 10), createPolygon(square(4, 4, 2))))).toBeCloseTo(96);
    expect(area(cutAway(square(0, 0, 10), createPolygon(square(5, 5, 20))))).toBeCloseTo(75);
    expect(cutAway(square(0, 0, 10), createPolygon(square(20, 0, 5)))).toEqual([square(0, 0, 10)]);
    expect(cutAway(square(4, 4, 2), createPolygon(square(0, 0, 10)))).toEqual([]);
  });
});
