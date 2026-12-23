/** Pixels per block. Roofs consist of blocks, so every coordinate must be a multiple of this. */
export const BLOCK = 2;

export type Box = readonly [x: number, y: number, width: number, height: number];

/** Drawing board for one roof. Positions are game pixels, colours #rrggbb, empty blocks are transparent. */
export class Plan {
  readonly width: number;
  readonly height: number;
  readonly cols: number;
  readonly rows: number;
  readonly cells: (string | null)[];
  readonly problems: string[] = [];

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.cols = width / BLOCK;
    this.rows = height / BLOCK;
    this.cells = Array<string | null>(this.cols * this.rows).fill(null);
    this.check([0, 0, width, height], 'canvas');
  }

  /** Notes coordinates that do not fit the block grid or the canvas. */
  check([x, y, width, height]: Box, what: string): void {
    if ([x, y, width, height].some((n) => n % BLOCK !== 0)) this.problems.push(`${what} is off the grid: ${x}, ${y}, ${width}, ${height}`);
    if (x < 0 || y < 0 || x + width > this.width || y + height > this.height) this.problems.push(`${what} leaves the canvas: ${x}, ${y}, ${width}, ${height}`);
  }

  at(col: number, row: number): string | null {
    return col < 0 || row < 0 || col >= this.cols || row >= this.rows ? null : this.cells[row * this.cols + col];
  }

  set(col: number, row: number, colour: string | null): void {
    if (col >= 0 && row >= 0 && col < this.cols && row < this.rows) this.cells[row * this.cols + col] = colour;
  }

  /** Colours every block of a rectangle; `pick` gets pixels measured from its top left corner. */
  fill([x, y, width, height]: Box, pick: string | ((u: number, v: number) => string | null)): void {
    for (let v = 0; v < height; v += BLOCK) {
      for (let u = 0; u < width; u += BLOCK) {
        const colour = typeof pick === 'string' ? pick : pick(u, v);
        if (colour) this.set((x + u) / BLOCK, (y + v) / BLOCK, colour);
      }
    }
  }

  /** Rectangle with an outline. */
  panel(box: Box, outline: string, pick: string | ((u: number, v: number) => string | null), line = BLOCK): void {
    const [x, y, width, height] = box;
    this.fill(box, outline);
    this.fill([x + line, y + line, width - 2 * line, height - 2 * line], pick);
  }

  /** `pick` gets the distance from the centre and the offsets, all in pixels. */
  disc(cx: number, cy: number, diameter: number, pick: string | ((distance: number, dx: number, dy: number) => string | null)): void {
    const radius = diameter / 2;
    this.fill([cx - radius, cy - radius, diameter, diameter], (u, v) => {
      const [dx, dy] = [u + BLOCK / 2 - radius, v + BLOCK / 2 - radius];
      const distance = Math.hypot(dx, dy);
      if (distance > radius) return null;
      return typeof pick === 'string' ? pick : pick(distance, dx, dy);
    });
  }

  /** Every block becomes `size` x `size` pixels. */
  picture(size: number, background: string | null = null): { width: number; height: number; rgba: Uint8Array } {
    const [width, height] = [this.cols * size, this.rows * size];
    const rgba = new Uint8Array(width * height * 4);
    const view = new DataView(rgba.buffer);
    const known = new Map<string | null, number>([[null, 0]]);
    this.cells.forEach((cell, i) => {
      const colour = cell ?? background;
      let value = known.get(colour);
      if (value === undefined) known.set(colour, value = parseInt(`${colour?.slice(1)}ff`, 16));
      const [left, top] = [(i % this.cols) * size, Math.floor(i / this.cols) * size];
      for (let y = top; y < top + size; y++) for (let x = left; x < left + size; x++) view.setUint32((y * width + x) * 4, value);
    });
    return { width, height, rgba };
  }
}
