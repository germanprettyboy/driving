import { approach, clamp, easeShare, lerp, smoothstep } from '../core/math.ts';
import { PIXELS_PER_METRE } from '../core/units.ts';
import { createBody, type Body } from './body.ts';
import { createDamage, type Damage } from './damage.ts';
import { engineDrag, enginePush, gearFor, GRAVITY, IDLE_REVS, ROLLING, turningMass, wantedGear } from './drivetrain.ts';
import { WHEELBASE } from './handling.ts';
import type { Point } from './polygon.ts';
import { slipFor, touch, type Contact } from './tyre.ts';
import type { VehicleSpec } from './vehicle-spec.ts';

export interface DriveInput {
  /** -1 left to 1 right. */
  steer: number;
  throttle: number;
  /** Brakes first, then reverses. */
  brake: number;
  handbrake: boolean;
}

export const NO_INPUT: Readonly<DriveInput> = { steer: 0, throttle: 0, brake: 0, handbrake: false };

/** How the ground under an axle changes driving. */
export interface GroundFeel {
  /** 1 is dry asphalt. */
  grip: number;
  /** Resistance of soft ground as share of the weight; it grows with speed. */
  soft: number;
}

export interface Ground {
  front: GroundFeel;
  rear: GroundFeel;
  /** Metres that it rises per metre to the right and downwards on the map. Level without. */
  slope?: Readonly<Point>;
}

export interface Axle {
  /** Speed of the treads in m/s; equal to the speed of the car while the wheels roll. */
  tread: number;
  /** How strongly the tyres smear, 0 to 1. For marks, smoke and sound. */
  skid: number;
}

export interface Vehicle {
  body: Body;
  spec: VehicleSpec;
  /** The part behind a joint, see `trailer.ts`. */
  trailer: Body | null;
  /** How far the doors of a bus are open, 0 to 1. */
  doors: number;
  damage: Damage;
  driven: boolean;
  /** Blue lights and siren are on. */
  alarm: boolean;
  /** Indicators: -1 left, 1 right, 2 both. */
  signal: -1 | 0 | 1 | 2;
  /** Which of several colours the car is painted in, 0 for the one in its picture. */
  paint: number;
  steer: number;
  /** Pedals follow the keys with the speed of a foot. */
  throttle: number;
  brake: number;
  /** -1 is reverse, 0 the first gear. */
  gear: number;
  /** Counts gear changes, so that sound and picture notice them. */
  shifts: number;
  /** Seconds until the next gear takes hold. */
  shifting: number;
  /** Share of the red line. */
  revs: number;
  /** How sportily the gearbox shifts, 0 to 1. */
  eagerness: number;
  front: Axle;
  rear: Axle;
  /** Acceleration that the body leans against, forward and to the right, in m/s². */
  surge: number;
  sway: number;
  /** 1 right after a crash, when tyres have little say. */
  shock: number;
  /** Seconds since the handbrake was pulled, up to `HANDBRAKE_MEMORY`. */
  sinceHandbrake: number;
  /** Velocity along and across the car in px/s, updated every step. */
  forward: number;
  side: number;
  /** The stronger of both axles. */
  skid: number;
  braking: boolean;
}

/** Tyres react faster than the rest of the game, so each step is cut into smaller ones. */
const PIECES = 4;
const SHOCK_SECONDS = 0.35;
/** Below this speed in m/s the car switches between brake and reverse. */
const GEAR_SWITCH_SPEED = 1;
const REVERSE_SPEED = 11;
/** Slower than this, in m/s and radians per second, a car with the handbrake on does not move at all. */
const STICKS = 0.25;
/** Below this many m/s a car without gas does not roll down a hill. */
const HILL_HOLD = 0.4;
const LEVEL: Readonly<Point> = { x: 0, y: 0 };
/** How fast the suspension follows, per second. */
const LEAN_RATE = 9;
const HANDBRAKE_MEMORY = 0.7;
/** 100 km/h in m/s, where data sheets start to brake. */
const STOP_SPEED = 100 / 3.6;
/** Brakes press harder than the tyres can take, on both axles, and electronics keep the wheels from locking. */
const BRAKE_RESERVE = 1.4;
/** Share of the highest tyre force that full steering asks for. */
const STEER_SHARE = 0.985;

export function createVehicle(id: number, spec: VehicleSpec, x: number, y: number, angle: number): Vehicle {
  const body = createBody({
    id, x, y, angle, length: spec.length, width: spec.width, outline: spec.outline, mass: spec.mass,
    drag: 825, spinDrag: 9,
  });
  return {
    body,
    spec,
    trailer: null,
    doors: 0,
    damage: createDamage(body),
    driven: false,
    alarm: false,
    signal: 0,
    paint: 0,
    steer: 0,
    throttle: 0,
    brake: 0,
    gear: 0,
    shifts: 0,
    shifting: 0,
    revs: spec.cylinders === 0 ? 0 : IDLE_REVS,
    eagerness: 0,
    front: { tread: 0, skid: 0 },
    rear: { tread: 0, skid: 0 },
    surge: 0,
    sway: 0,
    shock: 0,
    sinceHandbrake: HANDBRAKE_MEMORY,
    forward: 0,
    side: 0,
    skid: 0,
    braking: false,
  };
}

/** Matches wheels and gear to a body that was put somewhere or got its speed from elsewhere. */
export function settleVehicle(vehicle: Vehicle): void {
  const { body, spec, front, rear } = vehicle;
  const speed = (body.vx * Math.cos(body.angle) + body.vy * Math.sin(body.angle)) / PIXELS_PER_METRE;
  front.tread = rear.tread = speed;
  vehicle.gear = gearFor(spec.drivetrain, Math.max(speed, 0));
  vehicle.steer = vehicle.throttle = vehicle.brake = vehicle.shock = vehicle.shifting = vehicle.surge = vehicle.sway = 0;
  vehicle.sinceHandbrake = HANDBRAKE_MEMORY;
}

function changeGear(vehicle: Vehicle, gear: number): void {
  vehicle.gear = gear;
  vehicle.shifting = vehicle.spec.shiftTime;
  vehicle.shifts++;
}

/** Turns keys into pedals and picks the gear. */
function operate(vehicle: Vehicle, input: DriveInput, speed: number, dt: number): void {
  const { spec, front, rear } = vehicle;
  if (input.brake > input.throttle && speed < GEAR_SWITCH_SPEED) vehicle.gear = -1;
  else if (vehicle.gear < 0 && input.throttle > 0 && speed > -GEAR_SWITCH_SPEED) vehicle.gear = 0;
  const [gas, stop] = vehicle.gear < 0 ? [input.brake, input.throttle] : [input.throttle, input.brake];
  vehicle.throttle = approach(vehicle.throttle, gas, (gas > vehicle.throttle ? 9 : 14) * dt);
  vehicle.brake = approach(vehicle.brake, stop, 12 * dt);
  vehicle.braking = stop > 0;

  const steer = clamp(input.steer, -1, 1);
  const returning = Math.abs(steer) < Math.abs(vehicle.steer) || steer * vehicle.steer < 0;
  // Nobody jerks the wheel at 200 km/h.
  const calm = 1 / (1 + Math.max(speed - 15, 0) / 70);
  vehicle.steer = approach(vehicle.steer, steer, spec.steerSpeed * calm * (returning ? 1.7 : 1) * dt);

  vehicle.eagerness = approach(vehicle.eagerness, vehicle.throttle, (vehicle.throttle > vehicle.eagerness ? 6 : 0.5) * dt);
  vehicle.shifting = Math.max(vehicle.shifting - dt, 0);
  if (vehicle.gear < 0 || vehicle.shifting > 0) return;
  const tread = spec.frontDrive > 0.5 ? front.tread : rear.tread;
  const wanted = wantedGear(spec.drivetrain, vehicle.gear, speed, tread, vehicle.eagerness);
  if (wanted !== vehicle.gear) changeGear(vehicle, wanted);
}

/** Lets revs follow the wheels, except where the clutch slips. */
function spinEngine(vehicle: Vehicle, dt: number): void {
  const { spec, front, rear, throttle } = vehicle;
  const { gearSpeeds, electric } = spec.drivetrain;
  const tread = Math.abs(lerp(rear.tread, front.tread, spec.frontDrive));
  const wheels = tread / gearSpeeds[Math.max(vehicle.gear, 0)];
  const clutch = electric ? 0 : IDLE_REVS + throttle * 0.36;
  const target = vehicle.damage.wear.power === 0 ? 0 : clamp(Math.max(wheels, clutch), 0, 1.02);
  vehicle.revs += (target - vehicle.revs) * easeShare(vehicle.shifting > 0 ? 16 : 28, dt);
}

/**
 * Angle of the front wheels. Full steering asks for the slip at which the tyres hold best instead of turning
 * them until they slide, and in a slide the wheels point where the car is going. That is what a driver feels in the
 * steering wheel and keys cannot tell.
 */
function steerAngle(vehicle: Vehicle, ahead: number, across: number, rearSlip: number): number {
  const { spec, steer } = vehicle;
  const lock = (spec.steerLock * Math.PI) / 180;
  if (ahead < 0) return steer * lock * 0.8;
  const course = Math.atan2(across, Math.max(ahead, 1.5));
  const slip = Math.atan(slipFor(Math.abs(steer) * STEER_SHARE) * Math.tan((spec.slipAngle * Math.PI) / 180));
  const help = Math.max(Math.abs(steer), smoothstep(0.7, 2.2, Math.abs(rearSlip)) * spec.counterSteer);
  return clamp(Math.sign(steer) * slip + course * help, -lock, lock);
}

/**
 * The key that makes the front wheels stand at `angle`, for drivers who think in angles. The reverse of `steerAngle` while
 * the car goes forward and the tail grips.
 */
export function steerFor({ body, spec, forward, side }: Vehicle, angle: number): number {
  const toFront = spec.length * WHEELBASE * (1 - spec.frontWeight);
  const course = Math.atan2(side + toFront * body.spin, Math.max(forward, 1.5 * PIXELS_PER_METRE));
  const sign = angle < 0 ? -1 : 1;
  const peak = Math.tan((spec.slipAngle * Math.PI) / 180);
  let [low, high] = [0, 1];
  for (let i = 0; i < 12; i++) {
    const middle = (low + high) / 2;
    if ((Math.atan(slipFor(middle * STEER_SHARE) * peak) + course * sign * middle) < angle * sign) low = middle;
    else high = middle;
  }
  return sign * high;
}

/** Moves the treads of one axle by engine and brakes. Solved implicitly, because tyres are far stiffer than wheels are heavy. */
function turnWheels(axle: Axle, contact: Contact, push: number, brake: number, mass: number, dt: number): void {
  const give = mass + dt * contact.stiffness;
  axle.tread += (dt * (push - contact.pull)) / give;
  axle.tread = approach(axle.tread, 0, (dt * brake) / give);
}

/** What electronics leave of a force once a tyre slips more than `limit`. */
function assisted(slip: number, limit: number): number {
  return clamp(1 - (slip / limit - 1) * 2.5, 0, 1);
}

/** Applies driver input, engine and tyres to the velocity of a vehicle. Movement happens in the physics step. */
export function driveVehicle(vehicle: Vehicle, input: DriveInput, ground: Ground, dt: number): void {
  const { body, spec, front, rear } = vehicle;
  const { drivetrain, force } = spec;
  const { wear } = vehicle.damage;
  const { mass } = body;
  const startCos = Math.cos(body.angle);
  const startSin = Math.sin(body.angle);
  let ahead = (body.vx * startCos + body.vy * startSin) / PIXELS_PER_METRE;
  let side = (-body.vx * startSin + body.vy * startCos) / PIXELS_PER_METRE;
  let { spin } = body;

  operate(vehicle, input, ahead, dt);
  vehicle.shock = approach(vehicle.shock, 0, dt / SHOCK_SECONDS);
  // Whoever starts a slide with the handbrake may hold it with the gas: electronics wait until the tail grips again.
  const drifting = vehicle.rear.skid > 0.3 && vehicle.throttle > 0.5;
  if (input.handbrake) vehicle.sinceHandbrake = 0;
  else if (!drifting || vehicle.sinceHandbrake === HANDBRAKE_MEMORY) vehicle.sinceHandbrake = Math.min(vehicle.sinceHandbrake + dt, HANDBRAKE_MEMORY);

  const wheelbase = (spec.length / PIXELS_PER_METRE) * WHEELBASE;
  const toFront = wheelbase * (1 - spec.frontWeight);
  const toRear = wheelbase - toFront;
  const inertia = 1 / (body.inverseInertia * PIXELS_PER_METRE ** 2);
  const weight = mass * GRAVITY * force;
  const [usualFront, usualRear] = [weight * spec.frontWeight, weight * (1 - spec.frontWeight)];
  const peakAngle = (spec.slipAngle * Math.PI) / 180;
  const hold = spec.grip * (1 - 0.6 * vehicle.shock);
  // Sticky tyres help on hard ground only.
  const bite = (feel: GroundFeel): number => (feel.soft > 0.01 ? Math.min(drivetrain.bite, spec.grip) : drivetrain.bite) * feel.grip;
  // Stopping within the distance on the data sheet takes this many g.
  const stopping = (STOP_SPEED ** 2 / (2 * spec.stop * GRAVITY)) * spec.braking * wear.brakes;
  const gripOf = (feel: GroundFeel, across: number): Parameters<typeof touch>[5] => {
    const braking = lerp(across, feel.soft > 0.01 ? Math.min(stopping, spec.grip) : stopping, vehicle.brake) * feel.grip;
    return { along: bite(feel), across: across * feel.grip, braking, sliding: spec.slideGrip, peakAngle };
  };
  const frontGrip = gripOf(ground.front, hold * wear.frontGrip);
  const rearGrip = gripOf(ground.rear, hold * spec.rearGrip * wear.rearGrip);
  const soft = (ground.front.soft + ground.rear.soft) / 2;
  const aids = vehicle.sinceHandbrake / HANDBRAKE_MEMORY;
  const burnout = vehicle.throttle > 0.5 && vehicle.brake > 0.5;
  const gear = Math.max(vehicle.gear, 0);
  const direction = vehicle.gear < 0 ? -1 : 1;
  const topSpeed = vehicle.gear < 0 ? REVERSE_SPEED : drivetrain.topSpeed;
  const frontMass = turningMass(drivetrain, mass, gear, spec.frontDrive);
  const rearMass = turningMass(drivetrain, mass, gear, 1 - spec.frontDrive);
  // Pulling the handbrake opens the clutch.
  const coupled = vehicle.shifting > 0 || input.handbrake ? 0 : 1;

  // Gravity pulls the whole car downhill, but nobody feels it on board. Below walking pace it holds itself until it gets gas.
  const slope = vehicle.throttle > 0.01 || Math.hypot(ahead, side) > HILL_HOLD ? ground.slope ?? LEVEL : LEVEL;
  const climb = GRAVITY * force * (slope.x * startCos + slope.y * startSin);
  const lean = GRAVITY * force * (slope.y * startCos - slope.x * startSin);

  const h = dt / PIECES;
  let turned = 0;
  let frontContact!: Contact;
  let rearContact!: Contact;
  for (let i = 0; i < PIECES; i++) {
    const shift = (mass * vehicle.surge * spec.height) / wheelbase;
    const frontLoad = clamp(usualFront - shift, weight * 0.08, weight * 0.92);
    const rearLoad = weight - frontLoad;
    const frontSide = side + toFront * spin;
    const rearSide = side - toRear * spin;
    const rearSlip = -rearSide / (Math.max(Math.abs(ahead), 3) * Math.tan(peakAngle));
    const angle = steerAngle(vehicle, ahead, frontSide, rearSlip) + wear.pull;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    frontContact = touch(front.tread, ahead * cos + frontSide * sin, -ahead * sin + frontSide * cos, frontLoad, usualFront, frontGrip);
    rearContact = touch(rear.tread, ahead, rearSide, rearLoad, usualRear, rearGrip);

    const drivenTread = Math.abs(lerp(rear.tread, front.tread, spec.frontDrive));
    const limiter = clamp(1 + (topSpeed - Math.abs(ahead)) / 1.5, 0, 1);
    const push = coupled * enginePush(drivetrain, gear, drivenTread) * wear.power * vehicle.throttle * limiter * force * direction;
    const lift = engineDrag(drivetrain, gear, lerp(rear.tread, front.tread, spec.frontDrive)) * (1 - vehicle.throttle) * spec.engineBraking * force;
    // Pulling away may spin the wheels a little, at speed the electronics keep them quiet.
    const spinning = 1.05 + (1 - spec.tractionControl) * lerp(4, 1.2, clamp(Math.abs(ahead) / 14, 0, 1));
    const helped = (contact: Contact): number =>
      burnout || contact.along * direction <= 0 ? 1 : lerp(1, assisted(Math.hypot(contact.along, contact.across * 0.7), spinning), aids * Math.min(spec.tractionControl * 2, 1));
    const stop = vehicle.brake * stopping * BRAKE_RESERVE * weight;
    const locking = (contact: Contact): number => assisted(contact.along * (ahead > 0 ? -1 : 1), 1.1);
    const handbrake = input.handbrake ? rearLoad * 4 : 0;
    turnWheels(front, frontContact, (push * helped(frontContact) - lift) * spec.frontDrive, stop * spec.frontBraking * locking(frontContact),
      frontMass, h);
    turnWheels(rear, rearContact, (push * helped(rearContact) - lift) * (1 - spec.frontDrive),
      (burnout ? 0 : stop * (1 - spec.frontBraking) * locking(rearContact)) + handbrake, rearMass, h);

    const speed = Math.hypot(ahead, side);
    const rolling = (weight * (ROLLING + wear.rub + soft * (1 + (speed / 20) ** 2))) / Math.max(speed, 0.12);
    const drag = drivetrain.drag * force * speed + rolling;
    const along = frontContact.pull * cos - frontContact.hold * sin + rearContact.pull - drag * ahead;
    const steered = frontContact.pull * sin + frontContact.hold * cos;
    const across = steered + rearContact.hold - drag * side;
    // Stability control brakes single wheels to turn the nose back to where the car is going.
    const loose = Math.sign(rearContact.across) * clamp(Math.abs(rearContact.across) - 1, 0, 1.5);
    const rescue = -loose * spec.stability * aids * 0.4 * weight * spec.grip * Math.min(ground.rear.grip, 1);
    const surge = along / mass;
    const sway = across / mass;
    ahead += h * (surge - climb + spin * side);
    side += h * (sway - lean - spin * ahead);
    spin += (h * (toFront * steered - toRear * rearContact.hold + rescue)) / inertia;
    vehicle.surge += (surge - vehicle.surge) * easeShare(LEAN_RATE, h);
    vehicle.sway += (sway - vehicle.sway) * easeShare(LEAN_RATE, h);
    turned += spin * h;
  }
  // It does not roll back either while the engine takes up the load.
  if (climb * direction > 0 && ahead * direction < 0 && vehicle.forward * direction > -HILL_HOLD * PIXELS_PER_METRE) ahead = 0;
  // Rubber that stands still on the ground sticks to it.
  if (input.handbrake && vehicle.throttle < 0.01 && Math.hypot(ahead, side) < STICKS && Math.abs(spin) < STICKS) {
    ahead = side = spin = turned = 0;
    front.tread = rear.tread = 0;
  }
  spinEngine(vehicle, dt);

  front.skid = smear(frontContact, front.tread, ahead);
  rear.skid = smear(rearContact, rear.tread, ahead);
  vehicle.skid = Math.max(front.skid, rear.skid);
  vehicle.forward = ahead * PIXELS_PER_METRE;
  vehicle.side = side * PIXELS_PER_METRE;
  const cos = Math.cos(body.angle + turned);
  const sin = Math.sin(body.angle + turned);
  body.vx = vehicle.forward * cos - vehicle.side * sin;
  body.vy = vehicle.forward * sin + vehicle.side * cos;
  body.spin = spin;
  body.resting = false;
}

/** Tyres leave marks once they slide and the tread really moves over the ground. */
function smear(contact: Contact, tread: number, ahead: number): number {
  const across = contact.across * 0.12 * Math.max(Math.abs(ahead), 3);
  return smoothstep(1, 2.4, contact.slip) * clamp(Math.hypot(tread - ahead, across) / 4, 0, 1);
}
