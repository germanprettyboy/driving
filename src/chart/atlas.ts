import { brightness, readHeights } from '../city/hills.ts';
import { Reader } from '../city/tile.ts';
import type { Point } from '../physics/polygon.ts';

/** Shapes of the whole area in map.bin, from below to above. */
export const LAYERS = ['town', 'works', 'field', 'wheat', 'crop', 'meadow', 'park', 'garden', 'sport', 'graves', 'sand', 'plaza', 'forest', 'water', 'block', 'hall',
  'track', 'minor', 'street', 'collector', 'main', 'trunk', 'motorway', 'rail', 'tram', 'stream'] as const;
export type Layer = (typeof LAYERS)[number];

/** Name, rank from 1 for a city to 4 for a quarter, place in px of the world. */
export type Label = [name: string, rank: number, x: number, y: number];
/** Place in px of the world and direction of the traffic. */
export type Start = [x: number, y: number, angle: number];

export interface Gazetteer {
  /** Metres per step in map.bin. */
  unit: number;
  layers: string[];
  labels: Label[];
  starts: Start[];
}

/** Points in steps of `Gazetteer.unit` from the corner of the area. */
export interface Feature {
  rings: Int32Array[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** How bright the land is at even steps, so that hills show. */
export interface Relief {
  columns: number;
  rows: number;
  /** Metres between two places, the first of which lies half as far from the corner of the area. */
  cell: number;
  light: Float32Array;
}

export interface Atlas {
  layers: Feature[][];
  relief: Relief;
}

/** Metres per step of the heights in map.bin, and how much stronger than in the game hills show from afar. */
const STEP = 0.5;
const CONTRAST = 1.7;

/** Slopes from heights, those at the edge of the area as beside it. */
function readRelief(from: Reader): Relief {
  const [columns, rows, cell] = [from.number(), from.number(), from.number()];
  const heights = readHeights(() => from.number(), columns, rows);
  const light = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const [x, y] = [Math.min(Math.max(column, 1), columns - 2), Math.min(Math.max(row, 1), rows - 2)];
      const at = y * columns + x;
      const rise = (one: number, other: number): number => ((heights[other] - heights[one]) * STEP) / (2 * cell);
      light[row * columns + column] = brightness(rise(at - 1, at + 1), rise(at - columns, at + columns), CONTRAST);
    }
  }
  return { columns, rows, cell, light };
}

export function readAtlas(bytes: Uint8Array): Atlas {
  const from = new Reader(bytes);
  const layers = from.list(() => from.list((): Feature => {
    const rings = from.rings();
    const feature: Feature = { rings, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    // Holes lie inside the first ring.
    const [ring] = rings;
    for (let i = 0; i < ring.length; i += 2) {
      feature.minX = Math.min(feature.minX, ring[i]);
      feature.maxX = Math.max(feature.maxX, ring[i]);
      feature.minY = Math.min(feature.minY, ring[i + 1]);
      feature.maxY = Math.max(feature.maxY, ring[i + 1]);
    }
    return feature;
  }));
  return { layers, relief: readRelief(from) };
}

/** A picture of a square piece of the map. */
export interface Piece {
  /** Metres per pixel. */
  scale: number;
  column: number;
  row: number;
}

/** Sizes of pixels in metres that pieces are drawn in. The close ones show every house and tree. */
export const SCALES = [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64] as const;
export const isClose = (scale: number): boolean => scale <= 1;
/** Edge of a piece in metres. */
export const spanOf = (scale: number): number => (scale <= 0.25 ? 250 : isClose(scale) ? 500 : scale * 512);

/** The scale that suits a screen with so many metres per pixel. */
export function scaleFor(metres: number): number {
  return SCALES.findLast((scale) => scale <= metres * 1.3) ?? SCALES[0];
}

/** Pieces that cover a rectangle in metres, those in the middle first. */
export function piecesIn(scale: number, minX: number, minY: number, maxX: number, maxY: number, width: number, height: number): Piece[] {
  const span = spanOf(scale);
  const found: (Piece & { off: number })[] = [];
  const centre: Point = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  for (let row = Math.floor(Math.max(minY, 0) / span); row * span < Math.min(maxY, height); row++) {
    for (let column = Math.floor(Math.max(minX, 0) / span); column * span < Math.min(maxX, width); column++) {
      found.push({ scale, column, row, off: Math.hypot((column + 0.5) * span - centre.x, (row + 0.5) * span - centre.y) });
    }
  }
  return found.sort((a, b) => a.off - b.off).map(({ column, row }) => ({ scale, column, row }));
}
