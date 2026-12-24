import { clamp } from '../core/math.ts';

/**
 * Sudden change of speed in m/s that kills, by direction. The driver sits on the left behind a belt and an engine bay:
 * a hit from the front is survived best, one into the driver's door worst.
 */
const FROM_FRONT = 30;
const FROM_BEHIND = 36;
const FROM_LEFT = 18;
const FROM_RIGHT = 24;
/** Up to this share of the deadly change nothing happens at all, about 28 km/h against a wall. */
const HARMLESS = 0.3;
/** Injuries grow faster than the change of speed. */
const GROWTH = 1.5;
/** Metres that the door may come in before it reaches the driver, and metres after which nobody survives. */
const ROOM = 0.3;
const NO_ROOM = 0.62;
/** Hits within this many seconds are one crash for the body. */
const ONE_CRASH = 0.15;
/** Seconds of quiet before pain fades, health won back per second, and the share of an injury that stays until the next start. */
const REST = 8;
const RECOVERY = 1.2;
const LASTING = 0.4;

export const FULL_HEALTH = 100;

/** The person at the wheel. */
export class Driver {
  health = FULL_HEALTH;
  /** Rest brings health back up to here only. */
  ceiling = FULL_HEALTH;
  /** Nothing hurts while this is on, and `World` keeps the car whole. */
  invincible = false;
  private sinceHurt = Infinity;
  private crash = { forward: 0, side: 0, age: Infinity, harm: 0 };

  get dead(): boolean {
    return this.health <= 0;
  }

  /**
   * A sudden change of speed in m/s, seen from the car: forward and to the right. `protection` is 1 for an average car,
   * `intrusion` how many metres the bodywork came in at the seat. Returns the health it cost.
   */
  jolt(forward: number, side: number, protection: number, intrusion: number): number {
    if (this.dead || this.invincible) return 0;
    const { crash } = this;
    if (crash.age > ONE_CRASH) Object.assign(crash, { forward: 0, side: 0, age: 0, harm: 0 });
    crash.forward += forward;
    crash.side += side;
    const harm = injury(crash.forward, crash.side, protection, intrusion);
    const added = Math.min(harm - crash.harm, this.health);
    if (added < 0.5) return 0;
    crash.harm = harm;
    this.health -= added;
    this.ceiling = Math.max(this.ceiling - added * LASTING, this.health);
    this.sinceHurt = 0;
    return added;
  }

  update(dt: number): void {
    this.crash.age += dt;
    this.sinceHurt += dt;
    if (!this.dead && this.sinceHurt > REST) this.health = Math.max(this.health, Math.min(this.health + RECOVERY * dt, this.ceiling));
  }

  heal(): void {
    this.health = this.ceiling = FULL_HEALTH;
    this.sinceHurt = this.crash.age = Infinity;
  }
}

/** Health that one crash costs, 0 to 100 and beyond. */
export function injury(forward: number, side: number, protection: number, intrusion: number): number {
  const share = Math.hypot(forward / (forward < 0 ? FROM_FRONT : FROM_BEHIND), side / (side > 0 ? FROM_LEFT : FROM_RIGHT)) / protection;
  const shaken = Math.max((share - HARMLESS) / (1 - HARMLESS), 0) ** GROWTH;
  const crushed = clamp((intrusion - ROOM) / (NO_ROOM - ROOM), 0, 1);
  return (shaken + crushed) * FULL_HEALTH;
}
