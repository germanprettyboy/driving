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
}

export const nothing = (): Count => ({ houses: 0, dormers: 0, faces: 0, trees: 0, props: 0, hedges: 0, lanes: new Map(), streets: 0, tracks: new Map(), kinds: new Set() });

const lengthOf = (points: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 2; i < points.length; i += 2) sum += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  return sum / M;
};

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
