import { createRng, type Rng } from '../src/core/rng.ts';

/** Tiny pixel canvas for drawing sprites in code. */
export class Canvas {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly random: Rng;

  constructor(width: number, height: number, seed = 1) {
    this.width = width;
    this.height = height;
    this.rgba = new Uint8Array(width * height * 4);
    this.random = createRng(seed);
  }

  /** Sets one pixel. Colours are #rrggbb or #rrggbbaa. */
  dot(x: number, y: number, colour: string): this {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return this;
    const value = parseInt(colour.slice(1).padEnd(8, 'f'), 16);
    const at = (Math.floor(y) * this.width + Math.floor(x)) * 4;
    this.rgba.set([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255], at);
    return this;
  }

  /** Like `dot`, but wraps around the edges, for tiling textures. */
  wrap(x: number, y: number, colour: string): this {
    const { width, height } = this;
    return this.dot(((x % width) + width) % width, ((y % height) + height) % height, colour);
  }

  rect(x: number, y: number, width: number, height: number, colour: string): this {
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) this.dot(x + i, y + j, colour);
    return this;
  }

  frame(x: number, y: number, width: number, height: number, colour: string): this {
    this.rect(x, y, width, 1, colour).rect(x, y + height - 1, width, 1, colour);
    return this.rect(x, y, 1, height, colour).rect(x + width - 1, y, 1, height, colour);
  }

  disc(cx: number, cy: number, radius: number, colour: string): this {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= radius) this.dot(x, y, colour);
      }
    }
    return this;
  }

  /** Scatters single pixels, wrapping at the edges. */
  speckle(share: number, colours: readonly string[]): this {
    const count = Math.round(this.width * this.height * share);
    for (let i = 0; i < count; i++) {
      const colour = colours[Math.floor(this.random() * colours.length)];
      this.dot(Math.floor(this.random() * this.width), Math.floor(this.random() * this.height), colour);
    }
    return this;
  }

  isEmpty(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return true;
    return this.rgba[(y * this.width + x) * 4 + 3] === 0;
  }
}
