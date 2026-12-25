import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import { openingAt } from '../../src/map/flare.ts';
import type { GameMap, Road } from '../../src/map/types.ts';
import { treeAt } from './furnish.ts';
import { parkedCar } from './landmarks.ts';
import type { Block, Box, Site } from './site.ts';

const SIGN_ROOM = 40;

/** Lamps along every street with a pavement, on alternating sides. */
export function placeLamps(site: Site, map: GameMap): void {
  for (const road of map.roads) {
    if (road.pavement < 40) continue;
    const apart = road.spec.rank >= 2 ? 34 * M : 42 * M;
    const count = Math.floor(road.path.length / apart);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const s = (i + 0.5) * (road.path.length / count);
      if (nearJunction(map, road, s)) continue;
      const { x, y } = road.path.beside(s, side * (road.section.half + openingAt(road, s) + bayDepth(map, road, side, s) + 10));
      if (map.props.some((prop) => Math.hypot(prop.x - x, prop.y - y) < SIGN_ROOM)) continue;
      site.point('props', 'lamp', x / M, y / M);
    }
  }
}

function nearJunction(map: GameMap, road: Road, s: number): boolean {
  return map.junctions.some(({ arms }) => arms.some((arm) => arm.road === road.id && Math.abs(arm.s - s) < arm.clear + 9 * M));
}

function bayDepth(map: GameMap, road: Road, side: number, s: number): number {
  return map.bays.some((row) => row.road === road.id && row.side === side && s > row.from - 3 * M && s < row.to + 3 * M) ? road.section.bay : 0;
}

/** Cars in a share of the parking bays along the streets. */
export function parkCars(site: Site, map: GameMap, share: number): void {
  for (const { road: id, side, from, to, count } of map.bays) {
    const road = map.roads.find((candidate) => candidate.id === id) as Road;
    for (let i = 0; i < count; i++) {
      if (site.random() >= share) continue;
      const s = from + ((i + 0.5) * (to - from)) / count;
      const { x, y } = road.path.beside(s, side * (road.section.half + road.section.bay / 2));
      const { dx, dy } = road.path.at(s);
      const angle = (Math.atan2(dy * side, dx * side) * 180) / Math.PI;
      site.point('spawns', 'vehicle', x / M, y / M, Math.round(angle), parkedCar(site));
    }
  }
}

/** A row of trees on the islands of wide streets. */
export function plantIslands(site: Site, map: GameMap): void {
  for (const road of map.roads) {
    const { medianHalf, tracks } = road.section;
    if (road.spec.profile !== 'city' || medianHalf < 35 || tracks.length > 0) continue;
    for (let s = 6 * M; s < road.path.length; s += 13 * M) {
      if ([-24, 0, 24].some((along) => [-16, 0, 16].some((across) => {
        const { x, y } = road.path.beside(s + along, across);
        return map.surfaces.at(x, y) !== 'grass';
      }))) continue;
      const { x, y } = road.path.at(s);
      site.point('props', treeAt(x / M, y / M), x / M, y / M);
    }
  }
}

/** Scatters trees over free ground, `area` square metres for each. */
export function plantTrees(site: Site, { x0, y0, x1, y1 }: Box, area: number, isFree = isOpen): number {
  let free = 0;
  for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) if (isFree(site.at(x + 0.5, y + 0.5))) free++;
  const wanted = Math.round(free / area);
  let planted = 0;
  for (let i = 0; i < wanted * 6 && planted < wanted; i++) {
    const [x, y] = [x0 + site.random() * (x1 - x0), y0 + site.random() * (y1 - y0)];
    if (plantTree(site, x, y, 4, isFree)) planted++;
  }
  return planted;
}

/** Nothing stands there, though it may be the yard of a landmark. */
const isOpen = (what: string): boolean => what === '' || what === 'yard';

function plantTree(site: Site, x: number, y: number, apart: number, isFree = isOpen): boolean {
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (!isFree(site.at(x + dx, y + dy))) return false;
  const near = Math.ceil(apart);
  for (let dy = -near; dy <= near; dy++) {
    for (let dx = -near; dx <= near; dx++) if (Math.hypot(dx, dy) < apart && site.at(x + dx, y + dy) === 'tree') return false;
  }
  site.point('props', treeAt(x, y), x, y);
  site.take({ x0: Math.floor(x), y0: Math.floor(y), x1: Math.floor(x) + 1, y1: Math.floor(y) + 1 }, 'tree');
  return true;
}

/** Woods around the city, dense in some places and open in others. */
export function plantWoods(site: Site, block: Block, area: number): number {
  const waves = Array.from({ length: 5 }, () => ({
    kx: (site.random() - 0.5) * 0.09, ky: (site.random() - 0.5) * 0.09, phase: site.random() * 7,
  }));
  const wanted = block.area / area;
  let planted = 0;
  for (let i = 0; i < wanted * 2.2; i++) {
    const [x, y] = [block.x0 + site.random() * (block.x1 - block.x0), block.y0 + site.random() * (block.y1 - block.y0)];
    const density = waves.reduce((sum, { kx, ky, phase }) => sum + Math.sin(x * kx + y * ky + phase), 0) / 5;
    if (density < 0.12 || !isOpen(site.at(x, y))) continue;
    if (plantTree(site, x, y, 3)) planted++;
  }
  return planted;
}

/** Loose things in yards of factories, to be knocked over. */
export function litter(site: Site, { x0, y0, x1, y1 }: Block, count: number): void {
  for (let i = 0; i < count; i++) {
    const [x, y] = [x0 + 4 + site.random() * (x1 - x0 - 8), y0 + 3 + site.random() * (y1 - y0 - 6)];
    if (!site.isFree({ x0: x - 3, y0: y - 3, x1: x + 3, y1: y + 3 })) continue;
    const kind = ['crate', 'barrel', 'skip', 'crate', 'barrel'][Math.floor(site.random() * 5)];
    const pile = kind === 'skip' ? 1 : 2 + Math.floor(site.random() * 3);
    for (let k = 0; k < pile; k++) site.point('props', kind, x - 1.6 + (k % 2) * 2.3, y - 1.2 + Math.floor(k / 2) * 2.3, 0);
    site.take({ x0: x - 2, y0: y - 2, x1: x + 3, y1: y + 3 }, 'litter');
  }
}
