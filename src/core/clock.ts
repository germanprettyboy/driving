/** Longest real time one frame may feed into the simulation. Prevents a spiral after a stall. */
const MAX_FRAME = 0.1;

/** Turns uneven frame times into whole simulation steps plus a remainder for interpolation. */
export class FixedClock {
  private pending = 0;
  private readonly step: number;

  constructor(step: number) {
    this.step = step;
  }

  /** Returns how many steps to simulate for this frame. */
  advance(frameSeconds: number): number {
    this.pending += Math.min(Math.max(frameSeconds, 0), MAX_FRAME);
    // The tiny allowance stops rounding noise from alternating between 0 and 2 steps at 60 Hz.
    const steps = Math.floor(this.pending / this.step + 1e-4);
    this.pending = Math.max(0, this.pending - steps * this.step);
    return steps;
  }

  /** How far the picture sits between the last two steps, 0 to 1. */
  get blend(): number {
    return Math.min(this.pending / this.step, 1);
  }

  reset(): void {
    this.pending = 0;
  }
}
