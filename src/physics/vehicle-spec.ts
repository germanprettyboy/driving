import type { Drivetrain } from './drivetrain.ts';
import type { Point } from './polygon.ts';
import type { TrailerSpec } from './trailer.ts';

/** How one car looks and drives. Real units: metres, seconds, kilograms, degrees. */
export interface VehicleSpec {
  id: string;
  name: string;
  sprite: string;
  /** In pixels, like the outline. */
  length: number;
  width: number;
  /** Convex outline seen from the middle, x forward and y to the right; null means a box. */
  outline: readonly Point[] | null;
  /** Share of the push that goes to the front wheels. */
  frontDrive: number;
  /** For the sound; 0 is electric. */
  cylinders: number;
  /** 1 to 10, how well bodywork and cabin take a crash. */
  durability: number;
  /** Whether the engine sits behind the seats, where a frontal crash does not reach it. */
  engineBehind: boolean;
  /** Where blue lights sit on the roof, in px in front of the middle; null for cars without. */
  beacon: number | null;
  /** What it pulls, null for most. */
  trailer: TrailerSpec | null;
  /** Doors on the right side, in px in front of the middle, and whether light falls out of its windows at night. */
  doors: readonly number[];
  lit: boolean;
  drivetrain: Drivetrain;

  mass: number;
  power: number;
  topKmh: number;
  sprint: number;
  stop: number;
  gears: number;

  force: number;
  grip: number;
  rearGrip: number;
  slideGrip: number;
  slipAngle: number;
  frontWeight: number;
  height: number;
  braking: number;
  frontBraking: number;
  engineBraking: number;
  shiftTime: number;
  steerLock: number;
  steerSpeed: number;
  counterSteer: number;
  tractionControl: number;
  stability: number;
}

/** Values from the data sheet of a car, and values that all cars share before their type changes them. */
export type CarKey = 'mass' | 'power' | 'topKmh' | 'sprint' | 'stop' | 'gears';
export type SharedKey = 'force' | 'grip' | 'rearGrip' | 'slideGrip' | 'slipAngle' | 'frontWeight' | 'height' | 'braking' | 'frontBraking'
  | 'engineBraking' | 'shiftTime' | 'steerLock' | 'steerSpeed' | 'counterSteer' | 'tractionControl' | 'stability';
export type TuningKey = CarKey | SharedKey;

export interface TuningField<Key extends TuningKey = TuningKey> {
  key: Key;
  label: string;
  help: string;
  min: number;
  max: number;
  step: number;
}

export const SHARED_FIELDS: readonly TuningField<SharedKey>[] = [
  { key: 'force', label: 'Force', help: '1 is real life; more pulls, brakes and turns harder', min: 1, max: 4, step: 0.05 },
  { key: 'grip', label: 'Grip', help: 'tyres on dry asphalt, 1 holds the weight of the car', min: 0.4, max: 2, step: 0.01 },
  { key: 'rearGrip', label: 'Rear grip', help: 'against the front; lower makes the tail come out', min: 0.8, max: 1.4, step: 0.01 },
  { key: 'slideGrip', label: 'Sliding grip', help: 'share of grip left while sliding', min: 0.4, max: 1, step: 0.01 },
  { key: 'slipAngle', label: 'Slip angle', help: 'degrees at which tyres hold best; less is sharper', min: 3, max: 16, step: 0.5 },
  { key: 'frontWeight', label: 'Weight in front', help: 'share on the front wheels', min: 0.3, max: 0.7, step: 0.01 },
  { key: 'height', label: 'Centre height', help: 'm; higher shifts more weight', min: 0.2, max: 1, step: 0.01 },
  { key: 'braking', label: 'Brakes', help: '1 stops every car as its data sheet says', min: 0.3, max: 2, step: 0.05 },
  { key: 'frontBraking', label: 'Brakes in front', help: 'share of the front wheels', min: 0.3, max: 0.9, step: 0.01 },
  { key: 'engineBraking', label: 'Engine braking', help: 'slowdown without gas', min: 0, max: 1, step: 0.02 },
  { key: 'shiftTime', label: 'Gear change', help: 'seconds without push', min: 0, max: 0.6, step: 0.01 },
  { key: 'steerLock', label: 'Steering lock', help: 'degrees, decides the turning circle', min: 15, max: 60, step: 1 },
  { key: 'steerSpeed', label: 'Steering speed', help: 'how fast wheels follow the key', min: 1, max: 15, step: 0.25 },
  { key: 'counterSteer', label: 'Counter-steering', help: 'help in a slide, 0 to 1', min: 0, max: 1, step: 0.05 },
  { key: 'tractionControl', label: 'Traction control', help: '0 lets the wheels spin', min: 0, max: 1, step: 0.05 },
  { key: 'stability', label: 'Stability control', help: '0 lets the car spin', min: 0, max: 1, step: 0.05 },
];

const CAR_FIELDS: readonly TuningField<CarKey>[] = [
  { key: 'power', label: 'Power', help: 'kW', min: 1, max: 3700, step: 5 },
  { key: 'sprint', label: '0-100 km/h', help: 'seconds in real life', min: 1.5, max: 60, step: 0.1 },
  { key: 'stop', label: '100-0 km/h', help: 'metres in real life', min: 20, max: 120, step: 0.5 },
  { key: 'topKmh', label: 'Top speed', help: 'km/h', min: 20, max: 500, step: 5 },
  { key: 'gears', label: 'Gears', help: '', min: 1, max: 9, step: 1 },
  { key: 'mass', label: 'Mass', help: 'kg', min: 100, max: 12000, step: 50 },
];

/** Drives the data check, the limits of derived values and the sliders in the tuning panel. */
export const TUNING_FIELDS: readonly TuningField[] = [...CAR_FIELDS, ...SHARED_FIELDS];
