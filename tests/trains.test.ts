import { describe, expect, it } from 'vitest';
import sheet from '../data/trains.json';
import type { City } from '../src/city/city.ts';
import { waitForTram } from '../src/city/rail-sense.ts';
import type { Motorist } from '../src/city/motorist.ts';
import { parseTrains, type TrainSheet } from '../src/city/train-kinds.ts';
import { RailLine, ride, TrainPlan, type TrainsData } from '../src/city/train-plan.ts';
import { Trains, type Train } from '../src/city/trains.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { createBody, type Body } from '../src/physics/body.ts';
import type { World } from '../src/sim/world.ts';

const kinds = parseTrains(sheet as unknown as TrainSheet);

describe('real trains', () => {
  // Length over the couplings in m, as the makers publish it.
  it.each([['suburban-1', 67.4], ['suburban-3', 202.2], ['slim-1', 67.5], ['new-1', 69.98], ['regional-4', 72.3], ['diesel-1', 54.27], ['express', 200.84], ['express-long', 346], ['underground', 114], ['underground-3', 111.45]])('%s is %d m long', (id, metres) => {
    expect((kinds.get(id)?.length ?? 0) / M).toBeCloseTo(metres, 1);
  });

  it('hang together car by car', () => {
    for (const { id, parts, length } of kinds.values()) {
      expect(parts[0].behind, id).toBeCloseTo(parts[0].length / 2, 0);
      for (let i = 1; i < parts.length; i++) {
        expect(Math.abs(parts[i].behind - parts[i - 1].behind - (parts[i].length + parts[i - 1].length) / 2), id).toBeLessThan(1);
        // Either both ends are open and people can walk through, or there is a cab at least at one of them.
        expect(parts[i].joint, id).toBe(parts[i].ends[0] === 'none' && parts[i - 1].ends[1] === 'none' ? 'bellows' : 'coupling');
      }
      expect(parts[0].ends[0], id).not.toBe('none');
      const last = parts[parts.length - 1];
      expect(Math.abs(last.behind + last.length / 2 - length), id).toBeLessThan(1);
      for (const { width } of parts) expect(width / M, id).toBeLessThanOrEqual(3.05);
    }
  });

  it('are only sent where their kind is known', () => {
    const lines = sheet as unknown as Record<'munich' | 'heidelberg', Record<string, Record<string, number> | Record<string, number>[]>>;
    for (const city of ['munich', 'heidelberg'] as const) {
      for (const [line, shares] of Object.entries(lines[city])) {
        for (const share of Array.isArray(shares) ? shares : [shares]) {
          expect(Object.values(share).reduce((a, b) => a + b), line).toBeCloseTo(1);
          for (const id of Object.keys(share)) expect([...kinds.keys()], line).toContain(id);
        }
      }
    }
  });
});

describe('a ride between two stations', () => {
  it.each([[true, true], [true, false], [false, true], [false, false]])('gets there in time, from rest: %s, to rest: %s', (from, to) => {
    let last = 0;
    for (let after = 0; after <= 100; after++) {
      const { metres, speed } = ride(1500, 100, after, from, to);
      expect(metres).toBeGreaterThanOrEqual(last);
      expect(metres - last).toBeLessThan(25);
      expect(speed).toBeLessThan(25);
      last = metres;
    }
    expect(last).toBeCloseTo(1500);
    expect(ride(1500, 100, 0, from, to).speed === 0).toBe(from);
    expect(ride(1500, 100, 100, from, to).speed === 0).toBe(to);
    // Whoever comes from beyond the edge of the map was there before.
    expect(ride(1500, 100, -10, from, to).metres).toBeLessThanOrEqual(0);
    expect(ride(1500, 100, -10, from, to).metres < 0).toBe(!from);
  });

  it('is possible even if the timetable is tight', () => {
    expect(ride(2000, 60, 30, true, true).metres).toBeCloseTo(1000);
    expect(ride(2000, 60, 60, true, true).metres).toBeCloseTo(2000);
  });
});

/**
 * One track that runs east for 4 km, in a tunnel from 1600 to 1900 m, on a bridge from 2600 to 2700 m. Trains stop at 1000 and 3000 m; one goes back from there.
 */
const px = (...points: [number, number][]): number[] => points.flatMap(([x, y], i) => (i === 0 ? [x * M, y * M] : [(x - points[i - 1][0]) * M, (y - points[i - 1][1]) * M]));
const TRACKS = [[0, ...px([0, 0], [1600, 0])], [-1, ...px([1600, 0], [1900, 0])], [0, ...px([1900, 0], [2600, 0])], [1, ...px([2600, 0], [2700, 0])], [0, ...px([2700, 0], [4000, 0])]];
const there = { path: [1, 2, 3, 4, 5], stops: [1000 * M, 3000 * M] };
const back = { path: [-5, -4, -3, -2, -1], stops: [1000 * M, 3000 * M] };
const planOf = (data: Partial<TrainsData>): TrainPlan => new TrainPlan({ kinds: ['suburban-1'], tracks: TRACKS, ways: [{ line: 'S1', runs: [there], ends: [1, 1] }], profiles: [[0, 0, 120, 120]], trips: [], ...data }, kinds);

describe('the rails under a train', () => {
  const line = new RailLine([{ level: 0, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }, { level: -1, points: [{ x: 100, y: 0 }, { x: 100, y: 50 }] }, { level: 0, points: [{ x: 100, y: 50 }, { x: 200, y: 50 }] }]);

  it('go on straight beyond their ends', () => {
    expect(line.length).toBe(250);
    expect(line.at(-10)).toEqual({ x: -10, y: 0, level: 0 });
    expect(line.at(120)).toEqual({ x: 100, y: 20, level: -1 });
    expect(line.at(260)).toEqual({ x: 210, y: 50, level: 0 });
    expect(line.tunnels).toEqual([[100, 150]]);
  });
});

describe('the timetable of trains', () => {
  it('knows where a train is at any second', () => {
    const plan = planOf({ trips: [0, 0, 36000, 0, -1] });
    const trip = plan.trip(0);
    expect(plan.moment(trip, -50)).toMatchObject({ run: 0, s: 1000 * M, speed: 0, stands: 50 });
    expect(plan.moment(trip, 60).s).toBeCloseTo(2000 * M);
    expect(plan.moment(trip, 60).stands).toBe(0);
    expect(plan.moment(trip, 130)).toMatchObject({ s: 3000 * M, speed: 0, stands: Infinity, stood: 10 });
  });

  it('knows who is around, and nobody twice', () => {
    const plan = planOf({ ways: [{ line: 'S1', runs: [there], ends: [1, 1] }, { line: 'S1', runs: [back], ends: [1, 1] }], trips: [0, 0, 36000, 0, 1, 1, 0, 36400, 0, -1] });
    for (let second = 35800; second < 36900; second += 25) expect(plan.near(2000 * M, 0, second, 500 * M).length, String(second)).toBe(1);
    expect(plan.near(2000 * M, 0, 35700, 500 * M)).toEqual([]);
    expect(plan.near(2000 * M, 0, 37000, 500 * M)).toEqual([]);
    expect(plan.near(2000 * M, 3000 * M, 36050, 500 * M)).toEqual([]);
    expect([plan.rootOf(0), plan.rootOf(1)]).toEqual([0, 0]);
  });

  it('refuses trains that nobody has measured', () => {
    expect(() => planOf({ kinds: ['ghost'] })).toThrow(/ghost/);
  });
});

/** The track with some trips and nothing around it. Times are in seconds from the start. */
class Yard {
  readonly trains: Trains;
  /** Whether the player drives along beside the first train. */
  follows = true;
  readonly world = {
    time: 0, fleetVersion: 0, bodies: [] as Body[], events: [] as { type: string }[], map: { city: null },
    // Far enough away for trains to appear anywhere.
    player: { body: { x: 1000 * M, y: 200 * M } },
    physics: {
      queryBodies: (minX: number, minY: number, maxX: number, maxY: number, visit: (body: Body) => void): void => {
        for (const body of this.world.bodies) if (!body.ghost && body.shape.minX <= maxX && body.shape.maxX >= minX && body.shape.minY <= maxY && body.shape.maxY >= minY) visit(body);
      },
    },
    removeBodies: (gone: ReadonlySet<Body>): void => void (this.world.bodies = this.world.bodies.filter((body) => !gone.has(body))),
  };

  constructor(data: Partial<TrainsData>, trips: number[][]) {
    const city = { ground: { at: () => 'gravel', flagsAt: () => 0 } } as unknown as City;
    const at = (plan: TrainPlan): Trains => Object.assign(new Trains(this.world as unknown as World, city, plan), { hour: 10 });
    const { second } = at(planOf(data));
    this.trains = at(planOf({ ...data, trips: trips.flatMap(([way, profile, start, next]) => [way, profile, second + start, 0, next]) }));
  }

  /** Somebody who stays at a place, in m. */
  stay(x: number, y: number): void {
    this.follows = false;
    this.world.player.body = { x: x * M, y: y * M };
  }

  /** Lets time pass; `watch` sees every step. */
  run(seconds: number, watch: (trains: readonly Train[]) => void = () => undefined): void {
    const dt = 1 / 60;
    for (let i = 0; i < seconds * 60; i++) {
      if (this.follows && this.trains.known.length > 0) this.world.player.body.x = this.trains.known[0].x;
      this.trains.update(dt);
      for (const body of this.world.bodies) [body.previousX, body.x, body.y, body.angle] = [body.x, body.x + body.vx * dt, body.y + body.vy * dt, body.angle + body.spin * dt];
      this.trains.after();
      this.world.time += dt;
      watch(this.trains.trains);
    }
  }
}

const noses = ({ bodies }: Train): [front: number, rear: number] => [bodies[0].x / M, bodies[bodies.length - 1].x / M];

describe('trains around the player', () => {
  it('run by the clock, without jumps, and vanish in tunnels', () => {
    const yard = new Yard({}, [[0, 0, 5, -1]]);
    let hidden = 0;
    yard.run(130, ([train]) => {
      if (!train) return;
      train.bodies.forEach((body, i) => {
        expect(Math.abs(body.x - body.previousX)).toBeLessThan(M);
        expect(Math.abs(body.y)).toBeLessThan(0.01);
        const [from, to] = [body.x / M - body.halfLength / M, body.x / M + body.halfLength / M];
        const isUnder = from > 1601 && to < 1899;
        const isOut = to < 1599 || from > 1901;
        const long = (train.shown[i] ?? []).reduce((sum, [a, b]) => sum + b - a, 0);
        if (isUnder) expect(long).toBe(0);
        if (isOut) expect(long).toBe(train.kind.parts[i].length);
        expect(body.ghost).toBe(long < train.kind.parts[i].length);
        if (isUnder) hidden++;
      });
    });
    expect(hidden).toBeGreaterThan(100);
    // Its middle stands where the timetable says.
    expect(yard.trains.known[0].x / M).toBeCloseTo(3000, 0);
  });

  it('show the end that is out of the tunnel', () => {
    const yard = new Yard({}, [[0, 0, 5, -1]]);
    let seen = 0;
    yard.run(90, ([train]) => train?.bodies.forEach(({ x, angle, halfLength }, i) => {
      const long = train.kind.parts[i].length;
      for (const edge of [1600, 1900]) {
        if (Math.abs(x / M - edge) * M > halfLength - 4) continue;
        const [[from, to]] = train.shown[i];
        // In the picture the front of the car is on the right, wherever it goes.
        const out = (edge === 1600 ? 1600 * M - x : x - 1900 * M) + long / 2;
        expect(to - from).toBeCloseTo(out, 0);
        const isRight = (edge === 1900) === Math.cos(angle) > 0;
        expect(isRight ? to : from).toBeCloseTo(isRight ? long : 0, 0);
        seen++;
      }
    }));
    expect(seen).toBeGreaterThan(20);
  });

  it('go back with their last car in front', () => {
    const yard = new Yard({ ways: [{ line: 'S1', runs: [there, back], ends: [1, 1] }], profiles: [[0, 0, 100, 130, 230, 230]] }, [[0, 0, 5, -1]]);
    const order: number[] = [];
    const turned: boolean[] = [];
    yard.run(170, ([train]) => {
      if (!train) return;
      const [front, rear] = noses(train);
      order.push(Math.sign(front - rear));
      turned.push(train.turned);
      expect(Math.sign(Math.cos(train.bodies[0].angle))).toBe(Math.sign(front - rear));
    });
    // The cars never change places, only the direction does.
    expect(new Set(order).size).toBe(1);
    expect(new Set(turned).size).toBe(2);
  });

  it('do not appear in view', () => {
    const yard = new Yard({}, [[0, 0, 40, -1]]);
    yard.stay(4000, 200);
    yard.run(10);
    yard.stay(1000, 30);
    yard.run(1);
    // Whoever has only just got there finds everything in its place.
    expect(yard.trains.trains.length).toBe(1);
    const late = new Yard({}, [[0, 0, 300, -1]]);
    late.stay(1000, 30);
    // It should be there four minutes before it leaves, but somebody is watching.
    late.run(200);
    expect(late.trains.trains.length).toBe(0);
  });

  it('are not shown where another one is on their way', () => {
    const yard = new Yard({ ways: [{ line: 'S1', runs: [there], ends: [1, 1] }, { line: 'S1', runs: [back], ends: [1, 1] }] }, [[0, 0, 5, -1], [1, 0, 8, -1]]);
    yard.run(20);
    expect(yard.trains.known.length).toBe(1);
  });

  it('brake and whistle for a car on the rails, and go on when it is gone', () => {
    const yard = new Yard({}, [[0, 0, 5, -1]]);
    yard.run(66);
    const car = createBody({ id: 1, x: 2500 * M, y: 0, angle: Math.PI / 2, length: 90, width: 36, mass: 1400 });
    car.resting = true;
    yard.world.bodies.push(car);
    let [far, speed] = [0, 0];
    yard.run(40, ([train]) => {
      far = Math.max(...train.bodies.map(({ x, halfLength }) => (x + halfLength) / M));
      speed = train.speed;
    });
    expect(yard.world.events.some(({ type }) => type === 'whistle')).toBe(true);
    expect(speed).toBe(0);
    expect(far).toBeLessThan(2500);
    expect(far).toBeGreaterThan(2470);
    yard.world.bodies.splice(yard.world.bodies.indexOf(car), 1);
    yard.run(60);
    expect(yard.trains.known[0].x / M).toBeCloseTo(3000, 0);
  });

  it('shove away what does not move for a long time', () => {
    const yard = new Yard({}, [[0, 0, 5, -1]]);
    yard.run(66);
    const car = createBody({ id: 1, x: 2500 * M, y: 0, angle: Math.PI / 2, length: 90, width: 36, mass: 1400 });
    car.resting = true;
    yard.world.bodies.push(car);
    yard.run(75);
    expect(Math.max(...yard.trains.known[0].bodies.map(({ x, halfLength }) => (x + halfLength) / M))).toBeGreaterThan(2500);
  });
});

describe('level crossings', () => {
  /** A driver who comes from the south towards the rails at 2000 m. */
  const waits = (away: number, speed: number, outlooks: Parameters<typeof waitForTram>[1]): number | null => {
    const s = 0;
    const from = { x: 2000 * M, y: away * M };
    const motorist = {
      vehicle: { body: createBody({ id: 1, ...from, angle: -Math.PI / 2, length: 90, width: 36, mass: 1400 }) }, tail: 45, speed, s, leader: null, next: null, rail: null,
      ahead: (reach: number) => Array.from({ length: Math.ceil(reach / 2) + 1 }, (_, i) => ({ x: from.x, y: from.y - i * 2 * M, s: i * 2 * M, raised: false })),
      to: (at: number) => (at - 45) / M,
    } as unknown as Motorist;
    const line = waitForTram(motorist, outlooks);
    return line === null ? null : away - line / M;
  };

  it('close long before a train comes, at some distance from the rails', () => {
    const yard = new Yard({}, [[0, 0, 5, -1]]);
    yard.stay(1800, 100);
    let [closed, came] = [0, 0];
    yard.run(100, () => {
      const [train] = yard.trains.known;
      if (!train) return;
      const stop = waits(30, 8, train.outlook());
      const nose = Math.max(...train.bodies.map(({ x, halfLength }) => (x + halfLength) / M));
      if (stop !== null && closed === 0) closed = yard.world.time;
      if (nose > 2000 && came === 0) came = yard.world.time;
      if (stop !== null) {
        // Half the train, the car and some room.
        expect(stop).toBeGreaterThan(1.5 + 3);
        expect(stop).toBeLessThan(7);
      }
    });
    expect(came - closed).toBeGreaterThan(14);
    expect(came - closed).toBeLessThan(26);
    // Once it has passed the way is free again.
    expect(waits(30, 8, yard.trains.known[0].outlook())).toBeNull();
  });

  it('do not stop those who drive below a bridge', () => {
    const yard = new Yard({}, [[0, 0, 5, -1]]);
    let raised = 0;
    yard.run(100, ([train]) => {
      for (const { raised: isUp, points } of train?.outlook() ?? []) {
        // Each piece may reach as far as the first place of the next one.
        const inside = points.filter(({ x }) => x > 2609 * M && x < 2691 * M).length;
        const outside = points.filter(({ x }) => (x > 1910 * M && x < 2591 * M) || x > 2709 * M).length;
        if (isUp) raised++;
        expect(isUp ? outside : inside).toBe(0);
      }
    });
    expect(raised).toBeGreaterThan(0);
  });
});
