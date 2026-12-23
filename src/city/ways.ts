import { moveIntoLanes, type Choice, type Gate, type Spot, type StreetGuide, type StreetPoint, type Way } from '../ai/streets.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { CrossSection } from '../map/cross-section.ts';
import { RoadPath } from '../map/road-path.ts';
import type { Point } from '../physics/polygon.ts';
import { lightAt, type Light } from './signals.ts';
import { CONTROL, type LaneEdge } from './tile.ts';

/** A piece of street between two nodes. */
export interface CityWay extends Way {
  edge: LaneEdge;
  id: number;
  /** Nodes where the line begins and ends. */
  nodes: [CityNode, CityNode];
}

export interface CityNode extends Point {
  id: number;
  arms: Arm[];
}

/** `end` is 0 where the line of the street begins at the node and 1 where it ends there. */
export interface Arm {
  way: CityWay;
  end: 0 | 1;
}

const STRIDE = 4 * M;
const LOOK_UP = 8 * M;
const GRID = 20 * M;
/** From the middle of a car to its nose and a little more. */
const NOSE = 2.8 * M;
const LINE = 3 * M;
/** Room that parked cars take beside a street. */
const PARKED = 2.1 * M;
const CONTROLS: Record<number, Gate['control']> = {
  [CONTROL.none]: 'through', [CONTROL.signals]: 'signals', [CONTROL.giveWay]: 'give_way', [CONTROL.priority]: 'priority', [CONTROL.stop]: 'stop', [CONTROL.rightFirst]: 'none', [CONTROL.inner]: 'through',
};

function sectionOf({ half, lanes: count, laneWidth, oneway, parking }: LaneEdge): CrossSection {
  const room = oneway ? 2 * half - 0.4 * M : half - (parking ? PARKED : 0);
  const width = Math.min(laneWidth, room / count);
  const start = oneway ? (-width * count) / 2 : 0;
  const lanes: CrossSection['lanes'] = [];
  for (const direction of oneway ? ([1] as const) : ([1, -1] as const)) {
    for (let i = 0; i < count; i++) lanes.push({ direction, offset: direction * (start + (i + 0.5) * width), width, use: 'car' });
  }
  return { half, bay: 0, medianHalf: 0, laneStart: start, laneEdge: start + width * count, lanes, laneLines: [], cycle: [], tracks: [] };
}

/** The streets around the player. They come and go with the tiles. */
export class CityWays implements StreetGuide {
  readonly nodes = new Map<number, CityNode>();
  readonly ways = new Map<number, CityWay>();
  /** Places on streets around the player, see `near`. */
  spots: { road: CityWay; s: number; x: number; y: number }[] = [];
  /** Seconds since the start of the world, for the traffic lights. */
  time = 0;
  private readonly cells = new Map<number, { road: CityWay; s: number; x: number; y: number }[]>();

  add(edges: readonly LaneEdge[]): void {
    for (const edge of edges) {
      const path = new RoadPath(edge.points, false);
      if (path.length < 1 || this.ways.has(edge.id)) continue;
      const way: CityWay = {
        edge, id: edge.id, path, section: sectionOf(edge), oneway: edge.oneway, speed: edge.speed, flares: [], spec: {},
        nodes: [this.node(edge.a, edge.points[0]), this.node(edge.b, edge.points[edge.points.length - 1])],
      };
      way.nodes.forEach((node, end) => node.arms.push({ way, end: end as 0 | 1 }));
      this.ways.set(edge.id, way);
      if (edge.level < 0) continue;
      this.eachSpot(way, (key, s, x, y) => {
        const cell = this.cells.get(key);
        if (cell) cell.push({ road: way, s, x, y });
        else this.cells.set(key, [{ road: way, s, x, y }]);
      });
    }
  }

  remove(edges: readonly LaneEdge[]): void {
    for (const { id } of edges) {
      const way = this.ways.get(id);
      if (!way) continue;
      this.ways.delete(id);
      for (const node of new Set(way.nodes)) {
        node.arms = node.arms.filter((arm) => arm.way !== way);
        if (node.arms.length === 0) this.nodes.delete(node.id);
      }
      if (way.edge.level >= 0) this.eachSpot(way, (key) => {
        const rest = (this.cells.get(key) ?? []).filter(({ road }) => road !== way);
        if (rest.length > 0) this.cells.set(key, rest);
        else this.cells.delete(key);
      });
    }
  }

  /** Collects the places within `reach` px of somewhere. */
  gather(x: number, y: number, reach: number): void {
    this.spots = [];
    for (let row = Math.floor((y - reach) / GRID); row <= Math.floor((y + reach) / GRID); row++) {
      for (let column = Math.floor((x - reach) / GRID); column <= Math.floor((x + reach) / GRID); column++) {
        for (const spot of this.cells.get(this.key(column * GRID, row * GRID)) ?? []) this.spots.push(spot);
      }
    }
  }

  at(x: number, y: number, vx: number, vy: number, beside = 2 * M): (Spot<CityWay> & { offset: number }) | null {
    const seen = new Set<CityWay>();
    let best: { road: CityWay; s: number; offset: number } | null = null;
    let least = Infinity;
    const speed = Math.hypot(vx, vy);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const { road } of this.cells.get(this.key(x + dx * GRID, y + dy * GRID)) ?? []) {
          if (seen.has(road)) continue;
          seen.add(road);
          const { s, offset } = road.path.project(x, y);
          if (Math.abs(offset) > road.section.half + beside) continue;
          const { dx: ax, dy: ay } = road.path.at(s);
          const along = speed > M ? (vx * ax + vy * ay) / speed : 1;
          // One-way streets count only for those who follow them.
          const score = Math.abs(offset) / road.section.half + (1 - (road.oneway ? along : Math.abs(along))) * 2;
          if (score < least) [best, least] = [{ road, s, offset }, score];
        }
      }
    }
    if (!best) return null;
    const { dx, dy } = best.road.path.at(best.s);
    return { ...best, direction: vx * dx + vy * dy >= 0 || best.road.oneway ? 1 : -1 };
  }

  walk(start: Spot, distance: number, choose: Choice, offset?: (spot: Spot) => number): StreetPoint[] {
    const beside = offset ?? ((spot) => this.lane(spot));
    const points: StreetPoint[] = [];
    let { road, s, direction } = start as Spot<CityWay>;
    let gone = 0;
    while (gone <= distance) {
      const end = direction > 0 ? 1 : 0;
      const { edge, path } = road;
      const [toNode, clear] = [direction > 0 ? path.length - s : s, edge.clear[end]];
      const control = CONTROLS[edge.control[end]];
      const waits = control !== 'through' && control !== 'priority';
      const last = toNode - clear - (waits ? LINE : 0);
      const line = waits ? Math.min(toNode - edge.stop[end] - NOSE, last) : Infinity;
      const push = (step: number, gate?: Gate): void => {
        const spot: Spot<CityWay> = { road, s: s + direction * step, direction };
        points.push({ ...path.beside(spot.s, beside(spot)), gone: gone + step, spot, ...(gate && { gate }) });
      };
      for (let step = STRIDE; step < Math.min(last, line - 1) && gone + step <= distance + STRIDE; step += STRIDE) push(step);
      if (line > 1 && line < Infinity) push(line, this.gate(road, end));
      else if (last > 1) push(last);
      gone += Math.max(toNode, 0);
      const node = road.nodes[end];
      const heading = path.at(direction > 0 ? path.length : 0);
      const options = this.exits(node, { way: road, end }).map((arm) => ({ arm, turn: turnInto(heading.dx * direction, heading.dy * direction, arm) }));
      if (options.length === 0) break;
      const { arm } = choose(options);
      road = arm.way;
      direction = arm.end === 0 ? 1 : -1;
      const skip = Math.min(road.edge.clear[arm.end], road.path.length * 0.5);
      s = direction > 0 ? skip : road.path.length - skip;
      gone += skip;
    }
    return points;
  }

  /** Ways out of a node for somebody who arrives on an arm, except back. */
  exits(node: CityNode, from: Arm): Arm[] {
    return node.arms.filter((arm) => !(arm.way === from.way && arm.end === from.end) && !(arm.way.oneway && arm.end === 1));
  }

  lane({ road, direction }: Spot, hurry = false): number {
    const lanes = road.section.lanes.filter((lane) => lane.direction === direction);
    return lanes.length > 0 ? lanes[hurry ? 0 : lanes.length - 1].offset : 0;
  }

  inLane(from: Point, way: readonly Point[], caution: number): (Point & { pace?: number })[] {
    return moveIntoLanes(from, way, caution, this, ({ road, s, direction }) => {
      const { edge, path } = road;
      for (const end of [1, 0] as const) {
        if (edge.clear[end] > 0 && (end === 1 ? path.length - s : s) < edge.clear[end] + LINE) {
          return { yields: (direction > 0) === (end === 1) && ['give_way', 'stop', 'none'].includes(CONTROLS[edge.control[end]]) };
        }
      }
      return null;
    });
  }

  toJunction(road: Way, s: number): number {
    const { edge, path } = road as CityWay;
    return Math.min(edge.clear[0] > 0 ? s : Infinity, edge.clear[1] > 0 ? path.length - s : Infinity);
  }

  /** What the traffic lights at the end of a street show, null where there are none. */
  light({ edge }: CityWay, end: 0 | 1): Light | null {
    return edge.control[end] === CONTROL.signals ? lightAt(edge.group[end], edge.phase[end], this.time) : null;
  }

  control({ edge }: CityWay, end: 0 | 1): Gate['control'] {
    return CONTROLS[edge.control[end]];
  }

  private gate(way: CityWay, end: 0 | 1): Gate {
    const gate: Gate = { junction: way.nodes[end], control: CONTROLS[way.edge.control[end]], passed: false };
    if (gate.control === 'signals') gate.red = () => this.light(way, end) !== 'green';
    return gate;
  }

  private node(id: number, { x, y }: Point): CityNode {
    let node = this.nodes.get(id);
    if (!node) this.nodes.set(id, node = { id, x, y, arms: [] });
    return node;
  }

  private eachSpot(way: CityWay, visit: (key: number, s: number, x: number, y: number) => void): void {
    const count = Math.max(Math.round(way.path.length / LOOK_UP), 1);
    for (let i = 0; i < count; i++) {
      const s = (way.path.length * (i + 0.5)) / count;
      const { x, y } = way.path.at(s);
      visit(this.key(x, y), s, x, y);
    }
  }

  private key(x: number, y: number): number {
    return Math.floor(y / GRID) * 65536 + Math.floor(x / GRID);
  }
}

/** Angle between a direction and the way out along an arm, positive to the right. */
export function turnInto(dx: number, dy: number, { way, end }: Arm): number {
  const { path } = way;
  const reach = Math.min(Math.max(way.edge.clear[end], 3 * M), path.length);
  const [a, b] = end === 0 ? [path.at(0), path.at(reach)] : [path.at(path.length), path.at(path.length - reach)];
  const [ox, oy] = [b.x - a.x, b.y - a.y];
  return Math.atan2(dx * oy - dy * ox, dx * ox + dy * oy);
}
