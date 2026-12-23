import { signedArea, type Point } from '../physics/polygon.ts';

export function distanceToSegment(px: number, py: number, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.min(Math.max(((px - a.x) * dx + (py - a.y) * dy) / lengthSquared, 0), 1);
  return Math.hypot(px - a.x - dx * t, py - a.y - dy * t);
}

export function insidePolygon(px: number, py: number, points: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Where two segments meet, with a little tolerance for lines that just touch. */
export function crossSegments(a: Point, b: Point, c: Point, d: Point, tolerance: number): Point | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const cross = rx * sy - ry * sx;
  if (Math.abs(cross) > 1e-6) {
    const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / cross;
    const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / cross;
    const slackT = tolerance / Math.hypot(rx, ry);
    const slackU = tolerance / Math.hypot(sx, sy);
    if (t < -slackT || t > 1 + slackT || u < -slackU || u > 1 + slackU) return null;
    return { x: a.x + rx * t, y: a.y + ry * t };
  }
  for (const [p, q] of [[a, c], [a, d], [b, c], [b, d]]) {
    if (Math.hypot(p.x - q.x, p.y - q.y) <= tolerance) return { x: p.x, y: p.y };
  }
  return null;
}

/** Replaces sharp corners with arcs. Points for which `keep` is true stay where they are. */
export function roundCorners(
  points: readonly Point[],
  closed: boolean,
  radius: number,
  keep: (point: Point) => boolean = () => false,
): Point[] {
  const count = points.length;
  const result: Point[] = [];
  for (let i = 0; i < count; i++) {
    const corner = points[i];
    if ((!closed && (i === 0 || i === count - 1)) || keep(corner)) {
      result.push({ ...corner });
      continue;
    }
    const before = points[(i + count - 1) % count];
    const after = points[(i + 1) % count];
    const inLength = Math.hypot(corner.x - before.x, corner.y - before.y);
    const outLength = Math.hypot(after.x - corner.x, after.y - corner.y);
    const inX = (corner.x - before.x) / inLength;
    const inY = (corner.y - before.y) / inLength;
    const outX = (after.x - corner.x) / outLength;
    const outY = (after.y - corner.y) / outLength;
    const bend = Math.acos(Math.min(Math.max(inX * outX + inY * outY, -1), 1));
    if (bend < 0.05 || bend > 3) {
      result.push({ ...corner });
      continue;
    }
    // Distance from the corner to where the arc starts, never past the middle of a side.
    const cut = Math.min(radius * Math.tan(bend / 2), inLength * 0.48, outLength * 0.48);
    const arcRadius = cut / Math.tan(bend / 2);
    const side = Math.sign(inX * outY - inY * outX);
    const startX = corner.x - inX * cut;
    const startY = corner.y - inY * cut;
    const centreX = startX - inY * arcRadius * side;
    const centreY = startY + inX * arcRadius * side;
    const startAngle = Math.atan2(startY - centreY, startX - centreX);
    // Chords stay within a quarter of a pixel of the arc.
    const pieces = Math.max(2, Math.ceil(bend / Math.sqrt(2 / Math.max(arcRadius, 1))));
    for (let k = 0; k <= pieces; k++) {
      const angle = startAngle + (bend * side * k) / pieces;
      result.push({ x: centreX + Math.cos(angle) * arcRadius, y: centreY + Math.sin(angle) * arcRadius });
    }
  }
  return result;
}

export function isConvex(points: readonly Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const c = points[(i + 2) % points.length];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) continue;
    if (sign !== 0 && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}

/** Cuts any simple outline into convex pieces by clipping ears. */
export function convexParts(points: readonly Point[]): Point[][] {
  if (isConvex(points)) return [[...points]];
  const rest = signedArea(points) < 0 ? [...points].reverse() : [...points];
  const parts: Point[][] = [];
  while (rest.length > 3) {
    const ear = rest.findIndex((corner, i) => {
      const before = rest[(i + rest.length - 1) % rest.length];
      const after = rest[(i + 1) % rest.length];
      const cross = (corner.x - before.x) * (after.y - corner.y) - (corner.y - before.y) * (after.x - corner.x);
      if (cross <= 0) return false;
      const triangle = [before, corner, after];
      return !rest.some((p) => !triangle.includes(p) && insidePolygon(p.x, p.y, triangle));
    });
    if (ear < 0) break;
    parts.push([rest[(ear + rest.length - 1) % rest.length], rest[ear], rest[(ear + 1) % rest.length]]);
    rest.splice(ear, 1);
  }
  parts.push(rest);
  return parts;
}

/** Smallest convex outline around a set of points (monotone chain). */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (source: readonly Point[]): Point[] => {
    const chain: Point[] = [];
    for (const p of source) {
      while (chain.length >= 2) {
        const a = chain[chain.length - 2];
        const b = chain[chain.length - 1];
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break;
        chain.pop();
      }
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** Turns a line into one box per segment, for walls and fences. */
export function thickLine(points: readonly Point[], thickness: number): Point[][] {
  const boxes: Point[][] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.01) continue;
    const nx = (-(b.y - a.y) / length) * (thickness / 2);
    const ny = ((b.x - a.x) / length) * (thickness / 2);
    boxes.push([
      { x: a.x + nx, y: a.y + ny },
      { x: b.x + nx, y: b.y + ny },
      { x: b.x - nx, y: b.y - ny },
      { x: a.x - nx, y: a.y - ny },
    ]);
  }
  return boxes;
}
