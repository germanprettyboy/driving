import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Catalog, GameMap, Spawn } from '../map/types.ts';
import type { Body } from '../physics/body.ts';
import { createPolygon, type Point, type Polygon } from '../physics/polygon.ts';
import type { World } from '../sim/world.ts';
import { CHUNK, type BuiltTile } from './build.ts';
import { noise } from './canvas.ts';
import { pickCar, pickPaint, type TrafficCar } from './fleet.ts';
import { CityGround, CityTerrain } from './ground.ts';
import { riseAt, SlopeSense } from './hills.ts';
import type { CityIndex } from './tile.ts';
import { Rails } from './rails.ts';
import type { BusService } from './buses.ts';
import type { Timetable } from './timetable.ts';
import type { TrainPlan } from './train-plan.ts';
import { CityWays } from './ways.ts';

/** Tiles this close to the player are loaded, and dropped again beyond the second distance. */
const LOAD = 620 * M;
const DROP = 1000 * M;
/** Chunks around that of the player whose walls are solid, and those whose loose things exist. */
const SOLID = 3;
const LOOSE = 2;
/** So many chunks may come to life in one step, nearest first. */
const PER_STEP = 2;
/** What the player pushed along stays although its chunk is gone, until it is this far away. */
const COMPANY = 130 * M;
/** Where a street counts as near, for police and traffic. */
const AROUND = 420 * M;
/** A police station is this far away. */
const STATION = 260 * M;

interface Chunk {
  shapes: Polygon[];
  /** Null while its loose things do not exist. */
  bodies: Body[] | null;
}

export interface CityOptions {
  id: string;
  name: string;
  index: CityIndex;
  catalog: Catalog;
  spawn: Spawn;
  /** Who drives and parks here. */
  fleet: readonly TrafficCar[];
  /** When which tram goes where; null for a city without any. */
  timetable: Timetable | null;
  /** The same for trains and buses. */
  trains?: TrainPlan | null;
  buses?: BusService | null;
}

/** A whole city of which only the surroundings of the player exist. Somebody else brings the tiles, see `link.ts`. */
export class City {
  readonly index: CityIndex;
  /** Edge of a tile in px. */
  readonly size: number;
  readonly columns: number;
  readonly rows: number;
  readonly ground: CityGround;
  readonly terrain: CityTerrain;
  readonly ways = new CityWays();
  readonly rails = new Rails();
  /** The slope below whoever drives. */
  readonly slopes = new SlopeSense((body) => this.slopeUnder(body));
  private readonly catalog: Catalog;
  readonly fleet: readonly TrafficCar[];
  readonly timetable: Timetable | null;
  readonly trains: TrainPlan | null;
  readonly buses: BusService | null;
  private readonly chunks = new Map<number, Chunk>();
  private strays: Body[] = [];
  private place = '';
  private due: { column: number; row: number; away: number }[] = [];

  constructor({ index, catalog, fleet, timetable, trains = null, buses = null }: CityOptions) {
    this.index = index;
    this.catalog = catalog;
    this.fleet = fleet;
    this.timetable = timetable;
    this.trains = trains;
    this.buses = buses;
    this.size = index.tile * M;
    this.columns = (index.right - index.left) / index.tile;
    this.rows = (index.bottom - index.top) / index.tile;
    this.ground = new CityGround(index.surfaces, this.size);
    this.terrain = new CityTerrain(this.ground, this.size);
  }

  get levels(): CityGround {
    return this.ground;
  }

  /** Tiles that should be there for somebody at a place, nearest first. */
  wanted(x: number, y: number, reach = LOAD): { column: number; row: number }[] {
    const { size } = this;
    const found: { column: number; row: number; away: number }[] = [];
    for (let row = Math.max(Math.floor((y - reach) / size), 0); row <= Math.min(Math.floor((y + reach) / size), this.rows - 1); row++) {
      for (let column = Math.max(Math.floor((x - reach) / size), 0); column <= Math.min(Math.floor((x + reach) / size), this.columns - 1); column++) {
        const away = this.distanceTo(column, row, x, y);
        if (away < reach && !this.ground.tiles.has(CityGround.key(column, row))) found.push({ column, row, away });
      }
    }
    return found.sort((a, b) => a.away - b.away);
  }

  /** Whether everything close to a place is there. */
  isReady(x: number, y: number): boolean {
    return this.wanted(x, y, 130 * M).length === 0;
  }

  add(tile: BuiltTile): void {
    this.ground.add(tile);
    this.ways.add(tile.edges);
    this.rails.add(tile.tracks);
    this.terrain.fill();
    this.place = '';
  }

  /** Drops tiles that are far away. */
  forget(x: number, y: number): void {
    for (const tile of [...this.ground.tiles.values()]) {
      if (this.distanceTo(tile.column, tile.row, x, y) < DROP) continue;
      this.ground.remove(tile);
      this.ways.remove(tile.edges);
      this.rails.remove(tile.tracks);
      this.place = '';
    }
  }

  /** Makes everything around the player real at once. Tiles that are there already are enough. */
  enter(world: World): void {
    this.follow(world);
    while (this.due.length > 0) this.bring(world);
  }

  update(world: World): void {
    this.ways.time = world.time;
    this.follow(world);
    for (let i = 0; i < PER_STEP && this.due.length > 0; i++) this.bring(world);
  }

  /** A place in the street some way off, always the same for one part of the city. */
  station(x: number, y: number, isFree: (place: Point) => boolean): { x: number; y: number; angle: number } | null {
    const spots = this.ways.spots.map((spot) => ({ ...spot, off: Math.abs(Math.hypot(spot.x - x, spot.y - y) - STATION) }));
    spots.sort((a, b) => a.off - b.off);
    for (const { road, s } of spots) {
      if (road.edge.level !== 0 || road.edge.speed > 50) continue;
      const { dx, dy } = road.path.at(s);
      const place = road.path.beside(s, this.ways.lane({ road, s, direction: 1 }));
      if (isFree(place)) return { ...place, angle: Math.atan2(dy, dx) };
    }
    return null;
  }

  /** The nearest place on a street that one may drive on, as a car stands there. Knows only what is loaded. */
  streetNear(x: number, y: number): { x: number; y: number; angle: number } | null {
    this.ways.gather(x, y, AROUND);
    let best: { x: number; y: number; angle: number } | null = null;
    let least = Infinity;
    for (const { road, s, x: sx, y: sy } of this.ways.spots) {
      if (road.edge.level !== 0 || road.edge.busway || road.edge.kind === 'track') continue;
      // Rather the street a little farther away than the entrance to a yard.
      const off = Math.hypot(sx - x, sy - y) + (road.edge.speed < 30 ? 25 * M : 0);
      if (off >= least) continue;
      least = off;
      const { dx, dy } = road.path.at(s);
      best = { ...road.path.beside(s, this.ways.lane({ road, s, direction: 1 })), angle: Math.atan2(dy, dx) };
    }
    return best;
  }

  /** Metres that the ground rises per metre to the right and downwards on the map. Streets are level across, whatever the hillside does. */
  private slopeUnder({ x, y, vx, vy, up, under }: Body): Point {
    const spot = this.ways.at(x, y, vx, vy, 0);
    if (!spot) return up || under ? { x: 0, y: 0 } : this.ground.slopeAt(x, y);
    const { edge, path } = spot.road;
    const { dx, dy } = path.at(spot.s);
    const rise = riseAt(edge, path.length, spot.s);
    return { x: dx * rise, y: dy * rise };
  }

  private distanceTo(column: number, row: number, x: number, y: number): number {
    const { size } = this;
    return Math.hypot(Math.max(column * size - x, x - (column + 1) * size, 0), Math.max(row * size - y, y - (row + 1) * size, 0));
  }

  private follow(world: World): void {
    const { x, y } = world.player.body;
    if (this.terrain.follow(x, y)) this.ways.gather(x, y, AROUND);
    const [column, row] = [Math.floor(x / CHUNK), Math.floor(y / CHUNK)];
    const place = `${column} ${row}`;
    if (place === this.place) return;
    this.place = place;
    this.ways.gather(x, y, AROUND);
    const gone = new Set<Body>();
    const isNear = (body: Body): boolean => Math.hypot(body.x - x, body.y - y) < COMPANY;
    this.strays = this.strays.filter((body) => isNear(body) || !gone.add(body));
    for (const [key, chunk] of this.chunks) {
      const away = Math.max(Math.abs((key % 65536) - column), Math.abs(Math.floor(key / 65536) - row));
      if (away > LOOSE + 1 && chunk.bodies) {
        for (const body of chunk.bodies) {
          if (body === world.player.body) continue;
          if (isNear(body)) this.strays.push(body);
          else gone.add(body);
        }
        chunk.bodies = null;
      }
      if (away <= SOLID + 1) continue;
      for (const shape of chunk.shapes) world.physics.removeFixed(shape);
      this.chunks.delete(key);
    }
    if (gone.size > 0) world.removeBodies(gone);
    this.due = [];
    for (let dy = -SOLID; dy <= SOLID; dy++) {
      for (let dx = -SOLID; dx <= SOLID; dx++) {
        const away = Math.max(Math.abs(dx), Math.abs(dy));
        const chunk = this.chunks.get((row + dy) * 65536 + column + dx);
        if (!chunk || (away <= LOOSE && !chunk.bodies)) this.due.push({ column: column + dx, row: row + dy, away: Math.hypot(dx, dy) });
      }
    }
    this.due.sort((a, b) => b.away - a.away);
  }

  /** Brings the next chunk to life. */
  private bring(world: World): void {
    const next = this.due.pop();
    if (!next) return;
    const { column, row } = next;
    const across = this.size / CHUNK;
    const tile = this.ground.tiles.get(CityGround.key(Math.floor(column / across), Math.floor(row / across)));
    if (!tile) return;
    const [left, top] = [tile.column * this.size, tile.row * this.size];
    const place = (row - tile.row * across) * across + column - tile.column * across;
    const key = row * 65536 + column;
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = { shapes: [], bodies: null };
      this.chunks.set(key, chunk);
      const { corners, ends, levels, shapeStarts } = tile;
      for (let i = shapeStarts[place]; i < shapeStarts[place + 1]; i++) {
        const points: Point[] = [];
        for (let k = i === 0 ? 0 : ends[i - 1]; k < ends[i]; k += 2) points.push({ x: corners[k] + left, y: corners[k + 1] + top });
        const shape = createPolygon(points);
        if (levels[i] !== 0) shape.level = levels[i] as 1 | -1 | 2;
        chunk.shapes.push(shape);
        world.physics.addFixed(shape);
      }
    }
    const { x, y } = world.player.body;
    if (chunk.bodies || Math.max(Math.abs(Math.floor(x / CHUNK) - column), Math.abs(Math.floor(y / CHUNK) - row)) > LOOSE) return;
    chunk.bodies = [];
    const { loose, looseStarts, cars, carStarts } = tile;
    for (let i = looseStarts[place] * 4; i < looseStarts[place + 1] * 4; i += 4) {
      const kind = this.index.props[loose[i]];
      chunk.bodies.push(world.addProp(kind, this.catalog.props[kind], loose[i + 1] + left, loose[i + 2] + top, loose[i + 3]));
    }
    for (let i = carStarts[place] * 3; i < carStarts[place + 1] * 3; i += 3) {
      const [cx, cy] = [cars[i] + left, cars[i + 1] + top];
      if (Math.hypot(cx - x, cy - y) < 5 * M) continue;
      const vehicle = world.addVehicle(world.specOf(pickCar(this.fleet, noise(cx, cy), ({ parks }) => parks).id), cx, cy, cars[i + 2]);
      vehicle.paint = pickPaint(noise(cy, cx));
      const { body } = vehicle;
      body.resting = true;
      chunk.bodies.push(body);
    }
  }
}

/** The city as a map like any other, only that most of it is empty until tiles arrive. */
export function cityMap(options: CityOptions): GameMap {
  const city = new City(options);
  const [width, height] = [city.columns * city.size, city.rows * city.size];
  const beyond = 40 * M;
  const wall = (x: number, y: number, w: number, h: number): Polygon => createPolygon([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]);
  return {
    id: options.id, name: options.name, width, height, baseSurface: 'grass', areas: [], roads: [], junctions: [], ramps: [], bridges: [], mountains: [], bays: [], ground: [], buildings: [],
    barriers: [], props: [], playerSpawn: { ...options.spawn }, vehicleSpawns: [], surfaces: city.ground, markings: { paints: [], lines: [], stops: [] },
    colliders: [wall(-beyond, -beyond, width + beyond * 2, beyond), wall(-beyond, height, width + beyond * 2, beyond), wall(-beyond, 0, beyond, height), wall(width, 0, beyond, height)],
    city,
  };
}
