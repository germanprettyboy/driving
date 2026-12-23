import { createRng, type Rng } from '../../src/core/rng.ts';
import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import { SurfaceGrid } from '../../src/map/surface-grid.ts';
import type { RoofSpec } from '../../src/map/roofs.ts';
import type { GameMap } from '../../src/map/types.ts';
import type { Point } from '../../src/physics/polygon.ts';
import { CATALOG } from '../project.ts';

/** A rectangle in metres. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const LAYERS = ['areas', 'roads', 'markings', 'buildings', 'barriers', 'props', 'spawns'] as const;
export type LayerName = (typeof LAYERS)[number];

type Properties = Record<string, number | string | boolean>;

/** One object of the Tiled map, already in pixels. */
export interface MapObject {
  id: number;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  visible: true;
  [more: string]: unknown;
}

export interface Placed extends Box {
  roof: string;
}

const px = (metres: number): number => Math.round(metres * M);

/** The growing map: what has been placed, and which square metres are taken. */
export class Site {
  readonly random: Rng;
  readonly layers = new Map<LayerName, MapObject[]>(LAYERS.map((name) => [name, []]));
  readonly buildings: Placed[] = [];
  readonly width: number;
  readonly height: number;
  private readonly taken: SurfaceGrid;
  private nextId = 1;

  constructor(width: number, height: number, seed: number) {
    this.width = width;
    this.height = height;
    this.random = createRng(seed);
    this.taken = new SurfaceGrid(width * M, height * M, '');
  }

  get objectCount(): number {
    return this.nextId;
  }

  private add(layer: LayerName, type: string, x: number, y: number, more: Record<string, unknown>, properties?: Properties): number {
    const id = this.nextId++;
    const listed = Object.entries(properties ?? {}).map(([name, value]) => ({
      name, type: typeof value === 'number' ? 'int' : typeof value === 'boolean' ? 'bool' : 'string', value,
    }));
    this.layers.get(layer)?.push({
      id, name: '', type, x: px(x), y: px(y), width: 0, height: 0, rotation: 0, visible: true, ...more,
      ...(listed.length > 0 ? { properties: listed } : {}),
    });
    return id;
  }

  point(layer: LayerName, type: string, x: number, y: number, rotation = 0, properties?: Properties): void {
    this.add(layer, type, x, y, { point: true, rotation }, properties);
  }

  /** `turned` rectangles have their first side at the bottom. */
  rectangle(layer: LayerName, type: string, { x0, y0, x1, y1 }: Box, turned = false, properties?: Properties): void {
    const size = { width: px(x1 - x0), height: px(y1 - y0) };
    if (turned) this.add(layer, type, x1, y1, { ...size, rotation: 180 }, properties);
    else this.add(layer, type, x0, y0, size, properties);
  }

  path(layer: LayerName, type: string, points: readonly Point[], closed: boolean, properties?: Properties): void {
    const [first] = points;
    const local = points.map(({ x, y }) => ({ x: px(x) - px(first.x), y: px(y) - px(first.y) }));
    this.add(layer, type, first.x, first.y, { [closed ? 'polygon' : 'polyline']: local }, properties);
  }

  /** Marks everything a loaded map has paved as taken. */
  takeGround(map: GameMap): void {
    for (const { polygons } of map.ground) for (const polygon of polygons) this.taken.paintPolygon(polygon, 'road');
  }

  takePolygon(points: readonly Point[], what: string): void {
    this.taken.paintPolygon(points.map(({ x, y }) => ({ x: x * M, y: y * M })), what);
  }

  take({ x0, y0, x1, y1 }: Box, what: string): void {
    this.takePolygon([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], what);
  }

  /** Like `take`, but only what nothing else has taken yet. */
  takeFree({ x0, y0, x1, y1 }: Box, what: string): void {
    for (let y = Math.floor(y0); y < y1; y++) {
      for (let x = Math.floor(x0); x < x1; x++) if (this.at(x + 0.5, y + 0.5) === '') this.take({ x0: x, y0: y, x1: x + 1, y1: y + 1 }, what);
    }
  }

  at(x: number, y: number): string {
    return this.taken.at(x * M, y * M);
  }

  isFree({ x0, y0, x1, y1 }: Box): boolean {
    if (x0 < 0 || y0 < 0 || x1 > this.width || y1 > this.height) return false;
    for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) if (this.at(x + 0.5, y + 0.5) !== '') return false;
    return true;
  }

  /** Whether a house fits: off everything that is paved or planted, and `apart` metres from other houses. */
  hasRoom(box: Box, apart: number): boolean {
    const { x0, y0, x1, y1 } = box;
    if (x0 < 1 || y0 < 1 || x1 > this.width - 1 || y1 > this.height - 1) return false;
    // Cells are taken when their middle is, so half a metre more is needed to be sure.
    for (let y = Math.floor(y0 - 0.6); y < y1 + 0.6; y++) {
      for (let x = Math.floor(x0 - 0.6); x < x1 + 0.6; x++) {
        const what = this.at(x + 0.5, y + 0.5);
        if (what !== '' && what !== 'building') return false;
      }
    }
    return !this.buildings.some((other) => other.x0 < x1 + apart && x0 < other.x1 + apart && other.y0 < y1 + apart && y0 < other.y1 + apart);
  }

  /** Whether the same roof stands closer than this many metres. */
  hasTwin(roof: string, { x0, y0, x1, y1 }: Box, distance: number): boolean {
    return this.buildings.some((other) => {
      if (other.roof !== roof) return false;
      const dx = Math.max(other.x0 - x1, x0 - other.x1, 0);
      const dy = Math.max(other.y0 - y1, y0 - other.y1, 0);
      return Math.hypot(dx, dy) < distance;
    });
  }

  /** Puts a finished roof with its top left corner at a place, moved on to the next whole pixel, and returns what it covers. */
  build(roof: RoofSpec, left: number, top: number, { turned = false, mirrored = false } = {}): Box {
    const [w, d] = [roof.width / M, roof.depth / M];
    const [x, y] = [Math.ceil((left + w / 2) * M - 1e-6) / M, Math.ceil((top + d / 2) * M - 1e-6) / M];
    const box = { x0: x - w / 2, y0: y - d / 2, x1: x + w / 2, y1: y + d / 2 };
    this.point('buildings', roof.id, x, y, turned ? 180 : 0, mirrored ? { mirrored } : undefined);
    this.buildings.push({ roof: roof.id, ...box });
    this.take(box, 'building');
    return box;
  }

  /** Free areas that hang together, with their outlines. Everything smaller than `least` square metres is left out. */
  blocks(least: number): Block[] {
    const seen = new Uint8Array(this.width * this.height);
    const blocks: Block[] = [];
    for (let start = 0; start < seen.length; start++) {
      const [sx, sy] = [start % this.width, Math.floor(start / this.width)];
      if (seen[start] || this.at(sx + 0.5, sy + 0.5) !== '') continue;
      const box = { x0: sx, y0: sy, x1: sx + 1, y1: sy + 1 };
      const queue = [start];
      seen[start] = 1;
      for (let i = 0; i < queue.length; i++) {
        const [x, y] = [queue[i] % this.width, Math.floor(queue[i] / this.width)];
        box.x0 = Math.min(box.x0, x);
        box.y0 = Math.min(box.y0, y);
        box.x1 = Math.max(box.x1, x + 1);
        box.y1 = Math.max(box.y1, y + 1);
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          const next = ny * this.width + nx;
          if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height || seen[next] || this.at(nx + 0.5, ny + 0.5) !== '') continue;
          seen[next] = 1;
          queue.push(next);
        }
      }
      if (queue.length >= least) blocks.push({ ...box, area: queue.length });
    }
    return blocks;
  }
}

export interface Block extends Box {
  /** Free square metres. */
  area: number;
}

export function roofSpec(id: string): RoofSpec {
  const roof = CATALOG.roofs.get(id);
  if (!roof) throw new Error(`There is no roof "${id}"`);
  return roof;
}

export function sizeOf(id: string): { w: number; d: number } {
  const { width, depth } = roofSpec(id);
  return { w: width / M, d: depth / M };
}
