import { angleDelta, clamp, easeShare, lerp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Rng } from '../core/rng.ts';
import type { Body } from '../physics/body.ts';
import type { Point } from '../physics/polygon.ts';
import { GRAVITY } from '../physics/drivetrain.ts';
import { WHEELBASE } from '../physics/handling.ts';
import { steerFor, type DriveInput, type Vehicle } from '../physics/vehicle.ts';
import type { Senses } from './senses.ts';

/** A corner of a way, with the highest speed there in m/s if it is not just the bend that counts. */
export interface Corner extends Point {
  pace?: number;
}

/** What somebody at the wheel is asked to do. */
export interface Errand {
  /** Corners of the way ahead, the car itself not included. One corner means: straight there. */
  way: readonly Corner[];
  /** Speed in m/s that must not be exceeded, and the speed wanted at the last corner. */
  pace: number;
  arrive: number;
  /** The one body that may be hit. */
  prey: Body | null;
  /** Keeps pushing even if nothing moves. */
  press: boolean;
  /** Drives like everybody else: gently, and with a distance to the car in front. */
  lawful?: boolean;
}

export const WAIT: Errand = { way: [], pace: 0, arrive: 0, prey: null, press: false };

/** Distance between the points of a planned line in px, and the most of them. */
const STRIDE = 3 * M;
const MOST_POINTS = 60;
/** Share of the grip that drivers use in bends and when braking: beginners, the best, and anybody who is in no hurry. */
const BEND_SHARE = [0.46, 0.72, 0.15] as const;
const BRAKE_SHARE = [0.45, 0.7, 0.16] as const;
/** How far down somebody in no hurry pushes the pedal. */
const GENTLE = 0.34;
/** Seconds to the car in front that a careful driver keeps, and metres while standing. */
const DISTANCE = 1.5;
const STANDING_GAP = 2.5;
/** Hands follow the eyes this fast, per second: beginners and the best. */
const HANDS = [9, 22] as const;
/** Beginners misjudge bends by up to this share, and change their mind every few seconds. */
const MISJUDGE = 0.3;
/** Directions a driver considers when something is in the way, in radians next to the one wanted. */
const FAN = [0, 0.1, -0.1, 0.22, -0.22, 0.38, -0.38, 0.6, -0.6, 0.9, -0.9, 1.3, -1.3];
/** Seconds a driver looks ahead, and steps between two looks. */
const HORIZON = 1.3;
const LOOK_EVERY = 4;
const STUCK_SECONDS = 0.7;
/** Radians of steering for each radian per second that the car turns too slowly. */
const DAMPING = 0.09;

/** Sits at the wheel of one car. Has the same pedals, tyres and engine as the player. */
export class Pilot {
  readonly input: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };
  /** From 0, fresh from driving school, to 1. */
  readonly skill: number;
  /** How often it had to back up lately; fades with time. */
  trouble = 0;
  private readonly random: Rng;
  private line: Point[] = [];
  /** Highest speed at each point of the line in m/s. */
  private paces: number[] = [];
  private at = 0;
  private source: readonly Point[] | null = null;
  private stuck = 0;
  private backing = 0;
  private backSteer = 0;
  private dodge = 0;
  private free = HORIZON;
  private tick: number;

  /** What the driver believes a bend allows, as share of the truth, and where that belief is heading. */
  private belief = 1;
  private mood = 1;
  private moodFor = 0;
  /** Turn that the hands are working on. */
  private felt = 0;

  constructor(random: Rng, skill = 0.8) {
    this.random = random;
    this.skill = skill;
    this.tick = Math.floor(random() * LOOK_EVERY);
  }

  get backingUp(): boolean {
    return this.backing > 0;
  }

  /** Reverses in a straight line for some seconds. */
  backUp(seconds: number, steer = 0): void {
    this.backing = seconds;
    this.backSteer = steer;
  }

  drive(vehicle: Vehicle, errand: Errand, senses: Senses, dt: number): DriveInput {
    const { body, spec } = vehicle;
    const { input } = this;
    this.trouble = Math.max(this.trouble - dt * 0.05, 0);
    input.handbrake = false;
    if (this.backing > 0) return this.reverse(vehicle, senses, dt);
    if (errand.way.length === 0) {
      Object.assign(input, { steer: 0, throttle: 0, brake: vehicle.forward > 6 ? 1 : 0, handbrake: vehicle.forward <= 6 });
      this.stuck = 0;
      return input;
    }
    const speed = vehicle.forward / M;
    const hold = spec.grip * GRAVITY * spec.force * Math.min(vehicle.damage.wear.frontGrip, vehicle.damage.wear.rearGrip);
    this.feel(dt);
    const [beginner, best, calmly] = BEND_SHARE;
    if (errand.way !== this.source) this.plan(body, errand, hold * (errand.lawful ? calmly : lerp(beginner, best, this.skill)) * this.belief);
    const brakes = hold * (errand.lawful ? BRAKE_SHARE[2] : lerp(BRAKE_SHARE[0], BRAKE_SHARE[1], this.skill));
    let pace = errand.pace;
    this.advance(body);
    const end = this.line.length - 1;
    for (let i = this.at; i <= end; i++) {
      let away = Math.max((i - this.at) * STRIDE / M - 2, 0);
      // Who stops at a line stops there and not a few metres on.
      if (errand.lawful && i === end && end - this.at < 3) away = Math.hypot(this.line[i].x - body.x, this.line[i].y - body.y) / M - 0.3;
      away = Math.max(away, 0);
      if (away > speed * speed / brakes + 10) break;
      pace = Math.min(pace, Math.sqrt(this.paces[i] ** 2 + 2 * brakes * away));
    }

    const reach = clamp(speed * 0.42, 6, 26) * M;
    const target = this.pointAt(body, reach);
    const wanted = Math.atan2(target.y - body.y, target.x - body.x);
    if (this.tick++ % LOOK_EVERY === 0) this.avoid(body, wanted, speed, errand, senses);
    const seen = angleDelta(body.angle, wanted + this.dodge);
    this.felt += (seen - this.felt) * easeShare(lerp(HANDS[0], HANDS[1], this.skill), dt);
    // Large turns are no matter of fine feeling.
    const turn = Math.abs(seen) > 0.8 ? seen : this.felt;
    if (errand.lawful) {
      const ahead = senses.carAhead(wanted);
      if (ahead) pace = Math.min(pace, Math.max(ahead.speed / M + (ahead.gap / M - STANDING_GAP - speed * DISTANCE) * 0.6, 0));
    }
    if (this.free < HORIZON) pace = Math.min(pace, Math.max(Math.sqrt(2 * brakes * this.free * Math.max(speed, 6)), 3));
    if (Math.abs(turn) > 1) pace = Math.min(pace, 8);

    const distance = Math.max(Math.hypot(target.x - body.x, target.y - body.y) / M, 5);
    const bend = (2 * Math.sin(clamp(turn, -Math.PI / 2, Math.PI / 2))) / Math.min(distance, reach / M);
    const spin = Math.max(speed, 1) * bend;
    // The angle for this bend, corrected by how much the car turns already.
    const wheels = Math.atan(((spec.length * WHEELBASE) / M) * bend) + (spin - body.spin) * DAMPING;
    input.steer = speed < 1 ? clamp(turn * 2, -1, 1) : steerFor(vehicle, wheels);
    // A flick of the handbrake turns the car around when the way leads back.
    input.handbrake = Math.abs(turn) > 1.5 && speed > 9 && speed < 24;

    const missing = pace - speed;
    const calm = vehicle.rear.skid > 0.45 && speed > 6 ? 0.45 : 1;
    input.throttle = missing > 0 && !input.handbrake ? clamp((errand.lawful ? 0.1 : 0.25) + missing * 0.45, 0, errand.lawful ? GENTLE : 1) * calm : 0;
    input.brake = missing < -0.8 ? clamp(-missing * (errand.lawful ? 0.12 : 0.28), 0.08, 1) : 0;

    const blocked = !errand.press && pace > 1.5 && Math.abs(speed) < 0.9 && Math.hypot(body.vx, body.vy) < 1.5 * M;
    this.stuck = blocked ? this.stuck + dt : Math.max(this.stuck - dt * 2, 0);
    if (this.stuck > STUCK_SECONDS) {
      this.stuck = 0;
      this.trouble++;
      const side = Math.abs(turn) > 0.25 ? Math.sign(turn) : this.random() < 0.5 ? 1 : -1;
      // Reversing with the wheels to the left swings the nose to the right.
      this.backUp(0.8 + this.random() * 0.9 + Math.min(this.trouble * 0.15, 0.8), -side);
    }
    return input;
  }

  private feel(dt: number): void {
    this.moodFor -= dt;
    if (this.moodFor <= 0) {
      this.moodFor = 1.5 + this.random() * 3;
      // Too fast more often than too slow.
      this.mood = 1 + (this.random() - 0.4) * 2 * MISJUDGE * (1 - this.skill);
    }
    this.belief += (this.mood - this.belief) * easeShare(1.5, dt);
  }

  private reverse(vehicle: Vehicle, senses: Senses, dt: number): DriveInput {
    const { body } = vehicle;
    this.backing = Math.max(this.backing - dt, 0);
    if (this.tick++ % LOOK_EVERY === 0) {
      senses.look(body, body.halfLength + 5 * M, null);
      // Something is behind: enough of it.
      if (vehicle.forward < -M && senses.timeToHit(body.angle + Math.PI, -vehicle.forward, 0.4) < 0.25) this.backing = 0;
    }
    return Object.assign(this.input, { steer: this.backSteer, throttle: 0, brake: 1, handbrake: false });
  }

  /** Turns the corners of a way into an even, rounded line and works out how fast its bends may be taken. */
  private plan(body: Body, { way, pace, arrive }: Errand, sideways: number): void {
    this.source = way;
    this.at = 0;
    const corners: Corner[] = [{ x: body.x, y: body.y }, ...way];
    const line: Point[] = [corners[0]];
    const limits: [at: number, pace: number][] = [];
    let left = STRIDE;
    for (let i = 1; i < corners.length && line.length < MOST_POINTS; i++) {
      const [a, b] = [corners[i - 1], corners[i]];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      let gone = left;
      for (; gone <= length && line.length < MOST_POINTS; gone += STRIDE) {
        line.push({ x: a.x + ((b.x - a.x) * gone) / length, y: a.y + ((b.y - a.y) * gone) / length });
      }
      left = gone - length;
      if (b.pace !== undefined) limits.push([line.length - 1, b.pace]);
    }
    const last = way[way.length - 1];
    const complete = line.length < MOST_POINTS;
    if (complete) line.push({ ...last });
    for (let round = 0; round < 4; round++) {
      let before = line[0];
      for (let i = 1; i + 1 < line.length; i++) {
        const here = line[i];
        line[i] = { x: (before.x + here.x * 2 + line[i + 1].x) / 4, y: (before.y + here.y * 2 + line[i + 1].y) / 4 };
        before = here;
      }
    }
    this.line = line;
    this.paces = line.map((b, i) => {
      if (i === line.length - 1) return complete ? arrive : pace;
      const [a, c] = [line[Math.max(i - 2, 0)], line[Math.min(i + 2, line.length - 1)]];
      const turn = Math.abs(angleDelta(Math.atan2(b.y - a.y, b.x - a.x), Math.atan2(c.y - b.y, c.x - b.x)));
      if (i === 0 || turn < 0.02) return pace;
      const radius = (Math.hypot(c.x - a.x, c.y - a.y) / M) / (2 * Math.sin(Math.min(turn, 1.5)));
      return Math.min(Math.sqrt(sideways * Math.max(radius, 3)), pace);
    });
    for (const [at, most] of limits) this.paces[at] = Math.min(this.paces[at], most);
  }

  /** Moves on along the line, never back. */
  private advance({ x, y }: Body): void {
    const { line } = this;
    let nearest = Math.hypot(line[this.at].x - x, line[this.at].y - y);
    for (let i = this.at + 1; i < Math.min(this.at + 8, line.length); i++) {
      const away = Math.hypot(line[i].x - x, line[i].y - y);
      if (away <= nearest) [this.at, nearest] = [i, away];
    }
  }

  private pointAt({ x, y }: Body, reach: number): Point {
    const { line } = this;
    for (let i = this.at; i < line.length; i++) if (Math.hypot(line[i].x - x, line[i].y - y) >= reach) return line[i];
    return line[line.length - 1];
  }

  /** Looks for the direction next to the wanted one in which nothing is hit for the longest time. */
  private avoid(body: Body, wanted: number, speed: number, { prey, way }: Errand, senses: Senses): void {
    const pace = Math.max(speed, 6) * M;
    senses.look(body, Math.min(pace * HORIZON, 60 * M) + body.halfLength, prey);
    // Nothing behind the goal matters.
    const end = way[way.length - 1];
    const horizon = clamp((Math.hypot(end.x - body.x, end.y - body.y) - body.halfLength) / pace, 0.15, HORIZON);
    let least = Infinity;
    for (const side of FAN) {
      const free = senses.timeToHit(wanted + side, pace, horizon);
      const danger = 1 - free / horizon;
      const score = Math.abs(side) + danger * 2.6 + Math.abs(side - this.dodge) * 0.12;
      if (score >= least) continue;
      least = score;
      this.dodge = side;
      this.free = free >= horizon - 1e-6 ? HORIZON : free;
    }
  }
}
