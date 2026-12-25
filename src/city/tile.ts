import type { Point } from '../physics/polygon.ts';
import { readHeights } from './hills.ts';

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
  /** For each kind of tree, see `TREE`, the things that look like it: their number and the width of their crown in dm. */
  trees: [number, number][][];
  /** Colours of the roofs as 0xRRGGBB. */
  palette: number[];
  /** Measured colours of the kinds of ground, red, green and blue. */
  grounds: Readonly<Record<string, readonly [number, number, number]>>;
}

/** Closed outlines as x, y, x, y, … in px from the corner of the tile. What lies inside an odd number of them is filled. */
export type Rings = Int32Array[];

export interface GroundPatch {
  surface: string;
  level: -1 | 0 | 1;
  /** Has a kerb and a gutter along its edge. */
  kerbed: boolean;
  /** Belongs to a street. Where two of them meet, neither has a kerb. */
  street: boolean;
  /** The kerb of a street stops where it leads in here: a street without a kerb, or a way for buses and trams. */
  open: boolean;
  /** How its measured colour differs from the usual one of its surface, see `toneOf`, and which way its rows run, see `wayOf`; 0 where nobody measured. */
  tone: number;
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

/** What a house is, and what a face of its roof is made of. tools/munich/houses.py has the same lists. */
export const HOUSE = { home: 0, office: 1, hall: 2, shed: 3, church: 4, glasshouse: 5, canopy: 6, garage: 7 } as const;
export const COVER = { gravel: 0, tiles: 1, seam: 2, sheet: 3, green: 4, glass: 5, felt: 6 } as const;

/** A plane piece of a roof. */
export interface RoofFace {
  cover: number;
  /** Colour in the sun as 0xRRGGBB. */
  colour: number;
  /** Outlines as numbers of corners of the house. */
  rings: number[][];
}

export interface House {
  kind: number;
  /** In metres, from the ground to the highest point. */
  height: number;
  storeys: number;
  /** Whether it touches this tile itself, not only with its shadow. */
  own: boolean;
  /** Corners of the roof: x and y in px of the tile, height above the ground in decimetres. */
  corners: Int32Array;
  /** The walls. Empty for roofs on pillars. */
  rings: Rings;
  faces: RoofFace[];
  bounds: Box;
}

/** A tree that stands alone, as the survey from the air saw it. */
export interface TileTree {
  x: number;
  y: number;
  /** Width of the crown in px and height in m. */
  crown: number;
  height: number;
  /** See `TREE`. */
  kind: number;
}

export const TREE = { broad: 0, conifer: 1, light: 2, red: 3, bush: 4 } as const;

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
  /** Leads from one road onto another. */
  link: boolean;
  roundabout: boolean;
  /** Inside a town, where other speeds and other people are to be expected. */
  town: boolean;
  parking: boolean;
  /** Whether it leads nowhere, along the line and against it: whoever drives in there can only turn around. */
  blind: [boolean, boolean];
  /** Whether only buses may drive there. */
  busway: boolean;
  level: number;
  /** Lanes along the line and against it. */
  lanes: [number, number];
  laneWidth: number;
  /** Half the width of the asphalt, where its middle lies beside the line, and where the two directions meet; positive to the right. */
  half: number;
  off: number;
  middle: number;
  /** Where each lane leads, along the line and against it, from left to right as its drivers see it: 1 left, 2 straight on, 4 right, 8 and 16 merge to the left or right. Empty if nothing is painted. */
  turns: [number[], number[]];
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
  /** Of the ground at even steps from its beginning to its end, see `riseAt`. */
  heights: number[];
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
  trees: TileTree[];
  props: TileProp[];
  cars: { x: number; y: number; angle: number }[];
  /** Bridges, the ways onto them, tunnels, the ways into them. */
  decks: Rings;
  ups: Rings;
  tubes: Rings;
  downs: Rings;
  woods: Rings;
  scrub: Rings;
  /** Share of conifers in its forests. */
  needles: number;
  edges: LaneEdge[];
  tracks: Track[];
  underpasses: Underpass[];
  /** Heights of the ground, see `Hills`. */
  heights: Int16Array;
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

  /** Numbers of which each is written as the difference to the one before. */
  steps(): number[] {
    let value = 0;
    return this.list(() => (value += this.number()));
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

/** Factors for red, green and blue that `GroundPatch.tone` stands for. */
export function toneOf(tone: number): [number, number, number] | null {
  if (tone === 0) return null;
  const part = (shift: number): number => 0.5 + (((tone - 1) >> shift) & 31) / 31;
  return [part(0), part(5), part(10)];
}

/** Which of eight directions the rows of a field have. */
export function wayOf(tone: number): number {
  return tone === 0 ? 0 : (tone - 1) >> 15;
}

function readTile(bytes: Uint8Array, index: CityIndex, column: number, row: number, size: number): Tile {
  const from = new Reader(bytes);
  const [left, top] = [column * size, row * size];
  const pair = (): [number, number] => [from.number(), from.number()];
  const ground = from.list((): GroundPatch => {
    const [surface, level, edge, tone] = [index.surfaces[from.number()], from.number() as 0, from.number(), from.number()];
    const rings = from.rings();
    return { surface, level, kerbed: (edge & 1) > 0, street: (edge & 2) > 0, open: (edge & 4) > 0, tone, rings, bounds: boundsOfRings(rings) };
  });
  const strokes = from.list((): Stroke => {
    const [style, level, points] = [index.styles[from.number()], from.number() as 0, from.line()];
    return { style, level, points, bounds: boundsOfRings([points]) };
  });
  const symbols = from.list((): Symbol => ({ kind: index.arrows[from.number()], level: from.number(), x: from.number(), y: from.number(), angle: from.number() * TURN }));
  const houses = from.list(() => readHouse(from, index.palette));
  let [treeX, treeY] = [0, 0];
  const trees = from.list((): TileTree => {
    treeX += from.number();
    treeY += from.number();
    const code = from.number();
    const kind = code >> 10;
    // Decimetres and steps of half a metre, those of bushes finer, become px.
    return { x: treeX * 2, y: treeY * 2, crown: kind === TREE.bush ? (0.6 + (code & 31) / 10) * 20 : (2 + (code & 31) / 2) * 20, height: ((code >> 5) & 31) * 1.5, kind };
  });
  const props = from.list((): TileProp => {
    const code = from.number();
    return { kind: code >> 1, raised: code % 2 === 1, x: from.number(), y: from.number(), angle: from.number() * TURN };
  });
  const cars = from.list(() => ({ x: from.number(), y: from.number(), angle: from.number() * TURN }));
  const [decks, ups, tubes, downs, woods, scrub] = [from.rings(), from.rings(), from.rings(), from.rings(), from.rings(), from.rings()];
  const needles = from.number() / 10;
  const heights = readHeights(() => from.number());
  const edges = from.list((): LaneEdge => {
    const [id, a, b, kind, flags, level] = [from.number(), from.number(), from.number(), index.roads[from.number()], from.number(), from.number()];
    return {
      id, a, b, kind, level, oneway: (flags & 1) > 0, link: (flags & 2) > 0, roundabout: (flags & 4) > 0, parking: (flags & 8) > 0, town: (flags & 16) > 0, blind: [(flags & 32) > 0, (flags & 64) > 0], busway: (flags & 128) > 0,
      lanes: pair(), laneWidth: from.number(), half: from.number(), off: from.number(), middle: from.number(), speed: from.number(), control: pair(), stop: pair(), clear: pair(),
      group: pair().map((group) => group - 1) as [number, number], phase: pair(), turns: [from.list(() => from.number()), from.list(() => from.number())], heights: from.steps(), points: from.points(left, top),
    };
  });
  const tracks = from.list((): Track => ({ id: from.number(), a: from.number(), b: from.number(), heading: from.number(), level: from.number(), points: from.points(left, top) }));
  const underpasses = from.list((): Underpass => ({
    ax: from.number() + left, ay: from.number() + top, bx: from.number() + left, by: from.number() + top, length: from.number(), half: from.number(),
  }));
  return { column, row, ground, strokes, symbols, houses, trees, props, cars, decks, ups, tubes, downs, woods, scrub, needles, heights, edges, tracks, underpasses };
}

function readHouse(from: Reader, palette: readonly number[]): House {
  const [kind, height, storeys, own] = [from.number(), from.number() / 10, from.number(), from.number() === 1];
  const corners = new Int32Array(from.number() * 3);
  for (let i = 0; i < corners.length; i++) corners[i] = from.number() + (i > 2 ? corners[i - 3] : 0);
  const rings = from.list(() => {
    const ring = new Int32Array(from.number() * 2);
    for (let i = 0; i < ring.length; i += 2) {
      const corner = from.number();
      ring[i] = corner < 0 ? corners[0] + from.number() : corners[corner * 3];
      ring[i + 1] = corner < 0 ? corners[1] + from.number() : corners[corner * 3 + 1];
    }
    return ring;
  });
  const faces = from.list((): RoofFace => {
    const [what, tint] = [from.number(), from.number() + 96];
    return { cover: what & 7, colour: palette[tint], rings: what >= 8 ? from.list(() => from.steps()) : [from.steps()] };
  });
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (let i = 0; i < corners.length; i += 3) {
    bounds.minX = Math.min(bounds.minX, corners[i]);
    bounds.maxX = Math.max(bounds.maxX, corners[i]);
    bounds.minY = Math.min(bounds.minY, corners[i + 1]);
    bounds.maxY = Math.max(bounds.maxY, corners[i + 1]);
  }
  return { kind, height, storeys, own, corners, rings, faces, bounds };
}
