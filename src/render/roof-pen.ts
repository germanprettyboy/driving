import { colour, mix, noise, shade, type Texture } from '../city/canvas.ts';

/** Draws roofs of trams and trains pixel by pixel: the car lies along the picture, its middle line in the middle. */
export class RoofPen {
  readonly long: number;
  readonly high: number;
  readonly pixels: Uint32Array;
  readonly middle: number;
  /** Changes the grain from one car to the next. */
  private readonly seed: number;

  constructor(long: number, high: number, seed = 0) {
    this.long = long;
    this.high = high;
    this.pixels = new Uint32Array(long * high);
    this.middle = (high - 1) / 2;
    this.seed = seed;
  }

  get texture(): Texture {
    return { width: this.long, height: this.high, pixels: this.pixels };
  }

  put(x: number, y: number, value: number): void {
    if (x >= 0 && y >= 0 && x < this.long && y < this.high) this.pixels[Math.round(y) * this.long + Math.round(x)] = value;
  }

  /** Makes what is there lighter or darker. */
  tint(x: number, y: number, factor: number): void {
    const at = Math.round(y) * this.long + Math.round(x);
    this.pixels[at] = shade(this.pixels[at], factor);
  }

  /** A flat box on the middle line, lit from one side, with a thin shadow that ends at `until`. */
  box(x0: number, x1: number, half: number, value: number, until = Infinity): void {
    const { long, middle, pixels, seed } = this;
    for (let x = Math.round(x0); x <= x1; x++) {
      for (let y = Math.ceil(middle - half); y <= middle + half; y++) {
        const [top, bottom] = [y - (middle - half) < 1.5, middle + half - y < 1.5];
        const [left, right] = [x - x0 < 1.5, x1 - x < 1.5];
        pixels[y * long + x] = shade(colour(value), top || left ? 1.16 : bottom || right ? 0.66 : 0.97 + noise(x, y + seed * 53) * 0.06);
      }
    }
    for (let x = Math.round(x0) + 1; x <= x1 + 2 && x < until; x++) this.tint(x, Math.round(middle + half) + 1, 0.7);
  }

  fan(cx: number, cy: number, r: number): void {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        const away = Math.sqrt(x * x + y * y);
        if (away <= r) this.pixels[Math.round(cy + y) * this.long + Math.round(cx + x)] = colour(away > r - 1 ? 0x4a4f55 : (Math.round(Math.atan2(y, x) * 3) & 1) === 0 ? 0x22252a : 0x3a3f45);
      }
    }
  }

  /** Ribs of a cooler. */
  ribs(x0: number, x1: number, half: number, step = 4, factor = 0.72): void {
    for (let x = x0; x < x1; x += step) for (let y = Math.ceil(this.middle - half); y <= this.middle + half; y++) this.tint(x, y, factor);
  }

  /** A line around a place on the middle line. */
  line(x: number, x0: number, y0: number, x1: number, y1: number, value: number, thick: number): void {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
    for (let i = 0; i <= steps; i++) {
      for (let t = 0; t < thick; t++) this.pixels[Math.round(this.middle + y0 + ((y1 - y0) * i) / steps + t - (thick - 1) / 2) * this.long + Math.round(x + x0 + ((x1 - x0) * i) / steps)] = colour(value);
    }
  }

  /** Insulators, the frame, the arm with its elbow, and the strip that touches the wire. */
  pantograph(at: number, half = 16): void {
    const { long, middle, pixels } = this;
    for (const [dx, dy] of [[-20, -9], [-20, 9], [16, -9], [16, 9]]) for (let y = -2; y <= 1; y++) for (let i = -2; i <= 1; i++) pixels[Math.round(middle + dy + y) * long + at + dx + i] = colour(0x7c3b2c);
    for (const side of [-9, 9]) this.line(at, -20, side, 16, side, 0x3a3d43, 2);
    this.line(at, -20, 0, 18, 0, 0x2c2f35, 4);
    this.line(at, -20, 0, 18, 0, 0x9aa1a8, 1);
    for (const x of [16, 20]) for (let y = -half; y <= half; y++) pixels[Math.round(middle + y) * long + at + x] = colour(Math.abs(y) > half - 3 ? 0x2c2f35 : x === 16 ? 0x1c1e22 : 0x6f767d);
  }
}

/** The bellows between two cars, folds across, longer than the gap, so that no hole opens in a bend. */
export function drawBellows(high: number): Texture {
  const long = 18;
  const pixels = new Uint32Array(long * high);
  for (let y = 0; y < high; y++) {
    for (let x = 0; x < long; x++) {
      const rim = Math.min(y, high - 1 - y);
      pixels[y * long + x] = shade(colour(x % 4 < 2 ? 0x33353a : 0x4b4e55), rim < 2 ? 0.7 : 1);
    }
  }
  return { width: long, height: high, pixels };
}

/** A coupling between two that run together. */
export function drawCoupling(): Texture {
  const [long, high] = [22, 8];
  const pixels = new Uint32Array(long * high).fill(colour(0x26282d));
  for (let x = 6; x < 16; x++) for (let y = 1; y < 7; y++) pixels[y * long + x] = colour(0x55595f);
  return { width: long, height: high, pixels };
}

/** One leaf of an open door with the lit step in front of it; both leaves are the same. */
export function drawDoor(edge: number, trim: number): Texture {
  const [long, high] = [30, 5];
  const pixels = new Uint32Array(long * high);
  for (let x = 0; x < long; x++) {
    const isLeaf = x < 8 || x >= long - 8;
    for (let y = 0; y < high; y++) pixels[y * long + x] = isLeaf ? (y > 0 && y < 4 ? colour(y === 1 ? edge : mix(colour(trim), colour(0x1d2a36), 0.5) & 0xffffff) : 0) : y < 3 ? colour(y === 2 ? 0x8b8f94 : 0xd9c98e) : 0;
  }
  return { width: long, height: high, pixels };
}
