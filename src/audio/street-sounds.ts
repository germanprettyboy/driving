import { clamp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { World } from '../sim/world.ts';

/** Trams, trains and other people's cars are heard up to this many m. */
const TRAM_EARSHOT = 95;
const TRAIN_EARSHOT = 170;
const CAR_EARSHOT = 38;
/** Metres between the gaps in the rails that give the beat of a train. */
const RAIL = 24;

export interface TramVoice {
  /** Hum of the motors: Hz and volume. */
  hum: number;
  volume: number;
  /** Squeal of the wheels in bends. */
  squeal: number;
  side: number;
}

/** The nearest tram, or silence. */
export function tramVoice({ trams, player: { body } }: World): TramVoice | null {
  let best: TramVoice | null = null;
  for (const { x, y, speed, squeal } of trams?.trams ?? []) {
    const near = 1 - Math.hypot(x - body.x, y - body.y) / M / TRAM_EARSHOT;
    if (near <= 0 || (best && best.volume > near * near)) continue;
    const loud = near * near;
    best = { hum: 62 + speed * 21, volume: loud * clamp(speed / 6, 0.12, 1) * 0.2, squeal: loud * squeal * 0.16, side: clamp((x - body.x) / M / 40, -0.85, 0.85) };
  }
  return best;
}

export interface TrainVoice {
  /** Roar of the wheels and how bright it is, 0 to 1. */
  volume: number;
  pace: number;
  /** Beats of the wheels per second. */
  beat: number;
  side: number;
}

/** The loudest train, or silence. What counts is its nearest car: a long train takes a while to pass. */
export function trainVoice({ trains, player: { body } }: World): TrainVoice | null {
  let best: TrainVoice | null = null;
  for (const train of trains?.trains ?? []) {
    if (train.speed < 0.5) continue;
    const near = 1 - Math.max(train.distance(body.x, body.y), 0) / TRAIN_EARSHOT;
    const pace = clamp(train.speed / 40, 0, 1);
    const volume = near > 0 ? near ** 2.4 * (0.12 + 0.88 * Math.sqrt(pace)) * 0.5 : 0;
    if (volume <= (best?.volume ?? 0)) continue;
    best = { volume, pace, beat: clamp(train.speed / RAIL, 0.2, 3.5), side: clamp((train.x - body.x) / M / 60, -0.85, 0.85) };
  }
  return best;
}

/** Murmur of the cars around: volume, and how fast they go in m/s. */
export function murmur({ traffic, player: { body } }: World): { volume: number; speed: number } {
  let [volume, speed] = [0, 0];
  for (const { vehicle: { body: other } } of traffic?.motorists ?? []) {
    const near = 1 - Math.hypot(other.x - body.x, other.y - body.y) / M / CAR_EARSHOT;
    if (near <= 0) continue;
    const pace = Math.hypot(other.vx, other.vy) / M;
    const loud = near * near * (0.25 + clamp(pace / 20, 0, 1));
    volume += loud;
    speed += pace * loud;
  }
  return { volume: clamp(volume * 0.09, 0, 0.16), speed: volume > 0 ? speed / volume : 0 };
}

/** How loud and from which side something at a place is, `null` if it is too far away. */
export function heardAt({ player: { body } }: World, x: number, y: number, metres: number): { near: number; side: number } | null {
  const near = 1 - Math.hypot(x - body.x, y - body.y) / M / metres;
  return near > 0 ? { near: near * near, side: clamp((x - body.x) / M / 40, -0.85, 0.85) } : null;
}
