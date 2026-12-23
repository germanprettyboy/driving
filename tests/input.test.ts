import { describe, expect, it } from 'vitest';
import { shapeStick } from '../src/input/gamepad.ts';

describe('gamepad stick', () => {
  it('ignores wobble, reaches full lock and stays symmetrical', () => {
    expect(shapeStick(0.1)).toBe(0);
    expect(shapeStick(1)).toBe(1);
    expect(shapeStick(-1)).toBe(-1);
    expect(shapeStick(0.5)).toBeGreaterThan(0.2);
    expect(shapeStick(0.5)).toBeLessThan(0.5);
    expect(shapeStick(-0.5)).toBe(-shapeStick(0.5));
  });
});
