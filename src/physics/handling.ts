import { clamp } from '../core/math.ts';
import { PIXELS_PER_METRE } from '../core/units.ts';
import { DRIVES, ENGINES, type Car } from './cars.ts';
import { buildDrivetrain } from './drivetrain.ts';
import { SHARED_FIELDS, TUNING_FIELDS, type CarKey, type SharedKey, type TuningField, type TuningKey, type VehicleSpec } from './vehicle-spec.ts';

type Factors = Partial<Record<SharedKey, number>>;

/** Contents of data/vehicles.json: everything the data sheets do not tell. */
export interface Handling {
  /** Values of a car with average handling, rear-wheel drive and the engine in front. */
  all: Record<SharedKey, number>;
  /** Share added for each point of handling above average. */
  perHandlingPoint: Factors;
  /** Factors by driven wheels and by place of the engine. */
  drive: Record<Car['drive'], Factors>;
  engine: Record<Car['engine'], Factors>;
  /** Values set by hand for a single car. */
  cars: Record<string, Partial<Record<TuningKey, number>>>;
}

const AVERAGE_HANDLING = 5;
const KILOWATTS_PER_HORSEPOWER = 0.7355;
/** Distance between the axles as share of the length. */
export const WHEELBASE = 0.59;
const FRONT_DRIVE: Record<Car['drive'], number> = { RWD: 0, AWD: 0.4, FWD: 1 };
const FIELDS = new Map<string, TuningField>(TUNING_FIELDS.map((field) => [field.key, field]));
const SHARED = new Set<string>(SHARED_FIELDS.map(({ key }) => key));

/** Checks data/vehicles.json and reports every problem at once. */
export function parseHandling(data: unknown): Handling {
  const problems: string[] = [];
  const part = (parent: unknown, key: string, path: string): Record<string, unknown> => {
    const value = (parent as Record<string, unknown> | null)?.[key];
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
    problems.push(`${path} is missing`);
    return {};
  };
  const checkValue = (key: string, value: unknown, path: string): void => {
    const field = FIELDS.get(key);
    if (!field) problems.push(`${path} is not a known value`);
    else if (typeof value !== 'number' || !(value >= field.min && value <= field.max)) {
      problems.push(`${path} must be a number between ${field.min} and ${field.max}`);
    }
  };
  const checkFactors = (factors: Record<string, unknown>, path: string, min: number, max: number): void => {
    for (const [key, value] of Object.entries(factors)) {
      if (!SHARED.has(key)) problems.push(`${path}.${key} is not a known value`);
      else if (typeof value !== 'number' || !(value >= min && value <= max)) problems.push(`${path}.${key} must be between ${min} and ${max}`);
    }
  };

  const all = part(data, 'all', 'all');
  for (const { key } of SHARED_FIELDS) checkValue(key, all[key], `all.${key}`);
  checkFactors(part(data, 'perHandlingPoint', 'perHandlingPoint'), 'perHandlingPoint', -0.1, 0.1);
  const drive = part(data, 'drive', 'drive');
  for (const key of DRIVES) checkFactors(part(drive, key, `drive.${key}`), `drive.${key}`, 0.25, 4);
  const engine = part(data, 'engine', 'engine');
  for (const key of ENGINES) checkFactors(part(engine, key, `engine.${key}`), `engine.${key}`, 0.25, 4);
  const cars = part(data, 'cars', 'cars');
  for (const id of Object.keys(cars)) {
    for (const [key, value] of Object.entries(part(cars, id, `cars.${id}`))) checkValue(key, value, `cars.${id}.${key}`);
  }
  if (problems.length > 0) throw new Error(`data/vehicles.json has problems:\n- ${problems.join('\n- ')}`);
  return data as Handling;
}

function byPower(horsepower: number, steps: readonly [limit: number, value: number][], most: number): number {
  return steps.find(([limit]) => horsepower < limit)?.[1] ?? most;
}

function fromSheet(car: Car): Record<CarKey, number> {
  return {
    mass: car.mass,
    power: Number((car.horsepower * KILOWATTS_PER_HORSEPOWER).toPrecision(4)),
    topKmh: car.topKmh,
    sprint: car.sprint,
    stop: car.stop,
    gears: car.engine === 'electric' ? 1 : byPower(car.horsepower, [[220, 5], [560, 6]], 7),
  };
}

export function spriteOf({ sprite, number }: Pick<Car, 'sprite' | 'number'>): string {
  return sprite ?? `cars/car_${String(number).padStart(3, '0')}`;
}

/** Works out how a car drives. Values that were set by hand win. */
export function specOf(car: Car, handling: Handling): VehicleSpec {
  const own = handling.cars[car.id] ?? {};
  const points = car.handling - AVERAGE_HANDLING;
  const shared = Object.fromEntries(SHARED_FIELDS.map(({ key, min, max }) => {
    const rated = 1 + (handling.perHandlingPoint[key] ?? 0) * points;
    const built = (handling.drive[car.drive][key] ?? 1) * (handling.engine[car.engine][key] ?? 1);
    return [key, clamp(Number((handling.all[key] * rated * built).toPrecision(4)), min, max)];
  })) as Record<SharedKey, number>;
  const values = { ...fromSheet(car), ...shared, ...own };
  const electric = car.engine === 'electric';
  const frontDrive = FRONT_DRIVE[car.drive];
  // Pulling away moves weight to the back: good for driven rear wheels, bad for driven front wheels.
  const lever = values.height / ((car.length / PIXELS_PER_METRE) * WHEELBASE);
  const [drivenLoad, loadShift] = { RWD: [1 - values.frontWeight, lever], AWD: [0.93, 0], FWD: [values.frontWeight, -lever] }[car.drive];
  return {
    id: car.id,
    name: car.name,
    sprite: spriteOf(car),
    length: car.length,
    width: car.width,
    outline: car.outline,
    frontDrive,
    cylinders: electric ? 0 : byPower(car.horsepower, [[260, 4], [430, 6], [820, 8]], 12),
    durability: car.durability,
    beacon: car.beacon,
    trailer: car.trailer ?? null,
    doors: car.doors ?? [],
    lit: car.lit ?? false,
    engineBehind: electric ? car.drive !== 'FWD' : car.engine !== 'front',
    drivetrain: buildDrivetrain({ ...values, electric, drivenLoad, loadShift }),
    ...values,
  };
}
