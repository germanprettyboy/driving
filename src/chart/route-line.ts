import type { Point } from '../physics/polygon.ts';

/** The way to the marker, and how far the player has come on it. All in px. */
export class RouteLine {
  /** x, y, x, y, … */
  readonly line: Float32Array;
  /** Way from the beginning to each point. */
  private readonly gone: Float32Array;
  /** Number of the piece that the player is on, and the way behind them. */
  at = 0;
  done = 0;

  constructor(line: Float32Array) {
    this.line = line;
    this.gone = new Float32Array(line.length / 2);
    for (let i = 1; i < this.gone.length; i++) {
      this.gone[i] = this.gone[i - 1] + Math.hypot(line[i * 2] - line[i * 2 - 2], line[i * 2 + 1] - line[i * 2 - 1]);
    }
  }

  get length(): number {
    return this.gone[this.gone.length - 1] ?? 0;
  }

  get left(): number {
    return this.length - this.done;
  }

  get end(): Point {
    return { x: this.line[this.line.length - 2], y: this.line[this.line.length - 1] };
  }

  /** Looks for the player close to where they were last, and tells how far they are off the way. */
  follow(x: number, y: number, reach = 6000): number {
    let least = Infinity;
    const [from, to] = [this.done - 1200, this.done + reach];
    let [at, done] = [this.at, this.done];
    for (let i = this.pieceAt(from); i < this.gone.length - 1 && this.gone[i] <= to; i++) {
      const [ax, ay] = [this.line[i * 2], this.line[i * 2 + 1]];
      const [lx, ly] = [this.line[i * 2 + 2] - ax, this.line[i * 2 + 3] - ay];
      const long = lx * lx + ly * ly;
      const share = long > 0 ? Math.min(Math.max(((x - ax) * lx + (y - ay) * ly) / long, 0), 1) : 0;
      const off = Math.hypot(ax + lx * share - x, ay + ly * share - y);
      if (off >= least) continue;
      least = off;
      at = i;
      done = this.gone[i] + Math.sqrt(long) * share;
    }
    [this.at, this.done] = [at, done];
    return least;
  }

  /** The place that lies so far ahead on the way. */
  ahead(distance: number): Point {
    const goal = Math.min(this.done + distance, this.length);
    const i = Math.min(this.pieceAt(goal), this.gone.length - 2);
    if (i < 0) return this.end;
    const long = this.gone[i + 1] - this.gone[i];
    const share = long > 0 ? Math.min((goal - this.gone[i]) / long, 1) : 0;
    const [ax, ay] = [this.line[i * 2], this.line[i * 2 + 1]];
    return { x: ax + (this.line[i * 2 + 2] - ax) * share, y: ay + (this.line[i * 2 + 3] - ay) * share };
  }

  private pieceAt(distance: number): number {
    let [low, high] = [0, this.gone.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.gone[middle] <= distance) low = middle;
      else high = middle - 1;
    }
    return low;
  }
}
