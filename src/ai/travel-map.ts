import type { Point } from '../physics/polygon.ts';
import { CELL, type Terrain } from './terrain.ts';

/** Costs that differ by less than this are settled together. */
const BUCKET = 100;
const UNKNOWN = 0x7fffffff;
/** A shortcut may cost this much more than the way from cell to cell, which is only as good as eight directions allow. */
const SHORTCUT = 1.02;

/**
 * How far every place is from one goal, as a car drives. One such map leads any number of cars to the goal, whatever lies
 * between: streets, ramps, parks and gaps between houses. It is worked out a piece at a time, so that no frame has to wait for it.
 */
export class TravelMap {
  private readonly terrain: Terrain;
  private costs: Int32Array;
  private draft: Int32Array;
  private buckets: number[][] = [];
  private bucket = 0;
  private limit = 0;
  private busy = false;
  private goalOfDraft: Point = { x: 0, y: 0 };
  private ground: Uint8Array;
  private groundOfDraft: Uint8Array;
  /** Where the finished map leads; null before the first one is done. */
  goal: Point | null = null;

  constructor(terrain: Terrain) {
    this.terrain = terrain;
    terrain.onMove.push((columns, rows) => this.shift(columns, rows));
    this.ground = this.groundOfDraft = terrain.costs;
    this.costs = new Int32Array(terrain.costs.length).fill(UNKNOWN);
    this.draft = new Int32Array(terrain.costs.length).fill(UNKNOWN);
  }

  get working(): boolean {
    return this.busy;
  }

  forget(): void {
    this.goal = null;
    this.busy = false;
    this.costs.fill(UNKNOWN);
  }

  /** Starts a new map up to `limit`; the old one stays in use until the new one is finished. `anywhere` also leads across lawns. */
  begin(goal: Point, limit: number, anywhere = false): void {
    const cell = this.terrain.openNear(goal.x, goal.y);
    if (cell < 0) return;
    this.draft.fill(UNKNOWN);
    this.draft[cell] = 0;
    this.buckets = [[cell]];
    this.bucket = 0;
    this.limit = limit;
    this.goalOfDraft = { ...goal };
    this.groundOfDraft = anywhere ? this.terrain.costs : this.terrain.streetCosts;
    this.busy = true;
  }

  /** Works on the map for about `count` cells. */
  advance(count: number): void {
    if (!this.busy) return;
    const { draft, buckets, groundOfDraft: costs } = this;
    const { columns, rows, tunnels } = this.terrain;
    while (count > 0) {
      const list = buckets[this.bucket];
      if (!list || list.length === 0) {
        this.bucket++;
        if (this.bucket * BUCKET > this.limit || this.bucket > buckets.length) {
          this.finish();
          return;
        }
        continue;
      }
      const cell = list.pop() as number;
      const cost = draft[cell];
      // It was reached on a cheaper way in the meantime.
      if (Math.floor(cost / BUCKET) < this.bucket) continue;
      count--;
      for (const { to, cost: more } of tunnels.get(cell) ?? []) {
        const total = cost + more;
        if (total >= draft[to]) continue;
        draft[to] = total;
        (buckets[Math.floor(total / BUCKET)] ??= []).push(to);
      }
      const column = cell % columns;
      const row = (cell - column) / columns;
      for (let dy = -1; dy <= 1; dy++) {
        if (row + dy < 0 || row + dy >= rows) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || column + dx < 0 || column + dx >= columns) continue;
          const next = cell + dy * columns + dx;
          const own = costs[next];
          if (own === 0) continue;
          const diagonal = dx !== 0 && dy !== 0;
          // Nobody drives across the corner of a wall.
          if (diagonal && (costs[cell + dx] === 0 || costs[cell + dy * columns] === 0)) continue;
          const total = cost + own * (diagonal ? 14 : 10);
          if (total >= draft[next]) continue;
          draft[next] = total;
          const place = Math.floor(total / BUCKET);
          (buckets[place] ??= []).push(next);
        }
      }
    }
  }

  /** Cost of the way from a place to the goal, Infinity where no way was found. */
  from(x: number, y: number): number {
    const cell = this.goal ? this.terrain.openNear(x, y) : -1;
    return cell < 0 || this.costs[cell] === UNKNOWN ? Infinity : this.costs[cell];
  }

  /** Corners of the way from a place towards the goal, at most `reach` px of it. Empty if there is none. */
  way(x: number, y: number, reach: number): Point[] {
    const { goal, terrain, costs } = this;
    let cell = terrain.openNear(x, y);
    if (!goal || cell < 0 || costs[cell] === UNKNOWN) return [];
    const cells = [cell];
    // Ends of ways below bridges, which nobody may cut short.
    const fixed: number[] = [];
    for (let left = reach / CELL; left > 0 && costs[cell] > 0; left--) {
      const next = this.down(cell);
      const [dx, dy] = [Math.abs((next % terrain.columns) - (cell % terrain.columns)), Math.abs(Math.floor(next / terrain.columns) - Math.floor(cell / terrain.columns))];
      if (Math.max(dx, dy) > 1) {
        fixed.push(cells.length - 1);
        left -= Math.max(dx, dy);
      }
      cell = next;
      cells.push(cell);
    }
    const arrives = costs[cell] === 0;
    const places = cells.map((c) => terrain.middleOf(c));
    if (arrives) places[places.length - 1] = { ...goal };
    // Pulls the string tight, as long as the straight line costs no more than the way around.
    const corners: Point[] = [];
    let from = { x, y };
    let at = 0;
    while (at < places.length - 1) {
      let next = at + 1;
      const stop = fixed.find((place) => place >= at) ?? places.length - 1;
      for (let probe = Math.min(at + 48, stop); probe > at + 1; probe = at + ((probe - at) >> 1)) {
        const known = costs[cells[at]] - costs[cells[probe]];
        if (this.straight(from, places[probe]) <= known * SHORTCUT + 60) {
          next = probe;
          break;
        }
      }
      from = places[next];
      corners.push(from);
      at = next;
    }
    return corners;
  }

  /** Cost of the straight way by the same measure, Infinity if something is in between. */
  straight(a: Point, b: Point): number {
    return this.terrain.straight(a.x, a.y, b.x, b.y, this.ground);
  }

  private down(cell: number): number {
    const { columns, rows, costs: open, tunnels } = this.terrain;
    const column = cell % columns;
    const row = (cell - column) / columns;
    let [best, least] = [cell, this.costs[cell]];
    for (let dy = -1; dy <= 1; dy++) {
      if (row + dy < 0 || row + dy >= rows) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (column + dx < 0 || column + dx >= columns) continue;
        const next = cell + dy * columns + dx;
        if (this.costs[next] >= least) continue;
        if (dx !== 0 && dy !== 0 && (open[cell + dx] === 0 || open[cell + dy * columns] === 0)) continue;
        [best, least] = [next, this.costs[next]];
      }
    }
    for (const { to } of tunnels.get(cell) ?? []) if (this.costs[to] < least) [best, least] = [to, this.costs[to]];
    return best;
  }

  /** The ground moved below the map: every known cost goes with its place, and an unfinished map starts anew. */
  private shift(columns: number, rows: number): void {
    const { draft, costs, terrain } = this;
    draft.fill(UNKNOWN);
    const width = terrain.columns - Math.abs(columns);
    for (let row = Math.max(-rows, 0); row < Math.min(terrain.rows - rows, terrain.rows) && width > 0; row++) {
      const from = (row + rows) * terrain.columns + Math.max(columns, 0);
      draft.set(costs.subarray(from, from + width), row * terrain.columns + Math.max(-columns, 0));
    }
    [this.costs, this.draft] = [draft, costs];
    this.busy = false;
    this.buckets = [];
  }

  private finish(): void {
    this.busy = false;
    this.buckets = [];
    this.goal = this.goalOfDraft;
    this.ground = this.groundOfDraft;
    [this.costs, this.draft] = [this.draft, this.costs];
  }
}
