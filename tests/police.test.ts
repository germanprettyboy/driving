import { describe, expect, it } from 'vitest';
import policeData from '../data/police.json';
import { parsePolice } from '../src/ai/rules.ts';
import { Streets } from '../src/ai/streets.ts';
import { MapTerrain } from '../src/ai/terrain.ts';
import { TravelMap } from '../src/ai/travel-map.ts';
import { STARS, Wanted } from '../src/ai/wanted.ts';
import { sirenVoices } from '../src/audio/sirens.ts';
import { STEP } from '../src/config.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { CATALOG, GARAGE, POLICE } from '../src/data.ts';
import { NO_INPUT } from '../src/physics/vehicle.ts';
import { Chase, CITY } from './chase-lab.ts';

const streets = new Streets(CITY);
const terrain = new MapTerrain(CITY, CATALOG, []);

describe('wanted level', () => {
  it('reaches a star at a time, or several at once after something bad', () => {
    const wanted = new Wanted();
    expect(wanted.add(STARS[0] - 1)).toBe(false);
    expect(wanted.level).toBe(0);
    expect(wanted.add(1)).toBe(true);
    expect(wanted.level).toBe(1);
    wanted.add(STARS[2]);
    expect(wanted.level).toBe(3);
    wanted.add(10000);
    expect(wanted.level).toBe(5);
  });

  it('loses a star for every while out of sight and starts over when seen', () => {
    const wanted = new Wanted();
    wanted.add(STARS[1]);
    for (let i = 0; i < 9; i++) wanted.update(false, 10, 1);
    wanted.update(true, 10, 1);
    for (let i = 0; i < 9; i++) wanted.update(false, 10, 1);
    expect(wanted.level).toBe(2);
    wanted.update(false, 10, 1);
    expect(wanted.level).toBe(1);
    for (let i = 0; i < 10; i++) wanted.update(false, 10, 1);
    expect(wanted).toMatchObject({ level: 0, points: 0 });
  });
});

describe('rules of the police', () => {
  it('get harder with every star', () => {
    for (const key of ['units', 'pace', 'closing', 'charge', 'patience'] as const) {
      const values = POLICE.levels.map((level) => level[key]);
      expect(values).toEqual([...new Set(values)].sort((a, b) => a - b));
    }
    const late = POLICE.levels.map(({ reaction }) => reaction);
    expect(late).toEqual([...late].sort((a, b) => b - a));
  });

  it('report every mistake in the file at once', () => {
    const broken = structuredClone(policeData) as unknown as { patrols: number; levels: Record<string, unknown>[] };
    broken.patrols = -1;
    broken.levels[1].units = 99;
    broken.levels[3].mix = { bicycle: 1 };
    broken.levels.pop();
    expect(() => parsePolice(broken)).toThrow(/"levels" must have 5[^]*"patrols"[^]*level 2: units[^]*level 4: unknown car "bicycle"/);
  });

  it('keep their cars out of the list for players and off the maps', () => {
    expect(GARAGE.cars).toHaveLength(100);
    for (const { id } of POLICE.cars) {
      expect(CATALOG.vehicles.has(id)).toBe(false);
      expect(GARAGE.spec(id).beacon).not.toBeNull();
    }
    expect(GARAGE.cars.every(({ id }) => GARAGE.spec(id).beacon === null)).toBe(true);
  });
});

describe('knowledge of the town', () => {
  it('leads from every street to every other one', () => {
    const travel = new TravelMap(terrain);
    travel.begin(streets.spots[0], 1e9);
    while (travel.working) travel.advance(50000);
    expect(streets.spots.length).toBeGreaterThan(3000);
    expect(streets.spots.filter(({ x, y }) => !Number.isFinite(travel.from(x, y)) || travel.from(x, y) > 1e8)).toEqual([]);
    const { x, y } = streets.spots[streets.spots.length - 1];
    const way = travel.way(x, y, 300 * M);
    expect(way.length).toBeGreaterThan(0);
    const end = way[way.length - 1];
    expect(travel.from(end.x, end.y)).toBeLessThan(travel.from(x, y));
  });

  it('knows that houses hide and streets do not', () => {
    const [house] = CITY.buildings;
    const xs = house.parts.flat().map((point) => point.x);
    const ys = house.parts.flat().map((point) => point.y);
    const y = (Math.min(...ys) + Math.max(...ys)) / 2;
    expect(terrain.sees(Math.min(...xs) - 60, y, Math.max(...xs) + 60, y)).toBe(false);
    const { road, s } = streets.spots[0];
    const [a, b] = [road.path.at(s), road.path.at(Math.min(s + 15 * M, road.path.length))];
    expect(terrain.sees(a.x, a.y, b.x, b.y)).toBe(true);
  });

  it('keeps to the right on every street with traffic both ways', () => {
    for (const { road, s } of streets.spots) {
      if (road.oneway || road.spec.shared) continue;
      expect(streets.lane({ road, s, direction: 1 })).toBeGreaterThan(0);
      expect(streets.lane({ road, s, direction: -1 })).toBeLessThan(0);
    }
  });
});

describe('crimes', () => {
  /** Drives a patrol up behind the player and waits until its crew looks. */
  const watched = (): Chase => {
    const chase = new Chase(5);
    chase.run(3);
    const [unit] = chase.police.squad.units;
    const { body } = chase.world.player;
    chase.run(1, undefined, () => {
      const [x, y] = [body.x - Math.cos(body.angle) * 25 * M, body.y - Math.sin(body.angle) * 25 * M];
      Object.assign(unit.vehicle.body, { x, y, previousX: x, previousY: y, angle: body.angle, vx: 0, vy: 0, spin: 0 });
      return chase.police.inSight;
    });
    expect(chase.police.inSight).toBe(true);
    return chase;
  };

  it('are nothing without a reason: patrols leave a quiet driver alone', () => {
    const chase = watched();
    chase.run(5, () => ({ ...NO_INPUT, throttle: 0.15 }));
    expect(chase.police.level).toBe(0);
  });

  it('include racing past a patrol', () => {
    const chase = watched();
    const { body } = chase.world.player;
    Object.assign(body, { vx: Math.cos(body.angle) * 32 * M, vy: Math.sin(body.angle) * 32 * M });
    chase.run(3, () => ({ ...NO_INPUT, throttle: 1 }), () => chase.police.level > 0);
    expect(chase.police.level).toBe(1);
    expect(chase.police.squad.units.length).toBeGreaterThan(0);
  });

  it('are reported by phone if no police saw them, a few seconds later', () => {
    const chase = new Chase(5);
    const { world, police } = chase;
    const parked = world.vehicles.find((vehicle) => vehicle !== world.player && !vehicle.driven);
    if (!parked) throw new Error('No parked car');
    const hit = { a: world.player.body, b: parked.body, x: 0, y: 0, nx: 1, ny: 0, speed: 15 * M, impulse: 1 };
    police.notice(hit as Parameters<typeof police.notice>[0]);
    expect(police.level).toBe(0);
    chase.run(5, undefined, () => police.level > 0);
    expect(police.level).toBe(1);
  });

  it('do not include being rammed by the police', () => {
    const chase = new Chase(5).want(1);
    const { world, police } = chase;
    chase.run(20, undefined, () => police.squad.units.length > 0);
    const [unit] = police.squad.units;
    const { points } = police.wanted;
    unit.vehicle.forward = 15 * M;
    const { angle } = unit.vehicle.body;
    const ram = { a: unit.vehicle.body, b: world.player.body, x: 0, y: 0, nx: Math.cos(angle), ny: Math.sin(angle), speed: 15 * M, impulse: 1 };
    police.notice(ram as Parameters<typeof police.notice>[0]);
    expect(police.wanted.points).toBe(points);
  });
});

describe('stars by hand', () => {
  it('go up and down one at a time, start a pursuit and end it', () => {
    const chase = new Chase(2);
    const { police } = chase;
    police.adjust(-1);
    expect(police.level).toBe(0);
    for (let level = 1; level <= 5; level++) {
      police.adjust(1);
      expect(police.level).toBe(level);
    }
    police.adjust(1);
    expect(police.level).toBe(5);
    chase.run(6);
    expect(police.squad.units.some(({ vehicle }) => vehicle.alarm)).toBe(true);
    for (let level = 4; level >= 0; level--) {
      police.adjust(-1);
      expect(police.level).toBe(level);
    }
    chase.run(3);
    expect(police.level).toBe(0);
    expect(police.squad.units.some(({ vehicle }) => vehicle.alarm)).toBe(false);
  });

  it('bring police back on duty that were switched off', () => {
    const { police } = new Chase(2);
    police.enabled = false;
    police.adjust(-1);
    expect(police.enabled).toBe(false);
    police.adjust(1);
    expect(police.enabled).toBe(true);
    expect(police.level).toBe(1);
  });
});

describe('sirens', () => {
  it('sound for cars on a mission only, the nearest first, and rise in pitch while coming closer', () => {
    const { world } = new Chase(1);
    expect(sirenVoices(world)).toEqual([]);
    const { body } = world.player;
    const spec = GARAGE.spec('patrol_estate');
    const cars = [150, 90, 60, 30].map((away) => world.addVehicle(spec, body.x + away * M, body.y, Math.PI));
    for (const car of cars) car.alarm = true;
    const still = sirenVoices(world);
    expect(still).toHaveLength(3);
    expect(still[0].volume).toBeGreaterThan(still[1].volume);
    expect(still[0].side).toBeGreaterThan(0);
    cars[3].body.vx = -40 * M;
    expect(sirenVoices(world)[0].pitch).toBeGreaterThan(still[0].pitch * 1.08);
    cars[3].body.vx = 40 * M;
    expect(sirenVoices(world)[0].pitch).toBeLessThan(still[0].pitch * 0.92);
  });
});

it('one step of the police never takes long', () => {
  const chase = new Chase(2).want(5);
  chase.run(12);
  const times: number[] = [];
  for (let i = 0; i < 300; i++) {
    const begin = performance.now();
    chase.world.step(NO_INPUT, STEP);
    times.push(performance.now() - begin);
  }
  times.sort((a, b) => a - b);
  // A frame has 16.7 ms. Tests run next to each other, so this only catches gross mistakes.
  expect(times[Math.floor(times.length * 0.9)]).toBeLessThan(10);
});
