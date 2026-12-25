import type { CityIndex } from '../city/tile.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { GameMap } from '../map/types.ts';
import { isClose, type Gazetteer, type Piece, spanOf } from './atlas.ts';
import { paintSmall, type Pen } from './paint.ts';
import type { ChartAnswer, ChartSetup } from './worker.ts';

export interface PieceSource {
  /** Metres. */
  readonly width: number;
  readonly height: number;
  /** Pictures that are there, the coarse ones first. */
  ready(): Iterable<{ piece: Piece; picture: ImageBitmap }>;
  /** Asks for pieces that are wanted now, most urgent first; earlier wishes are forgotten. */
  want(pieces: readonly Piece[]): void;
  /** Called when a new picture has come. */
  onChange: () => void;
  /** Whether pieces are wanted in a hurry, while the big map is open. */
  hurry: boolean;
}

/** The small map needs one, the big one both. */
const HANDS = 2;
/** So many bytes of pictures are kept, less on a phone. */
const MEMORY = 220e6;
const MEMORY_SMALL = 110e6;

const nameOf = ({ scale, column, row }: Piece): string => `${scale} ${column} ${row}`;

/** Pieces of the city, drawn by workers of their own while the map is open. */
export class CityPieces implements PieceSource {
  readonly width: number;
  readonly height: number;
  onChange = (): void => {};
  hurry = false;
  private readonly setup: ChartSetup;
  private readonly workers: { worker: Worker; busy: number }[] = [];
  private readonly pictures = new Map<string, { piece: Piece; picture: ImageBitmap }>();
  private readonly asked = new Map<number, { name: string; piece: Piece; hand: number }>();
  private readonly failed = new Set<string>();
  private wishes: Piece[] = [];
  private nextId = 1;

  constructor(base: string, index: CityIndex, { unit }: Gazetteer) {
    this.setup = { type: 'setup', base, index, unit };
    this.width = index.right - index.left;
    this.height = index.bottom - index.top;
  }

  ready(): Iterable<{ piece: Piece; picture: ImageBitmap }> {
    return [...this.pictures.values()].sort((a, b) => b.piece.scale - a.piece.scale);
  }

  want(pieces: readonly Piece[]): void {
    this.wishes = pieces.filter((piece) => {
      const name = nameOf(piece);
      const found = this.pictures.get(name);
      if (!found) return !this.failed.has(name);
      // What is looked at now is forgotten last.
      this.pictures.delete(name);
      this.pictures.set(name, found);
      return false;
    });
    this.serve();
  }

  private serve(): void {
    while (this.workers.length < (this.hurry ? HANDS : 1)) {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.addEventListener('message', ({ data }: MessageEvent<ChartAnswer>) => this.take(data));
      worker.postMessage(this.setup);
      this.workers.push({ worker, busy: 0 });
    }
    const asked = new Set([...this.asked.values()].map(({ name }) => name));
    for (const piece of this.wishes) {
      if (asked.has(nameOf(piece))) continue;
      // Neighbours that come out of one pack go to the same hand, which then unpacks it only once.
      const { index } = this.setup;
      const span = spanOf(piece.scale);
      const hand = isClose(piece.scale)
        ? (Math.floor((piece.column * span) / index.pack) + Math.floor((piece.row * span) / index.pack)) % this.workers.length
        : this.workers.length < 2 || this.workers[0].busy <= this.workers[1].busy ? 0 : 1;
      if (this.workers[hand].busy >= 2) continue;
      const id = this.nextId++;
      this.workers[hand].busy++;
      this.asked.set(id, { name: nameOf(piece), piece, hand });
      this.workers[hand].worker.postMessage({ type: 'draw', id, ...piece });
    }
  }

  private take({ id, picture, error }: ChartAnswer): void {
    const order = this.asked.get(id);
    if (!order) return;
    this.asked.delete(id);
    this.workers[order.hand].busy--;
    if (picture) this.pictures.set(order.name, { piece: order.piece, picture });
    else {
      console.warn('A piece of the map is missing', error);
      this.failed.add(order.name);
    }
    this.wishes = this.wishes.filter((piece) => nameOf(piece) !== order.name);
    this.tidy();
    this.serve();
    this.onChange();
  }

  private tidy(): void {
    const most = Math.min(window.innerWidth, window.innerHeight) < 600 ? MEMORY_SMALL : MEMORY;
    let bytes = 0;
    for (const { picture } of this.pictures.values()) bytes += picture.width * picture.height * 4;
    for (const [name, { piece, picture }] of this.pictures) {
      if (bytes < most) break;
      // The coarsest ones stay, so that there is always something to see.
      if (piece.scale >= 32) continue;
      bytes -= picture.width * picture.height * 4;
      picture.close();
      this.pictures.delete(name);
    }
  }
}

/** A small map is drawn once, as a single piece. */
export class SmallPieces implements PieceSource {
  readonly width: number;
  readonly height: number;
  onChange = (): void => {};
  hurry = false;
  private readonly map: GameMap;
  private picture: ImageBitmap | null = null;

  constructor(map: GameMap) {
    this.map = map;
    this.width = map.width / M;
    this.height = map.height / M;
  }

  ready(): Iterable<{ piece: Piece; picture: ImageBitmap }> {
    return this.picture ? [{ piece: { scale: 0, column: 0, row: 0 }, picture: this.picture }] : [];
  }

  want(): void {
    if (this.picture) return;
    const zoom = Math.min(4096 / Math.max(this.width, this.height), 4);
    const canvas = new OffscreenCanvas(Math.ceil(this.width * zoom), Math.ceil(this.height * zoom));
    const pen = canvas.getContext('2d') as Pen;
    pen.setTransform(zoom / M, 0, 0, zoom / M, 0, 0);
    paintSmall(pen, this.map);
    this.picture = canvas.transferToImageBitmap();
  }
}
