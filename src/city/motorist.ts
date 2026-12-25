import { angleDelta, clamp, easeShare } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Body } from '../physics/body.ts';
import { WHEELBASE } from '../physics/handling.ts';
import type { Point } from '../physics/polygon.ts';
import { settleVehicle, steerFor, type DriveInput, type Vehicle } from '../physics/vehicle.ts';
import type { Crossing, Route, RoutePoint } from './route.ts';

/** Something ahead on the line: room to it in m, its speed along the line in m/s. */
export interface Leader {
  gap: number;
  speed: number;
  body: Body;
}

/** m/s² of a driver in no hurry, and of one who has to. */
const CALM_BRAKE = 2.1;
const HARD_BRAKE = 8;
/** Metres kept while standing. */
const STANDING_GAP = 2.2;
const DAMPING = 0.09;
const HANDS = 14;

/** Somebody who just wants to get home. Drives a real car along a route, keeps distance, stops where told to. */
export class Motorist {
  readonly vehicle: Vehicle;
  readonly input: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };
  route: Route;
  /** Nearest point of the route. */
  index = 0;
  leader: Leader | null = null;
  /** Somebody who will be in front where two lines become one. They may still drive alongside, then `gap` is negative. */
  mate: Leader | null = null;
  /** Junction that this driver has to wait at right now. */
  held: Crossing | null = null;
  /** Where on the route to wait for a tram, null if none comes. */
  rail: number | null = null;
  /** Where on the route a bus has to stop next, and for how many seconds it still shows that it pulls out. */
  stop: number | null = null;
  pullsOut = 0;
  /** Seconds spent standing although the way should be free, and at a line. */
  stuck = 0;
  waited = 0;
  /** Seconds that a driver stays shocked after a crash. */
  shock = 0;
  /** Leaves the car where it is. */
  gone = false;
  /** Seconds since the horn was last heard. */
  quiet = 10;
  /** Room made for an emergency car, in px to the right. */
  aside = 0;
  readonly turn: number;
  private readonly headway: number;
  private readonly pull: number;
  private trim = 0;
  private felt = 0;
  private wide = 0;

  constructor(vehicle: Vehicle, route: Route, random: Rng, turn: number) {
    this.vehicle = vehicle;
    this.route = route;
    this.turn = turn;
    this.headway = 1 + random() * 0.8;
    this.pull = 1.5 + random() * 1.3;
  }

  get speed(): number {
    return this.vehicle.forward / M;
  }

  /** Distance of the middle of the car from the start of its route. */
  get s(): number {
    const { points } = this.route;
    const i = Math.min(this.index, points.length - 1);
    const point = points[i];
    if (!point) return 0;
    // Between two points: how far along the line the car is.
    const [a, b] = i + 1 < points.length ? [point, points[i + 1]] : [points[Math.max(i - 1, 0)], point];
    const step = b.s - a.s;
    if (step <= 0) return point.s;
    const { x, y } = this.vehicle.body;
    const along = ((x - point.x) * (b.x - a.x) + (y - point.y) * (b.y - a.y)) / step;
    return point.s + clamp(along, -step, step);
  }

  /** Px from the middle of the car to its very end, with everything that it pulls. */
  get tail(): number {
    const { body, spec: { trailer } } = this.vehicle;
    return body.halfLength + (trailer ? trailer.reach + trailer.gap + trailer.length : 0);
  }

  /** Metres from the bumper to a place on the route. */
  to(s: number): number {
    return (s - this.s - this.vehicle.body.halfLength) / M;
  }

  /** Whether it stands at a stop. */
  get serves(): boolean {
    return this.stop !== null && Math.abs(this.speed) < 0.6 && this.to(this.stop) < 3;
  }

  /** The next junction on the way, null if none is near. */
  get next(): Crossing | null {
    const { s, tail } = this;
    return this.route.crossings.find(({ leave }) => leave > s - tail) ?? null;
  }

  /** Points ahead, from the car on. */
  ahead(metres: number): RoutePoint[] {
    const { points } = this.route;
    const until = this.s + metres * M;
    let end = this.index;
    while (end < points.length && points[end].s <= until) end++;
    return points.slice(this.index, end);
  }

  /** For somebody who has only just turned up: not faster than this, in m/s. */
  slowTo(most: number): void {
    const { body } = this.vehicle;
    const speed = Math.hypot(body.vx, body.vy);
    if (speed <= most * M) return;
    const share = (Math.max(most, 0) * M) / speed;
    Object.assign(body, { vx: body.vx * share, vy: body.vy * share });
    settleVehicle(this.vehicle);
  }

  drive(dt: number): DriveInput {
    const { vehicle, input, route } = this;
    const { body, spec } = vehicle;
    this.quiet += dt;
    this.pullsOut = Math.max(this.pullsOut - dt, 0);
    if (this.shock > 0 || this.gone) {
      this.shock = Math.max(this.shock - dt, 0);
      vehicle.signal = 2;
      return this.halt();
    }
    this.advance(body);
    const { speed } = this;
    const { points } = route;
    let pace = Infinity;
    const reach = speed * speed / CALM_BRAKE + 10;
    for (let i = this.index; i < points.length; i++) {
      const away = Math.max((points[i].s - this.s) / M - 1, 0);
      if (away > reach) break;
      pace = Math.min(pace, Math.sqrt(points[i].pace ** 2 + 2 * CALM_BRAKE * away));
    }
    // Nobody drives beyond the end of the known world.
    pace = Math.min(pace, Math.sqrt(2 * CALM_BRAKE * Math.max(this.to(route.length) - 1, 0)));
    if (this.aside > 0) pace = Math.min(pace, 6);
    let wish = clamp((pace - speed) * 0.9, -HARD_BRAKE, this.pull);
    if (this.held) wish = Math.min(wish, this.stopAt(this.held.line, speed));
    if (this.rail !== null) wish = Math.min(wish, this.stopAt(this.rail, speed));
    if (this.stop !== null) wish = Math.min(wish, this.stopAt(this.stop, speed));
    if (this.leader) {
      const { leader } = this;
      leader.gap -= (speed - leader.speed) * dt;
      const want = STANDING_GAP + Math.max(speed * this.headway + (speed * (speed - leader.speed)) / (2 * Math.sqrt(this.pull * CALM_BRAKE)), 0);
      wish = Math.min(wish, clamp(this.pull * (1 - (want / Math.max(leader.gap, 0.4)) ** 2), -HARD_BRAKE, this.pull));
      if (leader.gap < STANDING_GAP * 0.8 && speed < 1.5) wish = Math.min(wish, -1);
    }
    if (this.mate) {
      const { mate } = this;
      mate.gap -= (speed - mate.speed) * dt;
      const want = STANDING_GAP + Math.max(speed * 0.8 + (speed * (speed - mate.speed)) / (2 * Math.sqrt(this.pull * CALM_BRAKE)), 0);
      // There is time to fall back, so nobody slams on the brakes.
      wish = Math.min(wish, clamp(this.pull * (1 - (want / Math.max(mate.gap, 0.4)) ** 2), -1.9, this.pull));
    }
    this.press(wish, speed, dt);

    // Eyes some way ahead, hands follow.
    const far = clamp(speed * 0.55, 4.5, 24) * M;
    const goal = this.pointAt(far);
    this.wide += (this.aside - this.wide) * easeShare(1.2, dt);
    const [gx, gy] = [goal.x - body.x, goal.y - body.y];
    const wanted = Math.atan2(gy, gx);
    const away = Math.max(Math.hypot(gx, gy), 3 * M);
    const seen = angleDelta(body.angle, wanted + Math.atan2(this.wide, away));
    this.felt += (seen - this.felt) * easeShare(HANDS, dt);
    const bend = (2 * Math.sin(clamp(this.felt, -Math.PI / 2, Math.PI / 2))) / (away / M);
    const spin = Math.max(speed, 1) * bend;
    const wheels = Math.atan(((spec.length * WHEELBASE) / M) * bend) + (spin - body.spin) * DAMPING;
    input.steer = Math.abs(speed) < 0.7 ? clamp(this.felt * 2, -1, 1) : steerFor(vehicle, wheels);
    this.blink();
    const standing = speed < 0.6 && wish <= 0.2;
    const waits = this.held !== null || this.rail !== null;
    this.stuck = standing && !waits && !this.serves ? this.stuck + dt : Math.max(this.stuck - dt * 3, 0);
    this.waited = standing && waits ? this.waited + dt : 0;
    return input;
  }

  /** What it takes to stand at a line, neither before nor behind it. */
  private stopAt(line: number, speed: number): number {
    const room = this.to(line) - 0.8;
    const stop = Math.sqrt(2 * CALM_BRAKE * Math.max(room, 0));
    let wish = clamp((stop - speed) * 1.6, -HARD_BRAKE, this.pull);
    const need = (speed * speed) / (2 * Math.max(room, 0.25));
    if (need > 1.4 && speed > 0.5) wish = Math.min(wish, -Math.min(need * 1.15, HARD_BRAKE));
    if (room < 0.3 && speed < 2) wish = Math.min(wish, -1);
    return wish;
  }

  /** Turns metres per second squared into pedals. */
  private press(wish: number, speed: number, dt: number): void {
    const { vehicle, input } = this;
    const { spec } = vehicle;
    input.handbrake = false;
    if (wish <= 0.05 && speed < 0.5) {
      this.trim = 0;
      this.halt();
      return;
    }
    const strongest = (spec.power * 700 * spec.force) / (spec.mass * Math.max(speed, 5));
    if (wish > -0.25) {
      const drag = 0.15 + speed * speed * 0.0006;
      this.trim = clamp(this.trim + (wish - vehicle.surge) * dt * 0.06, -0.1, 0.5);
      input.throttle = clamp((wish + drag) / strongest + this.trim, 0, 0.75);
      input.brake = 0;
    } else {
      this.trim = Math.max(this.trim - dt * 0.2, 0);
      input.throttle = 0;
      // At walking pace the idling engine pulls against the brake.
      input.brake = clamp(-wish / (10 * spec.grip * spec.force), speed < 1.5 ? 0.25 : 0.04, 1);
    }
  }

  private halt(): DriveInput {
    const rolling = this.vehicle.forward > 0.5 * M;
    return Object.assign(this.input, { steer: 0, throttle: 0, brake: rolling ? 0.5 : 0, handbrake: !rolling });
  }

  private blink(): void {
    const { next, s } = this;
    if (this.pullsOut > 0) this.vehicle.signal = -1;
    else if (this.stop !== null && this.to(this.stop) < 28) this.vehicle.signal = 1;
    else if (next && Math.abs(next.turn) > 0.5 && this.to(next.line) < 32) this.vehicle.signal = next.turn < 0 ? -1 : 1;
    else this.vehicle.signal = this.route.joins.find(({ side, start, end }) => side !== 0 && start < s && end > s)?.side ?? 0;
  }

  private advance({ x, y }: Body): void {
    const { points } = this.route;
    this.index = Math.min(this.index, points.length - 1);
    const off = (i: number): number => Math.hypot(points[i].x - x, points[i].y - y);
    let nearest = off(this.index);
    for (let i = this.index + 1; i < Math.min(this.index + 8, points.length); i++) {
      const away = off(i);
      if (away <= nearest) [this.index, nearest] = [i, away];
    }
  }

  /** How far the car is from its line, in px. */
  get astray(): number {
    const { x, y } = this.vehicle.body;
    const point = this.route.points[this.index];
    return point ? Math.hypot(point.x - x, point.y - y) : 0;
  }

  private pointAt(reach: number): Point {
    const { points } = this.route;
    const { x, y } = this.vehicle.body;
    for (let i = this.index; i < points.length; i++) if (Math.hypot(points[i].x - x, points[i].y - y) >= reach) return points[i];
    return points[points.length - 1];
  }

  /** Moves the line sideways between two distances from the car, for driving around something. */
  evade(shift: number, metres: number): void {
    const { points } = this.route;
    const start = this.s;
    const [ramp, end] = [5 * M, metres * M];
    let i = this.index;
    for (; i < points.length - 1 && points[i].s - start < end + ramp; i++) {
      const gone = points[i].s - start;
      const share = Math.min(clamp(gone / ramp, 0, 1), clamp((end + ramp - gone) / ramp, 0, 1));
      const [a, b] = [points[i], points[i + 1]];
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      a.x -= ((b.y - a.y) / length) * shift * share;
      a.y += ((b.x - a.x) / length) * shift * share;
      a.pace = Math.min(a.pace, 4.5);
    }
  }
}
