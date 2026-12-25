import { onOtherLevel, passes, type Body } from '../physics/body.ts';
import type { Polygon } from '../physics/polygon.ts';
import type { Physics } from '../physics/solver.ts';

/** Things lighter than this are simply driven over. */
const LIGHT = 45;
/** Room left on either side of the car, in px. */
const ELBOW = 6;

interface Obstacle {
  shape: Polygon;
  vx: number;
  vy: number;
}

/** Share of the way from x, y along dx, dy that is free of a convex shape grown by `margin`. */
export function freeShare(shape: Polygon, x: number, y: number, dx: number, dy: number, margin: number): number {
  const { xs, ys, nxs, nys } = shape;
  let [enter, leave] = [0, 1];
  let [outside, away] = [-Infinity, 0];
  for (let i = 0; i < xs.length; i++) {
    const gap = (x - xs[i]) * nxs[i] + (y - ys[i]) * nys[i] - margin;
    const speed = dx * nxs[i] + dy * nys[i];
    if (gap > outside) [outside, away] = [gap, speed];
    if (gap > 0 && speed >= 0) return 1;
    if (speed < 0) enter = Math.max(enter, -gap / speed);
    else if (speed > 0) leave = Math.min(leave, -gap / speed);
  }
  // Already leaning against it: only driving further into it counts.
  if (outside <= 0) return away >= 0 ? 1 : 0;
  return enter < leave ? enter : 1;
}

/** Room in px that a shape leaves in front of the bumper on that side, at most `reach`, with everything standing where it is now. */
export function roomTo(shape: Polygon, { x, y, halfLength, halfWidth }: Body, angle: number, reach: number): number {
  const length = halfLength + reach;
  // Slightly narrower than the car, so that something which only touches its flank does not count as being in front of it.
  const share = freeShare(shape, x, y, Math.cos(angle) * length, Math.sin(angle) * length, halfWidth - 2);
  return share === 1 ? reach : Math.max(share * length - halfLength, 0);
}

/** What a driver sees through the windscreen: things in the way, and how long until they are hit. */
export class Senses {
  private readonly physics: Physics;
  private readonly obstacles: Obstacle[] = [];
  private own: Body | null = null;

  constructor(physics: Physics) {
    this.physics = physics;
  }

  /** Looks around once for all directions. `ignored` may be hit. */
  look(own: Body, reach: number, ignored: Body | null): void {
    this.own = own;
    this.obstacles.length = 0;
    const { x, y } = own;
    this.physics.queryFixed(x - reach, y - reach, x + reach, y + reach, (shape) => {
      if (!passes(own, shape)) this.obstacles.push({ shape, vx: 0, vy: 0 });
    });
    this.physics.queryBodies(x - reach, y - reach, x + reach, y + reach, (body) => {
      if (body === own || body === ignored || body.mass < LIGHT || onOtherLevel(own, body)) return;
      this.obstacles.push({ shape: body.shape, vx: body.vx, vy: body.vy });
    });
  }

  /** Room in px to a car that drives ahead in the same direction, and its speed in px/s; null if the lane is free. */
  carAhead(angle: number): { gap: number; speed: number } | null {
    const { own } = this;
    if (!own) return null;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    let best: { gap: number; speed: number } | null = null;
    for (const { shape, vx, vy } of this.obstacles) {
      const speed = vx * cos + vy * sin;
      if (speed < 40) continue;
      const [dx, dy] = [(shape.minX + shape.maxX) / 2 - own.x, (shape.minY + shape.maxY) / 2 - own.y];
      const [along, across] = [dx * cos + dy * sin, dy * cos - dx * sin];
      const gap = along - own.halfLength * 2;
      if (along < own.halfLength || Math.abs(across) > own.halfWidth * 2.2 || (best && gap >= best.gap)) continue;
      best = { gap, speed };
    }
    return best;
  }

  /** Like `roomTo`, for everything around. */
  room(angle: number, reach: number): number {
    const { own } = this;
    return own ? this.obstacles.reduce((least, { shape }) => Math.min(least, roomTo(shape, own, angle, reach)), reach) : reach;
  }

  /** Seconds until something is hit when going straight at `angle` with `speed` px/s, at most `horizon`. */
  timeToHit(angle: number, speed: number, horizon: number): number {
    const { own } = this;
    if (!own) return horizon;
    const nose = own.halfLength / Math.max(speed, 1);
    const [cos, sin] = [Math.cos(angle) * speed, Math.sin(angle) * speed];
    const seconds = horizon + nose;
    let share = 1;
    for (const { shape, vx, vy } of this.obstacles) {
      share = Math.min(share, freeShare(shape, own.x, own.y, (cos - vx) * seconds, (sin - vy) * seconds, own.halfWidth + ELBOW));
    }
    return Math.max(share * seconds - nose, 0);
  }
}
