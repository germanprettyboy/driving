import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import { BARRIER_THICKNESS } from '../../src/map/load.ts';
import type { GameMap, Road } from '../../src/map/types.ts';
import type { Point } from '../../src/physics/polygon.ts';
import type { Site } from './site.ts';
import { HEIGHT, RIVER_HALF, riverAt } from './streets.ts';

/** The railing stands this far behind the bank, and with its whole width beside a bridge. */
const RAILING = 0.5;
const BESIDE_BRIDGE = BARRIER_THICKNESS / 2 / M;
/** Bridges that cross at an angle need their railings to begin before the bank. */
const LEAD = 5;
const STEP = 8;

const bank = (y: number, side: 1 | -1, more = 0): Point => ({ x: riverAt(y) + side * (RIVER_HALF + more), y });

function steps(from: number, to: number): number[] {
  const count = Math.max(1, Math.ceil(Math.abs(to - from) / STEP));
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
}

/** One edge of a bridge from the western to the eastern bank, in metres. */
function edge(road: Road, side: 1 | -1): Point[] {
  const { path, section, pavement } = road;
  const at = (x: number): Point => {
    // Roads cross the river from west to east or the other way round; `side` 1 is always the southern edge.
    const { s } = path.project(x * M, middle(road) * M);
    const south = path.at(s).dx > 0 ? 1 : -1;
    const { x: px, y } = path.beside(s, side * south * (section.half + section.bay + pavement + BESIDE_BRIDGE * M));
    return { x: px / M, y: y / M };
  };
  const y = middle(road);
  const lead = road.kind === 'autobahn' ? LEAD : RAILING;
  return steps(bank(y, -1, lead).x, bank(y, 1, lead).x).map(at);
}

/** Where a road crosses the river. */
function middle(road: Road): number {
  const y = road.points[0].y / M;
  if (road.kind !== 'autobahn') return y;
  const x = riverAt(60);
  const crossing = road.points.findIndex((p, i) => i > 0 && p.x / M >= x && road.points[i - 1].x / M < x && p.y / M < HEIGHT / 2);
  const [a, b] = [road.points[crossing - 1], road.points[crossing]];
  return (a.y + ((x * M - a.x) / (b.x - a.x)) * (b.y - a.y)) / M;
}

/** Digs the river. Roads that are laid over it later become bridges. */
export function digRiver(site: Site): void {
  const down = steps(0, HEIGHT);
  const outline = [...down.map((y) => bank(y, -1)), ...down.reverse().map((y) => bank(y, 1))];
  site.path('areas', 'water', outline, true);
  site.takePolygon(outline, 'water');
}

/** Railings along both banks and both sides of every bridge. Each stretch of water gets one closed ring, so nobody falls in. */
export function fenceRiver(site: Site, map: GameMap): number {
  const bridges = map.roads
    .filter(({ points }) => Math.min(...points.map((p) => p.x)) / M < 1895 && Math.max(...points.map((p) => p.x)) / M > 1965 && points.length > 1)
    .filter((road) => road.kind === 'autobahn' || Math.abs(road.points[0].y - (road.points.at(-1) as Point).y) < M || road.points.length > 4)
    .map((road) => (road.kind === 'autobahn' || road.points[0].y === road.points.at(-1)?.y && road.points.length === 2 ? road : northern(road)))
    .sort((a, b) => middle(a) - middle(b));
  const top = [bank(0, -1, RAILING), bank(0, 1, RAILING)];
  const bottom = [bank(HEIGHT, -1, RAILING), bank(HEIGHT, 1, RAILING)];
  const upper = [top, ...bridges.map((road) => edge(road, 1))];
  const lower = [...bridges.map((road) => edge(road, -1)), bottom];
  upper.forEach((above, i) => {
    const below = lower[i];
    const [aboveEast, belowEast] = [above[above.length - 1], below[below.length - 1]];
    const east = steps(aboveEast.y, belowEast.y).slice(1, -1).map((y) => bank(y, 1, RAILING));
    const west = steps(below[0].y, above[0].y).slice(1, -1).map((y) => bank(y, -1, RAILING));
    site.path('barriers', 'rail', [...above, ...east, ...below.slice().reverse(), ...west], true);
  });
  return bridges.length;
}

/** The northern street turns south at both ends; only its long middle part crosses the river. */
function northern(road: Road): Road {
  const y = Math.min(...road.points.map((p) => p.y));
  return { ...road, points: road.points.filter((p) => p.y === y) };
}
