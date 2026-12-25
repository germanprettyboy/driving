import { BufferImageSource, Texture } from 'pixi.js';
import { noise } from '../city/canvas.ts';

const SIZE = 256;

/** Smooth hills with so many cells along the edge; the right edge fits to the left one. */
function hills(cells: number, seed: number): (x: number, y: number) => number {
  const at = (column: number, row: number): number => noise((column % cells) + seed * 101, (row % cells) + seed * 57);
  return (x, y) => {
    const [px, py] = [(x / SIZE) * cells, (y / SIZE) * cells];
    const [column, row] = [Math.floor(px), Math.floor(py)];
    const ease = (t: number): number => t * t * (3 - 2 * t);
    const [u, v] = [ease(px - column), ease(py - row)];
    const above = at(column, row) * (1 - u) + at(column + 1, row) * u;
    const below = at(column, row + 1) * (1 - u) + at(column + 1, row + 1) * u;
    return above * (1 - v) + below * v;
  };
}

/** Patterns for the shader that repeat without a seam: large blots in red, small ones in green, plain noise in blue. */
export function noiseTexture(): Texture {
  const resource = new Uint8Array(SIZE * SIZE * 4);
  const large = [hills(8, 1), hills(16, 2), hills(32, 3), hills(64, 4)];
  const small = [hills(24, 5), hills(48, 6)];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const red = large[0](x, y) * 0.5 + large[1](x, y) * 0.27 + large[2](x, y) * 0.15 + large[3](x, y) * 0.08;
      const green = small[0](x, y) * 0.68 + small[1](x, y) * 0.32;
      resource.set([red * 255, green * 255, noise(x + 977, y + 331) * 255, 255], (y * SIZE + x) * 4);
    }
  }
  const source = new BufferImageSource({ resource, width: SIZE, height: SIZE, format: 'rgba8unorm', scaleMode: 'linear', addressMode: 'repeat', alphaMode: 'no-premultiply-alpha' });
  return new Texture({ source });
}
