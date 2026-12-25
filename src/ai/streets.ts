import { besideLane } from '../map/flare.ts';
import type { Arm, GameMap, Junction, Road } from '../map/types.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Point } from '../physics/polygon.ts';

/** What drivers need to know of a road. */
export type Way = Pick<Road, 'path' | 'section' | 'oneway' | 'speed' | 'flares'> & { spec: Pick<Road['spec'], 'shared'> };

/** Somewhere on a street, with the direction in which one drives: 1 along the line of the road, -1 against it. */
export interface Spot<R extends Way = Way> {
  road: R;
  s: number;
  direction: 1 | -1;
}

/** The line in front of a junction. */
export interface Gate {
  junction: Point;
  /** What the signs there say. */
  control: Arm['control'];
  /** Set once a driver has stopped and looked. */
  passed: boolean;
  /** Whether the lights are red; missing where there are none. */
  red?: () => boolean;
}

export interface StreetPoint extends Point {
  /** Distance from the start of the walk in px. */
  gone: number;
  spot: Spot;
  gate?: Gate;
}

/** Picks one of several ways out of a junction. `turn` is 0 for straight on, positive to the right, in radians. */
export type Choice = <T extends { turn: number }>(options: readonly T[]) => T;

export const STRAIGHT_ON: Choice = (options) => options.reduce((a, b) => (Math.abs(b.turn) < Math.abs(a.turn) ? b : a));

/** Distance between the points of a walk, and between the places where streets are looked up, in px. */
const STRIDE = 4 * M;
const LOOK_UP = 8 * M;
const GRID = 20 * M;
/** Without a painted line cars stop this far in front of the edge of a junction, measured to their middle. */
const LINE = 3 * M;
/** From the middle of a car to a painted line in front of it, and how far before a junction such a line may lie. */
const NOSE = 2.8 * M;
const LINE_WITHIN = 25 * M;
/** Distance between points when a way is moved into its lane. */
const LANE_STEP = 8 * M;

function turnBetween(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/**
 * Moves a way that follows streets into the lane that belongs to its direction. Parts off the street stay as they are.
 * `caution` is the speed in m/s in front of junctions where others have right of way, `junctionAt` tells whether a place lies in one.
 */
export function moveIntoLanes<R extends Way>(
  from: Point, way: readonly Point[], caution: number, streets: { at: (x: number, y: number, vx: number, vy: number, beside: number) => (Spot<R> & { offset: number }) | null; lane: (spot: Spot, hurry: boolean) => number },
  junctionAt: (spot: Spot<R>) => { yields: boolean } | null,
): (Point & { pace?: number })[] {
  const moved: (Point & { pace?: number })[] = [];
  let inside = false;
  let a = from;
  way.forEach((b, i) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const [dx, dy] = [(b.x - a.x) / length, (b.y - a.y) / length];
    const parts = Math.max(Math.round(length / LANE_STEP), 1);
    for (let k = 1; k <= parts && length > 1; k++) {
      const [x, y] = [a.x + (dx * length * k) / parts, a.y + (dy * length * k) / parts];
      const last = i === way.length - 1 && k === parts;
      const spot = last ? null : streets.at(x, y, dx * 100, dy * 100, 0);
      if (!spot) {
        moved.push({ x, y });
        continue;
      }
      const { road, s, direction, offset } = spot;
      const along = road.path.at(s);
      const crossing = Math.abs(along.dx * dx + along.dy * dy) < 0.8;
      // Between two carriageways there is no way to the right lane.
      const wrongSide = road.section.medianHalf > 0 && offset * direction < 0;
      const arm = junctionAt(spot);
      if (arm) {
        const before = moved.at(-1);
        if (!inside && before && arm.yields) before.pace = caution;
        inside = true;
        continue;
      }
      inside = false;
      moved.push(crossing || wrongSide ? { x, y } : besideLane(road, s, streets.lane({ road, s, direction }, true)));
    }
    a = b;
  });
  return moved;
}

/** Streets for those who follow them instead of cutting across. */
export interface StreetGuide extends Pick<Streets, 'spots' | 'walk' | 'lane' | 'inLane' | 'toJunction'> {
  at(x: number, y: number, vx: number, vy: number, beside?: number): (Spot & { offset: number }) | null;
}

/** The streets of a map that was loaded at once. */
export class Streets {
  private readonly roads: ReadonlyMap<number, Road>;
  private readonly stops = new Map<number, { s: number; junction: Junction }[]>();
  private readonly painted: GameMap['markings']['stops'];
  /** Directions of ramps: a car on the Autobahn may only leave and join on its own side. */
  private readonly ramps = new Map<number, { main: number; side: 1 | -1; kind: 'exit' | 'entry' }>();
  private readonly cells = new Map<number, { road: Road; s: number }[]>();
  /** Every so many metres of every street that cars use. */
  readonly spots: readonly { road: Way; s: number; x: number; y: number }[];

  constructor({ roads, junctions, ramps, markings }: GameMap) {
    this.painted = markings.stops;
    const open = roads.filter(({ kind }) => kind !== 'pedestrian');
    this.roads = new Map(open.map((road) => [road.id, road]));
    for (const { road, main, side, kind } of ramps) this.ramps.set(road, { main, side, kind });
    for (const junction of junctions) {
      for (const { road, s } of junction.arms) {
        const list = this.stops.get(road) ?? [];
        this.stops.set(road, list);
        if (!list.some((stop) => stop.junction === junction && Math.abs(stop.s - s) < 1)) list.push({ s, junction });
      }
    }
    const spots: { road: Road; s: number; x: number; y: number }[] = [];
    for (const road of open) {
      for (let s = LOOK_UP / 2; s < road.path.length; s += LOOK_UP) {
        const { x, y } = road.path.at(s);
        spots.push({ road, s, x, y });
        const key = this.key(x, y);
        const cell = this.cells.get(key);
        if (cell) cell.push({ road, s });
        else this.cells.set(key, [{ road, s }]);
      }
    }
    this.spots = spots;
  }

  /** The street at a place, or null off the road. `beside` is how far one may be from the kerb. */
  at(x: number, y: number, vx: number, vy: number, beside = 2 * M): (Spot<Road> & { offset: number }) | null {
    const seen = new Set<Road>();
    let best: { road: Road; s: number; offset: number } | null = null;
    let least = Infinity;
    const reach = Math.ceil((16 * M) / GRID);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        for (const { road } of this.cells.get(this.key(x + dx * GRID, y + dy * GRID)) ?? []) {
          if (seen.has(road)) continue;
          seen.add(road);
          const { s, offset } = road.path.project(x, y);
          if (Math.abs(offset) > road.section.half + beside) continue;
          // At junctions the street that leads the way one is going counts.
          const { dx: ax, dy: ay } = road.path.at(s);
          const speed = Math.hypot(vx, vy);
          const along = speed > M ? Math.abs(vx * ax + vy * ay) / speed : 1;
          const score = Math.abs(offset) / road.section.half + (1 - along) * 2;
          if (score < least) [best, least] = [{ road, s, offset }, score];
        }
      }
    }
    if (!best) return null;
    const { dx, dy } = best.road.path.at(best.s);
    const direction = vx * dx + vy * dy >= 0 || best.road.oneway ? 1 : -1;
    return { ...best, direction };
  }

  /** Where one gets by following streets for `distance` px. Ends early in a dead end. */
  walk(start: Spot, distance: number, choose: Choice, offset?: (spot: Spot) => number): StreetPoint[] {
    const beside = offset ?? ((spot) => this.lane(spot));
    const points: StreetPoint[] = [];
    let { road, s, direction } = start as Spot<Road>;
    let gone = 0;
    let left: Junction | null = null;
    /** Rest of the junction behind, where nobody has a lane. */
    let clearing = 0;
    while (gone <= distance) {
      const stop = this.nextStop(road, s, direction, left);
      const toStop = stop ? stop.away : road.path.closed ? Infinity : direction > 0 ? road.path.length - s : s;
      const arrival = stop?.junction.arms.find((arm) => arm.road === road.id && arm.direction !== direction);
      const toEdge = stop ? toStop - (arrival ? arrival.clear + LINE : 0) : toStop;
      const toLine = stop && arrival ? Math.min(this.toPainted(road, s, direction, toStop), toEdge) : Infinity;
      const stride = clearing > 0 ? Math.min(clearing, toStop) : Math.min(STRIDE, toLine > 0.01 ? toLine : Infinity, toEdge > 0.01 ? toEdge : toStop);
      if (stride > 0) {
        s = road.path.fit(s + direction * stride);
        gone += stride;
        if (toEdge > 0.01) {
          const spot: Spot<Road> = { road, s, direction };
          const point: StreetPoint = { ...besideLane(road, s, beside(spot)), gone, spot };
          if (stop && arrival && toLine > 0.01 && stride > toLine - 0.01) point.gate = { junction: stop.junction, control: this.rightOfWay(arrival), passed: false };
          points.push(point);
        }
        clearing = 0;
      }
      if (toStop - stride > 0.01) continue;
      if (!stop) break;
      left = stop.junction;
      const heading = road.path.at(s);
      const [dx, dy] = [heading.dx * direction, heading.dy * direction];
      const arrived = Math.atan2(dy, dx);
      const options = this.exits(stop.junction, { road, s, direction })
        .map((arm) => ({ arm, turn: turnBetween(arrived, arm.heading) }));
      if (options.length === 0) break;
      const { arm } = choose(options);
      const next = this.roads.get(arm.road) as Road;
      ({ s, direction } = arm);
      clearing = arm.clear;
      road = next;
    }
    return points;
  }

  /** Middle of the lane for cars on the right, or of the one next to the middle of the road for those in a hurry. */
  lane({ road, direction }: Spot, hurry = false): number {
    const lanes = road.section.lanes.filter((lane) => lane.use === 'car' && (lane.direction === direction || road.spec.shared));
    return lanes.length > 0 ? lanes[hurry ? 0 : lanes.length - 1].offset : 0;
  }

  /** See `moveIntoLanes`. */
  inLane(from: Point, way: readonly Point[], caution: number): (Point & { pace?: number })[] {
    return moveIntoLanes(from, way, caution, this, ({ road, s, direction }) => {
      const arm = this.armAt(road, s, direction);
      return arm && { yields: ['give_way', 'stop', 'none'].includes(this.rightOfWay(arm)) };
    });
  }

  /** The arm of a junction on which one arrives or leaves at this place, null between junctions. */
  private armAt(road: Road, s: number, direction: 1 | -1): Arm | null {
    for (const stop of this.stops.get(road.id) ?? []) {
      const arms = stop.junction.arms.filter((arm) => arm.road === road.id);
      if (Math.abs(stop.s - s) < Math.max(...arms.map(({ clear }) => clear)) + LINE) return arms.find((arm) => arm.direction !== direction) ?? arms[0];
    }
    return null;
  }

  /** Traffic lights are off for now, so the signs beside them count. */
  private rightOfWay({ control, main }: Arm): Arm['control'] {
    return control === 'signals' ? (main ? 'priority' : 'give_way') : control;
  }

  /** Way in px until a car stands in front of the line painted before the next junction, Infinity if there is none ahead. */
  private toPainted(road: Road, s: number, direction: 1 | -1, toJunction: number): number {
    let nearest = Infinity;
    for (const line of this.painted) {
      if (line.road !== road.id || line.direction !== direction) continue;
      const away = (line.s - s) * direction;
      if (away <= toJunction && toJunction - away < LINE_WITHIN) nearest = away - NOSE;
    }
    return nearest;
  }

  /** Distance along the street to the nearest junction, in either direction. */
  toJunction(road: Way, s: number): number {
    return Math.min(...(this.stops.get((road as Road).id) ?? []).map((stop) => Math.abs(stop.s - s)), Infinity);
  }

  private nextStop(road: Road, s: number, direction: 1 | -1, left: Junction | null): { junction: Junction; away: number } | null {
    let best: { junction: Junction; away: number } | null = null;
    for (const stop of this.stops.get(road.id) ?? []) {
      let away = (stop.s - s) * direction;
      if (road.path.closed && away < 0) away += road.path.length;
      if (away < 0 || (stop.junction === left && away < 1) || (best && away >= best.away)) continue;
      best = { junction: stop.junction, away };
    }
    return best;
  }

  /** Ways out of a junction that one may take, except back. */
  private exits(junction: Junction, from: Spot<Road>): Arm[] {
    return junction.arms.filter((arm) => {
      const road = this.roads.get(arm.road);
      if (!road || (arm.road === from.road.id && arm.direction !== from.direction)) return false;
      if (road.oneway && arm.direction < 0) return false;
      const leaving = this.ramps.get(arm.road);
      if (leaving && leaving.main === from.road.id) return leaving.kind === 'exit' && leaving.side === from.direction;
      const joining = this.ramps.get(from.road.id);
      if (joining && joining.main === arm.road) return arm.direction === joining.side;
      return true;
    });
  }

  private key(x: number, y: number): number {
    return (Math.floor(y / GRID) + 4096) * 16384 + Math.floor(x / GRID) + 4096;
  }
}
