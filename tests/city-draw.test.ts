import { expect, it } from 'vitest';
import { besideBlock, BLOCK, CityDrawer } from '../src/city/draw.ts';
import type { Texture } from '../src/city/canvas.ts';
import type { Tile, TileProp } from '../src/city/tile.ts';

const SIZE = 10_000;
const plain = (width: number, value: number): Texture => ({ width, height: width, pixels: new Uint32Array(width * width).fill(value) });
const art = { ground: new Map([['grass', plain(4, 0xff00ff00)]]), props: new Map([[0, { base: plain(12, 0xff112233), crown: plain(100, 0xff445566) }]]) };

function tile(column: number, props: TileProp[]): Tile {
  return { column, row: 0, ground: [], strokes: [], symbols: [], houses: [], trees: [], props, cars: [], decks: [], ups: [], tubes: [], downs: [], woods: [], scrub: [], edges: [], tracks: [], underpasses: [] } as unknown as Tile;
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
