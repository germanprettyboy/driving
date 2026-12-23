import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Body } from '../physics/body.ts';
import { STRAIGHT_ON, type StreetPoint, type StreetGuide } from './streets.ts';

/** Seconds for which one still guesses right where somebody went who has just turned a corner. */
const HUNCH = 1.2;
/** After that the search goes on along the street for so many seconds. */
const DRIFT = 5;
/** Length of the way ahead that is worked out, in px, and how often in seconds. */
const FORESIGHT = 480 * M;
const REFRESH = 0.2;
/**
 * Somebody slower than the first speed in m/s for the first time in seconds is caught, and stays it until going faster than
 * the second speed for the second time. Being shoved around is not yet getting away.
 */
const CAUGHT = { below: 3.5, after: 0.6 };
const AWAY = { above: 6.5, after: 1 };
const MEMORY = 64;

interface Sight {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  /** Where it is on a bridge, see `Body`. */
  up: boolean;
  span: boolean;
  under: boolean;
}

/** What the police know about whom they hunt. It is late by a reaction time and may be out of date. */
export class Quarry implements Sight {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  angle = 0;
  up = false;
  span = false;
  under = false;
  /** In m/s. */
  speed = 0;
  /** Seconds since anybody saw it. */
  age = Infinity;
  /** Whether it stands, or is only shoved around. */
  caught = false;
  /** Seconds for which it has been caught. */
  slow = 0;
  private change = 0;
  /** Seconds for which it has been off the street. The police only then leave it as well. */
  offStreet = 0;
  /** Where it gets if it stays on the street. Empty off the road. */
  path: StreetPoint[] = [];
  private readonly past: Sight[] = [];
  private due = 0;
  private drifted = 0;

  forget(): void {
    this.age = Infinity;
    this.slow = this.drifted = this.offStreet = this.change = 0;
    this.caught = false;
    this.past.length = 0;
    this.path = [];
  }

  update({ x, y, vx, vy, angle, up, span, under }: Body, seen: boolean, reaction: number, streets: StreetGuide, dt: number): void {
    this.past.push({ x, y, vx, vy, angle, up, span, under });
    if (this.past.length > MEMORY) this.past.shift();
    this.age = seen ? 0 : this.age + dt;
    if (this.age <= HUNCH) {
      const late = this.past[Math.max(this.past.length - 1 - Math.round(reaction / dt), 0)];
      Object.assign(this, late);
      this.x += late.vx * reaction;
      this.y += late.vy * reaction;
      this.speed = Math.hypot(late.vx, late.vy) / M;
      const changes = this.caught ? this.speed > AWAY.above : this.speed < CAUGHT.below;
      this.change = changes ? this.change + dt : 0;
      if (this.change > (this.caught ? AWAY : CAUGHT).after) {
        this.caught = !this.caught;
        this.change = 0;
      }
      this.slow = this.caught ? this.slow + dt : 0;
      this.drifted = 0;
      this.due -= dt;
      if (this.due > 0) return;
      this.due = REFRESH;
      const spot = streets.at(this.x, this.y, this.vx, this.vy);
      this.offStreet = spot ? 0 : this.offStreet + REFRESH;
      const { offset } = spot ?? { offset: 0 };
      this.path = spot && this.speed > 2 ? streets.walk(spot, FORESIGHT, STRAIGHT_ON, () => offset * 0.6) : [];
      return;
    }
    if (this.age > HUNCH + DRIFT || this.age === Infinity) return;
    this.drifted += this.speed * M * dt;
    const next = this.path.find(({ gone }) => gone >= this.drifted);
    if (next) [this.x, this.y] = [next.x, next.y];
  }

  /** Where it will be after some seconds, along the street if it is on one. */
  ahead(seconds: number): { x: number; y: number } {
    const distance = this.speed * M * seconds;
    const point = this.path.find(({ gone }) => gone >= distance);
    return point ?? { x: this.x + this.vx * Math.min(seconds, 1.5), y: this.y + this.vy * Math.min(seconds, 1.5) };
  }
}
