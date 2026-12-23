import { parseCars, type Car } from '../physics/cars.ts';
import { MOST_STARS } from './wanted.ts';

/** How the police act at one wanted level. Speeds in m/s, times in seconds. */
export interface LevelRules {
  /** Cars that hunt at the same time, road blocks not counted. */
  units: number;
  /** Share of each kind of car among them. */
  mix: Readonly<Record<string, number>>;
  /** Seconds between two arrivals. */
  arrival: number;
  /** Delay until drivers react to what the player does. */
  reaction: number;
  /** Skill of the drivers, from 0 to 1: the least and the best. */
  skill: readonly [number, number];
  /** Highest speed on the way. */
  pace: number;
  /** How much faster than the player they drive into them. */
  closing: number;
  /** Speed at which they ram a car that stands. */
  charge: number;
  /** Cars that take turns at ramming a player who stands. 0: they stop and surround, but do not hit on purpose. */
  rammers: number;
  /** Seconds between two attempts to turn the player's car around from behind, 0 for none. */
  pit: number;
  /** Seconds surrounded and unable to leave until the player is captured. */
  capture: number;
  /** Meet the player head-on instead of just standing in the way. */
  headOn: boolean;
  /** Seconds between two road blocks, 0 for none; and whether spikes lie in front of them. */
  roadBlocks: number;
  spikes: boolean;
  helicopter: boolean;
  /** Seconds out of sight that cost a star. */
  patience: number;
}

export interface PoliceRules {
  cars: readonly Car[];
  /** Cars on patrol while nobody is wanted. */
  patrols: number;
  /** First entry is level 1. */
  levels: readonly LevelRules[];
}

const LIMITS = {
  units: [1, 16], arrival: [0.2, 60], reaction: [0, 1], pace: [10, 120], closing: [0, 60], charge: [3, 60], rammers: [0, 6], pit: [0, 60], capture: [1, 60],
  roadBlocks: [0, 300], patience: [3, 120],
} as const;

/** Checks data/police.json and reports every problem at once. */
export function parsePolice(data: unknown): PoliceRules {
  const problems: string[] = [];
  const source = (data ?? {}) as { cars?: unknown; patrols?: unknown; levels?: unknown };
  const cars = parseCars(source.cars, 'data/police.json, "cars",');
  const known = new Set(cars.map(({ id }) => id));
  const levels = Array.isArray(source.levels) ? (source.levels as Record<string, unknown>[]) : [];
  if (levels.length !== MOST_STARS) problems.push(`"levels" must have ${MOST_STARS} entries`);
  if (typeof source.patrols !== 'number' || !(source.patrols >= 0 && source.patrols <= 8)) problems.push('"patrols" must be between 0 and 8');
  levels.forEach((level, i) => {
    for (const [key, [min, max]] of Object.entries(LIMITS)) {
      const value = level[key];
      if (typeof value !== 'number' || !(value >= min && value <= max)) problems.push(`level ${i + 1}: ${key} must be between ${min} and ${max}`);
    }
    for (const key of ['headOn', 'spikes', 'helicopter']) if (typeof level[key] !== 'boolean') problems.push(`level ${i + 1}: ${key} must be true or false`);
    const skill = level.skill as unknown[] | undefined;
    if (!Array.isArray(skill) || skill.length !== 2 || !skill.every((n) => typeof n === 'number' && n >= 0 && n <= 1)) problems.push(`level ${i + 1}: skill must be two numbers between 0 and 1`);
    const mix = Object.entries((level.mix ?? {}) as Record<string, unknown>);
    if (mix.length === 0) problems.push(`level ${i + 1}: mix is empty`);
    for (const [id, share] of mix) {
      if (!known.has(id)) problems.push(`level ${i + 1}: unknown car "${id}"`);
      if (typeof share !== 'number' || share <= 0) problems.push(`level ${i + 1}: the share of "${id}" must be above 0`);
    }
  });
  if (problems.length > 0) throw new Error(`data/police.json has problems:\n- ${problems.join('\n- ')}`);
  return { cars, patrols: source.patrols as number, levels: levels as unknown as LevelRules[] };
}
