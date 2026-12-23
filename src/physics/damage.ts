import { clamp, lerp, smoothstep } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Rng } from '../core/rng.ts';
import { reshapeBody, type Body } from './body.ts';
import { signedArea, type Point } from './polygon.ts';

/** The bodywork is a lattice of nodes: this many from tail to nose and from the left to the right side. */
export const COLUMNS = 13;
export const ROWS = 7;

/** Parts of a car, from nose to tail, each row from left to right. */
export const PARTS = [
  'front_left', 'front', 'front_right',
  'wing_left', 'bonnet', 'wing_right',
  'door_left', 'cabin', 'door_right',
  'quarter_left', 'boot', 'quarter_right',
  'rear_left', 'rear', 'rear_right',
] as const;
export type Part = (typeof PARTS)[number];

/** Where one row of parts ends and the next one starts, as share of half the length; and the same for half the width. */
const PART_ROWS = [0.75, 0.25, -0.4, -0.75] as const;
const PART_SIDE = 0.5;

/** What damage does to driving. An intact car has 1 everywhere, and 0 for `pull` and `rub`. */
export interface Wear {
  /** Share of the engine's power that is left; 0 is a dead engine. */
  power: number;
  frontGrip: number;
  rearGrip: number;
  brakes: number;
  /** Angle in radians at which bent front wheels stand, positive to the right. */
  pull: number;
  /** Resistance of bent wheels as share of the weight. */
  rub: number;
}

const INTACT: Readonly<Wear> = { power: 1, frontGrip: 1, rearGrip: 1, brakes: 1, pull: 0, rub: 0 };

export interface Damage {
  /** Goes up with every change, so that pictures know when to redraw. */
  version: number;
  halfLength: number;
  halfWidth: number;
  /** Outline of the intact car. */
  readonly rest: readonly Point[];
  /** How far each node was pushed in px: x and y in turn, column by column from the tail, each from left to right. */
  readonly shifts: Float32Array;
  /** How deep each part is pushed in, in metres; same order as `PARTS`. */
  readonly depths: Float32Array;
  /** 1 for every flat tyre: front left, front right, rear left, rear right. */
  readonly flats: Uint8Array;
  wear: Wear;
}

/** A hit as the bodywork feels it, seen from the middle of the car: x forward, y to the right. */
export interface Blow {
  x: number;
  y: number;
  /** Direction of the push into the car, length 1. */
  dx: number;
  dy: number;
  /** Width of the contact in metres. */
  width: number;
  /** Energy that has to go into bent metal, in joules. */
  energy: number;
}

/**
 * Bodywork resists with a force that grows with the depth of the dent. Accident investigators use the same law to read
 * speeds from wrecks: force per metre of width = `yields` + `stiffens` * depth, in kN and metres.
 * Below the energy that the first number stands for, metal springs back.
 */
interface Resistance {
  yields: number;
  stiffens: number;
  /** Metres behind the surface over which metal folds. */
  zone: number;
}

const FRONT: Resistance = { yields: 75, stiffens: 330, zone: 1.2 };
const REAR: Resistance = { yields: 60, stiffens: 270, zone: 1.1 };
const SIDE: Resistance = { yields: 45, stiffens: 260, zone: 0.75 };
/** Nothing folds up further than this: share of the length for nose and tail, share of the width for the sides. */
const MOST_ENDS = 0.3;
const MOST_SIDES = 0.36;
/** The zone grows with deep dents, otherwise metal would be pushed through itself. */
const FOLDING = 1.6;
/** Metal tears unevenly. */
const WRINKLES = 0.16;

/** Dents up to the first depth in metres are looks only, at the second the part is ruined. */
const ENGINE_LIMITS = [0.16, 0.66] as const;
const WHEEL_LIMITS = [0.18, 0.62] as const;
/** A flat tyre costs its axle this share of its grip, and drags with this share of the weight. */
const FLAT_GRIP = 0.22;
const FLAT_RUB = 0.035;
const FLAT_PULL = 0.02;

export function createDamage({ halfLength, halfWidth, outline }: Body): Damage {
  return {
    version: 0, halfLength, halfWidth, rest: outline,
    shifts: new Float32Array(COLUMNS * ROWS * 2),
    depths: new Float32Array(PARTS.length),
    flats: new Uint8Array(4),
    wear: { ...INTACT },
  };
}

export function isIntact({ depths }: Damage): boolean {
  return depths.every((depth) => depth === 0);
}

/** Straightens a car. */
export function repair(damage: Damage, body: Body): void {
  if (isIntact(damage) && !damage.flats.includes(1)) return;
  damage.shifts.fill(0);
  damage.flats.fill(0);
  damage.depths.fill(0);
  damage.wear = { ...INTACT };
  damage.version++;
  reshapeBody(body, damage.rest);
}

/** Lets the air out of a tyre, numbered as in `flats`. */
export function puncture(damage: Damage, wheel: number, engineBehind: boolean): void {
  damage.flats[wheel] = 1;
  damage.version++;
  damage.wear = wearOf(damage, engineBehind);
}

/** Heavy and sturdy cars dent others more than they are dented. 1 is an average car. */
export function toughness(mass: number, durability: number): number {
  return clamp(Math.sqrt(mass / 1400), 0.6, 1.5) * (0.76 + 0.045 * durability);
}

function resistance(dx: number, dy: number, tough: number): Resistance {
  const end = dx < 0 ? FRONT : REAR;
  const across = dy * dy;
  return {
    yields: lerp(end.yields, SIDE.yields, across) * tough,
    stiffens: lerp(end.stiffens, SIDE.stiffens, across) * tough,
    zone: lerp(end.zone, SIDE.zone, across),
  };
}

/** How stiff a car is towards a push. Of two cars, the softer one takes the larger share of the energy. */
export function stiffnessAgainst(dx: number, dy: number, tough: number): number {
  return resistance(dx, dy, tough).stiffens;
}

/** Depth in metres after a hit that spends `energy` joules on `width` metres that are already `before` metres deep. */
export function crushDepth({ yields, stiffens }: Omit<Resistance, 'zone'>, width: number, energy: number, before = 0): number {
  const springsBack = yields ** 2 / (2 * stiffens);
  const spent = energy / 1000 / width - springsBack;
  if (spent <= 0) return before;
  return (Math.sqrt((yields + stiffens * before) ** 2 + 2 * stiffens * spent) - yields) / stiffens;
}

/** Shift of any point of the intact car in px. Writes into `into` to spare the memory. */
export function shiftAt({ shifts, halfLength, halfWidth }: Damage, x: number, y: number, into: Point): Point {
  const column = clamp(((x / halfLength + 1) / 2) * (COLUMNS - 1), 0, COLUMNS - 1);
  const row = clamp(((y / halfWidth + 1) / 2) * (ROWS - 1), 0, ROWS - 1);
  const c = Math.min(Math.floor(column), COLUMNS - 2);
  const r = Math.min(Math.floor(row), ROWS - 2);
  const [u, v] = [column - c, row - r];
  const at = (c * ROWS + r) * 2;
  const next = at + ROWS * 2;
  const mix = (i: number): number =>
    (shifts[at + i] * (1 - v) + shifts[at + 2 + i] * v) * (1 - u) + (shifts[next + i] * (1 - v) + shifts[next + 2 + i] * v) * u;
  into.x = mix(0);
  into.y = mix(1);
  return into;
}

/** The point of the intact car that now sits at x, y. */
export function unbend(damage: Damage, x: number, y: number, into: Point): Point {
  let [px, py] = [x, y];
  for (let i = 0; i < 12; i++) {
    shiftAt(damage, px, py, into);
    const [nx, ny] = [x - into.x, y - into.y];
    const settled = Math.abs(nx - px) + Math.abs(ny - py) < 0.1;
    [px, py] = [nx, ny];
    if (settled) break;
  }
  into.x = px;
  into.y = py;
  return into;
}

/** Number of the part at a place, given as shares of half the length and half the width. */
export function partAt(along: number, across: number): number {
  let row = 0;
  while (row < PART_ROWS.length && along < PART_ROWS[row]) row++;
  return row * 3 + (across < -PART_SIDE ? 0 : across > PART_SIDE ? 2 : 1);
}

export function depthOf({ depths }: Damage, part: Part): number {
  return depths[PARTS.indexOf(part)];
}

/**
 * Bends the car. Returns by how many px its hull drew back from what it hit, so that the car can be moved up to it: while
 * the nose folds, the rest of a real car keeps coming.
 */
export function crumple(damage: Damage, body: Body, blow: Blow, tough: number, engineBehind: boolean, random: Rng): number {
  const { shifts, halfLength, halfWidth } = damage;
  const { x, y, dx, dy, width } = blow;
  const metal = resistance(dx, dy, tough);
  const half = (width / 2) * M;
  const eachNode = (visit: (at: number, along: number, aside: number) => void): void => {
    for (let c = 0; c < COLUMNS; c++) {
      for (let r = 0; r < ROWS; r++) {
        const at = (c * ROWS + r) * 2;
        const px = ((c / (COLUMNS - 1)) * 2 - 1) * halfLength + shifts[at] - x;
        const py = ((r / (ROWS - 1)) * 2 - 1) * halfWidth + shifts[at + 1] - y;
        visit(at, px * dx + py * dy, Math.abs(px * dy - py * dx));
      }
    }
  };

  let before = 0;
  eachNode((at, along, aside) => {
    if (along < 0.3 * M && aside < half + 0.2 * M) before = Math.max(before, (shifts[at] * dx + shifts[at + 1] * dy) / M);
  });
  const most = Math.min((MOST_ENDS * 2 * halfLength) / Math.max(Math.abs(dx), 0.01), (MOST_SIDES * 2 * halfWidth) / Math.max(Math.abs(dy), 0.01)) / M;
  const depth = Math.min(crushDepth(metal, width, blow.energy, before), Math.max(most, before));
  const added = (depth - before) * M;
  if (added < 0.25) return 0;

  const zone = Math.max(metal.zone, depth * FOLDING) * M;
  const spread = half + (0.45 + depth * 0.6) * M;
  eachNode((at, along, aside) => {
    const push = added * clamp(1 - Math.max(along, 0) / zone, 0, 1) * (1 - smoothstep(half * 0.8, spread, aside));
    if (push === 0) return;
    const straight = push * (1 - random() * WRINKLES);
    const sideways = push * (random() - 0.5) * WRINKLES;
    shifts[at] = clamp(shifts[at] + straight * dx - sideways * dy, -MOST_ENDS * 2 * halfLength, MOST_ENDS * 2 * halfLength);
    shifts[at + 1] = clamp(shifts[at + 1] + straight * dy + sideways * dx, -MOST_SIDES * 2 * halfWidth, MOST_SIDES * 2 * halfWidth);
  });
  measure(damage);
  damage.wear = wearOf(damage, engineBehind);
  damage.version++;

  const reach = (): number => Math.max(...body.outline.map((p) => -(p.x * dx + p.y * dy)));
  const old = reach();
  reshapeBody(body, bentOutline(damage));
  return clamp(old - reach(), 0, added);
}

/** Depth of each part, between the mean and the worst of its nodes. */
function measure({ shifts, depths }: Damage): void {
  const sums = new Float32Array(PARTS.length);
  const worst = new Float32Array(PARTS.length);
  const counts = new Uint8Array(PARTS.length);
  for (let c = 0; c < COLUMNS; c++) {
    for (let r = 0; r < ROWS; r++) {
      const part = partAt((c / (COLUMNS - 1)) * 2 - 1, (r / (ROWS - 1)) * 2 - 1);
      const at = (c * ROWS + r) * 2;
      const depth = Math.hypot(shifts[at], shifts[at + 1]) / M;
      sums[part] += depth;
      worst[part] = Math.max(worst[part], depth);
      counts[part]++;
    }
  }
  for (let i = 0; i < depths.length; i++) depths[i] = (sums[i] / counts[i] + worst[i]) / 2;
}

function wearOf(damage: Damage, engineBehind: boolean): Wear {
  const ruin = (part: Part, [harmless, total]: readonly [number, number]): number =>
    clamp((depthOf(damage, part) - harmless) / (total - harmless), 0, 1);
  const engine = ruin(engineBehind ? 'boot' : 'bonnet', ENGINE_LIMITS);
  const [frontLeft, frontRight] = [ruin('wing_left', WHEEL_LIMITS), ruin('wing_right', WHEEL_LIMITS)];
  const [rearLeft, rearRight] = [ruin('quarter_left', WHEEL_LIMITS), ruin('quarter_right', WHEEL_LIMITS)];
  const wheels = frontLeft + frontRight + rearLeft + rearRight;
  const [flatFrontLeft, flatFrontRight, flatRearLeft, flatRearRight] = damage.flats;
  const [front, rear] = [flatFrontLeft + flatFrontRight, flatRearLeft + flatRearRight];
  return {
    power: engine >= 1 ? 0 : 1 - 0.75 * engine,
    frontGrip: (1 - 0.17 * (frontLeft + frontRight)) * (1 - FLAT_GRIP * front),
    rearGrip: (1 - 0.17 * (rearLeft + rearRight)) * (1 - FLAT_GRIP * rear),
    brakes: (1 - 0.1 * wheels) * (1 - 0.1 * (front + rear)),
    // A bent wheel or a flat tyre drags the car to its side.
    pull: (frontRight - frontLeft) * 0.014 + (flatFrontRight - flatFrontLeft) * FLAT_PULL + (flatRearRight - flatRearLeft) * FLAT_PULL * 0.4,
    rub: wheels * 0.03 + (front + rear) * FLAT_RUB,
  };
}

/** Convex hull of the bent outline, simple enough for quick collisions. */
function bentOutline(damage: Damage): Point[] {
  const { rest } = damage;
  const shift = { x: 0, y: 0 };
  const points = rest.flatMap((a, i) => {
    const b = rest[(i + 1) % rest.length];
    return [0, 0.25, 0.5, 0.75].map((t) => {
      const [x, y] = [lerp(a.x, b.x, t), lerp(a.y, b.y, t)];
      shiftAt(damage, x, y, shift);
      return { x: x + shift.x, y: y + shift.y };
    });
  });
  return simplify(convexHull(points), 10);
}

export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const chain = (list: readonly Point[]): Point[] => {
    const hull: Point[] = [];
    for (const p of list) {
      while (hull.length > 1) {
        const [a, b] = [hull[hull.length - 2], hull[hull.length - 1]];
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 1e-6) break;
        hull.pop();
      }
      hull.push(p);
    }
    return hull.slice(0, -1);
  };
  return [...chain(sorted), ...chain(sorted.reverse())];
}

/** Drops the corners that matter least, and all that nearly coincide. */
function simplify(hull: Point[], most: number): Point[] {
  const corners = [...hull];
  while (corners.length > 4) {
    let [least, which] = [Infinity, 0];
    corners.forEach((b, i) => {
      const area = signedArea([corners[(i + corners.length - 1) % corners.length], b, corners[(i + 1) % corners.length]]);
      if (area < least) [least, which] = [area, i];
    });
    if (corners.length <= most && least > 2) break;
    corners.splice(which, 1);
  }
  return corners;
}
