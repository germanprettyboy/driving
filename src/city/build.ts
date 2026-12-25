import { BESIDE_WALL, CELL, CLEARANCE, costOf, LOOSE, MOST, OFF_STREET, PARKED, ROAD_COST } from '../ai/terrain.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { distanceToSegment } from '../map/shape.ts';
import type { Catalog, PropSpec } from '../map/types.ts';
import { boxPoints, type Point } from '../physics/polygon.ts';
import { noise } from './canvas.ts';
import { lightsOfTile, type TileLights } from './lights.ts';
import { hedgeOf } from './hedges.ts';
import { convexPieces, fillCells } from './shapes.ts';
import { HOUSE, TREE, type CityIndex, type LaneEdge, type Rings, type Tile, type TileTree, type Track, type Underpass } from './tile.ts';
import { stemOf } from './trees.ts';

/** What the ground of each square metre is good for, besides its surface. */
export const FLAG = {
  /** On a bridge, and on the way up to one. */
  deck: 1, up: 2,
  /** In a tunnel below, and on the way down into one. */
  tube: 4, down: 8,
  /** Close to a bridge, so that something may be above or below. */
  span: 16,
} as const;

/** Things become real in squares of this many px. */
export const CHUNK = 2000;
/** Cars that stand at the kerb count as this long and wide for those who look for a way. */
const CAR = { length: 90, width: 38 };
interface Wall {
  half: number;
  level?: 1 | 2;
}
/** Half the thickness of what stands in the way, in px. Too thin and a fast car would get through. */
const WALLS: Record<string, Wall> = {
  fence: { half: 4 }, rail_fence: { half: 4 }, wall: { half: 6 }, guard: { half: 5 }, parapet: { half: 6, level: 1 }, tunnel_wall: { half: 8, level: 2 }, portal: { half: 10 },
  noise_wall: { half: 5 }, panels: { half: 28 }, vines: { half: 5 },
};
const LONGEST = 60 * M;
/** Distance between the trees of a forest and between shrubs, in px. */
const TREES = 116;
const SHRUBS = 66;
/** No crown is wider, in px. */
const WIDEST = 20 * M;
/** Crowns of a wood are measured too narrow where they meet, for nobody sees from the air where one ends. They reach as far as the nearest trees let them, but not farther than this, in px. */
const NEAREST = 3;
const BROADEST = 11 * M;
/** Up to this width of its crown a tree gets one of the pictures there are. */
const SMALL = 5.3 * M;

/** From the middle of the rails to the middle of a parked car: half a tram, half a car and a hand's breadth. */
const BESIDE_RAILS = 2.45 * M;

/** A tile as the simulation needs it. Everything is flat, so that it can be handed over by a worker without copying. */
export interface BuiltTile extends TileLights {
  column: number;
  row: number;
  /** Number in `CityIndex.surfaces` and `FLAG`s for each square metre. `tops` is what lies on bridges, null where there are none. */
  surfaces: Uint8Array;
  tops: Uint8Array | null;
  flags: Uint8Array | null;
  /** See `Terrain`. */
  costs: Uint8Array;
  streetCosts: Uint8Array;
  tall: Uint8Array;
  /** Corners of all solid shapes in px of the tile, where the corners of each one end, and on which level it is (0 for all). */
  corners: Float32Array;
  ends: Uint32Array;
  levels: Int8Array;
  /** Kind, x, y and angle of loose things; x, y and angle of parked cars. */
  loose: Float32Array;
  cars: Float32Array;
  /** Where the things of each chunk begin, with one more entry at the end. */
  shapeStarts: Uint32Array;
  looseStarts: Uint32Array;
  carStarts: Uint32Array;
  edges: LaneEdge[];
  tracks: Track[];
  underpasses: Underpass[];
  /** See `Hills`. */
  heights: Int16Array;
}

export function transferables(tile: BuiltTile): ArrayBuffer[] {
  return Object.values(tile).flatMap((value) => (ArrayBuffer.isView(value) ? [value.buffer as ArrayBuffer] : []));
}

/** Plants what grows between the trees that were seen from the air: in a forest only the highest ones are, and of scrub nothing at all. The same place always gets the same plant. */
function plantWild(tile: Tile, size: number): void {
  if (tile.woods.length + tile.scrub.length === 0) return;
  const known = new Map<number, TileTree[]>();
  const cellAt = (x: number, y: number): number => Math.floor(y / WIDEST) * 1000 + Math.floor(x / WIDEST);
  for (const tree of tile.trees) {
    const cell = cellAt(tree.x, tree.y);
    const list = known.get(cell);
    if (list) list.push(tree);
    else known.set(cell, [tree]);
  }
  const hasRoom = (x: number, y: number, crown: number): boolean => {
    for (const dy of [-WIDEST, 0, WIDEST]) {
      for (const dx of [-WIDEST, 0, WIDEST]) {
        for (const other of known.get(cellAt(x + dx, y + dy)) ?? []) if ((other.x - x) ** 2 + (other.y - y) ** 2 < ((other.crown + crown) * 0.4) ** 2) return false;
      }
    }
    return true;
  };
  const [left, top] = [tile.column * size, tile.row * size];
  const maskOf = (rings: Rings): Uint8Array => {
    const mask = new Uint8Array((size / M) ** 2);
    fillCells(rings, M, size / M, (from, to) => mask.fill(1, from, to));
    return mask;
  };
  const spread = (mask: Uint8Array): void => {
    const near: number[] = [];
    for (const tree of tile.trees) {
      if (tree.x < 0 || tree.y < 0 || tree.x >= size || tree.y >= size || mask[Math.floor(tree.y / M) * (size / M) + Math.floor(tree.x / M)] === 0) continue;
      near.length = 0;
      for (const dy of [-WIDEST, 0, WIDEST]) {
        for (const dx of [-WIDEST, 0, WIDEST]) {
          for (const other of known.get(cellAt(tree.x + dx, tree.y + dy)) ?? []) if (other !== tree) near.push(Math.hypot(other.x - tree.x, other.y - tree.y));
        }
      }
      if (near.length < NEAREST) continue;
      near.sort((a, b) => a - b);
      const room = near.slice(0, NEAREST).reduce((sum, away) => sum + away, 0) / NEAREST;
      tree.crown = Math.max(tree.crown, Math.min(room * 1.08, tree.crown * 1.9, BROADEST));
    }
  };
  const grow = (rings: Rings, step: number, plant: (column: number, row: number) => Omit<TileTree, 'x' | 'y'>): void => {
    const mask = maskOf(rings);
    for (let row = Math.floor(top / step); row * step < top + size; row++) {
      for (let column = Math.floor(left / step); column * step < left + size; column++) {
        if (noise(column, row) > 0.9) continue;
        const x = Math.round((column + noise(column + 7919, row) * 0.8) * step) - left;
        const y = Math.round((row + noise(column, row + 7919) * 0.8) * step) - top;
        if (x < 0 || y < 0 || x >= size || y >= size || mask[Math.floor(y / M) * (size / M) + Math.floor(x / M)] === 0) continue;
        const one = plant(column, row);
        if (hasRoom(x, y, one.crown)) tile.trees.push({ x, y, ...one });
      }
    }
  };
  if (tile.woods.length > 0) {
    spread(maskOf(tile.woods));
    grow(tile.woods, TREES, (column, row) => {
      // Kinds of trees grow in groups, and so do young ones.
      const isConifer = noise(column >> 3, row >> 3) * 0.6 + noise(row >> 1, column >> 1) * 0.4 < 0.5 + (tile.needles - 0.5) * 0.8;
      const age = (noise(column >> 2, 3 - (row >> 2)) < 0.12 ? 0.35 : 0.78) + noise(row, column) * 0.35;
      return { crown: (isConifer ? 6 : 8.4) * age * M, height: (isConifer ? 27 : 23) * age, kind: isConifer ? TREE.conifer : noise(column + 17, row) > 0.86 ? TREE.light : TREE.broad };
    });
  }
  if (tile.scrub.length > 0) {
    grow(tile.scrub, SHRUBS, (column, row) => {
      const age = 0.75 + noise(row, column) * 0.55;
      return { crown: 4.2 * age * M, height: 4.5 * age, kind: noise(column + 17, row) > 0.8 ? TREE.light : TREE.broad };
    });
  }
}

/** Small trees get the picture that fits best, out of the many there are. Large ones keep the crown that is drawn for them. */
function dressTrees(tile: Tile, { trees: kinds }: CityIndex): void {
  tile.trees = tile.trees.filter(({ x, y, crown, kind }) => {
    if (crown > SMALL || !kinds[kind]?.length) return true;
    const away = ([, wide]: [number, number]): number => Math.abs((wide * M) / 10 - crown);
    const least = Math.min(...kinds[kind].map(away));
    const fitting = kinds[kind].filter((one) => away(one) <= least + 0.6 * M);
    tile.props.push({ kind: fitting[Math.floor(noise(x + tile.column * 911, y + tile.row * 353) * fitting.length)][0], raised: false, x, y, angle: 0 });
    return false;
  });
}

/** Finishes what was read: forests grow, and nothing is left standing in the way of cars and trams. */
export function settleTile(tile: Tile, index: CityIndex, props: Catalog['props'], size: number): void {
  keepStreetsClear(tile, index, props, size);
  keepRailsClear(tile);
  plantWild(tile, size);
  dressTrees(tile, index);
}

/** The map does not know the exact edge of every street, so some lamps and bins would stand on it. */
function keepStreetsClear(tile: Tile, index: CityIndex, props: Catalog['props'], size: number): void {
  const across = size / M;
  const street = new Uint8Array(across * across);
  for (const { level, kerbed, street: isStreet, rings } of tile.ground) if (level === 0 && kerbed && isStreet) fillCells(rings, M, across, (from, to) => street.fill(1, from, to));
  const isStreet = (x: number, y: number): boolean => x < 0 || y < 0 || x >= size || y >= size || street[Math.floor(y / M) * across + Math.floor(x / M)] === 1;
  tile.props = tile.props.filter(({ kind, raised, x, y }) => {
    if (raised || props[index.props[kind]].flat || !isStreet(x, y)) return true;
    const { length, width } = props[index.props[kind]];
    // Those that only lean over the kerb may stay, unless they are large.
    const reach = Math.max(0.7 * M - Math.min(length, width) / 3, 0);
    return ![[reach, 0], [-reach, 0], [0, reach], [0, -reach]].every(([dx, dy]) => isStreet(x + dx, y + dy));
  });
}

/** Nobody may park where a tram passes, whatever the map says. */
function keepRailsClear(tile: Tile): void {
  const rails = tile.strokes.filter(({ style }) => style === 'tram' || style === 'tram_metre');
  if (rails.length === 0) return;
  tile.cars = tile.cars.filter(({ x, y }) => !rails.some(({ points, bounds }) => {
    if (x < bounds.minX - BESIDE_RAILS || y < bounds.minY - BESIDE_RAILS || x > bounds.maxX + BESIDE_RAILS || y > bounds.maxY + BESIDE_RAILS) return false;
    for (let i = 0; i + 3 < points.length; i += 2) if (distanceToSegment(x, y, { x: points[i], y: points[i + 1] }, { x: points[i + 2], y: points[i + 3] }) < BESIDE_RAILS) return true;
    return false;
  }));
}

export function buildTile(tile: Tile, index: CityIndex, { surfaces: specs, props }: Pick<Catalog, 'surfaces' | 'props'>, size: number): BuiltTile {
  const metres = size / M;
  const grid = (rings: Rings, value: number, into: Uint8Array): void => fillCells(rings, M, metres, (from, to) => into.fill(value, from, to));
  const surfaces = new Uint8Array(metres * metres);
  const hasDecks = tile.decks.length > 0;
  const tops = hasDecks ? new Uint8Array(metres * metres) : null;
  for (const { surface, level, rings } of tile.ground) {
    if (level === 0) grid(rings, index.surfaces.indexOf(surface), surfaces);
    else if (level === 1 && tops) grid(rings, index.surfaces.indexOf(surface) + 1, tops);
  }
  const flags = hasDecks || tile.tubes.length + tile.ups.length + tile.downs.length > 0 ? new Uint8Array(metres * metres) : null;
  if (flags) {
    for (const [rings, flag] of [[tile.decks, FLAG.deck], [tile.ups, FLAG.up], [tile.tubes, FLAG.tube], [tile.downs, FLAG.down]] as const) {
      fillCells(rings, M, metres, (from, to) => { for (let i = from; i < to; i++) flags[i] |= flag; });
    }
    if (hasDecks) widen(flags, metres);
  }
  const onDeck = (x: number, y: number): boolean => {
    if (!flags || x < 0 || y < 0 || x >= size || y >= size) return false;
    return (flags[Math.floor(y / M) * metres + Math.floor(x / M)] & FLAG.deck) !== 0;
  };

  const shapes: { points: readonly Point[]; level: number; chunk: number }[] = [];
  const cells = new Costs(size / CELL);
  const chunks = size / CHUNK;
  const chunkAt = (x: number, y: number): number => Math.min(Math.max(Math.floor(y / CHUNK), 0), chunks - 1) * chunks + Math.min(Math.max(Math.floor(x / CHUNK), 0), chunks - 1);
  const solid = (points: readonly Point[], level: number, own: boolean): void => {
    let [x, y] = [0, 0];
    for (const p of points) [x, y] = [x + p.x / points.length, y + p.y / points.length];
    if (level === 0 && onDeck(x, y)) level = -1;
    if (own) shapes.push({ points, level, chunk: chunkAt(x, y) });
    if (level === 0 || level === 1) cells.close(points);
  };

  // Costs of the ground first, then what stands on it.
  const costs = index.surfaces.map((name) => (specs[name] ? costOf(specs[name]) : ROAD_COST));
  const streets = new Set(['asphalt', 'setts', 'cobble'].map((name) => index.surfaces.indexOf(name)));
  const onStreet = new Uint8Array(cells.costs.length);
  for (let row = 0, cell = 0; row < cells.size; row++) {
    for (let column = 0; column < cells.size; column++, cell++) {
      const at = Math.floor((row + 0.5) * (CELL / M)) * metres + Math.floor((column + 0.5) * (CELL / M));
      const surface = tops && tops[at] > 0 ? tops[at] - 1 : surfaces[at];
      cells.costs[cell] = costs[surface];
      if (streets.has(surface)) onStreet[cell] = 1;
    }
  }
  const loose: number[][] = [];
  for (const { kind, raised, x, y, angle } of tile.props) {
    const spec: PropSpec = props[index.props[kind]];
    if (raised || spec.flat || x < 0 || y < 0 || x >= size || y >= size) continue;
    if (spec.fixed) solid(boxPoints(x, y, angle, spec.length / 2, spec.width / 2), 0, true);
    else {
      loose.push([kind, x, y, angle]);
      cells.add(x, y, LOOSE);
    }
  }
  for (const { x, y, height } of tile.trees) {
    const half = stemOf(height);
    if (x >= 0 && y >= 0 && x < size && y < size) solid(boxPoints(x, y, 0, half, half), 0, true);
  }
  for (const { x, y, angle } of tile.cars) cells.around(boxPoints(x, y, angle, CAR.length / 2, CAR.width / 2), CLEARANCE, PARKED);
  for (const { kind, rings, bounds } of tile.houses) {
    if (kind === HOUSE.canopy || rings.length === 0) continue;
    const [x, y] = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
    const own = x >= 0 && y >= 0 && x < size && y < size;
    if (!own && (bounds.maxX < 0 || bounds.maxY < 0 || bounds.minX > size || bounds.minY > size)) continue;
    for (const points of convexPieces(rings)) solid(points, 0, own);
    fillCells(rings, CELL, cells.size, (from, to) => cells.tall.fill(1, from, to));
  }
  for (const { style, level, points } of tile.strokes) {
    const wall: Wall | null = WALLS[style] ?? hedgeOf(style);
    if (!wall) continue;
    for (let i = 2; i < points.length; i += 2) {
      const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
      const length = Math.hypot(bx - ax, by - ay);
      if (length < 1) continue;
      const box = (from: number, to: number): void => {
        const [x, y] = [ax + ((bx - ax) * (from + to)) / 2 / length, ay + ((by - ay) * (from + to)) / 2 / length];
        const own = x >= 0 && y >= 0 && x < size && y < size;
        // A little longer than the piece, so that no gap opens at corners.
        if (own) solid(boxPoints(x, y, Math.atan2(by - ay, bx - ax), (to - from) / 2 + wall.half * 0.5, wall.half), wall.level ?? (level === 1 ? 1 : 0), true);
      };
      if (!hasDecks || wall.level) {
        const parts = Math.ceil(length / LONGEST);
        for (let k = 0; k < parts; k++) box((length * k) / parts, (length * (k + 1)) / parts);
        continue;
      }
      // What goes on below a bridge is in the way only there.
      let from = 0;
      let below = onDeck(ax, ay);
      for (let s = M; s < length; s += M) {
        const now = onDeck(ax + ((bx - ax) * s) / length, ay + ((by - ay) * s) / length);
        if (now === below && s - from < LONGEST) continue;
        box(from, s);
        [from, below] = [s, now];
      }
      box(from, length);
    }
  }
  cells.finish();

  shapes.sort((a, b) => a.chunk - b.chunk);
  const corners = new Float32Array(shapes.reduce((sum, { points }) => sum + points.length * 2, 0));
  const ends = new Uint32Array(shapes.length);
  let at = 0;
  shapes.forEach(({ points }, i) => {
    for (const { x, y } of points) {
      corners[at++] = x;
      corners[at++] = y;
    }
    ends[i] = at;
  });
  const parked = tile.cars.map(({ x, y, angle }) => [x, y, angle]);
  loose.sort((a, b) => chunkAt(a[1], a[2]) - chunkAt(b[1], b[2]));
  parked.sort((a, b) => chunkAt(a[0], a[1]) - chunkAt(b[0], b[1]));
  const starts = (list: readonly number[]): Uint32Array => {
    const found = new Uint32Array(chunks * chunks + 1);
    for (const chunk of list) found[chunk + 1]++;
    for (let i = 1; i < found.length; i++) found[i] += found[i - 1];
    return found;
  };
  return {
    column: tile.column, row: tile.row, surfaces, tops, flags,
    costs: cells.costs, streetCosts: cells.costs.map((cost, cell) => (onStreet[cell] === 1 ? cost : Math.min(cost * OFF_STREET, MOST))), tall: cells.tall,
    corners, ends, levels: Int8Array.from(shapes, ({ level }) => level),
    loose: Float32Array.from(loose.flat()), cars: Float32Array.from(parked.flat()),
    shapeStarts: starts(shapes.map(({ chunk }) => chunk)), looseStarts: starts(loose.map(([, x, y]) => chunkAt(x, y))), carStarts: starts(parked.map(([x, y]) => chunkAt(x, y))),
    edges: tile.edges, tracks: tile.tracks, underpasses: tile.underpasses, heights: tile.heights.slice(), ...lightsOfTile(tile, index, props, size),
  };
}

/** Marks everything within 15 m of a bridge. */
function widen(flags: Uint8Array, size: number): void {
  const reach = 15;
  const wide = new Uint8Array(flags.length);
  for (let row = 0; row < size; row++) {
    let last = -Infinity;
    for (let column = 0; column < size + reach; column++) {
      if (column < size && (flags[row * size + column] & (FLAG.deck | FLAG.up)) !== 0) last = column;
      const at = column - reach;
      if (at >= 0 && last >= at - reach) wide[row * size + at] = 1;
    }
  }
  for (let column = 0; column < size; column++) {
    let last = -Infinity;
    for (let row = 0; row < size + reach; row++) {
      if (row < size && wide[row * size + column] === 1) last = row;
      const at = row - reach;
      if (at >= 0 && last >= at - reach) flags[at * size + column] |= FLAG.span;
    }
  }
}

/** The cells of a tile for `Terrain`. */
class Costs {
  readonly size: number;
  readonly costs: Uint8Array;
  readonly tall: Uint8Array;
  private readonly beside: Uint8Array;

  constructor(size: number) {
    this.size = size;
    this.costs = new Uint8Array(size * size);
    this.tall = new Uint8Array(size * size);
    this.beside = new Uint8Array(size * size);
  }

  add(x: number, y: number, cost: number): void {
    this.raise(Math.floor(y / CELL) * this.size + Math.floor(x / CELL), cost);
  }

  close(points: readonly Point[]): void {
    this.near(points, CLEARANCE + CELL, (cell, away) => {
      if (away < CLEARANCE) this.costs[cell] = 0;
      else this.beside[cell] = 1;
    });
  }

  around(points: readonly Point[], reach: number, cost: number): void {
    this.near(points, reach, (cell) => this.raise(cell, cost));
  }

  finish(): void {
    this.beside.forEach((mark, cell) => { if (mark === 1) this.raise(cell, BESIDE_WALL); });
  }

  private raise(cell: number, cost: number): void {
    if (this.costs[cell] > 0) this.costs[cell] = Math.min(this.costs[cell] + cost, MOST);
  }

  /** Visits cells whose middle is within `reach` of a convex shape, clockwise on screen. */
  private near(points: readonly Point[], reach: number, visit: (cell: number, away: number) => void): void {
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    const edges = points.map((a, i) => {
      const b = points[(i + 1) % points.length];
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      [minX, minY, maxX, maxY] = [Math.min(minX, a.x), Math.min(minY, a.y), Math.max(maxX, a.x), Math.max(maxY, a.y)];
      return [a.x, a.y, (b.y - a.y) / length, (a.x - b.x) / length];
    });
    const last = this.size - 1;
    for (let row = Math.max(Math.floor((minY - reach) / CELL), 0); row <= Math.min(Math.floor((maxY + reach) / CELL), last); row++) {
      for (let column = Math.max(Math.floor((minX - reach) / CELL), 0); column <= Math.min(Math.floor((maxX + reach) / CELL), last); column++) {
        const [x, y] = [(column + 0.5) * CELL, (row + 0.5) * CELL];
        let away = -Infinity;
        for (const [ax, ay, nx, ny] of edges) away = Math.max(away, (x - ax) * nx + (y - ay) * ny);
        if (away < reach) visit(row * this.size + column, away);
      }
    }
  }
}

