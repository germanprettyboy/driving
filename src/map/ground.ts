import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Layout, Stretch } from '../markings/layout.ts';
import type { Point } from '../physics/polygon.ts';
import { flareAt, fullStrip } from './flare.ts';
import { APPROACH, PARAPET, spanOf, type Bridge } from './bridges.ts';
import type { Bays, Corner, Ramp, Road, RoadEnd } from './types.ts';

/** One kind of ground, drawn over everything before it. */
export interface GroundShape {
  /** Name in data/surfaces.json. */
  surface: string;
  polygons: Point[][];
}

/** Kerb stones, 15 to 20 cm wide. */
const KERB = 4;
/** Gutter of two rows of setts along the kerb, 30 cm wide. */
const GUTTER = 6;
/** Strip of small setts along the kerb, where lamps and signs stand, and along the houses. */
export const KERB_STRIP = 12;
export const HOUSE_STRIP = 9;
/** Pavements narrower than this have slabs up to the houses. */
const WIDE_PAVEMENT = 60;
/** Share of a track that wheels never touch. */
const RUT_SHARE = 0.25;
/** Kerbs of parking bays swing out over this length. */
const BAY_SWING = 1.5 * M;

export interface GroundInput {
  /** Lesser roads first, so that greater ones win where they meet. */
  roads: readonly Road[];
  corners: readonly Corner[];
  bays: readonly Bays[];
  ramps: readonly Ramp[];
  bridges: readonly Bridge[];
  layout: Layout;
}

function disc({ x, y }: Point, radius: number): Point[] {
  const count = Math.max(16, Math.ceil(radius / 3));
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    return { x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius };
  });
}

/** The whole width of a road, `extra` pixels wider on both sides, with its rounded ends. */
function wholeRoad(road: Road, extra: number, radius: (end: RoadEnd) => number): Point[][] {
  const strips = fullStrip(road, 0, road.path.length, road.section.half + extra);
  return [...strips, ...road.ends.filter((end) => radius(end) > 0).map((end) => disc(end, radius(end)))];
}

/** A band beside the carriageway, from `inner` to `outer` pixels beyond its edge. */
function besideRoad(road: Road, side: 1 | -1, inner: number, outer: number): Point[][] {
  const wide = fullStrip(road, 0, road.path.length, road.section.half + outer);
  const narrow = fullStrip(road, 0, road.path.length, road.section.half + inner);
  // Both strips have the same corners; points 0 and 1 lie on the left, 3 and 2 on the right.
  const [a, b] = side > 0 ? [3, 2] : [0, 1];
  return wide.map((quad, i) => [narrow[i][a], narrow[i][b], quad[b], quad[a]]);
}

/** Outline of a row of parking bays. The kerb swings out at both ends. */
function bayOutline(road: Road, { side, from, to }: Bays, extra: number): Point[] {
  const { half, bay } = road.section;
  const inner = side * (half - 1);
  const outer = side * (half + bay + extra);
  const back = road.path.line(from - extra, to + extra, outer).reverse();
  return [
    road.path.beside(from - BAY_SWING - extra, inner), ...road.path.line(from - BAY_SWING - extra, to + BAY_SWING + extra, inner).slice(1), ...back,
  ];
}

/** A strip along the middle of the road with rounded ends. `inset` makes it smaller all round. */
function island(road: Road, { from, to }: Stretch, inset: number, turnLane: number): Point[] {
  const { medianHalf } = road.section;
  const edge = (s: number, side: 1 | -1): number => {
    const here = flareAt(road, s);
    const isCut = here?.flare.use === 'median' && side === -here.flare.away;
    return side * (medianHalf - (isCut ? turnLane * here.share : 0) - inset);
  };
  const [first, last] = [from + inset, to - inset];
  const length = last - first;
  const places = new Set<number>([first, last]);
  for (let s = first + 10; s < last; s += 10) places.add(s);
  for (let i = 1; i <= 8; i++) {
    const near = Math.min(medianHalf * (1 - Math.cos((i / 8) * (Math.PI / 2))), length / 2);
    places.add(first + near).add(last - near);
  }
  const along = [...places].sort((a, b) => a - b);
  const line = (side: 1 | -1): Point[] => along.map((s) => {
    const radius = (edge(s, 1) - edge(s, -1)) / 2;
    const middle = (edge(s, 1) + edge(s, -1)) / 2;
    // Half circles at both ends.
    const near = Math.min(s - first, last - s);
    const bulge = near >= radius ? radius : Math.sqrt(Math.max(radius ** 2 - (radius - near) ** 2, 0));
    return road.path.beside(s, middle + side * bulge);
  });
  return [...line(1), ...line(-1).reverse()];
}

/** Lays out carriageways, kerbs, pavements, islands and parking bays. Picture and grip both follow from this. */
export function planGround({ roads, corners, bays, ramps, bridges, layout }: GroundInput): GroundShape[] {
  const shapes: GroundShape[] = [];
  const add = (surface: string, polygons: Point[][]): void => {
    if (polygons.length > 0) shapes.push({ surface, polygons });
  };
  const byId = new Map(roads.map((road) => [road.id, road]));
  const paved = roads.filter((road) => road.pavement > 0);
  const kerbed = corners.filter((corner) => corner.kerbed);

  for (const road of paved) add('setts', wholeRoad(road, road.pavement + road.section.bay, (end) => end.paved));
  for (const { pavement } of corners) if (pavement) add('setts', [pavement]);
  for (const road of paved) {
    const back = road.pavement + road.section.bay - (road.pavement >= WIDE_PAVEMENT ? HOUSE_STRIP : 0);
    for (const side of [1, -1] as const) add('pavement', besideRoad(road, side, KERB_STRIP, back));
  }
  for (const { shape, joint } of kerbed) {
    if (joint) add('pavement', [joint.slabs]);
    add('setts', [shape(-KERB_STRIP)]);
  }
  for (const row of bays) add('setts', [bayOutline(byId.get(row.road) as Road, row, KERB_STRIP)]);

  for (const road of paved) add('kerb', wholeRoad(road, KERB, (end) => Math.min(end.half + KERB, end.paved)));
  for (const corner of kerbed) add('kerb', [corner.shape(-KERB)]);
  for (const row of bays) add('kerb', [bayOutline(byId.get(row.road) as Road, row, KERB)]);
  for (const row of bays) add('setts', [bayOutline(byId.get(row.road) as Road, row, 0)]);
  for (const road of paved) add('gutter', wholeRoad(road, 0, (end) => end.half));
  for (const corner of kerbed) add('gutter', [corner.shape(0)]);

  for (const road of roads) {
    const inset = road.pavement > 0 ? GUTTER : 0;
    add(road.surface, wholeRoad(road, -inset, (end) => end.half - inset));
    for (const corner of corners) if (corner.owner === road.id) add(corner.surface, [corner.shape(corner.kerbed ? GUTTER : 0)]);
  }
  for (const { area, road } of ramps) add((byId.get(road) as Road).surface, [area]);

  for (const road of roads) {
    const { medianHalf } = road.section;
    if (medianHalf > 0) {
      const stretches = layout.stretches(road, 'median').filter(({ from, to }) => to - from > medianHalf * 2);
      if (road.spec.profile === 'city') {
        const turnLane = layout.spec.turnLane.width * M;
        add('kerb', stretches.map((stretch) => island(road, stretch, 0, turnLane)));
        add('grass', stretches.map((stretch) => island(road, stretch, KERB, turnLane)));
      } else add('grass', stretches.flatMap(({ from, to }) => road.path.strip(from, to, -medianHalf, medianHalf)));
    }
    if (road.spec.strip) {
      const half = Math.round((road.section.half * 2 * RUT_SHARE) / 2);
      add(road.spec.strip, layout.stretches(road, 'strip').flatMap(({ from, to }) => road.path.strip(from, to, -half, half)));
    }
  }
  for (const bridge of bridges) add('concrete', spanOf(bridge));
  for (const bridge of bridges) layDeck(bridge, add);
  return shapes;
}

/** The road above once more, over everything that passes below it, with its parapets. */
function layDeck({ over, from, to, half }: Bridge, add: (surface: string, polygons: Point[][]) => void): void {
  const { path, section, pavement, surface } = over;
  const band = (inner: number, outer: number): Point[][] => [...path.strip(from, to, inner, outer), ...path.strip(from, to, -outer, -inner)];
  const ends = [from - APPROACH, to + APPROACH];
  for (const side of [1, -1]) {
    const [inner, outer] = [side * (half - PARAPET), side * half].sort((a, b) => a - b);
    add('kerb', path.strip(ends[0], ends[1], inner, outer));
  }
  if (pavement > 0) {
    add('pavement', band(section.half, section.half + pavement));
    add('kerb', band(section.half, section.half + KERB));
    add('gutter', path.strip(from, to, -section.half, section.half));
  }
  const edge = section.half - (pavement > 0 ? GUTTER : 0);
  add(surface, path.strip(from, to, -edge, edge));
  if (section.medianHalf > 0) add('concrete', path.strip(from, to, -section.medianHalf, section.medianHalf));
}
