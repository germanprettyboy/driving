const SAMPLES = 240;

export interface FrameSummary {
  fps: number;
  /** Frame rate of the slowest one percent of frames. */
  low: number;
  /** Milliseconds of our own work per frame. */
  simulation: number;
  drawing: number;
}

/** Remembers the last few seconds of frame times. */
export class FrameStats {
  private readonly frames = new Float32Array(SAMPLES);
  private count = 0;
  private simulation = 0;
  private drawing = 0;

  add(frameSeconds: number, simulationMs: number, drawingMs: number): void {
    if (frameSeconds > 0) this.frames[this.count++ % SAMPLES] = frameSeconds;
    this.simulation += (simulationMs - this.simulation) * 0.05;
    this.drawing += (drawingMs - this.drawing) * 0.05;
  }

  summary(): FrameSummary {
    const known = [...this.frames.slice(0, Math.min(this.count, SAMPLES))].sort((a, b) => b - a);
    const worst = known.slice(0, Math.max(1, Math.round(known.length / 100)));
    const mean = (list: number[]): number => list.reduce((sum, value) => sum + value, 0) / Math.max(list.length, 1);
    return {
      fps: 1 / (mean(known) || 1),
      low: 1 / (mean(worst) || 1),
      simulation: this.simulation,
      drawing: this.drawing,
    };
  }
}
