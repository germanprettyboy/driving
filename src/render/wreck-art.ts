import { clamp } from '../core/math.ts';
import { PIXELS_PER_METRE } from '../core/units.ts';
import { partAt, PARTS, shiftAt, unbend, type Damage } from '../physics/damage.ts';
import { GLOW, type Pixels } from './car-art.ts';

/** Px from one fold in the metal to the next. */
const FOLD_WIDTH = 5;
/** Metres after which a lamp behind the metal no longer shines. */
const LAMP_BREAKS = 0.3;
/** Metres of depth at which the damage plan shows a part in full red. */
const PLAN_RUINED = 0.6;

/** The same grain at the same spot of the car every time, 0 to 1. */
function grain(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

const empty = (width: number, height: number): Pixels => ({ width, height, rgba: new Uint8ClampedArray(width * height * 4) });

/** Bends a picture of an intact car. Folded metal gets creases, scratches down to bare metal, and a new dark edge. */
export function bendCar(car: Pixels, damage: Damage): Pixels {
  const { width, height, rgba } = car;
  const bent = empty(width, height);
  const from = { x: 0, y: 0 };
  const [here, beside] = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  const moved = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      unbend(damage, x + 0.5 - width / 2, y + 0.5 - height / 2, from);
      const [sx, sy] = [Math.floor(from.x + width / 2), Math.floor(from.y + height / 2)];
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
      const source = (sy * width + sx) * 4;
      if (rgba[source + 3] === 0) continue;
      shiftAt(damage, from.x, from.y, here);
      const shift = Math.hypot(here.x, here.y);
      // Metal creases where neighbouring points moved by different amounts.
      shiftAt(damage, from.x + 3, from.y, beside);
      let fold = Math.abs(beside.x - here.x) + Math.abs(beside.y - here.y) * 0.6;
      shiftAt(damage, from.x, from.y + 3, beside);
      fold = clamp((fold + Math.abs(beside.y - here.y) + Math.abs(beside.x - here.x) * 0.6) / 2.2, 0, 1);
      // Folds run across the push. They are measured on the bent car, so that they stay wide enough to see.
      const [px, py] = [x - width / 2, y - height / 2];
      const [ux, uy] = shift > 0.5 ? [here.x / shift, here.y / shift] : [1, 0];
      const across = px * uy - py * ux;
      const wave = px * ux + py * uy + Math.sin(across / 4.5) * 1.7 + Math.sin(across / 2.1 + 1) * 0.8;
      const place = ((wave % FOLD_WIDTH) + FOLD_WIDTH) % FOLD_WIDTH;
      const light = place < 1.4 ? 1 - fold * 0.55 : place > FOLD_WIDTH - 1.5 ? 1 + fold * 0.22 : 1 - fold * 0.14;
      // Paint is gone from the ridges here and there.
      const bare = fold > 0.35 && place > FOLD_WIDTH - 1.5 && grain(Math.floor(across / 3), Math.floor(wave / FOLD_WIDTH)) > 0.6;
      const to = (y * width + x) * 4;
      for (let i = 0; i < 3; i++) bent.rgba[to + i] = bare ? [142, 146, 154][i] : rgba[source + i] * light;
      bent.rgba[to + 3] = rgba[source + 3];
      moved[y * width + x] = shift > 1 ? 1 : 0;
    }
  }
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && bent.rgba[(y * width + x) * 4 + 3] > 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!moved[y * width + x] || (solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1))) continue;
      const at = (y * width + x) * 4;
      for (let i = 0; i < 3; i++) bent.rgba[at + i] *= 0.35;
    }
  }
  return bent;
}

/** Bends the shine of the brake lights with the tail and puts out what is broken. */
export function bendLights(lights: Pixels, damage: Damage): Pixels {
  const { width, height, rgba } = lights;
  const bent = empty(width, height);
  const shift = { x: 0, y: 0 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const source = (y * width + x) * 4;
      if (rgba[source + 3] === 0) continue;
      const [cx, cy] = [x + 0.5 - width / 2, y + 0.5 - height / 2];
      const part = partAt(-1, clamp(cy / (height / 2 - GLOW), -1, 1));
      if (damage.depths[part] > LAMP_BREAKS) continue;
      shiftAt(damage, cx, cy, shift);
      const [tx, ty] = [Math.round(x + shift.x), Math.round(y + shift.y)];
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
      const to = (ty * width + tx) * 4;
      if (rgba[source + 3] >= bent.rgba[to + 3]) for (let i = 0; i < 4; i++) bent.rgba[to + i] = rgba[source + i];
    }
  }
  return bent;
}

/**
 * The plan of a car for the HUD, nose up: its own outline as it is bent now in translucent white, parts divided by
 * firmer white lines, damaged ones turning red. Parts in `flashing` light up.
 */
export function drawPlan(car: Pixels, damage: Damage, scale: number, flashing: ReadonlySet<number> = new Set()): Pixels {
  const plan = empty(Math.ceil(car.height * scale) + 2, Math.ceil(car.width * scale) + 2);
  const parts = new Int8Array(plan.width * plan.height).fill(-1);
  const from = { x: 0, y: 0 };
  for (let y = 0; y < plan.height; y++) {
    for (let x = 0; x < plan.width; x++) {
      unbend(damage, (plan.height / 2 - y - 0.5) / scale, (x + 0.5 - plan.width / 2) / scale, from);
      const [sx, sy] = [Math.floor(from.x + car.width / 2), Math.floor(from.y + car.height / 2)];
      if (sx < 0 || sy < 0 || sx >= car.width || sy >= car.height || car.rgba[(sy * car.width + sx) * 4 + 3] < 128) continue;
      parts[y * plan.width + x] = partAt(from.x / damage.halfLength, from.y / damage.halfWidth);
    }
  }
  const partOf = (x: number, y: number): number => (x < 0 || y < 0 || x >= plan.width || y >= plan.height ? -1 : parts[y * plan.width + x]);
  for (let y = 0; y < plan.height; y++) {
    for (let x = 0; x < plan.width; x++) {
      const part = partOf(x, y);
      if (part < 0) continue;
      const [right, below] = [partOf(x + 1, y), partOf(x, y + 1)];
      const edge = right < 0 || below < 0 || partOf(x - 1, y) < 0 || partOf(x, y - 1) < 0;
      const line = edge || right !== part || below !== part;
      const harm = Math.sqrt(clamp(damage.depths[part] / PLAN_RUINED, 0, 1));
      const flash = flashing.has(part);
      const at = (y * plan.width + x) * 4;
      plan.rgba[at] = 255;
      plan.rgba[at + 1] = line || flash ? 255 : 255 - harm * 205;
      plan.rgba[at + 2] = line || flash ? 255 : 255 - harm * 215;
      plan.rgba[at + 3] = line ? 150 : flash ? 210 : 56 + harm * 110;
    }
  }
  // Burst tyres stand out beside the car.
  damage.flats.forEach((flat, i) => {
    if (flat === 0) return;
    const middle = Math.round(plan.height / 2 - (i < 2 ? 1 : -1) * 0.62 * damage.halfLength * scale);
    const left = i % 2 === 0 ? 0 : plan.width - 4;
    for (let y = middle - 4; y < middle + 4; y++) for (let x = left; x < left + 4; x++) plan.rgba.set([255, 74, 58, 235], (y * plan.width + x) * 4);
  });
  return plan;
}

/** Numbers of the parts that got deeper since `before` was noted. */
export function freshlyHit({ depths }: Damage, before: ArrayLike<number>): Set<number> {
  return new Set(PARTS.map((_, i) => i).filter((i) => depths[i] > (before[i] ?? 0) + 0.02));
}

/** Longest car that is shown at full size on the plan, in px. */
export const PLAN_LENGTH = 5 * PIXELS_PER_METRE;
