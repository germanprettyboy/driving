import { SpatialGrid } from '../physics/grid.ts';
import type { Road } from './types.ts';

const CELL = 640;
/** Long pieces are cut up, so that slanted ones do not fill large boxes. */
const PIECE = 600;
/** First guess for how far away a road may lie. */
const REACH = 800;

export interface RoadSpot {
  road: Road;
  s: number;
  offset: number;
}

/** Finds roads by place, so that work on a map does not grow with the square of its size. */
export class RoadIndex {
  private readonly pieces = new SpatialGrid<{ road: Road }>(CELL);
  private readonly roads: readonly Road[];
  private readonly widest: number;

  constructor(roads: readonly Road[]) {
    this.roads = roads;
    this.widest = Math.max(0, ...roads.map((road) => road.section.half));
    for (const road of roads) {
      const { points, closed } = road;
      for (let i = 0; i + (closed ? 0 : 1) < points.length; i++) {
        const [a, b] = [points[i], points[(i + 1) % points.length]];
        const parts = Math.max(Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / PIECE), 1);
        for (let k = 0; k < parts; k++) {
          const [ax, ay] = [a.x + ((b.x - a.x) * k) / parts, a.y + ((b.y - a.y) * k) / parts];
          const [bx, by] = [a.x + ((b.x - a.x) * (k + 1)) / parts, a.y + ((b.y - a.y) * (k + 1)) / parts];
          this.pieces.insert({ road }, { minX: Math.min(ax, bx), minY: Math.min(ay, by), maxX: Math.max(ax, bx), maxY: Math.max(ay, by) });
        }
      }
    }
  }

  /** Every road whose line may come within `reach` of a rectangle, in the order of the map. */
  near(minX: number, minY: number, maxX: number, maxY: number, reach: number): Road[] {
    const found = new Set<Road>();
    this.pieces.query(minX - reach, minY - reach, maxX + reach, maxY + reach, ({ road }) => found.add(road));
    return found.size < 2 ? [...found] : this.roads.filter((road) => found.has(road));
  }

  /** Road under or next to a point. */
  nearest(x: number, y: number): RoadSpot | null {
    for (let reach = REACH; ; reach *= 4) {
      const all = reach > 60000;
      const best = nearestOf(all ? this.roads : this.near(x, y, x, y, reach), x, y);
      // Roads further away than `reach` cannot be nearer than this.
      if (all || (best && Math.abs(best.offset) - best.road.section.half <= reach - this.widest)) return best;
    }
  }
}

function nearestOf(roads: readonly Road[], x: number, y: number): RoadSpot | null {
  let best: RoadSpot | null = null;
  let nearest = Infinity;
  for (const road of roads) {
    const { s, offset } = road.path.project(x, y);
    const distance = Math.abs(offset) - road.section.half;
    if (distance >= nearest) continue;
    nearest = distance;
    best = { road, s, offset };
  }
  return best;
}

const known = new WeakMap<readonly Road[], RoadIndex>();

/** The index of a list of roads that no longer changes. */
export function indexRoads(roads: readonly Road[]): RoadIndex {
  let index = known.get(roads);
  if (!index) known.set(roads, (index = new RoadIndex(roads)));
  return index;
}

export function nearestRoad(roads: readonly Road[], x: number, y: number): RoadSpot | null {
  return indexRoads(roads).nearest(x, y);
}
