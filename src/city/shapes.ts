import type { Point } from '../physics/polygon.ts';
import type { Rings } from './tile.ts';

/** Calls `span` for the cells of a square grid whose middle lies inside an odd number of outlines. */
export function fillCells(rings: readonly ArrayLike<number>[], cell: number, size: number, span: (from: number, to: number) => void): void {
  const rows: number[][] = [];
  for (const ring of rings) {
    const count = ring.length;
    let [ax, ay] = [ring[count - 2] / cell, ring[count - 1] / cell];
    for (let i = 0; i < count; i += 2) {
      const [bx, by] = [ring[i] / cell, ring[i + 1] / cell];
      if (ay !== by) {
        const from = Math.max(Math.ceil(Math.min(ay, by) - 0.5), 0);
        const to = Math.min(Math.ceil(Math.max(ay, by) - 0.5), size);
        const slope = (bx - ax) / (by - ay);
        for (let row = from; row < to; row++) (rows[row] ??= []).push(ax + (row + 0.5 - ay) * slope);
      }
      [ax, ay] = [bx, by];
    }
  }
  rows.forEach((crossings, row) => {
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const from = Math.max(Math.ceil(crossings[i] - 0.5), 0);
      const to = Math.min(Math.ceil(crossings[i + 1] - 0.5), size);
      if (from < to) span(row * size + from, row * size + to);
    }
  });
}

export function insideRing(x: number, y: number, ring: ArrayLike<number>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, ay, bx, by] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function cross(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
}

function ringArea(points: readonly Point[]): number {
  return points.reduce((sum, a, i) => sum + a.x * points[(i + 1) % points.length].y - points[(i + 1) % points.length].x * a.y, 0) / 2;
}

function toPoints(ring: ArrayLike<number>, clockwise: boolean): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    const before = points.at(-1);
    if (!before || before.x !== ring[i] || before.y !== ring[i + 1]) points.push({ x: ring[i], y: ring[i + 1] });
  }
  if (points.length > 1 && points[0].x === points[points.length - 1].x && points[0].y === points[points.length - 1].y) points.pop();
  return ringArea(points) > 0 === clockwise ? points : points.reverse();
}

/** Joins a hole to the outline around it by a cut of no width. */
function bridge(outer: Point[], hole: Point[]): Point[] {
  let start = 0;
  hole.forEach((p, i) => { if (p.x > hole[start].x) start = i; });
  const from = hole[start];
  let [best, nearest] = [0, Infinity];
  outer.forEach((p, i) => {
    const away = (p.x - from.x) ** 2 + (p.y - from.y) ** 2;
    if (away >= nearest) return;
    const blocked = [outer, hole].some((ring) => ring.some((a, k) => {
      const b = ring[(k + 1) % ring.length];
      if (a === p || b === p || a === from || b === from) return false;
      return cross(from, p, a) * cross(from, p, b) < 0 && cross(a, b, from) * cross(a, b, p) < 0;
    }));
    if (!blocked) [best, nearest] = [i, away];
  });
  return [...outer.slice(0, best + 1), ...hole.slice(start), ...hole.slice(0, start + 1), ...outer.slice(best)];
}

function clipEars(outline: readonly Point[]): Point[][] {
  const rest = [...outline];
  const parts: Point[][] = [];
  while (rest.length > 3) {
    const count = rest.length;
    let ear = -1;
    for (let i = 0; i < count && ear < 0; i++) {
      const [a, b, c] = [rest[(i + count - 1) % count], rest[i], rest[(i + 1) % count]];
      const turn = cross(a, b, c);
      if (turn < 0) continue;
      if (turn < 1e-6) {
        // Three corners in a line make no triangle.
        rest.splice(i, 1);
        ear = count;
        break;
      }
      const free = !rest.some((p) => {
        if ((p.x === a.x && p.y === a.y) || (p.x === b.x && p.y === b.y) || (p.x === c.x && p.y === c.y)) return false;
        return cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
      });
      if (free) ear = i;
    }
    if (ear === count) continue;
    if (ear < 0) return parts;
    parts.push([rest[(ear + count - 1) % count], rest[ear], rest[(ear + 1) % count]]);
    rest.splice(ear, 1);
  }
  if (rest.length === 3 && cross(rest[0], rest[1], rest[2]) > 1e-6) parts.push(rest);
  return parts;
}

/** Joins neighbours as long as the whole stays convex. */
function join(parts: Point[][]): Point[][] {
  const same = (p: Point, q: Point): boolean => p.x === q.x && p.y === q.y;
  const pieces: (Point[] | null)[] = [...parts];
  for (let i = 0; i < pieces.length; i++) {
    for (let again = true; again;) {
      again = false;
      const a = pieces[i];
      if (!a) break;
      search: for (let j = i + 1; j < pieces.length; j++) {
        const b = pieces[j];
        if (!b) continue;
        for (let k = 0; k < a.length; k++) {
          const [p, q] = [a[k], a[(k + 1) % a.length]];
          const m = b.findIndex((from, n) => same(from, q) && same(b[(n + 1) % b.length], p));
          if (m < 0) continue;
          const whole = [...a.slice(0, k + 1), ...Array.from({ length: b.length - 2 }, (_, n) => b[(m + 2 + n) % b.length]), ...a.slice(k + 1)];
          if (!whole.every((c, n) => cross(c, whole[(n + 1) % whole.length], whole[(n + 2) % whole.length]) >= -1e-6)) continue;
          pieces[i] = whole;
          pieces[j] = null;
          again = true;
          break search;
        }
      }
    }
  }
  return pieces.filter((piece) => piece !== null);
}

/** Cuts an area with holes into convex pieces. */
export function convexPieces(rings: Rings): Point[][] {
  const real = rings.filter(({ length }) => length >= 6);
  const parents = real.map((ring, i) => real.flatMap((other, k) => (k !== i && insideRing(ring[0] + 0.01, ring[1] + 0.013, other) ? [k] : [])));
  const pieces: Point[][] = [];
  real.forEach((ring, i) => {
    if (parents[i].length % 2 === 1) return;
    let outline = toPoints(ring, true);
    const holes = real.filter((_, k) => parents[k].length === parents[i].length + 1 && parents[k].includes(i)).map((hole) => toPoints(hole, false));
    holes.sort((a, b) => Math.max(...b.map(({ x }) => x)) - Math.max(...a.map(({ x }) => x)));
    for (const hole of holes) outline = bridge(outline, hole);
    pieces.push(...join(clipEars(outline)));
  });
  return pieces;
}
