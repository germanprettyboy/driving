import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { onOtherLevel, type Body } from '../physics/body.ts';
import type { Physics } from '../physics/solver.ts';
import type { Vehicle } from '../physics/vehicle.ts';
import { Senses } from './senses.ts';

/** Room in m that a car needs in front or behind to get going. */
const WAY_OUT = 2.6;
/** Directions in which a car leaves, as angles beside its nose or its tail. */
export const LEAVE = [0, 0.4, -0.4];
/** Middle of a police car to the middle of the player's car, in m. */
const BESIDE = 9;
/** Below the first speed in m/s the player counts as stuck, above the second one as getting away. */
const STUCK = 1.8;
const MOVING = 4.5;
/** How much faster hope returns than it goes. */
const RELIEF = 1.6;

/** Watches whether the police have the player surrounded, and for how long. */
export class Capture {
  /** Seconds for which the player has been unable to leave. */
  seconds = 0;
  /** Whether the ways out are blocked right now. */
  closed = false;
  private readonly senses: Senses;
  private step = 0;

  constructor(physics: Physics) {
    this.senses = new Senses(physics);
  }

  clear(): void {
    this.seconds = 0;
    this.closed = false;
  }

  /** `police` are the bodies of cars that are still in action. */
  update({ body, damage }: Vehicle, police: readonly Body[], dt: number): void {
    if (this.step++ % 6 === 0) {
      const beside = police.some((other) => !onOtherLevel(body, other) && Math.hypot(other.x - body.x, other.y - body.y) < BESIDE * M);
      this.closed = beside && (damage.wear.power === 0 || this.isBlocked(body));
    }
    const speed = Math.hypot(body.vx, body.vy) / M;
    if (this.closed && speed < STUCK) this.seconds += dt;
    else if (!this.closed || speed > MOVING) this.seconds = Math.max(this.seconds - dt * RELIEF, 0);
  }

  /** A car leaves forwards or backwards, never sideways, so only its two ends count. Walls block as well as police cars. */
  private isBlocked(body: Body): boolean {
    const { senses } = this;
    senses.look(body, body.halfLength + (WAY_OUT + 1) * M, null);
    return [0, Math.PI].every((end) => LEAVE.every((lean) => senses.room(body.angle + end + lean, WAY_OUT * M) < WAY_OUT * M));
  }
}
