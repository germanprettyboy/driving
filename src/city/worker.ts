import type { Catalog } from '../map/types.ts';
import { groundArt, type CityArt } from './art.ts';
import { ArtBundle, fetchBytes, inflate } from './bundle.ts';
import { buildTile, settleTile, transferables, type BuiltTile } from './build.ts';
import type { Texture } from './canvas.ts';
import { besideBlock, BLOCK, CityDrawer, REACH } from './draw.ts';
import { readFromPack, type CityIndex, type Tile } from './tile.ts';

export interface Setup {
  type: 'setup';
  /** Folder of the packs, with a slash at the end. */
  base: string;
  /** File with the pictures. */
  art: string;
  index: CityIndex;
  surfaces: Catalog['surfaces'];
  props: Catalog['props'];
}

/** Asks for a tile, or for the picture of a block of BLOCK x BLOCK px. Columns and rows count from the corner of the city. */
export type Order = { type: 'build'; id: number; column: number; row: number } | { type: 'draw'; id: number; column: number; row: number; inside: boolean };

export interface BlockPictures {
  ground: Uint8Array;
  roofs: Uint8Array | null;
  shade: Uint8Array | null;
  /** Where bridges hide what passes below. */
  decks: Uint8Array | null;
}

export type Answer = { id: number; tile?: BuiltTile; block?: BlockPictures; error?: string };

/** So many tiles and unzipped packs are remembered. */
const TILES = 20;
const PACKS = 4;
/** How well a bridge hides what is below it, up to 255. */
const DECK_HIDES = 219;

let setup: Setup;
let bundle: Promise<ArtBundle>;
let ground: Promise<CityArt['ground']>;
const props = new Map<number, { base: Texture; crown: Texture | null }>();
const loading = new Map<number, Promise<void>>();
const tiles = new Map<string, Promise<{ tile: Tile; drawer: CityDrawer }>>();
const packs = new Map<string, Promise<Uint8Array>>();

/** Looks something up, makes it if it is new, and forgets what was used longest ago. */
function remember<T>(store: Map<string, T>, key: string, most: number, make: () => T): T {
  const found = store.get(key) ?? make();
  store.delete(key);
  store.set(key, found);
  if (store.size > most) store.delete(store.keys().next().value as string);
  return found;
}

function propArt(kind: number): Promise<void> {
  let found = loading.get(kind);
  if (!found) {
    const load = async (): Promise<void> => {
      const { sprite, canopy } = setup.props[setup.index.props[kind]];
      const art = await bundle;
      const [base, crown] = await Promise.all([art.get(sprite), canopy ? art.get(canopy) : null]);
      props.set(kind, { base, crown });
    };
    loading.set(kind, found = load());
  }
  return found;
}

function tileAt(column: number, row: number): Promise<{ tile: Tile; drawer: CityDrawer }> {
  return remember(tiles, `${column} ${row}`, TILES, async () => {
    const { index, base } = setup;
    const across = index.pack / index.tile;
    const name = `${Math.floor(column / across) + index.left / index.pack}_${Math.floor(row / across) + index.top / index.pack}`;
    const data = await remember(packs, name, PACKS, async () => inflate(await fetchBytes(`${base}${name}.bin`), 'gzip'));
    const size = index.tile * 20;
    const tile = readFromPack(data, index, column, row, size);
    settleTile(tile, index, setup.props, size);
    // Loose things may be pushed about, so the game draws them itself.
    const isLoose = index.props.map((kind) => !setup.props[kind].fixed && !setup.props[kind].flat);
    const drawn: Tile = { ...tile, props: tile.props.filter(({ kind, raised }) => raised || !isLoose[kind]) };
    return { tile, drawer: new CityDrawer(drawn, size, { ground: await ground, props }) };
  });
}

async function draw(column: number, row: number, inside: boolean): Promise<BlockPictures> {
  const size = setup.index.tile * 20;
  const across = size / BLOCK;
  const [tileColumn, tileRow] = [Math.floor(column / across), Math.floor(row / across)];
  let { drawer } = await tileAt(tileColumn, tileRow);
  const [left, top] = [(column % across) * BLOCK, (row % across) * BLOCK];
  const { index } = setup;
  const [columns, rows] = [(index.right - index.left) / index.tile, (index.bottom - index.top) / index.tile];
  const beside = inside ? [] : besideBlock(left, top, size).map(([dx, dy]) => [tileColumn + dx, tileRow + dy]).filter(([x, y]) => x >= 0 && y >= 0 && x < columns && y < rows);
  for (const neighbour of await Promise.all(beside.map(([x, y]) => tileAt(x, y)))) drawer = drawer.withThings(neighbour.drawer, left, top);
  if (!inside) await Promise.all([...drawer.kindsAt(left, top, REACH)].map(propArt));
  const bytes = (pixels: Uint32Array | null): Uint8Array | null => pixels && new Uint8Array(pixels.buffer);
  return {
    ground: bytes(drawer.ground(left, top, inside)) as Uint8Array,
    roofs: inside ? null : bytes(drawer.roofs(left, top)),
    shade: inside ? null : bytes(drawer.shade(left, top)),
    decks: inside ? null : bytes(drawer.decks(left, top, DECK_HIDES)),
  };
}

const post = (answer: Answer, transfer: Transferable[]): void => (self as unknown as { postMessage: (message: Answer, transfer: Transferable[]) => void }).postMessage(answer, transfer);

self.addEventListener('message', ({ data }: MessageEvent<Setup | Order>) => {
  if (data.type === 'setup') {
    setup = data;
    bundle = ArtBundle.load(data.art);
    ground = bundle.then(async (art) => {
      const names = art.names.filter((name) => name.startsWith('ground/'));
      return groundArt(new Map(await Promise.all(names.map(async (name) => [name.slice(7), await art.get(name)] as const))), data.index.grounds);
    });
    return;
  }
  const { id, column, row } = data;
  const work = async (): Promise<void> => {
    if (data.type === 'build') {
      const { tile } = await tileAt(column, row);
      const built = buildTile(tile, setup.index, setup, setup.index.tile * 20);
      post({ id, tile: built }, transferables(built));
    } else {
      const block = await draw(column, row, data.inside);
      post({ id, block }, [block.ground, block.roofs, block.shade, block.decks].flatMap((list) => (list ? [list.buffer as ArrayBuffer] : [])));
    }
  };
  work().catch((error: unknown) => post({ id, error: String(error) }, []));
});
