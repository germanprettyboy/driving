import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { START_MAP } from '../src/config.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { CATALOG } from '../src/data.ts';
import { readMap } from '../src/map/load.ts';
import { distanceToSegment } from '../src/map/shape.ts';
import type { GameMap, MapInfo } from '../src/map/types.ts';

function open(id: string): GameMap {
  const read = (file: string): unknown => JSON.parse(readFileSync(`maps/${id}/${file}`, 'utf8'));
  const { map } = readMap(id, read('map.json') as MapInfo, read('map.tmj'), CATALOG);
  if (!map) throw new Error(`${id} does not load`);
  return map;
}

const city = open('hopfenstadt');

/** Square metres that can be reached from the start without passing a barrier or the edge of the map. */
function reachable({ width, height, barriers, playerSpawn }: GameMap): Uint8Array {
  const [columns, rows] = [width / M, height / M];
  const seen = new Uint8Array(columns * rows);
  // Cells next to a barrier are closed. Together they leave no gap that a car, or anybody, could pass.
  for (const { points } of barriers) {
    points.slice(1).forEach((b, i) => {
      const a = points[i];
      const [x0, x1] = [Math.min(a.x, b.x) / M - 1, Math.max(a.x, b.x) / M + 1];
      const [y0, y1] = [Math.min(a.y, b.y) / M - 1, Math.max(a.y, b.y) / M + 1];
      for (let y = Math.max(Math.floor(y0), 0); y <= Math.min(y1, rows - 1); y++) {
        for (let x = Math.max(Math.floor(x0), 0); x <= Math.min(x1, columns - 1); x++) {
          if (distanceToSegment((x + 0.5) * M, (y + 0.5) * M, a, b) < 0.71 * M) seen[y * columns + x] = 2;
        }
      }
    });
  }
  const open = [Math.floor(playerSpawn.y / M) * columns + Math.floor(playerSpawn.x / M)];
  seen[open[0]] = 1;
  while (open.length > 0) {
    const cell = open.pop() as number;
    const x = cell % columns;
    for (const next of [x > 0 ? cell - 1 : -1, x < columns - 1 ? cell + 1 : -1, cell - columns, cell + columns]) {
      if (next < 0 || next >= seen.length || seen[next] !== 0) continue;
      seen[next] = 1;
      open.push(next);
    }
  }
  return seen;
}

describe('the city', () => {
  it('is where the game starts', () => {
    expect(START_MAP).toBe(city.id);
  });

  it('covers ten times the area of the road yard', () => {
    const yard = open('roadyard');
    expect(city.width * city.height).toBeGreaterThanOrEqual(10 * yard.width * yard.height);
  });

  it('has three roads with six lanes and more than two kilometres', () => {
    const wide = city.roads.filter(({ section }) => section.lanes.length === 6);
    const lengthOf = (kind: string, y?: number): number =>
      wide.filter((road) => road.kind === kind && (y === undefined || road.points.every((p) => p.y === y * M)))
        .reduce((sum, { path }) => sum + path.length, 0) / M;
    expect(lengthOf('autobahn')).toBeGreaterThan(4000);
    expect(lengthOf('city_main', 670)).toBeGreaterThan(2000);
    // The boulevard changes its middle on the way and is therefore stored in three pieces.
    expect(wide.filter(({ kind, points }) => kind !== 'autobahn' && points.every((p) => p.y === 400 * M))
      .reduce((sum, { path }) => sum + path.length, 0) / M).toBeGreaterThan(2000);
  });

  it('connects all roads', () => {
    const joined = new Set([city.roads[0].id]);
    for (let before = 0; before < joined.size;) {
      before = joined.size;
      for (const { arms } of city.junctions) {
        if (arms.some(({ road }) => joined.has(road))) for (const { road } of arms) joined.add(road);
      }
    }
    expect(joined.size).toBe(city.roads.length);
  });

  it('keeps cars out of the river, except on bridges', () => {
    const cells = reachable(city);
    const columns = city.width / M;
    let water = 0;
    let wet = 0;
    cells.forEach((state, cell) => {
      if (city.surfaces.at(((cell % columns) + 0.5) * M, (Math.floor(cell / columns) + 0.5) * M) !== 'water') return;
      water++;
      if (state === 1) wet++;
    });
    expect(water).toBeGreaterThan(20000);
    expect(wet).toBe(0);
  });

  it('starts the car on a road and leaves room around parked cars', () => {
    const { x, y } = city.playerSpawn;
    expect(city.surfaces.at(x, y)).toBe('asphalt');
    const cars = [city.playerSpawn, ...city.vehicleSpawns];
    const close = cars.filter((car, i) => cars.some((other, k) => k > i && Math.hypot(other.x - car.x, other.y - car.y) < 1.9 * M));
    expect(close).toEqual([]);
  });

  it('never repeats a finished roof within fifteen metres', () => {
    const boxes = city.buildings.filter(({ picture }) => picture).map(({ style, parts }) => {
      const corners = parts.flat();
      const [xs, ys] = [corners.map((p) => p.x), corners.map((p) => p.y)];
      return { style, left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    });
    const near = boxes.filter((a, i) => boxes.some((b, k) => k > i && a.style === b.style && Math.hypot(
      Math.max(a.left - b.right, b.left - a.right, 0), Math.max(a.top - b.bottom, b.top - a.bottom, 0)) < 15 * M));
    expect(near.map(({ style, left, top }) => `${style} at ${left / M},${top / M}`)).toEqual([]);
  });
});
