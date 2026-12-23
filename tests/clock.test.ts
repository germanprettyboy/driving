import { describe, expect, it } from 'vitest';
import { FixedClock } from '../src/core/clock.ts';
import { angleDelta } from '../src/core/math.ts';
import { createRng } from '../src/core/rng.ts';

describe('fixed clock', () => {
  it('runs the same number of steps at any frame rate', () => {
    const count = (fps: number): number => {
      const clock = new FixedClock(1 / 60);
      let steps = 0;
      for (let i = 0; i < fps * 10; i++) steps += clock.advance(1 / fps);
      return steps;
    };
    for (const fps of [30, 60, 75, 120, 144]) expect(Math.abs(count(fps) - 600)).toBeLessThanOrEqual(1);
  });

  it('runs exactly one step per frame at 60 Hz', () => {
    const clock = new FixedClock(1 / 60);
    for (let i = 0; i < 1000; i++) expect(clock.advance(1 / 60)).toBe(1);
  });

  it('does not try to catch up after a long pause', () => {
    expect(new FixedClock(1 / 60).advance(30)).toBeLessThanOrEqual(6);
  });
});

describe('helpers', () => {
  it('turns the short way round', () => {
    expect(angleDelta(3, -3)).toBeCloseTo(Math.PI * 2 - 6);
    expect(angleDelta(-3, 3)).toBeCloseTo(6 - Math.PI * 2);
  });

  it('repeats random numbers for the same seed', () => {
    const a = createRng(7);
    const b = createRng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
