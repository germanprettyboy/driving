import { clamp } from '../core/math.ts';
import { onOtherLevel, passes, releaseBody, updateShape, type Body } from './body.ts';
import { collide, type Manifold } from './collide.ts';
import { SpatialGrid } from './grid.ts';
import type { Polygon } from './polygon.ts';

const ITERATIONS = 8;
/** Fast bodies move in several smaller steps of at most this many px, otherwise they would sink into walls. */
const LONGEST_MOVE = 10;
const MOST_PIECES = 6;
/** Overlap that is tolerated, so that resting contacts stay quiet. */
const SLOP = 0.625;
/** Share of the remaining overlap removed per step. */
const PUSH_OUT = 0.35;
const WALL_BOUNCE = 0.18;
const BODY_BOUNCE = 0.25;
/** Low friction lets cars scrape along walls instead of sticking to them. */
const WALL_FRICTION = 0.12;
const BODY_FRICTION = 0.25;
/** At this closing speed in px/s bouncing is halved: bent metal does not spring back. */
const BOUNCE_FADES = 600;
/** Width in px of a contact at a single corner, and the least for any. */
const CORNER_WIDTH = 16;
const LEAST_WIDTH = 7;
/** Hits slower than this never bounce. */
const BOUNCE_THRESHOLD = 62.5;

export interface Impact {
  a: Body;
  /** Null when `a` hit something fixed. */
  b: Body | null;
  x: number;
  y: number;
  /** From `a` towards what it hit. */
  nx: number;
  ny: number;
  /** Closing speed at the moment of contact in px/s. */
  speed: number;
  /** Sliding speed along the surface in px/s. */
  scrape: number;
  /** Total push exchanged, in mass times px/s. */
  impulse: number;
  /** Energy lost in the hit, in mass times px²/s². */
  energy: number;
  /** Width of the contact in px. */
  width: number;
}

interface PointState {
  rax: number;
  ray: number;
  rbx: number;
  rby: number;
  normalMass: number;
  tangentMass: number;
  closing: number;
  bounce: number;
  normalImpulse: number;
  tangentImpulse: number;
}

interface Contact {
  a: Body;
  b: Body | null;
  manifold: Manifold;
  friction: number;
  points: PointState[];
  closing: number;
  scrape: number;
  width: number;
}

function pointVelocity(body: Body | null, rx: number, ry: number, axisX: number, axisY: number): number {
  if (!body) return 0;
  return (body.vx - body.spin * ry) * axisX + (body.vy + body.spin * rx) * axisY;
}

function push(body: Body | null, rx: number, ry: number, px: number, py: number): void {
  if (!body) return;
  body.vx += px * body.inverseMass;
  body.vy += py * body.inverseMass;
  body.spin += (rx * py - ry * px) * body.inverseInertia;
}

function effectiveMass(a: Body, b: Body | null, p: PointState, axisX: number, axisY: number): number {
  const crossA = p.rax * axisY - p.ray * axisX;
  let sum = a.inverseMass + crossA * crossA * a.inverseInertia;
  if (b) {
    const crossB = p.rbx * axisY - p.rby * axisX;
    sum += b.inverseMass + crossB * crossB * b.inverseInertia;
  }
  return sum > 0 ? 1 / sum : 0;
}

/** Width over which two shapes face each other. A tree is narrow even when a flat nose hits it. */
function contactWidth(a: Polygon, b: Polygon, { nx, ny, points }: Manifold): number {
  const span = ({ xs, ys }: Polygon): [number, number] => {
    const along = xs.map((x, i) => ys[i] * nx - x * ny);
    return [Math.min(...along), Math.max(...along)];
  };
  const [[a0, a1], [b0, b1]] = [span(a), span(b)];
  const flat = points.length > 1 ? Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y) : 0;
  return Math.max(Math.min(Math.max(flat, CORNER_WIDTH), Math.min(a1, b1) - Math.max(a0, b0)), LEAST_WIDTH);
}

function prepare(a: Body, b: Body | null, shape: Polygon, manifold: Manifold): Contact {
  const { nx, ny } = manifold;
  const contact: Contact = {
    a,
    b,
    manifold,
    friction: b ? BODY_FRICTION : WALL_FRICTION,
    points: [],
    closing: 0,
    scrape: 0,
    width: contactWidth(a.shape, shape, manifold),
  };
  const states = manifold.points.map((point): PointState => {
    const rax = point.x - a.x;
    const ray = point.y - a.y;
    const rbx = b ? point.x - b.x : 0;
    const rby = b ? point.y - b.y : 0;
    const closing = pointVelocity(a, rax, ray, nx, ny) - pointVelocity(b, rbx, rby, nx, ny);
    const sliding = pointVelocity(a, rax, ray, -ny, nx) - pointVelocity(b, rbx, rby, -ny, nx);
    contact.closing = Math.max(contact.closing, closing);
    contact.scrape = Math.max(contact.scrape, Math.abs(sliding));
    return {
      rax, ray, rbx, rby,
      normalMass: 0,
      tangentMass: 0,
      closing: Math.max(closing, 0),
      bounce: closing > BOUNCE_THRESHOLD ? (closing * (b ? BODY_BOUNCE : WALL_BOUNCE)) / (1 + closing / BOUNCE_FADES) : 0,
      normalImpulse: 0,
      tangentImpulse: 0,
    };
  });
  // A strong enough hit tears anchored things loose before the push is worked out.
  for (const body of [a, b]) {
    if (body && body.anchor > 0 && contact.closing > body.anchor) releaseBody(body);
  }
  for (const state of states) {
    state.normalMass = effectiveMass(a, b, state, nx, ny);
    state.tangentMass = effectiveMass(a, b, state, -ny, nx);
  }
  contact.points = states;
  return contact;
}

function solve(contact: Contact): void {
  const { a, b, manifold, points } = contact;
  const { nx, ny } = manifold;
  const tx = -ny;
  const ty = nx;
  for (const p of points) {
    const closing = pointVelocity(a, p.rax, p.ray, nx, ny) - pointVelocity(b, p.rbx, p.rby, nx, ny);
    const total = Math.max(p.normalImpulse + (closing + p.bounce) * p.normalMass, 0);
    const change = total - p.normalImpulse;
    p.normalImpulse = total;
    push(a, p.rax, p.ray, -change * nx, -change * ny);
    push(b, p.rbx, p.rby, change * nx, change * ny);

    const sliding = pointVelocity(a, p.rax, p.ray, tx, ty) - pointVelocity(b, p.rbx, p.rby, tx, ty);
    const limit = contact.friction * p.normalImpulse;
    const wanted = Math.min(Math.max(p.tangentImpulse + sliding * p.tangentMass, -limit), limit);
    const tangent = wanted - p.tangentImpulse;
    p.tangentImpulse = wanted;
    push(a, p.rax, p.ray, -tangent * tx, -tangent * ty);
    push(b, p.rbx, p.rby, tangent * tx, tangent * ty);
  }
}

function separate(contact: Contact): void {
  const { a, b, manifold } = contact;
  let depth = 0;
  for (const point of manifold.points) depth = Math.max(depth, point.depth);
  const total = a.inverseMass + (b ? b.inverseMass : 0);
  if (depth <= SLOP || total === 0) return;
  const shift = ((depth - SLOP) * PUSH_OUT) / total;
  a.x -= manifold.nx * shift * a.inverseMass;
  a.y -= manifold.ny * shift * a.inverseMass;
  if (b) {
    b.x += manifold.nx * shift * b.inverseMass;
    b.y += manifold.ny * shift * b.inverseMass;
  }
}

function report(contact: Contact): Impact {
  let x = 0;
  let y = 0;
  let impulse = 0;
  let energy = 0;
  for (const point of contact.manifold.points) {
    x += point.x / contact.manifold.points.length;
    y += point.y / contact.manifold.points.length;
  }
  for (const { normalImpulse, closing, bounce } of contact.points) {
    impulse += normalImpulse;
    // The push acts while the speed falls from closing to bouncing back.
    energy += (normalImpulse * (closing - bounce)) / 2;
  }
  return {
    a: contact.a,
    b: contact.b,
    x,
    y,
    nx: contact.manifold.nx,
    ny: contact.manifold.ny,
    speed: contact.closing,
    scrape: contact.scrape,
    impulse,
    energy,
    width: contact.width,
  };
}

/** Slows bodies nobody drives and puts them to rest. */
export function applyGroundDrag(body: Body, dt: number): void {
  if (body.inverseMass === 0 || body.resting) return;
  const speed = Math.hypot(body.vx, body.vy);
  const left = Math.max(speed - body.drag * dt, 0);
  const share = speed > 0 ? left / speed : 0;
  body.vx *= share;
  body.vy *= share;
  const spin = Math.max(Math.abs(body.spin) - body.spinDrag * dt, 0);
  body.spin = Math.sign(body.spin) * spin;
  if (left === 0 && spin === 0) body.resting = true;
}

/** Owns broad phase, contact solving and movement for all bodies. */
export class Physics {
  private readonly fixed = new SpatialGrid<Polygon>(320);
  private readonly moving = new SpatialGrid<Body>(160);
  /** Bodies at rest stay in here from step to step, so that a city full of parked cars and lamps costs next to nothing. */
  private readonly idle = new SpatialGrid<Body>(320);

  constructor(fixedShapes: readonly Polygon[]) {
    for (const shape of fixedShapes) this.fixed.insert(shape, shape);
  }

  /** Moves every body by one step and returns what hit what. */
  step(bodies: readonly Body[], dt: number): Impact[] {
    let fastest = 0;
    let ghosts = 0;
    const awake: Body[] = [];
    for (const body of bodies) {
      body.previousX = body.x;
      body.previousY = body.y;
      body.previousAngle = body.angle;
      if (body.ghost) {
        this.idle.remove(body);
        ghosts++;
        continue;
      }
      if (body.resting || body.inverseMass === 0) {
        if (!this.idle.has(body)) this.idle.insert(body, body.shape);
        continue;
      }
      this.idle.remove(body);
      awake.push(body);
      fastest = Math.max(fastest, Math.hypot(body.vx, body.vy));
    }
    // Something was taken out of the world while it rested.
    if (this.idle.size + awake.length + ghosts > bodies.length) {
      this.idle.clear();
      for (const body of bodies) if (!body.ghost && (body.resting || body.inverseMass === 0)) this.idle.insert(body, body.shape);
    }
    const pieces = clamp(Math.ceil((fastest * dt) / LONGEST_MOVE), 1, MOST_PIECES);
    const impacts: Impact[] = [];
    for (let i = 0; i < pieces; i++) impacts.push(...this.move(awake, dt / pieces));
    return impacts;
  }

  /** `awake` grows when something at rest is hit. */
  private move(awake: Body[], dt: number): Impact[] {
    const contacts = this.findContacts(awake);
    for (let i = 0; i < ITERATIONS; i++) {
      for (const contact of contacts) solve(contact);
    }
    for (const body of awake) {
      body.x += body.vx * dt;
      body.y += body.vy * dt;
      body.angle += body.spin * dt;
    }
    for (const contact of contacts) separate(contact);
    for (const body of awake) updateShape(body);
    return contacts.map(report);
  }

  /** For cities that come and go in pieces. */
  addFixed(shape: Polygon): void {
    this.fixed.insert(shape, shape);
  }

  removeFixed(shape: Polygon): void {
    this.fixed.remove(shape);
  }

  /** Visits fixed shapes near a rectangle, for debug drawing and spawn checks. */
  queryFixed(minX: number, minY: number, maxX: number, maxY: number, visit: (shape: Polygon) => void): void {
    this.fixed.query(minX, minY, maxX, maxY, visit);
  }

  /** Visits bodies near a rectangle, as they stood at the last step. */
  queryBodies(minX: number, minY: number, maxX: number, maxY: number, visit: (body: Body) => void): void {
    this.moving.query(minX, minY, maxX, maxY, visit);
    this.idle.query(minX, minY, maxX, maxY, visit);
  }

  private findContacts(awake: Body[]): Contact[] {
    const contacts: Contact[] = [];
    this.moving.clear();
    for (const body of awake) this.moving.insert(body, body.shape);
    // Hits wake bodies up; fixing the list first keeps every pair from being handled twice.
    const active = new Set(awake);
    for (const body of active) {
      const { minX, minY, maxX, maxY } = body.shape;
      this.fixed.query(minX, minY, maxX, maxY, (shape) => {
        if (passes(body, shape)) return;
        const manifold = collide(body.shape, shape);
        if (manifold) contacts.push(prepare(body, null, shape, manifold));
      });
      this.moving.query(minX, minY, maxX, maxY, (other) => {
        if (other === body) return;
        // Two active bodies find each other twice; keep one of the two hits.
        if ((active.has(other) && other.id < body.id) || onOtherLevel(body, other)) return;
        // The parts of a tram would push each other along in every bend, and signals keep trams apart.
        if ((body.railed && other.railed) || body.tow === other || other.tow === body) return;
        const manifold = collide(body.shape, other.shape);
        if (manifold) contacts.push(prepare(body, other, other.shape, manifold));
      });
      const woken: Body[] = [];
      this.idle.query(minX, minY, maxX, maxY, (other) => {
        if (onOtherLevel(body, other)) return;
        const manifold = collide(body.shape, other.shape);
        if (!manifold) return;
        // A hard hit tears anchored things loose, which gives them their mass.
        contacts.push(prepare(body, other, other.shape, manifold));
        if (other.inverseMass > 0) woken.push(other);
      });
      for (const other of woken) {
        other.resting = false;
        this.idle.remove(other);
        this.moving.insert(other, other.shape);
        awake.push(other);
      }
    }
    return contacts;
  }
}
