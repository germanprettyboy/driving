import { boxPoints, createPolygon, refreshPolygon, type Point, type Polygon } from './polygon.ts';

/** Something movable: vehicle or loose object. Angle 0 points right, positive turns clockwise. */
export interface Body {
  id: number;
  x: number;
  y: number;
  angle: number;
  /** State one step earlier, used to draw between steps. */
  previousX: number;
  previousY: number;
  previousAngle: number;
  vx: number;
  vy: number;
  spin: number;
  halfLength: number;
  halfWidth: number;
  mass: number;
  /** Inverse values are 0 while the body is anchored to the ground. */
  inverseMass: number;
  inverseInertia: number;
  /** Ground friction in px/s² and rad/s² for bodies nobody drives. */
  drag: number;
  spinDrag: number;
  /** Impact speed that rips the body out of the ground; 0 means it is loose. */
  anchor: number;
  resting: boolean;
  /** Whether it is up on a bridge or on the way there, and whether something may be above or below it right now. See `Levels`. */
  up: boolean;
  span: boolean;
  /** Whether it is in a tunnel under the city, where nothing on the ground touches it. */
  under: boolean;
  /** Runs on rails, so that no wall stops it. */
  railed: boolean;
  /** Nothing meets it and nobody finds it, as it is in a tunnel of its own. */
  ghost: boolean;
  /** The body that pulls this one. The two never push each other. */
  tow: Body | null;
  /** Corners seen from the middle of the body, x forward and y to the right. */
  outline: readonly Point[];
  /** The same corners where they are right now. */
  shape: Polygon;
}

export interface BodyOptions {
  id: number;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  mass: number;
  drag?: number;
  spinDrag?: number;
  anchor?: number;
  /** Convex, clockwise on screen. Without it the body is a box. */
  outline?: readonly Point[] | null;
}

export function createBody(options: BodyOptions): Body {
  const { id, x, y, angle, length, width, mass } = options;
  const anchor = options.anchor ?? 0;
  const outline = options.outline ?? boxPoints(0, 0, 0, length / 2, width / 2);
  const body: Body = {
    id,
    x,
    y,
    angle,
    previousX: x,
    previousY: y,
    previousAngle: angle,
    vx: 0,
    vy: 0,
    spin: 0,
    halfLength: length / 2,
    halfWidth: width / 2,
    mass,
    inverseMass: 0,
    inverseInertia: 0,
    drag: options.drag ?? 1250,
    spinDrag: options.spinDrag ?? 14,
    anchor,
    resting: false,
    up: false,
    span: false,
    under: false,
    railed: false,
    ghost: false,
    tow: null,
    outline,
    shape: createPolygon(outline),
  };
  updateShape(body);
  if (anchor === 0) releaseBody(body);
  return body;
}

/** Gives the body its real mass, so that hits can move it. */
export function releaseBody(body: Body): void {
  body.anchor = 0;
  body.resting = false;
  body.inverseMass = 1 / body.mass;
  body.inverseInertia = 3 / (body.mass * (body.halfLength ** 2 + body.halfWidth ** 2));
}

export function updateShape(body: Body): void {
  const { shape, outline, x, y } = body;
  const cos = Math.cos(body.angle);
  const sin = Math.sin(body.angle);
  for (let i = 0; i < outline.length; i++) {
    const corner = outline[i];
    shape.xs[i] = x + corner.x * cos - corner.y * sin;
    shape.ys[i] = y + corner.x * sin + corner.y * cos;
  }
  refreshPolygon(shape);
}

/** Gives the body another outline, convex and clockwise on screen. The shape object stays the same, because grids hold on to it. */
export function reshapeBody(body: Body, outline: readonly Point[]): void {
  body.outline = outline;
  const { shape } = body;
  for (const list of [shape.xs, shape.ys, shape.nxs, shape.nys]) {
    list.length = outline.length;
    list.fill(0);
  }
  updateShape(body);
}

/** Whether one of two bodies is on a bridge and the other one below it, or only one of them in a tunnel. */
export function onOtherLevel(a: Body, b: Body): boolean {
  return a.under !== b.under || (a.up !== b.up && (a.span || b.span));
}

/** Whether something fixed belongs to the other level of a bridge. */
export function passes({ up, under, railed }: Body, { level }: Polygon): boolean {
  if (under || level === 2) return !under || level !== 2;
  return railed || (level !== undefined && (level > 0) !== up);
}

export function placeBody(body: Body, x: number, y: number, angle: number): void {
  body.x = body.previousX = x;
  body.y = body.previousY = y;
  body.angle = body.previousAngle = angle;
  body.vx = body.vy = body.spin = 0;
  // The solver looks for resting bodies where they came to rest.
  body.resting = body.up = body.span = body.under = false;
  updateShape(body);
}
