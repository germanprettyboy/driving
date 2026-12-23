import type { Point } from '../physics/polygon.ts';

/** What public/munich/index.json tells about the packs: names behind the numbers in them, and where the city lies in metres. */
export interface CityIndex {
  tile: number;
  pack: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  surfaces: string[];
  styles: string[];
  arrows: string[];
  roads: string[];
  props: string[];
  /** Numbers of the trees that grow in forests. */
  trees?: number[];
}

/** Closed outlines as x, y, x, y, … in px from the corner of the tile. What lies inside an odd number of them is filled. */
export type Rings = Int32Array[];

export interface GroundPatch {
  surface: string;
  level: -1 | 0 | 1;
  /** Has a kerb and a gutter along its edge. */
  kerbed: boolean;
  rings: Rings;
  bounds: Box;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** A line of paint, a fence, a rail. */
export interface Stroke {
  style: string;
  level: -1 | 0 | 1;
  points: Int32Array;
  bounds: Box;
}

export interface Symbol {
  kind: string;
  level: number;
  x: number;
  y: number;
  angle: number;
}

export const ROOF = { flat: 0, pitched: 1, green: 2, industry: 3, glass: 4, church: 5, shed: 6, canopy: 7 } as const;

export interface House {
  kind: number;
  /** In metres. */
  height: number;
  /** Colour of the roof as 0xRRGGBB, or -1 if nobody knows. */
  tone: number;
  /** Random number that belongs to the house, 0 to 1. */
  roll: number;
  /** Whether it touches this tile itself, not only with its shadow. */
  own: boolean;
  rings: Rings;
  /** For every edge of the first ring: 1 where the roof does not slope down to it, at gables and party walls. */
  gables: number[];
  bounds: Box;
}

export interface TileProp {
  /** Number in `CityIndex.props`. */
  kind: number;
  /** Stands on a roof. */
  raised: boolean;
  x: number;
  y: number;
  angle: number;
}

/** A piece of road between two nodes, as traffic sees it. Lengths in px, the line in px of the world. */
export interface LaneEdge {
  id: number;
  a: number;
  b: number;
  kind: string;
  oneway: boolean;
  level: number;
  /** Lanes per direction. */
  lanes: number;
  laneWidth: number;
  half: number;
  parking: boolean;
  /** km/h. */
  speed: number;
  /** At both ends, see `CONTROL`. */
  control: [number, number];
  /** Where to stop, measured from each end, and where the junction itself begins. */
  stop: [number, number];
  clear: [number, number];
  /** Traffic lights that belong together, -1 for none, and which of the two phases they give green in. */
  group: [number, number];
  phase: [number, number];
  points: Point[];
}

export const CONTROL = { none: 0, signals: 1, giveWay: 2, priority: 3, stop: 4, rightFirst: 5, inner: 6 } as const;

export interface Track {
  id: number;
  a: number;
  b: number;
  /** 1 runs along the line, -1 against it, 0 both ways. */
  heading: number;
  level: number;
  /** Where trams stop, measured along the line. */
  stops: number[];
  points: Point[];
}

/** A way below a deck or through a tunnel, for those who look at the ground from above. */
export interface Underpass {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  length: number;
  half: number;
}

export interface Tile {
  /** Column and row of the tile in the city. */
  column: number;
  row: number;
  ground: GroundPatch[];
  strokes: Stroke[];
  symbols: Symbol[];
  houses: House[];
  props: TileProp[];
  cars: { x: number; y: number; angle: number }[];
  /** Bridges, the ways onto them, tunnels, the ways into them. */
  decks: Rings;
  ups: Rings;
  tubes: Rings;
  downs: Rings;
  woods: Rings;
  edges: LaneEdge[];
  tracks: Track[];
  underpasses: Underpass[];
}

export class Reader {
  private at = 0;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  number(): number {
    let [value, factor] = [0, 1];
    for (;;) {
      const byte = this.bytes[this.at++];
      value += (byte & 127) * factor;
      if (byte < 128) break;
      factor *= 128;
    }
    return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
  }

  line(): Int32Array {
    const count = this.number();
    const points = new Int32Array(count * 2);
    let [x, y] = [0, 0];
    for (let i = 0; i < count; i++) {
      points[i * 2] = x += this.number();
      points[i * 2 + 1] = y += this.number();
    }
    return points;
  }

  list<T>(read: () => T): T[] {
    return Array.from({ length: this.number() }, read);
  }

  rings(): Rings {
    return this.list(() => this.line());
  }

  points(left: number, top: number): Point[] {
    const line = this.line();
    return Array.from({ length: line.length / 2 }, (_, i) => ({ x: line[i * 2] + left, y: line[i * 2 + 1] + top }));
  }
}

export function boundsOfRings(rings: readonly Int32Array[]): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      box.minX = Math.min(box.minX, ring[i]);
      box.maxX = Math.max(box.maxX, ring[i]);
      box.minY = Math.min(box.minY, ring[i + 1]);
      box.maxY = Math.max(box.maxY, ring[i + 1]);
    }
  }
  return box;
}

const TURN = (Math.PI * 2) / 256;

/** Reads the tiles of an unzipped pack. `column` and `row` count tiles of the whole city from its corner, `size` is the edge of a tile in px. */
export function readPack(data: Uint8Array, index: CityIndex, column: number, row: number, size: number): Tile[] {
  const across = index.pack / index.tile;
  return Array.from({ length: across * across }, (_, k) => readFromPack(data, index, column + (k % across), row + Math.floor(k / across), size));
}

/** Reads a single tile of an unzipped pack. */
export function readFromPack(data: Uint8Array, index: CityIndex, column: number, row: number, size: number): Tile {
  const across = index.pack / index.tile;
  const lengths = new DataView(data.buffer, data.byteOffset, across * across * 4);
  const place = (row % across) * across + (column % across);
  let start = across * across * 4;
  for (let k = 0; k < place; k++) start += lengths.getUint32(k * 4, true);
  return readTile(data.subarray(start, start + lengths.getUint32(place * 4, true)), index, column, row, size);
}

function readTile(bytes: Uint8Array, index: CityIndex, column: number, row: number, size: number): Tile {
  const from = new Reader(bytes);
  const [left, top] = [column * size, row * size];
  const flag = (): boolean => from.number() === 1;
  const pair = (): [number, number] => [from.number(), from.number()];
  const ground = from.list((): GroundPatch => {
    const [surface, level, kerbed] = [index.surfaces[from.number()], from.number() as 0, flag()];
    const rings = from.rings();
    return { surface, level, kerbed, rings, bounds: boundsOfRings(rings) };
  });
  const strokes = from.list((): Stroke => {
    const [style, level, points] = [index.styles[from.number()], from.number() as 0, from.line()];
    return { style, level, points, bounds: boundsOfRings([points]) };
  });
  const symbols = from.list((): Symbol => ({ kind: index.arrows[from.number()], level: from.number(), x: from.number(), y: from.number(), angle: from.number() * TURN }));
  const houses = from.list((): House => {
    const [kind, height, tone, roll, own] = [from.number(), from.number() / 10, from.number() - 1, from.number() / 65536, flag()];
    const rings = from.rings();
    return { kind, height, tone, roll, own, rings, gables: from.list(() => from.number()), bounds: boundsOfRings(rings) };
  });
  const props = from.list((): TileProp => {
    const code = from.number();
    return { kind: code >> 1, raised: code % 2 === 1, x: from.number(), y: from.number(), angle: from.number() * TURN };
  });
  const cars = from.list(() => ({ x: from.number(), y: from.number(), angle: from.number() * TURN }));
  const [decks, ups, tubes, downs, woods] = [from.rings(), from.rings(), from.rings(), from.rings(), from.rings()];
  const edges = from.list((): LaneEdge => ({
    id: from.number(), a: from.number(), b: from.number(), kind: index.roads[from.number()], oneway: flag(), level: from.number(), lanes: from.number(), laneWidth: from.number(),
    half: from.number(), parking: flag(), speed: from.number(), control: pair(), stop: pair(), clear: pair(), group: pair().map((group) => group - 1) as [number, number], phase: pair(),
    points: from.points(left, top),
  }));
  const tracks = from.list((): Track => ({
    id: from.number(), a: from.number(), b: from.number(), heading: from.number(), level: from.number(), stops: from.list(() => from.number()), points: from.points(left, top),
  }));
  const underpasses = from.list((): Underpass => ({
    ax: from.number() + left, ay: from.number() + top, bx: from.number() + left, by: from.number() + top, length: from.number(), half: from.number(),
  }));
  return { column, row, ground, strokes, symbols, houses, props, cars, decks, ups, tubes, downs, woods, edges, tracks, underpasses };
}
