import { PIXELS_PER_METRE } from '../core/units.ts';
import { Layout } from '../markings/layout.ts';
import { planMarkings } from '../markings/plan.ts';
import { ALL_MARKING_KINDS, isKind } from '../markings/spec.ts';
import { DEFAULT_CAR } from '../physics/cars.ts';
import { collide } from '../physics/collide.ts';
import { SpatialGrid, type Bounds } from '../physics/grid.ts';
import { createPolygon, type Point, type Polygon } from '../physics/polygon.ts';
import { assignControl, findArms, roadEnds } from './arms.ts';
import { bridgeWalls, findBridges, splitLine, type Bridge } from './bridges.ts';
import { roundJunction } from './corners.ts';
import { crossSection } from './cross-section.ts';
import { openingAt } from './flare.ts';
import { findTunnels, mountainWalls, type Mountain } from './mountains.ts';
import { planGround } from './ground.ts';
import { boundsOf, findJunctions } from './junctions.ts';
import { findRamp, rampArea, type RampStart } from './ramps.ts';
import { indexRoads, nearestRoad } from './road-index.ts';
import { RoadPath } from './road-path.ts';
import { convexParts, distanceToSegment, insidePolygon, roundCorners, thickLine } from './shape.ts';
import { placeRoof, roofHeight } from './roofs.ts';
import { planSigns } from './signs.ts';
import { SurfaceGrid } from './surface-grid.ts';
import { planTurnLanes } from './turn-lanes.ts';
import {
  ROAD_TAGS, type Area, type Barrier, type Building, type Catalog, type Control, type GameMap, type Junction, type MapInfo,
  type MarkingObject, type PropPlacement, type Ramp, type Road, type RoadTag, type Spawn,
} from './types.ts';

/** The parts of Tiled's JSON format (.tmj) that the game reads. */
interface TiledObject {
  id: number;
  name?: string;
  /** Tiled 1.10 and later write `type`, 1.9 wrote `class`. */
  type?: string;
  class?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  rotation?: number;
  point?: boolean;
  ellipse?: boolean;
  polygon?: Point[];
  polyline?: Point[];
  properties?: { name: string; value: unknown }[];
}

interface TiledLayer {
  name: string;
  type: string;
  objects?: TiledObject[];
}

interface TiledMap {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: TiledLayer[];
}

export const BARRIER_THICKNESS = 12;
/** Barriers high above the road. */
export const OVERHEAD = ['cable', 'beam'];
/** What lies below a mountain, see data/surfaces.json. */
const ROCK = 'rock';

/** Zebra crossings keep this distance from traffic lights. */
const ZEBRA_FROM_SIGNALS = 30 * PIXELS_PER_METRE;

/** A marking that controls a junction must be this close to it. */
const JUNCTION_REACH = 150;

/** Roofs without a picture of their own, filled with a pattern. */
const DRAWN_ROOFS = ['flat', 'tiles', 'gravel'];
/** Two equal roofs closer than this look like copies. */
const NEIGHBOUR_DISTANCE = 15 * PIXELS_PER_METRE;
const LAYERS = ['areas', 'relief', 'roads', 'buildings', 'barriers', 'props', 'spawns', 'markings'] as const;
type LayerName = (typeof LAYERS)[number];

/** Reads one map and collects every mistake in it, so that they can be fixed in one go. */
class MapReader {
  readonly problems: string[] = [];
  private readonly source: TiledMap;
  private readonly catalog: Catalog;
  private readonly names = new Map<LayerName, ReadonlySet<string>>();

  constructor(source: TiledMap, catalog: Catalog) {
    this.source = source;
    this.catalog = catalog;
  }

  objects(name: LayerName): TiledObject[] {
    const layer = this.source.layers.find((l) => l.name === name);
    if (!layer) return [];
    if (layer.type !== 'objectgroup') {
      this.problems.push(`Layer "${name}" must be an object layer`);
      return [];
    }
    return layer.objects ?? [];
  }

  kind(object: TiledObject): string {
    return object.type || object.class || '';
  }

  /** Checks a class name against the catalog. */
  known(object: TiledObject, layer: LayerName, valid: readonly string[]): string | null {
    const kind = this.kind(object);
    let names = this.names.get(layer);
    if (!names) this.names.set(layer, (names = new Set(valid)));
    if (names.has(kind)) return kind;
    this.problems.push(
      `${layer} object ${object.id}: ${kind ? `unknown class "${kind}"` : 'class is empty'} (valid: ${valid.join(', ')})`,
    );
    return null;
  }

  property<T extends number | boolean | string>(object: TiledObject, name: string, fallback: T): T {
    const value = object.properties?.find((p) => p.name === name)?.value;
    if (value === undefined) return fallback;
    if (typeof value !== typeof fallback) {
      this.problems.push(`Object ${object.id}: property "${name}" must be a ${typeof fallback}`);
      return fallback;
    }
    return value as T;
  }

  /** Outline or line of an object in map coordinates, with Tiled's rotation applied. */
  points(object: TiledObject): Point[] {
    const local = object.polygon ?? object.polyline ?? (object.width && object.height
      ? [
          { x: 0, y: 0 },
          { x: object.width, y: 0 },
          { x: object.width, y: object.height },
          { x: 0, y: object.height },
        ]
      : [{ x: 0, y: 0 }]);
    const turn = this.angle(object);
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    return local.map((p) => ({ x: object.x + p.x * cos - p.y * sin, y: object.y + p.x * sin + p.y * cos }));
  }

  angle(object: TiledObject): number {
    return ((object.rotation ?? 0) * Math.PI) / 180;
  }

  outline(object: TiledObject, layer: LayerName): Point[] | null {
    const points = this.points(object);
    if (points.length >= 3 && !object.polyline && !object.ellipse) return points;
    this.problems.push(`${layer} object ${object.id}: must be a rectangle or polygon`);
    return null;
  }

  areas(): Area[] {
    const areas: Area[] = [];
    for (const object of this.objects('areas')) {
      const surface = this.known(object, 'areas', Object.keys(this.catalog.surfaces));
      const points = this.outline(object, 'areas');
      if (surface && points) areas.push({ surface, points });
    }
    return areas;
  }

  /** Outlines of mountains. */
  mountains(): Point[][] {
    return this.objects('relief').flatMap((object) => {
      const kind = this.known(object, 'relief', ['mountain']);
      const points = kind && this.outline(object, 'relief');
      return points ? [points] : [];
    });
  }

  roads(): { roads: Road[]; ramps: Ramp[] } {
    const raw: { object: TiledObject; kind: string; points: Point[]; closed: boolean }[] = [];
    for (const object of this.objects('roads')) {
      const kind = this.known(object, 'roads', Object.keys(this.catalog.roads));
      const closed = object.polygon !== undefined;
      const points = this.points(object);
      if (points.length < (closed ? 3 : 2)) {
        this.problems.push(`roads object ${object.id}: must be a line with at least two points`);
        continue;
      }
      if (kind) raw.push({ object, kind, points, closed });
    }
    // Corners are rounded only where no other road joins, otherwise the line would leave its junction.
    const joints = findJunctions(raw.map(({ object, points, closed }) => ({ id: object.id, points, closed })));
    const isJoint = (p: Point): boolean => joints.some((j) => Math.hypot(j.x - p.x, j.y - p.y) < 30);
    const roads: Road[] = [];
    const ramps: Ramp[] = [];
    // An Autobahn has to exist before its ramps can attach to it.
    raw.sort((a, b) => Number(b.kind === 'autobahn') - Number(a.kind === 'autobahn'));
    for (const { object, kind, points, closed } of raw) {
      const autobahns = roads.filter((road) => road.spec.profile === 'autobahn');
      const oneway = this.property(object, 'oneway', false);
      const laneWidth = this.property(object, 'laneWidth', this.catalog.roads[kind].laneWidth);
      const ramp = oneway && !closed && kind !== 'autobahn' ? findRamp(points, laneWidth, autobahns) : null;
      const road = this.road(object, kind, ramp?.points ?? points, closed, isJoint);
      roads.push(road);
      if (ramp) ramps.push(this.ramp(road, ramp));
    }
    return { roads, ramps };
  }

  private road(
    object: TiledObject, kind: string, points: Point[], closed: boolean, isJoint: (point: Point) => boolean,
  ): Road {
    const spec = this.catalog.roads[kind];
    const lanes = this.property(object, 'lanes', spec.lanes);
    const laneWidth = this.property(object, 'laneWidth', spec.laneWidth);
    const surface = this.property(object, 'surface', spec.surface);
    const oneway = this.property(object, 'oneway', false);
    const tags = this.tags(object);
    const label = `roads object ${object.id}`;
    if (!(surface in this.catalog.surfaces)) this.problems.push(`${label}: unknown surface "${surface}"`);
    if (!Number.isInteger(lanes) || lanes < 1) this.problems.push(`${label}: "lanes" must be a whole number from 1`);
    if (tags.includes('bus_lane') && lanes < 2) this.problems.push(`${label}: a bus lane needs at least 2 lanes`);
    const { markings } = this.catalog;
    const section = crossSection({
      lanes, laneWidth, oneway, tags,
      shared: spec.shared ?? false,
      margin: spec.margin,
      shoulder: spec.shoulder,
      median: this.property(object, 'median', spec.median),
      cycleWidth: markings.cycle.lane * PIXELS_PER_METRE,
      parkingWidth: markings.parking.lane * PIXELS_PER_METRE,
      tramBed: markings.tram.reserved * PIXELS_PER_METRE,
    });
    const line = roundCorners(points, closed, this.property(object, 'corner', spec.corner), isJoint);
    return {
      id: object.id, kind, spec, closed, surface, lanes, laneWidth, oneway, tags, section,
      points: line,
      ends: [],
      flares: [],
      path: new RoadPath(line, closed),
      speed: this.property(object, 'speed', spec.speed),
      width: section.half * 2,
      pavement: this.property(object, 'pavement', spec.pavement),
      bridge: this.property(object, 'bridge', false),
      markings: this.property(object, 'markings', true),
    };
  }

  private ramp(road: Road, start: RampStart): Ramp {
    const { kind, main, side, s } = start;
    return { kind, side, s, road: road.id, main: main.id, area: rampArea(start, road.laneWidth, this.catalog.markings) };
  }

  /** Road tags are one text property, separated by commas. */
  private tags(object: TiledObject): RoadTag[] {
    const names = this.property(object, 'tags', '').split(',').map((tag) => tag.trim()).filter((tag) => tag !== '');
    return names.filter((name): name is RoadTag => {
      const valid = (ROAD_TAGS as readonly string[]).includes(name);
      if (!valid) this.problems.push(`roads object ${object.id}: unknown tag "${name}" (valid: ${ROAD_TAGS.join(', ')})`);
      return valid;
    });
  }

  markings(): MarkingObject[] {
    const markings: MarkingObject[] = [];
    for (const object of this.objects('markings')) {
      const kind = this.known(object, 'markings', ALL_MARKING_KINDS);
      if (!kind) continue;
      const points = this.points(object);
      const needed = isKind('line', kind) ? 2 : isKind('area', kind) ? 3 : 1;
      if (points.length < needed || (kind === 'car_park' && points.length !== 4)) {
        const shape = kind === 'car_park' ? 'a rectangle' : needed === 3 ? 'a rectangle or polygon' : 'a line';
        this.problems.push(`markings object ${object.id}: ${kind} must be ${shape}`);
        continue;
      }
      markings.push({
        id: object.id, kind, points, x: object.x, y: object.y,
        angle: this.angle(object),
        value: this.property(object, 'value', 0),
        length: this.property(object, 'length', 0),
      });
    }
    return markings;
  }

  buildings(): Building[] {
    const buildings: Building[] = [];
    const styles = [...DRAWN_ROOFS, ...this.catalog.roofs.keys()];
    for (const object of this.objects('buildings')) {
      const style = this.known(object, 'buildings', styles);
      const roof = style && this.catalog.roofs.get(style);
      if (!style) continue;
      if (!roof) {
        const points = this.outline(object, 'buildings');
        if (points) buildings.push({ style, height: this.property(object, 'height', 60), parts: [points], picture: null });
        continue;
      }
      const { x, y, rotation = 0 } = object;
      if (!object.point) this.problems.push(`buildings object ${object.id}: ${style} is a finished roof and must be a point in its middle`);
      if (rotation % 180 !== 0) this.problems.push(`buildings object ${object.id}: ${style} may only be turned by 180 degrees, its light comes from the top left`);
      const turned = Math.abs(rotation % 360) === 180;
      const mirrored = this.property(object, 'mirrored', false);
      buildings.push({
        style,
        height: this.property(object, 'height', roofHeight(roof)),
        parts: placeRoof(roof, x, y, turned, mirrored),
        picture: { x, y, turned, mirrored },
      });
    }
    return buildings;
  }

  barriers(): Barrier[] {
    const barriers: Barrier[] = [];
    for (const object of this.objects('barriers')) {
      const points = this.points(object);
      if (points.length < 2) {
        this.problems.push(`barriers object ${object.id}: must be a line`);
        continue;
      }
      if (!object.polyline) points.push({ ...points[0] });
      barriers.push({ kind: this.kind(object) || 'wall', points });
    }
    return barriers;
  }

  props(): PropPlacement[] {
    const props: PropPlacement[] = [];
    const kinds = Object.keys(this.catalog.props);
    for (const object of this.objects('props')) {
      const kind = this.known(object, 'props', kinds);
      if (kind) props.push({ kind, x: object.x, y: object.y, angle: this.angle(object), ...(this.property(object, 'raised', false) ? { raised: true as const } : {}) });
    }
    return props;
  }

  spawns(): { player: Spawn | null; vehicles: Spawn[] } {
    let player: Spawn | null = null;
    const vehicles: Spawn[] = [];
    for (const object of this.objects('spawns')) {
      const kind = this.known(object, 'spawns', ['player', 'vehicle']);
      if (!kind) continue;
      const vehicle = this.property(object, 'vehicle', DEFAULT_CAR);
      if (!this.catalog.vehicles.has(vehicle)) {
        this.problems.push(`spawns object ${object.id}: unknown vehicle "${vehicle}"`);
        continue;
      }
      const spawn = { vehicle, x: object.x, y: object.y, angle: this.angle(object) };
      if (kind === 'vehicle') vehicles.push(spawn);
      else if (player) this.problems.push(`spawns object ${object.id}: only one player spawn is allowed`);
      else player = spawn;
    }
    if (!player) this.problems.push('The map needs one "player" point in the spawns layer');
    return { player, vehicles };
  }
}

function segments(road: Road): [Point, Point][] {
  const pairs: [Point, Point][] = [];
  const last = road.closed ? road.points.length : road.points.length - 1;
  for (let i = 0; i < last; i++) pairs.push([road.points[i], road.points[(i + 1) % road.points.length]]);
  return pairs;
}

/** Adds arms and right of way to the places where roads meet. */
function buildJunctions(roads: Road[], markings: MarkingObject[], problems: string[]): { junctions: Junction[]; bridges: Bridge[] } {
  const byId = new Map(roads.map((road) => [road.id, road]));
  const orders = markings.filter(({ kind }) => isKind('junction', kind));
  const used = new Set<MarkingObject>();
  const { junctions: places, bridges } = findBridges(findJunctions(roads), byId, problems);
  const junctions = places.map((found) => {
    const junction: Junction = { ...found, arms: findArms(found, byId) };
    const order = orders.find((o) => Math.hypot(o.x - found.x, o.y - found.y) < JUNCTION_REACH);
    if (order) used.add(order);
    const wanted = order ? (order.kind === 'right_before_left' ? 'none' : (order.kind as Control)) : null;
    assignControl(junction, byId, wanted);
    return junction;
  });
  for (const order of orders) {
    if (!used.has(order)) problems.push(`markings object ${order.id}: no junction near "${order.kind}"`);
  }
  return { junctions, bridges };
}

/** Why a zebra crossing may not be here. German rules allow them only on small, slow streets. */
function zebraProblem({ road, s }: { road: Road; s: number }, junctions: readonly Junction[]): string | null {
  const { spec, section, tags, pavement } = road;
  if (spec.profile !== 'city' || road.speed > 50) return 'only allowed in towns, up to 50 km/h';
  if (pavement === 0) return 'the road needs pavements on both sides';
  if (section.lanes.filter((lane) => lane.direction === 1).length > 1) return 'only one lane per direction is allowed';
  if (tags.includes('tram') || tags.includes('tram_separate') || tags.includes('bus_lane')) return 'not allowed across tram tracks or bus lanes';
  const nearSignals = junctions.some(({ arms }) =>
    arms.some((arm) => arm.road === road.id && arm.control === 'signals' && Math.abs(arm.s - s) < arm.clear + ZEBRA_FROM_SIGNALS));
  return nearSignals ? 'too close to traffic lights' : null;
}

/** Finds things that load fine but would play badly. */
function checkLayout(map: GameMap, crossings: readonly MarkingObject[], { props, roofs }: Catalog, region?: string): string[] {
  const problems: string[] = [];
  for (const junction of map.junctions) {
    const autobahn = junction.arms.find((arm) => map.roads.find((road) => road.id === arm.road)?.spec.profile === 'autobahn');
    if (autobahn && !junction.arms.every((arm) => arm.control === 'through')) {
      const others = junction.roads.filter((id) => id !== autobahn.road).join(', ');
      problems.push(`Road ${others} crosses Autobahn ${autobahn.road}: only one-way ramps may join an Autobahn`);
    }
  }
  for (const { kind, x, y } of crossings) {
    const spot = kind === 'zebra' ? nearestRoad(map.roads, x, y) : null;
    const reason = spot && zebraProblem(spot, map.junctions);
    if (reason) problems.push(`Zebra crossing near ${Math.round(x)},${Math.round(y)}: ${reason}`);
  }
  const outside = (p: Point): boolean => p.x < 0 || p.y < 0 || p.x > map.width || p.y > map.height;
  for (const road of map.roads) {
    if (road.points.some(outside)) problems.push(`Road ${road.id} leaves the map`);
  }
  const roads = indexRoads(map.roads);
  const widest = Math.max(0, ...map.roads.map((road) => road.width / 2));
  const bounds = map.buildings.map(({ parts }) => boundsOf(parts.flat()));
  const byPlace = new SpatialGrid<number>(640);
  bounds.forEach((box, index) => byPlace.insert(index, box));
  const propsByPlace = new SpatialGrid<PropPlacement>(320);
  const lost = new Set(map.props.filter(({ raised }) => raised));
  for (const prop of map.props) propsByPlace.insert(prop, { minX: prop.x, minY: prop.y, maxX: prop.x, maxY: prop.y });
  map.buildings.forEach((building, index) => {
    const own = bounds[index];
    const { x, y } = building.picture ?? building.parts[0][0];
    const label = `Building ${index + 1} (${building.style}) near ${Math.round(x)},${Math.round(y)}`;
    const corners = building.parts.flat();
    if (corners.some(outside)) problems.push(`${label} leaves the map`);
    for (const road of roads.near(own.minX, own.minY, own.maxX, own.maxY, widest)) {
      const blocked = segments(road).some(([a, b]) => gapBetween(own, boundsOf([a, b])) < road.width / 2 && (
        corners.some((p) => distanceToSegment(p.x, p.y, a, b) < road.width / 2) ||
        building.parts.some((part) => insidePolygon((a.x + b.x) / 2, (a.y + b.y) / 2, part))));
      if (blocked) problems.push(`${label} stands on road ${road.id}`);
    }
    const regions = roofs.get(building.style)?.regions;
    if (region && regions && !region.split(',').some((one) => regions.includes(one.trim()))) problems.push(`${label} does not suit ${region} (only ${regions.join(', ')})`);
    const near: number[] = [];
    byPlace.query(own.minX - NEIGHBOUR_DISTANCE, own.minY - NEIGHBOUR_DISTANCE, own.maxX + NEIGHBOUR_DISTANCE, own.maxY + NEIGHBOUR_DISTANCE, (i) => near.push(i));
    for (const i of near.filter((other) => other > index).sort((a, b) => a - b)) {
      const gap = gapBetween(own, bounds[i]);
      if (gap >= NEIGHBOUR_DISTANCE) continue;
      const other = map.buildings[i];
      if (gap === 0 && overlap(building, other)) problems.push(`${label} overlaps ${other.style}`);
      else if (building.picture && building.style === other.style && gap < NEIGHBOUR_DISTANCE) problems.push(`${label} has the same roof as its neighbour`);
    }
    propsByPlace.query(own.minX, own.minY, own.maxX, own.maxY, (prop) => {
    for (const prop of map.props) {
      if (props[prop.kind].roof) continue;
      if (prop.x < own.minX || prop.x > own.maxX || prop.y < own.minY || prop.y > own.maxY) continue;
      if (building.parts.some((part) => insidePolygon(prop.x, prop.y, part))) {
        if (prop.raised) lost.delete(prop);
        else problems.push(`${label} stands on prop "${prop.kind}" at ${Math.round(prop.x)},${Math.round(prop.y)}`);
      }
    });
  });
  for (const { kind, x, y } of lost) problems.push(`Prop "${kind}" at ${Math.round(x)},${Math.round(y)} is raised but there is no roof below it`);
  const roadSurfaces = new Set(map.roads.map((road) => road.surface));
  for (const { kind, x, y } of map.props) {
    const spot = props[kind].fixed && roadSurfaces.has(map.surfaces.at(x, y)) ? nearestRoad(map.roads, x, y) : null;
    if (!spot || Math.abs(spot.offset) > spot.road.section.half + openingAt(spot.road, spot.s)) continue;
    if (map.surfaces.at(x, y) === spot.road.surface) problems.push(`Prop "${kind}" at ${Math.round(x)},${Math.round(y)} stands on road ${spot.road.id}`);
  }
  for (const spawn of [map.playerSpawn, ...map.vehicleSpawns]) {
    if (outside(spawn)) problems.push(`Spawn at ${spawn.x},${spawn.y} is outside the map`);
    if (map.buildings.some(({ parts }) => parts.some((part) => insidePolygon(spawn.x, spawn.y, part)))) {
      problems.push(`Spawn at ${spawn.x},${spawn.y} is inside a building`);
    }
  }
  return problems;
}

/** Whether solid parts of two buildings share ground. */
function overlap(a: Building, b: Building): boolean {
  const solids = ({ parts }: Building): Polygon[] => parts.flatMap(convexParts).map(createPolygon);
  const others = solids(b);
  return solids(a).some((solid) => others.some((other) => collide(solid, other)));
}

/** Distance between two bounding boxes, 0 where they touch. */
function gapBetween(a: Bounds, b: Bounds): number {
  return Math.hypot(Math.max(a.minX - b.maxX, b.minX - a.maxX, 0), Math.max(a.minY - b.maxY, b.minY - a.maxY, 0));
}

function buildColliders(
  width: number, height: number, buildings: Building[], barriers: Barrier[], props: PropPlacement[], catalog: Catalog,
): Polygon[] {
  const colliders: Polygon[] = [];
  const box = (x0: number, y0: number, x1: number, y1: number): void => {
    colliders.push(createPolygon([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]));
  };
  // Thick walls just outside the edge keep everyone on the map.
  const edge = 500;
  box(-edge, -edge, width + edge, 0);
  box(-edge, height, width + edge, height + edge);
  box(-edge, 0, 0, height);
  box(width, 0, width + edge, height);
  for (const { parts } of buildings) {
    for (const part of parts.flatMap((points) => convexParts(points))) colliders.push(createPolygon(part));
  }
  for (const { kind, points, level } of barriers) {
    if (OVERHEAD.includes(kind)) continue;
    for (const part of thickLine(points, BARRIER_THICKNESS)) colliders.push(level ? { ...createPolygon(part), level } : createPolygon(part));
  }
  for (const { kind, x, y, raised } of props) {
    const spec = catalog.props[kind];
    if (spec.fixed && !spec.roof) box(x - spec.length / 2, y - spec.width / 2, x + spec.length / 2, y + spec.width / 2);
  }
  return colliders;
}

export interface MapResult {
  /** Null when the file is too broken to build a map from. */
  map: GameMap | null;
  problems: string[];
}

function isTiledMap(value: unknown): value is TiledMap {
  const candidate = value as Partial<TiledMap> | null;
  return (
    typeof candidate === 'object' && candidate !== null && Array.isArray(candidate.layers) &&
    [candidate.width, candidate.height, candidate.tilewidth, candidate.tileheight].every(
      (n) => typeof n === 'number' && n > 0,
    )
  );
}

export function readMap(id: string, info: MapInfo, source: unknown, catalog: Catalog): MapResult {
  if (!isTiledMap(source)) return { map: null, problems: ['Not a Tiled JSON map (.tmj)'] };
  const reader = new MapReader(source, catalog);
  const { problems } = reader;
  if (typeof info.name !== 'string' || info.name === '') problems.push('map.json: "name" is missing');
  if (!(info.baseSurface in catalog.surfaces)) problems.push(`map.json: unknown baseSurface "${info.baseSurface}"`);
  for (const layer of source.layers) {
    if (!(LAYERS as readonly string[]).includes(layer.name)) {
      problems.push(`Unknown layer "${layer.name}" (valid: ${LAYERS.join(', ')})`);
    }
  }

  const width = source.width * source.tilewidth;
  const height = source.height * source.tileheight;
  const areas = reader.areas();
  const { roads, ramps } = reader.roads();
  // Lesser roads first, so that greater ones win where they meet.
  roads.sort((a, b) => a.spec.rank - b.spec.rank || a.width - b.width);
  const markings = reader.markings();
  const buildings = reader.buildings();
  const barriers = reader.barriers();
  const props = reader.props();
  const { player, vehicles } = reader.spawns();
  if (!player) return { map: null, problems };

  const surfaces = new SurfaceGrid(width, height, info.baseSurface);
  for (const { points, surface } of areas) surfaces.paintPolygon(points, surface);
  const mountains: Mountain[] = reader.mountains().map((points) => ({ points, tunnels: findTunnels(points, roads, problems) }));
  for (const { points } of mountains) surfaces.paintPolygon(points, ROCK);
  const byId = new Map(roads.map((road) => [road.id, road]));
  const { junctions, bridges } = buildJunctions(roads, markings, problems);
  for (const road of roads) {
    if (road.spec.centre !== 'median') continue;
    for (const { points, inside } of splitLine(road.path.line(0, road.path.length, 0), bridges.filter(({ over, under }) => over === road || under === road))) {
      barriers.push({ kind: 'rail', points, ...(inside && { level: inside.over === road ? 1 : -1 }) });
    }
  }
  planTurnLanes(junctions, byId, catalog.markings);
  for (const road of roads) road.ends = roadEnds(road, junctions, byId);
  const corners = junctions.flatMap((junction) => roundJunction(junction, byId));
  const layout = new Layout({ roads, junctions, ramps, objects: markings, corners }, catalog.markings);
  const bays = layout.bays();
  props.push(...planSigns(layout, buildings, props));
  const ground = planGround({ roads, corners, bays, ramps, bridges, layout });
  for (const { surface, polygons } of ground) for (const polygon of polygons) surfaces.paintPolygon(polygon, surface);

  const map: GameMap = {
    id,
    name: info.name,
    width,
    height,
    baseSurface: info.baseSurface,
    areas,
    roads,
    junctions,
    ramps,
    bridges,
    mountains,
    bays,
    ground,
    buildings,
    barriers,
    props,
    playerSpawn: player,
    vehicleSpawns: vehicles,
    colliders: [...buildColliders(width, height, buildings, barriers, props, catalog), ...bridges.flatMap(bridgeWalls), ...mountains.flatMap(mountainWalls)],
    surfaces,
    markings: planMarkings(layout, bays, bridges),
  };
  problems.push(...checkLayout(map, markings, catalog, info.region));
  return { map, problems };
}
