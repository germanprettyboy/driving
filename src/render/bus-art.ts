import { colour, noise, shade, type Texture } from '../city/canvas.ts';
import { BUS_ART } from '../city/bus-kinds.ts';
import { drawBellows, drawDoor, RoofPen } from './roof-pen.ts';

/** Colours of a bus seen from above: the roof, its rim, the panel with the coolers and the strips around it, the ends. */
interface Livery {
  roof: number;
  rim: number;
  panel: number;
  strip: number;
  nose: number;
  tail: number;
  /** Boxes of the cooler. */
  box: number;
}

/** As they look on the official aerial photos: white against the heat, the colours of the company along the edges. */
const LIVERIES: Readonly<Record<string, Livery>> = {
  blue: { roof: 0xe8e6de, rim: 0x3f86c4, panel: 0x3b94c8, strip: 0x55666b, nose: 0x3f86c4, tail: 0x3f86c4, box: 0x7fb6d6 },
  orange: { roof: 0xe3e5e4, rim: 0xd9dcdd, panel: 0xa9b3ba, strip: 0x6b747b, nose: 0xe08a22, tail: 0x3a679f, box: 0xc4ccd0 },
  white: { roof: 0xe6e4dc, rim: 0xc9ccca, panel: 0xc2c8c8, strip: 0x8b9294, nose: 0xd3d6d4, tail: 0xc4c8c6, box: 0xd8dbd8 },
};
const GLASS = 0x1d2a36;
const HATCH = 0x33383a;
const LAMP = 0xc42228;
/** Px that the mirrors stick out in front. */
const MIRROR = 4;

export function isBusArt(sprite: string): boolean {
  return sprite.startsWith(BUS_ART);
}

/** What a sprite name such as `buses/blue front 210` stands for. */
function read(sprite: string): { livery: Livery; colours: string; what: string; long: number } {
  const [colours, what, long] = sprite.slice(BUS_ART.length).split(' ');
  return { livery: LIVERIES[colours] ?? LIVERIES.white, colours, what, long: Number(long) };
}

/** A bus, or the front or rear part of one, from above and driving to the right. The picture is a little wider than the bus because of the mirrors. */
export function drawBus(sprite: string, wide: number): Texture {
  const { livery, what, long } = read(sprite);
  const pen = new RoofPen(long, wide + MIRROR * 2, long);
  const { middle } = pen;
  const half = (wide - 1) / 2;
  const [hasNose, hasTail] = [what === 'whole' || what === 'front', what !== 'front'];
  for (let x = 0; x < long; x++) {
    const [ahead, back] = [long - 1 - x, x];
    // Corners are rounded, more in front than at the back.
    const corner = (away: number, reach: number, least: number): number => (away < reach ? half * (least + (1 - least) * Math.sqrt(1 - (1 - away / reach) ** 2)) : half);
    const widest = Math.min(hasNose ? corner(ahead, 11, 0.74) : corner(ahead, 3, 0.94), hasTail ? corner(back, 6, 0.86) : corner(back, 3, 0.94));
    for (let y = 0; y < pen.high; y++) {
      const off = Math.abs(y - middle);
      if (off > widest + 0.3) continue;
      const rim = widest - off;
      let value = rim < 1 || ahead < 1 || back < 1 ? shade(colour(livery.rim), 0.62) : rim < 3 ? colour(livery.rim) : colour(livery.roof);
      if (hasNose && ahead >= 1) {
        // The windscreen bends around the front, with a band of colour behind it.
        const bow = ahead + (off * off) / 150;
        if (bow < 9 && rim > 1.5) value = bow < 3 ? shade(colour(livery.nose), 0.9) : colour(bow > 7.5 ? 0x12181f : GLASS);
        else if (bow < 15) value = colour(livery.nose);
      }
      if (hasTail && back >= 1 && back < 5) value = colour(livery.tail);
      // The sides fall away from the light.
      pen.put(x, y, shade(value, (0.97 + noise(x + long * 7, y + 131) * 0.05) * (y > middle && rim < 2 ? 0.84 : 1)));
    }
  }
  const [from, to] = [hasTail ? 6 : 3, long - (hasNose ? 17 : 4)];
  machines(pen, livery, from, to, half);
  if (hasTail) {
    for (const side of [-1, 1]) for (let k = 1; k < 3; k++) for (let w = 0; w < 6; w++) pen.put(k, middle + side * (half - 4 - w), colour(LAMP));
  }
  if (hasNose) {
    for (const side of [-1, 1]) {
      for (let k = 1; k < 3; k++) for (let w = 0; w < 5; w++) pen.put(long - 1 - k, middle + side * (half * 0.74 - 3 - w), colour(0xf3f0dc));
      // Mirrors on arms in front of the corners.
      for (let k = 0; k < 5; k++) for (let w = 0; w < MIRROR; w++) pen.put(long - 9 + k, middle + side * (half + 1 + w), colour(k === 0 || w === MIRROR - 1 ? 0x14171b : 0x3a4046));
    }
    // The number of the line.
    for (let y = -10; y <= 10; y++) pen.put(long - 11, middle + y, colour(Math.abs(y) % 5 === 4 ? 0x2a2410 : 0xd8a838));
  }
  return pen.texture;
}

/** The cooler between two strips, a hatch in front of it and one behind. */
function machines(pen: RoofPen, livery: Livery, from: number, to: number, half: number): void {
  const room = to - from;
  const [centre, size] = [from + room * 0.5, Math.min(27, room * 0.17)];
  const [first, last] = [Math.round(centre - size), Math.round(centre + size)];
  const { middle } = pen;
  const inner = half - 3;
  const fill = (x0: number, x1: number, high: number, value: number, cy = middle): void => {
    for (let x = x0; x <= x1; x++) for (let y = Math.ceil(cy - high); y <= cy + high; y++) pen.put(x, y, shade(colour(value), 0.96 + noise(x, y + 17) * 0.07));
  };
  fill(first, last, inner, livery.panel);
  for (const [a, b] of [[first - 8, first - 1], [last + 1, last + 8]]) fill(a, b, inner, livery.strip);
  pen.box(first + 5, last - 5, inner * 0.56, livery.box, last);
  const fans = size > 22 ? 3 : 2;
  for (let k = 0; k < fans; k++) pen.fan(centre + (k - (fans - 1) / 2) * 15, middle, 6);
  for (const x of [from + room * 0.14, to - room * 0.12]) {
    fill(Math.round(x - 8), Math.round(x + 8), 6, 0xb9bbb6);
    fill(Math.round(x - 7), Math.round(x + 7), 5, HATCH);
  }
}

/** What joins the two parts of a bus: bellows, or the bar of a real trailer. */
export function drawBusJoint(sprite: string, wide: number, long: number): Texture {
  if (read(sprite).what === 'bellows') return drawBellows(wide - 5, long + 6);
  const pixels = new Uint32Array((long + 6) * 12);
  for (let x = 0; x < long + 6; x++) for (let y = 0; y < 12; y++) if (y > 3 && y < 8) pixels[y * (long + 6) + x] = colour(y === 4 ? 0x5b6066 : 0x2c2f33);
  return { width: long + 6, height: 12, pixels };
}

export function drawBusDoor(sprite: string): Texture {
  const { livery } = read(sprite);
  return drawDoor(livery.roof, livery.panel);
}
