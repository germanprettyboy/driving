import { describe, expect, it } from 'vitest';
import { STEP } from '../src/config.ts';
import { angleDelta } from '../src/core/math.ts';
import { steerTowards } from '../src/input/aim.ts';
import { TestTrack } from './helpers.ts';

describe('a stick that points to where the car should go', () => {
  /** Drives with the thumb at `aim` for some seconds and returns how far off the way of the car is, second by second. */
  const follow = (track: TestTrack, aim: number, seconds: number, pedal: 'throttle' | 'brake', much = 1): number[] => {
    const { vehicle } = track;
    const off: number[] = [];
    for (let i = 0; i < seconds / STEP; i++) {
      const backwards = vehicle.gear < 0;
      track.run(STEP, { [pedal]: much, steer: steerTowards(aim, vehicle.body, backwards) });
      if ((i + 1) % 60 === 0) off.push(angleDelta(backwards ? vehicle.body.angle + Math.PI : vehicle.body.angle, aim));
    }
    return off;
  };

  it('turns the short way round and settles there without swinging, slow or fast', () => {
    for (const start of [0, 2, 6]) {
      for (const aim of [0.6, -0.6, 1.5, -1.5]) {
        const track = new TestTrack();
        track.run(start, { throttle: 1 });
        const off = follow(track, aim, 6, 'throttle', 0.3);
        expect(Math.abs(off[5])).toBeLessThan(0.06);
        // Not far past it.
        expect(Math.min(...off.map((value) => value * Math.sign(aim)))).toBeGreaterThan(-0.15);
      }
    }
  });

  it('is quick about it, at walking pace as well as on a motorway', () => {
    for (const [start, much, seconds] of [[0, 1, 2], [2, 0.2, 1], [6, 0.2, 1], [14, 0.3, 2]]) {
      const track = new TestTrack();
      track.run(start, { throttle: 1 });
      const off = follow(track, 0.5, 4, 'throttle', much);
      expect(Math.abs(off[seconds - 1])).toBeLessThan(0.09);
      expect(Math.min(...off)).toBeGreaterThan(-0.06);
    }
  });

  it('sends the tail there in reverse', () => {
    for (const aim of [Math.PI - 0.6, Math.PI + 0.6, Math.PI / 2]) {
      const off = follow(new TestTrack(), aim, 8, 'brake');
      expect(Math.abs(off[7])).toBeLessThan(0.1);
    }
  });

  it('keeps turning to one side when the way lies behind the car', () => {
    const car = { angle: 0, vx: 200, vy: 0 };
    expect(steerTowards(Math.PI - 0.1, { ...car, spin: -1 }, false)).toBe(-1);
    expect(steerTowards(Math.PI - 0.1, { ...car, spin: 1 }, false)).toBe(1);
    expect(steerTowards(-Math.PI + 0.1, { ...car, spin: 1 }, false)).toBe(1);
  });
});
