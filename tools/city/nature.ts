import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import { insidePolygon } from '../../src/map/shape.ts';
import type { GameMap } from '../../src/map/types.ts';
import type { Point } from '../../src/physics/polygon.ts';
import { DISTRICTS, districtOf, fromRiver } from './districts.ts';
import { AUTUMN, BLOSSOM, BROAD, CONIFERS, FRUIT, PALMS, pick, SNOWY } from './kinds.ts';
import { MOUNTAINS, scree, SNOWFIELD } from './mountains.ts';
import type { Pair } from './net.ts';
import { PLACES } from './places.ts';
import type { Box, Site } from './site.ts';
import { FLOATS, isBeach, SAND, WATERS } from './water.ts';

export type Crop = 'wheat' | 'field' | 'greens' | 'meadow';
export interface Field extends Box {
  crop: Crop;
}

const crosses = (a: Box, b: Box, apart: number): boolean => a.x0 < b.x1 + apart && b.x0 < a.x1 + apart && a.y0 < b.y1 + apart && b.y0 < a.y1 + apart;

/** Whether a place is open country: no water, mountain, town or anything planned. */
export function isCountry(x: number, y: number): boolean {
  if (x > 4080 && x < 5470 && y < 2960) return false;
  if (districtOf(x, y) || (x > 1040 && x < 3560 && y > 600 && y < 3075) || (x > 3300 && x < 4200 && y > 640 && y < 2860)) return false;
  if (Object.values(PLACES).some((box) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1)) return false;
  if (insidePolygon(x, y, SNOWFIELD) || MOUNTAINS.some((shape) => insidePolygon(x, y, shape))) return false;
  return fromRiver(x, y) > 0 && !WATERS.some((shape) => insidePolygon(x, y, shape));
}

/** Farmland in patches of different size, with gaps for woods and meadows. */
export function planFields(site: Site): Field[] {
  const fields: Field[] = [];
  const crops: Crop[] = ['wheat', 'wheat', 'field', 'greens', 'meadow', 'wheat', 'meadow', 'field'];
  for (let y0 = 16; y0 < site.height - 60;) {
    const deep = 80 + Math.floor(site.random() * 75);
    for (let x0 = 14 + Math.floor(site.random() * 60); x0 < site.width - 60;) {
      const wide = 90 + Math.floor(site.random() * 130);
      const box = { x0, y0, x1: Math.min(x0 + wide, site.width - 6), y1: Math.min(y0 + deep, site.height - 6) };
      x0 += wide + 9 + Math.floor(site.random() * 14);
      const crop = crops[Math.floor(site.random() * crops.length)];
      if (site.random() < 0.3 || Object.values(PLACES).some((place) => crosses(box, place, 6))) continue;
      let free = true;
      for (let i = 0; i <= 6 && free; i++) {
        for (let k = 0; k <= 4 && free; k++) free = isCountry(box.x0 + ((box.x1 - box.x0) * i) / 6, box.y0 + ((box.y1 - box.y0) * k) / 4);
      }
      if (free && !MOUNTAINS.some((shape) => shape.some((p) => p.x > box.x0 - 30 && p.x < box.x1 + 30 && p.y > box.y0 - 30 && p.y < box.y1 + 30))) fields.push({ ...box, crop });
    }
    y0 += deep + 10 + Math.floor(site.random() * 12);
  }
  for (const { crop, ...box } of fields) site.rectangle('areas', crop, box);
  return fields;
}

export function raiseMountains(site: Site): void {
  site.path('areas', 'snow', SNOWFIELD, true);
  for (const shape of MOUNTAINS) {
    const foot = scree(shape);
    site.path('areas', 'gravel', foot, true);
    site.path('relief', 'mountain', shape, true);
    site.takePolygon(foot, 'rock');
  }
}

/** The railing stands this far behind the bank. */
const RAILING = 0.5;

/** Lines through the places where `keep` holds, looked at every half metre. Straight parts keep their ends only. */
function traced(line: readonly Point[], keep: (x: number, y: number) => boolean): Point[][] {
  const lines: Point[][] = [];
  let open: Point[] = [];
  const finish = (): void => {
    if (open.length > 1) lines.push(open);
    open = [];
  };
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.5));
    for (let k = i === 0 ? 0 : 1; k <= count; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / count, y: a.y + ((b.y - a.y) * k) / count };
      if (!keep(p.x, p.y)) {
        finish();
        continue;
      }
      const [before, last] = [open[open.length - 2], open[open.length - 1]];
      if (before && Math.abs((last.x - before.x) * (p.y - before.y) - (last.y - before.y) * (p.x - before.x)) < 0.02) open[open.length - 1] = p;
      else open.push(p);
    }
  }
  finish();
  return lines;
}

/** Railings along all water and beside every road that crosses it. The beach has a line of floats instead. */
export function fenceWater(site: Site, map: GameMap): void {
  for (const shape of WATERS) {
    const others = WATERS.filter((other) => other !== shape);
    const wet = (x: number, y: number): boolean => others.some((other) => insidePolygon(x, y, other));
    const turn = shape.reduce((sum, a, i) => sum + a.x * shape[(i + 1) % shape.length].y - shape[(i + 1) % shape.length].x * a.y, 0) > 0 ? 1 : -1;
    const outline = shape.map((p, i) => {
      const [a, b] = [shape[(i + shape.length - 1) % shape.length], shape[(i + 1) % shape.length]];
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: p.x + ((b.y - a.y) / length) * RAILING * turn, y: p.y - ((b.x - a.x) / length) * RAILING * turn };
    });
    const keep = (x: number, y: number): boolean => y > 0.2 && y < site.height - 0.2 && x > 0.2 && site.at(x, y) !== 'road' && !wet(x, y) && !isBeach({ x, y });
    for (const line of traced([...outline, outline[0]], keep)) site.path('barriers', 'rail', line, false);
  }
  const floats = [{ x: 5164, y: 2622 }, ...FLOATS];
  for (const line of traced(floats, (x, y) => site.at(x, y) !== 'road' && y > 0.2)) site.path('barriers', 'buoys', line, false);
  for (const road of map.roads) {
    for (const side of [1, -1]) {
      const offset = side * (road.section.half + road.section.bay + road.pavement + 7);
      const edge = road.path.line(0, road.path.length, offset).map(({ x, y }) => ({ x: x / M, y: y / M }));
      const wet = (x: number, y: number): boolean => {
        for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) if (site.at(x + dx, y + dy) === 'water') return true;
        return false;
      };
      const isViaduct = (x: number): boolean => road.kind === 'autobahn' && x > 5200 && x < 5438;
      for (const line of traced(edge, (x, y) => site.at(x, y) !== 'road' && (wet(x, y) || isViaduct(x)))) site.path('barriers', 'rail', line, false);
    }
  }
}

/** Towers and cables of the bridge over the bay. */
export function spanBay(site: Site): void {
  const [y, half] = [900, 17.4];
  for (const x of [4430, 4980]) {
    for (const side of [1, -1]) {
      const top = side > 0 ? y + half : y - half - 7;
      site.draw('flat', [{ x: x - 4, y: top }, { x: x + 4, y: top }, { x: x + 4, y: top + 7 }, { x: x - 4, y: top + 7 }], 700);
    }
    for (const dx of [-2.6, 2.6]) site.path('barriers', 'beam', [{ x: x + dx, y: y - half - 3 }, { x: x + dx, y: y + half + 3 }], false);
    for (let k = 1; k <= 11; k++) {
      for (const side of [1, -1]) {
        for (const way of [1, -1]) {
          const reach = 14 + k * 21;
          site.path('barriers', 'cable', [{ x: x + way * 3, y: y + side * 3 }, { x: x + way * reach, y: y + side * (half - 0.6) }], false);
        }
      }
    }
  }
}

/** Nothing stands there, though it may be the yard of a landmark. */
const isOpen = (what: string): boolean => what === '' || what === 'yard';

export function plantTree(site: Site, x: number, y: number, from: readonly string[], apart = 4, isFree = isOpen): boolean {
  if (x < 3 || y < 3 || x > site.width - 3 || y > site.height - 3) return false;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (!isFree(site.at(x + dx, y + dy))) return false;
  const near = Math.ceil(apart);
  for (let dy = -near; dy <= near; dy++) {
    for (let dx = -near; dx <= near; dx++) if (Math.hypot(dx, dy) < apart && site.at(x + dx, y + dy) === 'tree') return false;
  }
  if (!site.clearOfThings({ x0: x - 0.8, y0: y - 0.8, x1: x + 0.8, y1: y + 0.8 }, 0.2)) return false;
  site.point('props', pick(site, from), x, y);
  site.take({ x0: Math.floor(x), y0: Math.floor(y), x1: Math.floor(x) + 1, y1: Math.floor(y) + 1 }, 'tree');
  site.occupy({ x0: x - 0.8, y0: y - 0.8, x1: x + 0.8, y1: y + 0.8 });
  return true;
}

/** Trees over a rectangle, one for so many square metres. */
export function plantBox(site: Site, { x0, y0, x1, y1 }: Box, area: number, from: readonly string[], isFree = isOpen, apart = 4.5): void {
  const wanted = ((x1 - x0) * (y1 - y0)) / area;
  let planted = 0;
  for (let i = 0; i < wanted * 5 && planted < wanted; i++) {
    if (plantTree(site, x0 + site.random() * (x1 - x0), y0 + site.random() * (y1 - y0), from, apart, isFree)) planted++;
  }
}

/** Broad crowns in most places, with groups in blossom or autumn colours, so that quarters differ. */
function townTrees(x: number, y: number): readonly string[] {
  const wave = Math.sin(x / 190) + Math.sin(y / 170 + x / 420);
  return wave > 1.35 ? BLOSSOM : wave < -1.45 ? AUTUMN : BROAD;
}

/** Trees between the houses of every district, and woods in the country. */
export function plantLand(site: Site): void {
  const size = 40;
  for (let y0 = 0; y0 < site.height; y0 += size) {
    for (let x0 = 0; x0 < site.width; x0 += size) {
      const box = { x0, y0, x1: x0 + size, y1: y0 + size };
      const [x, y] = [x0 + size / 2, y0 + size / 2];
      const name = districtOf(x, y);
      if (insidePolygon(x, y, SNOWFIELD)) plantBox(site, box, 150, SNOWY);
      else if (name) {
        const from = name === 'resort' ? PALMS : name === 'garden' || name === 'village' || name === 'suburb' ? (site.random() < 0.3 ? FRUIT : townTrees(x, y)) : townTrees(x, y);
        plantBox(site, box, DISTRICTS[name].trees, from);
      } else if (y > 3150 && x > 3300) plantBox(site, box, 130 + Math.sin(x / 90 + y / 130) * 60, CONIFERS);
      else if (woods(x, y) > 0.35) plantBox(site, box, 95, woods(y, x) > 0.1 ? BROAD : woods(y, x) < -0.75 ? AUTUMN : CONIFERS);
      else plantBox(site, box, 900, BROAD);
    }
  }
}

const WAVES: readonly Pair[] = [[0.0071, 0.0043], [-0.0052, 0.0081], [0.0113, -0.0067], [0.0031, 0.0127]];
function woods(x: number, y: number): number {
  return WAVES.reduce((sum, [kx, ky], i) => sum + Math.sin(x * kx + y * ky + i * 2.1), 0) / 2;
}

/** Rows of trees on the islands of wide streets. */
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
      site.point('props', pick(site, BROAD.filter((kind) => kind.includes('small') || kind.includes('young') || kind === 'tree')), x / M, y / M);
    }
  }
}

/** The land itself, from the bottom up. Later layers cover earlier ones. */
export function layGround(site: Site): void {
  for (const { x0, y0, x1, y1, ground } of Object.values(PLACES)) if (ground !== 'grass') site.rectangle('areas', ground, { x0, y0, x1, y1 });
  site.path('areas', 'sand', SAND, true);
}
