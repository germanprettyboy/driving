import { angleDelta, clamp } from '../core/math.ts';
import { createBody, updateShape, type Body } from './body.ts';
import type { Point } from './polygon.ts';
import type { Vehicle } from './vehicle.ts';

/** What a vehicle pulls behind it: the rear part of an articulated bus, or a real trailer. Lengths in px. */
export interface TrailerSpec {
  length: number;
  width: number;
  mass: number;
  /** From the rear end of the vehicle to the joint, from there to the front end of the trailer, and to its wheels. */
  reach: number;
  gap: number;
  axle: number;
  sprite: string;
  /** Doors on its right side, in px in front of its middle. */
  doors: readonly number[];
}

/** How far the two may turn against each other, in radians. */
const MOST_BENT = 0.95;

/** Where the joint is when the vehicle stands at a place. */
function jointOf({ body: { halfLength }, spec }: Vehicle, x: number, y: number, angle: number): Point {
  const back = halfLength + (spec.trailer as TrailerSpec).reach;
  return { x: x - Math.cos(angle) * back, y: y - Math.sin(angle) * back };
}

/** Its wheels roll where they point to, so it turns towards the joint. */
function behind(vehicle: Vehicle, trailer: TrailerSpec, x: number, y: number, angle: number, from: Point & { angle: number }): Point & { angle: number } {
  const joint = jointOf(vehicle, x, y, angle);
  const middle = trailer.gap + trailer.length / 2;
  const [wheelsX, wheelsY] = [from.x + Math.cos(from.angle) * (middle - trailer.axle), from.y + Math.sin(from.angle) * (middle - trailer.axle)];
  const turned = angle + clamp(angleDelta(angle, Math.atan2(joint.y - wheelsY, joint.x - wheelsX)), -MOST_BENT, MOST_BENT);
  return { x: joint.x - Math.cos(turned) * middle, y: joint.y - Math.sin(turned) * middle, angle: turned };
}

/** The trailer of a vehicle that has just been put somewhere, in one line with it. */
export function createTrailer(id: number, vehicle: Vehicle, spec: TrailerSpec): Body {
  const { x, y, angle } = vehicle.body;
  const joint = jointOf(vehicle, x, y, angle);
  const middle = spec.gap + spec.length / 2;
  const body = createBody({ id, x: joint.x - Math.cos(angle) * middle, y: joint.y - Math.sin(angle) * middle, angle, length: spec.length, width: spec.width, mass: spec.mass });
  // Walls do not stop it, only the vehicle does.
  body.railed = true;
  body.tow = vehicle.body;
  vehicle.trailer = body;
  return body;
}

/** Before the solver runs: gives the trailer the speed to follow. */
export function pullTrailer(vehicle: Vehicle, dt: number): void {
  const { body, trailer, spec } = vehicle;
  if (!trailer || !spec.trailer) return;
  const { x, y, angle } = behind(vehicle, spec.trailer, body.x + body.vx * dt, body.y + body.vy * dt, body.angle + body.spin * dt, trailer);
  trailer.vx = (x - trailer.x) / dt;
  trailer.vy = (y - trailer.y) / dt;
  trailer.spin = angleDelta(trailer.angle, angle) / dt;
  trailer.resting = body.resting && Math.hypot(trailer.vx, trailer.vy) < 1;
  Object.assign(trailer, { up: body.up, span: body.span, under: body.under });
}

/** After the solver: whatever hit the trailer, it hangs on the joint, and the vehicle feels its share. */
export function holdTrailer(vehicle: Vehicle, dt: number, before: { vx: number; vy: number }): void {
  const { body, trailer, spec } = vehicle;
  if (!trailer || !spec.trailer || trailer.resting) return;
  const share = trailer.mass / (trailer.mass + body.mass);
  const [dvx, dvy] = [trailer.vx - before.vx, trailer.vy - before.vy];
  if (Math.hypot(dvx, dvy) > 1) {
    body.vx += dvx * share;
    body.vy += dvy * share;
  }
  const { previousX, previousY, previousAngle } = trailer;
  Object.assign(trailer, behind(vehicle, spec.trailer, body.x, body.y, body.angle, { x: previousX, y: previousY, angle: previousAngle }));
  trailer.vx = (trailer.x - previousX) / dt;
  trailer.vy = (trailer.y - previousY) / dt;
  updateShape(trailer);
}
