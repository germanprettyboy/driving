import { readMap, type MapResult } from './load.ts';
import type { Catalog, MapInfo } from './types.ts';

/** Vite finds every folder in maps/ by itself, so new maps need no code. */
const infos = import.meta.glob<MapInfo>('/maps/*/map.json', { eager: true, import: 'default' });
const layouts = import.meta.glob<string>('/maps/*/map.tmj', { query: '?raw', import: 'default' });

export interface MapEntry {
  id: string;
  name: string;
}

/** The city that is not a file but loads piece by piece, see `city/link.ts`. */
export const CITY_MAP = 'munich';

export const MAPS: readonly MapEntry[] = Object.entries(infos).map(([path, info]) => ({
  id: path.split('/')[2],
  name: info.name,
}));

export async function openMap(id: string, catalog: Catalog): Promise<MapResult> {
  const load = layouts[`/maps/${id}/map.tmj`];
  if (!load) return { map: null, problems: [`maps/${id}/map.tmj is missing`] };
  return readMap(id, infos[`/maps/${id}/map.json`], JSON.parse(await load()), catalog);
}
