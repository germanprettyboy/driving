import { describe, expect, it } from 'vitest';
import { busChoice, type LineRule } from '../src/city/bus-kinds.ts';
import { BusPlan, type BusesData } from '../src/city/bus-plan.ts';
import { Motorist } from '../src/city/motorist.ts';
import { Route } from '../src/city/route.ts';
import { CONTROL, type LaneEdge } from '../src/city/tile.ts';
import { CityWays, type CityWay } from '../src/city/ways.ts';
import { angleDelta } from '../src/core/math.ts';
import { createRng } from '../src/core/rng.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { GARAGE } from '../src/data.ts';
import type { Point } from '../src/physics/polygon.ts';
import { Physics } from '../src/physics/solver.ts';
import { createTrailer, holdTrailer, pullTrailer } from '../src/physics/trailer.ts';
import { createVehicle, driveVehicle, settleVehicle, type Vehicle } from '../src/physics/vehicle.ts';
import rules from '../data/buses.json';

type Place = [x: number, y: number];
const DT = 1 / 60;
const FLAT = { front: { grip: 1, soft: 0 }, rear: { grip: 1, soft: 0 } };

/** A street through places in metres. */
function street(id: number, a: number, b: number, line: Place[], more: Partial<LaneEdge> = {}): LaneEdge {
  const lanes = more.lanes ?? [1, 1];
  const wide = 3.25 * M;
  return {
    id, a, b, kind: 'secondary', oneway: false, link: false, roundabout: false, town: true, level: 0, lanes, laneWidth: wide, half: ((lanes[0] + lanes[1]) * wide) / 2, off: 0, middle: 0,
    turns: [[], []], parking: false, blind: [false, false], busway: false, speed: 50, control: [CONTROL.none, CONTROL.none], stop: [0, 0], clear: [0, 0], group: [-1, -1], phase: [0, 0], heights: [], points: line.map(([x, y]) => ({ x: x * M, y: y * M })), ...more,
  };
}

/**
 * A crossing at (300, 0): street 10 comes from the west, 11 goes on to the east, 12 leads south, 15 begins at its end. Trip 0 runs from the first stop, 40 m along street 10, to one at 200 m, turns right and ends on street 15, which
 * its line leaves against its direction. Trip 1 goes on from there.
 */
const CROSSING = [
  street(10, 1, 2, [[0, 0], [300, 0]], { clear: [0, 8] }), street(11, 2, 3, [[300, 0], [700, 0]], { clear: [8, 0] }), street(12, 2, 4, [[300, 0], [300, 250]], { clear: [8, 0] }), street(15, 5, 4, [[300, 700], [300, 250]]),
];
const DATA: BusesData = {
  streets: [10, 1, 1, 3], lengths: [300, 400, 250, 450].map((m) => m * M),
  legs: [[40 * M, 200 * M, 1], [200 * M, 100 * M, 1, 3, -4], [100 * M, 180 * M, -4], [180 * M, 400 * M, -4]],
  patterns: [{ line: '58', legs: [0, 1] }, { line: '58', legs: [3] }], links: [[0, 1, 2]], profiles: [[1, 3], [2]],
  trips: [0, 0, 36000, 1, 1, 1, 36300, -1, 0, 0, 36600, -1],
};

function waysOf(edges: LaneEdge[]): CityWays {
  const ways = new CityWays();
  ways.add(edges);
  return ways;
}

describe('the timetable of the buses', () => {
  const plan = new BusPlan(DATA);

  it('knows when a bus gets to its stops, and never asks for the impossible', () => {
    // 160 m in 30 s, then 100 + 250 + 100 m in 90 s.
    const [, , a1, d1, a2, d2] = plan.times(0);
    expect(d1).toBeGreaterThanOrEqual(30);
    expect(d1 - a1).toBeGreaterThanOrEqual(13);
    expect(d2).toBe(d1 + 90 - (d1 - 30));
    expect(a2).toBe(d2);
    const hasty = new BusPlan({ ...DATA, profiles: [[0, 0], [0]] });
    expect(hasty.times(0)[3]).toBeGreaterThan(160 / 11);
    expect(hasty.times(0)[5] - hasty.times(0)[3]).toBeGreaterThan(450 / 11);
  });

  it('knows where it is in between', () => {
    expect(plan.place(0, 0)).toMatchObject({ step: 0, next: 1 });
    expect(plan.place(0, -60)).toEqual({ step: 0, at: 40 * M, next: 0 });
    const [, , arrives, leaves] = plan.times(0);
    expect(plan.place(0, arrives)).toEqual({ step: 0, at: 200 * M, next: 1 });
    expect(plan.place(0, leaves - 1)).toEqual({ step: 0, at: 200 * M, next: 1 });
    expect(plan.place(0, leaves + 45)).toMatchObject({ step: 1, next: 2 });
    expect(plan.streetAt(0, 1)).toEqual({ id: 12, direction: 1 });
    expect(plan.streetAt(0, 2)).toEqual({ id: 15, direction: -1 });
    let before = -1;
    for (let clock = 0; clock < 125; clock++) {
      const { step, at } = plan.place(0, clock);
      const s = [0, 300, 550][step] * M + at;
      expect(s).toBeGreaterThanOrEqual(before);
      before = s;
    }
  });

  it('lists whoever is on the road', () => {
    const trips = (second: number): number[] => plan.underway(second).map(({ trip }) => trip);
    expect(trips(35000)).toEqual([]);
    expect(trips(35900)).toEqual([0]);
    expect(trips(36050)).toEqual([0]);
    expect(plan.underway(36050)[0].clock).toBe(50);
    // The same bus is not at two places at once, and gets to the start of its next trip in time.
    expect(trips(36170)).toEqual([]);
    expect(trips(36200)).toEqual([1]);
    expect(trips(36550)).toEqual([2]);
    expect([0, 1, 2].map((trip) => plan.rootOf(trip))).toEqual([0, 0, 2]);
    // Trips that begin after midnight belong to the day before.
    const late = new BusPlan({ ...DATA, trips: [0, 0, 86400 + 600, -1] });
    expect(late.underway(620).map(({ clock }) => clock)).toEqual([20]);
  });

  it('leads on into the next trip', () => {
    const way = plan.itinerary(0);
    expect(way.streets).toEqual([11, 13, -16]);
    expect(way.stops.map(({ step, at }) => [step, at / M])).toEqual([[0, 40], [0, 200], [2, 100]]);
    expect(plan.prolong(way, 0, 0)).toBe(1);
    expect(way.streets).toEqual([11, 13, -16]);
    expect(way.stops.slice(3).map(({ step, at, leaves }) => [step, at / M, leaves])).toEqual([[2, 180, 300], [2, 400, 360]]);
    expect(plan.prolong(way, 1, 0)).toBe(-1);
  });
});

/** The bus of the first trip on its way. */
function start(edges: LaneEdge[] = CROSSING, id = 'bus_long_blue', s = 20): { ways: CityWays; route: Route; vehicle: Vehicle; motorist: Motorist } {
  const ways = waysOf(edges);
  const itinerary = new BusPlan(DATA).itinerary(0);
  const route = new Route(ways, createRng(1), { road: ways.ways.get(10) as CityWay, s: s * M, direction: 1 }, 9, 1, { main: true, plan: itinerary });
  route.grow(100_000);
  const [first] = route.points;
  const spec = GARAGE.spec(id);
  const vehicle = createVehicle(1, spec, first.x, first.y, 0);
  if (spec.trailer) createTrailer(2, vehicle, spec.trailer);
  settleVehicle(vehicle);
  vehicle.driven = true;
  return { ways, route, vehicle, motorist: new Motorist(vehicle, route, createRng(2), 0) };
}

describe('the way of a bus', () => {
  it('follows the plan, whatever the driver would like', () => {
    const { route } = start();
    // Down to the south and on against the line of street 15, instead of straight ahead.
    const end = route.points[route.points.length - 1];
    expect(end.x / M).toBeCloseTo(300 - 1.6, 0);
    expect(end.y / M).toBeCloseTo(700, 0);
    expect(route.crossings).toHaveLength(1);
    expect(route.halts.map(({ stop: { at } }) => at / M)).toEqual([40, 200, 100]);
    const [first, second, third] = route.halts.map(({ s }) => route.points.reduce((best, point) => (Math.abs(point.s - s) < Math.abs(best.s - s) ? point : best)));
    expect(first.x / M).toBeCloseTo(40, 0);
    expect(second.x / M).toBeCloseTo(200, 0);
    expect(third.y / M).toBeCloseTo(350, 0);
  });

  it('waits for streets that are not there yet', () => {
    const { ways, route } = start(CROSSING.filter(({ id }) => id !== 15));
    const end = (): Point => route.points[route.points.length - 1];
    expect(route.ended).toBe(false);
    expect(end().x / M).toBeGreaterThan(250);
    expect(end().y / M).toBeLessThan(2);
    ways.add([CROSSING[3]]);
    route.grow(100_000);
    expect(end().y / M).toBeGreaterThan(690);
    expect(route.halts).toHaveLength(3);
  });

  it('stops in the outer lane, even if it has to turn left afterwards', () => {
    const wide = [street(10, 1, 2, [[0, 0], [300, 0]], { clear: [0, 8], lanes: [2, 2], turns: [[1, 6], [0, 0]] }), CROSSING[1], street(12, 2, 4, [[300, 0], [300, -250]], { clear: [8, 0] }), street(15, 5, 4, [[300, -700], [300, -250]])];
    const { route } = start(wide);
    const at = (x: number): number => (route.points.find((point) => point.x >= x * M)?.y ?? 0) / M;
    expect(at(200)).toBeCloseTo(1.5 * 3.25, 1);
    expect(at(285)).toBeCloseTo(0.5 * 3.25, 1);
    expect(route.points[route.points.length - 1].y / M).toBeLessThan(-690);
  });
});

/** Lets the bus drive and stop as `Buses` would. */
function drive({ motorist, vehicle, route }: ReturnType<typeof start>, seconds: number, each: (time: number) => void = () => {}): void {
  const physics = new Physics([]);
  const bodies = [vehicle.body, ...(vehicle.trailer ? [vehicle.trailer] : [])];
  let stood = 0;
  for (let time = 0; time < seconds; time += DT) {
    const halt = route.halts.find(({ stop }) => !stop.served);
    motorist.stop = halt?.s ?? null;
    if (halt && motorist.serves && (stood += DT) > 10) {
      halt.stop.served = true;
      stood = 0;
    }
    driveVehicle(vehicle, motorist.drive(DT), FLAT, DT);
    pullTrailer(vehicle, DT);
    const before = { vx: vehicle.trailer?.vx ?? 0, vy: vehicle.trailer?.vy ?? 0 };
    physics.step(bodies, DT);
    holdTrailer(vehicle, DT, before);
    each(time);
  }
}

describe('a bus on the road', () => {
  it.each(['bus_short_orange', 'bus_long_blue', 'bus_pair_blue', 'traffic_bus_red_white'])('%s stands with its nose at the stop, then goes on', (id) => {
    const bus = start(CROSSING, id);
    const stands: number[] = [];
    let still = 0;
    drive(bus, 95, () => {
      const { body, forward } = bus.vehicle;
      still = Math.abs(forward) < 2 ? still + DT : 0;
      if (Math.abs(still - 5) < DT / 2) stands.push(body.x / M + body.halfLength / M);
    });
    expect(stands.length).toBeGreaterThanOrEqual(2);
    expect(Math.abs(stands[0] - 40)).toBeLessThan(1.6);
    expect(Math.abs(stands[1] - 200)).toBeLessThan(1.6);
    expect(bus.vehicle.body.y / M).toBeGreaterThan(60);
    expect(bus.route.halts.every(({ stop }) => stop.served || stop.at === 100 * M)).toBe(true);
  });

  it('pulls its rear part along by the joint', () => {
    const bus = start();
    const { body, trailer, spec } = bus.vehicle;
    const pulled = spec.trailer;
    if (!trailer || !pulled) throw new Error('This one has no rear part');
    let [bent, torn] = [0, 0];
    drive(bus, 95, () => {
      bent = Math.max(bent, Math.abs(angleDelta(body.angle, trailer.angle)));
      const joint = [body, trailer].map(({ x, y, angle, halfLength }, i) => {
        const reach = i === 0 ? -halfLength - pulled.reach : halfLength + pulled.gap;
        return [x + Math.cos(angle) * reach, y + Math.sin(angle) * reach];
      });
      torn = Math.max(torn, Math.hypot(joint[0][0] - joint[1][0], joint[0][1] - joint[1][1]));
    });
    // Around the corner it bends, and behind it both parts are in one line again.
    expect((bent * 180) / Math.PI).toBeGreaterThan(20);
    expect((bent * 180) / Math.PI).toBeLessThan(52);
    expect(torn).toBeLessThan(0.01);
    expect(Math.abs(angleDelta(body.angle, trailer.angle))).toBeLessThan(0.06);
  });
});

describe('which bus serves a line', () => {
  const cities = { munich: rules.munich, heidelberg: rules.heidelberg } as unknown as Record<string, LineRule[]>;

  it('names buses that exist', () => {
    for (const list of Object.values(cities)) {
      expect(list[list.length - 1].lines).toBe('.*');
      for (const { lines, buses } of list) {
        const one = busChoice([{ lines: '.*', buses }]);
        for (let roll = 0.01; roll < 1; roll += 0.02) expect(() => GARAGE.spec(one(lines, roll))).not.toThrow();
      }
    }
  });

  it('sends the long ones to the busy lines', () => {
    const share = (city: string, line: string): number => {
      const choose = busChoice(cities[city]);
      return Array.from({ length: 200 }, (_, i) => choose(line, (i + 0.5) / 200)).filter((id) => GARAGE.spec(id).trailer !== null).length / 200;
    };
    expect(share('munich', '58')).toBeGreaterThan(0.8);
    expect(share('munich', '142')).toBeGreaterThan(0.2);
    expect(share('munich', '142')).toBeLessThan(0.6);
    expect(share('munich', '219')).toBe(0);
    expect(share('heidelberg', '31')).toBeGreaterThan(0.5);
    expect(share('heidelberg', '723')).toBe(0);
  });
});
