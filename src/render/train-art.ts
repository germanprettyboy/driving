import { colour, noise, shade, type Texture } from '../city/canvas.ts';
import type { Nose, TrainPart } from '../city/train-kinds.ts';
import { drawDoor, RoofPen } from './roof-pen.ts';

/** Colours of a car seen from above: the sides that show beside the roof and how many px of them, the roof, the machines on it, and around the cab. */
interface Paint {
  side: number;
  rim: number;
  roof: number;
  boxes: readonly number[];
  nose: number;
}

/** Compared with the aerial photos: most roofs are grey, whatever the train is painted. */
const PAINTS: Readonly<Record<string, Paint>> = {
  red: { side: 0xb8242b, rim: 6, roof: 0x9ba5aa, boxes: [0x8a959b, 0x6f7a81, 0xb3bcc0, 0x7e898f, 0xa5afb4], nose: 0xb8242b },
  crimson: { side: 0xa91f27, rim: 5, roof: 0x868e93, boxes: [0x9ba3a8, 0x757e84, 0xabb3b7, 0x666f75], nose: 0xb0222a },
  sky: { side: 0x3f86bd, rim: 5, roof: 0xb4bcc0, boxes: [0xd2d8da, 0x98a2a8, 0xc3cacd, 0x868f95], nose: 0xe3e7e8 },
  white: { side: 0xdde2e4, rim: 5, roof: 0x9fa8ad, boxes: [0xc4cbce, 0x8b949a, 0xb1babe, 0x7a848a], nose: 0xe6eaeb },
  ruby: { side: 0x7b1a22, rim: 5, roof: 0x5d6165, boxes: [0x73787c, 0x4e5256, 0x83888c], nose: 0x8d1d26 },
  pearl: { side: 0xc9cecf, rim: 5, roof: 0xa3a8a8, boxes: [0xbcc1c1, 0x8b9091], nose: 0xd3d8d9 },
  express: { side: 0xe2e5e4, rim: 4, roof: 0xdcddd8, boxes: [0xb9bbb7, 0xcacbc6], nose: 0xeceeec },
  blue: { side: 0x2f66a8, rim: 5, roof: 0xa9b1b5, boxes: [0xc3cacd, 0x929ba0], nose: 0x3a70b0 },
};
const GLASS = 0x1b2630;
const SEAM = 0x51575c;
/** Px between the ends of two cars. */
const GAP = 10;
/** How many px a nose takes to reach the full width, and what share of it it starts with. */
const NOSES: Readonly<Record<Nose, readonly [long: number, tip: number]>> = { none: [1, 1], round: [30, 0.62], flat: [9, 0.84], sharp: [112, 0.3] };
/** From the nose to the windscreen and to the end of the cab in px. */
const SCREENS: Readonly<Record<Nose, readonly [from: number, to: number, cab: number]>> = { none: [0, 0, 0], round: [7, 19, 40], flat: [3, 8, 22], sharp: [58, 96, 118] };

/** What a car of a train looks like from above, running to the right. */
export function drawCar({ length, width, livery, ends: [front, rear], roof, arm, doors, look }: TrainPart): Texture {
  const paint = PAINTS[livery] ?? PAINTS.red;
  const pen = new RoofPen(length, width, [...look].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 997, 7));
  const { pixels, middle } = pen;
  const [first, last] = [rear === 'none' ? GAP / 2 : 1, length - 1 - (front === 'none' ? GAP / 2 : 1)];
  const slim = (nose: Nose, away: number): number => {
    const [long, tip] = NOSES[nose];
    if (nose === 'none') return away < 2 ? 1 - 1.5 / middle : 1;
    return away >= long ? 1 : tip + (1 - tip) * Math.sqrt(1 - (1 - away / long) ** 2);
  };
  for (let x = Math.ceil(first); x <= last; x++) {
    const [ahead, behind] = [last - x, x - first];
    const half = middle * Math.min(slim(front, ahead), slim(rear, behind));
    for (let y = 0; y < width; y++) {
      const off = Math.abs(y - middle);
      const rim = half - off;
      if (rim < -0.3) continue;
      let value = rim < paint.rim ? paint.side : rim < paint.rim + 1 && roof === 'machines' ? SEAM : paint.roof;
      for (const [nose, away] of [[front, ahead], [rear, behind]] as const) {
        const [from, to, cab] = SCREENS[nose];
        // The windscreen bends around the cab.
        const bow = away + (off * off) / (nose === 'sharp' ? 22 : 80);
        if (away < cab && rim < 900) value = bow >= cab - 6 && rim >= paint.rim ? paint.roof : paint.nose;
        if (bow >= from && bow < to && rim > (nose === 'sharp' ? 5 : 2.5)) value = bow > to - 2 ? 0x11171d : GLASS;
      }
      // Roofs fall off to both sides, smooth ones more so.
      const curve = (off / middle) ** 2;
      const light = (roof === 'machines' ? 1.02 - 0.1 * curve : 1.06 - 0.26 * curve) * (rim < 1 ? 0.72 : 1) * (0.975 + noise(x + width, y + 77) * 0.05);
      pixels[y * length + x] = shade(colour(value), light);
    }
  }
  const [from, to] = [first + (rear === 'none' ? 5 : SCREENS[rear][2] + 4), last - (front === 'none' ? 5 : SCREENS[front][2] + 4)];
  if (roof === 'machines') machines(pen, paint, from, to, arm, doors === 0);
  else smooth(pen, paint, from, to, arm, roof === 'ribbed');
  for (const [nose, x, step] of [[front, last - 2, -1], [rear, first + 2, 1]] as const) {
    if (nose === 'none') continue;
    const away = middle * NOSES[nose][1] * 0.72;
    for (const side of [-1, 1]) for (let k = 0; k < 2; k++) for (let w = 0; w < 4; w++) pen.put(x + step * k, middle + side * (away - 1.5 + w), colour(0xe9ecec));
  }
  return pen.texture;
}

/** Rows of boxes from end to end, some with fans or ribs. An engine has pantographs at both ends, of which one is down. */
function machines(pen: RoofPen, { boxes }: Paint, from: number, to: number, arm: boolean, isEngine: boolean): void {
  const arms = !arm ? [] : isEngine ? [from + 42, to - 42] : [from + (to - from) * 0.24];
  const wide = pen.high / 2 - 9;
  let x = from + 2;
  for (let k = 0; x < to - 16; k++) {
    const roll = noise(k * 7 + 3, Math.round(from) + pen.long);
    let end = Math.min(x + 34 + roll * 92, to - 3);
    const clash = arms.find((at) => end > at - 30 && x < at + 32);
    if (clash !== undefined) {
      if (clash - 34 - x > 14) pen.box(x, clash - 34, wide - 2, boxes[k % boxes.length], to);
      x = clash + 34;
      continue;
    }
    if (to - end < 18) end = to - 3;
    const half = roll > 0.8 ? wide - 7 : wide;
    pen.box(x, end, half, boxes[Math.floor(noise(k + 11, pen.long) * boxes.length)], to);
    if (end - x > 62 && roll > 0.62) for (const place of [0.26, 0.74]) pen.fan(x + (end - x) * place, pen.middle, 9);
    else if (roll > 0.2) pen.ribs(x + 6, end - 5, half - 5);
    x = end + 5 + noise(k, 40) * 6;
  }
  arms.forEach((at, i) => {
    if (i === 0) pen.pantograph(Math.round(at), 19);
    // The other one lies flat on the roof.
    else for (const side of [-12, -4, 4, 12]) pen.line(at, -22, side, 22, side * 0.5, 0x4a4f54, 2);
  });
}

/** Hatches, aerials, and the cooler of the air conditioning; coaches have ribs along their roof and vents in the middle. */
function smooth(pen: RoofPen, { boxes }: Paint, from: number, to: number, arm: boolean, isRibbed: boolean): void {
  const { middle, pixels, long } = pen;
  const wide = middle - 8;
  if (isRibbed) {
    for (let y = Math.ceil(middle - wide); y <= middle + wide; y += 4) for (let x = Math.round(from); x < to; x++) pen.tint(x, y, 0.9);
    for (let x = from + 90; x < to - 30; x += 74) pen.fan(Math.round(x), middle, 4);
    pen.box(from + 6, from + 62, wide - 3, boxes[0], to);
    pen.ribs(from + 14, from + 56, wide - 8, 5, 0.8);
    return;
  }
  // Seams across the roof.
  for (let x = from + 60; x < to - 20; x += 96) for (let y = Math.ceil(middle - wide - 2); y <= middle + wide + 2; y++) pixels[y * long + Math.round(x)] = shade(pixels[y * long + Math.round(x)], 0.93);
  const cooler = (x0: number, x1: number, half: number): void => {
    pen.box(x0, x1, half, 0x5b6064, to);
    pen.ribs(x0 + 3, x1 - 2, half - 3, 4, 0.55);
  };
  if (arm) {
    cooler(from + 84, from + 214, wide - 4);
    pen.pantograph(Math.round(from + 36), 19);
  } else {
    pen.box(from + 8, from + 58, wide - 2, boxes[0], to);
    pen.ribs(from + 16, from + 52, wide - 8, 6, 0.8);
    cooler(to - 62, to - 22, wide - 6);
  }
  for (const share of [0.55, 0.72]) {
    const x = Math.round(from + (to - from) * share);
    for (const side of [-1, 1]) for (let k = -7; k <= 7; k++) pixels[Math.round(middle + side * 6) * long + x + k] = colour(0x6a6f72);
    for (let y = -6; y <= 6; y++) pixels[Math.round(middle + y) * long + x] = colour(0x6a6f72);
  }
}

/** Where the doors of a car are: distance from its middle along the side in px. Long coaches have them at their ends, others spread them out. */
export function doorPlaces({ length, doors, roof, ends: [front, rear] }: TrainPart): number[] {
  if (roof !== 'machines' && doors === 2) return [-length / 2 + (rear === 'none' ? 40 : 150), length / 2 - (front === 'none' ? 40 : 150)];
  const [from, to] = [-length / 2 + (rear === 'none' ? 18 : 52), length / 2 - (front === 'none' ? 18 : 52)];
  return Array.from({ length: doors }, (_, i) => from + ((to - from) * (i + 0.5)) / doors);
}

export function drawTrainDoor(livery: string): Texture {
  const { side, roof } = PAINTS[livery] ?? PAINTS.red;
  return drawDoor(roof, side);
}
