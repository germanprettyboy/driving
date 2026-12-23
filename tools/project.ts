import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readMap, type MapResult } from '../src/map/load.ts';
import { parseRoofs } from '../src/map/roofs.ts';
import type { Catalog, MapInfo } from '../src/map/types.ts';
import { parseCars } from '../src/physics/cars.ts';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(ROOT + path, 'utf8'));
}

/** Everything maps may refer to, for tools that run without Vite. */
export const CATALOG: Catalog = {
  surfaces: readJson('data/surfaces.json') as Catalog['surfaces'],
  roads: readJson('data/roads.json') as Catalog['roads'],
  props: readJson('data/props.json') as Catalog['props'],
  markings: readJson('data/markings.json') as Catalog['markings'],
  roofs: parseRoofs(readJson('data/roofs.json')),
  vehicles: new Set(parseCars(readJson('data/cars.json')).map((car) => car.id)),
};

export function loadProjectMap(id: string): MapResult {
  return readMap(id, readJson(`maps/${id}/map.json`) as MapInfo, readJson(`maps/${id}/map.tmj`), CATALOG);
}
