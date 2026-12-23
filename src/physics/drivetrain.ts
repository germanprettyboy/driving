import { clamp, lerp } from '../core/math.ts';

export const GRAVITY = 9.81;
/** Share of the engine's power that arrives at the wheels. */
const EFFICIENCY = 0.87;
/** Rolling resistance on a hard road, as share of the weight. */
export const ROLLING = 0.013;
/** Air resistance in N per (m/s)²; cars that would need more than this are held back by a limiter. */
const MOST_DRAG = 0.75;
/** Revs that the clutch holds when pulling away, as share of the red line. */
const LAUNCH_REVS = 0.45;
export const IDLE_REVS = 0.12;
/** The top gear reaches a little beyond top speed. */
const TOP_GEAR = 1.05;
/** Where combustion engines push as hard as their highest power divided by speed says, as share of the red line. */
const POWER_REVS = 0.84;
/** Turning wheels and engine resist like extra mass, as share of the car: one axle, and the engine in first gear. */
const AXLE_MASS = 0.03;
const ENGINE_MASS = 0.07;
/** First gear pushes this much harder than the tyres can take. */
const SURPLUS = 1.22;
/** Spinning and heavily loaded tyres hold a little less than the best they can. */
const LAUNCH_HOLD = 0.9;
const HUNDRED = 100 / 3.6;

export interface DrivetrainNeeds {
  /** kg */
  mass: number;
  /** kW */
  power: number;
  topKmh: number;
  /** Seconds from 0 to 100 km/h in real life. */
  sprint: number;
  gears: number;
  electric: boolean;
  /** Seconds without push at each change of gear. */
  shiftTime: number;
  grip: number;
  /** Share of the weight on the driven wheels when standing, and what acceleration by 1 g adds to it. */
  drivenLoad: number;
  loadShift: number;
}

export interface Drivetrain {
  /** Speed at the red line in each gear, m/s. */
  gearSpeeds: readonly number[];
  /** Push at the wheels at full power, W. */
  power: number;
  electric: boolean;
  /** Share of the revs up to which an electric motor pushes fully; beyond, its power stays the same. */
  base: number;
  /** Air resistance, N per (m/s)². */
  drag: number;
  topSpeed: number;
  /** Grip of the driven tyres when pulling away. */
  bite: number;
}


/** Push of the engine in N with the pedal down. `speed` is that of the driven treads in m/s. */
export function enginePush({ power, electric, base, gearSpeeds }: Drivetrain, gear: number, speed: number): number {
  const top = gearSpeeds[gear];
  const revs = Math.max(Math.abs(speed) / top, electric ? 0 : LAUNCH_REVS);
  if (revs > 1) return 0;
  const torque = electric ? Math.min(1, base / Math.max(revs, base)) : 1 - 0.35 * ((revs - 0.62) / 0.6) ** 2;
  return (power * torque) / (base * top);
}

/** Extra mass in kg that one axle feels at its treads when it takes `share` of the push. */
export function turningMass({ gearSpeeds, electric }: Drivetrain, mass: number, gear: number, share: number): number {
  const engine = electric ? ENGINE_MASS / 2 : ENGINE_MASS * (gearSpeeds[0] / gearSpeeds[gear]) ** 2;
  return mass * (AXLE_MASS + share * engine);
}

/** What the engine takes away without gas, as share of its highest push in that gear. */
export function engineDrag({ power, gearSpeeds }: Drivetrain, gear: number, speed: number): number {
  const top = gearSpeeds[gear];
  return (power / top) * clamp(speed / top, -1, 1);
}

function gearSpeeds(first: number, last: number, gears: number): number[] {
  if (gears === 1) return [last];
  // Real gearboxes put their gears closer together towards the top.
  return Array.from({ length: gears }, (_, i) => first * (last / first) ** ((i / (gears - 1)) ** 0.78));
}

/** Seconds from 0 to 100 km/h if the tyres can take `launch` g. */
function sprintSeconds(train: Drivetrain, mass: number, launch: number, shiftTime: number): number {
  const step = 0.02;
  let [speed, time, gear, pause] = [0, 0, 0, 0];
  while (speed < HUNDRED && time < 40) {
    if (gear < train.gearSpeeds.length - 1 && speed > train.gearSpeeds[gear] * 0.97) {
      gear++;
      pause = shiftTime;
    }
    const turning = turningMass(train, mass, gear, 0.5) * 2;
    const push = pause > 0 ? 0 : Math.min(enginePush(train, gear, speed) / (mass + turning), launch * GRAVITY);
    speed += (push - ROLLING * GRAVITY - (train.drag * speed * speed) / mass) * step;
    pause -= step;
    time += step;
  }
  return time;
}

/** Works out gearbox, air resistance and tyres so that a car matches the figures of its data sheet. */
export function buildDrivetrain(needs: DrivetrainNeeds): Drivetrain {
  const { mass, electric, gears, shiftTime, grip } = needs;
  const power = needs.power * 1000 * EFFICIENCY;
  const topSpeed = needs.topKmh / 3.6;
  // A little less than what stops the car exactly at top speed, otherwise it would need minutes to get there.
  const drag = clamp((0.93 * (power / topSpeed - ROLLING * mass * GRAVITY)) / topSpeed ** 2, 0.2, MOST_DRAG);
  const build = (launch: number): Drivetrain => {
    const bite = launch / ((needs.drivenLoad + needs.loadShift * launch) * LAUNCH_HOLD);
    // Weak engines pull away as hard as they can, strong ones as hard as the tyres can.
    const slips = bite > grip * 0.9;
    const push = mass * (1 + AXLE_MASS * 2 + ENGINE_MASS) * GRAVITY * launch * (slips ? SURPLUS : 1);
    const last = topSpeed * TOP_GEAR;
    const first = power / (POWER_REVS * push);
    return {
      gearSpeeds: gearSpeeds(Math.min(first, last), last, electric ? 1 : gears),
      base: electric ? clamp(power / (push * last), 0.05, 1) : POWER_REVS,
      power, electric, drag, topSpeed,
      bite: Math.max(bite, grip),
    };
  };
  let [low, high] = [0.15, 2.2];
  for (let i = 0; i < 12; i++) {
    const launch = (low + high) / 2;
    if (sprintSeconds(build(launch), mass, launch, shiftTime) > needs.sprint) low = launch;
    else high = launch;
  }
  return build((low + high) / 2);
}

/** Picks the gear for a car that suddenly drives at this speed. */
export function gearFor({ gearSpeeds: tops }: Drivetrain, speed: number): number {
  const found = tops.findIndex((top) => speed < top * 0.85);
  return found < 0 ? tops.length - 1 : found;
}

/**
 * The gear an automatic gearbox would like. `eagerness` 0 drives economically, 1 uses every rev.
 * `speed` is that of the car, `tread` that of the driven wheels.
 */
export function wantedGear({ gearSpeeds: tops }: Drivetrain, gear: number, speed: number, tread: number, eagerness: number): number {
  // Spinning wheels alone are no reason: the next gear would be too high and the box would shift back and forth.
  const fastEnough = gear < tops.length - 1 && speed > tops[gear] * lerp(0.46, 0.8, eagerness);
  if (fastEnough && Math.max(tread, speed) > tops[gear] * lerp(0.55, 0.97, eagerness)) return gear + 1;
  if (gear > 0 && speed < tops[gear - 1] * lerp(0.42, 0.76, eagerness)) return gear - 1;
  return gear;
}
