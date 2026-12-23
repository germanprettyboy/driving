/** Points at which each star is reached. */
export const STARS = [10, 30, 65, 110, 170] as const;
export const MOST_STARS = STARS.length;
/** Nobody collects more, otherwise a star would never go out again. */
const MOST_POINTS = 200;

/** How much the police want the player, from 0 to 5 stars. */
export class Wanted {
  points = 0;
  level = 0;
  /** Seconds since anybody saw the player. */
  unseen = 0;

  /** Adds a crime. Returns whether it brought another star. */
  add(points: number): boolean {
    this.points = Math.min(this.points + points, MOST_POINTS);
    const level = STARS.filter((limit) => this.points >= limit).length;
    if (level <= this.level) return false;
    this.level = level;
    return true;
  }

  /** Moves to another star by hand, with just the points that it takes. */
  set(level: number): void {
    this.level = Math.min(Math.max(level, 0), MOST_STARS);
    this.points = this.level === 0 ? 0 : STARS[this.level - 1];
    this.unseen = 0;
  }

  /** `patience` is how many seconds out of sight cost one star. */
  update(seen: boolean, patience: number, dt: number): void {
    if (this.level === 0) return;
    if (seen) {
      this.unseen = 0;
      return;
    }
    this.unseen += dt;
    if (this.unseen < patience) return;
    this.set(this.level - 1);
  }

  clear(): void {
    this.set(0);
  }
}
