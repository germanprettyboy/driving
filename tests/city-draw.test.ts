import { describe, expect, it } from 'vitest';
import { besideBlock, BLOCK, CityDrawer } from '../src/city/draw.ts';
import { readHeights } from '../src/city/hills.ts';
import type { Texture } from '../src/city/canvas.ts';
import type { GroundPatch, Tile, TileProp } from '../src/city/tile.ts';

const SIZE = 10_000;
const plain = (width: number, value: number): Texture => ({ width, height: width, pixels: new Uint32Array(width * width).fill(value) });
const art = { ground: new Map([['grass', plain(4, 0xff00ff00)]]), props: new Map([[0, { base: plain(12, 0xff112233), crown: plain(100, 0xff445566) }]]) };

function tile(column: number, props: TileProp[]): Tile {
  return { column, row: 0, ground: [], strokes: [], symbols: [], houses: [], trees: [], props, cars: [], decks: [], ups: [], tubes: [], downs: [], woods: [], scrub: [], edges: [], tracks: [], underpasses: [], heights: readHeights(() => 0) } as unknown as Tile;
}

it('asks for the neighbours at the edge of a tile only', () => {
  expect(besideBlock(4000, 4000, SIZE)).toEqual([]);
  expect(besideBlock(0, 4000, SIZE)).toEqual([[-1, 0]]);
  expect(besideBlock(SIZE - BLOCK, SIZE - BLOCK, SIZE)).toEqual([[1, 0], [0, 1], [1, 1]]);
});

it('carries a crown and its shadow on into the next tile', () => {
  const tree: TileProp = { kind: 0, raised: false, x: SIZE - 10, y: 250, angle: 0 };
  const [left, right] = [new CityDrawer(tile(0, [tree]), SIZE, art), new CityDrawer(tile(1, []), SIZE, art)];
  expect(right.roofs(0, 0)).toBeNull();
  const both = right.withThings(left, 0, 0);
  const crown = both.roofs(0, 0) as Uint32Array;
  // The crown is 100 px wide, 40 of them lie beyond the edge.
  const row = crown.subarray(250 * BLOCK, 251 * BLOCK);
  expect(row.findLastIndex((pixel) => pixel !== 0)).toBeGreaterThanOrEqual(38);
  expect(row.findLastIndex((pixel) => pixel !== 0)).toBeLessThanOrEqual(41);
  expect(both.shade(0, 0)).not.toBeNull();
  expect(right.withThings(left, 4000, 0)).toBe(right);
});

describe('kerbs', () => {
  const [KERB, GUTTER] = [0xaaaaaa, 0x606060];
  const stones = { ground: new Map([['grass', plain(4, 0xff00ff00)], ['asphalt', plain(4, 0xff808080)], ['kerb', plain(4, 0xff000000 + KERB)], ['gutter', plain(4, 0xff000000 + GUTTER)]]), props: new Map() };
  const patch = (left: number, top: number, right: number, bottom: number, more: Partial<GroundPatch> = {}): GroundPatch =>
    ({ surface: 'asphalt', level: 0, kerbed: true, street: true, open: false, tone: 0, rings: [Int32Array.of(left, top, right, top, right, bottom, left, bottom)], bounds: { minX: left, minY: top, maxX: right, maxY: bottom }, ...more });
  const drawn = (ground: GroundPatch[], left = 0, more: Partial<Tile> = {}): ((x: number, y: number) => number) => {
    const picture = new CityDrawer({ ...tile(0, []), ground, ...more }, SIZE, stones as never).ground(left, 0);
    return (x, y) => picture[y * BLOCK + x - left] & 0xffffff;
  };
  const isStone = (value: number): boolean => value === KERB || value === GUTTER;

  it('run along streets, not across them where the next one begins', () => {
    // Two asphalts that meet at x = 500, which is where two pictures meet as well.
    const streets = [patch(100, 200, 502, 320), patch(498, 200, 900, 320, { tone: 1 })];
    for (const ground of [streets, streets.toReversed()]) {
      for (const [left, from, to] of [[0, 480, 500], [500, 500, 520]]) {
        const at = drawn(ground, left);
        for (let x = from; x < to; x++) {
          expect(at(x, 197)).toBe(KERB);
          expect(at(x, 203)).toBe(GUTTER);
          for (let y = 210; y < 310; y += 5) expect(isStone(at(x, y)), `${x} ${y}`).toBe(false);
        }
      }
      // Where the last one ends, it has both.
      const at = drawn(ground);
      expect([at(97, 250), at(103, 250)]).toEqual([KERB, GUTTER]);
    }
  });

  it('end where a street goes on without one, but run on across a small way that leads off', () => {
    const at = drawn([patch(498, 200, 900, 320, { kerbed: false, open: true }), patch(200, 318, 260, 480, { kerbed: false }), patch(100, 200, 502, 320)], 0);
    for (let x = 485; x < 500; x++) for (let y = 210; y < 310; y += 5) expect(isStone(at(x, y)), `${x} ${y}`).toBe(false);
    expect([at(400, 197), at(400, 203), at(230, 323)]).toEqual([KERB, GUTTER, KERB]);
    const beyond = drawn([patch(498, 200, 900, 320, { kerbed: false, open: true }), patch(100, 200, 502, 320)], 500);
    for (let x = 500; x < 520; x++) for (let y = 210; y < 310; y += 5) expect(isStone(beyond(x, y)), `${x} ${y}`).toBe(false);
  });

  it('lie beside a pavement, whatever street comes before it', () => {
    const [side, pavement, main] = [patch(200, 316, 260, 480, { surface: 'cobble' }), patch(260, 320, 450, 480, { surface: 'pavement', kerbed: false, street: false }), patch(100, 200, 450, 320)];
    const at = drawn([side, pavement, main]);
    expect([at(400, 317), at(400, 323), at(263, 400)]).toEqual([GUTTER, KERB, KERB]);
    for (let y = 312; y < 330; y++) expect(isStone(at(230, y)), `${y}`).toBe(false);
  });

  it('do not run across the end of a bridge', () => {
    const deck = Int32Array.of(240, 180, 480, 180, 480, 340, 240, 340);
    const at = drawn([patch(100, 200, 251, 320), patch(249, 200, 480, 320, { level: 1 })], 0, { decks: [deck] });
    for (let x = 235; x < 265; x++) expect(isStone(at(x, 260)), `${x}`).toBe(false);
    expect([at(180, 197), at(180, 203), at(400, 197), at(400, 203)]).toEqual([KERB, GUTTER, KERB, GUTTER]);
  });

  it('go around an island in the street', () => {
    const at = drawn([patch(100, 200, 400, 320), patch(200, 240, 300, 280, { street: false })]);
    expect(at(250, 237)).toBe(KERB);
    expect(isStone(at(250, 225))).toBe(false);
  });
});
