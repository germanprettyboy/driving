import { describe, expect, it } from 'vitest';
import sheets from '../data/trams.json';
import { Line, Rails } from '../src/city/rails.ts';
import type { Track } from '../src/city/tile.ts';
import type { City } from '../src/city/city.ts';
import { Timetable, type TimetableData } from '../src/city/timetable.ts';
import { parseTrams, type TramSheet } from '../src/city/tram-kinds.ts';
import { Trams, type Tram } from '../src/city/trams.ts';
import { createRng } from '../src/core/rng.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import type { Body } from '../src/physics/body.ts';
import { collide } from '../src/physics/collide.ts';
import type { World } from '../src/sim/world.ts';

const cities = sheets as unknown as Record<'munich' | 'heidelberg', TramSheet & { lines: Record<string, Record<string, number>> }>;

describe('real trams', () => {
  /** Length over all in metres, as the operators publish it. */
  const real = {
    munich: { width: 2.3, cabs: 1, gauge: 1.435, long: { three: 26.8, four: 36.58, five: 33.94, long: 36.85, coupled: 47.5 } },
    heidelberg: { width: 2.4, cabs: 2, gauge: 1, long: { three: 30.5, four: 40.65, six: 58.69, five: 30.5, seven: 40 } },
  };

  it.each(['munich', 'heidelberg'] as const)('have their true size in %s', (city) => {
    const kinds = parseTrams(cities[city]);
    expect(cities[city].gauge).toBe(real[city].gauge);
    expect([...kinds.keys()].sort()).toEqual(Object.keys(real[city].long).sort());
    for (const [id, metres] of Object.entries(real[city].long)) {
      const kind = kinds.get(id);
      expect((kind?.length ?? 0) / M, id).toBeCloseTo(metres, 0);
      expect(Math.abs((kind?.length ?? 0) / M - metres), id).toBeLessThan(0.15);
      expect(kind).toMatchObject({ width: real[city].width * M, cabs: real[city].cabs });
    }
  });

  it.each(['munich', 'heidelberg'] as const)('hang together part by part in %s, and drive on lines of their own', (city) => {
    for (const { parts, length } of parseTrams(cities[city]).values()) {
      expect(parts.length).toBeGreaterThan(2);
      expect(parts.some(({ pantograph }) => pantograph)).toBe(true);
      // Parts without wheels hang between two that have some.
      parts.forEach(({ gear }, i) => expect(gear || (parts[i - 1]?.gear && parts[i + 1]?.gear)).toBe(true));
      for (let i = 1; i < parts.length; i++) expect(parts[i].behind - parts[i - 1].behind).toBeGreaterThanOrEqual((parts[i].length + parts[i - 1].length) / 2 - 1);
      expect(parts[parts.length - 1].behind + parts[parts.length - 1].length / 2).toBeCloseTo(length, -1);
    }
    for (const [line, shares] of Object.entries(cities[city].lines)) {
      expect(Object.values(shares).reduce((a, b) => a + b), `line ${line}`).toBeCloseTo(1);
      for (const kind of Object.keys(shares)) expect(cities[city].kinds).toHaveProperty(kind);
    }
  });
});

/** A line of three tracks, 100 + 50 + 200 m, with three stops, and the way back on the same rails. */
const KIND = 'three';
const data: TimetableData = {
  kinds: [KIND], lengths: [1000, 500, 2000],
  patterns: [{ line: '1', path: [1, 2, 3], stops: [300, 700, 1200, 1600, 3000, 3400] }, { line: '1', path: [-3, -2, -1], stops: [100, 500, 1900, 2300, 2800, 3200] }],
  links: [{ a: 0, b: 1, path: [3], back: [-3], turn: -1 }],
  profiles: [[0, 60, 150]],
  // At 10:00:00 there, at 10:05:00 back.
  trips: [0, 0, 36000, 0, 1, 1, 0, 36300, 0, -1],
};
const kinds = parseTrams(cities.heidelberg);
const LONG = (kinds.get(KIND)?.length ?? 0) / (M / 10);

describe('the timetable', () => {
  const timetable = new Timetable(data, kinds);

  it('knows which trams are under way at any second', () => {
    expect(timetable.underway(36000 - 120)).toEqual([]);
    expect(timetable.underway(36000)).toMatchObject([{ trip: 0, late: 0, index: 0 }]);
    expect(timetable.underway(36100)).toMatchObject([{ trip: 0, late: 100 }]);
    expect(timetable.underway(36350)).toMatchObject([{ trip: 1, late: 50 }]);
    expect(timetable.underway(36600)).toEqual([]);
  });

  it('lets one tram wait for its next trip instead of two', () => {
    for (let second = 36000; second < 36440; second += 7) expect(timetable.underway(second).length).toBe(1);
  });

  it('moves them from stop to stop, never back', () => {
    const along = ({ index, at }: { index: number; at: number }): number => [0, 1000, 1500][index] + at;
    let last = 0;
    for (let late = 0; late <= 150; late += 5) {
      const now = along(timetable.underway(36000 + late)[0]);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
    // Longer than the platform of 40 m allows? No: the nose stands 1.5 m before its end.
    expect(along(timetable.underway(36000)[0])).toBe(700 - 15);
    expect(last).toBe(3400 - 15);
  });

  it('lets long trams stand with their middle at short platforms', () => {
    const short = new Timetable({ ...data, patterns: [{ ...data.patterns[0], stops: [600, 800, 1200, 1600, 3000, 3400] }, data.patterns[1]] }, kinds);
    const { index, at } = short.underway(36000)[0];
    expect(index).toBe(0);
    expect(at - LONG / 2).toBeCloseTo(700);
  });

  it('goes on past midnight', () => {
    const late = new Timetable({ ...data, trips: [0, 0, 86400 + 1800, 0, -1] }, kinds);
    expect(late.underway(1830)).toMatchObject([{ trip: 0, late: 30 }]);
  });

  it('refuses trams that nobody has measured', () => {
    expect(() => new Timetable({ ...data, kinds: ['ghost'] }, kinds)).toThrow(/ghost/);
  });
});

describe('the way of a tram', () => {
  // The second track bends to the south with a radius of about 32 m.
  const arc = Array.from({ length: 11 }, (_, i) => ({ x: (100 + 31.83 * Math.sin((i * Math.PI) / 20)) * M, y: 31.83 * (1 - Math.cos((i * Math.PI) / 20)) * M }));
  const end = arc[arc.length - 1];
  const tracks: Track[] = [
    { id: 0, a: 1, b: 2, heading: 0, level: 0, points: [{ x: 0, y: 0 }, { x: 100 * M, y: 0 }] },
    { id: 1, a: 2, b: 3, heading: 0, level: 0, points: arc },
    { id: 2, a: 3, b: 4, heading: 0, level: 0, points: [end, { x: end.x, y: end.y + 200 * M }] },
  ];
  const timetable = new Timetable(data, kinds);
  const lineOf = (limit = Infinity): Line => {
    const rails = new Rails();
    rails.add(tracks);
    return new Line(rails, timetable, createRng(1), () => limit, timetable.journey(0), 0);
  };

  it('follows the tracks and stops where the platforms are', () => {
    const line = lineOf();
    line.grow(1e6);
    expect(line.ended).toBe(true);
    expect(line.length / M).toBeCloseTo(350, 0);
    expect(line.stops.map(({ s }) => Math.round((s / M) * 2) / 2)).toEqual([68.5, 158.5, 338.5]);
    expect(line.stops.map(({ due }) => due)).toEqual([0, 60, 165]);
    expect(line.stops[0].first).toBe(true);
    const { x, y } = line.at(120 * M);
    expect(Math.hypot(x / M - 100, y / M - 31.83)).toBeCloseTo(31.83, 0);
  });

  it('is slow in the bend and fast on the straight', () => {
    const line = lineOf();
    line.grow(1e6);
    const pace = (metres: number): number => line.points.reduce((best, point) => (Math.abs(point.s - metres * M) < Math.abs(best.s - metres * M) ? point : best)).pace;
    expect(pace(50)).toBe(Infinity);
    // 0.9 m/s² sideways at 32 m.
    expect(pace(125)).toBeGreaterThan(4.5);
    expect(pace(125)).toBeLessThan(6.2);
    const inStreet = lineOf(50 / 3.6);
    inStreet.grow(1e6);
    expect(inStreet.points[5].pace).toBeCloseTo(50 / 3.6);
  });

  it('ends where the driver walks to the other cab, and goes back from there', () => {
    const line = lineOf();
    line.grow(1e6);
    expect(line.stops.map(({ turns }) => turns)).toEqual([false, false, true]);
    const { turn } = line.journey;
    expect(turn?.tail).toBeNull();
    expect(turn?.next.way).toEqual([-3, -2, -1]);
    expect(turn?.next.trips).toEqual([1]);
    // Five minutes after the first one left.
    expect(turn?.next.stops.map(({ due }) => due)).toEqual([300, 360, 465]);
    const rails = new Rails();
    rails.add(tracks);
    const back = new Line(rails, timetable, createRng(1), () => Infinity, turn?.next as NonNullable<typeof turn>['next'], 0);
    back.grow(1e6);
    // The new nose stands where the tail was.
    const tail = line.at(line.stops[2].s - LONG * (M / 10));
    expect(back.at(back.nearest(tail.x, tail.y))).toMatchObject({ x: expect.closeTo(tail.x, 0), y: expect.closeTo(tail.y, 0) });
    expect(back.at(0).y).toBeGreaterThan(back.at(50 * M).y);
  });

  it('begins its next trip on the track where the last one ended', () => {
    const through = new Timetable({
      ...data, patterns: [{ line: '1', path: [1, 2], stops: [300, 700, 1000, 1400] }, { line: '2', path: [2, 3], stops: [0, 400, 1500, 1900] }], links: [{ a: 0, b: 1, path: [2] }], profiles: [[0, 60]],
    }, kinds);
    const rails = new Rails();
    rails.add(tracks);
    const line = new Line(rails, through, createRng(1), () => Infinity, through.journey(0), 0);
    line.grow(1e6);
    expect(line.stops.map(({ s }) => Math.round((s / M) * 2) / 2)).toEqual([68.5, 138.5, 138.5, 288.5]);
    expect(line.stops.map(({ first }) => first)).toEqual([true, false, true, false]);
    expect(line.length / M).toBeCloseTo(350, 0);
  });

  it('changes ends behind a switch, once the tail is past it', () => {
    // 40 m beyond the start of the third track the switch, the last stop lies in front of it on the second one.
    const beyond = new Timetable({
      ...data, patterns: [{ line: '1', path: [1, 2], stops: [300, 700, 1000, 1400] }, { line: '1', path: [-2, -1], stops: [100, 500, 1000, 1400] }],
      links: [{ a: 0, b: 1, path: [2, 3], back: [-3, -2], turn: 900 }], profiles: [[0, 60]],
    }, kinds);
    const rails = new Rails();
    rails.add(tracks);
    const line = new Line(rails, beyond, createRng(1), () => Infinity, beyond.journey(0), 0);
    line.grow(1e6);
    const last = line.stops[line.stops.length - 1];
    expect(last.turns).toBe(true);
    // Tracks 1 and 2 are 150 m long, 90 m from the start of the second one the tail is past the switch; then the tram itself and 3 m to spare.
    expect(last.s / M).toBeCloseTo(100 + 90 + LONG / 10 + 3, 0);
    expect(line.stops.filter(({ turns }) => turns)).toHaveLength(1);
  });

  it('waits where the rails are not loaded yet', () => {
    const rails = new Rails();
    rails.add(tracks.slice(0, 2));
    const line = new Line(rails, timetable, createRng(1), () => Infinity, timetable.journey(0), 0);
    line.grow(1e6);
    expect(line.ended).toBe(false);
    expect(line.length / M).toBeCloseTo(150, 0);
    rails.add(tracks.slice(2));
    line.grow(1e6);
    expect(line.length / M).toBeCloseTo(350, 0);
  });

  it('is found on its tracks in both directions', () => {
    const rails = new Rails();
    rails.add(tracks);
    expect(rails.placeOn(1, 0.25)).toEqual({ x: 25 * M, y: 0 });
    expect(rails.placeOn(-1, 0.25)).toEqual({ x: 75 * M, y: 0 });
    expect(rails.placeOn(9, 0.5)).toBeNull();
    rails.remove(tracks);
    expect(rails.nodes.size).toBe(0);
  });
});

/** A few tracks with a timetable, and nothing around them. Lengths in m, times in seconds from the start. */
class Yard {
  readonly trams: Trams;
  private readonly world = {
    time: 0, fleetVersion: 0, bodies: [] as Body[], events: [], random: createRng(5), traffic: null, map: { city: null },
    // Far enough away for trams to appear anywhere.
    player: { body: { x: 0, y: 300 * M } },
    physics: {
      queryBodies: (minX: number, minY: number, maxX: number, maxY: number, visit: (body: Body) => void): void => {
        for (const body of this.world.bodies) if (body.shape.minX <= maxX && body.shape.maxX >= minX && body.shape.minY <= maxY && body.shape.maxY >= minY) visit(body);
      },
    },
    removeBodies: (gone: ReadonlySet<Body>): void => void (this.world.bodies = this.world.bodies.filter((body) => !gone.has(body))),
  };

  constructor(lines: [number, number][][], nodes: [number, number][], about: Pick<TimetableData, 'patterns' | 'links' | 'profiles'>, trips: number[][]) {
    const rails = new Rails();
    const lengthOf = (line: [number, number][]): number => line.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - line[i][0], y - line[i][1]), 0);
    rails.add(lines.map((line, id) => ({ id, a: nodes[id][0], b: nodes[id][1], heading: 0, level: 0, points: line.map(([x, y]) => ({ x: x * M, y: y * M })) })));
    const city = { rails, ground: { at: () => 'gravel', flagsAt: () => 0 } } as unknown as City;
    const at = (timetable: Timetable): Trams => Object.assign(new Trams(this.world as unknown as World, city, timetable), { hour: 10 });
    const rest = { kinds: [KIND], lengths: lines.map((line) => Math.round(lengthOf(line) * 10)), ...about };
    // Where the hour begins is up to the seed.
    const { second } = at(new Timetable({ ...rest, trips: [0, 0, 0, 0, -1] }, kinds));
    this.trams = at(new Timetable({ ...rest, trips: trips.flatMap(([pattern, profile, start, next]) => [pattern, profile, second + start, 0, next]) }, kinds));
  }

  get time(): number {
    return this.world.time;
  }

  /** Lets time pass; `watch` sees every step. Nobody may ever drive through somebody else. */
  run(seconds: number, watch: (trams: readonly Tram[]) => void = () => undefined): void {
    const dt = 1 / 60;
    for (let i = 0; i < seconds * 60; i++) {
      this.trams.update(dt);
      for (const body of this.world.bodies) [body.x, body.y, body.angle] = [body.x + body.vx * dt, body.y + body.vy * dt, body.angle + body.spin * dt];
      this.trams.after(dt);
      this.world.time += dt;
      const { trams } = this.trams;
      watch(trams);
      for (const a of trams) {
        for (const b of trams) {
          // Corners may touch by a hand's breadth in a bend.
          const depth = a.voice > b.voice ? Math.max(0, ...a.bodies.flatMap((p) => b.bodies.flatMap((q) => collide(p.shape, q.shape)?.points.map((point) => point.depth) ?? []))) : 0;
          expect(depth, `at ${this.time.toFixed(1)} s`).toBeLessThan(0.2 * M);
        }
      }
    }
  }
}

const nose = ({ line, s }: Tram): { x: number; y: number } => {
  const { x, y } = line.at(s);
  return { x: x / M, y: y / M };
};

describe('trams among each other', () => {
  /** Two lines that cross at (0, 0), both from a stop 100 m away to one behind the crossing. */
  const crossing = (starts: [number, number]): Yard => new Yard(
    [[[-150, 0], [0, 0]], [[0, 0], [150, 0]], [[0, -150], [0, 0]], [[0, 0], [0, 150]]], [[1, 5], [5, 2], [3, 5], [5, 4]],
    { patterns: [{ line: '1', path: [1, 2], stops: [100, 500, 2300, 2700] }, { line: '2', path: [3, 4], stops: [100, 500, 2300, 2700] }], links: [], profiles: [[0, 60]] },
    [[0, 0, starts[0], -1], [1, 0, starts[1], -1]],
  );

  it.each([[[20, 20]], [[20, 24]], [[25, 20]], [[20, 40]]] as [number, number][][])('one waits for the other at a crossing if they leave at %s', (starts) => {
    const yard = crossing(starts);
    const far = new Map<string, number>();
    yard.run(100, (trams) => trams.forEach((tram) => far.set(tram.line.journey.line, Math.max(nose(tram).x, nose(tram).y))));
    // Both have got to their last stop.
    for (const line of ['1', '2']) expect(far.get(line), `line ${line}`).toBeGreaterThan(115);
  });

  /**
   * Line 1 ends at a platform 30 m before a switch, and goes back from another one after a break. The switch leads to a siding of 90 m,
   * and from there back to the other track. Line 2 goes straight on.
   */
  const terminal = (trips: number[][]): Yard => new Yard(
    [[[-150, 0], [0, 0]], [[0, 0], [300, 0]], [[0, 0], [15, 2], [30, 5], [90, 5]], [[0, 0], [-15, -2], [-30, -4]], [[-30, -4], [-180, -4]]], [[1, 2], [2, 3], [2, 4], [2, 5], [5, 6]],
    {
      patterns: [{ line: '1', path: [1], stops: [100, 500, 800, 1200] }, { line: '1', path: [5], stops: [300, 700, 1000, 1400] }, { line: '2', path: [1, 2], stops: [100, 500, 800, 1200, 3500, 3900] }],
      links: [{ a: 0, b: 1, path: [1, 3], back: [-3, 4, 5], turn: 1500 }], profiles: [[0, 40], [0, 40, 90]],
    }, trips);

  it('spend their break on a siding while others pass, and are back in time', () => {
    const yard = terminal([[0, 0, 5, 2], [2, 1, 110, -1], [1, 0, 300, -1]]);
    let [passed, rested, back] = [0, 0, 0];
    yard.run(330, (trams) => {
      for (const tram of trams) {
        const { x, y } = nose(tram);
        if (tram.line.journey.line === '2') {
          expect(tram.held + tram.blocked).toBeLessThan(5);
          if (x > 200 && passed === 0) passed = yard.time;
        } else if (tram.pause > 20 && y > 1.5) rested++;
        else if (back === 0 && y < -3.9 && tram.pause > 0) back = yard.time;
      }
    });
    expect(passed).toBeGreaterThan(0);
    expect(passed).toBeLessThan(215);
    // For most of the five minutes, and at the platform again before it leaves.
    expect(rested / 60).toBeGreaterThan(90);
    expect(back).toBeGreaterThan(220);
    expect(back).toBeLessThan(300);
  });

  it('end their break early for another one that needs the siding', () => {
    const yard = terminal([[0, 0, 5, 2], [0, 0, 120, 3], [1, 0, 700, -1], [1, 0, 760, -1]]);
    const turned = new Set<number>();
    let longest = 0;
    yard.run(420, (trams) => trams.forEach((tram) => {
      longest = Math.max(longest, tram.held, tram.blocked);
      if (Math.cos(tram.bodies[0].angle) < 0) turned.add(tram.voice);
    }));
    expect(turned.size).toBe(2);
    expect(longest).toBeLessThan(60);
  });

  it('are not pushed by their own parts', () => {
    const yard = crossing([20, 60]);
    yard.run(30, (trams) => trams.forEach((tram) => expect(tram.speed).toBeLessThanOrEqual(tram.kind.top)));
  });
});
