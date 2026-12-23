/** Convex polygon with outward normals. Vertices run clockwise on screen (y points down). */
export interface Polygon {
  xs: number[];
  ys: number[];
  /** Normal of the edge from vertex i to vertex i + 1. */
  nxs: number[];
  nys: number[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** At bridges: 1 stops only what is up on the deck, -1 only what is below. 2 is the wall of a tunnel, for those inside. Everywhere else it is missing. */
  level?: 1 | -1 | 2;
}

export interface Point {
  x: number;
  y: number;
}

export function signedArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function createPolygon(points: readonly Point[]): Polygon {
  const ordered = signedArea(points) < 0 ? [...points].reverse() : points;
  const polygon: Polygon = {
    xs: ordered.map((p) => p.x),
    ys: ordered.map((p) => p.y),
    nxs: new Array<number>(ordered.length).fill(0),
    nys: new Array<number>(ordered.length).fill(0),
    minX: 0,
    minY: 0,
    maxX: 0,
    maxY: 0,
  };
  refreshPolygon(polygon);
  return polygon;
}

/** Recomputes normals and bounds after the vertices moved. */
export function refreshPolygon(polygon: Polygon): void {
  const { xs, ys, nxs, nys } = polygon;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < xs.length; i++) {
    const j = i + 1 === xs.length ? 0 : i + 1;
    const dx = xs[j] - xs[i];
    const dy = ys[j] - ys[i];
    const length = Math.hypot(dx, dy) || 1;
    nxs[i] = dy / length;
    nys[i] = -dx / length;
    if (xs[i] < minX) minX = xs[i];
    if (xs[i] > maxX) maxX = xs[i];
    if (ys[i] < minY) minY = ys[i];
    if (ys[i] > maxY) maxY = ys[i];
  }
  polygon.minX = minX;
  polygon.minY = minY;
  polygon.maxX = maxX;
  polygon.maxY = maxY;
}

export function boxPoints(x: number, y: number, angle: number, halfLength: number, halfWidth: number): Point[] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const corner = (along: number, across: number): Point => ({
    x: x + along * cos - across * sin,
    y: y + along * sin + across * cos,
  });
  return [
    corner(-halfLength, -halfWidth),
    corner(halfLength, -halfWidth),
    corner(halfLength, halfWidth),
    corner(-halfLength, halfWidth),
  ];
}
