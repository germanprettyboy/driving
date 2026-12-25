import type { Gate } from '../ai/streets.ts';
import { angleDelta, clamp, lerp } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { RoadPath } from '../map/road-path.ts';
import type { Point } from '../physics/polygon.ts';
import type { BusStop, Itinerary } from './bus-plan.ts';
import type { LaneEdge } from './tile.ts';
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

/** Where a car arrives in a lane that others may be driving in: after a change of lanes, or where a ramp ends. */
export interface Join extends Point {
  /** Where on the route the car begins to move over, and where it has arrived. */
  start: number;
  end: number;
  angle: number;
  /** To the left -1, to the right 1, 0 for those who keep their lane. */
  side: -1 | 0 | 1;
}

/** A stop of a bus: where on the route its nose has to stand. */
export interface Halt {
  s: number;
  stop: BusStop;
}

/** A way out of a junction with the lanes that lead there, counted from the left. */
interface Exit {
  arm: Arm;
  turn: number;
  lanes: number[];
}

/** Distance between two points, and how far sideways speed in bends goes, in m/s². */
const STEP = 2 * M;
const SIDEWAYS = 2.4;
const SLOWEST = 3.2;
/** Turns smaller than this are none. */
const STRAIGHT = 0.5;
/** Seconds that a change of lanes takes, and the least way for it. */
const CHANGE = 3.2;
const CHANGE_WAY = 28 * M;
/** How fast cars drift sideways where a ramp leaves or joins, in m/s, and how far around the node that may go on. */
const DRIFT = 1.5;
const DRIFT_WAY = 150 * M;
/** From this speed limit on ramps join like the teeth of a zip instead of waiting at a line. */
const FAST = 60;
/** Trucks and coaches may not go faster, in m/s. */
const HEAVY = 23.5;
/** Bits of `LaneEdge.turns`. */
const [LEFT, AHEAD, RIGHT, MERGES] = [1, 2, 4, 24];
/** How much people like a kind of street. */
const LIKED: Record<string, number> = { motorway: 6, motorway_link: 3, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 1.5, residential: 1, living_street: 0.25, service: 0.05, driveway: 0.01, parking_aisle: 0.01, pedestrian: 0, track: 0 };
/** How likely somebody takes an exit for which they have to cross so many lanes, on fast roads and on others. */
const REACHES = [[1, 0.35, 0.05, 0.01], [1, 0.8, 0.5, 0.3]];

export function likes({ kind, busway }: Pick<LaneEdge, 'kind' | 'busway'>): number {
  return busway ? 0 : LIKED[kind] ?? 0.5;
}

/** How many lanes a street has for those who drive in a direction. */
export function lanesOf({ lanes }: LaneEdge, direction: number): number {
  return lanes[direction > 0 ? 0 : 1];
}

/** Share of the speed limit that people drive in a lane. On motorways the left lane is the fast one. */
function tempo({ speed }: LaneEdge, lane: number, count: number): number {
  if (speed < 80 || count < 2) return 1;
  const left = 1 - lane / (count - 1);
  return speed >= 120 ? lerp(0.82, 1.18, left) : lerp(0.92, 1.1, left);
}

/** A point beside a way. Around a corner its side turns gradually, so that the lines of outer lanes have no jumps. */
function beside(path: RoadPath, s: number, offset: number): Point {
  const { x, y } = path.at(s);
  const [a, b] = [path.at(s - 4 * M), path.at(s + 4 * M)];
  const [dx, dy] = [a.dx + b.dx, a.dy + b.dy];
  const length = Math.hypot(dx, dy) || 1;
  return { x: x - (dy / length) * offset, y: y + (dx / length) * offset };
}

/** The line of one car through the streets. It grows ahead and is forgotten behind. */
export class Route {
  points: RoutePoint[] = [];
  crossings: Crossing[] = [];
  joins: Join[] = [];
  halts: Halt[] = [];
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
  /** The streets that a bus has to take, and which of them `way` is. Whoever has none goes where they like. */
  plan: Itinerary | null;
  step: number;

  constructor(ways: CityWays, random: Rng, start: { road: CityWay; s: number; direction: 1 | -1 }, lane: number, haste: number, { main = false, from, plan = null, step = 0 }: { main?: boolean; from?: Point; plan?: Itinerary | null; step?: number } = {}) {
    this.main = main;
    this.plan = plan;
    this.step = step;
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

  /** Speed limit in m/s on the way that is added next: at the start that is the first one. */
  get limit(): number {
    return this.way.edge.speed / 3.6;
  }

  /** Adds streets until the route reaches as far as `s`. */
  grow(s: number): void {
    for (let i = 0; i < 12 && !this.ended && this.length < s && this.sees(); i++) this.extend();
  }

  /** Whether the next street of the plan is there already. Those who go where they like take what there is. */
  private sees(): boolean {
    const next = this.plan?.streets[this.step + 1];
    return next === undefined || this.ways.ways.has(Math.abs(next) - 1);
  }

  /** Forgets what lies behind. Returns how many points that were. */
  prune(index: number): number {
    if (index < 60) return 0;
    const count = index - 10;
    this.points.splice(0, count);
    this.crossings = this.crossings.filter(({ leave }) => leave > this.points[0].s);
    this.joins = this.joins.filter(({ end }) => end > this.points[0].s);
    this.halts = this.halts.filter(({ s }) => s > this.points[0].s);
    return count;
  }

  /** The middles of the lanes in a direction, from left to right as their drivers see them. */
  private lanes(way: CityWay, direction: number): number[] {
    const offsets = way.section.lanes.filter((lane) => lane.direction === direction).map(({ offset }) => offset * direction);
    return offsets.sort((a, b) => a - b).map((offset) => offset * direction);
  }

  /** All ways out of the junction ahead with the lanes that lead there, by the arrows on the road or, where there are none, by custom. */
  private exits(end: 0 | 1): Exit[] {
    const { way, ways, direction } = this;
    const heading = way.path.at(direction > 0 ? way.path.length : 0);
    const count = lanesOf(way.edge, direction);
    const every = Array.from({ length: count }, (_, i) => i);
    const masks = way.edge.turns[direction > 0 ? 0 : 1];
    const found = ways.exits(way.nodes[end], { way, end }).map((arm) => ({ arm, turn: turnInto(heading.dx * direction, heading.dy * direction, arm), wide: lanesOf(arm.way.edge, arm.end === 0 ? 1 : -1) }));
    const flat = found.filter(({ turn }) => Math.abs(turn) < STRAIGHT);
    const main = flat.reduce<(typeof flat)[number] | null>((best, exit) => {
      const better = best ? likes(exit.arm.way.edge) - likes(best.arm.way.edge) || Math.abs(best.turn) - Math.abs(exit.turn) : 1;
      return better > 0 ? exit : best;
    }, null);
    return found.map((exit) => {
      const { arm, turn, wide } = exit;
      const bit = turn < -STRAIGHT ? LEFT : turn > STRAIGHT ? RIGHT : exit === main || !main ? AHEAD : turn < main.turn ? LEFT : RIGHT;
      const lanes = every.filter((i) => (masks[i] & bit) !== 0);
      if (lanes.length > 0) return { arm, turn, lanes };
      if (Math.abs(turn) >= STRAIGHT) return { arm, turn, lanes: [bit === LEFT ? 0 : count - 1] };
      if (exit !== main) return { arm, turn, lanes: bit === RIGHT ? every.slice(-clamp(wide, 1, count)) : every.slice(0, clamp(wide, 1, count)) };
      // Whoever goes on leaves the outer lanes to those who do not, if there are lanes to spare. Lanes that end lead nowhere.
      const spare = Math.max(count - wide, 0);
      const right = Math.min(spare, flat.reduce((sum, other) => sum + (other !== main && other.turn > main.turn ? other.wide : 0), 0));
      const left = flat.length > 1 ? spare - right : 0;
      const open = every.filter((i) => i >= left && i < count - right && (masks[i] & MERGES) === 0);
      return { arm, turn, lanes: open.length > 0 ? open : every };
    });
  }

  /** The exit that the plan wants. Where it has ended, or the way there does not exist, a bus goes on as it likes. */
  private choose(exits: readonly Exit[]): Exit | null {
    const wanted = this.plan?.streets[this.step + 1];
    const planned = wanted === undefined ? undefined : exits.find(({ arm }) => arm.way.id === Math.abs(wanted) - 1 && arm.end === (wanted > 0 ? 0 : 1));
    if (planned) {
      this.step++;
      return planned;
    }
    this.plan = null;
    return this.pick(exits);
  }

  private pick(exits: readonly Exit[]): Exit | null {
    const { way } = this;
    const reaches = REACHES[way.edge.speed >= 80 ? 0 : 1];
    const choices = exits.map((exit) => {
      const { arm, turn, lanes } = exit;
      const leads = !arm.way.edge.blind[arm.end];
      const width = Math.abs(turn);
      let score = likes(arm.way.edge) * (width < STRAIGHT ? 2.4 : width > 2.3 ? 0.02 : 1);
      score *= reaches[Math.min(...lanes.map((lane) => Math.abs(lane - this.lane)), reaches.length - 1)];
      if (!leads) score *= 0.001;
      if (this.main && likes(arm.way.edge) < 2) score *= 0.02;
      return { exit, score };
    });
    let left = this.random() * choices.reduce((sum, { score }) => sum + score, 0);
    return (choices.find(({ score }) => (left -= score) < 0) ?? choices[0])?.exit ?? null;
  }

  /** Others who arrive at the same node side by side with this street: how many lanes, and on which side. */
  private neighbours(end: 0 | 1, exit: Exit): { lanes: number; side: -1 | 1 }[] {
    const { way, direction } = this;
    const node = way.nodes[end];
    const { dx, dy } = way.path.at(direction > 0 ? way.path.length : 0);
    const back = (path: RoadPath, at: 0 | 1): Point => path.at(at === 1 ? path.length - 30 * M : 30 * M);
    const own = back(way.path, end);
    return node.arms.flatMap((arm) => {
      if (arm.way === way || arm === exit.arm || (arm.way.oneway && arm.end === 0)) return [];
      if (Math.abs(turnInto(dx * direction, dy * direction, arm)) < Math.PI - 0.6) return [];
      const their = back(arm.way.path, arm.end);
      const right = (dx * (their.y - own.y) - dy * (their.x - own.x)) * direction;
      return [{ lanes: lanesOf(arm.way.edge, arm.end === 1 ? 1 : -1), side: right > 0 ? 1 : -1 } as const];
    });
  }

  /** Whether nobody has to stop here: where a ramp leaves or joins, or a road only changes. */
  private flows(end: 0 | 1, exit: Exit, joining: boolean): boolean {
    const { way, direction } = this;
    if (Math.abs(exit.turn) > 0.6 || (joining && Math.max(way.edge.speed, exit.arm.way.edge.speed) < FAST)) return false;
    const { dx, dy } = way.path.at(direction > 0 ? way.path.length : 0);
    return way.nodes[end].arms.every((arm) => (arm.way === way && arm.end === end) || arm === exit.arm || (arm.way.oneway && Math.abs(Math.sin(turnInto(dx * direction, dy * direction, arm))) < 0.55));
  }

  /** The lane in which somebody ends up behind the junction. */
  private arrive(end: 0 | 1, exit: Exit, others: readonly { lanes: number; side: -1 | 1 }[], offset: number, lanes: readonly number[]): number {
    const { arm, turn } = exit;
    const last = lanes.length - 1;
    const place = Math.max(exit.lanes.indexOf(this.lane), 0);
    if (turn < -STRAIGHT) return Math.min(place, last);
    if (turn > STRAIGHT) return Math.max(last - (exit.lanes.length - 1 - place), 0);
    const count = lanesOf(this.way.edge, this.direction);
    if (others.length > 0) return clamp(others.some(({ side }) => side < 0) ? last - (count - 1 - this.lane) : this.lane, 0, last);
    // Straight ahead, whatever number that lane has.
    const { path } = this.way;
    const { dx, dy } = path.at(this.direction > 0 ? path.length : 0);
    const own = path.beside(end === 1 ? path.length : 0, offset);
    const start = arm.end === 0 ? 0 : arm.way.path.length;
    const away = lanes.map((each) => {
      const { x, y } = arm.way.path.beside(start, each);
      return Math.abs(dx * (y - own.y) - dy * (x - own.x));
    });
    return away.indexOf(Math.min(...away));
  }

  /**
   * Where to leave this way and where to begin on the next one, measured from their node, so that the car drifts over calmly. The line of a ramp begins and
   * ends on the middle line of the road it belongs to, far from the lane that leads there.
   */
  private fit(leave: (away: number) => Point, enter: (away: number) => Point, from: Point, to: Point, most: readonly [number, number], pace: number): [number, number] {
    const slope = clamp(DRIFT / pace, 0.04, 0.3);
    for (let k = 0; k <= DRIFT_WAY; k += STEP) {
      for (const [out, into] of k === 0 ? [[0, 0]] : [[k, 0], [0, k], [k / 2, k / 2]]) {
        if (out > most[0] || into > most[1]) continue;
        const [a, b] = [leave(out), enter(into)];
        const [x, y] = [b.x - a.x, b.y - a.y];
        const along = Math.min(x * from.x + y * from.y, x * to.x + y * to.y);
        const across = Math.max(Math.abs(x * from.y - y * from.x), Math.abs(x * to.y - y * to.x));
        if (across <= slope * along + 0.12 * M && (along > 0.4 * M || Math.hypot(x, y) < 0.25 * M)) return [out, into];
      }
    }
    return [Math.min(most[0], 20 * M), Math.min(most[1], 20 * M)];
  }

  private extend(): void {
    const { way, direction, ways } = this;
    const { path, edge } = way;
    const end = direction > 0 ? 1 : 0;
    const offsets = this.lanes(way, direction);
    if (offsets.length === 0) {
      this.ended = true;
      return;
    }
    const from = this.lane = clamp(this.lane, 0, offsets.length - 1);
    const stops = this.plan?.stops.filter(({ step, served }) => step === this.step && !served) ?? [];
    const next = this.choose(this.exits(end));
    // Buses keep to the right, as that is where their stops are.
    if (next) this.lane = this.plan ? Math.max(...next.lanes) : next.lanes.reduce((best, lane) => (Math.abs(lane - from) < Math.abs(best - from) ? lane : best));
    const lane = this.lane;
    const speedOn = (each: LaneEdge, at: number, count: number): number => Math.min((each.speed / 3.6) * this.haste * tempo(each, at, count), this.main && each.speed > 80 ? HEAVY : Infinity);
    const top = speedOn(edge, lane, offsets.length);
    const left = direction > 0 ? path.length - this.at : this.at;
    const others = next ? this.neighbours(end, next) : [];
    const flows = next !== null && this.flows(end, next, others.length > 0);
    const matters = !flows && edge.clear[end] > 0;
    let skip = Math.min(flows ? 0 : edge.clear[end], path.length * 0.5, left);
    const first = this.points.length;
    if (!next) {
      this.serve(way, left - skip, from, lane, offsets, top, stops);
      this.ended = true;
      this.smooth(first);
      return;
    }

    const { arm, turn } = next;
    const heading = path.at(direction > 0 ? path.length : 0);
    const onward: 1 | -1 = arm.end === 0 ? 1 : -1;
    const lanes = this.lanes(arm.way, onward);
    const target = this.arrive(end, next, others, offsets[lane], lanes);
    let into = Math.min(flows ? 0 : arm.way.edge.clear[arm.end], arm.way.path.length * 0.5);
    const start = (away: number): number => (onward > 0 ? away : arm.way.path.length - away);
    if (Math.abs(turn) < STRAIGHT) {
      const [a, b] = [heading, arm.way.path.at(start(into))];
      const [out, more] = this.fit((away) => beside(path, end === 1 ? path.length - skip - away : skip + away, offsets[lane]), (away) => beside(arm.way.path, start(into + away), lanes[target] ?? 0),
        { x: a.dx * direction, y: a.dy * direction }, { x: b.dx * onward, y: b.dy * onward }, [Math.max(left - skip - STEP, 0), arm.way.path.length * 0.7 - into], top);
      skip += out;
      into += more;
    }
    this.serve(way, left - skip, from, lane, offsets, top, stops);
    const control = ways.control(way, end);
    const line = this.length - Math.max(edge.stop[end] - skip, 0);
    const before = this.points[this.points.length - 1];
    const old = this.points[Math.max(this.points.length - 2, 0)];

    this.way = arm.way;
    this.direction = onward;
    this.lane = target;
    this.at = start(into);
    const place = beside(arm.way.path, this.at, lanes[target] ?? 0);
    const along = arm.way.path.at(this.at);
    const angle = before === old ? Math.atan2(heading.dy * direction, heading.dx * direction) : Math.atan2(before.y - old.y, before.x - old.x);
    this.bend(before, angle, place, Math.atan2(along.dy * onward, along.dx * onward), Math.min(top, speedOn(arm.way.edge, target, lanes.length)), edge.level > 0 && arm.way.edge.level > 0);
    if (matters) {
      this.crossings.push({ way, end, control, line, leave: this.length, heading: Math.atan2(heading.dy * direction, heading.dx * direction), turn, passed: false });
    } else if (others.length > 0) {
      const side = !edge.link ? 0 : others.every((other) => other.side < 0) ? -1 : 1;
      this.join(this.points.length - 1, before.s - 60 * M, side);
    }
    this.smooth(first);
  }

  /** Lays the line along a way. Buses stop in the outer lane and change over afterwards. */
  private serve(way: CityWay, room: number, from: number, to: number, offsets: readonly number[], top: number, stops: readonly BusStop[]): void {
    let [lane, gone] = [from, 0];
    const start = this.at;
    for (const stop of stops) {
      const far = clamp((this.direction > 0 ? stop.at - start : way.path.length - stop.at - start) * this.direction, gone, room);
      this.follow(way, far - gone, lane, offsets.length - 1, offsets, top);
      [lane, gone] = [offsets.length - 1, far];
      this.at = start + this.direction * far;
      this.halts.push({ s: this.length, stop });
    }
    this.follow(way, room - gone, lane, to, offsets, top);
  }

  /** Lays the line along a way, from one of its lanes to another one if need be. */
  private follow(way: CityWay, room: number, from: number, to: number, offsets: readonly number[], top: number): void {
    const { path, edge } = way;
    const steps = Math.abs(to - from);
    const long = Math.min(steps * Math.max(CHANGE_WAY, top * CHANGE * M), room * 0.9);
    // Early enough, and with some way left in the new lane.
    const begin = Math.max(room - long, 0) * 0.55;
    const count = Math.max(Math.round(room / STEP), 1);
    const base = this.length;
    for (let i = this.points.length === 0 ? 0 : 1; i <= count; i++) {
      const gone = (Math.max(room, 0) * i) / count;
      const share = steps === 0 || long < 1 ? 1 : clamp((gone - begin) / long, 0, 1);
      this.push(beside(path, this.at + this.direction * gone, lerp(offsets[from], offsets[to], share * share * (3 - 2 * share))), top, edge.level > 0);
    }
    if (steps === 0) return;
    const s = base + begin + long * 0.75;
    let i = this.points.length - 1;
    while (i > 1 && this.points[i - 1].s >= s) i--;
    this.join(i, base + begin - 2 * top * M, to < from ? -1 : 1);
  }

  private join(i: number, start: number, side: Join['side']): void {
    const { points } = this;
    if (i < 1) return;
    const { x, y, s } = points[i];
    this.joins.push({ x, y, start, end: s, side, angle: Math.atan2(y - points[i - 1].y, x - points[i - 1].x) });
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

  /** Works out how fast the bends of the new points may be taken. Mapped lines have corners, and the faster one drives, the longer is the piece of road that one steers along. */
  private smooth(first: number): void {
    const { points } = this;
    for (let i = Math.max(first - 10, 1); i < points.length - 1; i++) {
      const b = points[i];
      const reach = clamp(Math.round((b.pace * 0.7 * M) / STEP), 2, 11);
      const [a, c] = [points[Math.max(i - reach, 0)], points[Math.min(i + reach, points.length - 1)]];
      const turn = Math.abs(angleDelta(Math.atan2(b.y - a.y, b.x - a.x), Math.atan2(c.y - b.y, c.x - b.x)));
      if (turn < 0.03) continue;
      const radius = (c.s - a.s) / 2 / M / turn;
      b.pace = Math.min(b.pace, Math.max(Math.sqrt(SIDEWAYS * radius), SLOWEST));
    }
  }
}
