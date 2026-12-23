import { describe, expect, it } from 'vitest';
import { createUnit } from '../src/ai/squad.ts';
import { STEP } from '../src/config.ts';
import { angleDelta } from '../src/core/math.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { GARAGE, POLICE } from '../src/data.ts';
import { NO_INPUT, settleVehicle, steerFor } from '../src/physics/vehicle.ts';
import type { PunctureEvent } from '../src/sim/world.ts';
import { Chase, CITY, openMap } from './chase-lab.ts';

/** A player who gives up at once, run until the police have them. */
function surrendered(level: number, seed: number, car?: string): Chase {
  const chase = new Chase(seed, car).want(level);
  chase.run(40, undefined, () => chase.police.captured || chase.world.driver.dead);
  return chase;
}

describe('aggression', () => {
  it('climbs from stopping to killing', () => {
    const [rammers, pit, capture] = (['rammers', 'pit', 'capture'] as const).map((key) => POLICE.levels.map((level) => level[key]));
    expect(rammers.slice(0, 2)).toEqual([0, 0]);
    expect(rammers).toEqual([...rammers].sort((a, b) => a - b));
    expect(pit[0]).toBe(0);
    expect(pit.slice(1)).toEqual([...new Set(pit.slice(1))].sort((a, b) => b - a));
    expect(capture).toEqual([...new Set(capture)].sort((a, b) => a - b));
  });
});

describe('capture', () => {
  it.each([[1, 2], [1, 3], [2, 2]])('surrounds a player who stands and leaves them unhurt (stars %i, seed %i)', (level, seed) => {
    const { police, world } = surrendered(level, seed);
    expect(police.captured).toBe(true);
    expect(world.driver.health).toBeGreaterThan(90);
    const { body } = world.player;
    const near = police.squad.units.filter(({ vehicle }) => Math.hypot(vehicle.body.x - body.x, vehicle.body.y - body.y) < 9 * M);
    expect(near.length).toBeGreaterThan(1);
  });

  it('needs both ways out blocked, by cars that stand there', () => {
    const chase = new Chase(1).want(1);
    const { police, world } = chase;
    const { body } = world.player;
    const put = (away: number): ReturnType<typeof world.addVehicle> =>
      world.addVehicle(GARAGE.spec('patrol_estate'), body.x + Math.cos(body.angle) * away * M, body.y + Math.sin(body.angle) * away * M, body.angle);
    const watch = (cars: ReturnType<typeof put>[]): boolean => {
      chase.run(STEP);
      for (let i = 0; i < 6; i++) police.capture.update(world.player, cars.map((car) => car.body), STEP);
      return police.capture.closed;
    };
    const behind = put(-5.2);
    expect(watch([behind])).toBe(false);
    // One that is about to hit the tail does not block the road ahead.
    Object.assign(behind.body, { vx: Math.cos(body.angle) * 4 * M, vy: Math.sin(body.angle) * 4 * M });
    expect(watch([behind])).toBe(false);
    expect(watch([behind, put(5.2)])).toBe(true);
  });

  it('takes a while, and getting away undoes it', () => {
    const chase = new Chase(2).want(1);
    const { police, world } = chase;
    chase.run(40, undefined, () => police.grip > 0.5);
    expect(police.grip).toBeGreaterThan(0.5);
    expect(police.captured).toBe(false);
    const { body } = world.player;
    const away = police.station(body.x, body.y);
    if (!away) throw new Error('No police building');
    Object.assign(body, { ...away, previousX: away.x, previousY: away.y, previousAngle: away.angle });
    chase.run(1);
    expect(police.grip).toBeLessThan(0.5);
    chase.run(2);
    expect(police.grip).toBe(0);
  });

  it('ends in front of the nearest police building, healed, in the first car', () => {
    const { police, world } = surrendered(1, 2, 'brawler');
    const { x, y } = world.player.body;
    world.driver.health = 40;
    world.releasePlayer();
    const { player, driver } = world;
    expect(player.spec.id).toBe(CITY.playerSpawn.vehicle);
    expect(driver.health).toBe(100);
    expect(police.level).toBe(0);
    expect(police.grip).toBe(0);
    expect(police.squad.units).toHaveLength(0);
    const houses = CITY.buildings.filter(({ style }) => style.startsWith('police_')).map(({ parts }) => parts[0][0]);
    const from = (house: { x: number; y: number }, place: { x: number; y: number }): number => Math.hypot(house.x - place.x, house.y - place.y) / M;
    const nearest = houses.reduce((a, b) => (from(b, { x, y }) < from(a, { x, y }) ? b : a));
    expect(from(nearest, player.body)).toBeLessThan(60);
  });

  it('ends at the start on a map without police buildings', () => {
    const chase = new Chase(1, 'aal', openMap('roadyard'));
    const { playerSpawn } = chase.world.map;
    expect(chase.police.station(0, 0)).toBeNull();
    Object.assign(chase.world.player.body, { x: playerSpawn.x + 500 });
    chase.world.releasePlayer();
    expect(chase.world.player.body).toMatchObject({ x: playerSpawn.x, y: playerSpawn.y });
  });
});

describe('turning a car around by its tail', () => {
  const road = CITY.roads.reduce((a, b) => (b.path.length > a.path.length ? b : a));
  const LANE = 7.25 * M;

  /** Player at a steady speed on a straight road, one patrol behind, and a driver who countersteers after a quarter of a second. */
  const pushed = (level: number, speed: number, seed = 5): { turned: number; left: number; tried: boolean } => {
    const chase = new Chase(seed);
    const { world, police } = chase;
    const { player } = world;
    const { body } = player;
    const middle = road.path.length * 0.45;
    const { dx, dy } = road.path.at(middle);
    const angle = Math.atan2(dy, dx);
    const [vx, vy] = [dx * speed * M, dy * speed * M];
    const start = road.path.beside(middle, LANE);
    Object.assign(body, { ...start, previousX: start.x, previousY: start.y, angle, previousAngle: angle, vx, vy, spin: 0 });
    settleVehicle(player);
    chase.want(level);
    const behind = road.path.beside(middle - 13 * M, LANE);
    const car = world.addVehicle(GARAGE.spec('patrol_estate'), behind.x, behind.y, angle);
    Object.assign(car.body, { vx, vy });
    settleVehicle(car);
    car.driven = true;
    const unit = createUnit(car, 'follow', world.random, 0.7);
    police.squad.units.push(unit);
    const felt: number[] = [];
    let [turned, tried, since] = [0, false, 0];
    chase.run(9, () => {
      felt.push(angleDelta(body.angle, angle) * 0.8 - body.spin * 0.1);
      const steer = tried ? steerFor(player, felt[Math.max(felt.length - 16, 0)]) : 0;
      return { ...NO_INPUT, steer, throttle: Math.hypot(body.vx, body.vy) < speed * M ? 0.7 : 0.1 };
    }, () => {
      tried ||= unit.role === 'pit' && unit.charge === 'run';
      if (!tried) return false;
      if (Math.hypot(body.vx, body.vy) > 3 * M) turned = Math.max(turned, Math.abs(angleDelta(body.angle, Math.atan2(body.vy, body.vx))));
      return ++since > 150;
    });
    return { turned, left: Math.hypot(body.vx, body.vy) / M / speed, tried };
  };

  // Ten seeds each gave 66 to 84 degrees at 28 m/s and about 123 at 38 m/s, with half of the speed gone.
  it.each([28, 38])('works from two stars on (%i m/s)', (speed) => {
    const { tried, turned, left } = pushed(2, speed);
    expect(tried).toBe(true);
    expect(turned).toBeGreaterThan(0.9);
    expect(left).toBeLessThan(0.7);
  });

  it('only makes a slow car slide, which a good driver catches', () => {
    const { tried, turned } = pushed(2, 18);
    expect(tried).toBe(true);
    expect(turned).toBeGreaterThan(0.45);
  });

  it('is not tried with one star', () => {
    expect(pushed(1, 28).tried).toBe(false);
  });
});

describe('tyres', () => {
  it('burst one at a time and pull the car to their side', () => {
    const { world } = new Chase(1);
    const { player } = world;
    world.puncture(player, 0);
    world.puncture(player, 0);
    expect(world.events.filter(({ type }) => type === 'puncture')).toHaveLength(1);
    expect(player.damage.wear.pull).toBeLessThan(0);
    world.puncture(player, 1);
    expect(player.damage.wear.pull).toBeCloseTo(0);
    expect([...player.damage.flats]).toEqual([1, 1, 0, 0]);
  });

  it('burst on spikes, each where it is, and the band is pulled away', () => {
    const chase = new Chase(1);
    const { world, police } = chase;
    const { body, damage } = world.player;
    const [cos, sin] = [Math.cos(body.angle), Math.sin(body.angle)];
    police.spikes.push({ x: body.x + cos * 12 * M, y: body.y + sin * 12 * M, angle: body.angle + Math.PI / 2, half: 5 * M, since: 0 });
    // Without a pursuit the band would be cleared away.
    chase.want(4);
    Object.assign(body, { vx: cos * 25 * M, vy: sin * 25 * M });
    const bursts: PunctureEvent[] = [];
    for (let i = 0; i < 1.6 / STEP; i++) {
      world.step(NO_INPUT, STEP);
      for (const event of world.events) if (event.type === 'puncture') bursts.push(event);
      world.events.length = 0;
    }
    expect(bursts).toHaveLength(4);
    expect(new Set(bursts.map(({ x, y }) => `${x} ${y}`)).size).toBe(4);
    expect([...damage.flats]).toEqual([1, 1, 1, 1]);
    expect(damage.wear.frontGrip).toBeLessThan(0.8);
    expect(police.spikes).toHaveLength(0);
    world.resetPlayer();
    expect([...damage.flats]).toEqual([0, 0, 0, 0]);
    expect(damage.wear.frontGrip).toBe(1);
  });
});
