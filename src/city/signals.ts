import { noise } from './canvas.ts';

export type Light = 'red' | 'amber' | 'green' | 'yellow';

/** Seconds of green for the main street and for the one that crosses it, and of the pause in between: yellow, then red for all. */
const GREEN = [24, 15] as const;
const YELLOW = 3;
const CLEAR = 2.5;
/** Red and yellow together, just before green. */
const READY = 1;
const ROUND = GREEN[0] + GREEN[1] + (YELLOW + CLEAR) * 2;

/** What the lights of a junction show. All of `group` share one clock, `phase` says which of the two streets one comes along. */
export function lightAt(group: number, phase: number, time: number): Light {
  const start = phase === 0 ? 0 : GREEN[0] + YELLOW + CLEAR;
  const at = (((time + noise(group, 31) * ROUND - start) % ROUND) + ROUND) % ROUND;
  if (at < GREEN[phase === 0 ? 0 : 1]) return 'green';
  if (at < GREEN[phase === 0 ? 0 : 1] + YELLOW) return 'yellow';
  return at > ROUND - READY ? 'amber' : 'red';
}
