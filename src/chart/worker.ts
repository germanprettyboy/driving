import { fetchBytes, inflate } from '../city/bundle.ts';
import { readFromPack, type CityIndex, type Tile } from '../city/tile.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { isClose, readAtlas, spanOf, type Feature, type Piece } from './atlas.ts';
import { crownsOf, paintFar, paintNear, type Pen } from './paint.ts';

export interface ChartSetup {
  type: 'setup';
  base: string;
  index: CityIndex;
  /** Metres per step in map.bin. */
  unit: number;
}

export type ChartOrder = Piece & { type: 'draw'; id: number };
export type ChartAnswer = { id: number; picture?: ImageBitmap; error?: string };

/** So many unzipped packs are remembered. */
const PACKS = 5;
const TILES = 40;
/** Crowns reach this many px beyond the tile that their trunk stands in. */
const CROWN = 9 * M;

let setup: ChartSetup;
let atlas: Promise<Feature[][]> | undefined;
let radius: number[];
const packs = new Map<string, Promise<Uint8Array>>();

function packOf(name: string): Promise<Uint8Array> {
  const found = packs.get(name) ?? fetchBytes(`${setup.base}${name}.bin`).then((bytes) => inflate(bytes, 'gzip'));
  packs.delete(name);
  packs.set(name, found);
  if (packs.size > PACKS) packs.delete(packs.keys().next().value as string);
  return found;
}

const tiles = new Map<string, Promise<Tile>>();

function tileAt(column: number, row: number): Promise<Tile> {
  const name = `${column} ${row}`;
  const found = tiles.get(name) ?? readTile(column, row);
  tiles.delete(name);
  tiles.set(name, found);
  if (tiles.size > TILES) tiles.delete(tiles.keys().next().value as string);
  return found;
}

/** Trees of a tile and those of its neighbours whose crowns reach into it. */
async function treesAround(column: number, row: number): Promise<{ x: number; y: number; r: number }[]> {
  const { index } = setup;
  const size = index.tile * M;
  const found: { x: number; y: number; r: number }[] = [];
  for (const dy of [-1, 0, 1]) {
    for (const dx of [-1, 0, 1]) {
      const [c, r] = [column + dx, row + dy];
      if (c < 0 || r < 0 || c * index.tile >= index.right - index.left || r * index.tile >= index.bottom - index.top) continue;
      const add = (x: number, y: number, r: number): void => {
        const at = { x: x + dx * size, y: y + dy * size, r };
        if (r > 0 && at.x > -CROWN && at.y > -CROWN && at.x < size + CROWN && at.y < size + CROWN) found.push(at);
      };
      const { props, trees } = await tileAt(c, r);
      for (const { kind, x, y, raised } of props) if (!raised) add(x, y, radius[kind] * M);
      for (const { x, y, crown } of trees) add(x, y, crown / 2);
    }
  }
  return found;
}

async function readTile(column: number, row: number): Promise<Tile> {
  const { index } = setup;
  const across = index.pack / index.tile;
  const data = await packOf(`${Math.floor(column / across) + index.left / index.pack}_${Math.floor(row / across) + index.top / index.pack}`);
  return readFromPack(data, index, column, row, index.tile * M);
}

async function draw({ scale, column, row }: Piece): Promise<ImageBitmap> {
  const span = spanOf(scale);
  const size = span / scale;
  const canvas = new OffscreenCanvas(size, size);
  const pen = canvas.getContext('2d', { alpha: false }) as Pen | null;
  if (!pen) throw new Error('No canvas for the map');
  if (isClose(scale)) {
    const { tile } = setup.index;
    const parts = tile / span;
    const zoom = 1 / (scale * M);
    pen.setTransform(zoom, 0, 0, zoom, -(column % parts) * size, -(row % parts) * size);
    const [c, r] = [Math.floor(column / parts), Math.floor(row / parts)];
    paintNear(pen, await tileAt(c, r), setup.index, await treesAround(c, r));
  } else {
    atlas ??= fetchBytes(`${setup.base}map.bin`).then((bytes) => inflate(bytes, 'gzip')).then(readAtlas);
    paintFar(pen, await atlas, setup.unit, scale, column * span, row * span, size);
  }
  return canvas.transferToImageBitmap();
}

const post = (answer: ChartAnswer, transfer: Transferable[]): void => (self as unknown as { postMessage: (message: ChartAnswer, transfer: Transferable[]) => void }).postMessage(answer, transfer);

self.addEventListener('message', ({ data }: MessageEvent<ChartSetup | ChartOrder>) => {
  if (data.type === 'setup') {
    setup = data;
    radius = crownsOf(data.index.props);
    return;
  }
  draw(data).then((picture) => post({ id: data.id, picture }, [picture]), (error: unknown) => post({ id: data.id, error: String(error) }, []));
});
