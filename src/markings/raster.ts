import type { Point } from '../physics/polygon.ts';
import type { Paint } from './paint.ts';
import type { PaintColour } from './spec.ts';

/** Same spot, same number: 0 to 1. */
function noise(x: number, y: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Size of worn and well kept areas, in pixels. */
const BLOT = 14;

/** Wear comes in areas, not as even dust. */
function isWorn(x: number, y: number, wear: number): boolean {
  const chance = noise(x, y);
  if (chance > wear * 2.6) return false;
  const [column, row] = [Math.floor(x / BLOT), Math.floor(y / BLOT)];
  const [u, v] = [x / BLOT - column, y / BLOT - row];
  const above = noise(column, row) * (1 - u) + noise(column + 1, row) * u;
  const below = noise(column, row + 1) * (1 - u) + noise(column + 1, row + 1) * u;
  const blot = above * (1 - v) + below * v;
  return chance < wear * (0.1 + blot * blot * 2.5);
}

/** Calls `paint` for every pixel whose centre lies inside the outline. Neighbouring shapes never share or miss one. */
function fill(points: readonly Point[], width: number, height: number, left: number, top: number, paint: (column: number, row: number) => void): void {
  let low = Infinity;
  let high = -Infinity;
  for (const { y } of points) {
    if (y < low) low = y;
    if (y > high) high = y;
  }
  const first = Math.max(Math.ceil(low - top - 0.5), 0);
  const last = Math.min(Math.ceil(high - top - 0.5), height);
  const crossings: number[] = [];
  for (let row = first; row < last; row++) {
    const y = top + row + 0.5;
    crossings.length = 0;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[j];
      const b = points[i];
      if (a.y <= y !== b.y <= y) crossings.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const from = Math.max(Math.ceil(crossings[i] - left - 0.5), 0);
      const to = Math.min(Math.ceil(crossings[i + 1] - left - 0.5), width);
      for (let column = from; column < to; column++) paint(column, row);
    }
  }
}

/** Draws paint into a picture whose top left corner lies at a whole world pixel. Returns whether anything was drawn. */
export function rasterise(
  rgba: Uint8Array, width: number, height: number, left: number, top: number,
  paints: readonly Paint[], colours: Record<PaintColour, string>,
): boolean {
  let drawn = false;
  for (const { points, colour, wear, hatch } of paints) {
    const value = parseInt(colours[colour].slice(1), 16);
    const [red, green, blue] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    fill(points, width, height, left, top, (column, row) => {
      const x = left + column;
      const y = top + row;
      if (wear > 0 && isWorn(x, y, wear)) return;
      if (hatch) {
        const across = (x * hatch.dx + y * hatch.dy) % hatch.period;
        if ((across < 0 ? across + hatch.period : across) >= hatch.stripe) return;
      }
      const at = (row * width + column) * 4;
      rgba[at] = red;
      rgba[at + 1] = green;
      rgba[at + 2] = blue;
      rgba[at + 3] = 255;
      drawn = true;
    });
  }
  return drawn;
}

/** Sorts paint into square tiles, so that only visible ones have to be drawn. */
export class PaintTiles {
  readonly size: number;
  private readonly tiles = new Map<string, Paint[]>();

  constructor(paints: readonly Paint[], size: number) {
    this.size = size;
    for (const paint of paints) {
      const xs = paint.points.map((p) => p.x);
      const ys = paint.points.map((p) => p.y);
      const [x0, x1] = [Math.floor(Math.min(...xs) / size), Math.floor(Math.max(...xs) / size)];
      const [y0, y1] = [Math.floor(Math.min(...ys) / size), Math.floor(Math.max(...ys) / size)];
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const key = `${x},${y}`;
          const tile = this.tiles.get(key);
          if (tile) tile.push(paint);
          else this.tiles.set(key, [paint]);
        }
      }
    }
  }

  at(column: number, row: number): readonly Paint[] {
    return this.tiles.get(`${column},${row}`) ?? [];
  }
}
