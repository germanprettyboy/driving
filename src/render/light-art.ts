import { BufferImageSource, Texture } from 'pixi.js';
import { clamp, smoothstep } from '../core/math.ts';

/**
 * Pictures of light. Red, green and blue fall on the street, alpha falls on roofs and crowns, so the two are not
 * premultiplied. Everything is added up; the shader doubles it, 128 is the light of one street lamp.
 */
function lightTexture(width: number, height: number, look: (u: number, v: number) => [street: number, roofs: number]): Texture {
  const resource = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [street, roofs] = look((x + 0.5) / width, (y + 0.5) / height).map((value) => Math.round(clamp(value, 0, 1) * 255));
      resource.set([street, street, street, roofs], (y * width + x) * 4);
    }
  }
  return new Texture({ source: new BufferImageSource({ resource, width, height, format: 'rgba8unorm', scaleMode: 'linear', alphaMode: 'premultiplied-alpha' }) });
}

const round = (u: number, v: number): number => Math.max(1 - Math.hypot(u * 2 - 1, v * 2 - 1), 0);

/** How far a headlight shines to both sides, as share of its reach. */
export const BEAM_WIDE = 0.75;

export interface LightArt {
  /** A pool of light around a lamp, some of it in the trees above. */
  pool: Texture;
  /** Light that stays on the street: lamps of cars. */
  spot: Texture;
  /** Light on roofs only. */
  roof: Texture;
  /** What falls out of a window, to the right. */
  window: Texture;
  /** What a headlight lights up, from the lamp at the left to the right. */
  beam: Texture;
}

export function drawLights(): LightArt {
  return {
    pool: lightTexture(64, 64, (u, v) => {
      const near = round(u, v);
      const light = near ** 1.7 * 0.92 + smoothstep(0.86, 1, near) * 0.3;
      return [light, light * 0.42];
    }),
    spot: lightTexture(48, 48, (u, v) => [round(u, v) ** 1.8, 0]),
    roof: lightTexture(32, 32, (u, v) => [0, smoothstep(0, 0.55, round(u, v))]),
    window: lightTexture(32, 32, (u, v) => {
      const side = Math.abs(v * 2 - 1) / (0.62 + u * 0.38);
      return [(1 - smoothstep(0.3, 1, side)) * (1 - u) ** 1.9 * smoothstep(-0.03, 0.05, u), 0];
    }),
    beam: lightTexture(128, 128, (u, v) => {
      const side = (v * 2 - 1) * BEAM_WIDE;
      const away = Math.hypot(u, side);
      const angle = Math.atan2(side, u);
      // The bright middle, the wide glow close to the car, and the finger that lights the kerb on the right.
      const middle = Math.exp(-((angle / 0.27) ** 2)) * (1 - smoothstep(0.25, 1, away)) * 0.75;
      const wide = Math.exp(-((angle / 0.52) ** 2)) * (1 - smoothstep(0, 0.5, away)) * 0.6;
      const kerb = Math.exp(-(((angle - 0.2) / 0.13) ** 2)) * (1 - smoothstep(0.3, 1, away)) * 0.22;
      return [(middle + wide + kerb) * smoothstep(0, 0.02, away) * (1 - smoothstep(0.9, 1, away)) * (1 - smoothstep(0.42, 0.6, Math.abs(angle))), 0];
    }),
  };
}
