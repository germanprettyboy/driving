import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { PoliceRules } from '../src/ai/rules.ts';
import { buildTile, settleTile } from '../src/city/build.ts';
import { cityMap, type City } from '../src/city/city.ts';
import { readFromPack, type CityIndex, type Tile } from '../src/city/tile.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import type { BusesData } from '../src/city/bus-plan.ts';
import type { TimetableData } from '../src/city/timetable.ts';
import type { TrainsData } from '../src/city/train-plan.ts';
import { busesOf, CATALOG, GARAGE, timetableOf, trafficOf, trainsOf } from '../src/data.ts';
import { NO_INPUT, type DriveInput } from '../src/physics/vehicle.ts';
import { World } from '../src/sim/world.ts';

/** Reads the packs of a city from disk, for tests without a browser. `CITY=heidelberg` tries another one, `PACKS=/some/folder/` packs that lie elsewhere. */
const ID = process.env.CITY ?? 'munich';
const FOLDER = process.env.PACKS ? `${process.env.PACKS}/` : fileURLToPath(new URL(`../public/${ID}/`, import.meta.url));
export const INDEX = JSON.parse(readFileSync(`${FOLDER}index.json`, 'utf8')) as CityIndex;
const TIMETABLE = timetableOf(ID, JSON.parse(readFileSync(`${FOLDER}trams.json`, 'utf8')) as TimetableData);
const TRAINS = trainsOf(JSON.parse(readFileSync(`${FOLDER}trains.json`, 'utf8')) as TrainsData);
const BUSES = busesOf(ID, JSON.parse(readFileSync(`${FOLDER}buses.json`, 'utf8')) as BusesData);
const SIZE = INDEX.tile * M;
export const STEP = 1 / 60;
const packs = new Map<string, Uint8Array | null>();

export function packOf(name: string): Uint8Array | null {
  let data = packs.get(name);
  if (data === undefined) {
    const file = `${FOLDER}${name}.bin`;
    data = existsSync(file) ? gunzipSync(readFileSync(file)) : null;
    packs.set(name, data);
    if (packs.size > 6) packs.delete(packs.keys().next().value as string);
  }
  return data;
}

export function tileAt(column: number, row: number): Tile {
  const across = INDEX.pack / INDEX.tile;
  const name = `${Math.floor(column / across) + INDEX.left / INDEX.pack}_${Math.floor(row / across) + INDEX.top / INDEX.pack}`;
  const data = packOf(name);
  if (!data) throw new Error(`Pack ${name} is missing`);
  const tile = readFromPack(data, INDEX, column, row, SIZE);
  settleTile(tile, INDEX, CATALOG.props, SIZE);
  return tile;
}

/** Pixels of the city from metres east and south of its middle. */
export function placeOf(x: number, y: number): { x: number; y: number } {
  return { x: (x - INDEX.left) * M, y: (y - INDEX.top) * M };
}

/** The game at some place in the city. Tiles arrive at once. */
export class CityLab {
  readonly world: World;
  readonly city: City;
  private readonly reach: number;

  constructor(x: number, y: number, angle: number, { police = null as PoliceRules | null, vehicle = 'aal', reach = 330 * M, seed = 1 } = {}) {
    const map = cityMap({ id: ID, name: ID, index: INDEX, catalog: CATALOG, spawn: { vehicle, x, y, angle }, fleet: trafficOf(), timetable: TIMETABLE, trains: TRAINS, buses: BUSES });
    this.city = map.city as City;
    this.reach = reach;
    this.supply(x, y);
    this.world = new World(map, CATALOG, GARAGE.specs, police, seed);
  }

  step(input: DriveInput = NO_INPUT): void {
    const { x, y } = this.world.player.body;
    this.supply(x, y);
    this.world.step(input, STEP);
  }

  private supply(x: number, y: number): void {
    this.city.forget(x, y);
    for (const { column, row } of this.city.wanted(x, y, this.reach)) this.city.add(buildTile(tileAt(column, row), INDEX, CATALOG, SIZE));
  }
}
