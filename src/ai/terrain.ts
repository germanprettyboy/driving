import type { Bridge } from '../map/bridges.ts';
import type { Catalog, GameMap, SurfaceSpec } from '../map/types.ts';
import type { Body } from '../physics/body.ts';
import type { Point, Polygon } from '../physics/polygon.ts';

/** Edge of a cell in px, 2.5 m. */
export const CELL = 50;
/** Cost of a cell of clean asphalt. Other ground costs more, as it slows a car down. */
export const ROAD_COST = 10;
/** Cells whose middle is closer than this to a wall are closed: half a car and a hand's breadth. */
export const CLEARANCE = 25;
/** Extra cost right beside walls, and where loose things or parked cars stand. */
export const BESIDE_WALL = 7;
export const LOOSE = 14;
export const PARKED = 45;
export const MOST = 250;
/** How much worse pavements, lawns and yards are for them. */
export const OFF_STREET = 3.5;
/** From the side of a bridge to where the way below it begins, and how far apart such ways lie, in px. */
const BELOW = 75;
const WAYS_APART = 60;
/** No car gets through water or anything as slippery. */
const LEAST_GRIP = 0.3;

export function costOf({ grip, soft, rough, solid }: SurfaceSpec): number {
  if (solid || grip < LEAST_GRIP) return 0;
  return Math.round(ROAD_COST * (1 + soft * 12 + (1 - grip) * 1.2 + rough * 0.8));
}

/** Distance to a convex shape, a little too short beside its corners. */
function distance({ xs, ys, nxs, nys }: Polygon, x: number, y: number): number {
  let most = -Infinity;
  for (let i = 0; i < xs.length; i++) most = Math.max(most, (x - xs[i]) * nxs[i] + (y - ys[i]) * nys[i]);
  return most;
}

type Mover = Pick<Body, 'x' | 'y' | 'vx' | 'vy' | 'up' | 'span'> & Partial<Pick<Body, 'under'>>;

/** The ground as a driver in a hurry sees it: squares that let a car through, some faster than others. */
export class Terrain {
  readonly columns: number;
  readonly rows: number;
  /** Corner of the first cell in the world. */
  left = 0;
  top = 0;
  /** Cost to cross each cell, 0 where no car fits through. */
  readonly costs: Uint8Array;
  /** The same for drivers who leave the street only if there is no other way. */
  readonly streetCosts: Uint8Array;
  /** Ways below bridges. They lead from cell to cell without touching those in between, which belong to the road above. */
  readonly tunnels = new Map<number, { to: number; cost: number }[]>();
  /** Called when the cells begin to stand for other places, by so many columns and rows. */
  readonly onMove: ((columns: number, rows: number) => void)[] = [];
  /** 1 where a building blocks the view. */
  protected readonly tall: Uint8Array;

  constructor(columns: number, rows: number) {
    this.columns = columns;
    this.rows = rows;
    this.costs = new Uint8Array(columns * rows);
    this.streetCosts = new Uint8Array(columns * rows);
    this.tall = new Uint8Array(columns * rows);
  }

  /** Where a car is as far as ways are concerned: cars below a bridge are already at the end that they are heading for. */
  standing({ x, y }: Mover): Point {
    return { x, y };
  }

  cellAt(x: number, y: number): number {
    const column = Math.min(Math.max(Math.floor((x - this.left) / CELL), 0), this.columns - 1);
    const row = Math.min(Math.max(Math.floor((y - this.top) / CELL), 0), this.rows - 1);
    return row * this.columns + column;
  }

  middleOf(cell: number): Point {
    return { x: this.left + ((cell % this.columns) + 0.5) * CELL, y: this.top + (Math.floor(cell / this.columns) + 0.5) * CELL };
  }

  isOpen(x: number, y: number): boolean {
    return this.costs[this.cellAt(x, y)] > 0;
  }

  /** The open cell nearest to a place, for cars that lean against a wall. -1 if there is none around. */
  openNear(x: number, y: number): number {
    const cell = this.cellAt(x, y);
    if (this.costs[cell] > 0) return cell;
    const [column, row] = [cell % this.columns, Math.floor(cell / this.columns)];
    let [best, nearest] = [-1, Infinity];
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const [c, r] = [column + dx, row + dy];
        if (c < 0 || r < 0 || c >= this.columns || r >= this.rows || this.costs[r * this.columns + c] === 0) continue;
        const away = Math.hypot(this.left + (c + 0.5) * CELL - x, this.top + (r + 0.5) * CELL - y);
        if (away < nearest) [best, nearest] = [r * this.columns + c, away];
      }
    }
    return best;
  }

  /** Cost of the straight way between two places, Infinity if something is in between. */
  straight(ax: number, ay: number, bx: number, by: number, costs = this.costs): number {
    const length = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(Math.ceil(length / (CELL / 2)), 1);
    let sum = 0;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cost = costs[this.cellAt(ax + (bx - ax) * t, ay + (by - ay) * t)];
      if (cost === 0) return Infinity;
      sum += cost;
    }
    return ((sum / (steps + 1)) * length * 10) / CELL;
  }

  /** Whether somebody at one place sees the other. Houses hide, fences and trees do not. */
  sees(ax: number, ay: number, bx: number, by: number): boolean {
    const steps = Math.max(Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)), 1);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.tall[this.cellAt(ax + (bx - ax) * t, ay + (by - ay) * t)] === 1) return false;
    }
    return true;
  }

  /** Links two places as if there were nothing in between. */
  protected link(p: Point, q: Point, cost: number): void {
    const [first, last] = [this.openNear(p.x, p.y), this.openNear(q.x, q.y)];
    if (first < 0 || last < 0 || first === last) return;
    for (const [here, there] of [[first, last], [last, first]]) {
      const known = this.tunnels.get(here);
      if (known) known.push({ to: there, cost });
      else this.tunnels.set(here, [{ to: there, cost }]);
    }
  }
}

/** The whole of a map that was loaded at once. */
export class MapTerrain extends Terrain {
  private readonly mouths: { bridge: Bridge; ends: [Point, Point] }[] = [];

  constructor(map: GameMap, { surfaces, props }: Catalog, parked: readonly Polygon[]) {
    super(Math.ceil(map.width / CELL), Math.ceil(map.height / CELL));
    const bySurface = new Map(Object.entries(surfaces).map(([name, spec]) => [name, costOf(spec)]));
    for (let row = 0; row < this.rows; row++) {
      for (let column = 0; column < this.columns; column++) {
        const name = map.surfaces.at((column + 0.5) * CELL, (row + 0.5) * CELL);
        this.costs[row * this.columns + column] = bySurface.get(name) ?? ROAD_COST;
        if (surfaces[name]?.solid) this.tall[row * this.columns + column] = 1;
      }
    }
    for (const { kind, x, y, raised } of map.props) if (!raised && !props[kind].fixed && !props[kind].flat) this.addCost(this.cellAt(x, y), LOOSE);
    for (const shape of parked) this.near(shape, CLEARANCE, (cell) => this.addCost(cell, PARKED));
    const beside: number[] = [];
    for (const shape of map.colliders) {
      if (shape.level === -1) continue;
      this.near(shape, CLEARANCE + CELL, (cell, away) => {
        if (away < CLEARANCE) this.costs[cell] = 0;
        else beside.push(cell);
      });
    }
    for (const cell of new Set(beside)) this.addCost(cell, BESIDE_WALL);
    for (const { parts } of map.buildings) {
      for (const part of parts) this.fill(part);
    }
    const streets = new Set(['gutter', ...map.roads.filter(({ kind }) => kind !== 'pedestrian').map(({ surface }) => surface)]);
    this.costs.forEach((cost, cell) => {
      const { x, y } = this.middleOf(cell);
      this.streetCosts[cell] = streets.has(map.surfaces.at(x, y)) ? cost : Math.min(cost * OFF_STREET, MOST);
    });
    for (const bridge of map.bridges) this.dig(bridge);
  }

  /** Links both sides of a bridge along the road below. */
  private dig(bridge: Bridge): void {
    const { over, under, x, y, half, from, to } = bridge;
    const { s } = under.path.project(x, y);
    const [a, b] = [over.path.at((from + to) / 2), under.path.at(s)];
    const sine = Math.abs(a.dx * b.dy - a.dy * b.dx);
    const way = (offset: number): [Point, Point] => {
      // Slanted bridges begin sooner on one side of the road below than on the other.
      const shift = offset * (a.dx * b.dx + a.dy * b.dy) / (a.dx * b.dy - a.dy * b.dx);
      const reach = (half + BELOW) / sine;
      return [under.path.beside(s + shift - reach, offset), under.path.beside(s + shift + reach, offset)];
    };
    const wide = under.section.half - 30;
    const { medianHalf } = under.section;
    for (let offset = -wide; offset <= wide; offset += WAYS_APART) {
      if (medianHalf > 0 && Math.abs(offset) < medianHalf + 30) continue;
      const [p, q] = way(offset);
      this.link(p, q, Math.round((Math.hypot(q.x - p.x, q.y - p.y) / CELL) * ROAD_COST * 10));
    }
    this.mouths.push({ bridge, ends: way(medianHalf > 0 ? (medianHalf + under.section.half) / 2 : 0) });
  }

  /** Where a car is as far as ways are concerned: cars below a bridge are already at the end that they are heading for. */
  override standing({ x, y, vx, vy, up, span }: Mover): Point {
    if (up || !span) return { x, y };
    for (const { bridge: { over, from, to, half }, ends } of this.mouths) {
      const { s, offset } = over.path.project(x, y);
      if (s < from || s > to || Math.abs(offset) > half + CLEARANCE) continue;
      const ahead = (end: Point): number => (end.x - x) * vx + (end.y - y) * vy - Math.hypot(end.x - x, end.y - y) * 0.1;
      return ahead(ends[0]) > ahead(ends[1]) ? ends[0] : ends[1];
    }
    return { x, y };
  }

  private addCost(cell: number, cost: number): void {
    if (this.costs[cell] > 0) this.costs[cell] = Math.min(this.costs[cell] + cost, MOST);
  }

  private near(shape: Polygon, reach: number, visit: (cell: number, away: number) => void): void {
    const x0 = Math.max(Math.floor((shape.minX - reach) / CELL), 0);
    const x1 = Math.min(Math.floor((shape.maxX + reach) / CELL), this.columns - 1);
    const y0 = Math.max(Math.floor((shape.minY - reach) / CELL), 0);
    const y1 = Math.min(Math.floor((shape.maxY + reach) / CELL), this.rows - 1);
    for (let row = y0; row <= y1; row++) {
      for (let column = x0; column <= x1; column++) {
        const away = distance(shape, (column + 0.5) * CELL, (row + 0.5) * CELL);
        if (away < reach) visit(row * this.columns + column, away);
      }
    }
  }

  /** Marks the cells whose middle lies inside a ground plan of any shape. */
  private fill(points: readonly Point[]): void {
    const ys = points.map(({ y }) => y);
    const y0 = Math.max(Math.floor(Math.min(...ys) / CELL), 0);
    const y1 = Math.min(Math.floor(Math.max(...ys) / CELL), this.rows - 1);
    for (let row = y0; row <= y1; row++) {
      const y = (row + 0.5) * CELL;
      const crossings = points.flatMap((a, i) => {
        const b = points[(i + 1) % points.length];
        return a.y > y === b.y > y ? [] : [a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)];
      }).sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const last = Math.min(Math.ceil(crossings[i + 1] / CELL - 0.5), this.columns);
        for (let column = Math.max(Math.ceil(crossings[i] / CELL - 0.5), 0); column < last; column++) this.tall[row * this.columns + column] = 1;
      }
    }
  }
}
