import { angleDelta, clamp } from '../core/math.ts';
import { createRng, type Rng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { createBody, onOtherLevel, updateShape, type Body } from '../physics/body.ts';
import type { Point } from '../physics/polygon.ts';
import type { World } from '../sim/world.ts';
import { FLAG } from './build.ts';
import type { City } from './city.ts';
import type { Track } from './tile.ts';
import type { RoadUser } from './traffic.ts';

/** The three parts of a tram from front to back: picture, length in px, and how far its middle lies behind the nose. */
export const SECTIONS = [
  { picture: 'trams/tram_front', length: 160, behind: 80 },
  { picture: 'trams/tram_middle', length: 130, behind: 235 },
  { picture: 'trams/tram_rear', length: 160, behind: 390 },
] as const;
const LENGTH = 470;
const WIDTH = 46;
/** 30 t in three parts. */
const MASS = 10000;
/** Share of a part between its two bogies. */
const BOGIES = 0.31;
/** m/s and m/s². */
const TOP = 50 / 3.6;
const SLOWEST = 4.2;
const PULL = 1.1;
const BRAKE = 1.1;
const EMERGENCY = 2.7;
/** Sideways push in bends that standing passengers bear. */
const SIDEWAYS = 0.9;
const OUT_OF_VIEW = 125;
const KEPT = 430;
const MOST = 6;
const APART = 170;
const LIGHT = 120;
/** Seconds in front of something that does not move until the tram shoves it aside, and how fast it does. */
const PATIENCE = 9;
const SHOVE = 1.6;

interface TrackPoint extends Point {
  s: number;
  pace: number;
  level: number;
}

interface Joint {
  track: Track;
  /** 0 where the line of the track begins, 1 where it ends. */
  end: 0 | 1;
}

/** The rails around the player. */
export class Rails {
  readonly tracks = new Map<number, Track>();
  readonly nodes = new Map<number, Joint[]>();

  add(tracks: readonly Track[]): void {
    for (const track of tracks) {
      if (this.tracks.has(track.id) || track.points.length < 2) continue;
      this.tracks.set(track.id, track);
      ([track.a, track.b] as const).forEach((id, end) => {
        const node = this.nodes.get(id);
        const joint: Joint = { track, end: end as 0 | 1 };
        if (node) node.push(joint);
        else this.nodes.set(id, [joint]);
      });
    }
  }

  remove(tracks: readonly Track[]): void {
    for (const { id } of tracks) {
      const track = this.tracks.get(id);
      if (!track) continue;
      this.tracks.delete(id);
      for (const node of [track.a, track.b]) {
        const rest = (this.nodes.get(node) ?? []).filter((joint) => joint.track !== track);
        if (rest.length > 0) this.nodes.set(node, rest);
        else this.nodes.delete(node);
      }
    }
  }
}

/** The way of one tram: a chain of tracks as one line, with bends and stops. */
class Line {
  points: TrackPoint[] = [];
  /** Where the nose stands at a stop. */
  stops: number[] = [];
  ended = false;
  private readonly rails: Rails;
  private readonly random: Rng;
  private track: Track;
  private direction: 1 | -1;

  constructor(rails: Rails, random: Rng, track: Track, direction: 1 | -1) {
    this.rails = rails;
    this.random = random;
    this.track = track;
    this.direction = direction;
    this.append();
  }

  get length(): number {
    return this.points[this.points.length - 1].s;
  }

  grow(s: number): void {
    for (let i = 0; i < 20 && !this.ended && this.length < s; i++) {
      const next = this.next();
      if (!next) {
        this.ended = true;
        return;
      }
      this.track = next.track;
      this.direction = next.end === 0 ? 1 : -1;
      this.append();
    }
  }

  /** Forgets what lies behind a place. */
  prune(s: number): void {
    let count = 0;
    while (count < this.points.length - 2 && this.points[count + 1].s < s) count++;
    if (count > 80) this.points.splice(0, count);
    this.stops = this.stops.filter((stop) => stop > s);
  }

  /** Place on the line; before its start or beyond its end it goes on straight. */
  at(s: number): { x: number; y: number; level: number } {
    const { points } = this;
    let [low, high] = [0, points.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (points[middle].s <= s) low = middle;
      else high = middle;
    }
    const [a, b] = [points[low], points[high]];
    const share = (s - a.s) / (b.s - a.s || 1);
    return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share, level: share < 0.5 ? a.level : b.level };
  }

  private next(): Joint | null {
    const { track, direction } = this;
    const node = direction > 0 ? track.b : track.a;
    const [a, b] = this.points.slice(-2);
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    const options: { joint: Joint; score: number }[] = [];
    for (const joint of this.rails.nodes.get(node) ?? []) {
      const { track: other, end } = joint;
      if (other === track || (end === 0 ? other.heading < 0 : other.heading > 0)) continue;
      const line = end === 0 ? other.points : [...other.points].reverse();
      const turn = Math.abs(angleDelta(heading, Math.atan2(line[1].y - line[0].y, line[1].x - line[0].x)));
      if (turn < 0.7) options.push({ joint, score: 1 / (0.12 + turn) });
    }
    let left = this.random() * options.reduce((sum, { score }) => sum + score, 0);
    return (options.find(({ score }) => (left -= score) < 0) ?? options[0])?.joint ?? null;
  }

  private append(): void {
    const { track, direction, points } = this;
    const line = direction > 0 ? track.points : [...track.points].reverse();
    const first = points.length;
    const start = points[first - 1]?.s ?? 0;
    for (const { x, y } of line) {
      const last = points[points.length - 1];
      const step = last ? Math.hypot(x - last.x, y - last.y) : 0;
      if (last && step < 2) continue;
      // Long straight pieces are cut, so that bends show their true radius.
      const pieces = Math.max(Math.ceil(step / (4 * M)), 1);
      for (let i = 1; i <= pieces; i++) {
        const share = i / pieces;
        points.push(last ? { x: last.x + (x - last.x) * share, y: last.y + (y - last.y) * share, s: last.s + step * share, pace: TOP, level: track.level } : { x, y, s: 0, pace: TOP, level: track.level });
      }
    }
    const total = this.length - start;
    for (const stop of track.stops) this.stops.push(start + (direction > 0 ? stop : total - stop));
    this.stops.sort((a, b) => a - b);
    for (let i = Math.max(first - 3, 1); i < points.length - 1; i++) {
      const [a, b, c] = [points[Math.max(i - 2, 0)], points[i], points[Math.min(i + 2, points.length - 1)]];
      const turn = Math.abs(angleDelta(Math.atan2(b.y - a.y, b.x - a.x), Math.atan2(c.y - b.y, c.x - b.x)));
      if (turn > 0.02) b.pace = Math.min(b.pace, Math.max(Math.sqrt((SIDEWAYS * (c.s - a.s)) / 2 / M / turn), SLOWEST));
    }
  }
}

export class Tram {
  readonly bodies: Body[];
  /** Distance of the nose from the start of its line in px, and speed in m/s. */
  s: number;
  speed = 0;
  readonly voice: number;
  /** How strongly the wheels squeal in a bend, 0 to 1. */
  squeal = 0;
  braking = false;
  /** Seconds left at a stop, and the stop that is done. */
  pause = 0;
  blocked = 0;
  waited = 0;
  private bell = 0;
  private before = 0;
  /** Whether the thing in front is going to move without help. */
  private polite = false;
  private room = Infinity;
  private roomSpeed = 0;
  readonly line: Line;

  constructor(line: Line, s: number, ids: number[]) {
    this.line = line;
    this.s = s;
    this.voice = ids[0];
    this.bodies = SECTIONS.map(({ length }, i) => {
      const body = createBody({ id: ids[i], x: 0, y: 0, angle: 0, length, width: WIDTH, mass: MASS });
      body.railed = true;
      return body;
    });
    this.settle();
  }

  get x(): number {
    return this.bodies[1].x;
  }

  get y(): number {
    return this.bodies[1].y;
  }

  /** For drivers who wonder whether to wait. */
  get user(): RoadUser {
    const { s, line, speed } = this;
    const path = line.points.filter((point) => point.s > s - LENGTH && point.s < s + (this.pause > 2.5 ? 0 : Math.max(speed * 6, 18) * M)).map((point) => ({ x: point.x, y: point.y, s: point.s - s }));
    return { body: this.bodies[0], speed: Math.max(speed, this.pause > 0 ? 0 : 1), path, half: 0, width: WIDTH / 2, motorist: null, first: true };
  }

  /** Decides how fast to go and gives the parts that speed. */
  drive(world: World, dt: number, look: boolean): void {
    const { line } = this;
    this.bell += dt;
    if (look) this.watch(world);
    this.room -= (this.speed - this.roomSpeed) * dt;
    if (this.pause > 0) {
      this.pause -= dt;
      this.braking = true;
      this.push(0, dt);
      if (this.pause <= 0) this.ring(world);
      return;
    }
    let pace = TOP;
    const brake = (metres: number, target = 0): number => Math.sqrt(target * target + 2 * BRAKE * Math.max(metres, 0));
    let turn = 0;
    for (const point of line.points) {
      const away = (point.s - this.s) / M;
      // The whole tram has to be out of the bend before it speeds up.
      if (away < -LENGTH / M) continue;
      if (away > 90) break;
      pace = Math.min(pace, brake(away, point.pace));
      if (away < 0 && point.pace < TOP) turn = Math.max(turn, 1 - point.pace / TOP);
    }
    const stop = line.stops[0];
    if (stop !== undefined) {
      const away = (stop - this.s) / M;
      if (away < 0.4) {
        line.stops.shift();
        if (away > -3 && this.speed < 1.5) {
          this.pause = 9 + world.random() * 7;
          this.speed = 0;
        }
      } else pace = Math.min(pace, Math.max(brake(away - 0.3), 0.5));
    }
    if (line.ended) pace = Math.min(pace, brake((line.length - this.s) / M - 1));
    let force = BRAKE;
    if (this.room < 90) {
      const free = this.room - 1.5;
      const allowed = this.blocked > PATIENCE && !this.polite ? SHOVE : Math.sqrt(2 * BRAKE * Math.max(free, 0)) + Math.max(this.roomSpeed, 0);
      if (allowed < pace) pace = allowed;
      if (free < (this.speed ** 2 - this.roomSpeed ** 2) / (2 * BRAKE)) {
        force = EMERGENCY;
        if (this.speed > this.roomSpeed + 1) this.ring(world);
      }
      this.blocked = this.speed < 0.4 && this.roomSpeed < 0.3 ? this.blocked + dt : this.blocked;
      if (this.blocked > PATIENCE - 2 && !this.polite) this.ring(world);
    } else this.blocked = 0;
    const next = this.speed < pace ? Math.min(this.speed + PULL * dt, pace) : Math.max(this.speed - force * dt, pace);
    this.braking = next < this.speed - 1e-4;
    this.squeal = clamp(turn * 2.2 - 0.45, 0, 1) * clamp(this.speed / 5, 0, 1);
    this.push(next, dt);
  }

  /** What the solver left of the speed; then everything back onto the rails. */
  settleAfter(dt: number): void {
    const now = this.along();
    // Only hits change the speed of thirty tonnes, and never beyond what the driver wanted.
    this.speed = clamp(this.speed + (now - this.before), 0, TOP);
    this.s += this.speed * M * dt;
    this.settle();
  }

  private ring(world: World): void {
    if (this.bell < 1.6) return;
    this.bell = 0;
    const { x, y } = this.bodies[0];
    world.events.push({ type: 'bell', x, y });
  }

  private along(): number {
    return this.bodies.reduce((sum, { vx, vy, angle }) => sum + vx * Math.cos(angle) + vy * Math.sin(angle), 0) / this.bodies.length / M;
  }

  private place(i: number, s: number): { x: number; y: number; angle: number; level: number } {
    const { behind, length } = SECTIONS[i];
    const reach = length * BOGIES;
    const [front, rear] = [this.line.at(s - behind + reach), this.line.at(s - behind - reach)];
    return { x: (front.x + rear.x) / 2, y: (front.y + rear.y) / 2, angle: Math.atan2(front.y - rear.y, front.x - rear.x), level: rear.level };
  }

  private push(speed: number, dt: number): void {
    this.speed = speed;
    const s = this.s + speed * M * dt;
    this.bodies.forEach((body, i) => {
      const next = this.place(i, s);
      body.vx = (next.x - body.x) / dt;
      body.vy = (next.y - body.y) / dt;
      body.spin = angleDelta(body.angle, next.angle) / dt;
      body.resting = false;
    });
    this.before = this.along();
  }

  private settle(): void {
    this.bodies.forEach((body, i) => {
      const { x, y, angle, level } = this.place(i, this.s);
      Object.assign(body, { x, y, angle, up: level > 0, under: level < 0 });
      updateShape(body);
    });
  }

  settleFirst(): void {
    for (const body of this.bodies) Object.assign(body, { previousX: body.x, previousY: body.y, previousAngle: body.angle });
  }

  /** Looks along the rails for anything that is in the way. */
  private watch(world: World): void {
    const { line, s } = this;
    const reach = (this.speed ** 2 / (2 * BRAKE) + 14) * M;
    const ahead = line.points.filter((point) => point.s > s - 2 * M && point.s < s + reach + 4 * M);
    this.room = Infinity;
    this.roomSpeed = 0;
    if (ahead.length === 0) return;
    const own = this.bodies[0];
    const margin = 4 * M;
    const [minX, maxX] = [Math.min(...ahead.map(({ x }) => x), own.x) - margin, Math.max(...ahead.map(({ x }) => x), own.x) + margin];
    const [minY, maxY] = [Math.min(...ahead.map(({ y }) => y), own.y) - margin, Math.max(...ahead.map(({ y }) => y), own.y) + margin];
    world.physics.queryBodies(minX, minY, maxX, maxY, (other) => {
      if (this.bodies.includes(other) || other.mass < LIGHT || (onOtherLevel(own, other) && Math.abs(Math.sin(own.angle - other.angle)) > 0.5)) return;
      for (let i = 0; i + 1 < ahead.length; i++) {
        const [a, b] = [ahead[i], ahead[i + 1]];
        const length = b.s - a.s || 1;
        const [dx, dy] = [(b.x - a.x) / length, (b.y - a.y) / length];
        const t = clamp((other.x - a.x) * dx + (other.y - a.y) * dy, 0, length);
        const across = Math.abs((other.x - a.x) * dy - (other.y - a.y) * dx);
        const turned = other.angle - Math.atan2(dy, dx);
        const wide = Math.abs(Math.sin(turned)) * other.halfLength + Math.abs(Math.cos(turned)) * other.halfWidth;
        const deep = Math.abs(Math.cos(turned)) * other.halfLength + Math.abs(Math.sin(turned)) * other.halfWidth;
        const off = Math.hypot(other.x - a.x - dx * t, other.y - a.y - dy * t);
        if (across > WIDTH / 2 + wide + 3 || off > WIDTH / 2 + Math.max(wide, deep) + 3) continue;
        const room = (a.s + t - deep - s) / M;
        if (room < -3 || room >= this.room) continue;
        this.room = room;
        this.polite = other.railed || world.traffic?.willMove(other) === true;
        // Whoever crosses is as good as standing there.
        this.roomSpeed = Math.max((other.vx * dx + other.vy * dy) / M, 0);
        return;
      }
    });
    if (this.room > 90) this.blocked = 0;
  }
}

/** All trams around the player. */
export class Trams {
  readonly trams: Tram[] = [];
  enabled = true;
  /** Goes up whenever a tram appears or disappears. */
  version = 0;
  private readonly world: World;
  private readonly city: City;
  private readonly random: Rng;
  private step = 0;
  private id = -1;

  constructor(world: World, city: City, seed = 11) {
    this.world = world;
    this.city = city;
    this.random = createRng(seed);
  }

  update(dt: number): void {
    this.step++;
    for (const tram of [...this.trams]) {
      const away = this.distance(tram);
      const done = tram.line.ended && tram.s > tram.line.length - 4 * M;
      if (!this.enabled || away > KEPT || (done && away > OUT_OF_VIEW)) this.remove(tram);
    }
    if (this.enabled && this.trams.length < MOST && (this.world.time < 2 || this.step % 20 === 0)) this.send();
    this.trams.forEach((tram, i) => {
      tram.line.grow(tram.s + 140 * M);
      tram.line.prune(tram.s - LENGTH - 5 * M);
      tram.drive(this.world, dt, (this.step + i) % 5 === 0);
    });
  }

  after(dt: number): void {
    for (const tram of this.trams) {
      tram.settleAfter(dt);
      for (const body of tram.bodies) body.span = (this.city.ground.flagsAt(body.x, body.y) & FLAG.span) !== 0;
    }
  }

  private distance({ x, y }: Point): number {
    const { body } = this.world.player;
    return Math.hypot(x - body.x, y - body.y) / M;
  }

  private remove(tram: Tram): void {
    this.trams.splice(this.trams.indexOf(tram), 1);
    this.world.removeBodies(new Set(tram.bodies));
    this.version++;
  }

  private send(): void {
    const { rails } = this.city;
    const tracks = [...rails.tracks.values()].filter(({ points }) => this.distance(points[points.length >> 1]) < KEPT - 60);
    if (tracks.length === 0) return;
    const track = tracks[Math.floor(this.random() * tracks.length)];
    const direction = track.heading !== 0 ? (track.heading as 1 | -1) : this.random() < 0.5 ? 1 : -1;
    const line = new Line(rails, this.random, track, direction);
    line.grow(LENGTH + 60 * M);
    const s = LENGTH + this.random() * Math.max(line.length - LENGTH - 50 * M, 0);
    if (line.length < s + 30 * M) return;
    for (const behind of [0, LENGTH / 2, LENGTH]) if (this.distance(line.at(s - behind)) < OUT_OF_VIEW) return;
    const nose = line.at(s);
    if (this.trams.some((tram) => tram.bodies.some(({ x, y }) => {
      return Math.hypot(nose.x - x, nose.y - y) < (Math.cos(tram.bodies[0].angle - Math.atan2(line.at(s).y - line.at(s - M).y, line.at(s).x - line.at(s - M).x)) > 0 ? APART : 40) * M;
    }))) return;
    const tram = new Tram(line, s, SECTIONS.map(() => this.id--));
    let free = true;
    for (const { shape } of tram.bodies) {
      this.world.physics.queryBodies(shape.minX, shape.minY, shape.maxX, shape.maxY, (other) => {
        if (other.mass > LIGHT) free = false;
      });
    }
    if (!free) return;
    line.stops = line.stops.filter((stop) => stop > s + 20 * M);
    tram.settleFirst();
    tram.speed = Math.min(line.points.find((point) => point.s > s)?.pace ?? 5, 8);
    this.world.bodies.push(...tram.bodies);
    this.trams.push(tram);
    this.version++;
  }
}
