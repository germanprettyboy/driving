import { PIXELS_PER_METRE } from '../core/units.ts';
import { signedArea, type Point } from './polygon.ts';
import type { TrailerSpec } from './trailer.ts';

/** Car for the player and for parked cars where a map names none. */
export const DEFAULT_CAR = 'aal';

export const DRIVES = ['RWD', 'AWD', 'FWD'] as const;
export const ENGINES = ['front', 'mid', 'rear', 'electric'] as const;

/** One line of data/cars.json: what the car is, not how it drives. */
export interface Car {
  /** Made from the name; maps use it. */
  id: string;
  number: number;
  name: string;
  group: string;
  horsepower: number;
  mass: number;
  /** Seconds from 0 to 100 km/h. */
  sprint: number;
  /** Metres from 100 km/h to a standstill, dry road and warm brakes. */
  stop: number;
  topKmh: number;
  drive: (typeof DRIVES)[number];
  engine: (typeof ENGINES)[number];
  /** In pixels, like the outline. */
  length: number;
  width: number;
  /** 1 to 10. */
  handling: number;
  /** 1 to 10, how well bodywork and cabin take a crash. */
  durability: number;
  /** Convex outline seen from the middle, x forward and y to the right; null means a box. */
  outline: Point[] | null;
  /** Where blue lights sit on the roof, in px in front of the middle; null for cars without. */
  beacon: number | null;
  /** Picture that already faces right, for vehicles that are not in assets/cars. */
  sprite?: string;
  trailer?: TrailerSpec;
  /** Doors of a bus on its right side, in px in front of the middle. */
  doors?: readonly number[];
  /** Whether light falls out of its windows at night. */
  lit?: boolean;
}

type Row = Record<string, unknown>;

const LIMITS = {
  id: [1, 999], power_hp: [1, 5000], mass_kg: [100, 12000], zero_to_100_s: [1, 60], stop_from_100_m: [20, 120], top_speed_kmh: [20, 500], length_m: [1, 20], width_m: [0.5, 4],
} as const;

export function carId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
}

/** Files name corners in metres with x to the right and y towards the tail. */
function outlineOf(value: unknown): Point[] | null | 'wrong' {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value) || value.length < 3) return 'wrong';
  const points: Point[] = [];
  for (const corner of value as unknown[]) {
    if (!Array.isArray(corner) || corner.length !== 2 || !corner.every((n) => Number.isFinite(n))) return 'wrong';
    const [right, back] = corner as [number, number];
    points.push({ x: -back * PIXELS_PER_METRE, y: right * PIXELS_PER_METRE });
  }
  const ordered = signedArea(points) < 0 ? points.reverse() : points;
  const bulges = ordered.every((a, i) => {
    const b = ordered[(i + 1) % ordered.length];
    const c = ordered[(i + 2) % ordered.length];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) >= 0;
  });
  return bulges ? ordered : 'wrong';
}

/** Checks a list of cars, such as data/cars.json, and reports every problem at once. */
export function parseCars(data: unknown, file = 'data/cars.json'): Car[] {
  if (!Array.isArray(data)) throw new Error(`${file} must be a list of cars`);
  const problems: string[] = [];
  const seen = new Set<string>();
  const cars = (data as Row[]).map((row, index): Car => {
    const name = typeof row.name === 'string' && /[a-z0-9]/i.test(row.name) ? row.name : '';
    const label = name || `entry ${index + 1}`;
    const id = carId(name);
    if (!name) problems.push(`${label} needs a name`);
    for (const key of [id, `number ${String(row.id)}`]) {
      if (seen.has(key)) problems.push(`${label}: ${key} is used twice`);
      seen.add(key);
    }
    for (const [key, [min, max]] of Object.entries(LIMITS)) {
      const value = row[key];
      if (typeof value !== 'number' || !(value >= min && value <= max)) problems.push(`${label}.${key} must be between ${min} and ${max}`);
    }
    if (typeof row.class !== 'string') problems.push(`${label}.class is missing`);
    if (!DRIVES.includes(row.drive as Car['drive'])) problems.push(`${label}.drive must be one of ${DRIVES.join(', ')}`);
    if (!ENGINES.includes(row.engine as Car['engine'])) problems.push(`${label}.engine must be one of ${ENGINES.join(', ')}`);
    const [handling, durability] = ['handling', 'durability'].map((key) => {
      const value = (row.game as Row | undefined)?.[key];
      if (typeof value !== 'number' || !(value >= 1 && value <= 10)) problems.push(`${label}.game.${key} must be between 1 and 10`);
      return value as number;
    });
    const outline = outlineOf(row.hitbox_m);
    if (outline === 'wrong') problems.push(`${label}.hitbox_m must be a convex list of [x, y]`);
    return {
      id,
      number: row.id as number,
      name,
      group: row.class as string,
      horsepower: row.power_hp as number,
      mass: row.mass_kg as number,
      sprint: row.zero_to_100_s as number,
      stop: row.stop_from_100_m as number,
      topKmh: row.top_speed_kmh as number,
      drive: row.drive as Car['drive'],
      engine: row.engine as Car['engine'],
      length: (row.length_m as number) * PIXELS_PER_METRE,
      width: (row.width_m as number) * PIXELS_PER_METRE,
      handling,
      durability,
      outline: outline === 'wrong' ? null : outline,
      beacon: typeof row.beacon_m === 'number' ? row.beacon_m * PIXELS_PER_METRE : null,
    };
  });
  if (problems.length > 0) throw new Error(`${file} has problems:\n- ${problems.join('\n- ')}`);
  return cars;
}
