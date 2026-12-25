import { describe, expect, it } from 'vitest';
import { Gates, type GateData } from '../src/city/gates.ts';
import type { Motorist } from '../src/city/motorist.ts';
import type { Outlook } from '../src/city/on-rails.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { createBody, updateShape, type Body } from '../src/physics/body.ts';
import type { World } from '../src/sim/world.ts';

const DT = 1 / 60;
/** A street that runs north through two tracks at y = -2 and 2 m, 3 m wide on each side. Gates for those who come, and one for those who leave at the north. */
const CROSSING: GateData = [[0, -2 * M, 0, 2 * M], [3.5 * M, 5 * M, 180, 3.4 * M, 1, -3.5 * M, -5 * M, 0, 3.4 * M, 1, 3.5 * M, -5 * M, 180, 3.4 * M, 2]];

/** Something on rails that comes from the west: its nose is `away` m in front of the crossing and does 20 m/s. */
const train = (away: number, level = 0): Outlook => {
  const [length, speed] = [70, 20];
  const points = Array.from({ length: 60 }, (_, i) => {
    const s = -length + i * 8;
    return { x: (s - away) * M, y: 2 * M, s: s * M, after: Math.max(s / speed - 14, 0), level };
  });
  const xs = points.map(({ x }) => x);
  return { points, length: length * M, width: 3 * M, clear: 2.6, minX: Math.min(...xs), maxX: Math.max(...xs), minY: 2 * M, maxY: 2 * M };
};

class Place {
  away: number | null = null;
  level = 0;
  time = 0;
  readonly world = {
    events: [] as { type: string }[], bodies: [] as Body[], player: { body: { x: 30 * M, y: 0 } },
    trams: null, trains: { known: [{ outlook: () => (this.away === null ? [] : [train(this.away, this.level)]) }] },
    physics: { queryBodies: (minX: number, minY: number, maxX: number, maxY: number, visit: (body: Body) => void): void => {
      for (const body of this.world.bodies) if (body.shape.minX <= maxX && body.shape.maxX >= minX && body.shape.minY <= maxY && body.shape.maxY >= minY) visit(body);
    } },
  };
  readonly gates = new Gates(this.world as unknown as World, [CROSSING]);

  run(seconds: number, watch: () => void = () => undefined): void {
    for (let i = 0; i < seconds * 60; i++) {
      this.gates.update(DT);
      if (this.away !== null) this.away -= 20 * DT;
      this.time += DT;
      watch();
    }
  }

  get downs(): number[] {
    return this.gates.crossings[0].gates.map(({ down }) => down);
  }
}

/** Somebody who drives north from `y` m, on the right side of the street or the left one. */
const driver = (y: number, speed: number, x = 1.6, turned = false): Motorist => {
  const way = turned ? 1 : -1;
  return {
    vehicle: { body: createBody({ id: 1, x: x * M, y: y * M, angle: (way * Math.PI) / 2, length: 90, width: 36, mass: 1400 }) }, speed, s: 0,
    ahead: (reach: number) => Array.from({ length: Math.ceil(reach / 2) + 1 }, (_, i) => ({ x: x * M, y: (y + way * i * 2) * M, s: i * 2 * M, level: 0 })),
    to: (at: number) => (at - 45) / M,
  } as unknown as Motorist;
};

describe('the gates of a level crossing', () => {
  it('warn first, are down before the train is there, and open behind it', () => {
    const place = new Place();
    place.run(1);
    expect(place.downs).toEqual([0, 0, 0]);
    place.away = 600;
    let [lit, shut, came, gone, open] = [0, 0, 0, 0, 0];
    place.run(60, () => {
      const [crossing] = place.gates.crossings;
      const [entry, , exit] = place.downs;
      if (crossing.alarm !== null && !lit) lit = place.time;
      // Nobody is locked in: those who leave have a few seconds more.
      if (entry < 1 && !came) expect(exit).toBeLessThanOrEqual(entry);
      if (entry === 1 && !shut) shut = place.time;
      if ((place.away as number) <= 0 && !came) {
        came = place.time;
        expect(exit).toBe(1);
      }
      if ((place.away as number) < -73 && !gone) gone = place.time;
      if (gone && entry === 0 && !open) open = place.time;
      if (came && !gone) expect(place.downs).toEqual([1, 1, 1]);
    });
    expect(came - lit).toBeGreaterThan(15);
    expect(came - lit).toBeLessThan(25);
    expect(shut - lit).toBeCloseTo(8, 0);
    expect(open - gone).toBeLessThan(6);
    expect(open).toBeGreaterThan(gone);
  });

  it('ring while they close, and then no more', () => {
    const place = new Place();
    place.away = 330;
    place.run(20);
    const { length } = place.world.events;
    expect(place.world.events.every(({ type }) => type === 'bell')).toBe(true);
    expect(length).toBeGreaterThan(3);
    expect(length).toBeLessThan(8);
  });

  it('stay open for a train on a bridge above', () => {
    const place = new Place();
    [place.away, place.level] = [100, 1];
    place.run(3);
    expect(place.gates.crossings[0].alarm).toBeNull();
  });

  it('stop those who come, but nobody who is through', () => {
    const place = new Place();
    expect(place.gates.holds(driver(30, 8))).toBeNull();
    place.away = 200;
    place.run(4);
    const metres = (line: number | null): number | null => (line === null ? null : line / M);
    // Seven metres of rails, then some room in front of the gate.
    expect(metres(place.gates.holds(driver(30, 8)))).toBeCloseTo(30 - 5 - 2.4, 1);
    expect(metres(place.gates.holds(driver(-30, 8, -1.6, true)))).toBeCloseTo(30 - 5 - 2.4, 1);
    expect(place.gates.holds(driver(3, 8))).toBeNull();
    expect(place.gates.holds(driver(-3, 5, -1.6, true))).toBeNull();
    // On the way out, and somebody on another street.
    expect(place.gates.holds(driver(0, 5))).toBeNull();
    expect(place.gates.holds(driver(30, 8, 12))).toBeNull();
    // Far too fast and far too close to stop.
    expect(place.gates.holds(driver(12, 16))).toBeNull();
    expect(place.gates.holds(driver(9.4, 0))).not.toBeNull();
  });

  it('break when somebody drives through, and are mended later', () => {
    const place = new Place();
    place.away = 200;
    place.run(9);
    const car = createBody({ id: 2, x: 1.6 * M, y: 9 * M, angle: -Math.PI / 2, length: 90, width: 36, mass: 1400 });
    place.world.bodies.push(car);
    place.run(0.5);
    const [gate, other] = place.gates.crossings[0].gates;
    expect(gate.bent).toBe(0);
    car.vy = -10 * M;
    place.run(0.8, () => {
      car.y += car.vy * DT;
      updateShape(car);
    });
    expect(Math.abs(gate.bent)).toBeCloseTo(1.25);
    // It points along the way of the car now, and only this one.
    expect(Math.sin(gate.angle + gate.bent)).toBeLessThan(-0.9);
    expect(other.bent).toBe(0);
    place.away = null;
    place.run(70);
    expect(gate.bent).toBe(0);
  });

  it('are left open when nobody is there to see them', () => {
    const place = new Place();
    place.away = 200;
    place.run(9);
    place.world.player.body = { x: 900 * M, y: 0 };
    place.run(1);
    expect(place.gates.near).toEqual([]);
    expect(place.downs).toEqual([0, 0, 0]);
  });
});
