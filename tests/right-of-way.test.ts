import { describe, expect, it } from 'vitest';
import { FLAG } from '../src/city/build.ts';
import type { City } from '../src/city/city.ts';
import { CityGround } from '../src/city/ground.ts';
import type { Motorist } from '../src/city/motorist.ts';
import { Route } from '../src/city/route.ts';
import { CONTROL, type LaneEdge } from '../src/city/tile.ts';
import { Traffic } from '../src/city/traffic.ts';
import { CityWays, type CityWay } from '../src/city/ways.ts';
import { createRng } from '../src/core/rng.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { GARAGE } from '../src/data.ts';
import { updateShape, type Body } from '../src/physics/body.ts';
import { createVehicle, driveVehicle } from '../src/physics/vehicle.ts';
import type { VehicleSpec } from '../src/physics/vehicle-spec.ts';
import type { World } from '../src/sim/world.ts';

type Place = [x: number, y: number];
const DT = 1 / 60;
const SPEC = GARAGE.spec('aal');
const FLAT = { front: { grip: 1, soft: 0 }, rear: { grip: 1, soft: 0 } };

/** A street for one direction with one lane, through places in metres. */
function street(id: number, a: number, b: number, line: Place[], more: Partial<LaneEdge> = {}): LaneEdge {
  const wide = 3.25 * M;
  return {
    id, a, b, kind: 'secondary', oneway: true, link: false, roundabout: false, town: true, level: 0, lanes: [1, 0], laneWidth: wide, half: wide / 2, off: 0, middle: -wide / 2,
    turns: [[], []], parking: false, blind: [false, false], busway: false, speed: 50, control: [CONTROL.none, CONTROL.none], stop: [0, 0], clear: [0, 0], group: [-1, -1], phase: [0, 0], heights: [], points: line.map(([x, y]) => ({ x: x * M, y: y * M })), ...more,
  };
}

/**
 * A bridge that leads south and ends at (0, 0). 18 m behind it its street gives way to another one, which runs from west to east; a third one crosses below the bridge at y = -40. Decks count as near a bridge up to y = 40, as in the tiles.
 */
const [BRIDGE, RAMP, WEST, EAST, SOUTH, BELOW] = [1, 2, 3, 4, 5, 6];
const EDGES = [
  street(BRIDGE, 1, 2, [[0, -200], [0, 0]], { level: 1 }),
  street(RAMP, 2, 3, [[0, 0], [0, 18]], { control: [CONTROL.none, CONTROL.giveWay], clear: [0, 5 * M], stop: [0, 6 * M] }),
  street(WEST, 4, 3, [[-300, 18], [0, 18]], { control: [CONTROL.none, CONTROL.priority], clear: [0, 5 * M] }),
  street(EAST, 3, 5, [[0, 18], [300, 18]], { clear: [5 * M, 0] }),
  street(SOUTH, 3, 6, [[0, 18], [0, 300]], { clear: [5 * M, 0] }),
  street(BELOW, 7, 8, [[-300, -40], [300, -40]]),
];

/** The streets with nobody on them but those who are sent. */
class Junction {
  readonly bodies: Body[] = [];
  readonly traffic: Traffic;
  private readonly ways = new CityWays();
  private readonly ground: CityGround;

  constructor() {
    this.ways.add(EDGES);
    const flagsAt = (px: number, py: number): number => {
      const [x, y] = [px / M, py / M];
      if (Math.abs(x) > 30 || y > 40) return 0;
      return FLAG.span | (Math.abs(x) < 5 && y < 0 ? FLAG.deck : 0) | (Math.abs(x) < 5 && y >= 0 && y < 10 ? FLAG.up : 0);
    };
    const ground = Object.assign(new CityGround(['asphalt'], 500 * M), { flagsAt });
    const city = { ways: this.ways, ground, buses: null } as unknown as City;
    const world = {
      time: 0, trams: null, trains: null, police: null, map: { city }, player: { body: { x: 30 * M, y: 40 * M, vx: 0, vy: 0, mass: 0 } },
      physics: {
        queryBodies: (minX: number, minY: number, maxX: number, maxY: number, visit: (body: Body) => void): void => {
          for (const body of this.bodies) if (body.shape.minX <= maxX && body.shape.maxX >= minX && body.shape.minY <= maxY && body.shape.maxY >= minY) visit(body);
        },
      },
      addVehicle: (spec: VehicleSpec, x: number, y: number, angle: number) => {
        const vehicle = createVehicle(this.bodies.length + 1, spec, x, y, angle);
        ground.update(vehicle.body, true);
        this.bodies.push(vehicle.body);
        return vehicle;
      },
      removeVehicle: () => undefined,
    } as unknown as World;
    this.ground = ground;
    // Nobody turns up by themselves.
    this.traffic = Object.assign(new Traffic(world, city), { measure: () => 0 });
  }

  /** Sends a car along a street, from so many metres behind its start on. It goes straight on at the crossing. */
  send(id: number, from: number): Motorist {
    const road = this.ways.ways.get(id) as CityWay;
    const straight = (seed: number): Route => {
      const [route, probe] = [seed, seed].map((each) => new Route(this.ways, createRng(each), { road, s: from * M, direction: 1 }, 0, 1));
      probe.grow(1000 * M);
      const [first, last] = [probe.points[0], probe.points[probe.points.length - 1]];
      return Math.min(Math.abs(first.x - last.x), Math.abs(first.y - last.y)) < M ? route : straight(seed + 1);
    };
    const motorist = this.traffic.launch(SPEC, straight(1), 0);
    if (!motorist) throw new Error('no room');
    return motorist;
  }

  /** Lets time pass. `watch` sees every step. */
  run(seconds: number, watch: () => void): void {
    for (let time = 0; time < seconds; time += DT) {
      this.traffic.update(DT);
      for (const [vehicle, input] of this.traffic.controls) {
        const { body } = vehicle;
        driveVehicle(vehicle, input, FLAT, DT);
        Object.assign(body, { x: body.x + body.vx * DT, y: body.y + body.vy * DT, angle: body.angle + body.spin * DT });
        updateShape(body);
        this.ground.update(body);
      }
      watch();
    }
  }
}

/** The smallest distance between two cars, in m, and the slowest that the first one gets before it is through, in km/h. */
function meeting(first: [street: number, from: number], second: [street: number, from: number]): { gap: number; slowest: number } {
  const place = new Junction();
  const [a, b] = [place.send(...first), place.send(...second)];
  let [gap, slowest] = [Infinity, Infinity];
  place.run(12, () => {
    const [p, q] = [a.vehicle.body, b.vehicle.body];
    gap = Math.min(gap, Math.hypot(p.x - q.x, p.y - q.y) / M);
    if (p.y < 18 * M) slowest = Math.min(slowest, a.speed * 3.6);
  });
  return { gap, slowest };
}

describe('drivers who come from a bridge', () => {
  it('drive on if nobody comes', () => {
    expect(meeting([BRIDGE, 130], [WEST, 0]).slowest).toBeGreaterThan(25);
  });

  it('wait for those who have right of way on the ground behind it', () => {
    // Without the first one stopping both would be at the crossing at the same time, whichever second that is.
    for (const from of [205, 215, 225, 235, 245]) {
      const { gap } = meeting([BRIDGE, 130], [WEST, from]);
      expect(gap, `${from} m`).toBeGreaterThan(4);
    }
  });

  it('do not mind those who cross below it', () => {
    for (const from of [200, 230, 260]) expect(meeting([BRIDGE, 110], [BELOW, from]).slowest, `${from} m`).toBeGreaterThan(25);
  });
});

describe('the levels of a bridge', () => {
  it('are told apart on its deck, not on the way up', () => {
    const ground = Object.assign(new CityGround(['asphalt'], 500 * M), { flagsAt: (x: number) => (x < 0 ? FLAG.deck | FLAG.span : x < 200 ? FLAG.up | FLAG.span : 0) });
    const body = { ...createVehicle(1, SPEC, 0, 0, 0).body, up: true, under: false };
    expect([0, 1].map((level) => ground.blocks({ ...body, x: -50 }, level))).toEqual([false, true]);
    expect([0, 1].map((level) => ground.blocks({ ...body, x: -50, up: false }, level))).toEqual([true, false]);
    expect([0, 1].map((level) => ground.blocks({ ...body, x: 50 }, level))).toEqual([true, true]);
    expect([0, 1].map((level) => ground.blocks({ ...body, x: 300, up: false }, level))).toEqual([true, true]);
  });
});
