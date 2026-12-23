import type { Point } from '../../src/physics/polygon.ts';

/** All lengths in the plan of the city are metres, x to the right, y down. */
export interface Street {
  kind: string;
  points: Point[];
  closed: boolean;
  /** Custom properties of the road, such as lanes and tags. */
  more: Record<string, number | string | boolean>;
}

export type Pair = readonly [number, number];
/** A corner and the radius that rounds it. */
export type Corner = readonly [number, number, number?];

/** Rounds every corner with the radius given behind it, in steps so small that the game leaves them alone. */
export function sweep(corners: readonly Corner[], closed = false): Pair[] {
  const result: Pair[] = [];
  const count = corners.length;
  corners.forEach(([x, y, radius = 0], i) => {
    const before = closed ? corners[(i + count - 1) % count] : corners[i - 1];
    const after = closed ? corners[(i + 1) % count] : corners[i + 1];
    if (!before || !after || radius === 0) {
      result.push([x, y]);
      return;
    }
    const [inX, inY] = unit(before[0], before[1], x, y);
    const [outX, outY] = unit(x, y, after[0], after[1]);
    const bend = Math.acos(Math.min(Math.max(inX * outX + inY * outY, -1), 1));
    if (bend < 0.02) {
      result.push([x, y]);
      return;
    }
    const side = Math.sign(inX * outY - inY * outX);
    const cut = radius * Math.tan(bend / 2);
    const [startX, startY] = [x - inX * cut, y - inY * cut];
    const [centreX, centreY] = [startX - inY * radius * side, startY + inX * radius * side];
    const start = Math.atan2(startY - centreY, startX - centreX);
    const pieces = Math.ceil(bend / Math.min(0.12, Math.max(0.03, 6 / radius)));
    for (let k = 0; k <= pieces; k++) {
      const angle = start + (bend * side * k) / pieces;
      result.push([centreX + Math.cos(angle) * radius, centreY + Math.sin(angle) * radius]);
    }
  });
  return result;
}

function unit(ax: number, ay: number, bx: number, by: number): Pair {
  const length = Math.hypot(bx - ax, by - ay) || 1;
  return [(bx - ax) / length, (by - ay) / length];
}

/** A smooth line through all given places (Catmull-Rom), with a point about every `step` metres. */
export function flow(places: readonly Pair[], step = 12): Pair[] {
  const result: Pair[] = [];
  for (let i = 0; i + 1 < places.length; i++) {
    const [p0, p1, p2, p3] = [places[Math.max(i - 1, 0)], places[i], places[i + 1], places[Math.min(i + 2, places.length - 1)]];
    const count = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < count; k++) {
      const t = k / count;
      const at = (c: 0 | 1): number => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t ** 3);
      result.push([at(0), at(1)]);
    }
  }
  result.push(places[places.length - 1]);
  return result;
}

/** A line beside another one; `offset` may change along the way and is positive on the right. */
export function beside(line: readonly Pair[], offset: (i: number) => number): Pair[] {
  return line.map(([x, y], i) => {
    const [ax, ay] = line[Math.max(i - 1, 0)];
    const [bx, by] = line[Math.min(i + 1, line.length - 1)];
    const [dx, dy] = unit(ax, ay, bx, by);
    return [x - dy * offset(i), y + dx * offset(i)];
  });
}

/** Ends of streets move onto a junction that is nearer than this, bending over a stretch before it. */
const SNAP = 34;
const BEND = 75;

interface Hit {
  x: number;
  y: number;
  away: number;
  street: Street;
}

/** The growing network. Streets can be told to run until they meet others. */
export class Net {
  readonly streets: Street[] = [];
  /** Streets that end others. */
  private stops: Street[] = [];
  private readonly joints: { x: number; y: number; street: Street }[] = [];

  add(kind: string, corners: readonly Corner[], more: Street['more'] = {}, closed = false): Street {
    const street = { kind, points: sweep(corners, closed).map(([x, y]) => ({ x, y })), closed, more };
    this.streets.push(street);
    return street;
  }

  /** From now on `reach` stops at everything built so far. */
  settle(): void {
    this.stops = this.streets.filter(({ kind }) => kind !== 'autobahn');
    this.joints.length = 0;
    for (const [i, a] of this.stops.entries()) {
      for (const b of this.stops.slice(i + 1)) this.meet(a, b);
    }
  }

  private meet(a: Street, b: Street): void {
    eachSegment(a, (p, q) => eachSegment(b, (r, s) => {
      const hit = cross(p, q, r, s, 0.8);
      if (hit) for (const street of [a, b]) this.joints.push({ ...hit, street });
    }));
  }

  /** The nearest street in a direction, or null within `most` metres. */
  reach(x: number, y: number, dx: number, dy: number, most = 900): Hit | null {
    let best: Hit | null = null;
    const length = Math.hypot(dx, dy);
    const end = { x: x + (dx / length) * most, y: y + (dy / length) * most };
    for (const street of this.stops) {
      eachSegment(street, (p, q) => {
        const hit = cross({ x, y }, end, p, q, 0);
        if (!hit) return;
        const away = Math.hypot(hit.x - x, hit.y - y);
        if (!best || away < best.away) best = { ...hit, away, street };
      });
    }
    return best;
  }

  /** A straight street through a place that runs both ways until it meets another. Corners in between may be given. */
  through(kind: string, corners: readonly Corner[], [dx, dy]: Pair, more: Street['more'] = {}): Street {
    const [first, last] = [corners[0], corners[corners.length - 1]];
    const start = this.arrive(first[0], first[1], -dx, -dy);
    const end = this.arrive(last[0], last[1], dx, dy);
    const middle = corners.length > 1 ? corners : [];
    return this.add(kind, [...start.reverse(), ...middle, ...end], more);
  }

  /** The last points of a street that leaves a place in a direction. */
  arrive(x: number, y: number, dx: number, dy: number): Corner[] {
    const hit = this.reach(x, y, dx, dy);
    if (!hit) throw new Error(`Nothing to meet from ${x},${y} towards ${dx},${dy}`);
    const near = this.joints.filter((joint) => joint.street === hit.street)
      .map((joint) => ({ ...joint, away: Math.hypot(joint.x - hit.x, joint.y - hit.y) })).sort((a, b) => a.away - b.away)[0];
    if (!near || near.away > SNAP) return [[hit.x, hit.y]];
    if (near.away < 1) return [[near.x, near.y]];
    const length = Math.hypot(dx, dy);
    const back = Math.min(BEND, hit.away * 0.6);
    return [[hit.x - (dx / length) * back, hit.y - (dy / length) * back, 40], [near.x, near.y]];
  }
}

function eachSegment({ points, closed }: Street, visit: (a: Point, b: Point) => void): void {
  for (let i = 0; i + 1 < points.length; i++) visit(points[i], points[i + 1]);
  if (closed) visit(points[points.length - 1], points[0]);
}

export function cross(a: Point, b: Point, c: Point, d: Point, tolerance: number): Point | null {
  const [rx, ry, sx, sy] = [b.x - a.x, b.y - a.y, d.x - c.x, d.y - c.y];
  const area = rx * sy - ry * sx;
  if (Math.abs(area) < 1e-9) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / area;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / area;
  const [et, eu] = [tolerance / Math.hypot(rx, ry), tolerance / Math.hypot(sx, sy)];
  if (t < -et || t > 1 + et || u < -eu || u > 1 + eu) return null;
  return { x: a.x + rx * t, y: a.y + ry * t };
}
