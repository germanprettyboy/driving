import { blots, colour, mix, noise, shade, type Texture } from './canvas.ts';

/** Pictures that the city is drawn with. */
export interface CityArt {
  /** Ground by name, such as `asphalt`. */
  ground: ReadonlyMap<string, Texture>;
  /** Props by their number in `CityIndex.props`; missing ones are still loading. */
  props: ReadonlyMap<number, { base: Texture; crown: Texture | null }>;
}

type Change = (value: number, x: number, y: number) => number;

function changed(source: Texture, change: Change, size = source.width): Texture {
  const pixels = new Uint32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) pixels[y * size + x] = change(source.pixels[(y % source.height) * source.width + (x % source.width)], x, y);
  }
  return { width: size, height: size, pixels };
}

/** Directions in which rows can run, as steps to the right and down, and how many pixels of the picture they stand for: with these numbers a turned picture still repeats without a seam. */
const WAYS = [[1, 0, 1, 1], [2, 1, 2, 2], [1, 1, 1.5, 1.5], [1, 2, 2, 2], [0, 1, 1, 1], [-1, 2, 2, 2], [-1, 1, 1.5, 1.5], [-2, 1, 2, 2]] as const;

/** A picture whose rows run another way. */
function turned(source: Texture, way: number): Texture {
  const [right, down, long, repeat] = WAYS[way];
  const [size, pixels] = [source.width, new Uint32Array((source.width * repeat) ** 2)];
  const wide = size * repeat;
  const within = (value: number): number => ((Math.floor(value) % size) + size) % size;
  for (let y = 0; y < wide; y++) {
    for (let x = 0; x < wide; x++) pixels[y * wide + x] = source.pixels[within((right * y - down * x) / long) * size + within((right * x + down * y) / long)];
  }
  return { width: wide, height: wide, pixels };
}

type Rgb = readonly [red: number, green: number, blue: number];

/** Gives a picture another average colour. Its pixels differ as much as before. */
function recoloured(source: Texture, colours: Rgb): Texture {
  const sums = [0, 0, 0];
  for (const value of source.pixels) for (let k = 0; k < 3; k++) sums[k] += (value >> (k * 8)) & 255;
  const factors = colours.map((wanted, k) => (wanted * source.pixels.length) / Math.max(sums[k], 1));
  const part = (value: number, k: number): number => Math.min(Math.round(((value >> (k * 8)) & 255) * factors[k]), 255) << (k * 8);
  return changed(source, (value) => ((value & 0xff000000) | part(value, 2) | part(value, 1) | part(value, 0)) >>> 0);
}

/** What was not measured, in colours that suit the rest. */
const PLAIN: Readonly<Record<string, Rgb>> = {
  asphalt: [114, 115, 114], gutter: [128, 126, 121], kerb: [176, 173, 163], pavement: [160, 158, 151], setts: [136, 132, 125], cobble: [128, 123, 116], concrete: [158, 157, 150],
};

/** Adds the kinds of ground that only a city needs, made from those that exist, all in the colours that the photos of this city show. */
export function groundArt(files: ReadonlyMap<string, Texture>, measured: Readonly<Record<string, Rgb>> = {}): Map<string, Texture> {
  const colours = { ...PLAIN, ...measured };
  const get = (name: string): Texture => {
    const found = made.get(name);
    if (!found) throw new Error(`ground/${name}.png is missing`);
    return found;
  };
  const made = new Map([...files].map(([name, picture]) => [name, colours[name] ? recoloured(picture, colours[name]) : picture]));
  made.set('cycle', changed(get('pavement'), (value) => mix(value, colour(0xa8503f), 0.6)));
  // Mown in stripes.
  made.set('pitch', changed(recoloured(get('grass'), colours.pitch ?? [96, 124, 66]), (value, x, y) => shade(value, ((x + y) % 160) < 80 ? 1.05 : 0.96)));
  // Hardly any sun gets down there, so that the gaps between the crowns are dark.
  made.set('forest', changed(get('grass'), (value, x, y) => {
    const leaf = noise(x >> 1, y >> 1);
    return shade(leaf > 0.86 ? colour(leaf > 0.93 ? 0x7a5a34 : 0x59452b) : mix(value, colour(0x3c4a2c), 0.55), 0.6);
  }));
  made.set('track', changed(recoloured(get('asphalt'), colours.track ?? [172, 88, 74]), (value, x, y) => shade(value, 0.95 + noise(x, y) * 0.1)));
  made.set('court', recoloured(get('sand'), colours.court ?? [190, 122, 84]));
  made.set('deck', get('concrete'));
  // Where a river falls over a weir.
  made.set('foam', changed(get('water'), (value, x, y) => mix(value, colour(0xe6efec), 0.35 + 0.5 * noise(x >> 1, y >> 2))));
  // Vegetables between bare earth, seen from a car's height above them.
  const beds = colours.greens;
  if (beds) made.set('greens', changed(get('greens'), (value) => mix(value, (255 << 24 | beds[2] << 16 | beds[1] << 8 | beds[0]) >>> 0, 0.55)));
  // Fields are ploughed along their longer side.
  for (const name of ['wheat', 'field']) for (let way = 1; way < WAYS.length; way++) made.set(`${name}/${way}`, turned(get(name), way));
  // Grass is never the same all over, so the city uses larger pieces with lighter and darker blots.
  for (const name of ['grass', 'meadow']) made.set(name, changed(get(name), (value, x, y) => shade(value, 0.93 + 0.14 * wrapped(x, y, 640)), 640));
  return made;
}

/** Blots that go on without a seam when the picture repeats. */
function wrapped(x: number, y: number, size: number): number {
  const [u, v] = [Math.min(x / 80, 1), Math.min(y / 80, 1)];
  const at = (dx: number, dy: number): number => blots(x + dx * size, y + dy * size, 80);
  return (at(0, 0) * u + at(1, 0) * (1 - u)) * v + (at(0, 1) * u + at(1, 1) * (1 - u)) * (1 - v);
}
