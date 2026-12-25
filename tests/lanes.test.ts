import { describe, expect, it } from 'vitest';
import { lanesOf, Route } from '../src/city/route.ts';
import { CONTROL, type LaneEdge } from '../src/city/tile.ts';
import { CityWays, type CityWay } from '../src/city/ways.ts';
import { angleDelta } from '../src/core/math.ts';
import { createRng } from '../src/core/rng.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';

type Place = [x: number, y: number];
let id = 0;

/** A piece of motorway through places in metres, 3.75 m per lane. It begins at node `a` and ends at node `b`. */
function motorway(a: number, b: number, line: Place[], lanes: number, more: Partial<LaneEdge> = {}): LaneEdge {
  const wide = 3.75 * M;
  return {
    id: id++, a, b, kind: 'motorway', oneway: true, link: false, roundabout: false, town: false, level: 0, lanes: [lanes, 0], laneWidth: wide, half: (lanes * wide) / 2, off: 0, middle: (-lanes * wide) / 2,
    turns: [[], []], parking: false, blind: [false, false], busway: false, speed: 120, control: [CONTROL.none, CONTROL.none], stop: [0, 0], clear: [0, 0], group: [-1, -1], phase: [0, 0], heights: [], points: line.map(([x, y]) => ({ x: x * M, y: y * M })), ...more,
  };
}

const ramp = (a: number, b: number, line: Place[], more: Partial<LaneEdge> = {}): LaneEdge => motorway(a, b, line, 1, { kind: 'motorway_link', link: true, speed: 80, ...more });

function waysOf(edges: LaneEdge[]): CityWays {
  const ways = new CityWays();
  ways.add(edges);
  return ways;
}

/** The routes that cars take which start in a lane of the first piece of road. */
function drive(edges: LaneEdge[], lane: number, count = 60): Route[] {
  const ways = waysOf(edges);
  const road = ways.ways.get(edges[0].id) as CityWay;
  return Array.from({ length: count }, (_, seed) => {
    const route = new Route(ways, createRng(seed + 1), { road, s: 0, direction: 1 }, lane, 1);
    route.grow(100 * 1000 * M);
    return route;
  });
}

const endOf = (route: Route): { x: number; y: number } => {
  const { x, y } = route.points[route.points.length - 1];
  return { x: x / M, y: y / M };
};
/** The sharpest bend of a line in degrees, and the furthest step between two of its points in metres. */
function shapeOf({ points }: Route): { bend: number; gap: number } {
  let [bend, gap] = [0, 0];
  for (let i = 1; i < points.length; i++) {
    gap = Math.max(gap, Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y) / M);
    if (i < 2) continue;
    const [a, b] = [i - 1, i].map((k) => Math.atan2(points[k].y - points[k - 1].y, points[k].x - points[k - 1].x));
    bend = Math.max(bend, (Math.abs(angleDelta(a, b)) * 180) / Math.PI);
  }
  return { bend, gap };
}

describe('lanes of a motorway', () => {
  // Three lanes to the east. At 600 m an exit leaves to the right (south), one lane wide.
  const straight = motorway(1, 2, [[0, 0], [600, 0]], 3);
  const onward = motorway(2, 3, [[600, 0], [1400, 0]], 3);
  const exit = ramp(2, 4, [[600, 0], [700, 9], [900, 60], [1000, 140]]);

  it('lie side by side, the first one on the left', () => {
    const { points } = drive([straight, onward], 0, 1)[0];
    expect(points[20].y / M).toBeCloseTo(-3.75);
    expect(drive([straight, onward], 2, 1)[0].points[20].y / M).toBeCloseTo(3.75);
  });

  it('are kept where nothing asks for another one', () => {
    for (const lane of [0, 1, 2]) {
      for (const route of drive([straight, onward], lane, 5)) {
        expect(route.points.every(({ y }) => Math.abs(y / M - (lane - 1) * 3.75) < 0.05)).toBe(true);
        expect(route.joins).toHaveLength(0);
      }
    }
  });

  it('lead out at an exit from the right only', () => {
    const left = (route: Route): boolean => endOf(route).y > 50;
    const taken = [0, 1, 2].map((lane) => drive([straight, onward, exit], lane).filter(left).length);
    expect(taken[2]).toBeGreaterThan(8);
    expect(taken[2]).toBeGreaterThan(taken[1]);
    expect(taken[1]).toBeGreaterThanOrEqual(taken[0]);
    expect(taken[0]).toBeLessThan(4);
    for (const route of drive([straight, onward, exit], 1).filter(left)) {
      // Whoever leaves has moved over long before, and tells those in the other lane.
      expect(route.joins.some(({ side }) => side === 1)).toBe(true);
      expect(route.points.find(({ x }) => x > 560 * M)?.y).toBeGreaterThan(3 * M);
    }
  });

  it('follow the arrows on the road rather than custom', () => {
    // Both right lanes lead out, the left one goes on.
    const split = motorway(1, 2, [[0, 0], [600, 0]], 3, { turns: [[2, 4, 4], []] });
    const wide = motorway(2, 4, [[600, 0], [700, 9], [900, 60], [1000, 140]], 2, { kind: 'motorway_link', link: true, speed: 80 });
    const narrow = motorway(2, 3, [[600, 0], [1400, 0]], 1);
    const south = (lane: number): number => drive([split, narrow, wide], lane).filter((route) => endOf(route).y > 50).length;
    expect(south(1)).toBeGreaterThan(20);
    for (const route of drive([split, narrow, wide], 0).filter((one) => endOf(one).y < 50)) expect(Math.abs(route.points.find(({ x }) => x > 300 * M)?.y ?? 0) / M).toBeCloseTo(3.75, 0);
    // Whoever goes on from the right lanes has to come over to the left one.
    for (const route of drive([split, narrow, wide], 2).filter((one) => endOf(one).y < 50)) expect(route.joins.some(({ side }) => side === -1)).toBe(true);
  });

  it('join like a zip where a ramp ends, without a line to wait at', () => {
    const entry = ramp(5, 2, [[200, 120], [400, 40], [500, 9], [600, 0]]);
    const wider = motorway(2, 3, [[600, 0], [1400, 0]], 4);
    const ways = waysOf([straight, wider, entry]);
    const route = new Route(ways, createRng(3), { road: ways.ways.get(entry.id) as CityWay, s: 0, direction: 1 }, 0, 1);
    route.grow(100_000);
    expect(route.crossings).toHaveLength(0);
    expect(route.joins).toHaveLength(1);
    expect(route.joins[0].side).toBe(-1);
    // Four lanes behind it: the fourth one is new and belongs to those from the ramp.
    expect(route.points[route.points.length - 1].y / M).toBeCloseTo(1.5 * 3.75, 1);
    const through = drive([straight, wider, entry], 0, 1)[0];
    expect(through.points[through.points.length - 1].y / M).toBeCloseTo(-1.5 * 3.75, 1);
    expect(through.joins.every(({ side }) => side === 0)).toBe(true);
  });

  it('are left and entered in calm curves', () => {
    const entry = ramp(5, 2, [[200, 120], [400, 40], [500, 9], [600, 0]]);
    const round = ramp(2, 4, [[600, 0], [660, 3], [720, 10], [800, 26], [900, 56], [1000, 100]]);
    for (const lane of [0, 1, 2]) {
      for (const route of drive([straight, onward, round, entry], lane, 20)) {
        const { bend, gap } = shapeOf(route);
        // The line of the ramp itself turns by 7 degrees at a time.
        expect(bend).toBeLessThan(8);
        expect(gap).toBeLessThan(2.6);
      }
    }
  });

  it('are fast on the left and slow on the right, and trucks keep to their limit', () => {
    const pace = (lane: number, main = false): number => {
      const ways = waysOf([straight, onward]);
      const route = new Route(ways, createRng(1), { road: ways.ways.get(straight.id) as CityWay, s: 0, direction: 1 }, lane, 1, { main });
      route.grow(300 * M);
      return route.points[40].pace * 3.6;
    };
    expect(pace(0)).toBeGreaterThan(pace(1));
    expect(pace(1)).toBeGreaterThan(pace(2));
    expect(pace(2)).toBeGreaterThan(90);
    expect(pace(0, true)).toBeLessThan(86);
  });

  it('count for each direction of a town street', () => {
    const street = motorway(1, 2, [[0, 0], [100, 0]], 1, { oneway: false, lanes: [2, 1], turns: [[1, 6], []] });
    expect([lanesOf(street, 1), lanesOf(street, -1)]).toEqual([2, 1]);
  });
});

describe('lanes in front of a crossing', () => {
  // Three lanes with arrows arrive from the west: left, straight on, right.
  const arrive = motorway(1, 2, [[0, 0], [200, 0]], 3, { kind: 'secondary', speed: 50, town: true, turns: [[1, 2, 4], []], clear: [0, 10 * M], stop: [0, 12 * M], control: [CONTROL.none, CONTROL.signals], group: [-1, 4] });
  const leave = (node: number, to: Place): LaneEdge => motorway(2, node, [[200, 0], to], 2, { kind: 'secondary', speed: 50, town: true, clear: [10 * M, 0] });
  const [north, east, south] = [leave(3, [200, -200]), leave(4, [400, 0]), leave(5, [200, 200])];

  it('lead where their arrows point', () => {
    const heading = (route: Route): string => {
      const { x, y } = endOf(route);
      return y < -100 ? 'left' : y > 100 ? 'right' : x > 300 ? 'straight' : 'nowhere';
    };
    const most = [0, 1, 2].map((lane) => {
      const count: Record<string, number> = {};
      for (const route of drive([arrive, north, east, south], lane, 120)) {
        count[heading(route)] = (count[heading(route)] ?? 0) + 1;
        // Wherever the car goes, it stands in the lane with that arrow when it gets to the line.
        const [crossing] = route.crossings;
        const line = route.points.reduce((best, point) => (Math.abs(point.s - crossing.line) < Math.abs(best.s - crossing.line) ? point : best));
        expect(Math.round(line.y / M / 3.75)).toBe({ left: -1, straight: 0, right: 1 }[heading(route)]);
      }
      return count;
    });
    // People like going straight on, but not across two lanes.
    expect(most[1].straight).toBeGreaterThan(most[0].straight);
    expect(most[0].left).toBeGreaterThan(most[2].left ?? 0);
    expect(most[2].right).toBeGreaterThan(most[0].right ?? 0);
  });

  it('are left behind the crossing in the lane that belongs to the turn', () => {
    for (const route of drive([arrive, north, east, south], 0, 60)) {
      const { x, y } = endOf(route);
      // To the left into the left lane, to the right into the right one.
      if (y < -100) expect(x - 200).toBeCloseTo(-3.75 / 2, 0);
      if (y > 100) expect(x - 200).toBeCloseTo(-3.75 / 2, 0);
    }
  });
});

describe('streets that not everybody drives into', () => {
  const town = { kind: 'residential', speed: 30, town: true, oneway: false, lanes: [1, 1] as [number, number], middle: 0 };
  const arrive = motorway(1, 2, [[0, 0], [200, 0]], 2, town);
  const north = (more: Partial<LaneEdge>): LaneEdge => motorway(2, 3, [[200, 0], [200, -200]], 2, { ...town, ...more });
  const south = motorway(2, 4, [[200, 0], [200, 200]], 2, town);
  const upwards = (more: Partial<LaneEdge>): number => drive([arrive, north(more), south], 0, 200).filter((route) => endOf(route).y < -100).length;

  it('are chosen as often as others if they lead somewhere', () => {
    expect(upwards({})).toBeGreaterThan(60);
    expect(upwards({})).toBeLessThan(140);
  });

  it('are left alone if nobody gets out of them again', () => {
    expect(upwards({ blind: [true, false] })).toBeLessThan(4);
    // Only the way in matters: others may come out of there.
    expect(upwards({ blind: [false, true] })).toBeGreaterThan(60);
  });

  it('are left to the buses if they belong to them', () => {
    expect(upwards({ busway: true })).toBe(0);
  });
});
