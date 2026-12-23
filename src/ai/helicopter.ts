import { angleDelta, approach, clamp, easeShare } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Rng } from '../core/rng.ts';

/** Metres per second, and per second squared. */
const TOP_SPEED = 72;
const THRUST = 26;
/** How far it sees in m, whatever houses are in between. */
const SIGHT = 70;
/** Seconds in the air before it has to refuel, and until it is back. */
const FUEL = 70;
const REFUEL = 40;
const FIRST = 6;
/** It comes from and leaves to this far away, in m. */
const FAR = 190;

/** Watches from above, so that hiding behind houses does not help. Cannot be hit and hits nobody. */
export class Helicopter {
  x = 0;
  y = 0;
  previousX = 0;
  previousY = 0;
  angle = 0;
  previousAngle = 0;
  vx = 0;
  vy = 0;
  flying = false;
  private leaving = false;
  private clock = FIRST;
  private readonly random: Rng;

  constructor(random: Rng) {
    this.random = random;
  }

  /** `wanted` is whether the level calls for it. */
  update(wanted: boolean, target: { x: number; y: number; vx: number; vy: number }, dt: number): void {
    this.previousX = this.x;
    this.previousY = this.y;
    this.previousAngle = this.angle;
    this.clock -= dt;
    if (!this.flying) {
      if (!wanted || this.clock > 0) return;
      const from = this.random() * Math.PI * 2;
      this.x = this.previousX = target.x + Math.cos(from) * FAR * M;
      this.y = this.previousY = target.y + Math.sin(from) * FAR * M;
      this.angle = this.previousAngle = from + Math.PI;
      this.vx = this.vy = 0;
      this.flying = true;
      this.leaving = false;
      this.clock = FUEL;
      return;
    }
    if (!wanted || this.clock <= 0) this.leaving = true;
    const [dx, dy] = [target.x - this.x, target.y - this.y];
    const away = Math.hypot(dx, dy) || 1;
    if (this.leaving && away > FAR * M) {
      this.flying = false;
      this.clock = REFUEL;
      return;
    }
    // Behind and beside the car, a little ahead of it at speed.
    const pace = this.leaving ? -TOP_SPEED * M : clamp((away - 9 * M) * 1.1, 0, TOP_SPEED * M);
    const [wx, wy] = this.leaving ? [0, 0] : [target.vx, target.vy];
    const [gx, gy] = [wx + (dx / away) * pace, wy + (dy / away) * pace];
    const change = Math.hypot(gx - this.vx, gy - this.vy) || 1;
    const step = Math.min((THRUST * M * dt) / change, 1);
    this.vx += (gx - this.vx) * step;
    this.vy += (gy - this.vy) * step;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    const speed = Math.hypot(this.vx, this.vy);
    const facing = speed > 6 * M ? Math.atan2(this.vy, this.vx) : Math.atan2(dy, dx);
    this.angle += approach(0, angleDelta(this.angle, facing) * easeShare(3, dt), 2.6 * dt);
  }

  sees(x: number, y: number): boolean {
    return this.flying && !this.leaving && Math.hypot(x - this.x, y - this.y) < SIGHT * M;
  }

  ground(): void {
    this.flying = false;
    this.clock = FIRST;
  }
}
