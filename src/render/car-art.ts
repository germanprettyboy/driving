/** Pictures of cars as plain pixels. Files show cars from above with the nose up; the game wants them facing right. */
export interface Pixels {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

type Colour = readonly [red: number, green: number, blue: number];

/** Brake lights shine this far beyond the car. */
export const GLOW = 5;
/** Share of the length in which tail lamps are searched. */
const TAIL = 0.14;
const LIT: Colour = [255, 58, 40];
const CORE: Colour = [255, 176, 150];
const OUTLINE: Colour = [21, 21, 27];
const NOSE: Colour = [240, 240, 232];
const LAMP: Colour = [196, 34, 40];

/** One colour per class for cars whose art is still missing. */
const BLANK_COLOURS: readonly Colour[] = [
  [96, 128, 160], [150, 116, 84], [104, 136, 104], [168, 140, 72], [132, 104, 148],
  [152, 92, 92], [84, 140, 140], [124, 124, 132], [168, 112, 68], [120, 132, 88],
];

function blank(width: number, height: number): Pixels {
  return { width, height, rgba: new Uint8ClampedArray(width * height * 4) };
}

function put({ width, rgba }: Pixels, x: number, y: number, [red, green, blue]: Colour, alpha = 255): void {
  const at = (y * width + x) * 4;
  rgba[at] = red;
  rgba[at + 1] = green;
  rgba[at + 2] = blue;
  rgba[at + 3] = alpha;
}

/** Turns a picture by 90 degrees clockwise. Every pixel stays intact. */
export function turnRight(source: Pixels): Pixels {
  const turned = blank(source.height, source.width);
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const from = (y * source.width + x) * 4;
      const to = (x * turned.width + (source.height - 1 - y)) * 4;
      for (let i = 0; i < 4; i++) turned.rgba[to + i] = source.rgba[from + i];
    }
  }
  return turned;
}

/** Finds the tail lamps of a car that faces right: strong red near its rear end. */
export function tailLamps({ width, height, rgba }: Pixels): { x: number; y: number }[] {
  const lamps: { x: number; y: number }[] = [];
  let painted = 0;
  // Pictures of long vehicles have an empty margin.
  let left = 0;
  while (left < width / 2 && !Array.from({ length: height }, (_, y) => rgba[(y * width + left) * 4 + 3]).some((alpha) => alpha >= 128)) left++;
  for (let x = left; x < left + Math.round((width - left * 2) * TAIL); x++) {
    for (let y = 0; y < height; y++) {
      const at = (y * width + x) * 4;
      const [red, green, blue, alpha] = rgba.subarray(at, at + 4);
      if (alpha < 128) continue;
      painted++;
      // Lamp glass leans towards pink, orange and brown paint does not.
      if (red > 100 && green < red * 0.42 && blue >= green && blue < red * 0.45) lamps.push({ x, y });
    }
  }
  // With red paint the whole tail matches, and with odd lamps nothing does. Then two plain lamps do the job.
  if (lamps.length >= 4 && lamps.length < painted * 0.3) return lamps;
  const rows = Array.from({ length: height }, (_, y) => y).filter((y) => rgba[(y * width + left + 3) * 4 + 3] >= 128);
  const [top, bottom] = [rows[0] ?? 0, (rows.at(-1) ?? height - 1) + 1];
  const inset = Math.round((bottom - top) * 0.14);
  return [top + inset, bottom - inset - 7].flatMap((from) => Array.from({ length: 14 }, (_, i) => ({ x: left + 2 + (i % 2), y: from + (i >> 1) })));
}

/**
 * Finds where the exhaust ends on a car that faces right. Tailpipes in the picture stick out behind the bumper as separate
 * spots; where the picture shows none, they end under the bumper at the usual places.
 */
export function exhaustTips({ width, height, rgba }: Pixels): { x: number; y: number }[] {
  const solid = (x: number, y: number): boolean => rgba[(y * width + x) * 4 + 3] >= 128;
  const tail = (y: number): number => {
    let x = 0;
    while (x < width - 1 && !solid(x, y)) x++;
    return x;
  };
  const ends = Array.from({ length: height }, (_, y) => tail(y));
  const last = Math.min(...ends);
  const spots: { from: number; to: number }[] = [];
  ends.forEach((x, y) => {
    if (x !== last) return;
    const spot = spots.at(-1);
    // Double tailpipes share one flame.
    if (spot && y - spot.to <= 3) spot.to = y;
    else spots.push({ from: y, to: y });
  });
  if (spots.length > 1) return spots.map(({ from, to }) => ({ x: last, y: Math.round((from + to) / 2) }));
  return [0.27, 0.73].map((share) => Math.round((height - 1) * share)).map((y) => ({ x: ends[y], y }));
}

/** Shining brake lights to lay over the car, larger than the car by `GLOW` on every side. */
export function brakeLights(car: Pixels): Pixels {
  const lights = blank(car.width + GLOW * 2, car.height + GLOW * 2);
  const lamps = tailLamps(car);
  const lit = new Set(lamps.map(({ x, y }) => y * car.width + x));
  for (const { x, y } of lamps) {
    for (let dy = -GLOW; dy <= GLOW; dy++) {
      for (let dx = -GLOW; dx <= GLOW; dx++) {
        const strength = Math.round(105 * (1 - Math.hypot(dx, dy) / (GLOW + 0.5)));
        const [px, py] = [x + dx + GLOW, y + dy + GLOW];
        if (strength > lights.rgba[(py * lights.width + px) * 4 + 3]) put(lights, px, py, LIT, strength);
      }
    }
  }
  for (const { x, y } of lamps) {
    const inside = lit.has(y * car.width + x + 1) && lit.has((y + 1) * car.width + x) && lit.has((y - 1) * car.width + x);
    put(lights, x + GLOW, y + GLOW, inside ? CORE : LIT);
  }
  return lights;
}

/** The same size as brake lights, but dark. */
export function unlit({ width, height }: Pixels): Pixels {
  return blank(width + GLOW * 2, height + GLOW * 2);
}

/** Stands in for missing art: a plain box, facing right, with a bright nose and red lamps. */
export function blankCar(length: number, width: number, group: number): Pixels {
  const car = blank(Math.round(length), Math.round(width));
  const paint = BLANK_COLOURS[group % BLANK_COLOURS.length];
  for (let y = 0; y < car.height; y++) {
    for (let x = 0; x < car.width; x++) {
      const edge = x === 0 || y === 0 || x === car.width - 1 || y === car.height - 1;
      const lamp = x < 4 && (y < 9 || y >= car.height - 9);
      put(car, x, y, edge ? OUTLINE : x >= car.width - 7 ? NOSE : lamp ? LAMP : paint);
    }
  }
  return car;
}

/** Props carry their shadow in the picture. Whatever drives gets a real one instead. */
export function withoutShadow({ width, height, rgba }: Pixels): Pixels {
  const plain = { width, height, rgba: new Uint8ClampedArray(rgba) };
  for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] < 200) plain.rgba.fill(0, i, i + 4);
  return plain;
}

/** Hue in turns, saturation, and brightness from 0 to 1. */
function toHsv(red: number, green: number, blue: number): [hue: number, saturation: number, value: number] {
  const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)];
  const span = most - least;
  if (span === 0) return [0, 0, most / 255];
  const sector = most === red ? (green - blue) / span : most === green ? 2 + (blue - red) / span : 4 + (red - green) / span;
  return [((sector / 6) + 1) % 1, span / most, most / 255];
}

function fromHsv(hue: number, saturation: number, value: number): Colour {
  const channel = (n: number): number => {
    const k = (n + hue * 6) % 6;
    return Math.round((value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return [channel(5), channel(3), channel(1)];
}

/** Paints: hue, saturation and brightness as factors of the shade that a pixel has. Most people buy something grey. */
const PAINTS: readonly (readonly [hue: number, saturation: number, dark: number, bright: number])[] = [
  [0, 0.03, 0.42, 0.97], [0.6, 0.06, 0.28, 0.74], [0, 0.05, 0.08, 0.3], [0.61, 0.72, 0.2, 0.62], [0.995, 0.82, 0.25, 0.74], [0.36, 0.55, 0.14, 0.42], [0.09, 0.3, 0.3, 0.78],
];

/** The same car in another colour: only what has the colour of the paint changes, so that glass, seats and lamps stay. */
export function repaintCar(car: Pixels, paint: number): Pixels {
  const [hue, saturation, dark, bright] = PAINTS[(paint - 1) % PAINTS.length];
  const { width, height, rgba } = car;
  const bins = new Float64Array(24);
  let [grey, all] = [0, 0];
  const shades: number[] = [];
  const hsv = (i: number): [number, number, number] => toHsv(rgba[i], rgba[i + 1], rgba[i + 2]);
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const [h, s, v] = hsv(i);
    if (v < 0.16) continue;
    all++;
    if (s < 0.2) grey++;
    else bins[Math.floor(h * 24)] += s * v;
  }
  const main = (bins.indexOf(Math.max(...bins)) + 0.5) / 24;
  const isGrey = grey > all * 0.55;
  const isPaint = (h: number, s: number, v: number): boolean => {
    if (isGrey) return s < 0.2 && v > 0.3;
    const away = Math.abs(((h - main + 1.5) % 1) - 0.5);
    return s > 0.24 && v > 0.12 && away < 0.075;
  };
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const [h, s, v] = hsv(i);
    if (isPaint(h, s, v)) shades.push(v);
  }
  shades.sort((a, b) => a - b);
  const [low, high] = [shades[Math.floor(shades.length * 0.03)] ?? 0, shades[Math.floor(shades.length * 0.97)] ?? 1];
  const painted = { width, height, rgba: new Uint8ClampedArray(rgba) };
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const [h, s, v] = hsv(i);
    if (!isPaint(h, s, v)) continue;
    const share = Math.max(0, Math.min(1.1, (v - low) / Math.max(high - low, 0.05)));
    painted.rgba.set(fromHsv(hue, saturation, Math.min(dark + (bright - dark) * share, 1)), i);
  }
  return painted;
}
