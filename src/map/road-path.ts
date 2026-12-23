import type { Point } from '../physics/polygon.ts';

export interface Station extends Point {
  /** Unit direction in which the distance grows. */
  dx: number;
  dy: number;
}

export interface Projection {
  /** Distance along the path. */
  s: number;
  /** Sideways distance, positive to the right of the direction. */
  offset: number;
}

/** A road centre line measured by arc length, so that dashes run evenly through curves. */
export class RoadPath {
  readonly length: number;
  readonly closed: boolean;
  private readonly points: Point[];
  private readonly starts: number[] = [];
  /** Sideways unit vectors at the vertices, stretched so that offset lines keep their distance in bends. */
  private readonly miters: Point[] = [];

  constructor(points: readonly Point[], closed: boolean) {
    this.closed = closed;
    this.points = points.filter((p, i) => i === 0 || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 0.01);
    if (closed) this.points.push({ ...this.points[0] });
    let total = 0;
    this.points.forEach((point, i) => {
      if (i > 0) total += Math.hypot(point.x - this.points[i - 1].x, point.y - this.points[i - 1].y);
      this.starts.push(total);
    });
    this.length = total;
    const last = this.points.length - 1;
    for (let i = 0; i <= last; i++) {
      const before = i > 0 ? this.normal(i - 1) : closed ? this.normal(last - 1) : this.normal(0);
      const after = i < last ? this.normal(i) : closed ? this.normal(0) : this.normal(last - 1);
      const stretch = 1 / Math.max(1 + before.x * after.x + before.y * after.y, 0.5);
      this.miters.push({ x: (before.x + after.x) * stretch, y: (before.y + after.y) * stretch });
    }
  }

  /** Brings a distance onto the path: wraps on loops, stops at the ends otherwise. */
  fit(s: number): number {
    if (this.closed) return ((s % this.length) + this.length) % this.length;
    return Math.min(Math.max(s, 0), this.length);
  }

  /** Like `fit`, but lets distances on loops run past the seam. */
  limit(s: number): number {
    return this.closed ? s : this.fit(s);
  }

  at(s: number): Station {
    const place = this.fit(s);
    const i = this.segmentAt(place);
    const { x, y } = this.points[i];
    const normal = this.normal(i);
    const along = place - this.starts[i];
    return { x: x + normal.y * along, y: y - normal.x * along, dx: normal.y, dy: -normal.x };
  }

  /** Point beside the path. */
  beside(s: number, offset: number): Point {
    const { x, y, dx, dy } = this.at(s);
    return { x: x - dy * offset, y: y + dx * offset };
  }

  project(x: number, y: number): Projection {
    let best: Projection = { s: 0, offset: Infinity };
    let nearest = Infinity;
    for (let i = 0; i + 1 < this.points.length; i++) {
      const a = this.points[i];
      const normal = this.normal(i);
      const length = this.starts[i + 1] - this.starts[i];
      const along = Math.min(Math.max((x - a.x) * normal.y - (y - a.y) * normal.x, 0), length);
      const distance = Math.hypot(x - a.x - normal.y * along, y - a.y + normal.x * along);
      if (distance >= nearest) continue;
      nearest = distance;
      const side = (x - a.x) * normal.x + (y - a.y) * normal.y;
      best = { s: this.starts[i] + along, offset: side < 0 ? -distance : distance };
    }
    return best;
  }

  /**
   * Quads between two offsets from `from` to `to`; neighbours share their edges. `shift` moves both offsets
   * from place to place, and `cuts` adds corners where that changes.
   */
  strip(
    from: number, to: number, inner: number, outer: number,
    shift: (s: number) => readonly [number, number] = () => [0, 0], cuts: readonly number[] = [],
  ): Point[][] {
    if (!this.closed) {
      from = Math.max(from, 0);
      to = Math.min(to, this.length);
    }
    if (to - from < 1e-6) return [];
    const row = (s: number): { s: number; a: Point; b: Point } => {
      const [i, o] = shift(s);
      return { s, a: this.beside(s, inner + i), b: this.beside(s, outer + o) };
    };
    const rows = [row(from), ...cuts.filter((s) => s > from + 1e-6 && s < to - 1e-6).map(row), row(to)];
    const turns = this.closed ? [-1, 0, 1, 2] : [0];
    for (const turn of turns) {
      for (let i = 0; i < this.points.length - (this.closed ? 1 : 0); i++) {
        const s = this.starts[i] + turn * this.length;
        if (s <= from + 1e-6 || s >= to - 1e-6) continue;
        const { x, y } = this.points[i];
        const miter = this.miters[i];
        const [moveInner, moveOuter] = shift(s);
        const at = (offset: number): Point => ({ x: x + miter.x * offset, y: y + miter.y * offset });
        rows.push({ s, a: at(inner + moveInner), b: at(outer + moveOuter) });
      }
    }
    rows.sort((p, q) => p.s - q.s);
    const quads: Point[][] = [];
    for (let i = 0; i + 1 < rows.length; i++) quads.push([rows[i].a, rows[i + 1].a, rows[i + 1].b, rows[i].b]);
    return quads;
  }

  /** Points of a line beside the path, from `from` to `to`. */
  line(from: number, to: number, offset: number): Point[] {
    const quads = this.strip(from, to, offset, offset + 1);
    return quads.length === 0 ? [] : [quads[0][0], ...quads.map((quad) => quad[1])];
  }

  /** Stretches that bend tighter than `radius` and turn by at least `minTurn` in total. */
  bends(radius: number, minTurn: number): { from: number; to: number }[] {
    const found: { from: number; to: number; turn: number }[] = [];
    for (let i = 1; i + 1 < this.points.length; i++) {
      const a = this.normal(i - 1);
      const b = this.normal(i);
      const turn = Math.asin(Math.min(Math.max(a.x * b.y - a.y * b.x, -1), 1));
      const reach = (this.starts[i + 1] - this.starts[i - 1]) / 2;
      if (Math.abs(turn) < 0.02 || Math.abs(turn) < Math.min(reach, 100) / radius) continue;
      const from = this.starts[i] - Math.min(this.starts[i] - this.starts[i - 1], 30);
      const to = this.starts[i] + Math.min(this.starts[i + 1] - this.starts[i], 30);
      const previous = found.at(-1);
      if (previous && from - previous.to < 60 && Math.sign(previous.turn) === Math.sign(turn)) {
        previous.to = to;
        previous.turn += turn;
      } else {
        found.push({ from, to, turn });
      }
    }
    return found.filter((bend) => Math.abs(bend.turn) >= minTurn);
  }

  private segmentAt(s: number): number {
    let low = 0;
    let high = this.points.length - 2;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.starts[middle] <= s) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  /** Points to the right of segment i. */
  private normal(i: number): Point {
    const a = this.points[i];
    const b = this.points[i + 1];
    const length = this.starts[i + 1] - this.starts[i] || Math.hypot(b.x - a.x, b.y - a.y);
    return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  }
}
