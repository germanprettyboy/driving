import { createRng } from '../core/rng.ts';

/** Vessels that start at each corner, and how many times one may fork. */
const TRUNKS = 6;
const FORKS = 4;
/** Length of a trunk as share of the shorter side of the picture. */
const REACH = 0.62;

/**
 * Blood vessels that grow from the four corners. Red holds how far along its vessel a pixel lies (0 at the corner, 255 at the
 * furthest tip), so that a shader can let them grow; green is 0 where there is no vessel and brighter for thick ones,
 * blue differs from vessel to vessel.
 */
export function growVeins(width: number, height: number, seed = 7): Uint8Array {
  const random = createRng(seed);
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  const reach = Math.min(width, height) * REACH;

  const dot = (x: number, y: number, order: number, thickness: number, tone: number): void => {
    for (let dy = 0; dy < thickness; dy++) {
      for (let dx = 0; dx < thickness; dx++) {
        const [px, py] = [Math.round(x) + dx - (thickness >> 1), Math.round(y) + dy - (thickness >> 1)];
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        const at = (py * width + px) * 4;
        const value = Math.min(Math.round(order * 255), 255);
        if (pixels[at + 1] > 0 && pixels[at] <= value) continue;
        pixels[at] = value;
        pixels[at + 1] = 90 + thickness * 50;
        pixels[at + 2] = tone;
      }
    }
  };
  const grow = (x: number, y: number, heading: number, from: number, length: number, forks: number, tone: number): void => {
    // Vessels wind around their course, with a sharp kink now and then, but never curl up.
    let bend = 0;
    const next = 0.2 + random() * 0.3;
    let forked = false;
    for (let gone = 0; gone < length; gone++) {
      bend = bend * 0.93 + (random() - 0.5) * 0.3;
      if (random() < 0.05) bend += (random() - 0.5) * 1.3;
      x += Math.cos(heading + bend);
      y += Math.sin(heading + bend);
      const order = (from + gone) / (reach * 1.35);
      const thickness = forks === FORKS && gone < length * 0.35 ? 3 : forks >= FORKS - 1 && gone < length * 0.6 ? 2 : 1;
      dot(x, y, order, thickness, tone);
      if (forks > 0 && !forked && gone > length * next) {
        forked = true;
        const side = random() < 0.5 ? -1 : 1;
        grow(x, y, heading + side * (0.35 + random() * 0.4), from + gone, (length - gone) * (0.65 + random() * 0.4), forks - 1, tone);
        if (random() < 0.7) grow(x, y, heading - side * (0.45 + random() * 0.5), from + gone, (length - gone) * (0.4 + random() * 0.4), forks - 2, tone);
      }
    }
  };
  for (const [x, y, middle] of [[0, 0, 1], [width - 1, 0, 3], [width - 1, height - 1, 5], [0, height - 1, 7]]) {
    for (let i = 0; i < TRUNKS; i++) {
      const spread = ((i + 0.5) / TRUNKS - 0.5) * 1.5 + (random() - 0.5) * 0.2;
      // Along the longer side vessels have more room.
      const length = reach * (0.7 + random() * 0.35) * (1 + Math.abs(spread) * 0.2);
      grow(x, y, (middle * Math.PI) / 4 + spread, 0, length, FORKS, Math.floor(random() * 256));
    }
  }
  return pixels;
}
