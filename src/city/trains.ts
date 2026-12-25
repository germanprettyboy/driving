import { angleDelta, clamp } from '../core/math.ts';
import { createRng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { createBody, updateShape, type Body } from '../physics/body.ts';
import type { Point } from '../physics/polygon.ts';
import type { World } from '../sim/world.ts';
import { FLAG } from './build.ts';
import type { City } from './city.ts';
import { sideOfPlatform, type OnRails, type Outlook, type Shown } from './on-rails.ts';
import type { TrainKind } from './train-kinds.ts';
import { PULL, type Moment, type RailLine, type TrainPlan, type Trip } from './train-plan.ts';

/** Distances to the player in m: where trains may appear, within which their cars are real, and how far away trains are known. */
const OUT_OF_VIEW = 125;
const REAL = 390;
const KNOWN = 1000;
const MOST = 24;
/** m/s² of the brakes for something on the rails, and for another train in front. */
const EMERGENCY = 1.3;
const BRAKE = 0.8;
/** Kilograms that a driver brakes for, and room that is left in front of it in m. */
const HEAVY = 250;
const ROOM = 6;
/** Seconds in front of something that does not move until the train shoves it aside, and how fast it does. */
const PATIENCE = 20;
const SHOVE = 1.8;
/** Seconds after which one that stands behind another one goes on, as it would never get out of a jam. */
const JAM = 90;
/** Seconds that the doors move, and how much faster than time a late train gets ready to leave. */
const DOORS = 2;
const HASTE = 3;
/** Drivers know this many seconds ahead that a train comes, and wait in front of the rails as if it came so many seconds earlier. That is what barriers do. */
const FORESIGHT = 24;
const WARNING = 14;
/** They stop so many m further away from the rails than for a tram. */
const BARRIER = 2.6;
/** Metres between two places on the rails that drivers know, how many of them make up a piece, and how far from the player there is any traffic. */
const STEP = 8;
const PIECE = 10;
const TRAFFIC = 330;
/** Middles of cars on neighbouring tracks are further apart than this, in m. */
const TIGHT = 2.7;
/** Seconds of the timetable that are compared before a train appears, and in which steps. */
const CLASH = 120;
const CLASH_STEP = 4;

interface Place {
  x: number;
  y: number;
  angle: number;
  level: number;
}

/** Whether a place on the rails lies under a car, or so close to it that both are on the same track. */
function covers({ x, y, angle, level }: Place, length: number, place: { x: number; y: number; level: number }): boolean {
  if (place.level !== level) return false;
  const [dx, dy] = [place.x - x, place.y - y];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return Math.abs(dx * cos + dy * sin) < length / 2 + M && Math.abs(dy * cos - dx * sin) < TIGHT * M;
}

/** A train on its way through the day. The clock alone says where it is, unless something heavy lies on the rails. */
export class Train implements OnRails {
  readonly kind: TrainKind;
  readonly bodies: readonly Body[];
  readonly voice: number;
  /** The first trip of the day that it makes. */
  readonly root: number;
  /** Which parts of its cars are above ground. */
  readonly shown: Shown[];
  speed = 0;
  readonly squeal = 0;
  braking = false;
  doors = 0;
  side: 1 | -1 = 1;
  turned: boolean;
  /** Whether its cars are part of the world. */
  isReal = false;
  /** Seconds that it has lost. */
  late = 0;
  /** Its middle, and whether that is above ground. */
  x = 0;
  y = 0;
  isAbove = true;
  private readonly plan: TrainPlan;
  private trip: Trip;
  /** Seconds since the first departure of its trip. */
  private clock: number;
  private now: Moment;
  private line: RailLine;
  /** Metres until something is in the way, whether that is another train, and how long it has stood there. */
  private room = Infinity;
  private isBehind = false;
  private blocked = 0;
  private whistled = 0;
  private outlooks: Outlook[] = [];
  private places: Place[] = [];
  /** Whether they stand, which saves all the work. */
  private isStill = false;

  constructor(plan: TrainPlan, number: number, clock: number, ids: () => number) {
    this.plan = plan;
    this.trip = plan.trip(number);
    this.root = plan.rootOf(number);
    this.kind = this.trip.kind;
    this.clock = clock;
    this.now = plan.moment(this.trip, clock);
    this.line = plan.line(this.trip.way, this.now.run);
    // Nobody knows which end of it is in front, but there has to be a cab.
    this.turned = this.root % 2 === 1 && this.kind.parts[this.kind.parts.length - 1].ends[1] !== 'none';
    this.bodies = this.kind.parts.map(({ length, width, mass }) => {
      const body = createBody({ id: ids(), x: 0, y: 0, angle: 0, length: length - 6, width, mass });
      body.railed = true;
      return body;
    });
    this.shown = this.bodies.map(() => []);
    this.voice = this.bodies[0].id;
    this.speed = this.now.speed;
    this.appear();
  }

  /** Whether somebody waits for its next trip or it has one at all. */
  get ended(): boolean {
    const { trip: { profile, next }, clock } = this;
    return next < 0 && clock > profile[profile.length - 1];
  }

  /** Metres from a place to the nearest of its cars that is above ground; infinite if there is none. */
  distance(x: number, y: number): number {
    let near = Infinity;
    this.places.forEach((place, i) => {
      if (this.shown[i].length > 0) near = Math.min(near, Math.hypot(place.x - x, place.y - y) / M - this.kind.parts[i].length / 2 / M);
    });
    return near;
  }

  /** What drivers around have to know about it, a piece of its way each. */
  outlook(): Outlook[] {
    return this.outlooks;
  }

  /** Lets the clock run on and gives the cars the speed to get there. Only a few times per second it looks where it goes. */
  drive(world: World, dt: number, others: readonly Train[], look: boolean): void {
    if (look && this.isReal) this.watch(world, others);
    const rate = this.pace(world, dt);
    this.late = Math.max(this.late + (1 - rate) * dt, 0);
    this.clock += rate * dt;
    const before = this.now;
    this.find();
    if (look) this.foresee(world.player.body);
    const { s, stood, stands } = this.now;
    this.doors = stands > 0 ? clamp(Math.min(stood - 1, stands - 1.5) / DOORS, 0, 1) : 0;
    if (!this.isReal) {
      if (look) this.appear();
      return;
    }
    if (stands > 0 && (before.stands === 0 || this.doors === 0)) this.side = sideOfPlatform(world, this.bodies, this.side);
    const isStill = s === before.s && before.speed === 0;
    if (!isStill) this.places = this.where();
    this.bodies.forEach((body, i) => {
      const { x, y, angle } = this.places[i];
      body.resting = isStill && this.isStill;
      body.vx = body.resting ? 0 : (x - body.x) / dt;
      body.vy = body.resting ? 0 : (y - body.y) / dt;
      body.spin = body.resting ? 0 : angleDelta(body.angle, angle) / dt;
    });
    this.isStill = isStill;
  }

  /** Decides how fast to go. Returns how fast the clock runs: slower than time for whoever is held up. */
  private pace(world: World, dt: number): number {
    const planned = this.now.speed;
    if (planned === 0) {
      this.speed = 0;
      this.braking = true;
      // Nobody leaves while something is in the way, and whoever is late gets away sooner.
      if (this.now.stands <= dt && this.room < ROOM) return 0;
      return this.late > 0 && this.now.stands > 14 && this.now.stands < Infinity ? HASTE : 1;
    }
    let pace = this.speed < planned ? Math.min(this.speed + PULL * dt, planned) : planned;
    if (this.room < Infinity) {
      const force = this.isBehind ? BRAKE : EMERGENCY;
      const shoves = this.blocked > (this.isBehind ? JAM : PATIENCE);
      const allowed = shoves ? SHOVE : Math.sqrt(2 * force * Math.max(this.room - ROOM, 0));
      if (allowed < pace) pace = Math.max(this.speed - force * 1.15 * dt, allowed);
      this.blocked = this.speed < 0.3 || shoves ? this.blocked + dt : 0;
      if (!this.isBehind && this.room < this.speed * 9 + 12) this.whistle(world);
    } else this.blocked = 0;
    this.braking = pace < this.speed;
    this.room -= pace * dt;
    this.speed = pace;
    return pace / planned;
  }

  /** Nothing throws a train off its rails: whatever the solver did, the cars are where they should be. */
  settle(): void {
    this.bodies.forEach((body, i) => {
      const { x, y, angle, level } = this.places[i];
      if (body.resting && body.x === x && body.y === y) return;
      Object.assign(body, { x, y, angle, up: level > 0 });
      updateShape(body);
    });
    const { x, y, level } = this.line.at(this.now.s);
    [this.x, this.y, this.isAbove] = [x, y, level >= 0];
  }

  /** Puts the cars where they are now instead of letting them glide there. */
  appear(): void {
    this.places = this.where();
    this.settle();
    this.isStill = false;
    for (const body of this.bodies) Object.assign(body, { previousX: body.x, previousY: body.y, previousAngle: body.angle, vx: 0, vy: 0, spin: 0, resting: false });
  }

  /** Where it will be some seconds later if nothing holds it up: its middle on its line. */
  private later(seconds: number): { line: RailLine; s: number } {
    const { plan, trip } = this;
    const next = trip.next < 0 ? null : plan.trip(trip.next);
    const clock = this.clock + seconds;
    const [then, at] = next && clock >= next.start - trip.start ? [next, clock - next.start + trip.start] : [trip, clock];
    const { run, s } = plan.moment(then, at);
    return { line: plan.line(then.way, run), s };
  }

  middleAfter(seconds: number): Point {
    const { line, s } = this.later(seconds);
    return line.at(s);
  }

  /** The same for each of its cars. */
  carsAfter(seconds: number): Place[] {
    const { line, s } = this.later(seconds);
    return this.kind.parts.map(({ behind }) => {
      const [at, ahead] = [line.at(s + this.kind.length / 2 - behind), line.at(s + this.kind.length / 2 - behind + M)];
      return { ...at, angle: Math.atan2(ahead.y - at.y, ahead.x - at.x) };
    });
  }

  /** Looks up where the timetable has it now, on its next trip if this one is over. */
  private find(): void {
    const { trip, plan } = this;
    const before = this.line.at(this.now.s + M);
    const start = this.line.at(this.now.s - M);
    const [way, run] = [trip.way, this.now.run];
    const next = trip.next < 0 ? null : plan.trip(trip.next);
    if (next && this.clock >= next.start - trip.start) {
      this.clock -= next.start - trip.start;
      this.trip = next;
    }
    this.now = plan.moment(this.trip, this.clock);
    if (this.trip.way !== way || this.now.run !== run) {
      this.line = plan.line(this.trip.way, this.now.run);
      const [a, b] = [this.line.at(this.now.s - M), this.line.at(this.now.s + M)];
      // It goes back to where it came from, so its last car is the first one now.
      if ((b.x - a.x) * (before.x - start.x) + (b.y - a.y) * (before.y - start.y) < 0) this.turned = !this.turned;
    }
  }

  /** The places of all cars and what tunnels hide of them. */
  private where(): Place[] {
    const { line, turned, now: { s }, kind: { length, parts } } = this;
    return parts.map((part, i) => {
      const middle = s + length / 2 - (turned ? length - part.behind : part.behind);
      const [ahead, back] = turned ? [part.rear, part.front] : [part.front, part.rear];
      const [a, b] = [line.at(middle + ahead), line.at(middle - back)];
      const share = back / (ahead + back);
      const angle = Math.atan2(a.y - b.y, a.x - b.x) + (turned ? Math.PI : 0);
      const shown = this.shown[i] = this.above(middle - part.length / 2, part.length);
      // What is in a tunnel meets nothing.
      this.bodies[i].ghost = shown.length !== 1 || shown[0][1] - shown[0][0] < part.length;
      return { x: b.x + (a.x - b.x) * share, y: b.y + (a.y - b.y) * share, angle, level: share > 0.5 ? a.level : b.level };
    });
  }

  /** What tunnels leave of a car that lies on the line from a place on. */
  private above(from: number, length: number): Shown {
    let left: [number, number][] = [[0, length]];
    for (const [a, b] of this.line.tunnels) {
      if (b <= from || a >= from + length) continue;
      left = left.flatMap(([x, y]) => ([[x, Math.min(y, a - from)], [Math.max(x, b - from), y]] as [number, number][]).filter(([start, end]) => end - start > 1));
    }
    return this.turned ? left.map(([x, y]) => [length - y, length - x] as const).reverse() : left;
  }

  private whistle(world: World): void {
    if (world.time < this.whistled) return;
    this.whistled = world.time + 3.4;
    const { x, y } = this.nose();
    world.events.push({ type: 'whistle', x, y });
  }

  private nose(ahead = 0): { x: number; y: number; level: number } {
    return this.line.at(this.now.s + this.kind.length / 2 + ahead);
  }

  /** Looks along the rails for cars, and for trains if it is late itself or one of them is. */
  private watch(world: World, others: readonly Train[]): void {
    this.room = Infinity;
    this.isBehind = false;
    const { line, now: { s, speed: planned }, kind: { width, length } } = this;
    const { player } = world;
    const front = s + length / 2;
    const reach = Math.max(this.speed, planned > 0 ? 3 : 0) ** 2 / (2 * EMERGENCY) + 30;
    const stretch = 24;
    for (let from = 0; from < reach && this.room === Infinity; from += stretch) {
      const [a, b] = [line.at(front + from * M), line.at(front + (from + stretch) * M)];
      if (a.level < 0 || Math.hypot(a.x - player.body.x, a.y - player.body.y) > TRAFFIC * M) continue;
      const [dx, dy] = [(b.x - a.x) / (stretch * M), (b.y - a.y) / (stretch * M)];
      const margin = width / 2 + 3 * M;
      world.physics.queryBodies(Math.min(a.x, b.x) - margin, Math.min(a.y, b.y) - margin, Math.max(a.x, b.x) + margin, Math.max(a.y, b.y) + margin, (other) => {
        if (other.railed || other.mass < HEAVY || (other.span && other.up !== a.level > 0)) return;
        // Those who are about to be across are no reason to brake.
        if (Math.hypot(other.vx, other.vy) > 3 * M && from > this.speed * 2.5) return;
        const { xs, ys } = other.shape;
        for (let i = 0; i <= xs.length; i++) {
          const [x, y] = i < xs.length ? [xs[i], ys[i]] : [other.x, other.y];
          const along = (x - a.x) * dx + (y - a.y) * dy;
          if (along < 0 || along > stretch * M || Math.abs((x - a.x) * dy - (y - a.y) * dx) > width / 2) continue;
          this.room = Math.min(this.room, from + along / M);
        }
      });
    }
    if (this.late < 4 && !others.some(({ late }) => late > 4)) return;
    const far = this.speed ** 2 / (2 * BRAKE) + 60;
    for (const other of others) {
      if (other === this || Math.hypot(other.x - this.x, other.y - this.y) / M > far + (length + other.kind.length) / 2 / M) continue;
      for (let from = 4; from < Math.min(far, this.room); from += STEP) {
        const place = this.nose(from * M);
        if (!other.places.some((car, i) => covers(car, other.kind.parts[i].length, place))) continue;
        this.room = Math.max(from - STEP, 0);
        this.isBehind = true;
        break;
      }
    }
  }

  /** Works out where it will be when, for drivers who want to cross its way somewhere around a place. */
  private foresee({ x: ownX, y: ownY }: Point): void {
    const { kind: { length, width } } = this;
    /** Its ways within that time: from where its tail starts, and where its nose is after how many seconds. */
    const ways: { line: RailLine; tail: number; nose: [s: number, after: number][] }[] = [];
    for (let after = 0; after <= FORESIGHT; after += 2) {
      const { line, s } = this.later(after);
      if (ways[ways.length - 1]?.line !== line) ways.push({ line, tail: s - length / 2, nose: [] });
      ways[ways.length - 1].nose.push([s + length / 2, after]);
    }
    this.outlooks = [];
    for (const { line, tail, nose } of ways) {
      const until = nose[nose.length - 1][0] + 2 * M;
      for (let from = tail; from < until; from += STEP * PIECE * M) {
        const start = line.at(from);
        if (Math.hypot(start.x - ownX, start.y - ownY) > (TRAFFIC + STEP * PIECE) * M) continue;
        this.outlooks.push(...this.piece(line, from, Math.min(from + STEP * PIECE * M, until), nose).map((points): Outlook => {
          const [xs, ys] = [points.map((point) => point.x), points.map((point) => point.y)];
          return { points, raised: points[0].level > 0, length, width, clear: BARRIER, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
        }));
      }
    }
  }

  /** The places between two on a line and when its nose gets there, apart for the ground and for bridges. */
  private piece(line: RailLine, from: number, to: number, nose: readonly (readonly [s: number, after: number])[]): (Outlook['points'][number] & { level: number })[][] {
    const found: (Outlook['points'][number] & { level: number })[][] = [];
    const count = Math.max(Math.ceil((to - from) / (STEP * M)), 1);
    let k = 0;
    for (let i = 0; i <= count; i++) {
      const s = from + ((to - from) * i) / count;
      const { x, y, level } = line.at(s);
      while (k + 2 < nose.length && nose[k + 1][0] < s) k++;
      const [[a, early], [b, late]] = [nose[k], nose[k + 1] ?? nose[k]];
      const after = b > a ? early + clamp((s - a) / (b - a), 0, 1) * (late - early) : early;
      const point = { x, y, level, s: s - nose[0][0], after: Math.max(after - WARNING, 0) };
      const last = found[found.length - 1];
      if (last) last.push(point);
      if (!last || last[0].level !== level) found.push([point]);
    }
    return found.filter((points) => points.length > 1 && points[0].level >= 0);
  }
}

/** All trains around the player: those that the timetable has there at this time of the day. */
export class Trains {
  /** Everyone that is known, also those too far away to be real. */
  readonly known: Train[] = [];
  /** Those whose cars are part of the world. */
  trains: Train[] = [];
  enabled = true;
  /** The hour of the day, for the timetable. */
  hour = 13;
  private readonly world: World;
  private readonly city: City;
  private readonly plan: TrainPlan;
  /** How far into the hour the game began, in seconds. */
  private readonly offset: number;
  private step = 0;
  private id = -1_000_000;
  /** Seconds left in which trains may appear in full view, because the player has only just got there, and where the player was. */
  private fresh = 0.5;
  private seen: Point | null = null;
  /** Trains that had no room, and when to try again. */
  private readonly refused = new Map<number, number>();

  constructor(world: World, city: City, plan: TrainPlan, seed = 13) {
    this.world = world;
    this.city = city;
    this.plan = plan;
    this.offset = Math.floor(createRng(seed)() * 3600);
  }

  /** Second of the day. As with trams, only the hours fly by, not the minutes. */
  get second(): number {
    return Math.floor(this.hour) * 3600 + ((this.offset + this.world.time) % 3600);
  }

  update(dt: number): void {
    this.step++;
    const { x, y } = this.world.player.body;
    if (this.seen && Math.hypot(x - this.seen.x, y - this.seen.y) > 60 * M) {
      this.fresh = 0.5;
      this.refused.clear();
    }
    this.seen = { x, y };
    if (!this.enabled || this.fresh > 0 || this.step % 20 === 0) {
      for (const train of [...this.known]) {
        const away = this.enabled ? train.distance(x, y) : Infinity;
        // A train that is wholly in a tunnel still is around.
        const middle = Math.hypot(train.x - x, train.y - y) / M;
        if (!this.enabled || Math.min(away, middle) > KNOWN || (train.ended && away > OUT_OF_VIEW && !this.isDue(train))) this.known.splice(this.known.indexOf(train), 1);
      }
      if (this.enabled) {
        this.send(x, y);
        this.show(x, y);
      } else this.replace([]);
    }
    this.fresh -= dt;
    this.known.forEach((train, i) => train.drive(this.world, dt, this.known, (this.step + i) % (train.isReal ? 6 : 20) === 0));
  }

  after(): void {
    const { body: { x, y } } = this.world.player;
    for (const train of this.trains) {
      train.settle();
      for (const body of train.bodies) {
        if (body.resting || Math.hypot(body.x - x, body.y - y) > OUT_OF_VIEW * M) continue;
        const [dx, dy] = [Math.cos(body.angle) * body.halfLength, Math.sin(body.angle) * body.halfLength];
        // It is far longer than most bridges are wide.
        body.span = [-1, -0.5, 0, 0.5, 1].some((share) => (this.city.ground.flagsAt(body.x + dx * share, body.y + dy * share) & FLAG.span) !== 0);
      }
    }
  }

  private isDue({ root }: Train): boolean {
    const { x, y } = this.world.player.body;
    return this.plan.near(x, y, this.second, KNOWN * M).some(({ trip }) => this.plan.rootOf(trip) === root);
  }

  /** Gets to know those that should be around. */
  private send(x: number, y: number): void {
    const { plan, world, refused } = this;
    for (const [root, until] of refused) if (until < world.time) refused.delete(root);
    const due = plan.near(x, y, this.second, KNOWN * M);
    for (const { trip, clock } of due) {
      const root = plan.rootOf(trip);
      if (refused.has(root) || this.known.some((train) => train.root === root)) continue;
      const wait = (seconds: number): void => {
        refused.set(root, world.time + seconds);
      };
      const entry = plan.trip(trip);
      const { run, s } = plan.moment(entry, clock);
      const at = plan.line(entry.way, run).at(s);
      const middle = Math.hypot(at.x - x, at.y - y) / M;
      if (middle > KNOWN - 60) {
        wait(Math.min((middle - KNOWN + 60) / 60, 20) + 1);
        continue;
      }
      const train = new Train(plan, trip, clock, () => this.id--);
      if (this.fresh <= 0 && train.distance(x, y) < OUT_OF_VIEW) wait(4);
      else if (this.known.some((other) => this.clashes(train, other))) wait(20);
      else this.known.push(train);
    }
  }

  /** Whether two trains would run into each other within the next minutes. */
  private clashes(train: Train, other: Train): boolean {
    const most = (train.kind.length + other.kind.length) / 2 + 5 * M;
    for (let after = 0; after <= CLASH; after += CLASH_STEP) {
      const [a, b] = [train.middleAfter(after), other.middleAfter(after)];
      if (Math.hypot(a.x - b.x, a.y - b.y) > most) continue;
      const foreign = other.carsAfter(after);
      const isHit = train.carsAfter(after).some(({ x, y, angle, level }, i) => {
        const third = train.kind.parts[i].length / 3;
        return [-third, 0, third].some((along) => foreign.some((car, k) => covers(car, other.kind.parts[k].length, { x: x + Math.cos(angle) * along, y: y + Math.sin(angle) * along, level })));
      });
      if (isHit) return true;
    }
    return false;
  }

  /** Makes those real that are close enough, nearest first. */
  private show(x: number, y: number): void {
    const near = this.known.map((train) => ({ train, away: train.distance(x, y) })).filter(({ train, away }) => {
      if (train.isReal) return away < REAL + 60;
      // Nor on top of somebody who has just got there.
      return away < REAL && away > (this.fresh > 0 ? 6 : OUT_OF_VIEW);
    });
    near.sort((a, b) => Number(b.train.isReal) - Number(a.train.isReal) || a.away - b.away);
    this.replace(near.slice(0, MOST).map(({ train }) => train));
  }

  private replace(trains: Train[]): void {
    const { world } = this;
    const gone = this.trains.filter((train) => !trains.includes(train));
    if (gone.length > 0) world.removeBodies(new Set(gone.flatMap(({ bodies }) => bodies)));
    for (const train of gone) train.isReal = false;
    for (const train of trains) {
      if (train.isReal) continue;
      train.isReal = true;
      train.appear();
      world.bodies.push(...train.bodies);
      world.fleetVersion++;
    }
    this.trains = trains;
  }
}
