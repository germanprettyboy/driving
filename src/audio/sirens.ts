import { clamp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { World } from '../sim/world.ts';

/** Sirens that sound at the same time; more of them only make noise. */
export const SIREN_VOICES = 3;
/** Two tones a fourth apart, 0.75 s each, as the German standard for such horns asks. */
const LOW = 440;
const HIGH = 587;
const TONE_SECONDS = 0.75;
/** Heard up to this many m. */
const EARSHOT = 190;
const SPEED_OF_SOUND = 343;

export interface SirenVoice {
  /** In Hz. */
  pitch: number;
  volume: number;
  /** -1 left to 1 right. */
  side: number;
  /** Upper end of the tone in Hz; distance swallows the sharp part. */
  tone: number;
}

/** What the sirens around the player sound like right now, the nearest first. */
export function sirenVoices({ vehicles, player, time }: World): SirenVoice[] {
  const { body } = player;
  return vehicles
    .filter(({ alarm }) => alarm)
    .map((vehicle) => ({ vehicle, away: Math.hypot(vehicle.body.x - body.x, vehicle.body.y - body.y) / M }))
    .filter(({ away }) => away < EARSHOT)
    .sort((a, b) => a.away - b.away)
    .slice(0, SIREN_VOICES)
    .map(({ vehicle: { body: other }, away }) => {
      const [dx, dy] = [(other.x - body.x) / M, (other.y - body.y) / M];
      // Higher while it comes closer, lower once it is past.
      const closing = -((other.vx - body.vx) * dx + (other.vy - body.vy) * dy) / Math.max(away, 1) / M;
      const second = Math.floor((time + other.id * 0.31) / TONE_SECONDS) % 2 === 1;
      const near = 1 - away / EARSHOT;
      return {
        pitch: ((second ? HIGH : LOW) * (1 + ((other.id * 7) % 5) * 0.004)) / (1 - clamp(closing / SPEED_OF_SOUND, -0.3, 0.3)),
        volume: near ** 2 * 0.11,
        side: clamp(dx / 40, -0.85, 0.85),
        tone: 700 + near ** 2 * 3600,
      };
    });
}

/** Volume of the helicopter, 0 to 1. */
export function rotorVolume({ police, player: { body } }: World): number {
  if (!police?.helicopter.flying) return 0;
  const { x, y } = police.helicopter;
  return clamp(1 - Math.hypot(x - body.x, y - body.y) / M / 180, 0, 1) ** 2;
}
