import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import carData from '../data/cars.json';
import handlingData from '../data/vehicles.json';
import { STEP } from '../src/config.ts';
import { angleDelta } from '../src/core/math.ts';
import { PIXELS_PER_METRE } from '../src/core/units.ts';
import { CATALOG, GARAGE, POLICE } from '../src/data.ts';
import { createBody } from '../src/physics/body.ts';
import { parseCars } from '../src/physics/cars.ts';
import { Garage } from '../src/physics/garage.ts';
import { parseHandling } from '../src/physics/handling.ts';
import { Physics } from '../src/physics/solver.ts';
import { settleVehicle } from '../src/physics/vehicle.ts';
import { blankCar, brakeLights, exhaustTips, GLOW, tailLamps, turnRight, type Pixels } from '../src/render/car-art.ts';
import { World } from '../src/sim/world.ts';
import { decodePng } from '../tools/png.ts';
import { load, TestTrack, wall } from './helpers.ts';

const DEGREE = Math.PI / 180;
const { cars } = GARAGE;
const ids = GARAGE.fleet.filter(({ group }) => group !== 'Traffic').map(({ id }) => id);
/** Vans, trucks and buses, one of each class. */
const heavy = [...new Map(GARAGE.fleet.filter(({ group }) => group === 'Traffic').map((car) => [car.name, car.id])).values()];

function slip(track: TestTrack): number {
  const { body } = track.vehicle;
  return Math.abs(angleDelta(body.angle, Math.atan2(body.vy, body.vx)));
}

describe('the hundred cars', () => {
  it('are complete and never mention the real models behind them', () => {
    expect(cars).toHaveLength(100);
    expect(new Set(cars.map(({ group }) => group)).size).toBe(10);
    expect(JSON.stringify(carData)).not.toContain('reference');
  });

  /** The same cars as in real life, without the extra force of the game. */
  const real = new Garage(carData, { ...handlingData, all: { ...handlingData.all, force: 1 } }, POLICE.cars);

  it.each(ids)('%s matches its data sheet when forces are real', (id) => {
    const track = new TestTrack(real.spec(id));
    const { sprint, stop, topKmh } = GARAGE.car(id);
    const time = track.until({ throttle: 1 }, () => track.kmh >= 100);
    expect(time / sprint).toBeGreaterThan(0.85);
    expect(time / sprint).toBeLessThan(1.2);
    const brakes = new TestTrack(real.spec(id));
    brakes.vehicle.body.vx = (100 / 3.6) * PIXELS_PER_METRE;
    settleVehicle(brakes.vehicle);
    brakes.until({ brake: 1 }, () => brakes.kmh < 1);
    expect(brakes.vehicle.body.x / PIXELS_PER_METRE / stop).toBeGreaterThan(0.95);
    expect(brakes.vehicle.body.x / PIXELS_PER_METRE / stop).toBeLessThan(1.05);
    track.vehicle.body.vx = (topKmh / 3.6) * PIXELS_PER_METRE * 0.97;
    track.run(10, { throttle: 1 });
    expect(track.kmh / topKmh).toBeGreaterThan(0.95);
    expect(track.kmh / topKmh).toBeLessThan(1.03);
  });

  it.each(ids)('%s turns, slides and stops without losing itself', (id) => {
    const track = new TestTrack(id);
    track.until({ throttle: 1 }, () => track.kmh >= 120);
    let worst = 0;
    track.run(2, { throttle: 0.4, steer: 1 }, () => {
      worst = Math.max(worst, slip(track));
    });
    expect(worst).toBeLessThan(20 * DEGREE);
    expect(track.vehicle.body.angle).toBeGreaterThan(40 * DEGREE);
    expect(track.until({ brake: 1 }, () => track.kmh < 2)).toBeLessThan(4);

    const drift = new TestTrack(id);
    drift.until({ throttle: 1 }, () => drift.kmh >= 80);
    drift.run(0.35, { steer: 1, handbrake: true });
    let widest = 0;
    drift.run(0.3, { steer: 1 }, () => {
      widest = Math.max(widest, slip(drift));
    });
    expect(widest).toBeGreaterThan(12 * DEGREE);
    drift.run(1.5, { throttle: 0.3 });
    expect(drift.kmh < 5 || slip(drift) < 8 * DEGREE).toBe(true);
  });

  it.each(ids)('%s stops at a wall', (id) => {
    const track = new TestTrack(id, [wall(3000, -1500, 30, 3000)]).run(9, { throttle: 1 });
    // Some come to rest alongside, half their width from the wall. Contacts may overlap by a fraction of a pixel.
    const { outline, width } = GARAGE.spec(id);
    const half = outline ? Math.max(...outline.map(({ y }) => y)) : width / 2;
    expect(track.vehicle.body.x).toBeLessThan(3000 - half + 0.5);
  });

  it.each(heavy)('%s, seen in traffic, gets going, takes a bend and stops', (id) => {
    const { topKmh } = GARAGE.car(id);
    const track = new TestTrack(id);
    expect(track.until({ throttle: 1 }, () => track.kmh >= 50)).toBeLessThan(14);
    let worst = 0;
    track.run(2, { throttle: 0.2, steer: 1 }, () => {
      worst = Math.max(worst, slip(track));
    });
    expect(worst).toBeLessThan(20 * DEGREE);
    expect(track.vehicle.body.angle).toBeGreaterThan(30 * DEGREE);
    expect(track.until({ brake: 1 }, () => track.kmh < 2)).toBeLessThan(4);
    const fast = new TestTrack(id).run(60, { throttle: 1 });
    expect(fast.kmh / topKmh).toBeGreaterThan(0.93);
    expect(fast.kmh / topKmh).toBeLessThan(1.06);
  });

  it('have brakes that suit their kind', () => {
    const usual = (group: string): number => {
      const stops = cars.filter((car) => car.group === group).map(({ stop }) => stop);
      return stops.reduce((sum, stop) => sum + stop) / stops.length;
    };
    const order = ['Hypercar', 'Supercar', 'Grand tourer', 'Muscle'].map(usual);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(usual('Classic')).toBeGreaterThan(usual('Supercar') * 1.4);
  });

  it.each(['zielflagge', 'aal', 'goat', 'legende', 'tempest'])('%s still steers around something with the brakes on', (id) => {
    const track = new TestTrack(id);
    track.until({ throttle: 1 }, () => track.kmh >= 100);
    const { x, y } = track.vehicle.body;
    let worst = 0;
    track.until({ brake: 1, steer: 1 }, () => {
      worst = Math.max(worst, track.kmh > 15 ? slip(track) : 0);
      return track.kmh < 5;
    });
    expect(track.vehicle.body.y - y).toBeGreaterThan(2 * PIXELS_PER_METRE);
    expect(track.vehicle.body.x).toBeGreaterThan(x);
    expect(worst).toBeLessThan(20 * DEGREE);
  });

  it('differ as their data sheets say', () => {
    const turned = (id: string): number => {
      const track = new TestTrack(id);
      track.until({ throttle: 1 }, () => track.kmh >= 70);
      for (let i = 0; i < 60; i++) track.run(STEP, { throttle: track.kmh < 70 ? 0.5 : 0, steer: 1 });
      return track.vehicle.body.angle;
    };
    expect(turned('atom')).toBeGreaterThan(turned('aal') * 1.05);
    expect(turned('aal')).toBeGreaterThan(turned('brawler') * 1.03);
    expect(GARAGE.spec('tempest').drivetrain.gearSpeeds).toHaveLength(1);
    expect(GARAGE.spec('titan').drivetrain.gearSpeeds).toHaveLength(7);
  });
});

describe('car data check', () => {
  it('names every wrong value', () => {
    const [car] = carData;
    const bad = [{ ...car, mass_kg: -1, drive: '4x4' }, car, { ...car, hitbox_m: [[0, 0], [1, 1]] }];
    expect(() => parseCars(bad)).toThrow(/Kobold\.mass_kg[\s\S]*Kobold\.drive[\s\S]*kobold is used twice[\s\S]*hitbox_m/);
    const dented = [[-1, -2], [1, -2], [0, 0], [1, 2], [-1, 2]];
    expect(() => parseCars([{ ...car, hitbox_m: dented }])).toThrow(/convex/);
  });

  it('checks the handling rules as well', () => {
    const { all, drive } = handlingData;
    const bad = { ...handlingData, all: { ...all, grip: 'high' }, drive: { ...drive, AWD: { wings: 2 } }, cars: { aal: { mass: -5 } } };
    expect(() => parseHandling(bad)).toThrow(/all\.grip[\s\S]*drive\.AWD\.wings[\s\S]*cars\.aal\.mass/);
  });

  it('lets values set by hand win and changes cars that already drive', () => {
    const garage = new Garage(carData, handlingData);
    const driven = garage.spec('aal');
    garage.handling = { ...garage.handling, all: { ...garage.handling.all, braking: 0.8 }, cars: { aal: { grip: 1.6 } } };
    expect(driven.grip).toBe(1.6);
    expect(driven.braking).toBe(0.8);
    expect(garage.spec('tern').grip).not.toBe(1.6);
  });
});

describe('outlines from the car data', () => {
  it('are the shape that hits things', () => {
    const { outline } = GARAGE.spec('aal');
    if (!outline) throw new Error('No outline');
    expect(outline).toHaveLength(8);
    // The nose has its corners cut: a post beside it is missed, although a box of that size would hit it.
    const post = (): number => {
      const body = createBody({ id: 2, x: 42, y: 20, angle: 0, length: 4, width: 4, mass: 10 });
      const car = new TestTrack('aal').vehicle.body;
      new Physics([]).step([car, body], STEP);
      return Math.hypot(body.x - 42, body.y - 20);
    };
    expect(post()).toBe(0);
    expect(Math.max(...outline.map(({ x }) => x))).toBeCloseTo(43);
  });
});

describe('changing cars', () => {
  it('keeps place, direction and speed', () => {
    const world = new World(load({ spawns: [{ type: 'player', x: 900, y: 900, point: true }] }), CATALOG, GARAGE.specs);
    for (let i = 0; i < 60; i++) world.step({ steer: 0.3, throttle: 1, brake: 0, handbrake: false }, STEP);
    const { x, y, angle, vx, vy } = world.player.body;
    const count = world.bodies.length;
    world.changeCar(GARAGE.spec('stier'));
    expect(world.player.spec.id).toBe('stier');
    expect(world.player.body).toMatchObject({ x, y, angle, vx, vy });
    expect(world.bodies).toHaveLength(count);
    expect(world.vehicles.filter(({ driven }) => driven)).toEqual([world.player]);
    world.step({ steer: 0, throttle: 1, brake: 0, handbrake: false }, STEP);
    expect(world.player.body.x).not.toBe(x);
  });
});

describe('car pictures', () => {
  const folder = new URL('../assets/cars/', import.meta.url);
  const files = readdirSync(folder).filter((file) => file.endsWith('.png'));
  const read = (file: string): Pixels => {
    const { width, height, rgba } = decodePng(readFileSync(new URL(file, folder)));
    return turnRight({ width, height, rgba: new Uint8ClampedArray(rgba) });
  };

  it('belong to a car and have its size', () => {
    expect(files.length).toBeGreaterThanOrEqual(14);
    for (const file of files) {
      const spec = [...GARAGE.specs.values()].find(({ sprite }) => `${sprite}.png` === `cars/${file}`);
      if (!spec) throw new Error(`${file} belongs to no car`);
      const { width, height } = read(file);
      expect(Math.abs(width - spec.length)).toBeLessThan(3);
      expect(Math.abs(height - spec.width)).toBeLessThan(4);
    }
  });

  it.each(files)('%s has two lamps at its tail that light up', (file) => {
    const car = read(file);
    const lamps = tailLamps(car);
    const middle = car.height / 2;
    expect(lamps.filter(({ y }) => y < middle).length).toBeGreaterThan(3);
    expect(lamps.filter(({ y }) => y >= middle).length).toBeGreaterThan(3);
    const lights = brakeLights(car);
    expect(lights.width).toBe(car.width + GLOW * 2);
    const shining = lamps.every(({ x, y }) => lights.rgba[((y + GLOW) * lights.width + x + GLOW) * 4 + 3] === 255);
    expect(shining).toBe(true);
  });

  it.each(files)('%s has its exhaust at the very end of the tail, left and right', (file) => {
    const car = read(file);
    const tips = exhaustTips(car);
    expect(tips).toHaveLength(2);
    for (const { x, y } of tips) {
      expect(x).toBeLessThanOrEqual(2);
      // Right there or, between double pipes, in the row beside.
      const solid = [y - 1, y, y + 1].some((row) => car.rgba[(row * car.width + x) * 4 + 3] > 127);
      expect(solid).toBe(true);
    }
    const [left, right] = tips;
    expect(left.y).toBeLessThan(car.height / 2 - 4);
    expect(right.y).toBeGreaterThan(car.height / 2 + 3);
  });

  it('show tailpipes where the artist drew them', () => {
    const drawn = { 'car_003.png': [11, 27], 'car_004.png': [12, 28], 'car_031.png': [13, 27], 'car_038.png': [11, 28] };
    for (const [file, rows] of Object.entries(drawn)) expect(exhaustTips(read(file)).map(({ y }) => y)).toEqual(rows);
    expect(exhaustTips(blankCar(80, 36, 0))).toEqual([{ x: 0, y: 9 }, { x: 0, y: 26 }]);
  });

  it('turn without losing a pixel', () => {
    const picture: Pixels = { width: 2, height: 3, rgba: new Uint8ClampedArray([1, 2, 3, 4, 5, 6].flatMap((n) => [n, 0, 0, 255])) };
    const { width, height, rgba } = turnRight(picture);
    expect([width, height]).toEqual([3, 2]);
    // The top row, where the nose is, becomes the right column.
    expect([...rgba].filter((_, i) => i % 4 === 0)).toEqual([5, 3, 1, 6, 4, 2]);
  });

  it('are replaced by a marked box where art is missing', () => {
    const box = blankCar(80, 36, 3);
    expect([box.width, box.height]).toEqual([80, 36]);
    const at = (x: number, y: number): number[] => [...box.rgba.subarray((y * 80 + x) * 4, (y * 80 + x) * 4 + 3)];
    expect(at(76, 18)).not.toEqual(at(20, 18));
    expect(tailLamps(box).length).toBeGreaterThan(8);
  });
});
