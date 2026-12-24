import { blots, noise, type Canvas } from './canvas.ts';
import { SUN } from './shadow.ts';

/** A hedge with its measured width and height. */
export interface Hedge {
  /** Half its width in px. */
  half: number;
  /** How far its shadow falls, in px. */
  high: number;
  /** From dark to light, as 0xRRGGBB. */
  leaves: readonly number[];
}

const LEAVES: Readonly<Record<string, readonly number[]>> = {
  dark: [0x14261c, 0x1d3626, 0x294a32, 0x38603f, 0x4d7a53],
  green: [0x203c1b, 0x305428, 0x447034, 0x5b8b43, 0x79a65a],
  light: [0x36521f, 0x4f742d, 0x6d943e, 0x8cb055, 0xadc874],
  red: [0x38291b, 0x543d27, 0x745634, 0x937347, 0xb29362],
};
/** Pixels of one tuft. */
const TUFT = 5;

const known = new Map<string, Hedge | null>();

/** Reads a style such as `hedge/13/22/dark`; see tools/munich/hedges.py. Null for everything else. */
export function hedgeOf(style: string): Hedge | null {
  let found = known.get(style);
  if (found === undefined) {
    const [name, half, high, leaves] = style.split('/');
    found = name !== 'hedge' ? null : half ? { half: Number(half), high: Number(high), leaves: LEAVES[leaves] ?? LEAVES.green } : { half: 8, high: 14, leaves: LEAVES.green };
    known.set(style, found);
  }
  return found;
}

/** One straight piece of a clipped hedge: flat on top, light where it turns to the sun, with an edge that grew. `x` and `y` are the corner of the tile in px of the city. */
export function drawHedge(canvas: Canvas, { half, leaves }: Hedge, ax: number, ay: number, bx: number, by: number, x: number, y: number): void {
  const length = Math.hypot(bx - ax, by - ay) || 1;
  const [nx, ny] = [-(by - ay) / length, (bx - ax) / length];
  const away = -(nx * SUN.x + ny * SUN.y) / Math.hypot(SUN.x, SUN.y);
  const colours = leaves.map((value) => ((255 << 24) | ((value & 255) << 16) | (value & 0xff00) | (value >> 16)) >>> 0);
  canvas.bar(ax, ay, bx, by, half + 1, half * 0.7, (at, from, to, row) => {
    for (let column = from; column < to; column++, at++) {
      const [u, v] = [column + canvas.left, row + canvas.top];
      const side = ((u + 0.5 - ax) * nx + (v + 0.5 - ay) * ny) / half;
      const [wx, wy] = [u + x, v + y];
      const edge = Math.abs(side) - 0.86 - 0.24 * noise(Math.floor(wx / TUFT), Math.floor(wy / TUFT));
      if (edge > 0) continue;
      // Where it bends down at its sides, it turns to the light or away from it.
      const slope = side * side * side;
      const light = 0.56 + slope * away * 0.42 + (blots(wx, wy, TUFT) - 0.5) * 0.42 + (noise(wx, wy) - 0.5) * 0.3;
      canvas.pixels[at] = edge * half > -1 ? colours[0] : colours[Math.min(Math.max(Math.floor(light * colours.length), 0), colours.length - 1)];
    }
  });
}

/** The shadow of one piece, from its foot to where its top throws it. */
export function shadeHedge(canvas: Canvas, { half, high }: Hedge, ax: number, ay: number, bx: number, by: number, value: number): void {
  const steps = Math.ceil((high * Math.hypot(SUN.x, SUN.y)) / half);
  for (let k = 1; k <= steps; k++) {
    const [dx, dy] = [(high * SUN.x * k) / steps, (high * SUN.y * k) / steps];
    canvas.bar(ax + dx, ay + dy, bx + dx, by + dy, half, half * 0.5, (at, from, to) => canvas.pixels.fill(value, at, at + to - from));
  }
}
