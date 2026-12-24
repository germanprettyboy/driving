import { describe, expect, it } from 'vitest';
import { freight, rush } from '../src/city/rush.ts';

describe('the traffic of a day', () => {
  it('is as usual in the early afternoon', () => {
    for (const isFast of [false, true]) expect(rush(13, isFast)).toBeCloseTo(1, 5);
    expect(freight(13)).toBeCloseTo(1, 5);
  });

  it('has two rush hours and empty streets at night', () => {
    expect(rush(7.5)).toBeGreaterThan(1.3);
    expect(rush(17.2)).toBeGreaterThan(1.5);
    expect(rush(16.5, true)).toBeGreaterThan(2);
    expect(rush(10.5)).toBeLessThan(1);
    expect(rush(3)).toBeLessThan(0.08);
    expect(rush(23.2)).toBeLessThan(0.45);
  });

  it('brings trucks in the morning, not when everybody drives home', () => {
    expect(freight(9.5)).toBeGreaterThan(1.05);
    expect(freight(18)).toBeLessThan(0.4);
  });

  it('never jumps, not at midnight either', () => {
    for (let hour = 0; hour < 24; hour += 0.05) expect(Math.abs(rush(hour + 0.05, true) - rush(hour, true))).toBeLessThan(0.1);
  });
});
