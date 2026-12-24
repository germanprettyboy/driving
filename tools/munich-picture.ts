/** Draws a piece of Munich the way the game does: `node tools/munich-picture.ts <file.png> <x m> <y m> <width m> <height m> [shrink]`, another city with CITY=heidelberg, packs from another folder with PACKS=<folder>. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { groundArt, type CityArt } from '../src/city/art.ts';
import { shade, toTexture, type Texture } from '../src/city/canvas.ts';
import { settleTile } from '../src/city/build.ts';
import { besideBlock, BLOCK, CityDrawer } from '../src/city/draw.ts';
import { readPack, type CityIndex, type Tile } from '../src/city/tile.ts';
import type { Catalog } from '../src/map/types.ts';
import { decodePng, encodePng } from './png.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const M = 20;
const folder = process.env.PACKS ?? `${root}public/${process.env.CITY ?? 'munich'}`;
export const index = JSON.parse(readFileSync(`${folder}/index.json`, 'utf8')) as CityIndex;
const catalog = JSON.parse(readFileSync(`${root}data/props.json`, 'utf8')) as Record<string, { sprite: string; canopy?: string; fixed?: boolean; flat?: boolean }>;
const size = index.tile * M;

function picture(name: string): Texture | null {
  const file = [`${root}assets/${name}.png`, `${root}assets/sprites/${name}.png`].find((path) => existsSync(path));
  return file ? toTexture(decodePng(readFileSync(file))) : null;
}

export function loadArt(): CityArt {
  const grounds = ['asphalt', 'cobble', 'concrete', 'dirt', 'field', 'grass', 'gravel', 'greens', 'gutter', 'kerb', 'meadow', 'pavement', 'paving', 'rock', 'sand', 'setts', 'shallows', 'water', 'wheat'];
  const props = new Map<number, { base: Texture; crown: Texture | null }>();
  const known = new Set<number>();
  return {
    ground: groundArt(new Map(grounds.map((name) => [name, picture(`ground/${name}`) as Texture])), index.grounds),
    props: {
      get(kind: number) {
        if (!known.has(kind)) {
          known.add(kind);
          const { sprite, canopy } = catalog[index.props[kind]];
          const base = picture(sprite);
          if (base) props.set(kind, { base, crown: canopy ? picture(canopy) : null });
        }
        return props.get(kind);
      },
    } as unknown as CityArt['props'],
  };
}

const packs = new Map<string, Tile[]>();
const settled = new WeakSet<Tile>();
export function loadTile(column: number, row: number): Tile | null {
  const across = index.pack / index.tile;
  const [px, py] = [Math.floor(column / across), Math.floor(row / across)];
  const name = `${px + index.left / index.pack}_${py + index.top / index.pack}`;
  if (!packs.has(name)) {
    const file = `${folder}/${name}.bin`;
    packs.set(name, existsSync(file) ? readPack(gunzipSync(readFileSync(file)), index, px * across, py * across, size) : []);
  }
  const tile = packs.get(name)?.[(row - py * across) * across + column - px * across] ?? null;
  if (tile && !settled.has(tile)) {
    settleTile(tile, index, catalog as unknown as Catalog['props'], size);
    settled.add(tile);
  }
  return tile;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, ...numbers] = process.argv.slice(2);
  const [xm, ym, wm, hm, shrink = 1] = numbers.map(Number);
  const [left, top] = [Math.round((xm - index.left) * M), Math.round((ym - index.top) * M)];
  const [width, height] = [Math.floor((wm * M) / shrink), Math.floor((hm * M) / shrink)];
  const out = new Uint32Array(width * height);
  const art = loadArt();
  let blocks = 0;
  const spent = { ground: 0, roofs: 0, shade: 0 };
  for (let by = Math.floor(top / BLOCK); by * BLOCK < top + hm * M; by++) {
    for (let bx = Math.floor(left / BLOCK); bx * BLOCK < left + wm * M; bx++) {
      const [column, row] = [Math.floor((bx * BLOCK) / size), Math.floor((by * BLOCK) / size)];
      const tile = loadTile(column, row);
      if (!tile) continue;
      const [x, y] = [bx * BLOCK - column * size, by * BLOCK - row * size];
      let drawer = new CityDrawer(tile, size, art);
      for (const [dx, dy] of besideBlock(x, y, size)) {
        const beside = loadTile(column + dx, row + dy);
        if (beside) drawer = drawer.withThings(new CityDrawer(beside, size, art), x, y);
      }
      const time = <T>(name: keyof typeof spent, work: () => T): T => {
        const start = performance.now();
        const result = work();
        spent[name] += performance.now() - start;
        return result;
      };
      const ground = time('ground', () => drawer.ground(x, y));
      const roofs = time('roofs', () => drawer.roofs(x, y));
      const dark = time('shade', () => drawer.shade(x, y));
      blocks++;
      for (let r = 0; r < BLOCK; r += shrink) {
        const v = (by * BLOCK + r - top) / shrink;
        if (v < 0 || v >= height) continue;
        for (let c = 0; c < BLOCK; c += shrink) {
          const u = (bx * BLOCK + c - left) / shrink;
          if (u < 0 || u >= width) continue;
          const at = r * BLOCK + c;
          out[Math.floor(v) * width + Math.floor(u)] = roofs && roofs[at] !== 0 ? roofs[at] : dark && dark[at] !== 0 ? shade(ground[at], 0.66) : ground[at];
        }
      }
    }
  }
  writeFileSync(file, encodePng(width, height, new Uint8Array(out.buffer)));
  console.log(blocks, 'blocks; ms per block', Object.fromEntries(Object.entries(spent).map(([name, ms]) => [name, (ms / blocks).toFixed(1)])));
}
