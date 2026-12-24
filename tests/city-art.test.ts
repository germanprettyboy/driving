import { describe, expect, it } from 'vitest';
import { groundArt } from '../src/city/art.ts';
import { Canvas, colour, noise, type Texture } from '../src/city/canvas.ts';
import { crownOf, reachOf } from '../src/city/crowns.ts';
import { drawHedge, hedgeOf, shadeHedge } from '../src/city/hedges.ts';
import { drawRoof, heightAt, planesOf } from '../src/city/roofs.ts';
import { HEIGHT, shadowOf, SUN } from '../src/city/shadow.ts';
import { COVER, HOUSE, TREE, type House } from '../src/city/tile.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';

type Corner = [x: number, y: number, height: number];

/** A house from corners in metres and faces that name them. */
function house(corners: Corner[], faces: number[][], cover: number = COVER.tiles): House {
  const [xs, ys] = [0, 1].map((k) => corners.map((corner) => corner[k] * M));
  return {
    kind: HOUSE.home, height: Math.max(...corners.map(([, , height]) => height)), storeys: 2, own: true, corners: Int32Array.from(corners.flatMap(([x, y, height]) => [x * M, y * M, height * 10])),
    rings: [], faces: faces.map((ring) => ({ cover, colour: 0xb0603c, rings: [ring] })), bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) },
  };
}

/** 10 x 8 m with a ridge from west to east, 6 m high at the eaves and 9 m at the ridge. */
const gabled = (): House => house([[2, 2, 6], [12, 2, 6], [12, 6, 9], [2, 6, 9], [12, 10, 6], [2, 10, 6]], [[0, 1, 2, 3], [3, 2, 4, 5]]);
const block = (x: number, y: number, wide: number, height: number): House =>
  house([[x, y, height], [x + wide, y, height], [x + wide, y + wide, height], [x, y + wide, height]], [[0, 1, 2, 3]], COVER.gravel);

describe('roofs', () => {
  it('are planes with the slope that their corners tell', () => {
    const [a, b] = planesOf(gabled());
    for (const plane of [a, b]) {
      expect(plane.fall).toBeCloseTo(3 / 4);
      expect(plane.area).toBeCloseTo(40);
      expect(heightAt(plane, 7 * M, 6 * M)).toBeCloseTo(9);
    }
    expect([a.dy, b.dy].sort()).toEqual([-1, 1]);
    expect(heightAt(a.dy < 0 ? a : b, 7 * M, 2 * M)).toBeCloseTo(6);
  });

  it('know their ridges, eaves and verges', () => {
    for (const { edges } of planesOf(gabled())) expect(edges.map(({ border }) => border).sort()).toEqual(['eave', 'ridge', 'verge', 'verge']);
    expect(planesOf(block(0, 0, 6, 4))[0].edges.map(({ border }) => border)).toEqual(['rim', 'rim', 'rim', 'rim']);
  });

  it('find the wall of a higher neighbour, and the valley between two slopes', () => {
    const step = house([[0, 0, 4], [5, 0, 4], [5, 5, 4], [0, 5, 4], [10, 0, 8], [10, 5, 8], [5, 0, 8], [5, 5, 8]], [[0, 1, 2, 3], [6, 4, 5, 7]], COVER.gravel);
    const [low, high] = planesOf(step);
    expect(low.edges.filter(({ border }) => border === 'foot')).toHaveLength(1);
    expect(high.edges.every(({ border }) => border === 'rim')).toBe(true);
    const valley = house([[0, 0, 8], [5, 0, 5], [5, 6, 5], [0, 6, 8], [10, 0, 8], [10, 6, 8]], [[0, 1, 2, 3], [1, 4, 5, 2]]);
    for (const { edges } of planesOf(valley)) expect(edges.filter(({ border }) => border === 'valley')).toHaveLength(1);
  });

  it('cover their ground plan and nothing else', () => {
    const canvas = new Canvas(14 * M, 0, 0);
    drawRoof(canvas, gabled(), 0, 0);
    const at = (x: number, y: number): number => canvas.pixels[Math.round(y * M) * canvas.size + Math.round(x * M)];
    let missing = 0;
    for (let y = 2.2; y < 9.8; y += 0.1) for (let x = 2.2; x < 11.8; x += 0.1) if (at(x, y) === 0) missing++;
    expect(missing).toBe(0);
    for (const [x, y] of [[1, 6], [13, 6], [7, 1], [7, 11]]) expect(at(x, y)).toBe(0);
  });

  it('are lighter on the side of the sun', () => {
    const light = (value: number): number => (value & 255) + ((value >> 8) & 255) + ((value >> 16) & 255);
    const [north, south] = planesOf(gabled()).sort((a, b) => a.dy - b.dy);
    expect(light(north.base)).toBeGreaterThan(light(south.base) * 1.15);
  });
});

describe('shadows of houses', () => {
  const size = 20 * M;
  /** Which places in metres lie in the shade. */
  const shade = (...houses: House[]): ((x: number, y: number) => boolean) => {
    const dark = shadowOf(houses, 0, 0, size, 0);
    return (x, y) => dark !== null && dark[Math.round(y * M) * size + Math.round(x * M)] === 1;
  };

  it('fall to the south-east, as long as the house is high', () => {
    for (const height of [6, 15]) {
      const dark = shade(block(4, 4, 4, height));
      const [dx, dy] = [(height * HEIGHT * SUN.x) / M, (height * HEIGHT * SUN.y) / M];
      expect(dark(8 + dx * 0.9 - 0.3, 8 + dy * 0.9 - 0.3)).toBe(true);
      expect(dark(8 + dx + 0.3, 8 + dy + 0.3)).toBe(false);
      expect(dark(3.7, 3.7)).toBe(false);
      // The roof itself lies in the sun.
      expect(dark(6, 6)).toBe(false);
    }
  });

  it('climb onto lower roofs and pass over higher ones', () => {
    const [low, tall] = [block(8, 4, 5, 3), block(8, 4, 5, 20)];
    expect(shade(block(3, 3, 5, 12), low)(9, 7)).toBe(true);
    expect(shade(block(3, 3, 5, 12), tall)(9, 7)).toBe(false);
  });

  it('leave a street alone where nothing stands', () => {
    expect(shadowOf([], 0, 0, size, 0)).toBeNull();
    expect(shadowOf([block(-400, -400, 5, 9)], 0, 0, size, 0)).toBeNull();
  });
});

describe('crowns of trees', () => {
  const covered = ({ pixels }: Texture): number => pixels.reduce((sum, value) => sum + (value >>> 24 > 127 ? 1 : 0), 0);

  it('cover as much ground as was measured from the air', () => {
    for (const kind of [TREE.broad, TREE.conifer, TREE.light, TREE.red]) {
      for (const width of [70, 140, 240]) {
        const share = Array.from({ length: 4 }, (_, i) => covered(crownOf(kind, width, i * 977, i * 1311)) / (Math.PI * (width / 2) ** 2));
        expect(share.reduce((a, b) => a + b) / 4, `kind ${kind}, ${width} px`).toBeGreaterThan(0.85);
        expect(share.reduce((a, b) => a + b) / 4, `kind ${kind}, ${width} px`).toBeLessThan(1.15);
      }
    }
  });

  it('are the same at the same place, and differ from their neighbours', () => {
    expect(crownOf(TREE.broad, 120, 5000, 7000)).toBe(crownOf(TREE.broad, 120, 5000, 7000));
    expect(new Set(Array.from({ length: 20 }, (_, i) => crownOf(TREE.broad, 120, 5000 + i * 113, 7000))).size).toBeGreaterThan(4);
  });

  it('reach further than their circle, because twigs leave gaps', () => {
    expect(reachOf(TREE.conifer, 100)).toBeGreaterThan(reachOf(TREE.broad, 100));
    expect(reachOf(TREE.broad, 100)).toBeGreaterThan(50);
  });
});

describe('hedges', () => {
  it('carry their measures in the name of their style', () => {
    expect(hedgeOf('hedge/13/22/dark')).toMatchObject({ half: 13, high: 22 });
    expect(hedgeOf('hedge')).toMatchObject({ half: 8 });
    expect(hedgeOf('fence')).toBeNull();
  });

  it('are as wide as measured, with an uneven edge, and throw a shadow away from the sun', () => {
    const hedge = hedgeOf('hedge/13/22/green');
    if (!hedge) throw new Error('No hedge');
    const [canvas, below] = [new Canvas(300, 0, 0), new Canvas(300, 0, 0)];
    drawHedge(canvas, hedge, 60, 150, 240, 150, 0, 0);
    shadeHedge(below, hedge, 60, 150, 240, 150, 1);
    const column = ({ pixels }: Canvas, x: number): number[] => Array.from({ length: 300 }, (_, y) => y).filter((y) => pixels[y * 300 + x] !== 0);
    const widths = Array.from({ length: 120 }, (_, i) => column(canvas, 90 + i).length);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...widths)).toBeLessThanOrEqual(28);
    expect(new Set(widths).size).toBeGreaterThan(2);
    const shadow = column(below, 180);
    expect(Math.max(...shadow)).toBeGreaterThan(150 + 13 + 8);
    expect(Math.min(...shadow)).toBeGreaterThanOrEqual(150 - 13);
  });
});

describe('ground in measured colours', () => {
  const grain = (base: number): Texture => ({ width: 64, height: 64, pixels: Uint32Array.from({ length: 64 * 64 }, (_, i) => colour(base + (Math.floor(noise(i, 3) * 20) * 0x010101))) });
  const names = ['asphalt', 'gutter', 'kerb', 'pavement', 'setts', 'cobble', 'concrete', 'grass', 'meadow', 'sand', 'water', 'greens', 'wheat', 'field', 'gravel', 'soil'];
  /** Rows that lie 16 px apart. */
  const rows: Texture = { width: 64, height: 64, pixels: Uint32Array.from({ length: 64 * 64 }, (_, i) => colour(Math.floor(i / 64) % 16 < 8 ? 0x806040 : 0xc0a060)) };
  const files = new Map(names.map((name) => [name, name === 'wheat' || name === 'field' ? rows : grain(0x707070)]));

  it('takes the colour of the photos and keeps its grain', () => {
    const { pixels } = groundArt(files, { setts: [150, 120, 90] }).get('setts') as Texture;
    const mean = (shift: number): number => pixels.reduce((sum, value) => sum + ((value >> shift) & 255), 0) / pixels.length;
    expect([mean(0), mean(8), mean(16)].map(Math.round)).toEqual([150, 120, 90]);
    expect(new Set(pixels).size).toBeGreaterThan(10);
  });

  it('turns the rows of a field without a seam where the picture repeats', () => {
    const art = groundArt(files);
    for (let way = 1; way < 8; way++) {
      const { width, height, pixels } = art.get(`wheat/${way}`) as Texture;
      expect(width).toBe(height);
      const jumps = (x: number, nx: number): number => Array.from({ length: height }, (_, y) => (pixels[y * width + x] !== pixels[y * width + (nx % width)] ? 1 : 0)).reduce<number>((a, b) => a + b, 0);
      const inside = Math.max(...Array.from({ length: 40 }, (_, x) => jumps(x, x + 1)));
      expect(jumps(width - 1, width), `way ${way}`).toBeLessThanOrEqual(inside);
      // Other ways really run another way.
      expect(pixels).not.toEqual((art.get('wheat') as Texture).pixels);
    }
  });
});
