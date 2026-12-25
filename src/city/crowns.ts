import { noise, type Texture } from './canvas.ts';
import { TREE } from './tile.ts';

/** From dark to light, as 0xRRGGBB: two hues per tree, because no crown has just one. */
type Ramp = readonly [number, number, number];
const BROAD: readonly (readonly [Ramp, Ramp])[] = [
  [[0x244222, 0x427f3b, 0x74a16f], [0x395429, 0x6ca349, 0x93bd7a]],
  [[0x1f4a2a, 0x3f8a45, 0x79b273], [0x2f5a2a, 0x5f9f4a, 0x98c47c]],
  [[0x33482f, 0x5d8052, 0x8ea881], [0x46572f, 0x7d9a55, 0xa9bf85]],
  [[0x2a4a20, 0x4d8a35, 0x86b266], [0x3c5a22, 0x6fae3f, 0xa4cf74]],
  [[0x1e3a24, 0x376b3c, 0x6a946a], [0x2c4a2a, 0x4b7f45, 0x7fa876]],
];
const LIGHT: readonly (readonly [Ramp, Ramp])[] = [
  [[0x3f5c28, 0x74a044, 0xa9c77c], [0x4f6a2c, 0x8fb854, 0xc1da92]],
  [[0x46602e, 0x7f9f52, 0xb0c68a], [0x5a6a2e, 0x9cae57, 0xc9d596]],
];
const RED: readonly (readonly [Ramp, Ramp])[] = [
  [[0x2e1d26, 0x5e3444, 0x8d6070], [0x3a2622, 0x6f4638, 0x9d7562]],
  [[0x4a3a1e, 0x8c6f36, 0xbda066], [0x56401f, 0xa07c3a, 0xcdb077]],
];
const NEEDLES: readonly (readonly [Ramp, Ramp])[] = [
  [[0x0f2a24, 0x1f4f3d, 0x4f8a6d], [0x12302a, 0x2a5a48, 0x5f7d76]],
  [[0x1a241f, 0x35503f, 0x71907e], [0x222e25, 0x45604b, 0x84a08c]],
  [[0x132418, 0x2b4d30, 0x5f8a5d], [0x1b2c1c, 0x3a5d38, 0x77996c]],
];
const PALETTES: Record<number, typeof BROAD> = { [TREE.broad]: BROAD, [TREE.conifer]: NEEDLES, [TREE.light]: LIGHT, [TREE.red]: RED };

/** Shades per hue. */
const TONES = 10;
/** Where the light comes from: x, y and up. */
const SUN = [-0.62, -0.46, 0.635] as const;
/** So many different trees of one kind and size exist, and so many pictures are remembered. */
const VARIANTS = 4;
const MOST = 420;

const known = new Map<string, Texture>();

interface Ball {
  x: number;
  y: number;
  z: number;
  r: number;
  hue: 0 | 1;
  /** Lies deep inside, where little light gets. */
  deep?: boolean;
}

/** Twigs do not fill the whole circle around a tree. So much wider is the circle when they shall cover as much ground as was measured. */
const LOOSE = { leaves: 1.12, needles: 1.27 } as const;

/** How far the twigs of a crown reach from the stem, in px, if it covers as much ground as a circle of `width` px. */
export function reachOf(kind: number, width: number): number {
  return (width / 2) * (kind === TREE.conifer ? LOOSE.needles : LOOSE.leaves);
}

/** A crown that covers as much ground as a circle of `width` px, as seen from above. The same place always gets the same one. */
export function crownOf(kind: number, width: number, x: number, y: number): Texture {
  const palettes = PALETTES[kind] ?? BROAD;
  // Trees of one kind stand together in many streets.
  const palette = Math.floor((noise(Math.floor(x / 2600), Math.floor(y / 2600)) * 0.65 + noise(x, y) * 0.35) * palettes.length) % palettes.length;
  const variant = Math.floor(noise(y, x) * VARIANTS);
  const key = `${kind} ${palette} ${variant} ${width}`;
  let found = known.get(key);
  if (!found) {
    if (known.size >= MOST) known.delete(known.keys().next().value as string);
    const seed = kind * 977 + palette * 131 + variant * 17 + Math.round(width);
    const reach = reachOf(kind, width);
    found = render(kind === TREE.conifer ? needles(reach, seed) : leaves(reach, seed), reach * 2, palettes[palette]);
    known.set(key, found);
  }
  return found;
}

/** Clusters of leaves all over a dome with an uneven edge. */
function leaves(radius: number, seed: number): Ball[] {
  const size = 5 + radius * 0.07;
  const inner = radius - size * 0.75;
  const edge = (angle: number): number => {
    const at = (((angle / Math.PI / 2) % 1) + 1) % 1 * 9;
    const [a, b] = [noise(Math.floor(at), seed), noise((Math.floor(at) + 1) % 9, seed)];
    const t = at - Math.floor(at);
    return inner * (0.8 + 0.2 * (a + (b - a) * t * t * (3 - 2 * t)));
  };
  const balls: Ball[] = [];
  const inside = Math.round((radius / size) ** 2 * 0.55);
  for (let i = 0; i < inside; i++) {
    const angle = i * 2.39996;
    const reach = Math.sqrt((i + 0.5) / inside) * edge(angle) * 0.86;
    balls.push({ x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, z: 0, r: size * 1.7, hue: 0, deep: true });
  }
  const count = Math.round((radius / size) ** 2 * 2.5);
  for (let i = 0; i < count; i++) {
    // The golden angle spreads them evenly, a little chance makes them look grown.
    const away = Math.sqrt((i + 0.5) / count);
    const angle = i * 2.39996 + (noise(i, seed) - 0.5) * 0.9;
    const reach = Math.min(away * (0.94 + noise(seed, i) * 0.12), 1) * edge(angle);
    const r = size * (0.72 + noise(i + 71, seed) * 0.6);
    balls.push({ x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, z: Math.sqrt(Math.max(1 - (reach / radius) ** 2, 0)) * radius * 0.85 + noise(i, seed + 5) * size * 0.8, r, hue: noise(i + 13, seed + 3) < 0.6 ? 0 : 1 });
  }
  return balls;
}

/** Tiers of branches around a stem that is highest in the middle. */
function needles(radius: number, seed: number): Ball[] {
  const balls: Ball[] = [];
  const tiers = radius > 70 ? 5 : radius > 42 ? 4 : 3;
  for (let tier = 0; tier < tiers; tier++) {
    const share = 1 - tier / tiers;
    const arms = Math.round(7 + share * 5);
    const thick = 1.6 + radius * 0.125 * (0.6 + share * 0.4);
    for (let arm = 0; arm < arms; arm++) {
      const angle = ((arm + noise(arm, seed + tier) * 0.45) / arms + tier * 0.137) * Math.PI * 2;
      const long = radius * share * (0.8 + noise(tier, seed + arm) * 0.2);
      const steps = Math.max(Math.round(long / (thick * 0.5)), 3);
      const hue = noise(arm, seed + 7 + tier) < 0.65 ? 0 : 1;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        // Narrow at the stem, widest behind the middle, with a blunt tip.
        const r = Math.max(thick * (0.34 + 0.72 * Math.sin(Math.PI * Math.min(t * 0.86 + 0.1, 1))) * (0.84 + noise(k + arm * 9, seed + tier) * 0.32), 1.8);
        balls.push({ x: Math.cos(angle) * (long - thick * 0.3) * t, y: Math.sin(angle) * (long - thick * 0.3) * t, z: (1 - share) * radius * 1.5 + (1 - t) * radius * 0.45, r, hue });
      }
    }
  }
  balls.push({ x: 0, y: 0, z: radius * 1.5, r: 3 + radius * 0.05, hue: 1 });
  return balls;
}

function render(balls: readonly Ball[], width: number, ramps: readonly [Ramp, Ramp]): Texture {
  const size = Math.ceil(width) + 4;
  const middle = size / 2;
  const heights = new Float32Array(size * size).fill(-1e9);
  const tones = new Uint8Array(size * size);
  const shades = ramps.map((ramp) => Array.from({ length: TONES }, (_, i) => between(ramp, i / (TONES - 1))));
  for (const { x, y, z, r, hue, deep } of balls) {
    const [cx, cy] = [x + middle, y + middle];
    // How the crown as a whole turns to the light where the ball sits.
    const side = Math.hypot(x, y) / middle;
    const lit = side === 0 ? 0 : ((x * SUN[0] + y * SUN[1]) / Math.hypot(x, y)) * side;
    for (let row = Math.max(Math.floor(cy - r), 1); row < Math.min(Math.ceil(cy + r), size - 1); row++) {
      for (let column = Math.max(Math.floor(cx - r), 1); column < Math.min(Math.ceil(cx + r), size - 1); column++) {
        const [dx, dy] = [(column + 0.5 - cx) / r, (row + 0.5 - cy) / r];
        const rest = 1 - dx * dx - dy * dy;
        if (rest <= 0) continue;
        const up = Math.sqrt(rest);
        const at = row * size + column;
        const height = z + up * r;
        if (height <= heights[at]) continue;
        heights[at] = height;
        const light = deep ? 0.1 : 0.33 + 0.44 * (dx * SUN[0] + dy * SUN[1] + up * SUN[2]) + 0.46 * lit;
        tones[at] = 1 + hue * TONES + Math.min(Math.max(Math.floor(light * TONES), 0), TONES - 1);
      }
    }
  }
  const pixels = new Uint32Array(size * size);
  const rim = shades.map((ramp) => darker(ramp[0]));
  for (let row = 1; row < size - 1; row++) {
    for (let column = 1; column < size - 1; column++) {
      const at = row * size + column;
      const tone = tones[at];
      if (tone === 0) continue;
      const hue = tone > TONES ? 1 : 0;
      const open = tones[at - 1] === 0 || tones[at + 1] === 0 || tones[at - size] === 0 || tones[at + size] === 0;
      pixels[at] = open ? rim[hue] : shades[hue][(tone - 1) % TONES];
    }
  }
  return { width: size, height: size, pixels };
}

function between([low, mid, high]: Ramp, share: number): number {
  const [a, b, t] = share < 0.5 ? [low, mid, share * 2] : [mid, high, share * 2 - 1];
  const part = (shift: number): number => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  return ((255 << 24) | (part(0) << 16) | (part(8) << 8) | part(16)) >>> 0;
}

function darker(value: number): number {
  return ((255 << 24) | (((value >> 16) & 255) * 0.62 << 16) | (((value >> 8) & 255) * 0.62 << 8) | ((value & 255) * 0.62)) >>> 0;
}
