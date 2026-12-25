import { clamp, easeShare, lerp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Body } from '../physics/body.ts';
import type { Point } from '../physics/polygon.ts';
import type { LaneEdge } from './tile.ts';

/** Metres between two heights that tools/munich/hills.py measured, how many lie along the edge of a tile with one beyond each side, and metres per step of a number. */
const CELL = 10;
const NODES = 53;
const STEP = 0.1;
/** Slopes in between are worked out at the inner ones. */
const INNER = NODES - 2;
/** Where the light comes from, as in all pictures, and how much a slope changes it: as much as on maps, more than in nature. */
const LIGHT = Math.SQRT1_2;
const CONTRAST = 0.85;
const [DARKEST, BRIGHTEST] = [0.62, 1.22];
/** Nobody sees less. */
const LEAST = 0.008;

/** Reads heights that were written as what each one differs from the plane through its neighbours, in steps. */
export function readHeights(number: () => number, columns = NODES, rows = NODES): Int16Array {
  const heights = new Int16Array(columns * rows);
  for (let row = 0, at = 0; row < rows; row++) {
    let along = 0;
    for (let column = 0; column < columns; column++, at++) {
      along += number();
      heights[at] = along + (row > 0 ? heights[at - columns] : 0);
    }
  }
  return heights;
}

/** How bright ground is that rises so many metres per metre to the right and downwards on the map: 1 where it is level, more where it faces the light. */
export function brightness(x: number, y: number, contrast = CONTRAST): number {
  // It rises towards the south-east where it faces the north-west.
  return clamp(1 + (contrast * (x + y) * LIGHT) / Math.sqrt(1 + 4 * (x * x + y * y)), DARKEST, BRIGHTEST);
}

/** No street is steeper: fast ones, from so many km/h on, and all others. Short pieces beside a bridge may seem to be. */
const FAST = 80;
const [STEEP_FAST, STEEP] = [0.08, 0.25];

/** Metres that a street of `length` px rises per metre, `s` px from its beginning. */
export function riseAt({ heights, speed }: Pick<LaneEdge, 'heights' | 'speed'>, length: number, s: number): number {
  const pieces = heights.length - 1;
  if (pieces < 1) return 0;
  const i = clamp(Math.floor((s / length) * pieces), 0, pieces - 1);
  const most = speed >= FAST ? STEEP_FAST : STEEP;
  return clamp(((heights[i + 1] - heights[i]) * STEP * M * pieces) / length, -most, most);
}

/** Steps between two looks at the ground, and how fast a slope is felt, per second: a car is longer than the edge where one street ends and the next one begins. */
const LOOK_EVERY = 6;
const FELT = 5;

/** The slope below those who drive, without jumps. */
export class SlopeSense {
  private readonly slopeUnder: (body: Body) => Point;
  private readonly known = new WeakMap<Body, Point & { goal: Point; wait: number }>();
  private count = 0;

  constructor(slopeUnder: (body: Body) => Point) {
    this.slopeUnder = slopeUnder;
  }

  under(body: Body, dt: number): Point {
    let felt = this.known.get(body);
    if (!felt) {
      const goal = this.slopeUnder(body);
      // Not all of them look at the same moment.
      this.known.set(body, felt = { ...goal, goal, wait: 1 + (this.count++ % LOOK_EVERY) });
    }
    if (--felt.wait <= 0) Object.assign(felt, { goal: this.slopeUnder(body), wait: LOOK_EVERY });
    const share = easeShare(FELT, dt);
    felt.x += (felt.goal.x - felt.x) * share;
    felt.y += (felt.goal.y - felt.y) * share;
    return felt;
  }
}

/** The slopes of a tile. */
export class Hills {
  /** Metres that the ground rises per metre to the right and downwards on the map. */
  private readonly x = new Float32Array(INNER * INNER);
  private readonly y = new Float32Array(INNER * INNER);
  private readonly heights: Int16Array;
  /** The steepest slope. */
  readonly most: number;

  constructor(heights: Int16Array) {
    this.heights = heights;
    let most = 0;
    for (let row = 0, at = 0; row < INNER; row++) {
      for (let column = 0; column < INNER; column++, at++) {
        const own = (row + 1) * NODES + column + 1;
        this.x[at] = ((heights[own + 1] - heights[own - 1]) * STEP) / (2 * CELL);
        this.y[at] = ((heights[own + NODES] - heights[own - NODES]) * STEP) / (2 * CELL);
        most = Math.max(most, Math.abs(this.x[at]) + Math.abs(this.y[at]));
      }
    }
    this.most = most;
  }

  /** Metres above the sea at a place in px from the corner of the tile. */
  height(x: number, y: number): number {
    return this.between(this.heights, NODES, x + CELL * M, y + CELL * M) * STEP;
  }

  slope(x: number, y: number): Point {
    return { x: this.between(this.x, INNER, x, y), y: this.between(this.y, INNER, x, y) };
  }

  private between(values: ArrayLike<number>, wide: number, x: number, y: number): number {
    const [u, v] = [Math.min(Math.max(x / (CELL * M), 0), wide - 1.001), Math.min(Math.max(y / (CELL * M), 0), wide - 1.001)];
    const [column, row] = [Math.floor(u), Math.floor(v)];
    const at = row * wide + column;
    return lerp(lerp(values[at], values[at + 1], u - column), lerp(values[at + wide], values[at + wide + 1], u - column), v - row);
  }

  /** How bright the ground is at every node, see `brightness`. */
  light(): Float32Array {
    return Float32Array.from(this.x, (x, at) => brightness(x, this.y[at]));
  }
}

/** How bright the ground of a tile is, every `CELL` metres from its corner on, for `shadeHills`. Null where all of it is level. */
export function hillLight(heights: Int16Array): Float32Array | null {
  const hills = new Hills(heights);
  return hills.most * CONTRAST < LEAST ? null : hills.light();
}

/**
 * Lets slopes be brighter or darker in a picture of `size` px whose corner lies at `left`, `top` in its tile. `isLit` tells by the
 * uppermost byte of a pixel whether it belongs to the ground or to what grows on it.
 */
export function shadeHills(pixels: Uint32Array, size: number, left: number, top: number, light: Float32Array, isLit: (alpha: number) => boolean): void {
  const lit = Uint8Array.from({ length: 256 }, (_, alpha) => (isLit(alpha) ? 1 : 0));
  const step = CELL * M;
  for (let y = 0, at = 0; y < size; y++) {
    const v = Math.min((y + top + 0.5) / step, INNER - 1.001);
    const row = Math.floor(v);
    for (let x = 0; x < size;) {
      const column = Math.min(Math.floor((x + left + 0.5) / step), INNER - 2);
      const until = Math.min((column + 1) * step - left, size);
      const node = row * INNER + column;
      const from = lerp(light[node], light[node + INNER], v - row);
      const to = lerp(light[node + 1], light[node + INNER + 1], v - row);
      const more = (to - from) / step;
      let factor = from + ((x + left + 0.5) / step - column) * (to - from);
      if (Math.abs(from - 1) < LEAST && Math.abs(to - 1) < LEAST) {
        at += until - x;
        x = until;
        continue;
      }
      for (; x < until; x++, at++, factor += more) {
        const pixel = pixels[at];
        if (lit[pixel >>> 24] === 0) continue;
        // Steps of a few shades, blended by a fine pattern, as everything else is drawn.
        const f = (Math.floor(factor * 40 + (((x * 5 + y * 3) & 7) + 0.5) / 8) / 40) * 256;
        const [red, green, blue] = [((pixel & 255) * f) >> 8, (((pixel >> 8) & 255) * f) >> 8, (((pixel >> 16) & 255) * f) >> 8];
        pixels[at] = ((pixel & 0xff000000) | (Math.min(blue, 255) << 16) | (Math.min(green, 255) << 8) | Math.min(red, 255)) >>> 0;
      }
    }
  }
}
