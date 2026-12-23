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

/** Adds the kinds of ground that only a city needs, made from those that exist. */
export function groundArt(files: ReadonlyMap<string, Texture>): Map<string, Texture> {
  const get = (name: string): Texture => {
    const found = files.get(name);
    if (!found) throw new Error(`ground/${name}.png is missing`);
    return found;
  };
  const made = new Map(files);
  made.set('cycle', changed(get('pavement'), (value) => mix(value, colour(0x9c4f43), 0.6)));
  // Mown in stripes.
  made.set('pitch', changed(get('grass'), (value, x, y) => shade(mix(value, colour(0x5f9a45), 0.55), ((x + y) % 160) < 80 ? 1.06 : 0.96)));
  made.set('forest', changed(get('grass'), (value, x, y) => {
    const leaf = noise(x >> 1, y >> 1);
    return leaf > 0.86 ? colour(leaf > 0.93 ? 0x7a5a34 : 0x59452b) : shade(mix(value, colour(0x3c4a2c), 0.55), 0.9);
  }));
  made.set('track', changed(get('asphalt'), (value, x, y) => shade(mix(value, colour(0xa8503c), 0.8), 0.94 + noise(x, y) * 0.1)));
  made.set('court', changed(get('asphalt'), (value) => mix(value, colour(0xb06a44), 0.75)));
  made.set('deck', get('concrete'));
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
