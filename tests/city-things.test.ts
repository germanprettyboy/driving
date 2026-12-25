import { describe, expect, it } from 'vitest';
import type { CityArt } from '../src/city/art.ts';
import { buildTile, settleTile } from '../src/city/build.ts';
import { Canvas, colour, type Texture } from '../src/city/canvas.ts';
import { BLOCK, CityDrawer } from '../src/city/draw.ts';
import { readHeights } from '../src/city/hills.ts';
import { drawOverhead } from '../src/city/overhead.ts';
import { boundsOfRings, COVER, HOUSE, toneOf, TREE, wayOf, type CityIndex, type House, type Stroke, type Tile, type TileTree } from '../src/city/tile.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { CATALOG } from '../src/data.ts';

const SIZE = 500 * M;
const [BUSH, WIDE_BUSH, LAMP] = [0, 1, 2];
const index = {
  tile: 500, pack: 2000, left: 0, top: 0, right: 500, bottom: 500, surfaces: ['grass', 'asphalt', 'vineyard'], styles: [], arrows: [], roads: ['residential'], palette: [], grounds: {},
  props: ['bush_small', 'bush_large', 'lamp'], trees: [[], [], [], [], [[BUSH, 10], [WIDE_BUSH, 22]]],
} as unknown as CityIndex;

function tile(more: Partial<Tile> = {}): Tile {
  return {
    column: 0, row: 0, ground: [], strokes: [], symbols: [], houses: [], trees: [], props: [], cars: [], decks: [], ups: [], tubes: [], downs: [], woods: [], scrub: [], needles: 0.5, edges: [], tracks: [], underpasses: [], heights: readHeights(() => 0), ...more,
  };
}

/** Lines and outlines in metres. */
const ring = (...points: [number, number][]): Int32Array => Int32Array.from(points.flat().map((value) => value * M));
const stroke = (style: string, level: -1 | 0 | 1, ...points: [number, number][]): Stroke => ({ style, level, points: ring(...points), bounds: boundsOfRings([ring(...points)]) });
const tree = (x: number, y: number, more: Partial<TileTree> = {}): TileTree => ({ x: x * M, y: y * M, crown: 8 * M, height: 14, kind: TREE.broad, ...more });
const build = (made: Tile): ReturnType<typeof buildTile> => buildTile(made, index, CATALOG, SIZE);
/** Whether something solid stands at a place, in metres. */
function solid({ corners, ends }: ReturnType<typeof buildTile>, x: number, y: number): boolean {
  let from = 0;
  return [...ends].some((end) => {
    const shape = Array.from(corners.subarray(from, end));
    from = end;
    return shape.every((_, i) => i % 2 === 1 || (shape[(i + 2) % shape.length] - shape[i]) * (y * M - shape[i + 1]) - (shape[(i + 3) % shape.length] - shape[i + 1]) * (x * M - shape[i]) >= 0);
  });
}

describe('what stands in the way', () => {
  it('hedges, vines and solar panels are solid, wires are not', () => {
    for (const [style, half] of [['hedge/19/22/green', 0.9], ['hedge', 0.4], ['vines', 0.2], ['panels', 1.3], ['noise_wall', 0.2]] as const) {
      const built = build(tile({ strokes: [stroke(style, 0, [100, 100], [160, 100], [160, 140])] }));
      expect(solid(built, 130, 100 + half * 0.9), style).toBe(true);
      expect(solid(built, 160, 120), style).toBe(true);
      expect(solid(built, 130, 103), style).toBe(false);
    }
    for (const style of ['wire', 'span', 'beam', 'truss', 'cable', 'furrow']) expect(solid(build(tile({ strokes: [stroke(style, 0, [100, 100], [160, 100])] })), 130, 100), style).toBe(false);
  });

  it('bushes are loose things as wide as measured', () => {
    const made = tile({ trees: [tree(50, 50, { kind: TREE.bush, crown: 1 * M, height: 1 }), tree(60, 50, { kind: TREE.bush, crown: 2.4 * M, height: 1.5 }), tree(80, 50)] });
    settleTile(made, index, CATALOG.props, SIZE);
    expect(made.props.map(({ kind, x }) => [kind, x / M])).toEqual([[BUSH, 50], [WIDE_BUSH, 60]]);
    // The large tree keeps its own crown and has a stem that stops cars.
    expect(made.trees).toHaveLength(1);
    const built = build(made);
    expect(built.loose.length / 4).toBe(2);
    expect(solid(built, 80, 50)).toBe(true);
    expect(solid(built, 50, 50)).toBe(false);
  });

  it('nobody parks on the rails of a tram', () => {
    const cars = [{ x: 200 * M, y: 101.5 * M, angle: 0 }, { x: 200 * M, y: 103 * M, angle: 0 }];
    const made = tile({ cars, strokes: [stroke('tram', 0, [100, 100], [300, 100])] });
    settleTile(made, index, CATALOG.props, SIZE);
    expect(made.cars).toEqual([cars[1]]);
  });

  it('lamps do not stand in the street', () => {
    const street = { surface: 'asphalt', level: 0 as const, kerbed: true, street: true, open: false, tone: 0, rings: [ring([0, 96], [500, 96], [500, 104], [0, 104])], bounds: boundsOfRings([ring([0, 96], [500, 104])]) };
    const lamp = (y: number): Tile['props'][number] => ({ kind: LAMP, raised: false, x: 50 * M, y: y * M, angle: 0 });
    const made = tile({ ground: [street], props: [lamp(100), lamp(105)] });
    settleTile(made, index, CATALOG.props, SIZE);
    expect(made.props.map(({ y }) => y / M)).toEqual([105]);
  });
});

describe('forests', () => {
  it('fill up between the trees that were seen from the air, always the same way', () => {
    const wood = (): Tile => tile({ woods: [ring([100, 100], [200, 100], [200, 200], [100, 200])], trees: [tree(150, 150, { crown: 14 * M, height: 28 })] });
    const [made, again] = [wood(), wood()];
    for (const one of [made, again]) settleTile(one, index, CATALOG.props, SIZE);
    expect(made.trees).toEqual(again.trees);
    expect(made.trees.length).toBeGreaterThan(80);
    for (const { x, y, crown } of made.trees.slice(1)) {
      expect(x / M).toBeGreaterThanOrEqual(99);
      expect(x / M).toBeLessThanOrEqual(201);
      expect(Math.hypot(x / M - 150, y / M - 150)).toBeGreaterThan((14 + crown / M) * 0.39);
    }
  });

  it('are what the map says: conifers or not', () => {
    const share = (needles: number): number => {
      const made = tile({ needles, woods: [ring([0, 0], [400, 0], [400, 400], [0, 400])] });
      settleTile(made, index, CATALOG.props, SIZE);
      return made.trees.filter(({ kind }) => kind === TREE.conifer).length / made.trees.length;
    };
    expect(share(0.95)).toBeGreaterThan(share(0.5) + 0.15);
    expect(share(0.05)).toBeLessThan(share(0.5) - 0.15);
  });
});

const plain = (value: number): Texture => ({ width: 4, height: 4, pixels: new Uint32Array(16).fill(value) });
const art: CityArt = { ground: new Map([['grass', plain(colour(0x406040))], ['gravel', plain(colour(0x909080))], ['asphalt', plain(colour(0x727372))]]), props: new Map() };
const at = (pixels: Uint32Array | null, x: number, y: number): number => (pixels ? pixels[Math.round(y * M) * BLOCK + Math.round(x * M)] : 0);

describe('pictures of the city', () => {
  it('have hedges with a shadow beside them, not on them', () => {
    const drawer = new CityDrawer(tile({ strokes: [stroke('hedge/19/32/dark', 0, [2, 10], [22, 10])] }), SIZE, art);
    expect(at(drawer.ground(0, 0), 12, 10)).not.toBe(at(drawer.ground(0, 0), 12, 5));
    expect(at(drawer.shade(0, 0), 12, 10)).toBe(0);
    expect(at(drawer.shade(0, 0), 12, 11.4)).not.toBe(0);
    expect(at(drawer.shade(0, 0), 12, 8.5)).toBe(0);
    expect(drawer.roofs(0, 0)).toBeNull();
  });

  it('show dormers, which are small roofs without walls, on top of their house', () => {
    const flat = (x: number, y: number, wide: number, high: number, value: number, walls: boolean): House => {
      const outline = ring([x, y], [x + wide, y], [x + wide, y + wide], [x, y + wide]);
      return {
        kind: HOUSE.home, height: high, storeys: 2, own: true, corners: Int32Array.from([0, 1, 2, 3].flatMap((i) => [outline[i * 2], outline[i * 2 + 1], high * 10])), rings: walls ? [outline] : [],
        faces: [{ cover: COVER.seam, colour: value, rings: [[0, 1, 2, 3]] }], bounds: boundsOfRings([outline]),
      };
    };
    const houses = [flat(5, 5, 12, 8, 0xb05030, true), flat(9, 9, 3, 9.5, 0x4080d0, false)];
    const made = tile({ houses });
    const roofs = new CityDrawer(made, SIZE, art).roofs(0, 0);
    const [red, blue] = [at(roofs, 7, 7), at(roofs, 10.5, 10.5)];
    expect(red & 255).toBeGreaterThan((red >> 16) & 255);
    expect((blue >> 16) & 255).toBeGreaterThan(blue & 255);
    // Nobody drives into a dormer twice.
    expect(build(made).ends).toHaveLength(build(tile({ houses: [houses[0]] })).ends.length);
  });

  it('take the colour that was measured at a place, and the way of its rows', () => {
    const tone = 1 + (31 | (15 << 5) | (0 << 10)) + (5 << 15);
    expect(wayOf(tone)).toBe(5);
    expect(toneOf(tone)?.map((factor) => +factor.toFixed(1))).toEqual([1.5, 1, 0.5]);
    expect(toneOf(0)).toBeNull();
    const rings = [ring([0, 0], [25, 0], [25, 25], [0, 25])];
    const drawer = new CityDrawer(tile({ ground: [{ surface: 'asphalt', level: 0, kerbed: false, street: true, open: false, tone: 1 + (31 | (15 << 5)), rings, bounds: boundsOfRings(rings) }] }), SIZE, art);
    const value = at(drawer.ground(0, 0), 12, 12);
    expect((value & 255) / ((value >> 16) & 255)).toBeCloseTo(3, 0);
  });

  it('carry the crowns of measured trees on into the next tile', () => {
    const [left, right] = [new CityDrawer(tile({ trees: [tree(499, 12)] }), SIZE, art), new CityDrawer(tile({ column: 1 }), SIZE, art)];
    expect(right.roofs(0, 0)).toBeNull();
    expect(at(right.withThings(left, 0, 0).roofs(0, 0), 1, 12)).not.toBe(0);
  });
});

describe('what hangs above', () => {
  const canvasOf = (made: Tile, above: boolean): Canvas => {
    const canvas = new Canvas(BLOCK, 0, 0);
    drawOverhead(canvas, made, above);
    return canvas;
  };

  it('wires end where a bridge covers them, but not those on the bridge', () => {
    const decks = [ring([10, 0], [15, 0], [15, 25], [10, 25])];
    const below = canvasOf(tile({ decks, strokes: [stroke('wire', 0, [0, 12], [25, 12])] }), false).pixels;
    expect([at(below, 5, 12), at(below, 12, 12), at(below, 20, 12)].map((value) => value !== 0)).toEqual([true, false, true]);
    const on = canvasOf(tile({ decks, strokes: [stroke('wire', 1, [0, 12], [25, 12])] }), false).pixels;
    expect(at(on, 12, 12)).not.toBe(0);
  });

  it('the iron sides of a bridge go above everything else', () => {
    const made = tile({ strokes: [stroke('truss', 1, [0, 12], [25, 12])] });
    expect(canvasOf(made, false).pixels.every((value) => value === 0)).toBe(true);
    expect(at(canvasOf(made, true).pixels, 12, 12)).not.toBe(0);
    expect(at(new CityDrawer(made, SIZE, art).shade(0, 0), 12, 12 + 5 * 8.5 * 0.55 / M)).not.toBe(0);
  });
});
