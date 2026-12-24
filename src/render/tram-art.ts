import { colour, mix, noise, shade, type Texture } from '../city/canvas.ts';
import type { TramKind } from '../city/tram-kinds.ts';

/** Colours of a tram seen from above. */
interface Livery {
  /** Around the windscreen, along the edge of the roof, the roof itself, and what stands on it, light and dark. */
  nose: number;
  edge: number;
  trim: number;
  roof: number;
  boxes: readonly number[];
}
const LIVERIES: Readonly<Record<string, Livery>> = {
  blue: { nose: 0x5b9ad6, edge: 0xe6ebee, trim: 0x3f7fc0, roof: 0x5a6068, boxes: [0x8d949b, 0x7b828a, 0x9ba1a6, 0x6c737b] },
  orange: { nose: 0xe79a2f, edge: 0xdfe4e8, trim: 0xe08a22, roof: 0x5b6676, boxes: [0x93a0ae, 0xb9c4cd, 0x7a8796, 0xa7b3be] },
  white: { nose: 0xd7dde0, edge: 0xe3e8ea, trim: 0x4f86b4, roof: 0x7d858c, boxes: [0xaab1b6, 0xc4cacd, 0x939aa0, 0xb6bcc0] },
};
const GLASS = 0x1d2a36;
const RUBBER = 0x33353a;
const DARK = 0x26282d;
/** Room between the ends of two parts in px. */
const GAP = 5;

/** What one part of a tram looks like from above, driving to the right. */
export function drawPart(kind: TramKind, index: number): Texture {
  const { parts, width: high, cabs } = kind;
  const part = parts[index];
  const livery = LIVERIES[kind.livery] ?? LIVERIES.blue;
  const isFront = index === 0;
  const isRear = index === parts.length - 1;
  // Half of the gap belongs to each part; at the ends of the tram there is none.
  const long = part.length;
  const [first, last] = [isRear || parts[index].coupled ? 1 : GAP / 2, long - 1 - (isFront || parts[index - 1].coupled ? 1 : GAP / 2)];
  const pixels = new Uint32Array(long * high);
  const middle = (high - 1) / 2;
  /** Half the width of the body at a place: rounded where the tram ends. */
  const cabin = 34;
  const halfAt = (x: number): number => {
    const full = middle;
    let half = full;
    for (const [isEnd, away] of [[isFront, last - x], [isRear, x - first]] as const) {
      if (away < 0) return -1;
      if (!isEnd) half = Math.min(half, away < 1.5 ? full - 1.5 : full);
      else if (away < cabin) half = Math.min(half, full * (0.6 + 0.4 * Math.sqrt(1 - (1 - away / cabin) ** 2)));
      else half = Math.min(half, full);
    }
    return half;
  };
  const put = (x: number, y: number, value: number): void => {
    if (x >= 0 && y >= 0 && x < long && y < high) pixels[Math.round(y) * long + Math.round(x)] = value;
  };
  for (let x = 0; x < long; x++) {
    const half = halfAt(x);
    if (half < 0) continue;
    const ends = [isFront ? last - x : Infinity, isRear ? x - first : Infinity];
    const end = Math.min(...ends);
    for (let y = 0; y < high; y++) {
      const off = Math.abs(y - middle);
      if (off > half + 0.3) continue;
      const rim = half - off;
      let value = rim < 1 ? livery.trim : rim < 4 ? livery.edge : livery.roof;
      if (rim >= 4 && rim < 5.2) value = 0x3e444c;
      if (end < cabin) {
        // Livery around the cab, the windscreen across it.
        const bow = end + (off * off) / 90;
        value = rim < 1 ? livery.trim : livery.nose;
        if (bow > 5 && bow < 15 && rim > 2.5) value = GLASS;
        else if (bow >= 15 && bow < 17 && rim > 2.5) value = 0x12181f;
        else if (bow >= 27 && rim >= 4) value = livery.roof;
      }
      const grain = 0.97 + noise(x + index * 311, y + 77) * 0.06;
      // The sides fall away from the light.
      pixels[y * long + x] = shade(colour(value), grain * (rim < 2 ? 0.86 : 1));
    }
    if (end > 5.5 && end < 8 && false) put(x, middle, colour(0xffffff));
  }
  machines(pixels, kind, index, livery, first + (isRear ? cabin + 2 : 5), last - (isFront ? cabin + 2 : 5));
  // The lamps below the windscreen; the line shows above it in yellow.
  for (const [isEnd, x, step] of [[isFront, last - 1, -1], [isRear, first + 1, 1]] as const) {
    if (!isEnd) continue;
    const isLit = x > long / 2;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 2; k++) for (let w = 0; w < 4; w++) put(x + step * k, middle + side * (8 + w), colour(isLit || cabs === 2 ? 0xf3f0dc : 0xb8322a));
    }
    if (isLit) for (let y = -9; y <= 9; y++) put(x + step * 18, middle + y, colour(Math.abs(y) % 4 === 3 ? 0x2a2410 : 0xd8a838));
  }
  return { width: long, height: high, pixels };
}

/** Machines on the roof: rows of flat boxes, some with fans, and the pantograph. */
function machines(pixels: Uint32Array, kind: TramKind, index: number, livery: Livery, from: number, to: number): void {
  const { parts, width: high } = kind;
  const part = parts[index];
  const long = part.length;
  const middle = (high - 1) / 2;
  const box = (x0: number, x1: number, half: number, value: number): void => {
    for (let x = Math.round(x0); x <= x1; x++) {
      for (let y = Math.ceil(middle - half); y <= middle + half; y++) {
        const [top, bottom] = [y - (middle - half) < 1.5, middle + half - y < 1.5];
        const [left, right] = [x - x0 < 1.5, x1 - x < 1.5];
        pixels[y * long + x] = shade(colour(value), top || left ? 1.16 : bottom || right ? 0.66 : 0.97 + noise(x, y + index * 53) * 0.06);
      }
    }
    for (let x = Math.round(x0) + 1; x <= x1 + 2 && x < to + 2; x++) {
      const y = Math.round(middle + half) + 1;
      pixels[y * long + x] = shade(pixels[y * long + x], 0.7);
    }
  };
  const fan = (cx: number, cy: number, r: number): void => {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        const away = Math.sqrt(x * x + y * y);
        if (away <= r) pixels[Math.round(cy + y) * long + Math.round(cx + x)] = colour(away > r - 1 ? 0x4a4f55 : (Math.round(Math.atan2(y, x) * 3) & 1) === 0 ? 0x22252a : 0x3a3f45);
      }
    }
  };
  const arm = part.pantograph ? Math.round((from + to) / 2) : null;
  let x = from + 3;
  let k = 0;
  while (x < to - 14) {
    const roll = noise(index * 17 + k * 5 + kind.length, kind.parts.length);
    const size = Math.min(26 + roll * 46, to - x - 2);
    const end = x + size;
    if (arm !== null && end > arm - 30 && x < arm + 30) {
      if (x < arm - 42) box(x, arm - 31, 14, livery.boxes[k % livery.boxes.length]);
      x = arm + 32;
      k++;
      continue;
    }
    if (size > 12) {
      const half = roll > 0.75 ? 11 : 14.5;
      box(x, end, half, livery.boxes[Math.floor(noise(k + 3, index * 7 + kind.length) * livery.boxes.length)]);
      if (size > 44) for (const place of [0.28, 0.72]) fan(x + size * place, middle, 7);
      else if (roll > 0.4) {
        // Ribs of a cooler.
        for (let rib = x + 5; rib < end - 4; rib += 4) for (let y = Math.ceil(middle - half + 4); y <= middle + half - 4; y++) pixels[y * long + Math.round(rib)] = shade(pixels[y * long + Math.round(rib)], 0.72);
      }
    }
    x = end + 4 + noise(k, index + 40) * 5;
    k++;
  }
  if (arm === null) return;
  // Insulators, the frame, the arm with its elbow, and the strip that touches the wire.
  for (const [dx, dy] of [[-20, -9], [-20, 9], [16, -9], [16, 9]]) for (let y = -2; y <= 1; y++) for (let i = -2; i <= 1; i++) pixels[Math.round(middle + dy + y) * long + arm + dx + i] = colour(0x7c3b2c);
  const line = (x0: number, y0: number, x1: number, y1: number, value: number, thick: number): void => {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
    for (let i = 0; i <= steps; i++) {
      for (let t = 0; t < thick; t++) {
        const at = Math.round(middle + y0 + ((y1 - y0) * i) / steps + t - (thick - 1) / 2) * long + Math.round(arm + x0 + ((x1 - x0) * i) / steps);
        pixels[at] = colour(value);
      }
    }
  };
  for (const side of [-9, 9]) line(-20, side, 16, side, 0x3a3d43, 2);
  line(-20, 0, 18, 0, 0x2c2f35, 4);
  line(-20, 0, 18, 0, 0x9aa1a8, 1);
  for (const at of [16, 20]) for (let y = -16; y <= 16; y++) pixels[Math.round(middle + y) * long + arm + at] = colour(Math.abs(y) > 13 ? 0x2c2f35 : at === 16 ? 0x1c1e22 : 0x6f767d);
}

/** The bellows between two parts, folds across, as wide as the tram and longer than the gap, so that no hole opens in a bend. */
export function drawJoint({ width }: TramKind): Texture {
  const [long, high] = [18, width - 6];
  const pixels = new Uint32Array(long * high);
  for (let y = 0; y < high; y++) {
    for (let x = 0; x < long; x++) {
      const rim = Math.min(y, high - 1 - y);
      pixels[y * long + x] = shade(colour(x % 4 < 2 ? RUBBER : 0x4b4e55), rim < 2 ? 0.7 : 1);
    }
  }
  return { width: long, height: high, pixels };
}

/** A coupling between two trams that run together. */
export function drawCoupling(): Texture {
  const [long, high] = [22, 8];
  const pixels = new Uint32Array(long * high).fill(colour(DARK));
  for (let x = 6; x < 16; x++) for (let y = 1; y < 7; y++) pixels[y * long + x] = colour(0x55595f);
  return { width: long, height: high, pixels };
}

/** Where the doors of a part are: distance from its middle, along the side, in px. */
export function doorsOf(kind: TramKind, index: number): number[] {
  const { length, doors } = kind.parts[index];
  const isFront = index === 0;
  const isRear = index === kind.parts.length - 1;
  // Not where the cabs are.
  const [from, to] = [-length / 2 + (isRear ? 44 : 16), length / 2 - (isFront ? 40 : 16)];
  return Array.from({ length: doors }, (_, i) => from + ((to - from) * (i + 0.5)) / doors);
}

/** One leaf of an open door with the lit step in front of it; both leaves are the same. */
export function drawDoor(livery: string): Texture {
  const [long, high] = [30, 5];
  const pixels = new Uint32Array(long * high);
  const { edge, trim } = LIVERIES[livery] ?? LIVERIES.blue;
  for (let x = 0; x < long; x++) {
    const isLeaf = x < 8 || x >= long - 8;
    for (let y = 0; y < high; y++) pixels[y * long + x] = isLeaf ? (y > 0 && y < 4 ? colour(y === 1 ? edge : mix(colour(trim), colour(GLASS), 0.5) & 0xffffff) : 0) : y < 3 ? colour(y === 2 ? 0x8b8f94 : 0xd9c98e) : 0;
  }
  return { width: long, height: high, pixels };
}
