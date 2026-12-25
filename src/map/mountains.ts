import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { createPolygon, type Point, type Polygon } from '../physics/polygon.ts';
import { boundsOf } from './junctions.ts';
import { insidePolygon, thickLine } from './shape.ts';
import type { Road } from './types.ts';

/** A massif that no car can climb. Roads that lead through it do so in a tunnel. */
export interface Mountain {
  points: Point[];
  tunnels: Tunnel[];
}

export interface Tunnel {
  road: Road;
  /** Range along the road that lies inside the mountain. */
  from: number;
  to: number;
  /** From the middle of the road to its walls. */
  half: number;
}

/** Room between the edge of the road and the walls of a tunnel, and their thickness. */
const BESIDE = 0.8 * M;
const WALL = 24;
/** Distance between the places where a road or an outline is looked at. */
const STEP = 20;
/** A shorter way through a mountain is a mistake in the map. */
const SHORTEST = 12 * M;

export function findTunnels(points: readonly Point[], roads: readonly Road[], problems: string[]): Tunnel[] {
  const box = boundsOf(points);
  const tunnels: Tunnel[] = [];
  for (const road of roads) {
    const own = boundsOf(road.points);
    if (own.maxX < box.minX || own.minX > box.maxX || own.maxY < box.minY || own.minY > box.maxY) continue;
    const half = road.section.half + road.pavement + BESIDE;
    const inside = (s: number): boolean => {
      const { x, y } = road.path.at(s);
      return x > box.minX && x < box.maxX && y > box.minY && y < box.maxY && insidePolygon(x, y, points);
    };
    let from = -1;
    for (let s = 0; s <= road.path.length + STEP; s += STEP) {
      const within = s <= road.path.length && inside(s);
      if (within && from < 0) from = s;
      if (within || from < 0) continue;
      if (s - from < SHORTEST || from === 0 || s > road.path.length) problems.push(`Road ${road.id} ends or only touches a mountain near ${Math.round(road.path.at(from).x)},${Math.round(road.path.at(from).y)}`);
      else tunnels.push({ road, from: from - STEP, to: s, half });
      from = -1;
    }
  }
  return tunnels;
}

/** The outline of a mountain, open where tunnels lead in, and the walls of the tunnels. */
export function mountainWalls({ points, tunnels }: Mountain): Polygon[] {
  const lines: Point[][] = [];
  let line: Point[] = [];
  const finish = (): void => {
    if (line.length > 1) lines.push(line);
    line = [];
  };
  const isMouth = ({ x, y }: Point): boolean => tunnels.some(({ road, half }) => Math.abs(road.path.project(x, y).offset) < half);
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const count = tunnels.length > 0 ? Math.max(1, Math.ceil(length / STEP)) : 1;
    for (let k = 0; k <= count; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / count, y: a.y + ((b.y - a.y) * k) / count };
      if (isMouth(p)) finish();
      else if (k === 0 || k === count || line.length < 2) line.push(p);
      else line[line.length - 1] = p;
    }
  });
  finish();
  const walls = lines.flatMap((one) => thickLine(one, WALL)).map(createPolygon);
  for (const { road, from, to, half } of tunnels) {
    for (const [inner, outer] of [[half, half + WALL], [-half - WALL, -half]]) {
      walls.push(...road.path.strip(from, to, inner, outer).map(createPolygon));
    }
  }
  return walls;
}

/** The tunnel at a place, null under the open sky. `extra` lets it begin so many pixels before its mouth. */
export function tunnelAt(mountains: readonly Mountain[], x: number, y: number, extra = 0): Tunnel | null {
  for (const { tunnels } of mountains) {
    for (const tunnel of tunnels) {
      const { road: { path, points }, from, to, half } = tunnel;
      const box = boundsOf(points);
      if (x < box.minX - half || x > box.maxX + half || y < box.minY - half || y > box.maxY + half) continue;
      const { s, offset } = path.project(x, y);
      if (s > from - extra && s < to + extra && Math.abs(offset) < half + WALL) return tunnel;
    }
  }
  return null;
}
