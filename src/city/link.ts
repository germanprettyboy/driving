import type { Gazetteer } from '../chart/atlas.ts';
import { CITIES, CITY_ART } from '../config.ts';
import type { Catalog, GameMap } from '../map/types.ts';
import { WeatherLog, type WeatherData } from '../sim/weather-log.ts';
import { ArtBundle } from './bundle.ts';
import type { BusesData } from './bus-plan.ts';
import type { BusService } from './buses.ts';
import type { City } from './city.ts';
import { cityMap } from './city.ts';
import type { TrafficCar } from './fleet.ts';
import type { CityIndex } from './tile.ts';
import type { Timetable, TimetableData } from './timetable.ts';
import type { TrainPlan, TrainsData } from './train-plan.ts';
import type { Answer, BlockPictures, Order, Setup } from './worker.ts';

/** Orders for tiles that may wait for an answer at the same time. */
const TILES_AT_ONCE = 3;

/** Turns what the files of a city say into timetables. */
export interface Timetables {
  trams: (city: string, data: TimetableData) => Timetable;
  trains: (data: TrainsData) => TrainPlan;
  buses: (city: string, data: BusesData) => BusService;
}

type OrderBody = Order extends infer O ? (O extends Order ? Omit<O, 'id'> : never) : never;

/** Lets workers read and draw the city, so that the game never waits for them. */
export class CityLink {
  readonly city: City;
  readonly map: GameMap;
  /** Pictures for the things that the game draws itself. */
  readonly art: Promise<ArtBundle>;
  /** Folder of the packs, with a slash at the end. */
  readonly base: string;
  /** Names of places and good spots to start from. */
  readonly gazetteer: Gazetteer;
  /** The weather of a whole year, as it was measured there. */
  readonly weather: WeatherLog;
  private readonly workers: Worker[];
  private readonly waiting = new Map<number, (answer: Answer) => void>();
  private readonly ordered = new Set<string>();
  private nextId = 1;

  private constructor(map: GameMap, setup: Setup, gazetteer: Gazetteer, weather: WeatherLog) {
    this.map = map;
    this.weather = weather;
    this.city = map.city as City;
    this.base = setup.base;
    this.gazetteer = gazetteer;
    this.art = ArtBundle.load(setup.art);
    const count = Math.min(Math.max((navigator.hardwareConcurrency || 4) - 2, 2), 4);
    this.workers = Array.from({ length: count }, () => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => {
        const answer = this.waiting.get(data.id);
        this.waiting.delete(data.id);
        answer?.(data);
      });
      worker.postMessage(setup);
      return worker;
    });
  }

  /** Reads the index and waits until the surroundings of the start are there. */
  static async open(id: string, catalog: Catalog, fleet: readonly TrafficCar[], timetables: Timetables): Promise<CityLink> {
    const { name: title, start: spawn } = CITIES[id];
    const at = (path: string): string => new URL(`${import.meta.env.BASE_URL}${path}`, location.href).href;
    const base = at(`${id}/`);
    const names = ['index', 'map', 'trams', 'trains', 'buses', 'weather'];
    const [index, gazetteer, trams, trains, buses, weather] = (await Promise.all(names.map(async (name) => (await fetch(`${base}${name}.json`)).json()))) as [CityIndex, Gazetteer, TimetableData, TrainsData, BusesData, WeatherData];
    const map = cityMap({ id, name: title, index, catalog, spawn, fleet, timetable: timetables.trams(id, trams), trains: timetables.trains(trains), buses: timetables.buses(id, buses) });
    const link = new CityLink(map, { type: 'setup', base, art: at(CITY_ART), index, surfaces: catalog.surfaces, props: catalog.props }, gazetteer, new WeatherLog(weather));
    await Promise.all(link.city.wanted(spawn.x, spawn.y, 7000).map(({ column, row }) => link.load(column, row)));
    return link;
  }

  /** Orders tiles ahead of the player and drops those left behind. */
  follow(x: number, y: number, vx: number, vy: number): void {
    this.city.forget(x, y);
    // Two seconds ahead.
    for (const { column, row } of this.city.wanted(x + vx * 2, y + vy * 2)) {
      if (this.ordered.size >= TILES_AT_ONCE) return;
      if (!this.ordered.has(`${column} ${row}`)) this.load(column, row).catch((error: unknown) => console.error(error));
    }
  }

  async draw(column: number, row: number, inside: boolean): Promise<BlockPictures> {
    const { block } = await this.order({ type: 'draw', column, row, inside }, column / 20, row / 20);
    if (!block) throw new Error('The worker drew nothing');
    return block;
  }

  /** How many orders are not answered yet. */
  get busy(): number {
    return this.waiting.size;
  }

  get hands(): number {
    return this.workers.length;
  }

  private async load(column: number, row: number): Promise<void> {
    const key = `${column} ${row}`;
    this.ordered.add(key);
    try {
      const { tile } = await this.order({ type: 'build', column, row }, column, row);
      if (tile) this.city.add(tile);
    } finally {
      this.ordered.delete(key);
    }
  }

  /** Each tile belongs to one worker, so that only that one has to read it. */
  private order(order: OrderBody, tileColumn: number, tileRow: number): Promise<Answer> {
    const id = this.nextId++;
    const worker = this.workers[(Math.floor(tileColumn) + Math.floor(tileRow) * 2) % this.workers.length];
    return new Promise((resolve, reject) => {
      this.waiting.set(id, (answer) => (answer.error ? reject(new Error(answer.error)) : resolve(answer)));
      worker.postMessage({ ...order, id });
    });
  }
}
