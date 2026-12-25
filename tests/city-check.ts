import { hedgeOf } from '../src/city/hedges.ts';
import { HOUSE, type CityIndex, type Tile } from '../src/city/tile.ts';
import type { TimetableData } from '../src/city/timetable.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';

/** What a city holds, added up over all its tiles. */
export interface Count {
  /** Whole roofs and the small ones on them: dormers and boxes. */
  houses: number;
  dormers: number;
  faces: number;
  trees: number;
  props: number;
  /** Metres of hedges, and of streets by their kind and the number of their lanes. */
  hedges: number;
  lanes: Map<string, number>;
  streets: number;
  tracks: Map<number, number>;
  kinds: Set<number>;
  /** Places between two lanes that lead the same way, those where a line is painted, and those where it runs askew to the street. */
  between: { places: number; painted: number; askew: number };
}

export const nothing = (): Count => ({ houses: 0, dormers: 0, faces: 0, trees: 0, props: 0, hedges: 0, lanes: new Map(), streets: 0, tracks: new Map(), kinds: new Set(), between: { places: 0, painted: 0, askew: 0 } });

const lengthOf = (points: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 2; i < points.length; i += 2) sum += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  return sum / M;
};

/** Lines that may lie between two lanes. */
const BETWEEN = new Set(['lane', 'rural_lane', 'motorway_lane', 'warn', 'rural_warn', 'motorway_block', 'block_line', 'junction_line', 'lane_solid', 'motorway_edge', 'centre_solid', 'edge', 'cycle_line', 'cycle_solid']);

/** Follows the lines between lanes, 10 m by 10 m: they run through from junction to junction, along with the street. */
export function followLines(tile: Tile, { tile: size }: CityIndex, { between }: Count): void {
  const cell = 5 * M;
  const pieces = new Map<number, [number, number, number, number][]>();
  const keyOf = (x: number, y: number): number => Math.floor(y / cell) * 4096 + Math.floor(x / cell);
  for (const { style, points } of tile.strokes) {
    if (!BETWEEN.has(style)) continue;
    for (let i = 2; i < points.length; i += 2) {
      const piece: [number, number, number, number] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
      const steps = Math.max(Math.ceil(Math.hypot(piece[2] - piece[0], piece[3] - piece[1]) / cell), 1);
      const keys = new Set<number>();
      for (let k = 0; k <= steps; k++) keys.add(keyOf(piece[0] + (piece[2] - piece[0]) * (k / steps), piece[1] + (piece[3] - piece[1]) * (k / steps)));
      for (const key of keys) pieces.set(key, [...(pieces.get(key) ?? []), piece]);
    }
  }
  const [ox, oy] = [tile.column * size * M, tile.row * size * M];
  for (const { points, lanes, laneWidth, middle, level, stop, clear, control, oneway } of tile.edges) {
    if (level < 0 || Math.max(...lanes) < 2) continue;
    const length = lengthOf(points.flatMap(({ x, y }) => [x, y])) * M;
    const from = Math.max(oneway ? clear[0] : stop[0], clear[0]) + 4 * M;
    const until = length - Math.max(stop[1], clear[1]) - 4 * M;
    if (control.includes(6) && length < 28 * M) continue;
    let s = 0;
    let next = from;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const step = Math.hypot(b.x - a.x, b.y - a.y);
      const [ux, uy] = [(b.x - a.x) / step, (b.y - a.y) / step];
      for (; next < Math.min(s + step, until); next += 10 * M) {
        for (const [way, count] of lanes.entries()) {
          for (let k = 1; k < count; k++) {
            const aside = middle + (way === 0 ? k : -k) * laneWidth;
            const [x, y] = [a.x - ox + ux * (next - s) - uy * aside, a.y - oy + uy * (next - s) + ux * aside];
            if (x < cell || y < cell || x > size * M - cell || y > size * M - cell) continue;
            between.places++;
            let best = 1.3 * M;
            let turn = 0;
            for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const [px, py, qx, qy] of pieces.get(keyOf(x + dx * cell, y + dy * cell)) ?? []) {
              const long = Math.hypot(qx - px, qy - py) || 1;
              const t = Math.min(Math.max(((x - px) * (qx - px) + (y - py) * (qy - py)) / (long * long), 0), 1);
              const away = Math.hypot(px + (qx - px) * t - x, py + (qy - py) * t - y);
              if (away < best) [best, turn] = [away, Math.abs(((qx - px) * uy - (qy - py) * ux) / long)];
            }
            if (best === 1.3 * M) continue;
            between.painted++;
            if (turn > 0.06) between.askew++;
          }
        }
      }
      s += step;
    }
  }
}

/** Looks for mistakes in a tile, and counts what it holds. */
export function check(tile: Tile, { props, arrows }: CityIndex, count: Count): string[] {
  const wrong: string[] = [];
  const where = `tile ${tile.column}, ${tile.row}`;
  const say = (what: string): void => void (wrong.length < 5 && wrong.push(`${where}: ${what}`));
  for (const { surface, rings } of tile.ground) if (!surface || rings.some((ring) => ring.length < 6)) say(`ground ${surface}`);
  for (const { style, points } of tile.strokes) {
    if (!style || points.length < 4) say(`stroke ${style}`);
    else if (hedgeOf(style)) count.hedges += lengthOf(points);
  }
  for (const { kind } of tile.symbols) if (!arrows.includes(kind)) say(`symbol ${kind}`);
  for (const { corners, faces, kind, rings, height, own, bounds } of tile.houses) {
    const known = corners.length / 3;
    if (known < 3 || faces.length === 0 || height <= 0) say(`a house with ${known} corners and ${faces.length} faces, ${height} m high`);
    for (const { rings: outlines, colour } of faces) {
      count.faces++;
      if (colour === undefined) say('a roof without a colour');
      for (const ring of outlines) if (ring.length < 3 || ring.some((corner) => corner < 0 || corner >= known)) say(`corners ${ring.join(' ')} of ${known}`);
    }
    // Corners of walls and of faces are numbers of 16 px and more only by mistake far away.
    if (bounds.maxX - bounds.minX > 700 * M || bounds.maxY - bounds.minY > 700 * M) say(`a house ${Math.round((bounds.maxX - bounds.minX) / M)} m wide`);
    if (rings.length === 0 && kind !== HOUSE.canopy) {
      const [x, y] = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
      if (x >= 0 && y >= 0 && x < 500 * M && y < 500 * M) count.dormers++;
    } else if (own) count.houses++;
  }
  count.trees += tile.trees.length;
  count.props += tile.props.length;
  for (const { kind } of tile.props) {
    count.kinds.add(kind);
    if (!props[kind]) say(`thing ${kind}`);
  }
  for (const { id, points, kind, lanes, laneWidth, half, turns } of tile.edges) {
    count.streets++;
    const metres = lengthOf(points.flatMap(({ x, y }) => [x, y]));
    const key = `${kind} ${lanes[0]}+${lanes[1]}`;
    count.lanes.set(key, (count.lanes.get(key) ?? 0) + metres);
    if (lanes[0] + lanes[1] === 0 || laneWidth < 1.2 * M || half < 1.2 * M || (lanes[0] + lanes[1]) * laneWidth > half * 2 + 0.3 * M) say(`street ${id} with ${lanes.join('+')} lanes of ${laneWidth} px`);
    turns.forEach((masks, i) => { if (masks.length > 0 && masks.length !== lanes[i]) say(`street ${id}: ${masks.length} arrows on ${lanes[i]} lanes`); });
  }
  for (const { id, points } of tile.tracks) count.tracks.set(id, lengthOf(points.flatMap(({ x, y }) => [x, y])));
  return wrong;
}

/** Looks for mistakes in the timetable of the trams: ways with gaps, or tracks that the tiles do not know. */
export function checkTrams({ lengths, patterns, links, profiles, trips, kinds }: TimetableData, tracks: ReadonlyMap<number, number>): string[] {
  const wrong: string[] = [];
  const used = new Set([...patterns.flatMap(({ path }) => path), ...links.flatMap(({ path, back = [] }) => [...path, ...back])].map(Math.abs));
  for (const number of used) {
    const metres = tracks.get(number - 1);
    if (metres === undefined) wrong.push(`track ${number} is missing`);
    else if (Math.abs(metres * 10 - lengths[number - 1]) > 12) wrong.push(`track ${number} is ${metres} m long, not ${lengths[number - 1] / 10} m`);
  }
  patterns.forEach(({ line, path, stops }, i) => {
    const whole = path.reduce((sum, track) => sum + lengths[Math.abs(track) - 1], 0);
    for (let k = 0; k < stops.length; k++) if (stops[k] < -50 || stops[k] > whole + 50 || (k > 1 && stops[k] < stops[k - 2])) wrong.push(`way ${i} of line ${line}: stop ${k >> 1} at ${stops[k]} of ${whole}`);
  });
  for (let i = 0; i < trips.length; i += 5) {
    const [pattern, profile, start, kind, next] = trips.slice(i, i + 5);
    if (!patterns[pattern] || !profiles[profile] || !kinds[kind] || profiles[profile].length !== patterns[pattern].stops.length / 2) wrong.push(`trip ${i / 5}`);
    if (next >= 0 && !links.some(({ a, b }) => a === pattern && b === trips[next * 5])) wrong.push(`no link from trip ${i / 5} to ${next}`);
    if (next >= 0 && trips[next * 5 + 2] < start) wrong.push(`trip ${next} starts before ${i / 5}`);
  }
  return wrong;
}
