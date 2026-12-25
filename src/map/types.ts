import type { RoofSpec } from './roofs.ts';
import type { MarkingPlan } from '../markings/plan.ts';
import type { MarkingSpec } from '../markings/spec.ts';
import type { Point, Polygon } from '../physics/polygon.ts';
import type { City } from '../city/city.ts';
import type { Bridge } from './bridges.ts';
import type { CrossSection } from './cross-section.ts';
import type { Flare } from './flare.ts';
import type { Mountain } from './mountains.ts';
import type { GroundShape } from './ground.ts';
import type { RoadPath } from './road-path.ts';
import type { SurfaceGrid } from './surface-grid.ts';

/** Ground types from data/surfaces.json. */
export interface SurfaceSpec {
  texture: string;
  grip: number;
  /** Resistance of soft ground as share of the weight. */
  soft: number;
  /** How much it shakes a car, 0 to 1. */
  rough: number;
  dust: string | null;
  /** Rises above everything: nobody drives on it or sees across. */
  solid?: boolean;
}

export const ROAD_TAGS = [
  'bus_lane', 'cycle_lane', 'parking', 'tram', 'tram_separate', 'blind_bend', 'construction',
] as const;
export type RoadTag = (typeof ROAD_TAGS)[number];

/** Which set of dash lengths, line widths and distances a road uses. */
export type MarkingProfile = 'city' | 'rural' | 'autobahn';

/** Road classes from data/roads.json. Lengths in pixels, `lanes` counts one direction. */
export interface RoadSpec {
  surface: string;
  profile: MarkingProfile;
  /** Higher ranks have right of way. Rank 0 carries no markings and interrupts none. */
  rank: number;
  /** Speed limit in km/h. */
  speed: number;
  lanes: number;
  laneWidth: number;
  /** One lane for both directions. */
  shared?: boolean;
  pavement: number;
  /** Between the inner edge line and the median. */
  margin: number;
  /** Hard shoulder outside the outer edge line. */
  shoulder: number;
  /** Width of the strip between the directions. */
  median: number;
  /** Radius of bends in the road itself. */
  corner: number;
  /** Radius of the kerb where this road meets another one. */
  kerbRadius: number;
  centre: 'none' | 'dashed' | 'double' | 'median';
  laneLines: boolean;
  edgeLines: boolean;
  wear: 'crisp' | 'light' | 'heavy';
  /** Surface of the strip between the wheel ruts of a track. */
  strip?: string;
}

/** Things standing around, from data/props.json. */
export interface PropSpec {
  sprite: string;
  length: number;
  width: number;
  mass: number;
  /** Impact speed that knocks it over. */
  anchor?: number;
  /** Never moves. */
  fixed?: boolean;
  /** Lies on the ground: cars drive over it. */
  flat?: boolean;
  /** Stands on a roof, out of reach. */
  roof?: boolean;
  /** Sprite drawn above everything, such as a tree crown. */
  canopy?: string;
}

/** Everything a map may refer to by name. */
export interface Catalog {
  surfaces: Record<string, SurfaceSpec>;
  roads: Record<string, RoadSpec>;
  props: Record<string, PropSpec>;
  vehicles: ReadonlySet<string>;
  roofs: ReadonlyMap<string, RoofSpec>;
  markings: MarkingSpec;
}

/** Contents of maps/<id>/map.json. */
export interface MapInfo {
  name: string;
  baseSurface: string;
  /** Kinds of place, such as munich, separated by commas. Only roofs that suit one of them may be used. */
  region?: string;
}

export interface Area {
  surface: string;
  points: Point[];
}

/** Rounded end of a road. */
export interface RoadEnd extends Point {
  /** Radius of the carriageway. */
  half: number;
  /** Radius including the pavement. */
  paved: number;
}

export interface Road {
  id: number;
  kind: string;
  spec: RoadSpec;
  /** Centre line with rounded corners. */
  points: Point[];
  closed: boolean;
  ends: RoadEnd[];
  /** The same line, measured by arc length. */
  path: RoadPath;
  section: CrossSection;
  /** Room for left-turn lanes in front of junctions. */
  flares: Flare[];
  surface: string;
  lanes: number;
  laneWidth: number;
  oneway: boolean;
  /** Speed limit in km/h. */
  speed: number;
  tags: RoadTag[];
  /** Width between the pavements, parking bays included. */
  width: number;
  pavement: number;
  /** Leads over every Autobahn that it crosses. An Autobahn with it leads over all roads. */
  bridge: boolean;
  /** False switches off everything painted on this road. */
  markings: boolean;
}

/**
 * How traffic on an arm meets the junction. `none` is right before left, `minor` means that only
 * unmarked tracks join here, `through` that one road simply turns into the next.
 */
export type Control = 'signals' | 'stop' | 'give_way' | 'priority' | 'none' | 'minor' | 'through';

/** One road leaving a junction. */
export interface Arm {
  road: number;
  /** Where on the road the junction lies. */
  s: number;
  /** Direction along the road that leads away from the junction. */
  direction: 1 | -1;
  /** Distance from `s` to the edge of the junction. */
  clear: number;
  /** Angle at which the arm leaves. */
  heading: number;
  control: Control;
  /** Traffic lights may be switched off; then the signs count, and these arms have priority. */
  main: boolean;
  /** Pedestrians cross here between two dashed lines, together with the traffic lights. */
  crossing: boolean;
  /** Rounded kerbs beside the arm: where the centre of the arc lies along the road. */
  corners: { side: 1 | -1; s: number; radius: number }[];
}

/** Rounded kerb between two arms of a junction. */
export interface Corner {
  /** The lesser of the two roads. Its surface fills the corner. */
  owner: number;
  surface: string;
  kerbed: boolean;
  /** Ground between the edges of both roads and the arc, `inset` pixels away from the kerb. */
  shape: (inset: number) => Point[];
  /** Line along the curve, `inset` pixels away from the kerb. */
  curve: (inset: number) => Point[];
  roads: readonly [number, number];
  /** Rounds the back of the pavement as well. */
  pavement: Point[] | null;
  /** Only where a road goes on with another width: the slabs of its pavement, and the piece of road it covers. */
  joint?: { slabs: Point[]; road: number; side: 1 | -1; from: number; to: number };
}

export interface Junction {
  x: number;
  y: number;
  roads: number[];
  arms: Arm[];
}

/** A one-way road that leaves or joins an Autobahn beside its lanes. */
export interface Ramp {
  kind: 'exit' | 'entry';
  road: number;
  main: number;
  /** Carriageway of the main road: 1 drives along its line. */
  side: 1 | -1;
  /** Where on the main road the ramp road starts or ends. */
  s: number;
  /** Asphalt of the extra lane. */
  area: Point[];
}

/** Parking bays beside a road, cut into its pavement. */
export interface Bays {
  road: number;
  side: 1 | -1;
  from: number;
  to: number;
  /** Number of cars. */
  count: number;
}

/** Hand-placed marking from the `markings` layer. */
export interface MarkingObject {
  id: number;
  kind: string;
  x: number;
  y: number;
  angle: number;
  points: Point[];
  /** Property `value`, such as the number of a speed limit. */
  value: number;
  /** Property `length` in metres, 0 when missing. */
  length: number;
}

export interface Building {
  /** Name of a finished roof, or of a pattern for roofs that are drawn: flat, tiles, gravel. */
  style: string;
  height: number;
  /** Solid ground plan. Drawn buildings have one part of any shape, finished roofs one or more rectangles. */
  parts: Point[][];
  /** Where the picture of a finished roof lies; null for drawn roofs. */
  picture: { x: number; y: number; turned: boolean; mirrored: boolean } | null;
}

export interface Barrier {
  /** A `cable` or `beam` hangs above the road and stops nobody. */
  kind: string;
  points: Point[];
  /** On a bridge (1) or below one (-1, out of sight): in the way only there. */
  level?: 1 | -1;
}

export interface PropPlacement {
  kind: string;
  x: number;
  y: number;
  angle: number;
  /** Stands on a roof, where nobody can hit it. */
  raised?: true;
}

export interface Spawn {
  vehicle: string;
  x: number;
  y: number;
  angle: number;
}

export interface GameMap {
  id: string;
  name: string;
  width: number;
  height: number;
  baseSurface: string;
  areas: Area[];
  roads: Road[];
  junctions: Junction[];
  ramps: Ramp[];
  bridges: Bridge[];
  mountains: Mountain[];
  bays: Bays[];
  /** All roads and pavements, from the bottom up. */
  ground: GroundShape[];
  buildings: Building[];
  barriers: Barrier[];
  props: PropPlacement[];
  playerSpawn: Spawn;
  vehicleSpawns: Spawn[];
  /** Fixed convex shapes that stop vehicles. */
  colliders: Polygon[];
  surfaces: Pick<SurfaceGrid, 'at'>;
  markings: MarkingPlan;
  /** Only where the map is a city that loads piece by piece while one drives. Then most lists above stay empty. */
  city?: City;
}
