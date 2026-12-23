import type { Polygon } from './polygon.ts';

export interface ContactPoint {
  x: number;
  y: number;
  depth: number;
}

/** Overlap of two convex polygons. The normal points from the first to the second. */
export interface Manifold {
  nx: number;
  ny: number;
  points: ContactPoint[];
}

interface Separation {
  distance: number;
  edge: number;
}

function widestGap(a: Polygon, b: Polygon): Separation {
  let distance = -Infinity;
  let edge = 0;
  for (let i = 0; i < a.xs.length; i++) {
    const nx = a.nxs[i];
    const ny = a.nys[i];
    let nearest = Infinity;
    for (let j = 0; j < b.xs.length; j++) {
      const gap = (b.xs[j] - a.xs[i]) * nx + (b.ys[j] - a.ys[i]) * ny;
      if (gap < nearest) nearest = gap;
    }
    if (nearest > distance) {
      distance = nearest;
      edge = i;
      if (distance > 0) break;
    }
  }
  return { distance, edge };
}

export function boundsOverlap(a: Polygon, b: Polygon): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
}

/** Separating-axis test with edge clipping; yields one or two contact points. */
export function collide(a: Polygon, b: Polygon): Manifold | null {
  if (!boundsOverlap(a, b)) return null;
  const gapA = widestGap(a, b);
  if (gapA.distance > 0) return null;
  const gapB = widestGap(b, a);
  if (gapB.distance > 0) return null;

  // Prefer the first polygon slightly, so that the choice does not flicker between frames.
  const flip = gapB.distance > gapA.distance + 0.05;
  const reference = flip ? b : a;
  const incident = flip ? a : b;
  const edge = flip ? gapB.edge : gapA.edge;
  const nx = reference.nxs[edge];
  const ny = reference.nys[edge];

  let facing = 0;
  let lowest = Infinity;
  for (let i = 0; i < incident.xs.length; i++) {
    const dot = incident.nxs[i] * nx + incident.nys[i] * ny;
    if (dot < lowest) {
      lowest = dot;
      facing = i;
    }
  }
  const next = (facing + 1) % incident.xs.length;
  let ax = incident.xs[facing];
  let ay = incident.ys[facing];
  let bx = incident.xs[next];
  let by = incident.ys[next];

  // Clip the incident edge to the span of the reference edge.
  const end = (edge + 1) % reference.xs.length;
  const tx = -ny;
  const ty = nx;
  const limit0 = reference.xs[edge] * tx + reference.ys[edge] * ty;
  const limit1 = reference.xs[end] * tx + reference.ys[end] * ty;
  const low = Math.min(limit0, limit1);
  const high = Math.max(limit0, limit1);
  const along0 = ax * tx + ay * ty;
  const along1 = bx * tx + by * ty;
  const span = along1 - along0;
  if (Math.abs(span) > 1e-9) {
    const cut = (value: number): number => Math.min(Math.max(value, low), high);
    const t0 = (cut(along0) - along0) / span;
    const t1 = (cut(along1) - along0) / span;
    const x0 = ax;
    const y0 = ay;
    const dx = bx - ax;
    const dy = by - ay;
    ax = x0 + dx * t0;
    ay = y0 + dy * t0;
    bx = x0 + dx * t1;
    by = y0 + dy * t1;
  }

  const points: ContactPoint[] = [];
  const add = (x: number, y: number): void => {
    const depth = -((x - reference.xs[edge]) * nx + (y - reference.ys[edge]) * ny);
    if (depth >= 0) points.push({ x, y, depth });
  };
  add(ax, ay);
  if (Math.abs(ax - bx) + Math.abs(ay - by) > 0.01) add(bx, by);
  if (points.length === 0) return null;
  return flip ? { nx: -nx, ny: -ny, points } : { nx, ny, points };
}
