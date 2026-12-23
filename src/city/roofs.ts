import { blots, colour, mix, noise, shade, type Canvas } from './canvas.ts';
import { ROOF, type House } from './tile.ts';

/** Light comes from the north-west. */
const SUN = { x: -0.6, y: -0.8 };
/** Depth of a roof in px beyond which its middle is flat. */
const FLAT_FROM = 200;

const TILES = [0xb5583c, 0xa34a34, 0xc06a48, 0x94432f, 0xb0644a, 0x8a4a38, 0xa85a3a, 0x7a4a3c, 0x6b5a52, 0x59565a, 0x4f4d53, 0x9c5238];
const FLATS = [0x9a968c, 0x8b8a86, 0xa8a296, 0x77787a, 0x8f8b82, 0x6d6e72, 0xb0aa9c];
const METALS = [0xa9b0b6, 0x9aa3ab, 0xb8bab8, 0x8d9aa6, 0xa7a49c, 0x7f8f86, 0xc0c4c4];

/** One edge of a roof that its tiles slope down to. */
interface Eave {
  ax: number;
  ay: number;
  dx: number;
  dy: number;
  length: number;
  tone: number;
  /** Direction outwards. */
  nx: number;
  ny: number;
  slopes: boolean;
}

function edgesOf(house: House): Eave[] {
  const edges: Eave[] = [];
  house.rings.forEach((ring, number) => {
    let area = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
    }
    // Holes run the other way round than outlines, whatever that way is.
    const out = area > 0 === (number === 0) ? 1 : -1;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const length = Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]);
      if (length === 0) continue;
      const [dx, dy] = [(ring[j] - ring[i]) / length, (ring[j + 1] - ring[i + 1]) / length];
      const [nx, ny] = [dy * out, -dx * out];
      edges.push({ ax: ring[i], ay: ring[i + 1], dx, dy, length, nx, ny, tone: 1 + 0.17 * (nx * SUN.x + ny * SUN.y), slopes: !(number === 0 && house.gables[i / 2] === 1) });
    }
  });
  return edges;
}

/** The first corner of a house in px of the city, which gives it numbers of its own. */
export function roofCorner({ rings }: House, x: number, y: number): [number, number] {
  return rings.length > 0 ? [rings[0][0] + x, rings[0][1] + y] : [x, y];
}

/** Which tone a house gets when nobody mapped one: neighbours often look alike. */
function toneOf(house: House, x: number, y: number, tones: readonly number[]): number {
  if (house.tone >= 0) return tame(colour(house.tone));
  const [cx, cy] = roofCorner(house, x, y);
  const quarter = blots(cx, cy, 3600);
  const own = noise(Math.round(cx), Math.round(cy));
  const place = Math.floor((quarter * 0.7 + own * 0.5) * tones.length) % tones.length;
  return shade(colour(tones[place]), 0.94 + noise(Math.round(cy), Math.round(cx)) * 0.12);
}

export function drawRoof(canvas: Canvas, house: House, x: number, y: number): void {
  if (house.rings.length === 0) return;
  switch (house.kind) {
    case ROOF.pitched:
      return pitched(canvas, house, x, y, toneOf(house, x, y, TILES), 5, 7);
    case ROOF.church:
      return pitched(canvas, house, x, y, house.roll < 0.45 ? colour(0x6fa08c) : toneOf(house, x, y, [0x8f4a38, 0x55565c, 0x7a4434]), 7, 9);
    case ROOF.shed:
      return pitched(canvas, house, x, y, toneOf(house, x, y, [0x6e5a46, 0x7d6a54, 0x5f5a54, 0x8a5a44, 0x6d7466]), 6, 0);
    case ROOF.industry:
      return ribbed(canvas, house, x, y, toneOf(house, x, y, METALS));
    case ROOF.glass:
      return ribbed(canvas, house, x, y, colour(0xa9cfd6), true);
    case ROOF.canopy:
      return ribbed(canvas, house, x, y, toneOf(house, x, y, [0xc4c6c4, 0x9ba0a6, 0xb9a58c]));
    default:
      return flat(canvas, house, x, y, toneOf(house, x, y, FLATS), house.kind === ROOF.green);
  }
}

/** Mapped colours are often pure red or black, which no roof is. */
function tame(value: number): number {
  const [r, g, b] = [value & 255, (value >> 8) & 255, (value >> 16) & 255];
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (most - least > 105) return mix(value, colour(0x9a5a44), 0.75);
  if (most < 60) return colour(0x4a4a50);
  // Nobody has a turquoise or violet roof; copper is the only green one.
  if (b > r + 25 || g > r + 25) return mix(value, colour(0x66686c), 0.7);
  return value;
}

const CELL = 10;
const DARK = colour(0x3a3a3e);
const ZINC = colour(0x8d9298);

/** Tiles in rows, sloping down to every edge that is not a gable. Where slopes meet lies a ridge. */
function pitched(canvas: Canvas, house: House, x: number, y: number, base: number, row: number, column: number): void {
  const all = edgesOf(house);
  const edges = all.filter(({ slopes }) => slopes);
  const gables = all.filter(({ slopes }) => !slopes);
  if (edges.length === 0) return flat(canvas, house, x, y, base, false);
  const { pixels, size } = canvas;
  const top = shade(mix(base, colour(0x808080), 0.35), 1.05);
  // Only a few edges can be the nearest one anywhere within a small square.
  const columns = Math.ceil(size / CELL);
  const nearby: (Eave[] | undefined)[] = new Array(columns * columns);
  const nearestIn = (cell: number): Eave[] => {
    const [cx, cy] = [canvas.left + ((cell % columns) + 0.5) * CELL, canvas.top + (Math.floor(cell / columns) + 0.5) * CELL];
    const away = edges.map((edge) => distance(edge, cx, cy));
    const least = Math.min(...away) + CELL * 1.5 + 3;
    return (nearby[cell] = edges.filter((_, i) => away[i] <= least));
  };
  canvas.fill(house.rings, (at, from, to, line) => {
    const py = canvas.top + line + 0.5;
    const cells = Math.floor(line / CELL) * columns;
    for (let pixel = from; pixel < to; pixel++, at++) {
      const px = canvas.left + pixel + 0.5;
      const cell = cells + Math.floor(pixel / CELL);
      const near = nearby[cell] ?? nearestIn(cell);
      let best = 1e9;
      let second = 1e9;
      let edge = near[0];
      let other = near[0];
      for (let i = 0; i < near.length; i++) {
        const one = near[i];
        const away = distance(one, px, py);
        if (away >= second) continue;
        const alike = one.nx * edge.nx + one.ny * edge.ny;
        if (away < best) {
          if (alike < 0.97) {
            second = best;
            other = edge;
          }
          best = away;
          edge = one;
        } else if (alike < 0.97) {
          second = away;
          other = one;
        }
      }
      if (best > FLAT_FROM) {
        pixels[at] = shade(top, best < FLAT_FROM + 4 ? 1.14 : 0.95 + noise(px | 0, py | 0) * 0.08);
        continue;
      }
      if (best < 2.4) {
        pixels[at] = best < 1.2 ? DARK : ZINC;
        continue;
      }
      const t = (px - edge.ax) * edge.dx + (py - edge.ay) * edge.dy;
      // In front of a corner that points inwards both edges are equally far away; there is no ridge.
      let factor = 1.2;
      if (!(second - best < 3 && other !== edge && t > 1 && t < edge.length - 1)) {
        factor = edge.tone;
        const course = Math.floor(best / row);
        const down = best - course * row;
        if (down < 1.1) factor *= 0.78;
        else if (down > row - 1.1) factor *= 1.07;
        if (column > 0) {
          const place = (t + (course & 1) * column * 0.5) / column;
          const tile = Math.floor(place);
          if ((place - tile) * column < 1) factor *= 0.9;
          factor *= 0.96 + noise(tile + edge.ax, course + edge.ay) * 0.09;
        }
        // Moss and dirt gather towards the gutter.
        if (best < 40) factor *= 0.95;
      }
      pixels[at] = shade(base, factor);
    }
  });
  // Gables end in a strip of metal; party walls in a low wall.
  for (const { ax, ay, dx, dy, length } of gables) {
    canvas.bar(ax, ay, ax + dx * length, ay + dy * length, 2.2, 0, (at, from, to) => pixels.fill(shade(base, 0.62), at, at + to - from));
    canvas.bar(ax, ay, ax + dx * length, ay + dy * length, 1, 0, (at, from, to) => pixels.fill(shade(base, 1.22), at, at + to - from));
  }
}

function distance({ ax, ay, dx, dy, length }: Eave, x: number, y: number): number {
  const [px, py] = [x - ax, y - ay];
  const t = px * dx + py * dy;
  if (t <= 0) return Math.sqrt(px * px + py * py);
  if (t >= length) return Math.sqrt((px - dx * length) ** 2 + (py - dy * length) ** 2);
  return Math.abs(px * dy - py * dx);
}

/** The longest edge of a house gives the direction of seams and ribs. */
function direction(house: House): { x: number; y: number } {
  const longest = edgesOf(house).reduce((a, b) => (b.length > a.length ? b : a));
  return { x: longest.dx, y: longest.dy };
}

function flat(canvas: Canvas, house: House, x: number, y: number, base: number, green: boolean): void {
  const { pixels } = canvas;
  const { x: dx, y: dy } = direction(house);
  canvas.fill(house.rings, (at, from, to, line) => {
    const py = canvas.top + line + y;
    for (let pixel = from; pixel < to; pixel++, at++) {
      const px = canvas.left + pixel + x;
      const grain = noise(px, py);
      if (green) {
        const plant = blots(px, py, 26) * 0.6 + blots(py, px, 9) * 0.4;
        const tone = plant > 0.62 ? 0x8a7a4a : plant > 0.45 ? 0x7d8f4e : 0x66803f;
        pixels[at] = shade(colour(tone), 0.88 + grain * 0.22);
        continue;
      }
      let value = shade(base, 0.96 + grain * 0.07 + (blots(px, py, 60) - 0.5) * 0.1);
      const across = ((px * dy - py * dx) % 44 + 44) % 44;
      if (across < 1) value = shade(value, 0.9);
      pixels[at] = value;
    }
  });
  const inner = house.kind === ROOF.green ? colour(0xa9a498) : shade(base, 0.72);
  const rim = (half: number, value: number, dx_ = 0, dy_ = 0): void => {
    for (const { ax, ay, dx: ex, dy: ey, length, nx, ny } of edgesOf(house)) {
      const [sx, sy] = [ax - nx * dx_ + dy_, ay - ny * dx_ + dy_];
      canvas.bar(sx, sy, sx + ex * length, sy + ey * length, half, half * 0.4, (at, from, to) => {
        for (const end = at + to - from; at < end; at++) if (pixels[at] !== 0) pixels[at] = value;
      });
    }
  };
  rim(4, inner, 9);
  rim(4.5, colour(0xcdc8bb), 4);
  rim(1.4, colour(0x55534f), 0);
}

/** Sheet metal in ribs, with a ridge along the middle, or panes of glass. */
function ribbed(canvas: Canvas, house: House, x: number, y: number, base: number, glass = false): void {
  const { pixels } = canvas;
  const { x: dx, y: dy } = direction(house);
  let [low, high] = [Infinity, -Infinity];
  for (const ring of house.rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const across = ring[i + 1] * dx - ring[i] * dy;
      [low, high] = [Math.min(low, across), Math.max(high, across)];
    }
  }
  // Wide halls have several roofs side by side.
  const spans = Math.max(Math.round((high - low) / 420), 1);
  const wide = (high - low) / spans;
  const bright = 1 + 0.13 * (dy * SUN.x - dx * SUN.y);
  const dim = 2 - bright;
  canvas.fill(house.rings, (at, from, to, line) => {
    const py = canvas.top + line + 0.5;
    for (let pixel = from; pixel < to; pixel++, at++) {
      const px = canvas.left + pixel + 0.5;
      const across = (((py * dx - px * dy - low) % wide) + wide) % wide;
      const along = px * dx + py * dy;
      const rib = ((along % (glass ? 22 : 9)) + (glass ? 22 : 9)) % (glass ? 22 : 9);
      let value = shade(base, across < wide / 2 ? bright : dim);
      if (glass) {
        value = shade(value, 0.94 + blots(px + x, py + y, 30) * 0.16);
        if (rib < 1.5 || across % 30 < 1.5) value = colour(0x6f8a90);
      } else {
        if (rib < 1.2) value = shade(value, 0.84);
        else if (rib < 2.4) value = shade(value, 1.08);
        // Strips of light plastic let daylight in.
        const bay = ((along % 260) + 260) % 260;
        if (bay > 118 && bay < 142 && across > wide * 0.12 && across < wide * 0.88 && Math.abs(across - wide / 2) > 14 && wide > 160) value = mix(value, colour(0xd9e6e2), 0.6);
      }
      if (Math.abs(across - wide / 2) < 2.5) value = shade(base, 1.18);
      else if (across < 2 || across > wide - 2) value = shade(base, 0.6);
      pixels[at] = value;
    }
  });
  for (const { ax, ay, dx: ex, dy: ey, length } of edgesOf(house)) {
    canvas.bar(ax, ay, ax + ex * length, ay + ey * length, 2.5, 1, (at, from, to) => {
      for (const end = at + to - from; at < end; at++) if (pixels[at] !== 0) pixels[at] = shade(base, 0.55);
    });
  }
}
