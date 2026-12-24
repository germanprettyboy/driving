import { Canvas } from './canvas.ts';
import { planesOf } from './roofs.ts';
import type { House } from './tile.ts';

/** Where shadows fall, per px of height; the sun stands in the north-west. */
export const SUN = { x: 0.42, y: 0.55 };
/** Shadows are shorter than they really are, so that streets stay easy to read: this many px of height per metre. */
export const HEIGHT = 8.5;
/** Nothing throws a longer shadow than something of this height in m. */
const TALLEST = 49;
/** Height that a ray of sun loses from one row of pixels to the next, and how far it moves sideways. */
const DROP = 1 / (SUN.y * HEIGHT);
const ASIDE = SUN.x / SUN.y;
/** How far away a house may stand whose shadow falls into a picture, in px. */
export const SHADOW = Math.ceil(TALLEST * HEIGHT * SUN.y);
/** What is higher by less than this throws no shadow, so that roofs do not shade themselves. */
const LEAST = 0.35;

let heights = new Float32Array(0);

/**
 * Lets the sun shine over the roofs, row by row from north to south, and marks every pixel of a picture that it does not reach, on the ground as well as on lower roofs.
 * `top` and `left` are the corner of the picture in px of the tile, `y` that of the tile in px of the city.
 */
export function shadowOf(houses: readonly House[], left: number, top: number, size: number, y: number): Uint8Array | null {
  const field = new Canvas(size + SHADOW, left - SHADOW, top - SHADOW, false, false);
  const across = field.size;
  const near = houses.filter(({ bounds }) => field.touches(bounds));
  if (near.length === 0) return null;
  if (heights.length < across * across) heights = new Float32Array(across * across);
  heights.fill(0, 0, across * across);
  for (const house of near) {
    for (const plane of planesOf(house)) {
      const { h, gx, gy } = plane;
      field.fill(plane.rings, (at, from, to, row) => {
        let height = h + (field.left + from + 0.5) * gx + (field.top + row + 0.5) * gy;
        for (const end = at + to - from; at < end; at++, height += gx) if (height > heights[at]) heights[at] = height;
      });
    }
  }
  const dark = new Uint8Array(size * size);
  let any = false;
  const first = y + field.top;
  for (let row = 1; row < across; row++) {
    const aside = Math.floor((first + row) * ASIDE) - Math.floor((first + row - 1) * ASIDE);
    const inside = row >= SHADOW;
    let at = row * across + aside;
    let into = (row - SHADOW) * size - SHADOW + aside;
    for (let column = aside; column < across; column++, at++, into++) {
      const ray = Math.min(heights[at - across - aside], TALLEST) - DROP;
      if (ray <= heights[at] + LEAST) continue;
      heights[at] = ray;
      if (inside && column >= SHADOW) {
        dark[into] = 1;
        any = true;
      }
    }
  }
  return any ? dark : null;
}
