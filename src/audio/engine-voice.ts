import { clamp, lerp } from '../core/math.ts';
import type { Vehicle } from '../physics/vehicle.ts';

/** Revolutions per second at the red line. More cylinders are smaller and turn faster. */
const RED_LINE: Record<number, number> = { 4: 115, 6: 120, 8: 118, 12: 142 };

/** What the engine sounds like at one moment. */
export interface EngineVoice {
  /** Ignitions per second, the note one hears. */
  pitch: number;
  /** Share of uneven firing, the burble of large engines. */
  burble: number;
  /** Upper end of the tone in Hz; an open throttle lets more through. */
  tone: number;
  volume: number;
  /** Air rushing into the engine. */
  breath: number;
  electric: boolean;
}

export function engineVoice({ spec, revs, throttle, shifting, gear, damage }: Vehicle): EngineVoice {
  const load = shifting > 0 ? 0 : throttle;
  if (damage.wear.power === 0) return { pitch: 40, burble: 0, tone: 200, volume: 0, breath: 0, electric: spec.cylinders === 0 };
  if (spec.cylinders === 0) {
    return {
      pitch: 90 + revs * 1500, burble: 0, tone: 900 + revs * 4200,
      volume: clamp(revs * 6, 0, 1) * (0.05 + load * 0.13), breath: 0, electric: true,
    };
  }
  const pitch = Math.max(revs, 0.1) * RED_LINE[spec.cylinders] * (spec.cylinders / 2);
  return {
    pitch,
    burble: spec.cylinders === 8 ? 0.95 : spec.cylinders === 12 ? 0.35 : 0.6,
    tone: 240 + pitch * lerp(1.6, 5, load) + revs * 900 * load,
    volume: lerp(0.1, 0.17, revs) + load * lerp(0.1, 0.24, revs),
    breath: load * revs ** 1.5 * (gear >= 0 ? 1 : 0.5),
    electric: false,
  };
}
