import type { Gate } from '../ai/streets.ts';
import { angleDelta, clamp, lerp } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Point } from '../physics/polygon.ts';
import { turnInto, type Arm, type CityWay, type CityWays } from './ways.ts';

/** A point of the line that a car follows. `s` is its distance from the start of the route in px, `pace` the highest speed there in m/s. */
export interface RoutePoint extends Point {
  s: number;
  pace: number;
  /** Whether it lies on a bridge. */
  raised: boolean;
}

/** Where a route enters a junction. */
export interface Crossing {
  way: CityWay;
  end: 0 | 1;
  control: Gate['control'];
  /** Where the nose has to stop, and where the junction is behind the car. */
  line: number;
  leave: number;
  /** Direction in which the car arrives, and how far it turns, positive to the right. */
  heading: number;
  turn: number;
  /** Whether the car has made up its mind and drives. */
  passed: boolean;
}

/** Distance between two points, and how far sideways speed in bends goes, in m/s². */
const STEP = 2 * M;
const SIDEWAYS = 2.4;
const SLOWEST = 3.2;
/** Way before a junction on which people sort themselves into lanes. */
const SORT = 45 * M;
/** Turns smaller than this are none. */
const STRAIGHT = 0.5;
/** How much people like a street. */
const LIKED: Record<string, number> = { motorway: 6, motorway_link: 3, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 1.5, residential: 1, living_street: 0.25, service: 0.05, driveway: 0.01, parking_aisle: 0.01, pedestrian: 0, track: 0 };

export function likes(kind: string): number {
  return LIKED[kind] ?? 0.5;
}

/** The line of one car through the streets. It grows ahead and is forgotten behind. */
export class Route {
  points: RoutePoint[] = [];
  crossings: Crossing[] = [];
  /** Whether nothing leads on from its end. */
  ended = false;
  /** Whether the vehicle is too long for back streets. */
  readonly main: boolean;
  private readonly ways: CityWays;
  private readonly random: Rng;
  /** The way that is added next, and where on it. */
  private way: CityWay;
  private direction: 1 | -1;
  private lane: number;
  private at: number;
  /** Share of the speed limit that this driver keeps. */
  private readonly haste: number;

  constructor(ways: CityWays, random: Rng, start: { road: CityWay; s: number; direction: 1 | -1 }, lane: number, haste: number, { main = false, from }: { main?: boolean; from?: Point } = {}) {
    this.main = main;
    this.ways = ways;
    this.random = random;
    this.way = start.road;
    this.direction = start.direction;
    this.at = start.s;
    this.lane = lane;
    this.haste = haste;
    if (from) this.points.push({ ...from, s: 0, pace: 6, raised: false });
  }

  get length(): number {
    return this.points[this.points.length - 1]?.s ?? 0;
  }

  /** Adds streets until the route reaches as far as `s`. */
  grow(s: number): void {
    for (let i = 0; i < 12 && !this.ended && this.length < s; i++) this.extend();
  }

  /** Forgets what lies behind. Returns how many points that were. */
  prune(index: number): number {
    if (index < 60) return 0;
    const count = index - 10;
    this.points.splice(0, count);
    this.crossings = this.crossings.filter(({ leave }) => leave > this.points[0].s);
    return count;
  }

  private lanes(way: CityWay, direction: number): number[] {
    const offsets = way.section.lanes.filter((lane) => lane.direction === direction).map(({ offset }) => offset * direction);
    return offsets.sort((a, b) => a - b).map((offset) => offset * direction);
  }

  private pick(end: 0 | 1, heading: { dx: number; dy: number }): { arm: Arm; turn: number } | null {
    const { way, ways } = this;
    const node = way.nodes[end];
    const choices = ways.exits(node, { way, end }).map((arm) => {
      const turn = turnInto(heading.dx * this.direction, heading.dy * this.direction, arm);
      const far = arm.way.nodes[arm.end === 0 ? 1 : 0];
      const leads = arm.way.path.length > 60 * M || ways.exits(far, { way: arm.way, end: arm.end === 0 ? 1 : 0 }).length > 0;
      const width = Math.abs(turn);
      let score = likes(arm.way.edge.kind) * (width < STRAIGHT ? 2.4 : width > 2.3 ? 0.02 : 1);
      if (!leads) score *= 0.001;
      if (this.main && likes(arm.way.edge.kind) < 2) score *= 0.02;
      return { arm, turn, score };
    });
    let left = this.random() * choices.reduce((sum, { score }) => sum + score, 0);
    return choices.find(({ score }) => (left -= score) < 0) ?? choices[0] ?? null;
  }

  private extend(): void {
    const { way, direction, ways } = this;
    const { path, edge } = way;
    const end = direction > 0 ? 1 : 0;
    const skip = Math.min(edge.clear[end], path.length * 0.5);
    const until = direction > 0 ? path.length - skip : skip;
    const top = edge.speed / 3.6 * this.haste;
    const heading = path.at(direction > 0 ? path.length : 0);
    const next = this.pick(end, heading);
    const offsets = this.lanes(way, direction);
    if (offsets.length === 0) {
      this.ended = true;
      return;
    }
    this.lane = clamp(this.lane, 0, offsets.length - 1);
    const from = offsets[this.lane];
    if (next && Math.abs(next.turn) > STRAIGHT) this.lane = next.turn < 0 ? 0 : offsets.length - 1;
    const to = offsets[this.lane];
    const room = Math.abs(until - this.at);
    const sort = Math.min(SORT, room);
    const first = this.points.length;
    const count = Math.max(Math.round(room / STEP), 1);
    // Half a stop line's distance before the junction the lane is reached.
    for (let i = first === 0 ? 0 : 1; i <= count; i++) {
      const gone = (room * i) / count;
      const share = from === to ? 1 : clamp((gone - (room - sort) * 0.6) / (sort * 0.75), 0, 1);
      this.push(path.beside(this.at + direction * gone, lerp(from, to, share * share * (3 - 2 * share))), top, edge.level > 0);
    }
    if (!next) {
      this.ended = true;
      this.smooth(first);
      return;
    }
    const { arm, turn } = next;
    const control = ways.control(way, end);
    const line = this.length - Math.max(edge.stop[end] - skip, 0);
    const matters = edge.clear[end] > 0;
    const before = this.points[this.points.length - 1];
    const old = this.points[Math.max(this.points.length - 2, 0)];

    this.way = arm.way;
    this.direction = arm.end === 0 ? 1 : -1;
    const lanes = this.lanes(arm.way, this.direction);
    this.lane = Math.abs(turn) > STRAIGHT ? (turn < 0 ? 0 : lanes.length - 1) : clamp(this.lane + (offsets.length < lanes.length && this.random() < 0.5 ? lanes.length - offsets.length : 0), 0, Math.max(lanes.length - 1, 0));
    const into = Math.min(arm.way.edge.clear[arm.end], arm.way.path.length * 0.5);
    this.at = this.direction > 0 ? into : arm.way.path.length - into;
    const start = arm.way.path.beside(this.at, lanes[this.lane] ?? 0);
    const along = arm.way.path.at(this.at);
    this.bend(before, Math.atan2(before.y - old.y, before.x - old.x), start, Math.atan2(along.dy * this.direction, along.dx * this.direction), Math.min(top, (arm.way.edge.speed / 3.6) * this.haste), edge.level > 0 && arm.way.edge.level > 0);
    if (matters) {
      this.crossings.push({ way, end, control, line, leave: this.length, heading: Math.atan2(heading.dy * direction, heading.dx * direction), turn, passed: false });
    }
    this.smooth(first);
  }

  private push({ x, y }: Point, pace: number, raised: boolean): void {
    const last = this.points[this.points.length - 1];
    const step = last ? Math.hypot(x - last.x, y - last.y) : 0;
    if (last && step < 0.25 * M) return;
    this.points.push({ x, y, s: last ? last.s + step : 0, pace, raised });
  }

  /** An even curve through the junction. */
  private bend(a: Point, from: number, b: Point, to: number, pace: number, raised: boolean): void {
    const away = Math.hypot(b.x - a.x, b.y - a.y);
    if (away < 0.25 * M) return;
    const reach = away * (0.34 + 0.06 * Math.min(Math.abs(angleDelta(from, to)), 1.6));
    const [p, q] = [{ x: a.x + Math.cos(from) * reach, y: a.y + Math.sin(from) * reach }, { x: b.x - Math.cos(to) * reach, y: b.y - Math.sin(to) * reach }];
    const count = Math.max(Math.ceil((away * 1.1) / STEP), 1);
    for (let i = 1; i <= count; i++) {
      const t = i / count;
      const u = 1 - t;
      const [c0, c1, c2, c3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      this.push({ x: c0 * a.x + c1 * p.x + c2 * q.x + c3 * b.x, y: c0 * a.y + c1 * p.y + c2 * q.y + c3 * b.y }, pace, raised);
    }
  }

  /** Works out how fast the bends of the new points may be taken. */
  private smooth(first: number): void {
    const { points } = this;
    for (let i = Math.max(first - 3, 1); i < points.length - 1; i++) {
      const [a, b, c] = [points[Math.max(i - 2, 0)], points[i], points[Math.min(i + 2, points.length - 1)]];
      const turn = Math.abs(angleDelta(Math.atan2(b.y - a.y, b.x - a.x), Math.atan2(c.y - b.y, c.x - b.x)));
      if (turn < 0.03) continue;
      const radius = (c.s - a.s) / 2 / M / turn;
      b.pace = Math.min(b.pace, Math.max(Math.sqrt(SIDEWAYS * radius), SLOWEST));
    }
  }
}
