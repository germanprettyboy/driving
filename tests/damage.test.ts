import { describe, expect, it } from 'vitest';
import { STEP } from '../src/config.ts';
import { GARAGE } from '../src/data.ts';
import { signedArea } from '../src/physics/polygon.ts';
import { convexHull, crushDepth, depthOf, isIntact, PARTS, partAt, shiftAt, unbend } from '../src/physics/damage.ts';
import { NO_INPUT } from '../src/physics/vehicle.ts';
import { bendCar, bendLights, drawPlan, freshlyHit } from '../src/render/wreck-art.ts';
import { blankCar, brakeLights } from '../src/render/car-art.ts';
import { growVeins } from '../src/render/veins.ts';
import { Driver, injury } from '../src/sim/driver.ts';
import { crash } from './crash-lab.ts';

const INTACT = { power: 1, frontGrip: 1, rearGrip: 1, brakes: 1, pull: 0, rub: 0 };

describe('bodywork', () => {
  it('folds as deep as crash tests say: about half a metre at 50 km/h against a wall', () => {
    const energy = (1500 * (50 / 3.6) ** 2) / 2;
    const depth = crushDepth({ yields: 75, stiffens: 330 }, 1.7, energy);
    expect(depth).toBeGreaterThan(0.35);
    expect(depth).toBeLessThan(0.65);
  });

  it('springs back from small hits and gets deeper with every further big one', () => {
    const metal = { yields: 75, stiffens: 330 };
    expect(crushDepth(metal, 1.5, 5000)).toBe(0);
    expect(crushDepth(metal, 1.5, 5000, 0.3)).toBe(0.3);
    const once = crushDepth(metal, 1.5, 60000);
    expect(crushDepth(metal, 1.5, 60000, once)).toBeGreaterThan(once * 1.2);
  });

  it('is only scratched by gentle hits, which change neither car nor driver', () => {
    for (const into of ['wall', 'car', 'lamp'] as const) {
      const { player, driver } = crash(28, { into });
      expect(player.damage.wear).toEqual(INTACT);
      expect(driver.health).toBe(100);
    }
  });

  it('folds where it was hit', () => {
    const left = crash(60, { angle: 40 }).player.damage;
    expect(depthOf(left, 'front_left')).toBeGreaterThan(depthOf(left, 'front_right') + 0.15);
    expect(depthOf(left, 'rear')).toBeLessThan(0.1);
    const { vehicles, player } = crash(70, { into: 'side' });
    const hit = vehicles.find((vehicle) => vehicle !== player);
    // It stands with its nose down in the picture, so its right side faces the ramming car.
    expect(hit && depthOf(hit.damage, 'door_right')).toBeGreaterThan(0.1);
    expect(hit && depthOf(hit.damage, 'door_left')).toBeLessThan(0.05);
  });

  it('is cut deeper by a tree than by a wall', () => {
    const middle = (into: 'wall' | 'tree'): number => depthOf(crash(50, { into }).player.damage, 'front');
    expect(middle('tree')).toBeGreaterThan(middle('wall') * 1.3);
  });

  it('suffers less in heavy, sturdy cars', () => {
    const cars = GARAGE.cars.map(({ id }) => GARAGE.spec(id)).sort((a, b) => a.mass * a.durability - b.mass * b.durability);
    const [light, heavy] = [cars[0].id, cars[cars.length - 1].id];
    const { player, vehicles } = crash(80, { into: 'car', car: heavy, other: light });
    const other = vehicles.find((vehicle) => vehicle !== player);
    expect(Math.max(...player.damage.depths)).toBeLessThan(Math.max(...(other?.damage.depths ?? [])));
  });

  it('keeps a convex hull that ends at the wall', () => {
    for (const kmh of [40, 80, 160]) {
      const { player } = crash(kmh, { angle: 15 });
      const { outline, shape } = player.body;
      expect(signedArea(outline)).toBeGreaterThan(0);
      expect(shape.xs).toHaveLength(outline.length);
      expect(convexHull(outline)).toHaveLength(outline.length);
      expect(Math.max(...shape.xs)).toBeLessThan(1100 + 3);
      // No gap opens between the folded nose and the wall at the moment of the hit; the car may roll back a little.
      expect(Math.max(...shape.xs)).toBeGreaterThan(1100 - 80);
    }
  });

  it('knows its parts', () => {
    expect(PARTS[partAt(1, 0)]).toBe('front');
    expect(PARTS[partAt(0.5, 0)]).toBe('bonnet');
    expect(PARTS[partAt(0, -1)]).toBe('door_left');
    expect(PARTS[partAt(-1, 1)]).toBe('rear_right');
  });

  it('finds the way back from a bent point to the intact one', () => {
    const { damage } = crash(70, { angle: 20 }).player;
    for (const [x, y] of [[40, -10], [30, 5], [10, 12], [-30, -14]]) {
      const shift = shiftAt(damage, x, y, { x: 0, y: 0 });
      const back = unbend(damage, x + shift.x, y + shift.y, { x: 0, y: 0 });
      expect(Math.hypot(back.x - x, back.y - y)).toBeLessThan(2);
    }
  });
});

describe('a damaged car', () => {
  const race = (world: ReturnType<typeof crash>): number => {
    const { body } = world.player;
    // Turned away from the wall, with an open field ahead.
    Object.assign(body, { x: 1000, y: 1000, angle: Math.PI, vx: 0, vy: 0, spin: 0 });
    for (let i = 0; i < 90; i++) world.step({ ...NO_INPUT, throttle: 1 }, STEP);
    return Math.hypot(body.vx, body.vy);
  };

  it('is slower, and stands still once the engine is dead', () => {
    const [intact, hurt, dead] = [crash(0), crash(78), crash(98)].map(race);
    expect(hurt).toBeLessThan(intact * 0.92);
    expect(dead).toBeLessThan(5);
  });

  it('pulls to the side where a wheel is bent', () => {
    const world = crash(75, { angle: 40 });
    expect(world.player.damage.wear.pull).toBeLessThan(0);
    race(world);
    expect(world.player.body.angle).toBeLessThan(Math.PI);
  });

  it('spares the engine behind the seats in a frontal crash', () => {
    const behind = [...GARAGE.specs.values()].find((spec) => spec.engineBehind && spec.mass > 1300);
    expect(crash(85, { car: behind?.id }).player.damage.wear.power).toBe(1);
  });

  it('is as good as new after a repair, and a new start repairs', () => {
    const world = crash(80);
    const { player } = world;
    const { version } = player.damage;
    world.resetPlayer();
    expect(isIntact(player.damage)).toBe(true);
    expect(player.damage.version).toBeGreaterThan(version);
    expect(player.damage.wear).toEqual(INTACT);
    expect(player.body.outline).toEqual(player.damage.rest);
    expect(world.driver.health).toBe(100);
  });
});

describe('the driver', () => {
  it('survives 50 km/h against a wall hurt, 80 badly, and 130 not at all', () => {
    const [town, road, fast] = [50, 80, 130].map((kmh) => crash(kmh).driver.health);
    expect(town).toBeGreaterThan(75);
    expect(town).toBeLessThan(97);
    expect(road).toBeGreaterThan(20);
    expect(road).toBeLessThan(65);
    expect(fast).toBe(0);
  });

  it('is more at risk from the left, where the door is close', () => {
    expect(injury(0, 12, 1, 0)).toBeGreaterThan(injury(0, -12, 1, 0));
    expect(injury(0, -12, 1, 0)).toBeGreaterThan(injury(-12, 0, 1, 0));
    expect(injury(0, 8, 1, 0.5)).toBeGreaterThan(injury(0, 8, 1, 0) + 40);
  });

  it('feels one crash as one, however many contacts it has', () => {
    const [once, twice] = [new Driver(), new Driver()];
    once.jolt(-18, 0, 1, 0);
    twice.jolt(-9, 0, 1, 0);
    twice.update(STEP);
    twice.jolt(-9, 0, 1, 0);
    expect(twice.health).toBeCloseTo(once.health, 5);
  });

  it('recovers slowly and never fully, until the next start', () => {
    const driver = new Driver();
    driver.jolt(-20, 0, 1, 0);
    const hurt = driver.health;
    for (let i = 0; i < 6; i++) driver.update(1);
    expect(driver.health).toBe(hurt);
    for (let i = 0; i < 120; i++) driver.update(1);
    expect(driver.health).toBeGreaterThan(hurt + 5);
    expect(driver.health).toBeLessThan(100);
    driver.heal();
    expect(driver.health).toBe(100);
  });

  it('dies once, and says so', () => {
    const { events, driver } = crash(150);
    expect(driver.dead).toBe(true);
    expect(events.filter(({ type }) => type === 'death')).toHaveLength(1);
    expect(events.filter(({ type }) => type === 'hurt').length).toBeGreaterThan(0);
  });
});

describe('pictures of damage', () => {
  const car = blankCar(86, 37, 0);
  const filled = (rgba: Uint8ClampedArray): number => rgba.filter((value, i) => i % 4 === 3 && value > 0).length;

  it('leave an intact car as it is', () => {
    const { damage } = crash(0).player;
    expect(bendCar(car, damage).rgba).toEqual(car.rgba);
  });

  it('shorten a crashed car, and put out broken lamps', () => {
    const { damage } = crash(80).player;
    expect(filled(bendCar(car, damage).rgba)).toBeLessThan(filled(car.rgba) * 0.9);
    const rammed = crash(110, { into: 'car' });
    const other = rammed.vehicles.find((vehicle) => vehicle !== rammed.player);
    if (!other) throw new Error('No other car');
    const lights = brakeLights(car);
    expect(filled(bendLights(lights, other.damage).rgba)).toBeLessThan(filled(lights.rgba));
  });

  it('show the plan nose up in white, hit parts in red, lines firmer than faces', () => {
    const intact = drawPlan(car, crash(0).player.damage, 1);
    expect(intact.height).toBeGreaterThan(intact.width);
    const alphas = new Set(intact.rgba.filter((_, i) => i % 4 === 3));
    expect([...alphas].sort((a, b) => a - b)).toEqual([0, 56, 150]);
    const { damage } = crash(70).player;
    const plan = drawPlan(car, damage, 1);
    const reds = [...plan.rgba.keys()].filter((i) => i % 4 === 1 && plan.rgba[i + 2] > 0 && plan.rgba[i] < 150);
    expect(reds.length).toBeGreaterThan(50);
    expect(Math.max(...reds.map((i) => Math.floor(i / 4 / plan.width)))).toBeLessThan(plan.height / 2);
    expect(freshlyHit(damage, new Float32Array(PARTS.length)).has(PARTS.indexOf('front'))).toBe(true);
  });

  it('grow vessels in all four corners and leave the middle free', () => {
    const [width, height] = [480, 270];
    const veins = growVeins(width, height);
    const inside = (x0: number, y0: number): number => {
      let count = 0;
      for (let y = y0; y < y0 + 67; y++) for (let x = x0; x < x0 + 120; x++) if (veins[(y * width + x) * 4 + 1] > 0) count++;
      return count;
    };
    const corners = [inside(0, 0), inside(360, 0), inside(0, 203), inside(360, 203)];
    expect(Math.min(...corners)).toBeGreaterThan(300);
    expect(Math.max(...corners)).toBeLessThan(Math.min(...corners) * 1.8);
    expect(inside(180, 100)).toBe(0);
  });
});
