import { describe, expect, it } from 'vitest';
import { hillLight, Hills, readHeights, riseAt, shadeHills, SlopeSense } from '../src/city/hills.ts';
import { STEP } from '../src/config.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import type { Body } from '../src/physics/body.ts';
import { ASPHALT, GRASS, TestTrack } from './helpers.ts';

/** Heights as tools/munich/hills.py writes them, from metres at nodes every 10 m, the first of them 10 m outside of the tile. */
function written(height: (x: number, y: number) => number): Int16Array {
  const steps = (row: number, column: number): number => (row < 0 || column < 0 ? 0 : Math.round(height((column - 1) * 10, (row - 1) * 10) * 10));
  const numbers: number[] = [];
  for (let row = 0; row < 53; row++) for (let column = 0; column < 53; column++) numbers.push(steps(row, column) - steps(row - 1, column) - steps(row, column - 1) + steps(row - 1, column - 1));
  let at = 0;
  return readHeights(() => numbers[at++]);
}

describe('hills', () => {
  it('come back from the file as they were measured', () => {
    const hills = new Hills(written((x, y) => 500 + 0.1 * x - 0.05 * y));
    for (const [x, y] of [[0, 0], [123, 456], [500, 500]]) expect(hills.height(x * M, y * M)).toBeCloseTo(500 + 0.1 * x - 0.05 * y, 0);
    const { x, y } = hills.slope(250 * M, 77 * M);
    expect(x).toBeCloseTo(0.1);
    expect(y).toBeCloseTo(-0.05);
    expect(hills.most).toBeCloseTo(0.15);
  });

  it('lie in the light from the north-west and leave water and level ground alone', () => {
    const [WATER, SOIL] = [0xe0808080, 0xff808080];
    const drawn = (height: (x: number, y: number) => number, value: number): number => {
      const pixels = new Uint32Array(500 * 500).fill(value);
      const light = hillLight(written(height));
      if (light) shadeHills(pixels, 500, 1000, 1000, light, (alpha) => alpha !== 0xe0);
      const sum = pixels.reduce((all, pixel) => all + (pixel & 255), 0);
      expect(pixels.every((pixel) => pixel >>> 24 === value >>> 24)).toBe(true);
      return sum / pixels.length / 128;
    };
    expect(hillLight(written(() => 520))).toBeNull();
    // Rises to the south-east: it looks at the light.
    expect(drawn((x, y) => 100 + 0.1 * (x + y), SOIL)).toBeGreaterThan(1.08);
    expect(drawn((x, y) => 400 - 0.1 * (x + y), SOIL)).toBeLessThan(0.92);
    expect(drawn((x, y) => 100 + 0.1 * (x + y), WATER)).toBe(1);
  });

  it('are steps along a street, and no motorway is as steep as a lane in the hills', () => {
    const street = { heights: [1000, 1020, 1020, 1000], speed: 30 };
    const length = 60 * M;
    expect(riseAt(street, length, 5 * M)).toBeCloseTo(0.1);
    expect(riseAt(street, length, 30 * M)).toBe(0);
    expect(riseAt(street, length, 60 * M)).toBeCloseTo(-0.1);
    expect(riseAt({ heights: [0, 600], speed: 120 }, length, 0)).toBeCloseTo(0.08);
    expect(riseAt({ heights: [0, 600], speed: 30 }, length, 0)).toBeCloseTo(0.25);
    expect(riseAt({ heights: [], speed: 30 }, length, 0)).toBe(0);
  });

  it('are felt without a jump where one begins', () => {
    const body = { x: 0 } as Body;
    const sense = new SlopeSense(({ x }) => ({ x: x > 0 ? 0.2 : 0, y: 0 }));
    expect(sense.under(body, STEP).x).toBe(0);
    body.x = 1;
    let [before, most] = [0, 0];
    for (let i = 0; i < 90; i++) {
      const { x } = sense.under(body, STEP);
      most = Math.max(most, x - before);
      before = x;
    }
    expect(before).toBeCloseTo(0.2, 2);
    expect(most).toBeLessThan(0.02);
  });
});

describe('a car on a hill', () => {
  const uphill = { ...ASPHALT, slope: { x: 0.12, y: 0 } };
  const downhill = { ...ASPHALT, slope: { x: -0.12, y: 0 } };
  const after = (ground: typeof ASPHALT, seconds: number, throttle = 1): TestTrack => {
    const track = new TestTrack();
    track.ground = ground;
    return track.run(seconds, { throttle });
  };

  it('climbs slower than it drives down', () => {
    const [up, flat, down] = [uphill, ASPHALT, downhill].map((ground) => after(ground, 6).kmh);
    expect(up).toBeLessThan(flat - 8);
    expect(down).toBeGreaterThan(flat + 8);
  });

  it('rolls on downhill without gas and slows down uphill', () => {
    const coasting = (ground: typeof ASPHALT): number => {
      const track = after(ASPHALT, 2);
      track.ground = ground;
      return track.run(2).kmh;
    };
    expect(coasting(uphill)).toBeLessThan(coasting(ASPHALT) - 10);
    expect(coasting(downhill)).toBeGreaterThan(coasting(ASPHALT) + 10);
  });

  it('stays where it stands until it gets gas, and does not slide down sideways', () => {
    for (const slope of [{ x: 0.2, y: 0 }, { x: -0.2, y: 0 }, { x: 0, y: 0.2 }]) {
      for (const ground of [ASPHALT, GRASS]) {
        const track = new TestTrack();
        track.ground = { ...ground, slope };
        track.run(5);
        expect(Math.hypot(track.vehicle.body.x, track.vehicle.body.y)).toBeLessThan(0.05 * M);
      }
    }
  });

  it('does not roll back while the gas is too little to climb, forwards or in reverse', () => {
    for (const [ground, input] of [[uphill, { throttle: 0.02 }], [downhill, { brake: 0.02 }]] as const) {
      const track = new TestTrack();
      track.ground = ground;
      let farthest = 0;
      track.run(4, input, () => { farthest = Math.min(farthest, (ground === uphill ? 1 : -1) * track.vehicle.body.x); });
      expect(farthest).toBeGreaterThan(-0.05 * M);
    }
    expect(after({ ...ASPHALT, slope: { x: 0.2, y: 0 } }, 3, 0.6).vehicle.forward).toBeGreaterThan(5 * M);
  });

  it('needs more way to stop downhill', () => {
    const stopping = (ground: typeof ASPHALT): number => {
      const track = after(ASPHALT, 4);
      const { x } = track.vehicle.body;
      track.ground = ground;
      track.until({ brake: 1 }, () => track.vehicle.forward < 1);
      return track.vehicle.body.x - x;
    };
    expect(stopping(downhill)).toBeGreaterThan(stopping(ASPHALT) * 1.05);
    expect(stopping(uphill)).toBeLessThan(stopping(ASPHALT) * 0.95);
  });

  it('drives on level ground as ever', () => {
    const [plain, level] = [after(ASPHALT, 5), after({ ...ASPHALT, slope: { x: 0, y: 0 } }, 5)];
    expect(level.vehicle.body.x).toBe(plain.vehicle.body.x);
  });
});
