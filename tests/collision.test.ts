import { describe, expect, it } from 'vitest';
import { STEP } from '../src/config.ts';
import { createBody } from '../src/physics/body.ts';
import { collide } from '../src/physics/collide.ts';
import { boxPoints, createPolygon } from '../src/physics/polygon.ts';
import { applyGroundDrag, Physics } from '../src/physics/solver.ts';
import { speedOf, TestTrack, wall } from './helpers.ts';

describe('polygon overlap', () => {
  const box = (x: number, y: number, angle = 0) => createPolygon(boxPoints(x, y, angle, 10, 5));

  it('finds nothing between separate boxes', () => {
    expect(collide(box(0, 0), box(21, 0))).toBeNull();
    // Bounds overlap here, the boxes themselves do not.
    expect(collide(box(0, 0), box(17, 13, Math.PI / 4))).toBeNull();
  });

  it('reports depth, direction and two points for flat contact', () => {
    const hit = collide(box(0, 0), box(18, 0));
    expect(hit?.nx).toBeCloseTo(1);
    expect(hit?.ny).toBeCloseTo(0);
    expect(hit?.points).toHaveLength(2);
    expect(hit?.points[0].depth).toBeCloseTo(2);
  });

  it('points from the first to the second whichever is the reference', () => {
    const forth = collide(box(0, 0, 0.6), box(12, 6));
    const back = collide(box(12, 6), box(0, 0, 0.6));
    expect(forth && forth.nx * 12 + forth.ny * 6).toBeGreaterThan(0);
    expect(back && back.nx * 12 + back.ny * 6).toBeLessThan(0);
  });
});

describe('hitting walls', () => {
  it('never drives through a wall at top speed', () => {
    const track = new TestTrack('aal', [wall(3750, -1000, 30, 2000)]);
    track.run(12, { throttle: 1 });
    expect(track.vehicle.body.x).toBeLessThan(3750 - 40);
  });

  it('keeps most of its speed when brushing a wall', () => {
    const track = new TestTrack('aal', [wall(0, 100, 15000, 100)], 0.22);
    track.run(0.1, { throttle: 1 });
    track.vehicle.body.vx = 500 * Math.cos(0.22);
    track.vehicle.body.vy = 500 * Math.sin(0.22);
    track.run(1.2, { throttle: 1 });
    expect(track.speed).toBeGreaterThan(375);
    expect(track.vehicle.body.y).toBeLessThan(100);
    expect(Math.abs(track.vehicle.body.angle)).toBeLessThan(0.15);
  });

  it('can always reverse out of a corner', () => {
    const track = new TestTrack('aal', [wall(500, -750, 100, 1500), wall(-750, 75, 1500, 100)], 0.1);
    track.run(4, { throttle: 1, steer: 1 });
    const stuckX = track.vehicle.body.x;
    track.run(2, { brake: 1 });
    expect(track.vehicle.body.x).toBeLessThan(stuckX - 150);
  });
});

describe('hitting other things', () => {
  const ram = (mass: number): { car: number; other: number } => {
    const other = createBody({ id: 2, x: 300, y: 0, angle: 0, length: 90, width: 40, mass, drag: 0 });
    const car = createBody({ id: 1, x: 0, y: 0, angle: 0, length: 90, width: 40, mass: 1400, drag: 0 });
    car.vx = 500;
    const physics = new Physics([]);
    for (let i = 0; i < 60; i++) physics.step([car, other], STEP);
    return { car: car.vx, other: other.vx };
  };

  it('pushes light things far and heavy things hardly', () => {
    const light = ram(100);
    const equal = ram(1400);
    const heavy = ram(9000);
    expect(light.other).toBeGreaterThan(equal.other);
    expect(equal.other).toBeGreaterThan(heavy.other);
    expect(light.car).toBeGreaterThan(425);
    expect(heavy.car).toBeLessThan(50);
  });

  it('conserves momentum between free bodies', () => {
    const { car, other } = ram(1400);
    expect(car + other).toBeCloseTo(500, 5);
  });

  it('knocks anchored things over only when hit hard enough', () => {
    const hit = (speed: number): number => {
      const post = createBody({ id: 2, x: 75, y: 0, angle: 0, length: 15, width: 15, mass: 130, anchor: 175 });
      const car = createBody({ id: 1, x: 0, y: 0, angle: 0, length: 90, width: 40, mass: 1400, drag: 0 });
      car.vx = speed;
      const physics = new Physics([]);
      for (let i = 0; i < 30; i++) physics.step([car, post], STEP);
      return post.x - 75;
    };
    expect(hit(125)).toBe(0);
    expect(hit(375)).toBeGreaterThan(25);
  });

  it('passes a hit on through things at rest, in the same way as through waking ones', () => {
    const push = (resting: boolean): number[] => {
      const crates = [75, 110, 145].map((x, i) => createBody({ id: i + 2, x, y: 0, angle: 0, length: 25, width: 25, mass: 60 }));
      for (const crate of crates) crate.resting = resting;
      const car = createBody({ id: 1, x: 0, y: 0, angle: 0, length: 90, width: 40, mass: 1400, drag: 0 });
      car.vx = 300;
      const physics = new Physics([]);
      for (let i = 0; i < 30; i++) physics.step([car, ...crates], STEP);
      expect(crates.every((crate) => !crate.resting)).toBe(true);
      return crates.map((crate) => crate.x);
    };
    push(true).forEach((x, i) => expect(x).toBeCloseTo(push(false)[i], 0));
  });

  it('forgets resting things that leave the world', () => {
    const crate = createBody({ id: 2, x: 200, y: 0, angle: 0, length: 25, width: 25, mass: 60 });
    crate.resting = true;
    const car = createBody({ id: 1, x: 0, y: 0, angle: 0, length: 90, width: 40, mass: 1400, drag: 0 });
    const physics = new Physics([]);
    physics.step([car, crate], STEP);
    car.vx = 600;
    for (let i = 0; i < 60; i++) physics.step([car], STEP);
    expect(car.vx).toBe(600);
    expect(crate.x).toBe(200);
  });

  it('spins a car that is clipped at the rear', () => {
    const other = createBody({ id: 2, x: 0, y: 0, angle: 0, length: 90, width: 40, mass: 1400 });
    const car = createBody({ id: 1, x: -35, y: -150, angle: Math.PI / 2, length: 90, width: 40, mass: 1400, drag: 0 });
    car.vy = 500;
    const physics = new Physics([]);
    for (let i = 0; i < 20; i++) physics.step([car, other], STEP);
    expect(Math.abs(other.spin)).toBeGreaterThan(1);
  });

  it('comes to rest and stays quiet', () => {
    const body = createBody({ id: 1, x: 0, y: 0, angle: 0, length: 25, width: 25, mass: 50 });
    body.vx = 375;
    body.spin = 5;
    const physics = new Physics([]);
    for (let i = 0; i < 120; i++) {
      applyGroundDrag(body, STEP);
      physics.step([body], STEP);
    }
    expect(body.resting).toBe(true);
    expect(speedOf(body)).toBe(0);
  });
});
