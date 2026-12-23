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
  for (let x = 0; x < Math.round(width * TAIL); x++) {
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
  const inset = Math.round(height * 0.14);
  return [inset, height - inset - 7].flatMap((top) => Array.from({ length: 14 }, (_, i) => ({ x: 2 + (i % 2), y: top + (i >> 1) })));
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
