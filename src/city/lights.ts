import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { isSkylight, lampOf } from '../map/lamps.ts';
import type { PropSpec } from '../map/types.ts';
import { RoadPath } from '../map/road-path.ts';
import { noise } from './canvas.ts';
import { fillCells } from './shapes.ts';
import { HOUSE, type CityIndex, type LaneEdge, type Tile } from './tile.ts';

/** Lights of a tile are kept in squares of this many px. */
export const LIGHT_CELL = 500;
/** What gives light. From `LIGHT.thing` on it is the number of a thing in `CityIndex.props`, on the ground or, one step further, on a roof. */
export const LIGHT = { street: 0, tunnel: 1, window: 2, shop: 3, thing: 8 } as const;
/** Numbers per light: what, x and y in px of the tile, direction. */
export const LIGHT_SIZE = 4;

/** Streets have lamps where people live: this close to a house. */
const TOWN = 45;
/** Distance between lamps, and how close to a real lamp none is needed, in px. */
const APART = 31 * M;
const ENOUGH = 21 * M;
const TUNNEL_APART = 14 * M;
/** Above this width in px a street has lamps on both sides instead of one over the middle. */
const WIDE = 11 * M;
/** Windows every so many px, and the share that is ever lit. */
const WINDOWS = 3.4 * M;
const LIVED_IN = 0.34;
const DARK_HOUSES = new Set<number>([HOUSE.canopy, HOUSE.shed, HOUSE.glasshouse, HOUSE.garage]);
const DARK_ROADS = new Set(['motorway', 'motorway_link', 'track', 'driveway', 'parking_aisle']);
const BUSY = new Set(['secondary', 'primary', 'tertiary', 'pedestrian']);

export interface TileLights {
  /** `LIGHT_SIZE` numbers each, square by square. */
  lights: Float32Array;
  /** Where the lights of each square begin, with one more entry at the end. */
  lightStarts: Uint32Array;
}

/** Lamps, windows and everything else in a tile that shines at night and never moves. */
export function lightsOfTile(tile: Tile, index: CityIndex, props: Readonly<Record<string, PropSpec>>, size: number): TileLights {
  const found: [what: number, x: number, y: number, angle: number][] = [];
  const metres = size / M;
  const houses = new Uint8Array(metres * metres);
  for (const { kind, rings } of tile.houses) if (kind !== HOUSE.canopy) fillCells(rings, M, metres, (from, to) => houses.fill(1, from, to));
  const inHouse = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < size && y < size && houses[Math.floor(y / M) * metres + Math.floor(x / M)] === 1;

  const lamps: { x: number; y: number }[] = [];
  for (const { kind, raised, x, y, angle } of tile.props) {
    const name = index.props[kind];
    const lamp = lampOf(name);
    if (name === 'lamp' && !raised) lamps.push({ x, y });
    // Loose things may be pushed about, so the game itself looks after them.
    if (raised ? lamp || isSkylight(name) : lamp && (props[name].fixed || props[name].flat)) found.push([LIGHT.thing + kind * 2 + (raised ? 1 : 0), x, y, angle]);
  }
  const town = nearHouses(houses, metres);
  streetLamps(tile, size, (x, y, angle, inTunnel) => {
    if (inTunnel) found.push([LIGHT.tunnel, x, y, angle]);
    else {
      const [column, row] = [Math.min(Math.max(Math.floor(x / M), 0), metres - 1), Math.min(Math.max(Math.floor(y / M), 0), metres - 1)];
      if (town[row * metres + column] === 1 && !lamps.some((lamp) => Math.hypot(lamp.x - x, lamp.y - y) < ENOUGH)) found.push([LIGHT.street, x, y, angle]);
    }
  });

  const busy = tile.edges.filter(({ kind }) => BUSY.has(kind)).map(({ points }) => points);
  const onBusy = (x: number, y: number): boolean => busy.some((points) => points.some((p) => Math.abs(p.x - tile.column * size - x) < 24 * M && Math.abs(p.y - tile.row * size - y) < 24 * M));
  for (const { kind, storeys, height, corners, rings } of tile.houses) {
    if (DARK_HOUSES.has(kind) || height < 2.6) continue;
    const roll = noise(corners[0] + tile.column * size, corners[1] + tile.row * size);
    // More storeys, more windows above each other of which one may be lit.
    const share = kind === HOUSE.church ? 0.12 : kind === HOUSE.hall ? 0.14 : LIVED_IN * (0.6 + roll * 0.8) * Math.min(0.8 + storeys * 0.07, 1.5);
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const [ax, ay, bx, by] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
        const length = Math.hypot(bx - ax, by - ay);
        const count = Math.floor(length / WINDOWS);
        for (let k = 0; k < count; k++) {
          const t = (k + 0.5) / count;
          const [x, y] = [ax + (bx - ax) * t, ay + (by - ay) * t];
          if (x < 0 || y < 0 || x >= size || y >= size || noise(Math.round(x + tile.column * size), Math.round(y + tile.row * size)) > share) continue;
          // Out into the open. Two houses that share a wall have no light there.
          const [nx, ny] = [(by - ay) / length, (ax - bx) / length];
          const [left, right] = [inHouse(x + nx * 1.6 * M, y + ny * 1.6 * M), inHouse(x - nx * 1.6 * M, y - ny * 1.6 * M)];
          if (left === right) continue;
          const side = left ? -1 : 1;
          found.push([roll > 0.45 && kind !== HOUSE.church && onBusy(x, y) ? LIGHT.shop : LIGHT.window, x, y, Math.atan2(ny * side, nx * side)]);
        }
      }
    }
  }
  return sorted(found, size);
}

/** Puts lights in order, square by square. */
function sorted(found: readonly (readonly [number, number, number, number])[], size: number): TileLights {
  const across = size / LIGHT_CELL;
  const cell = (value: number): number => Math.min(Math.max(Math.floor(value / LIGHT_CELL), 0), across - 1);
  const placed = found.map((light) => ({ light, at: cell(light[2]) * across + cell(light[1]) })).sort((a, b) => a.at - b.at);
  const lightStarts = new Uint32Array(across * across + 1);
  for (const { at } of placed) lightStarts[at + 1]++;
  for (let i = 1; i < lightStarts.length; i++) lightStarts[i] += lightStarts[i - 1];
  return { lights: Float32Array.from(placed.flatMap(({ light }) => light)), lightStarts };
}

/** Lamps along streets, from node to node. In tunnels they hang closer together. */
function streetLamps(tile: Tile, size: number, place: (x: number, y: number, angle: number, inTunnel: boolean) => void): void {
  const [left, top] = [tile.column * size, tile.row * size];
  for (const edge of tile.edges) {
    const inTunnel = edge.level < 0;
    if (!inTunnel && DARK_ROADS.has(edge.kind)) continue;
    const path = new RoadPath(edge.points, false);
    const apart = inTunnel ? TUNNEL_APART : edge.kind === 'service' ? APART * 1.5 : APART;
    const count = Math.floor(path.length / apart);
    for (let i = 0; i < Math.max(count, path.length > apart * 0.6 ? 1 : 0); i++) {
      const s = (path.length * (i + 0.5)) / Math.max(count, 1);
      const { dx, dy } = path.at(s);
      for (const offset of lampOffsets(edge, i, inTunnel)) {
        const { x, y } = path.beside(s, offset);
        place(x - left, y - top, Math.atan2(dy, dx), inTunnel);
      }
    }
  }
}

function lampOffsets({ half, off }: LaneEdge, i: number, inTunnel: boolean): number[] {
  if (inTunnel) return [off + half * 0.7, off - half * 0.7];
  return half * 2 < WIDE ? [off] : [i % 2 === 0 ? off + half : off - half];
}

/** Marks every square metre close to a house. */
function nearHouses(houses: Uint8Array, across: number): Uint8Array {
  const spread = (from: Uint8Array, step: number, line: number): Uint8Array => {
    const wide = new Uint8Array(from.length);
    for (let i = 0; i < across; i++) {
      let last = -Infinity;
      for (let k = 0; k < across + TOWN; k++) {
        if (k < across && from[i * line + k * step] === 1) last = k;
        const at = k - TOWN;
        if (at >= 0 && last >= at - TOWN) wide[i * line + at * step] = 1;
      }
    }
    return wide;
  };
  return spread(spread(houses, 1, across), across, 1);
}
