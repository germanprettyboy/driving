import { CELL, ROAD_COST, Terrain } from '../ai/terrain.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Body } from '../physics/body.ts';
import type { Point } from '../physics/polygon.ts';
import type { Levels } from '../sim/levels.ts';
import { distanceToSegment } from '../map/shape.ts';
import { FLAG, type BuiltTile } from './build.ts';
import { Hills } from './hills.ts';

/** Tiles by their place, and what lies where on them. */
export class CityGround implements Levels {
  readonly names: readonly string[];
  readonly tiles = new Map<number, BuiltTile>();
  private readonly hills = new Map<number, Hills>();
  private readonly size: number;
  private last: BuiltTile | undefined;

  constructor(names: readonly string[], size: number) {
    this.names = names;
    this.size = size;
  }

  static key(column: number, row: number): number {
    return row * 4096 + column;
  }

  add(tile: BuiltTile): void {
    this.tiles.set(CityGround.key(tile.column, tile.row), tile);
    this.hills.set(CityGround.key(tile.column, tile.row), new Hills(tile.heights));
  }

  find(column: number, row: number): BuiltTile | undefined {
    return this.tiles.get(CityGround.key(column, row));
  }

  remove(tile: BuiltTile): void {
    this.tiles.delete(CityGround.key(tile.column, tile.row));
    this.hills.delete(CityGround.key(tile.column, tile.row));
    this.last = undefined;
  }

  /** Metres that the land rises per metre to the right and downwards on the map. */
  slopeAt(x: number, y: number): Point {
    const [column, row] = [Math.floor(x / this.size), Math.floor(y / this.size)];
    return this.hills.get(CityGround.key(column, row))?.slope(x - column * this.size, y - row * this.size) ?? { x: 0, y: 0 };
  }

  /** What one sees from above: bridges before the ground below them. */
  at(x: number, y: number): string {
    const tile = this.tileAt(x, y);
    if (!tile) return 'grass';
    const cell = this.cellIn(tile, x, y);
    const top = tile.tops?.[cell] ?? 0;
    return this.names[top > 0 ? top - 1 : tile.surfaces[cell]];
  }

  flagsAt(x: number, y: number): number {
    const tile = this.tileAt(x, y);
    return tile?.flags ? tile.flags[this.cellIn(tile, x, y)] : 0;
  }

  update(body: Body, fresh = false): void {
    const { x, y } = body;
    const flags = this.flagsAt(x, y);
    if (flags === 0 && !body.under && !body.up) {
      body.span = false;
      return;
    }
    /** Whoever drives along the very edge is still on it. */
    const near = (flag: number): boolean => (flags & flag) !== 0
      || ((this.flagsAt(x + M, y) | this.flagsAt(x - M, y) | this.flagsAt(x, y + M) | this.flagsAt(x, y - M)) & flag) !== 0;
    body.under = body.under ? near(FLAG.tube | FLAG.down) : (flags & FLAG.down) !== 0;
    body.up = !body.under && ((flags & FLAG.up) !== 0 || (body.up ? near(FLAG.deck) : fresh && (flags & FLAG.deck) !== 0));
    body.span = (flags & FLAG.span) !== 0;
  }

  /** Whether something is out of sight in a tunnel, and not only on the way into it. */
  isInTube({ x, y, under }: Pick<Body, 'x' | 'y' | 'under'>): boolean {
    return under && (this.flagsAt(x, y) & FLAG.tube) !== 0;
  }

  /** Whether a body is in the way of those who come along its place on a level: -1 in a tunnel, 1 on a bridge, 0 on the ground. On a ramp it is in the way of both. */
  blocks({ x, y, up, under }: Body, level: number): boolean {
    const flags = this.flagsAt(x, y);
    if (under || level < 0) return (flags & FLAG.down) !== 0 || under === level < 0;
    return (flags & FLAG.deck) === 0 || (flags & FLAG.up) !== 0 || up === level > 0;
  }

  below({ x, y, up, span, under }: Body): string | null {
    if (under) return 'asphalt';
    if (up || !span) return null;
    const tile = this.tileAt(x, y);
    return tile ? this.names[tile.surfaces[this.cellIn(tile, x, y)]] : null;
  }

  private tileAt(x: number, y: number): BuiltTile | undefined {
    const [column, row] = [Math.floor(x / this.size), Math.floor(y / this.size)];
    if (this.last?.column !== column || this.last.row !== row) this.last = this.tiles.get(CityGround.key(column, row));
    return this.last;
  }

  private cellIn({ column, row }: BuiltTile, x: number, y: number): number {
    return Math.floor((y - row * this.size) / M) * (this.size / M) + Math.floor((x - column * this.size) / M);
  }
}

/** Edge of the part of the city that drivers in a hurry know, in cells, and in which steps it moves along with the player. */
const WINDOW = 480;
const STEP = 40;

/** A window onto the cells of the city that travels with the player. */
export class CityTerrain extends Terrain {
  private readonly ground: CityGround;
  private readonly size: number;

  constructor(ground: CityGround, size: number) {
    super(WINDOW, WINDOW);
    this.ground = ground;
    this.size = size;
    this.left = this.top = -Infinity;
  }

  /** Moves the window if the player came too far from its middle. Tells whether it did. */
  follow(x: number, y: number): boolean {
    const half = (WINDOW / 2) * CELL;
    if (Math.abs(x - this.left - half) < STEP * CELL && Math.abs(y - this.top - half) < STEP * CELL) return false;
    const place = (value: number): number => (Math.round(value / (STEP * CELL)) - WINDOW / STEP / 2) * STEP * CELL;
    const [left, top] = [place(x), place(y)];
    const [columns, rows] = [(left - this.left) / CELL, (top - this.top) / CELL];
    this.left = left;
    this.top = top;
    this.fill();
    for (const tell of this.onMove) tell(Math.max(Math.min(columns, WINDOW), -WINDOW), Math.max(Math.min(rows, WINDOW), -WINDOW));
    return true;
  }

  /** Copies all cells anew, after a move or when a tile arrived. */
  fill(): void {
    if (this.left === -Infinity) return;
    for (const list of [this.costs, this.streetCosts, this.tall]) list.fill(0);
    this.tunnels.clear();
    const cells = this.size / CELL;
    const [left, top] = [this.left / CELL, this.top / CELL];
    for (const tile of this.ground.tiles.values()) {
      const [x, y] = [tile.column * cells - left, tile.row * cells - top];
      const [from, to] = [Math.max(x, 0), Math.min(x + cells, WINDOW)];
      if (from >= to) continue;
      for (let row = Math.max(y, 0); row < Math.min(y + cells, WINDOW); row++) {
        const start = (row - y) * cells + from - x;
        const at = row * WINDOW + from;
        this.costs.set(tile.costs.subarray(start, start + to - from), at);
        this.streetCosts.set(tile.streetCosts.subarray(start, start + to - from), at);
        this.tall.set(tile.tall.subarray(start, start + to - from), at);
      }
    }
    for (const { ax, ay, bx, by, length } of this.underpasses()) {
      if (this.holds(ax, ay) && this.holds(bx, by)) this.link({ x: ax, y: ay }, { x: bx, y: by }, Math.round((length / CELL) * ROAD_COST * 10));
    }
  }

  override standing({ x, y, vx, vy, up, span, under }: Pick<Body, 'x' | 'y' | 'vx' | 'vy' | 'up' | 'span'> & { under?: boolean }): Point {
    if (!under && (up || !span || (this.ground.flagsAt(x, y) & FLAG.deck) === 0)) return { x, y };
    let [best, nearest]: [Point | null, number] = [null, Infinity];
    for (const { ax, ay, bx, by, half } of this.underpasses()) {
      const [a, b] = [{ x: ax, y: ay }, { x: bx, y: by }];
      const away = distanceToSegment(x, y, a, b);
      if (away >= nearest || (!under && away > half + M)) continue;
      const ahead = (end: Point): number => (end.x - x) * vx + (end.y - y) * vy - Math.hypot(end.x - x, end.y - y) * 0.1;
      [best, nearest] = [ahead(a) > ahead(b) ? a : b, away];
    }
    return best ?? { x, y };
  }

  private holds(x: number, y: number): boolean {
    return x >= this.left && y >= this.top && x < this.left + WINDOW * CELL && y < this.top + WINDOW * CELL;
  }

  private *underpasses(): Iterable<BuiltTile['underpasses'][number]> {
    for (const { underpasses } of this.ground.tiles.values()) yield* underpasses;
  }
}
