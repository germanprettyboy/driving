import type { Point } from '../physics/polygon.ts';

const CELL = 20;

/** Remembers which ground lies where, in cells of one square metre. */
export class SurfaceGrid {
  readonly names: string[];
  private readonly columns: number;
  private readonly rows: number;
  private readonly cells: Uint8Array;

  constructor(width: number, height: number, base: string) {
    this.columns = Math.ceil(width / CELL);
    this.rows = Math.ceil(height / CELL);
    this.cells = new Uint8Array(this.columns * this.rows);
    this.names = [base];
  }

  paintPolygon(points: readonly Point[], surface: string): void {
    let index = this.names.indexOf(surface);
    if (index < 0) index = this.names.push(surface) - 1;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const x0 = Math.max(Math.floor(Math.min(...xs) / CELL), 0);
    const y0 = Math.max(Math.floor(Math.min(...ys) / CELL), 0);
    const x1 = Math.min(Math.ceil(Math.max(...xs) / CELL), this.columns);
    const y1 = Math.min(Math.ceil(Math.max(...ys) / CELL), this.rows);
    const crossings: number[] = [];
    for (let row = y0; row < y1; row++) {
      const y = (row + 0.5) * CELL;
      crossings.length = 0;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [a, b] = [points[i], points[j]];
        if (a.y > y !== b.y > y) crossings.push(((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x);
      }
      crossings.sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const from = Math.max(Math.ceil(crossings[i] / CELL - 0.5), x0);
        const to = Math.min(Math.ceil(crossings[i + 1] / CELL - 0.5), x1);
        if (to > from) this.cells.fill(index, row * this.columns + from, row * this.columns + to);
      }
    }
  }

  at(x: number, y: number): string {
    const column = Math.floor(x / CELL);
    const row = Math.floor(y / CELL);
    if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) return this.names[0];
    return this.names[this.cells[row * this.columns + column]];
  }
}
