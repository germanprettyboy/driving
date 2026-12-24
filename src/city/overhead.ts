import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { type Canvas, colour } from './canvas.ts';
import { HEIGHT, SUN } from './shadow.ts';
import type { Rings, Tile } from './tile.ts';

interface Hung {
  /** Half its width in px. */
  half: number;
  colour: number;
  /** Colour of its lit upper edge, for what is thick enough to have one. */
  edge?: number;
  /** Height in m, as far as its shadow goes; 0 for what is too thin to throw one. */
  high: number;
  /** Hangs above houses and trees. */
  above: boolean;
}

/** What hangs above streets and rails, so that everybody passes below: contact wires, what holds them, gantries, power lines and the iron frames of bridges. */
const HUNG: Readonly<Record<string, Hung>> = {
  wire: { half: 0.6, colour: 0x26282d, high: 0, above: false },
  span: { half: 0.6, colour: 0x3b3e45, high: 0, above: false },
  beam: { half: 7, colour: 0x8b9298, edge: 0xc9cfd3, high: 6.5, above: true },
  cable: { half: 0.6, colour: 0x30333a, high: 0, above: true },
  // The iron sides of a bridge that are higher than those who cross it, and what holds them together above the road.
  truss: { half: 10, colour: 0x5d646b, edge: 0xa3abb1, high: 5, above: true },
  brace: { half: 2, colour: 0x7b838a, high: 5, above: true },
};
export const isHung = (style: string): boolean => style in HUNG;

/** Signs on a gantry, one above each lane. They lie flat like all signs, so that they can be read from above. */
const BOARD = { half: 1.62 * M, deep: 0.85 * M };
const LIGHT = { half: 0.8 * M, deep: 0.8 * M };
const BLUE = 0x1f56a6;
const YELLOW = 0xf0c019;
const WHITE = 0xf0f0ea;
const BLACK = 0x17181c;
/** Shaft and head of an arrow of 1.1 m that points straight on. */
const ARROW: readonly (readonly (readonly [right: number, forward: number])[])[] = [[[-2.5, -11], [2.5, -11], [2.5, 2], [-2.5, 2]], [[-8, 1], [8, 1], [0, 11]]];

/** Whether one of the painted symbols is no paint at all but a sign on a gantry. */
export const isBoard = (kind: string): boolean => kind.startsWith('over_');

/** Fills shapes given to the right of and in front of a place. */
function lay(canvas: Canvas, x: number, y: number, angle: number, shapes: readonly (readonly (readonly [number, number])[])[], value: number, hidden: Uint8Array | null): void {
  const [fx, fy] = [Math.cos(angle), Math.sin(angle)];
  for (const shape of shapes) {
    canvas.fill([shape.flatMap(([right, forward]) => [x + fx * forward - fy * right, y + fy * forward + fx * right])], painter(canvas, value, hidden));
  }
}

function painter(canvas: Canvas, value: number, hidden: Uint8Array | null) {
  return (at: number, from: number, to: number): void => {
    for (const end = at + to - from; at < end; at++) if (hidden === null || hidden[at] === 0) canvas.pixels[at] = value;
  };
}

const box = (half: number, deep: number): [number, number][] => [[-half, -deep], [half, -deep], [half, deep], [-half, deep]];
const turned = (shape: readonly (readonly [number, number])[], angle: number, right: number, scale = 1): [number, number][] => {
  const [cos, sin] = [Math.cos(angle) * scale, Math.sin(angle) * scale];
  return shape.map(([x, y]) => [x * cos + y * sin + right, y * cos - x * sin]);
};

function board(canvas: Canvas, kind: string, x: number, y: number, angle: number, hidden: Uint8Array | null): void {
  const put = (shapes: readonly (readonly (readonly [number, number])[])[], value: number): void => lay(canvas, x, y, angle, shapes, colour(value), hidden);
  if (kind === 'over_light') {
    // A panel of lamps with a red ring that is switched on where it has something to say.
    put([box(LIGHT.half, LIGHT.deep)], 0x3a3d43);
    put([box(LIGHT.half - 1.5, LIGHT.deep - 1.5)], BLACK);
    const ring = (reach: number): [number, number][] => Array.from({ length: 16 }, (_, i) => [Math.cos(i * 0.3927) * reach, Math.sin(i * 0.3927) * reach]);
    put([ring(12)], 0xd8362f);
    put([ring(9)], BLACK);
    for (const right of [-5, 0, 5]) put([[[right - 1.5, -3.5], [right + 1.5, -3.5], [right + 1.5, 3.5], [right - 1.5, 3.5]]], WHITE);
    return;
  }
  const [ground, ink] = kind.endsWith('_yellow') ? [YELLOW, BLACK] : [BLUE, WHITE];
  put([box(BOARD.half, BOARD.deep)], 0x2a2c31);
  put([box(BOARD.half - 1, BOARD.deep - 1)], ink);
  put([box(BOARD.half - 2.5, BOARD.deep - 2.5)], ground);
  // What is written there cannot be read from this far, only that something is.
  const arrows = kind.startsWith('over_both') ? [[0, -8], [0.8, 8]] : kind.startsWith('over_exit') ? [[0.8, 0]] : [[0, 0]];
  for (const [turn, right] of arrows) put(ARROW.map((shape) => turned(shape, turn, right, arrows.length > 1 ? 0.85 : 1)), ink);
  for (const side of [-1, 1]) put([[[side * 24 - 5, 2], [side * 24 + 5, 2], [side * 24 + 5, 4], [side * 24 - 5, 4]], [[side * 24 - 5, -3], [side * 24 + 3, -3], [side * 24 + 3, -1], [side * 24 - 5, -1]]], ink);
}

/** Draws what hangs above a picture, either what houses and trees still cover or what goes above them. Returns whether there was anything. */
export function drawOverhead(canvas: Canvas, { strokes, symbols, decks }: Tile, above: boolean): boolean {
  const lines = strokes.filter(({ style, bounds, level }) => level >= 0 && HUNG[style]?.above === above && canvas.touches(bounds, 12));
  const boards = above ? symbols.filter(({ kind, x, y }) => isBoard(kind) && canvas.touches({ minX: x, minY: y, maxX: x, maxY: y }, 60)) : [];
  if (lines.length + boards.length === 0) return false;
  // Nobody sees a wire that a bridge covers.
  const covered = decks.length > 0 ? mask(canvas, decks) : null;
  for (const { style, level, points } of lines) {
    const { half, colour: dark, edge } = HUNG[style];
    const hidden = level === 0 && style !== 'cable' ? covered : null;
    const pieces = (reach: number, value: number, dy = 0): void => {
      for (let i = 2; i < points.length; i += 2) canvas.bar(points[i - 2], points[i - 1] + dy, points[i], points[i + 1] + dy, reach, 0, painter(canvas, colour(value), hidden));
    };
    pieces(half, dark);
    if (edge !== undefined) {
      pieces(half - 1.5, edge);
      pieces(half - 5, dark);
    }
  }
  for (const { kind, level, x, y, angle } of boards) board(canvas, kind, x, y, angle, level === 0 ? covered : null);
  return true;
}

/** Marks where gantries, signs and the arms of pylons keep the sun from. Returns whether they do anywhere. */
export function shadeOverhead(canvas: Canvas, { strokes, symbols }: Tile): boolean {
  let found = false;
  const black = painter(canvas, colour(0), null);
  for (const { style, points, bounds } of strokes) {
    const hung = HUNG[style];
    if (!hung?.high || !canvas.touches(bounds, hung.high * HEIGHT + hung.half)) continue;
    const [dx, dy] = [hung.high * HEIGHT * SUN.x, hung.high * HEIGHT * SUN.y];
    for (let i = 2; i < points.length; i += 2) canvas.bar(points[i - 2] + dx, points[i - 1] + dy, points[i] + dx, points[i + 1] + dy, hung.half - 1, 0, black);
    found = true;
  }
  for (const { kind, x, y, angle } of symbols) {
    if (!isBoard(kind)) continue;
    const [px, py] = [x + HUNG.beam.high * HEIGHT * SUN.x, y + HUNG.beam.high * HEIGHT * SUN.y];
    if (!canvas.touches({ minX: px, minY: py, maxX: px, maxY: py }, 60)) continue;
    const { half, deep } = kind === 'over_light' ? LIGHT : BOARD;
    lay(canvas, px, py, angle, [box(half, deep)], colour(0), null);
    found = true;
  }
  return found;
}

function mask(canvas: Canvas, rings: Rings): Uint8Array {
  const found = new Uint8Array(canvas.size * canvas.size);
  canvas.fill(rings, (at, from, to) => found.fill(1, at, at + to - from));
  return found;
}
