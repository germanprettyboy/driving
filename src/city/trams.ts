import { angleDelta, clamp } from '../core/math.ts';
import { createRng, type Rng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { createBody, onOtherLevel, updateShape, type Body } from '../physics/body.ts';
import { collide } from '../physics/collide.ts';
import type { Point } from '../physics/polygon.ts';
import type { World } from '../sim/world.ts';
import { FLAG } from './build.ts';
import type { City } from './city.ts';
import { Line, TIGHT, type Single } from './rails.ts';
import type { Timetable, Underway } from './timetable.ts';
import type { TramKind } from './tram-kinds.ts';

/** Share of a part between its two bogies, or between the joints that carry it. */
const BOGIES = 0.31;
/** m/s and m/s². In a street trams go no faster than cars. */
const IN_STREET = 50 / 3.6;
const CALM = 5.5;
const PULL = 1.1;
const BRAKE = 1.1;
const EMERGENCY = 2.7;
/** Distances to the player in m: where trams appear, and beyond which they are given up. */
const OUT_OF_VIEW = 125;
const KEPT = 430;
/** Those in a jam may vanish closer by, still beyond the picture. */
const OUT_OF_SIGHT = 85;
const MOST = 18;
/** Trams of one line and direction that are closer than this many m are taken for the same. */
const APART = 90;
const LIGHT = 120;
/** Seconds in front of something that does not move until the tram shoves it aside, and how fast it does. */
const PATIENCE = 9;
const SHOVE = 1.6;
/** Seconds of distance to somebody who drives in front. */
const HEADWAY = 0.9;
/** Seconds until two trams that block each other sort it out, and until one that nobody sees gives up behind another one. */
const STANDOFF = 5;
const JAM = 45;
/** Seconds that a tram waits behind one that has a break until that one makes room. */
const BEHIND = 6;
/** Trams claim the way ahead before they use it, so many m more than they need to stop, and stop so far before what another one has claimed. */
const CLAIM = 30;
const SIGNAL = 2.5;
/** Seconds that a tram stands at a stop at least, how long its doors move, and until the driver has walked to the other cab. */
const DWELL = 13;
const DOORS = 1.6;
const CHANGE = 15;

/** Seconds that drivers look ahead for a tram, and the longest way in m. */
const FORESIGHT = 9;
const FARTHEST = 95;
/** Seconds ahead for which a tram reckons with cars that are about to cross. */
const CAUTION = 1.5;

/** What platforms are made of. */
const PLATFORM: ReadonlySet<string> = new Set(['pavement', 'paving', 'concrete']);

/** Where a tram is and where it will be: `s` from its nose in px, `after` in seconds until the nose is there at the earliest. */
export interface Outlook {
  points: { x: number; y: number; s: number; after: number }[];
  raised: boolean;
  length: number;
  width: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export class Tram {
  readonly kind: TramKind;
  readonly bodies: Body[];
  readonly line: Line;
  /** Distance of the nose from the start of its line in px, and speed in m/s. */
  s: number;
  speed = 0;
  readonly voice: number;
  /** How strongly the wheels squeal in a bend, 0 to 1. */
  squeal = 0;
  braking = false;
  /** Seconds left at a stop, 0 on the way. */
  pause = 0;
  /** How far the doors are open, 0 to 1, and on which side: 1 is the right one. */
  doors = 0;
  side: 1 | -1 = 1;
  /** The driver has reached the other cab: from here it goes back. */
  turns = false;
  blocked = 0;
  /** Up to where on its line the way is its own, in px, and how many m it may go before it has to wait for another one that crosses it or comes towards it. */
  granted = 0;
  hold = Infinity;
  /** Seconds that it has been waiting for its way, and for whom. */
  held = 0;
  waitsFor: Tram | null = null;
  /** Leaves before its time to make room. */
  hurries = false;
  /** When its journey began, in seconds of `World.time`. */
  readonly began: number;
  /** Seconds that it has stood at the stop. */
  private stood = 0;
  /** The stop whose passengers are getting on and off. */
  private changing = false;
  private boarding = false;
  private bell = 0;
  private before = 0;
  /** Whether the thing in front is going to move without help. */
  private polite = false;
  /** What is in the way, and how far away. */
  obstacle: Body | null = null;
  /** Another tram that this one squeezes past. */
  ignored: Tram | null = null;
  private room = Infinity;
  private roomSpeed = 0;

  constructor(line: Line, s: number, began: number, ids: () => number) {
    this.line = line;
    this.kind = line.journey.kind;
    this.s = s;
    this.began = began;
    this.bodies = this.kind.parts.map(({ length, mass }) => {
      const body = createBody({ id: ids(), x: 0, y: 0, angle: 0, length, width: this.kind.width, mass });
      body.railed = true;
      return body;
    });
    this.voice = this.bodies[0].id;
    this.settle();
    for (const body of this.bodies) Object.assign(body, { previousX: body.x, previousY: body.y, previousAngle: body.angle });
  }

  /** The part in the middle. */
  private get heart(): Body {
    return this.bodies[this.bodies.length >> 1];
  }

  get x(): number {
    return this.heart.x;
  }

  get y(): number {
    return this.heart.y;
  }

  /** What drivers around have to know about it. */
  outlook(): Outlook | null {
    const { line, s, speed, kind: { length, width, top } } = this;
    const pause = Math.max(this.pause, 0);
    const left = Math.max(FORESIGHT - pause, 0);
    let reach = Math.min(speed * left + (PULL * left * left) / 2, FARTHEST, Math.max(top * left, 0));
    // One that is held up does not get further than whatever is in front of it.
    const room = Math.min(this.room, this.hold);
    if (speed < 0.5 && room < 12) reach = Math.min(reach, Math.max(room, 0) + 1);
    const points: Outlook['points'] = [];
    let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
    const step = 3 * M;
    const [from, until] = [-length - 0.5 * M, reach * M + 0.8 * M];
    const count = Math.ceil((until - from) / step);
    let level = 0;
    for (let i = 0; i <= count; i++) {
      const away = from + ((until - from) * i) / count;
      const at = line.at(s + away);
      const metres = away / M;
      points.push({ x: at.x, y: at.y, s: away, after: metres <= 0 ? 0 : pause + (Math.sqrt(speed * speed + 2 * PULL * metres) - speed) / PULL });
      [minX, maxX, minY, maxY] = [Math.min(minX, at.x), Math.max(maxX, at.x), Math.min(minY, at.y), Math.max(maxY, at.y)];
      if (away <= 0) level = at.level;
    }
    return level < 0 ? null : { points, raised: level > 0, length, width, minX, maxX, minY, maxY };
  }

  /** How many seconds are left until the timetable lets it leave a stop. */
  private until(due: number, world: World): number {
    return this.began + due - world.time;
  }

  /** When it leaves the place where it stands or its next stop, in seconds of `World.time`. */
  leaves(world: World): number {
    return this.pause > 0 ? world.time + this.pause : this.began + (this.line.stops[0]?.due ?? 0);
  }

  /** Ends a break or a long stop. */
  hurry(): void {
    this.hurries = true;
    if (this.pause > DOORS + 1 && (this.stood > DWELL || !this.boarding) && !this.changing) this.pause = DOORS + 1;
  }

  /** Decides how fast to go and gives the parts that speed. */
  drive(world: World, dt: number, look: boolean): void {
    const { line, kind } = this;
    this.bell += dt;
    if (look) this.watch(world);
    this.room -= (this.speed - this.roomSpeed) * dt;
    const isOpen = this.boarding && this.pause > DOORS + 0.6 && this.stood > 0.5;
    this.doors = clamp(this.doors + (isOpen ? dt : -dt) / DOORS, 0, 1);
    if (this.pause > 0) {
      this.pause -= dt;
      this.stood += dt;
      this.braking = true;
      this.push(0, dt);
      if (this.pause > 0) return;
      if (this.boarding) this.hurries = false;
      this.boarding = false;
      this.turns = this.changing;
      if (!this.turns) this.ring(world);
      return;
    }
    const brake = (metres: number, target = 0): number => Math.sqrt(target * target + 2 * BRAKE * Math.max(metres, 0));
    const reach = this.speed ** 2 / (2 * BRAKE) + 12;
    // Without rails there is no way on, whether they end here or are not there yet.
    let pace = Math.min(kind.top, brake((line.length - this.s) / M - 1));
    let turn = 0;
    for (const point of line.points) {
      const away = (point.s - this.s) / M;
      // The whole tram has to be out of the bend before it speeds up.
      if (away < -kind.length / M) continue;
      if (away > reach) break;
      pace = Math.min(pace, brake(away, point.pace));
      if (away < 0 && point.pace < kind.top) turn = Math.max(turn, 1 - point.pace / IN_STREET);
    }
    const [stop] = line.stops;
    if (stop) {
      const away = (stop.s - this.s) / M;
      const left = this.until(stop.due, world);
      if (stop.rests && (left <= 0 || this.hurries)) line.stops.shift();
      else if (away < 0.4) {
        line.stops.shift();
        // One that starts between two stops has left some behind.
        if (away > -12 && this.speed < 2.5) {
          const isStop = !stop.rests && (stop.due !== 0 || !stop.turns);
          this.boarding = isStop;
          this.changing = stop.turns;
          this.stood = 0;
          // Early ones wait, but only where a trip begins do they wait for long.
          this.pause = stop.rests ? left : isStop ? Math.max(DWELL + world.random() * 5, stop.first && !this.hurries ? left : Math.min(left, 40)) : CHANGE;
          this.speed = 0;
          this.side = this.platformSide(world);
          // Whoever stands for long needs no way ahead.
          if (stop.rests || stop.first) this.granted = this.s;
        }
      } else {
        pace = Math.min(pace, Math.max(brake(away - 0.3), 0.5));
        // Nobody hurries who would only have to wait at the next stop.
        if (left > 0) pace = Math.min(pace, Math.max((away / Math.max(left - DWELL, 1)) * 1.3, CALM));
      }
    }
    if (this.hold < Infinity) pace = Math.min(pace, brake(this.hold));
    this.held = this.hold < 1 ? this.held + dt : 0;
    // A little more than it reckons with, or it could never make up for having begun too late.
    let force = BRAKE * 1.25;
    if (this.room < 90) {
      const free = this.room - 1.5 - Math.max(this.roomSpeed, 0) * HEADWAY;
      const allowed = this.blocked > PATIENCE && !this.polite ? SHOVE : Math.sqrt(2 * BRAKE * Math.max(free, 0)) + Math.max(this.roomSpeed, 0);
      if (allowed < pace) pace = allowed;
      if (free < (this.speed ** 2 - this.roomSpeed ** 2) / (2 * BRAKE)) {
        force = EMERGENCY;
        if (this.speed > this.roomSpeed + 1) this.ring(world);
      }
      this.blocked = this.speed < 0.4 && this.roomSpeed < 0.3 ? this.blocked + dt : this.speed > 2.5 ? 0 : this.blocked;
      if (this.blocked > PATIENCE - 2 && !this.polite) this.ring(world);
    } else if (this.speed > 1) this.blocked = 0;
    const next = this.speed < pace ? Math.min(this.speed + PULL * dt, pace) : Math.max(this.speed - force * dt, pace);
    this.braking = next < this.speed - 1e-4;
    this.squeal = clamp(turn * 2.2 - 0.45, 0, 1) * clamp(this.speed / 5, 0, 1);
    this.push(next, dt);
  }

  /** Trams with two cabs have doors on both sides, all others on the right. */
  private platformSide(world: World): 1 | -1 {
    const ground = world.map.city?.ground;
    if (this.kind.cabs === 1 || !ground) return 1;
    let sum = 0;
    for (const { x, y, angle } of this.bodies) {
      for (const side of [1, -1]) {
        const off = side * (this.kind.width / 2 + 1.2 * M);
        if (PLATFORM.has(ground.at(x - Math.sin(angle) * off, y + Math.cos(angle) * off))) sum += side;
      }
    }
    return sum < 0 ? -1 : 1;
  }

  /** What the solver left of the speed; then everything back onto the rails. */
  settleAfter(dt: number): void {
    const now = this.along();
    // Only hits change the speed of thirty tonnes, and never beyond what the driver wanted.
    this.speed = clamp(this.speed + (now - this.before), 0, this.kind.top);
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
    const { behind, length } = this.kind.parts[i];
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

  /** Looks along the rails for anything that is in the way. */
  private watch(world: World): void {
    const { line, s } = this;
    const reach = (this.speed ** 2 / (2 * BRAKE) + 14) * M;
    const ahead = line.points.filter((point) => point.s > s - 2 * M && point.s < s + reach + 4 * M);
    this.room = Infinity;
    this.obstacle = null;
    this.roomSpeed = 0;
    if (ahead.length === 0) return;
    const own = this.bodies[0];
    const margin = 4 * M;
    const [minX, maxX] = [Math.min(...ahead.map(({ x }) => x), own.x) - margin, Math.max(...ahead.map(({ x }) => x), own.x) + margin];
    const [minY, maxY] = [Math.min(...ahead.map(({ y }) => y), own.y) - margin, Math.max(...ahead.map(({ y }) => y), own.y) + margin];
    world.physics.queryBodies(minX, minY, maxX, maxY, (other) => {
      if (this.bodies.includes(other) || other.mass < LIGHT || (other.railed && this.passes(other)) || (onOtherLevel(own, other) && Math.abs(Math.sin(own.angle - other.angle)) > 0.5)) return;
      const fast = Math.hypot(other.vx, other.vy) > 1.5 * M && !other.railed && world.traffic?.waits(other) !== true;
      // Now, and where the speed of the other one will have taken it by then.
      for (const later of fast ? [0, CAUTION / 2, CAUTION] : [0]) if (this.meets(ahead, other, later, world)) return;
    });
    if (this.room > 90 && this.speed > 1) this.blocked = 0;
  }

  /** Whether something is on the rails ahead, some seconds from now. */
  private meets(ahead: readonly { x: number; y: number; s: number }[], other: Body, later: number, world: World): boolean {
    const { width } = this.kind;
    const [mx, my] = [other.vx * later, other.vy * later];
    const [cos, sin] = [Math.cos(other.angle), Math.sin(other.angle)];
    // Two trams only need room for both of their middles, everything else is measured at its outline.
    const across = other.railed ? [0] : [-other.halfWidth, other.halfWidth];
    const wide = other.railed ? width - TIGHT : width / 2 + 3;
    let [near, along] = [Infinity, 0];
    for (const u of [-1, -0.5, 0, 0.5, 1]) {
      for (const v of across) {
        const [x, y] = [other.x + mx + cos * u * other.halfLength - sin * v, other.y + my + sin * u * other.halfLength + cos * v];
        for (let i = 0; i + 1 < ahead.length; i++) {
          const [a, b] = [ahead[i], ahead[i + 1]];
          const length = b.s - a.s || 1;
          const [dx, dy] = [(b.x - a.x) / length, (b.y - a.y) / length];
          // Those who drive along beside the rails are no danger.
          if (later > 0 && Math.abs(other.vx * dy - other.vy * dx) < 0.35 * Math.hypot(other.vx, other.vy)) continue;
          const t = clamp((x - a.x) * dx + (y - a.y) * dy, 0, length);
          if (Math.hypot(x - a.x - dx * t, y - a.y - dy * t) > wide) continue;
          if (a.s + t < near) [near, along] = [a.s + t, other.vx * dx + other.vy * dy];
          break;
        }
      }
    }
    const room = (near - this.s) / M;
    if (near === Infinity || room < -3 || room >= this.room) return near < Infinity;
    this.room = room;
    this.obstacle = other;
    this.polite = other.railed || world.traffic?.willMove(other) === true;
    // Whoever crosses is as good as standing there.
    this.roomSpeed = Math.max(along / M, 0);
    return true;
  }

  /** Whether another tram is one that this one squeezes past. */
  private passes(other: Body): boolean {
    return this.ignored !== null && this.ignored.bodies.includes(other);
  }
}

/** All trams around the player: those that the timetable has there at this time of the day. */
export class Trams {
  readonly trams: Tram[] = [];
  enabled = true;
  /** The hour of the day, for the timetable. */
  hour = 13;
  private readonly world: World;
  private readonly city: City;
  private readonly timetable: Timetable;
  private readonly random: Rng;
  /** How far into the hour the game began, in seconds. */
  private readonly offset: number;
  private step = 0;
  private id = -1;
  /** Seconds left in which trams may appear in full view, because the player has only just got there, and where the player was. */
  private fresh = 0.5;
  private seen: Point | null = null;

  constructor(world: World, city: City, timetable: Timetable, seed = 11) {
    this.world = world;
    this.city = city;
    this.timetable = timetable;
    this.random = createRng(seed);
    this.offset = Math.floor(this.random() * 3600);
  }

  /** Second of the day. An hour of the game only lasts a minute, trams take their time: within the hour they go by the real one. */
  get second(): number {
    return Math.floor(this.hour) * 3600 + ((this.offset + this.world.time) % 3600);
  }

  update(dt: number): void {
    this.step++;
    const { x, y } = this.world.player.body;
    if (this.seen && Math.hypot(x - this.seen.x, y - this.seen.y) > 60 * M) this.fresh = 0.5;
    this.seen = { x, y };
    for (const tram of [...this.trams]) {
      const away = this.distance(tram);
      const jammed = Math.max(tram.blocked, tram.held) > JAM && this.inFront(tram) !== null && away > OUT_OF_SIGHT;
      const done = tram.line.ended && !tram.line.journey.turn && tram.s > tram.line.length - 4 * M;
      if (!this.enabled || away > KEPT || (done && away > OUT_OF_VIEW) || jammed) this.remove(tram);
      else if (tram.turns) this.turn(tram, away);
      else if (Math.max(tram.blocked, tram.held) > BEHIND) this.settle(tram);
    }
    if (this.enabled && (this.fresh > 0 || this.step % 20 === 0)) this.send();
    this.fresh -= dt;
    this.trams.forEach((tram, i) => {
      const { length, top } = tram.kind;
      tram.line.grow(tram.s + ((top * top) / (2 * BRAKE) + 30) * M);
      tram.line.prune(tram.s - length - 5 * M);
      const look = (this.step + i) % 5 === 0;
      tram.hold = look ? this.claim(tram) : tram.hold - (tram.speed * dt);
      tram.drive(this.world, dt, look);
    });
  }

  /** The tram that another one is waiting for. */
  private inFront(tram: Tram): Tram | null {
    if (tram.pause > 0) return null;
    if (tram.held > 0) return tram.waitsFor;
    const { obstacle } = tram;
    return tram.blocked > 0 && obstacle?.railed ? this.trams.find(({ bodies }) => bodies.includes(obstacle)) ?? null : null;
  }

  /** Whoever has a break and is in the way goes on. Of several that wait for each other one squeezes past, the others stand until it is through. */
  private settle(tram: Tram): void {
    const first = this.inFront(tram);
    if (!first) return;
    this.makeRoom(tram, first);
    const ring = [tram];
    let next: Tram | null = first;
    while (next && !ring.includes(next)) {
      ring.push(next);
      next = this.inFront(next);
    }
    if (next === tram && ring.every(({ voice, ignored }) => voice <= tram.voice && !ignored)) tram.ignored = first;
  }

  /** Claims the way ahead of a tram, as far as nobody else has done so. Returns how many m it may go before it has to wait. */
  private claim(tram: Tram): number {
    const { line, s, speed } = tram;
    // Others may use the rails as long as this one stands.
    if (tram.pause > 0 || tram.held > STANDOFF || tram.blocked > STANDOFF) tram.granted = s;
    if (tram.ignored && Math.hypot(tram.x - tram.ignored.x, tram.y - tram.ignored.y) > 100 * M) tram.ignored = null;
    if (tram.pause > 0) return Infinity;
    const from = Math.max(s, tram.granted);
    let to = Math.max(s + ((speed * speed) / (2 * BRAKE) + CLAIM) * M, from);
    // Behind a stop it asks again.
    if (line.stops[0] && line.stops[0].s > s) to = Math.min(to, line.stops[0].s + 0.5 * M);
    let end = Infinity;
    let blocker: Tram | null = null;
    for (const single of line.singles) {
      if (single.from > to) break;
      if (single.to <= from) continue;
      blocker = this.comes(tram, single);
      if (blocker) end = single.wait;
      else to = Math.max(to, single.to);
      if (blocker) break;
    }
    const clash = this.crosses(tram, from, Math.min(to, end));
    if (clash) [end, blocker] = [clash.s, clash.tram];
    tram.granted = Math.max(tram.granted, Math.min(to, end - SIGNAL * M));
    tram.waitsFor = blocker;
    return blocker ? Math.max((end - s) / M - SIGNAL, 0) : Infinity;
  }

  /** Where the way of a tram first touches another one or what that one has claimed ahead of itself, between two places on its line. */
  private crosses({ line, kind, ignored, bodies: [own] }: Tram, from: number, to: number): { s: number; tram: Tram } | null {
    const wide = kind.width - TIGHT;
    const step = 1.5 * M;
    let found: { s: number; tram: Tram } | null = null;
    for (const other of this.trams) {
      if (other.line === line || other === ignored) continue;
      // Parts reach out in bends, so there has to be a little room behind the tail too.
      const [rear, front] = [other.s - other.kind.length - SIGNAL * M, Math.max(other.s, other.granted)];
      if (Math.hypot(own.x - other.bodies[0].x, own.y - other.bodies[0].y) > to - from + front - rear + kind.length + 20 * M) continue;
      const way: { x: number; y: number; level: number }[] = [];
      for (let at = rear; at < front + step; at += step) way.push(other.line.at(Math.min(at, front)));
      for (let at = from; at <= Math.min(to, found?.s ?? to); at += step) {
        const { x, y, level } = line.at(at);
        if (!way.some((place) => place.level === level && Math.hypot(place.x - x, place.y - y) < wide)) continue;
        found = { s: at, tram: other };
        break;
      }
    }
    return found;
  }

  /** Who is in the way of a tram on a stretch of single track, or has been let onto it before. What lies behind `start` does not matter. */
  private comes(tram: Tram, single: Single, start = tram.s): Tram | null {
    const ways = new Map<number, boolean>();
    for (const { number, to } of single.pieces) if (to > start) ways.set(Math.abs(number), number > 0);
    for (const other of this.trams) {
      if (other === tram || other === tram.ignored) continue;
      const [rear, front] = [other.s - other.kind.length - M, Math.max(other.s, other.granted)];
      for (const { ends, pieces } of other.line.singles) {
        for (const { number, from, to } of pieces) {
          if (to < rear || from > front) continue;
          const way = ways.get(Math.abs(number));
          // One that goes the same way is no hindrance, unless it is going to come back.
          if (way !== undefined && (way !== number > 0 || ends)) return other;
        }
      }
    }
    return null;
  }

  /** Whoever has a break and is in the way of a tram that leaves earlier goes on. */
  private makeRoom(tram: Tram, other: Tram): void {
    if (tram.hurries || tram.leaves(this.world) < other.leaves(this.world) - 5) other.hurry();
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
  }

  private add(tram: Tram): void {
    this.world.bodies.push(...tram.bodies);
    this.trams.push(tram);
    this.world.fleetVersion++;
  }

  private readonly limit = (x: number, y: number): number => (this.city.ground.at(x, y) === 'asphalt' ? IN_STREET : Infinity);

  private lineOf(journey: Line['journey'], index: number): Line {
    return new Line(this.city.rails, this.timetable, this.random, this.limit, journey, index);
  }

  /** The same tram again, only that its front is now its rear. */
  private turn(tram: Tram, away: number): void {
    const { line, s, kind: { length } } = tram;
    if (!line.journey.turn) return;
    const other = this.lineOf(line.journey.turn.next, 0);
    other.grow(length + 40 * M);
    const [rear, nose] = [line.at(s - length), line.at(s)];
    const front = other.length > 0 ? other.nearest(rear.x, rear.y) : 0;
    const behind = other.length > 0 ? other.at(front - length) : null;
    if (behind && Math.hypot(behind.x - nose.x, behind.y - nose.y) < 3 * M) {
      this.remove(tram);
      const back = new Tram(other, front, tram.began, () => this.id--);
      back.pause = CHANGE;
      this.add(back);
    } else if (away > OUT_OF_SIGHT) this.remove(tram);
  }

  /** Lets those appear that should be here and are not. */
  private send(): void {
    const { rails } = this.city;
    for (const due of this.timetable.underway(this.second)) {
      if (this.trams.length >= MOST) return;
      const nose = rails.placeOn(due.number, due.at / this.timetable.lengthOf(due.number));
      if (!nose) continue;
      const away = this.distance(nose);
      const isHere = ({ line: { journey: { trips, turn } } }: Tram): boolean => trips.includes(due.trip) || turn?.next.trips.includes(due.trip) === true;
      if (away > KEPT - 60 || (this.fresh <= 0 && away < OUT_OF_VIEW) || this.trams.some(isHere)) continue;
      this.bring(due, nose);
    }
  }

  private bring(due: Underway, nose: Point): void {
    const journey = due.journey();
    const { length } = journey.kind;
    // The line begins far enough behind the nose for the whole tram.
    let [index, behind] = [due.index, due.at * (M / 10)];
    while (index > 0 && behind < length + 2 * M) behind += this.timetable.lengthOf(journey.way[--index]) * (M / 10);
    const line = this.lineOf(journey, index);
    line.grow(behind + 60 * M);
    if (line.length < behind + 5 * M) return;
    const s = line.nearest(nose.x, nose.y);
    if (this.fresh <= 0) for (const back of [length / 2, length]) if (this.distance(line.at(s - back)) < OUT_OF_VIEW) return;
    const angle = Math.atan2(line.at(s).y - line.at(s - M).y, line.at(s).x - line.at(s - M).x);
    if (this.trams.some((tram) => tram.line.journey.line === journey.line && Math.cos(tram.bodies[0].angle - angle) > 0 && Math.hypot(tram.bodies[0].x - nose.x, tram.bodies[0].y - nose.y) < APART * M)) return;
    const tram = new Tram(line, s, this.world.time - due.late - this.timetable.start(due.trip) + journey.start, () => this.id--);
    for (const single of line.singles) {
      if (single.from > s || single.to < s - length) continue;
      if (this.comes(tram, single, s - length)) return;
      tram.granted = single.to;
    }
    if (this.crosses(tram, s - length, s + 40 * M)) return;
    // Those that have only just appeared are not known to the physics yet.
    let free = !this.trams.some((other) => other.bodies.some((body) => tram.bodies.some((own) => !onOtherLevel(own, body) && collide(own.shape, body.shape) !== null)));
    for (const { shape } of tram.bodies) {
      this.world.physics.queryBodies(shape.minX, shape.minY, shape.maxX, shape.maxY, (other) => {
        if (other.mass > LIGHT) free = false;
      });
    }
    if (!free) return;
    line.stops = line.stops.filter((stop) => stop.s > s - M);
    tram.speed = line.stops[0] && line.stops[0].s - s < 25 * M ? 0 : Math.min(line.points.find((point) => point.s > s)?.pace ?? 5, 8);
    this.add(tram);
  }
}
