import { describe, expect, it } from 'vitest';
import { CATALOG } from '../src/data.ts';
import { openingAt, shiftAt } from '../src/map/flare.ts';
import { RoadPath } from '../src/map/road-path.ts';
import type { Control, GameMap, Road } from '../src/map/types.ts';
import { arrowPlaces, laneArrows } from '../src/markings/crossroads.ts';
import { dashesBetween, zonesOf } from '../src/markings/lines.ts';
import type { Paint, RoadLine } from '../src/markings/paint.ts';
import { rasterise } from '../src/markings/raster.ts';
import { EdgeLines } from '../src/sim/edge-lines.ts';
import { load, road } from './helpers.ts';
import { drawRoads, expectPicture } from './reference.ts';

const M = 20;
const spawns = [{ type: 'player', x: 30, y: 30, point: true }];
const across = (kind: string, properties = {}): object => road(kind, [[0, 1000], [2000, 1000]], properties);
const down = (kind: string, properties = {}): object => road(kind, [[1000, 0], [1000, 2000]], properties);

function linesOf(map: GameMap, role: RoadLine['role'], id = 1): RoadLine[] {
  return map.markings.lines.filter((line) => line.road === id && line.role === role).sort((a, b) => a.from - b.from);
}

describe('road path', () => {
  const corner = new RoadPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], false);

  it('measures along the line and puts positive offsets on the right', () => {
    expect(corner.length).toBe(200);
    expect(corner.beside(50, 10)).toEqual({ x: 50, y: 10 });
    expect(corner.beside(150, 10)).toEqual({ x: 90, y: 50 });
    expect(corner.project(50, -7)).toEqual({ s: 50, offset: -7 });
  });

  it('keeps the distance of offset lines in bends', () => {
    const line = corner.line(0, 200, 10);
    expect(line).toHaveLength(3);
    expect(line[1].x).toBeCloseTo(90);
    expect(line[1].y).toBeCloseTo(10);
  });

  it('runs past the seam of a loop', () => {
    const loop = new RoadPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], true);
    expect(loop.length).toBe(400);
    expect(loop.at(450)).toMatchObject({ x: 50, y: 0 });
    const quads = loop.strip(350, 450, 0, 1);
    expect(quads).toHaveLength(2);
    expect(quads[0][0]).toMatchObject({ x: 0, y: 50 });
  });
});

describe('dashes', () => {
  const phase = { origin: 0, sign: 1 as const, scale: 1 };

  it('follow a fixed rhythm, whatever piece of the road is painted', () => {
    expect(dashesBetween(0, 400, 60, 180, phase)).toEqual([[0, 60], [180, 240], [360, 400]]);
    expect(dashesBetween(200, 400, 60, 180, phase)).toEqual([[200, 240], [360, 400]]);
  });

  it('run on into the next road, even when it was drawn the other way round', () => {
    const map = load({ roads: [road('city', [[0, 1000], [930, 1000]]), road('city', [[2000, 1000], [930, 1000]])], spawns });
    const starts = map.markings.paints
      .filter(({ colour, points }) => colour === 'white' && Math.abs(points[0].y - 1000) < 2)
      .map(({ points }) => Math.round(Math.min(...points.map((p) => p.x))))
      .sort((a, b) => a - b);
    // The dash across the joint consists of two halves.
    const rhythm = starts.filter((x) => x % 180 === 0);
    expect(rhythm).toEqual([0, 180, 360, 540, 720, 900, 1080, 1260, 1440, 1620, 1800, 1980]);
    expect(starts.filter((x) => x % 180 !== 0)).toEqual([930]);
  });

  it('close without a seam on loops', () => {
    const loop = {
      type: 'rural', x: 300, y: 300, polygon: [{ x: 0, y: 0 }, { x: 1333, y: 0 }, { x: 1333, y: 1222 }, { x: 0, y: 1222 }],
      properties: [{ name: 'corner', value: 600 }],
    };
    const map = load({ roads: [loop], spawns });
    const [{ path }] = map.roads;
    const centre = map.markings.paints
      .filter(({ colour }) => colour === 'white')
      .map(({ points }) => path.project((points[0].x + points[2].x) / 2, (points[0].y + points[2].y) / 2))
      .filter(({ offset }) => Math.abs(offset) < 2);
    expect(centre.length).toBeGreaterThan(5);
    expect(centre.some(({ s }) => s < 81)).toBe(true);
    // The gap before the seam is as long as every other one.
    expect(centre.every(({ s }) => s < path.length - 150)).toBe(true);
  });

  it('turn solid with a warning zone in front', () => {
    expect(zonesOf({ from: 0, to: 1000 }, [[800, 1000]], [[500, 1000]])).toEqual([
      { from: 0, to: 500, type: 'lane' }, { from: 500, to: 800, type: 'warning' }, { from: 800, to: 1000, type: 'solid' },
    ]);
  });
});

describe('lines by road class', () => {
  it.each([
    ['residential', [], []],
    ['city', ['lane'], []],
    ['city_main', ['double'], ['lane', 'lane']],
    ['rural', ['lane'], []],
    ['autobahn', [], ['lane', 'lane']],
    ['dirt', [], []],
    ['pedestrian', [], []],
  ])('%s', (kind, centre, lane) => {
    const map = load({ roads: [across(kind)], spawns });
    expect(linesOf(map, 'centre').map(({ type }) => type)).toEqual(centre);
    expect(linesOf(map, 'lane').map(({ type }) => type)).toEqual(lane);
    expect(linesOf(map, 'edge')).toHaveLength(kind === 'rural' ? 2 : kind === 'autobahn' ? 4 : 0);
  });

  it('paints nothing on a road that switches markings off', () => {
    expect(load({ roads: [across('city', { markings: false })], spawns }).markings.paints).toEqual([]);
  });

  it('shifts lines at road works and leaves the old ones as traces', () => {
    const { paints } = load({ roads: [across('city', { tags: 'construction' })], spawns }).markings;
    const colours = new Set(paints.map(({ colour }) => colour));
    expect(colours.has('yellow') && colours.has('ghost')).toBe(true);
    expect(colours.has('white')).toBe(false);
  });

  it('keeps the centre line solid through bends and wherever sight is poor', () => {
    const bend: [number, number][] = [[0, 1950], [1950, 1950], [1950, 0]];
    const types = (properties: Record<string, string | number>): string[] =>
      linesOf(load({ roads: [road('rural', bend, properties)], spawns }), 'centre').map(({ type }) => type);
    expect(types({ corner: 200 })).toContain('solid');
    expect(types({ corner: 900 })).not.toContain('solid');
    expect(types({ corner: 900, tags: 'blind_bend' })).toContain('solid');
  });
});

describe('junctions', () => {
  const controls = (map: GameMap): Record<number, Control> =>
    Object.fromEntries(map.junctions[0].arms.map(({ road: id, control }) => [id, control]));

  it.each<[string, object[], Record<number, Control>]>([
    ['two main streets', [across('city_main'), down('city')], { 1: 'signals', 2: 'signals' }],
    ['two quiet streets', [across('residential'), down('residential')], { 1: 'none', 2: 'none' }],
    ['a quiet street joins', [across('city'), road('residential', [[1000, 1000], [1000, 2000]])], { 1: 'priority', 2: 'give_way' }],
    ['country roads cross', [across('rural'), down('rural')], { 1: 'priority', 2: 'stop' }],
    ['a track joins', [across('rural'), road('dirt', [[1000, 1000], [1000, 2000]])], { 1: 'minor', 2: 'minor' }],
    ['one road becomes another', [road('rural', [[0, 1000], [1000, 1000]]), road('city', [[1000, 1000], [2000, 1000]])], { 1: 'through', 2: 'through' }],
    ['the main road changes its class', [
      road('rural', [[0, 1000], [1000, 1000]]), road('rural', [[1000, 1000], [2000, 1000]]), road('city', [[1000, 1000], [1000, 2000]]),
    ], { 1: 'priority', 2: 'priority', 3: 'give_way' }],
  ])('%s', (_, roads, expected) => {
    expect(controls(load({ roads, spawns }))).toEqual(expected);
  });

  it('obeys an order placed on the map', () => {
    const order = { type: 'stop', x: 1010, y: 990, point: true };
    const map = load({ roads: [across('city'), down('city')], markings: [order], spawns });
    expect(controls(map)).toEqual({ 1: 'priority', 2: 'stop' });
  });

  it('puts 1 m between crossing and stop line and paints 20 m solid, then 24 m of warning', () => {
    const map = load({ roads: [across('city'), down('city')], spawns });
    const [{ arms }] = map.junctions;
    const { clear } = arms[0];
    const stop = map.markings.stops.find((line) => line.road === 1 && line.direction === 1);
    // Two fifths of the corner radius, 4 m crossing, 1 m gap, 0.5 m line.
    expect(stop?.s).toBe(1000 - clear - 160 * 0.4 - 5.5 * M);
    const before = linesOf(map, 'centre').filter(({ to }) => to <= 1000);
    expect(before.map(({ type }) => type)).toEqual(['warning', 'solid']);
    expect(before[1].to - before[1].from).toBe(20 * M);
    expect(before[1].to).toBe(stop?.s);
  });

  it('lets the lines of a priority road run past a side road', () => {
    const map = load({ roads: [across('city'), road('residential', [[1000, 1000], [1000, 2000]])], spawns });
    expect(linesOf(map, 'centre').map(({ type }) => type)).toEqual(['lane', 'junction', 'lane']);
    // Who has to give way waits at the edge of the main road, without a solid line on the main road itself.
    expect(map.markings.stops).toMatchObject([{ road: 2, direction: -1, control: 'give_way' }]);
    expect(map.markings.stops[0].s).toBeLessThan(65 + 2 * M);
  });

  it('paints nothing across streets where right goes before left', () => {
    const map = load({ roads: [across('residential'), down('residential')], spawns });
    expect(map.markings.stops).toEqual([]);
    expect(map.markings.paints.filter(({ colour }) => colour === 'white')).toEqual([]);
  });

  it('puts stop lines on the right side only', () => {
    const map = load({ roads: [across('city'), down('city')], spawns });
    expect(map.markings.stops).toHaveLength(4);
    const line = map.markings.stops.find((stop) => stop.road === 1 && stop.direction === 1)?.s ?? 0;
    const rgba = drawRoads(map, { x: line, y: 900, width: 10, height: 200 });
    const column = Array.from({ length: 200 }, (_, i) => rgba[(i * 10 + 5) * 4] > 200);
    expect(column.slice(40, 95).filter(Boolean)).toHaveLength(0);
    expect(column.slice(103, 160).filter(Boolean).length).toBeGreaterThan(40);
  });

  it('paints arrows only where a lane is reserved for turning', () => {
    const everywhere = new Set(['left', 'straight', 'right'] as const);
    expect(laneArrows(1, everywhere, false)).toEqual([null]);
    expect(laneArrows(2, everywhere, false)).toEqual([null, null]);
    expect(laneArrows(3, everywhere, false)).toEqual([null, null, null]);
    // Beside a left-turn lane one lane explains itself, two do not.
    expect(laneArrows(1, everywhere, true)).toEqual([null]);
    expect(laneArrows(2, everywhere, true)).toEqual(['straight', 'straight_right']);
    // At the end of a road each lane has its own direction.
    expect(laneArrows(2, new Set(['left', 'right'] as const), false)).toEqual(['left', 'right']);
  });

  it('points the last arrow at the stop line from 5 m away and keeps the others 20 m apart', () => {
    expect(arrowPlaces(20, 5, 5, 15)).toEqual([10]);
    expect(arrowPlaces(35, 5, 5, 15)).toEqual([10, 30]);
    expect(arrowPlaces(8, 5, 5, 15)).toEqual([10]);
  });

  it('opens a main road for left-turn lanes and keeps the lanes on both sides in line', () => {
    const map = load({ roads: [road('city_main', [[0, 1000], [4000, 1000]]), road('city', [[2000, 0], [2000, 2000]])], spawns }, 200);
    const [main] = map.roads.filter(({ kind }) => kind === 'city_main');
    expect(main.flares).toHaveLength(2);
    for (const { use, away, line, full, opening } of main.flares) {
      expect(use).toBe('lane');
      expect(opening).toBe(1.5 * M);
      expect(full - line).toBe(20 * M);
      expect(openingAt(main, 2000 + away * line)).toBe(opening);
      // The line between the directions moves to the left of arriving traffic.
      expect(shiftAt(main, 2000 + away * line, 0)).toBe(away * opening);
    }
    expect(openingAt(main, 100)).toBe(0);
    expect(map.surfaces.at(2000 - 400, 1000 + main.section.half + 5)).toBe('asphalt');
    expect(map.surfaces.at(100, 1000 + main.section.half + 5)).not.toBe('asphalt');
  });

  it('has no turn lane where nobody can turn left', () => {
    const map = load({ roads: [road('city_main', [[0, 1000], [4000, 1000]]), road('city', [[2000, 1000], [2000, 2000]])], spawns }, 200);
    const [main] = map.roads.filter(({ kind }) => kind === 'city_main');
    expect(main.flares.map(({ use, away }) => [use, away])).toEqual(expect.arrayContaining([['lane', 1], ['hatched', -1]]));
  });

  it('never paints a zebra by itself', () => {
    const map = load({ roads: [across('city_main'), down('city')], spawns });
    expect(map.junctions[0].arms.every(({ crossing }) => crossing)).toBe(true);
    const bars = map.markings.paints.filter(({ points, colour }) => {
      const xs = points.map(({ x }) => x);
      const ys = points.map(({ y }) => y);
      const size = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)].sort((a, b) => a - b);
      return colour === 'white' && Math.round(size[0]) === 10 && Math.round(size[1]) === 80;
    });
    expect(bars).toEqual([]);
  });

  it('rounds the kerbs', () => {
    const map = load({ roads: [across('city'), down('city')], spawns });
    const half = map.roads[0].section.half;
    // Asphalt in the corner itself, pavement one radius away from both roads.
    expect(map.surfaces.at(1000 + half + 15, 1000 + half + 15)).toBe('asphalt');
    expect(map.surfaces.at(1000 + half + 60, 1000 + half + 60)).not.toBe('asphalt');
  });

  it('warns a lane that ends', () => {
    const map = load({ roads: [road('city_main', [[0, 1000], [1600, 1000]]), road('city', [[1600, 1000], [2000, 1000]])], spawns });
    expect(map.markings.paints.some(({ hatch }) => hatch)).toBe(true);
    // The line beside the lost lane stops where the taper begins.
    const beside = linesOf(map, 'lane').filter(({ offset }) => offset > 0);
    expect(Math.max(...beside.map(({ to }) => to))).toBe(1600 - 30 * M);
  });
});

/** 300 m of Autobahn with an exit on the right. */
function exitMap(): GameMap {
  return load({
    roads: [road('autobahn', [[0, 600], [6000, 600]]), road('rural', [[3500, 800], [4500, 1050], [4900, 1900]], { oneway: true })],
    spawns,
  }, 300);
}

describe('Autobahn exits', () => {
  const map = exitMap();
  const main = map.roads.find(({ kind }) => kind === 'autobahn') as Road;

  it('replace the edge line by a block line beside the extra lane', () => {
    expect(map.ramps).toMatchObject([{ kind: 'exit', side: 1, s: 3500 }]);
    const block = map.markings.lines.find(({ type }) => type === 'block') as RoadLine;
    expect(block.from).toBe(3500 - 130 * M);
    const right = linesOf(map, 'edge').filter(({ offset }) => offset === main.section.laneEdge);
    expect(right).toHaveLength(2);
    expect(right[0].to).toBe(block.from);
    expect(right[1].from).toBe(block.to);
    expect(map.surfaces.at(3000, 600 + main.section.laneEdge + 45)).toBe('asphalt');
  });

  it('rumble only on the edge line', () => {
    const lines = new EdgeLines(map);
    const edge = 600 + main.section.laneEdge;
    expect(lines.touches(300, edge)).toBe(true);
    expect(lines.touches(300, edge + 5)).toBe(true);
    expect(lines.touches(300, edge + 15)).toBe(false);
    expect(lines.touches(300, 600 + main.section.lanes[0].offset)).toBe(false);
    expect(lines.touches(2500, edge)).toBe(false);
  });
});

describe('paint on pixels', () => {
  const { colours } = CATALOG.markings;
  const count = (paints: Paint[]): number => {
    const rgba = new Uint8Array(64 * 64 * 4);
    rasterise(rgba, 64, 64, 0, 0, paints, colours);
    return rgba.filter((value, i) => i % 4 === 3 && value > 0).length;
  };
  const box = (x0: number, y0: number, x1: number, y1: number, wear = 0): Paint => ({
    points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], colour: 'white', layer: 2, wear,
  });

  it('fills neighbours without gap or overlap', () => {
    const left = count([box(3.3, 5.2, 20.5, 30.7)]);
    const right = count([box(20.5, 5.2, 41.1, 30.7)]);
    expect(count([box(3.3, 5.2, 41.1, 30.7)])).toBe(left + right);
  });

  it('gives thin lines the same width wherever they lie', () => {
    for (const x of [10, 10.25, 10.5, 10.75]) expect(count([box(x, 0, x + 2, 64)])).toBe(128);
  });

  it('wears off about as much paint as asked', () => {
    const left = count([box(0, 0, 64, 64, 0.2)]) / 4096;
    expect(left).toBeGreaterThan(0.7);
    expect(left).toBeLessThan(0.95);
  });
});

describe('reference pictures', () => {
  it.each(['residential', 'city', 'city_main', 'rural', 'autobahn', 'dirt', 'pedestrian'])('%s road', (kind) => {
    const map = load({ roads: [across(kind)], spawns });
    const half = Math.ceil(map.roads[0].section.half) + 10;
    const frame = { x: 600, y: 1000 - half, width: 800, height: half * 2 };
    expectPicture(kind, frame, drawRoads(map, frame));
  });

  it('junction of a main road and a street with cycle lanes', () => {
    const map = load({ roads: [across('city_main'), down('city', { tags: 'cycle_lane' })], spawns });
    const frame = { x: 600, y: 650, width: 800, height: 700 };
    expectPicture('junction', frame, drawRoads(map, frame));
  });

  it('large junction with turn lanes', () => {
    const map = load({ roads: [road('city_main', [[0, 1000], [4000, 1000]]), road('city', [[2000, 0], [2000, 2000]])], spawns }, 200);
    const frame = { x: 1000, y: 700, width: 2000, height: 600 };
    expectPicture('turn-lanes', frame, drawRoads(map, frame));
  });

  it('side road with parking', () => {
    const map = load({ roads: [across('city'), road('residential', [[1000, 1000], [1000, 2000]], { tags: 'parking' })], spawns });
    const frame = { x: 700, y: 850, width: 600, height: 800 };
    expectPicture('side-road', frame, drawRoads(map, frame));
  });

  it('Autobahn exit', () => {
    const map = exitMap();
    const frame = { x: 700, y: 340, width: 3500, height: 600 };
    expectPicture('autobahn-exit', frame, drawRoads(map, frame));
  });
});
