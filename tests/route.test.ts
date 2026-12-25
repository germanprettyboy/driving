import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { RouteLine } from '../src/chart/route-line.ts';
import { packStreets, StreetNet } from '../src/chart/street-net.ts';
import { CONTROL, type LaneEdge } from '../src/city/tile.ts';
import { CITIES } from '../src/config.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';

let id = 0;
/** A street between two crossings of a net with 100 m between them. */
function street(a: [number, number], b: [number, number], more: Partial<LaneEdge> = {}): LaneEdge {
  const node = ([x, y]: [number, number]): number => 1000 + y * 100 + x;
  return {
    id: id++, a: node(a), b: node(b), kind: 'residential', oneway: false, link: false, roundabout: false, town: true, level: 0, lanes: [1, 1], laneWidth: 60, half: 60, off: 0, middle: 0,
    turns: [[], []], parking: false, blind: [false, false], busway: false, speed: 30, control: [CONTROL.none, CONTROL.none], stop: [0, 0], clear: [0, 0], group: [-1, -1], phase: [0, 0], heights: [], points: [a, b].map(([x, y]) => ({ x: x * 100 * M, y: y * 100 * M })), ...more,
  };
}

const at = (x: number, y: number, dx = 0, dy = 0): { x: number; y: number; dx: number; dy: number } => ({ x: x * 100 * M, y: y * 100 * M, dx, dy });
const wayOf = (net: StreetNet, from: ReturnType<typeof at>, to: ReturnType<typeof at>): string => {
  const line = net.route(from, to)?.line;
  return line ? Array.from({ length: line.length / 2 }, (_, i) => `${+(line[i * 2] / 100 / M).toFixed(2)},${+(line[i * 2 + 1] / 100 / M).toFixed(2)}`).join(' ') : 'none';
};

describe('the way to the marker', () => {
  // A square of streets with a short cut across it.
  const square = [street([0, 0], [1, 0]), street([1, 0], [1, 1]), street([0, 0], [0, 1]), street([0, 1], [1, 1])];
  const net = (...more: LaneEdge[]): StreetNet => new StreetNet(packStreets([...square, ...more]));

  it('follows the streets, there and back', () => {
    expect(wayOf(net(), at(0.5, 0.01, 1, 0), at(1.02, 0.5))).toBe('0.5,0 1,0 1,0.5');
    expect(wayOf(net(), at(1.02, 0.5, 0, -1), at(0.5, 0))).toBe('1,0.5 1,0 0.5,0');
    expect(wayOf(net(), at(0.2, 0, 1, 0), at(0.8, 0))).toBe('0.2,0 0.8,0');
  });

  it('would rather drive around the block than turn back', () => {
    // Back it is 100 m, around 300 m; at 30 km/h that is 24 s more, turning takes 18 s.
    expect(wayOf(net(), at(0.5, 0, 1, 0), at(0, 0.5))).toBe('0.5,0 0,0 0,0.5');
    expect(wayOf(net(), at(0.7, 0, 1, 0), at(0, 0.7))).toBe('0.7,0 1,0 1,1 0,1 0,0.7');
  });

  it('keeps to one-way streets, prefers fast ones and avoids lights', () => {
    const long = (more: Partial<LaneEdge>): string => wayOf(net(street([1, 1], [2, 1]), street([1, 0], [2, 0], more), street([2, 0], [2, 1])), at(0.9, 0, 1, 0), at(2, 0.4));
    expect(long({})).toBe('0.9,0 1,0 2,0 2,0.4');
    expect(long({ oneway: true, points: [{ x: 200 * M, y: 0 }, { x: 100 * M, y: 0 }], a: 1002, b: 1001 })).toBe('0.9,0 1,0 1,1 2,1 2,0.4');
    expect(long({ speed: 5 })).toBe('0.9,0 1,0 1,1 2,1 2,0.4');
  });

  it('knows when there is no way', () => {
    expect(wayOf(net(street([5, 5], [6, 5])), at(0.5, 0, 1, 0), at(5.5, 5))).toBe('none');
  });

  it('starts on the bridge if the car is on it', () => {
    const crossing = new StreetNet(packStreets([street([0, 1], [2, 1]), street([1, 0], [1, 2], { level: 1 })]));
    expect(wayOf(crossing, { ...at(1, 1, 0, 1), level: 1 } as ReturnType<typeof at>, at(1, 1.8))).toBe('1,1 1,1.8');
  });

  it('is followed by the player', () => {
    const route = new RouteLine(Float32Array.from([0, 0, 1000, 0, 1000, 1000]));
    expect(route.length).toBe(2000);
    expect(route.follow(400, 30)).toBeCloseTo(30);
    expect(route.done).toBeCloseTo(400);
    expect(route.ahead(800)).toEqual({ x: 1000, y: 200 });
    expect(route.follow(1020, 500)).toBeCloseTo(20);
    expect(route.left).toBeCloseTo(500);
    expect(route.ahead(9999)).toEqual(route.end);
  });
});

describe.each(Object.keys(CITIES))('the streets of %s', (city) => {
  const net = new StreetNet(gunzipSync(readFileSync(new URL(`../public/${city}/ways.bin`, import.meta.url))));
  const { starts } = JSON.parse(readFileSync(new URL(`../public/${city}/map.json`, import.meta.url), 'utf8')) as { starts: [number, number, number][] };

  it('lead from anywhere to anywhere, without gaps', () => {
    const places = Array.from({ length: 13 }, (_, i) => starts[Math.floor((i * starts.length) / 13)]);
    let missing = 0;
    const detours: number[] = [];
    for (let i = 0; i < 12; i++) {
      const [[x, y, angle], [tx, ty]] = [places[i], places[i + 1]];
      const found = net.route({ x, y, dx: Math.cos(angle), dy: Math.sin(angle) }, { x: tx, y: ty });
      if (!found) {
        missing++;
        continue;
      }
      const route = new RouteLine(found.line);
      const direct = Math.hypot(tx - x, ty - y);
      expect(route.length).toBeGreaterThan(direct * 0.98);
      detours.push(route.length / direct);
      expect(Math.hypot(route.end.x - tx, route.end.y - ty)).toBeLessThan(15 * M);
      expect(Math.hypot(found.line[0] - x, found.line[1] - y)).toBeLessThan(15 * M);
      let wide = 0;
      for (let k = 2; k < found.line.length; k += 2) wide = Math.max(wide, Math.hypot(found.line[k] - found.line[k - 2], found.line[k + 1] - found.line[k - 1]));
      expect(wide).toBeLessThan(1500 * M);
    }
    expect(missing).toBeLessThanOrEqual(1);
    // Single ways can be far longer, where rivers and hills lie in between.
    expect(detours.sort((a, b) => a - b)[Math.floor(detours.length / 2)]).toBeLessThan(2.3);
  });
});
