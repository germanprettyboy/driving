/** A picture of whole pixels that knows which part of the tile it shows. Colours are numbers 0xAABBGGRR, as in memory. */
export interface Texture {
  width: number;
  height: number;
  pixels: Uint32Array;
}

export function toTexture({ width, height, rgba }: { width: number; height: number; rgba: Uint8Array | Uint8ClampedArray }): Texture {
  return { width, height, pixels: new Uint32Array(new Uint8Array(rgba).buffer) };
}

export function colour(hex: number, alpha = 255): number {
  return ((alpha << 24) | ((hex & 255) << 16) | (hex & 0xff00) | ((hex >> 16) & 255)) >>> 0;
}

/** Makes a colour lighter or darker. */
export function shade(value: number, factor: number): number {
  const [r, g, b] = [(value & 255) * factor, ((value >> 8) & 255) * factor, ((value >> 16) & 255) * factor];
  return ((value & 0xff000000) | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r)) >>> 0;
}

export function mix(a: number, b: number, share: number): number {
  const part = (shift: number): number => Math.round(((a >>> shift) & 255) * (1 - share) + ((b >>> shift) & 255) * share);
  return ((255 << 24) | (part(16) << 16) | (part(8) << 8) | part(0)) >>> 0;
}

/** Same spot, same number: 0 to 1. */
export function noise(x: number, y: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Noise in soft blots of `size` px. */
export function blots(x: number, y: number, size: number): number {
  const [column, row] = [Math.floor(x / size), Math.floor(y / size)];
  const [u, v] = [x / size - column, y / size - row];
  const above = noise(column, row) * (1 - u) + noise(column + 1, row) * u;
  const below = noise(column, row + 1) * (1 - u) + noise(column + 1, row + 1) * u;
  return above * (1 - v) + below * v;
}

type Span = (at: number, from: number, to: number, y: number) => void;

export class Canvas {
  readonly size: number;
  readonly left: number;
  readonly top: number;
  readonly pixels: Uint32Array;
  /** What each pixel belongs to; whoever draws may use it. */
  readonly labels: Uint8Array;
  private readonly rows: number[][];

  /** `left` and `top` are the corner of the picture in px of the tile. Without `coloured` it only knows which pixels lie inside of something. */
  constructor(size: number, left: number, top: number, labelled = false, coloured = true) {
    this.size = size;
    this.left = left;
    this.top = top;
    this.pixels = new Uint32Array(coloured ? size * size : 0);
    this.labels = new Uint8Array(labelled ? size * size : 0);
    this.rows = Array.from({ length: size }, () => []);
  }

  touches({ minX, minY, maxX, maxY }: { minX: number; minY: number; maxX: number; maxY: number }, margin = 0): boolean {
    return minX - margin < this.left + this.size && maxX + margin > this.left && minY - margin < this.top + this.size && maxY + margin > this.top;
  }

  /** Calls `span` for every row of pixels inside an odd number of the outlines. */
  fill(rings: readonly ArrayLike<number>[], span: Span, dx = 0, dy = 0): void {
    const { size, left, top, rows } = this;
    let [first, last] = [size, -1];
    for (const ring of rings) {
      const count = ring.length;
      let [ax, ay] = [ring[count - 2] + dx - left, ring[count - 1] + dy - top];
      for (let i = 0; i < count; i += 2) {
        const [bx, by] = [ring[i] + dx - left, ring[i + 1] + dy - top];
        if (ay !== by) {
          const [low, high] = ay < by ? [ay, by] : [by, ay];
          const from = Math.max(Math.ceil(low - 0.5), 0);
          const to = Math.min(Math.ceil(high - 0.5), size);
          if (from < to) {
            const slope = (bx - ax) / (by - ay);
            for (let row = from; row < to; row++) rows[row].push(ax + (row + 0.5 - ay) * slope);
            if (from < first) first = from;
            if (to - 1 > last) last = to - 1;
          }
        }
        [ax, ay] = [bx, by];
      }
    }
    for (let row = first; row <= last; row++) {
      const crossings = rows[row];
      if (crossings.length === 0) continue;
      if (crossings.length > 1) crossings.sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const from = Math.max(Math.ceil(crossings[i] - 0.5), 0);
        const to = Math.min(Math.ceil(crossings[i + 1] - 0.5), size);
        if (from < to) span(row * size + from, from, to, row);
      }
      crossings.length = 0;
    }
  }

  /** Fills with a repeating picture that lies still in the world. `x` and `y` are the corner of the tile in px of the world. */
  texture(rings: readonly ArrayLike<number>[], texture: Texture, x: number, y: number, label = 0): void {
    const { pixels, labels } = this;
    this.fill(rings, (at, from, to, row) => {
      const line = ((y + this.top + row) % texture.height) * texture.width;
      let column = (x + this.left + from) % texture.width;
      for (let end = at + to - from; at < end; at++) {
        pixels[at] = texture.pixels[line + column];
        if (label > 0) labels[at] = label;
        if (++column === texture.width) column = 0;
      }
    });
  }

  /** One straight piece of a line, `half` px wide to both sides and `more` px longer at both ends. */
  bar(ax: number, ay: number, bx: number, by: number, half: number, more: number, span: Span): void {
    const length = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2) || 1;
    const [fx, fy] = [(bx - ax) / length, (by - ay) / length];
    const [px, py, qx, qy] = [ax - fx * more, ay - fy * more, bx + fx * more, by + fy * more];
    const [sx, sy] = [-fy * half, fx * half];
    if (Math.max(px, qx) + half < this.left || Math.min(px, qx) - half > this.left + this.size || Math.max(py, qy) + half < this.top || Math.min(py, qy) - half > this.top + this.size) return;
    this.fill([[px + sx, py + sy, qx + sx, qy + sy, qx - sx, qy - sy, px - sx, py - sy]], span);
  }

  /** Lays a picture over this one, turned around its middle, hard pixels only. `paint` may change the colour; 0 leaves the pixel out. */
  stamp(texture: Texture, x: number, y: number, angle: number, paint?: (value: number, at: number) => number): void {
    const { width, height, pixels: source } = texture;
    const { size, pixels } = this;
    const [cx, cy] = [x - this.left, y - this.top];
    if (angle === 0) {
      const [startX, startY] = [Math.round(cx - width / 2), Math.round(cy - height / 2)];
      for (let row = Math.max(startY, 0); row < Math.min(startY + height, size); row++) {
        for (let column = Math.max(startX, 0); column < Math.min(startX + width, size); column++) {
          const value = source[(row - startY) * width + column - startX];
          if (value >>> 24 < 128) continue;
          const at = row * size + column;
          pixels[at] = paint ? paint(value, at) || pixels[at] : value;
        }
      }
      return;
    }
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const reachX = (Math.abs(cos) * width + Math.abs(sin) * height) / 2;
    const reachY = (Math.abs(sin) * width + Math.abs(cos) * height) / 2;
    for (let row = Math.max(Math.floor(cy - reachY), 0); row < Math.min(Math.ceil(cy + reachY), size); row++) {
      for (let column = Math.max(Math.floor(cx - reachX), 0); column < Math.min(Math.ceil(cx + reachX), size); column++) {
        const [dx, dy] = [column + 0.5 - cx, row + 0.5 - cy];
        const u = Math.floor(dx * cos + dy * sin + width / 2);
        const v = Math.floor(dy * cos - dx * sin + height / 2);
        if (u < 0 || v < 0 || u >= width || v >= height) continue;
        const value = source[v * width + u];
        if (value >>> 24 < 128) continue;
        const at = row * size + column;
        pixels[at] = paint ? paint(value, at) || pixels[at] : value;
      }
    }
  }
}
