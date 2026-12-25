import { arrow, bicycle, wheelchair, type Arrow, type Shapes } from '../markings/symbols.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { CityArt } from './art.ts';
import { blots, Canvas, colour, noise, shade, type Texture } from './canvas.ts';
import { crownOf, reachOf } from './crowns.ts';
import { drawHedge, hedgeOf, shadeHedge, type Hedge } from './hedges.ts';
import { hillLight, shadeHills } from './hills.ts';
import { drawOverhead, isBoard, isHung, shadeOverhead } from './overhead.ts';
import { drawRoof } from './roofs.ts';
import { HEIGHT, shadowOf, SUN } from './shadow.ts';
import { toneOf, wayOf, type GroundPatch, type Stroke, type Tile, type TileProp, type TileTree } from './tile.ts';
import { stemOf } from './trees.ts';

/** Edge length of one picture. */
export const BLOCK = 500;
/** Height of the crown of a small tree above the ground in px, as far as its shadow is concerned, and at which part of its height the crown of a large one is widest. */
const TREE = 26;
const WIDEST = 0.62;
const DECK = 80;
/** How dark a shadow is. */
const SHADED = 0.66;
/** The largest picture reaches further: a block needs everything whose middle is this close. */
export const REACH = 330;
/** How far away the shadow of the tallest tree may lie. */
const SHADOW_REACH = 70;

/**
 * How much a pixel covers tells the shader what it is, see `render/stage-shader.ts`. Nothing shines through by that, because
 * colours are not multiplied with it and nothing lies below. Crowns let a hint of the ground through that nobody sees.
 */
const WATER = 224;
const HARD = 240;
const LEAVES = 250;
const MATERIALS: Readonly<Record<string, number>> = {
  water: WATER, shallows: WATER, foam: WATER, asphalt: HARD, setts: HARD, cobble: HARD, paving: HARD, concrete: HARD, pavement: HARD, cycle: HARD,
};
const made = (value: number, material: number): number => ((value & 0xffffff) | (material << 24)) >>> 0;

const WHITE = colour(0xe8e8e0);
/** Width of the kerb, and of the gutter in front of it, in px. */
const KERB = 5;
/** How far behind its edge another street has to begin for the two to be one, in px. */
const BEYOND = 3;

interface Look {
  /** Width in px. */
  width: number;
  /** Dash and gap in px. */
  dash?: readonly [number, number];
  colour?: number;
  wear?: number;
}

/** Half the gauge, width of a rail, sleepers, and colours of what runs on rails. */
interface Rails {
  half: number;
  sleepers: boolean;
  dark: number;
  light: number;
}
const RAILS: Record<string, Rails> = {
  rail: { half: (1.435 / 2) * M, sleepers: true, dark: 0x57504a, light: 0xc3c8ce },
  rail_metre: { half: (1 / 2) * M, sleepers: true, dark: 0x57504a, light: 0xc3c8ce },
  tram: { half: (1.435 / 2) * M, sleepers: false, dark: 0x25262a, light: 0x9aa0a8 },
  tram_metre: { half: (1 / 2) * M, sleepers: false, dark: 0x25262a, light: 0x9aa0a8 },
};

/** Things that stand upright: half their thickness, the colours of side and top, and how far their shadow falls. */
const BARRIERS: Record<string, readonly [half: number, dark: number, light: number, high: number]> = {
  fence: [1.5, 0x4c5a4c, 0x7f917f, 10], rail_fence: [1.5, 0x55585f, 0x9aa0a8, 10], wall: [4.5, 0x6b675f, 0xb4aea2, 16], vines: [8, 0x26381d, 0x4a6b33, 24],
  guard: [3, 0x565b66, 0xc9ced6, 8], parapet: [5, 0x5f5d5a, 0xb9b5ab, 0], tunnel_wall: [7, 0x3b3a3d, 0x77746d, 0], portal: [12, 0x4b4842, 0xa9a497, 0],
  noise_wall: [4, 0x4a5148, 0x8f9a86, 34], kerb: [2.5, 0x77756f, 0xb5b2a9, 2],
};

const LOOKS: Record<string, Look> = {
  centre: { width: 3, dash: [3 * M, 6 * M] },
  centre_solid: { width: 3 },
  lane: { width: 3, dash: [3 * M, 6 * M] },
  lane_solid: { width: 3 },
  edge: { width: 3 },
  motorway_lane: { width: 3, dash: [6 * M, 12 * M] },
  motorway_edge: { width: 6 },
  motorway_left: { width: 3 },
  rural_lane: { width: 3, dash: [4 * M, 8 * M] },
  rural_edge: { width: 3 },
  rural_centre: { width: 3, dash: [4 * M, 8 * M] },
  cycle_line: { width: 3, dash: [M, M] },
  cycle_solid: { width: 5 },
  block_line: { width: 6, dash: [3 * M, 3 * M] },
  motorway_block: { width: 6, dash: [6 * M, 6 * M] },
  stop: { width: 0.5 * M },
  yield: { width: 0.5 * M, dash: [0.5 * M, 0.25 * M] },
  furt: { width: 3, dash: [0.5 * M, 0.2 * M] },
  cycle_furt: { width: 5, dash: [0.5 * M, 0.2 * M] },
  zebra: { width: 4 * M, dash: [0.5 * M, 0.5 * M] },
  bay: { width: 2 },
  // As they are seen on photos beside what the rules ask for: warning lines, those in front of a junction, those that lead across one, and bars.
  warn: { width: 3, dash: [3 * M, 1.5 * M] },
  rural_warn: { width: 3, dash: [4 * M, 2 * M] },
  junction_line: { width: 3, dash: [3 * M, 3 * M] },
  guide: { width: 3, dash: [1.5 * M, 1.5 * M] },
  bar: { width: 0.5 * M },
  chalk: { width: 2, wear: 0.02 },
};

/** A row of solar panels as seen from above, and the width of one of them, in px. */
const PANEL = 64;
const MODULE = 21;

/** Goes along a line and hands out its pieces, or its dashes. */
function along(points: Int32Array, dash: readonly [number, number] | undefined, piece: (ax: number, ay: number, bx: number, by: number) => void): void {
  const period = dash ? dash[0] + dash[1] : 0;
  let gone = 0;
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
    const length = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
    if (length === 0) continue;
    if (!dash) piece(ax, ay, bx, by);
    else {
      const [fx, fy] = [(bx - ax) / length, (by - ay) / length];
      for (let start = -(gone % period); start < length; start += period) {
        const [from, to] = [Math.max(start, 0), Math.min(start + dash[0], length)];
        if (to > from) piece(ax + fx * from, ay + fy * from, ax + fx * to, ay + fy * to);
      }
    }
    gone += length;
  }
}

/** Hands out the edges of an area, but not those where the tile was cut out. */
function outline(rings: readonly Int32Array[], edge: (ax: number, ay: number, bx: number, by: number) => void): void {
  const isCut = (a: number, b: number): boolean => a === b && (a < 0 || a > 10_000);
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = i + 2 === ring.length ? 0 : i + 2;
      if (!isCut(ring[i], ring[j]) && !isCut(ring[i + 1], ring[j + 1])) edge(ring[i], ring[i + 1], ring[j], ring[j + 1]);
    }
  }
}

/** What is painted on the street under a name of the index, in px to the right and ahead of the driver who reads it. */
function painted(kind: string): Shapes {
  if (kind === 'bicycle') return bicycle();
  if (kind === 'wheelchair') return wheelchair();
  // Arrows for fast roads are half as long again.
  const long = kind.endsWith('_long');
  return arrow((long ? kind.slice(0, -5) : kind) as Arrow, long ? 7.5 : 5);
}

function darken(canvas: Canvas, at: number, from: number, to: number, strength: number): void {
  for (const end = at + to - from; at < end; at++) canvas.pixels[at] = shade(canvas.pixels[at], strength);
}

/** Neighbouring tiles, as steps of columns and rows, whose things may reach into a block. */
export function besideBlock(left: number, top: number, size: number): [dx: number, dy: number][] {
  const steps = (at: number): number[] => [0, ...(at < REACH ? [-1] : []), ...(at + BLOCK > size - REACH ? [1] : [])];
  return steps(top).flatMap((dy) => steps(left).map((dx): [number, number] => [dx, dy])).filter(([dx, dy]) => dx !== 0 || dy !== 0);
}

export class CityDrawer {
  private readonly tile: Tile;
  private readonly art: CityArt;
  /** Corner of the tile in px of the city. */
  private x: number;
  private y: number;
  private lastDark: { left: number; top: number; dark: Uint8Array | null } | null = null;
  private readonly light: Float32Array | null;

  constructor(tile: Tile, size: number, art: CityArt, light = hillLight(tile.heights)) {
    this.tile = tile;
    this.art = art;
    this.light = light;
    this.x = tile.column * size;
    this.y = tile.row * size;
  }

  /** The same tile with things of a neighbour that reach into a block, so that no crown ends where a tile does. */
  withThings(from: CityDrawer, left: number, top: number): CityDrawer {
    const [dx, dy] = [from.x - this.x, from.y - this.y];
    const guests = <T extends { x: number; y: number }>(list: readonly T[]): T[] =>
      list.filter(({ x, y }) => x + dx > left - REACH && y + dy > top - REACH && x + dx < left + BLOCK + REACH && y + dy < top + BLOCK + REACH).map((one) => ({ ...one, x: one.x + dx, y: one.y + dy }));
    const [props, trees]: [TileProp[], TileTree[]] = [guests(from.tile.props), guests(from.tile.trees)];
    if (props.length + trees.length === 0) return this;
    const both = new CityDrawer({ ...this.tile, props: [...this.tile.props, ...props], trees: [...this.tile.trees, ...trees] }, 0, this.art, this.light);
    [both.x, both.y] = [this.x, this.y];
    return both;
  }

  /** Everything that lies or stands on the ground. With `inside` the tunnels below it instead. */
  ground(left: number, top: number, inside = false): Uint32Array {
    const canvas = new Canvas(BLOCK, left, top, true);
    if (inside) {
      canvas.pixels.fill(colour(0x0c0c0f));
      this.patches(canvas, -1);
      this.lines(canvas, -1);
      return canvas.pixels;
    }
    const square = [left, top, left + BLOCK, top, left + BLOCK, top + BLOCK, left, top + BLOCK];
    canvas.texture([square], this.texture('grass'), this.x, this.y);
    this.patches(canvas, 0);
    this.lines(canvas, 0);
    this.eaves(canvas);
    this.things(canvas);
    if (this.light) shadeHills(canvas.pixels, BLOCK, left, top, this.light, (alpha) => alpha !== WATER);
    if (this.tile.decks.length > 0) {
      // Its own ramp carries on at the same height, no shadow falls there.
      const ramps = new Uint8Array(BLOCK * BLOCK);
      canvas.fill(this.tile.ups, (at, from, to) => ramps.fill(1, at, at + to - from));
      canvas.fill(this.tile.decks, (at, from, to) => {
        for (const end = at + to - from; at < end; at++) if (ramps[at] === 0) canvas.pixels[at] = shade(canvas.pixels[at], 0.62);
      }, DECK * SUN.x, DECK * SUN.y);
      this.patches(canvas, 1);
      this.lines(canvas, 1);
    }
    return canvas.pixels;
  }

  /** Numbers of all things that show in a block, or could. */
  kindsAt(left: number, top: number, reach: number): Set<number> {
    const kinds = new Set<number>();
    for (const { kind, x, y } of this.tile.props) if (x > left - reach && y > top - reach && x < left + BLOCK + reach && y < top + BLOCK + reach) kinds.add(kind);
    return kinds;
  }

  private texture(name: string): Texture {
    return this.art.ground.get(name) ?? (this.art.ground.get('grass') as Texture);
  }

  private patches(canvas: Canvas, level: number): void {
    const near = this.tile.ground.filter(({ level: own, bounds }) => own === level && canvas.touches(bounds, KERB + 2));
    const streets = near.filter(({ street, kerbed }) => street && kerbed);
    let ahead = streets.length;
    for (const patch of near) {
      const isStreet = patch.street && patch.kerbed;
      if (patch.kerbed && !isStreet && level === 0) this.kerb(canvas, patch.rings);
      this.cover(canvas, patch);
      // No kerb runs across a street where the next one begins, so the stones along their edges wait until all of them are there.
      if (isStreet && --ahead === 0) this.edges(canvas, streets, level);
    }
  }

  private cover(canvas: Canvas, { surface, tone, rings }: GroundPatch): void {
    const { pixels } = canvas;
    const way = wayOf(tone);
    canvas.texture(rings, this.texture(way > 0 && (surface === 'wheat' || surface === 'field') ? `${surface}/${way}` : surface), this.x, this.y, 1);
    const tint = toneOf(tone);
    if (tint) canvas.fill(rings, (at, from, to) => { for (const end = at + to - from; at < end; at++) pixels[at] = tinted(pixels[at], tint); });
    const material = MATERIALS[surface];
    if (material) canvas.fill(rings, (at, from, to) => { for (const end = at + to - from; at < end; at++) pixels[at] = made(pixels[at], material); });
    if (surface === 'asphalt') this.wearOff(canvas, rings);
  }

  private kerb(canvas: Canvas, rings: readonly Int32Array[]): void {
    const texture = this.texture('kerb');
    outline(rings, (ax, ay, bx, by) => canvas.bar(ax, ay, bx, by, KERB, KERB * 0.35, (at, from, to, row) => {
      for (let column = from; column < to; column++, at++) canvas.pixels[at] = this.stone(canvas, texture, column, row);
    }));
  }

  /** The kerbs of streets and the gutters in front of them, but not where another street lies behind the edge, or the same one goes on over a bridge. */
  private edges(canvas: Canvas, streets: readonly GroundPatch[], height: number): void {
    const [kerb, gutter] = [this.texture('kerb'), this.texture('gutter')];
    // Which street lies where, a little farther than the picture reaches.
    const margin = KERB + BEYOND + 1;
    const map = new Canvas(canvas.size + 2 * margin, canvas.left - margin, canvas.top - margin, true, false);
    const { labels, size } = map;
    const mark = (rings: readonly Int32Array[], label: number): void => map.fill(rings, (at, from, to) => labels.fill(label, at, at + to - from));
    for (const { street, kerbed, open, level, rings, bounds } of this.tile.ground) if ((street && kerbed && level !== height || open && level === height) && canvas.touches(bounds, margin)) mark(rings, 255);
    streets.forEach(({ rings }, i) => mark(rings, (i % 254) + 1));
    streets.forEach(({ surface, rings }, i) => {
      const own = (i % 254) + 1;
      outline(rings, (ax, ay, bx, by) => {
        const length = Math.hypot(bx - ax, by - ay) || 1;
        const [nx, ny] = [-(by - ay) / length, (bx - ax) / length];
        canvas.bar(ax, ay, bx, by, KERB, KERB * 0.35, (at, from, to, row) => {
          for (let column = from; column < to; column++, at++) {
            const label = labels[(row + margin) * size + column + margin];
            if (label === own ? surface !== 'asphalt' : label !== 0) continue;
            const away = (column + 0.5 + canvas.left - ax) * nx + (row + 0.5 + canvas.top - ay) * ny;
            // What lies a little beyond the edge.
            const shift = (label === own ? -1 : 1) * Math.sign(away) * BEYOND - away;
            const beyond = labels[Math.floor(row + 0.5 + ny * shift + margin) * size + Math.floor(column + 0.5 + nx * shift + margin)];
            if (beyond === 0 || label === 0 && beyond === own) canvas.pixels[at] = this.stone(canvas, label === 0 ? kerb : gutter, column, row);
          }
        });
      });
    });
  }

  private stone(canvas: Canvas, { width, height, pixels }: Texture, column: number, row: number): number {
    return made(pixels[((this.y + canvas.top + row) % height) * width + ((this.x + canvas.left + column) % width)], HARD);
  }

  /** Patches and cracks of a street that has seen some winters. */
  private wearOff(canvas: Canvas, rings: readonly Int32Array[]): void {
    canvas.fill(rings, (at, from, to, row) => {
      const y = this.y + canvas.top + row;
      for (let column = from; column < to; column++, at++) {
        const x = this.x + canvas.left + column;
        const old = blots(x, y, 190);
        if (old > 0.62) canvas.pixels[at] = shade(canvas.pixels[at], old > 0.7 ? 0.93 : 0.97);
        else if (old < 0.3) canvas.pixels[at] = shade(canvas.pixels[at], 1.05);
      }
    });
  }

  private lines(canvas: Canvas, level: number): void {
    const { pixels } = canvas;
    const plain = (value: number, wear = 0.05) => (at: number, from: number, to: number, row: number): void => {
      for (let column = from; column < to; column++, at++) {
        if (noise(this.x + canvas.left + column, this.y + canvas.top + row) >= wear) pixels[at] = value;
      }
    };
    const tall: Stroke[] = [];
    for (const stroke of this.tile.strokes) {
      const { style, level: own, points, bounds } = stroke;
      if (own !== level || !canvas.touches(bounds, 90)) continue;
      const look = LOOKS[style];
      if (style === 'furrow') {
        along(points, undefined, (ax, ay, bx, by) => canvas.bar(ax, ay, bx, by, 5, 1.5, (at, from, to) => darken(canvas, at, from, to, 0.86)));
        continue;
      }
      if (style === 'panels') {
        this.panels(canvas, points);
        continue;
      }
      if (!look) {
        if (RAILS[style]) this.rails(canvas, points, RAILS[style]);
        else if (!isHung(style)) tall.push(stroke);
        continue;
      }
      const span = plain(look.colour ?? WHITE, look.wear);
      const flat = style === 'zebra' || style === 'stop' || style === 'yield' || style === 'furt' || style === 'cycle_furt';
      along(points, look.dash, (ax, ay, bx, by) => canvas.bar(ax, ay, bx, by, look.width / 2, flat ? 0 : look.dash ? 0 : 0.6, span));
    }
    for (const { kind, level: own, x, y, angle } of this.tile.symbols) {
      if (own !== level || isBoard(kind) || !canvas.touches({ minX: x, minY: y, maxX: x, maxY: y }, 110)) continue;
      const [fx, fy] = [Math.cos(angle), Math.sin(angle)];
      for (const shape of painted(kind)) {
        canvas.fill([shape.flatMap(({ x: right, y: forward }) => [x + fx * forward - fy * right, y + fy * forward + fx * right])], plain(WHITE));
      }
    }
    for (const stroke of tall) if (!hedgeOf(stroke.style)) this.barrier(canvas, stroke);
    for (const { hedge, points } of this.hedges(tall)) along(points, undefined, (ax, ay, bx, by) => drawHedge(canvas, hedge, ax, ay, bx, by, this.x, this.y));
  }

  /** A long table of solar panels in a field, two modules deep. */
  private panels(canvas: Canvas, points: Int32Array): void {
    const [glass, shine, frame] = [colour(0x2f4263), colour(0x3b5277), colour(0x93a0b3)];
    along(points, undefined, (ax, ay, bx, by) => canvas.bar(ax + 14 * SUN.x, ay + 14 * SUN.y, bx + 14 * SUN.x, by + 14 * SUN.y, PANEL / 2, 0, (at, from, to) => darken(canvas, at, from, to, 0.7)));
    let gone = 0;
    along(points, undefined, (ax, ay, bx, by) => {
      const length = Math.hypot(bx - ax, by - ay) || 1;
      const [dx, dy] = [(bx - ax) / length, (by - ay) / length];
      canvas.bar(ax, ay, bx, by, PANEL / 2, 0, (at, from, to, row) => {
        for (let column = from; column < to; column++, at++) {
          const [px, py] = [column + canvas.left - ax, row + canvas.top - ay];
          const s = Math.floor(px * dx + py * dy + gone);
          const across = Math.floor(px * -dy + py * dx + PANEL / 2);
          const isFrame = s % MODULE === 0 || across % (PANEL / 2) < 1;
          canvas.pixels[at] = isFrame ? frame : noise(Math.floor(s / MODULE) + this.x, (across > PANEL / 2 ? 1 : 0) + ay) > 0.6 ? shine : glass;
        }
      });
      gone += length;
    });
  }

  private rails(canvas: Canvas, points: Int32Array, { half, sleepers, dark, light }: Rails): void {
    if (sleepers) {
      const [wood, shadow] = [colour(0x6d655a), colour(0x4a453e)];
      along(points, [5, 7], (ax, ay, bx, by) => {
        const length = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2) || 1;
        const reach = half + 0.55 * M;
        const [mx, my, sx, sy] = [(ax + bx) / 2, (ay + by) / 2, (-(by - ay) / length) * reach, ((bx - ax) / length) * reach];
        canvas.bar(mx - sx, my - sy, mx + sx, my + sy, 2.5, 0, (at, from, to) => canvas.pixels.fill(wood, at, at + to - from));
        canvas.bar(mx - sx, my - sy + 1, mx + sx, my + sy + 1, 0.6, 0, (at, from, to) => canvas.pixels.fill(shadow, at, at + to - from));
      });
    }
    const [low, high] = [colour(dark), colour(light)];
    along(points, undefined, (ax, ay, bx, by) => {
      const length = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
      const [sx, sy] = [-(by - ay) / length, (bx - ax) / length];
      for (const side of [half, -half]) {
        const [px, py, qx, qy] = [ax + sx * side, ay + sy * side, bx + sx * side, by + sy * side];
        canvas.bar(px, py, qx, qy, 2, 0.6, (at, from, to) => canvas.pixels.fill(low, at, at + to - from));
        canvas.bar(px, py, qx, qy, 1, 0.6, (at, from, to) => canvas.pixels.fill(high, at, at + to - from));
      }
    });
  }

  /** Fences and walls stand on the ground and throw a small shadow. */
  private barrier(canvas: Canvas, { style, points }: Stroke): void {
    const { pixels } = canvas;
    const [half, dark, light, high] = BARRIERS[style] ?? BARRIERS.fence;
    if (high > 0) along(points, undefined, (ax, ay, bx, by) => canvas.bar(ax + high * SUN.x, ay + high * SUN.y, bx + high * SUN.x, by + high * SUN.y, half, half * 0.5, (at, from, to) => darken(canvas, at, from, to, 0.78)));
    along(points, undefined, (ax, ay, bx, by) => canvas.bar(ax, ay, bx, by, half, half * 0.6, (at, from, to) => pixels.fill(colour(dark), at, at + to - from)));
    along(points, undefined, (ax, ay, bx, by) => canvas.bar(ax - 0.6, ay - 0.6, bx - 0.6, by - 0.6, half - 1, half * 0.5, (at, from, to, row) => {
      for (let column = from; column < to; column++, at++) {
        const grain = style === 'vines' ? 0.72 + noise(this.x + canvas.left + column, this.y + canvas.top + row) * 0.55 : 1;
        pixels[at] = shade(colour(light), grain);
      }
    }));
    if (style === 'fence') along(points, [3, 47], (ax, ay, bx, by) => canvas.bar(ax, ay, bx, by, 2.5, 0, (at, from, to) => pixels.fill(colour(0x39443a), at, at + to - from)));
  }

  private hedges(strokes: readonly Stroke[]): { hedge: Hedge; points: Int32Array }[] {
    return strokes.flatMap(({ style, points }) => {
      const hedge = hedgeOf(style);
      return hedge ? [{ hedge, points }] : [];
    });
  }

  /** The strip of pebbles along the walls of a house, and the wall's own shade. */
  private eaves(canvas: Canvas): void {
    for (const { rings, bounds } of this.tile.houses) {
      if (rings.length === 0 || !canvas.touches(bounds, 14)) continue;
      const gravel = this.texture('gravel');
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i += 2) {
          const j = (i + 2) % ring.length;
          canvas.bar(ring[i], ring[i + 1], ring[j], ring[j + 1], 9, 3, (at, from, to, row) => {
            const line = ((this.y + canvas.top + row) % gravel.height) * gravel.width;
            for (let column = from; column < to; column++, at++) if (canvas.labels[at] === 0) canvas.pixels[at] = shade(gravel.pixels[line + ((this.x + canvas.left + column) % gravel.width)], 0.9);
          });
        }
      }
    }
  }

  private things(canvas: Canvas): void {
    for (const { kind, raised, x, y, angle } of this.tile.props) {
      const art = raised ? undefined : this.art.props.get(kind);
      if (art && canvas.touches({ minX: x, minY: y, maxX: x, maxY: y }, REACH)) canvas.stamp(art.base, x, y, art.crown ? 0 : angle);
    }
    // The stems of large trees, for those who look below their crowns.
    for (const { x, y, height } of this.tile.trees) {
      const half = stemOf(height);
      if (!canvas.touches({ minX: x, minY: y, maxX: x, maxY: y }, half * 2)) continue;
      const round = (reach: number): number[] => Array.from({ length: 10 }, (_, i) => [x + Math.cos(i * 0.628) * reach, y + Math.sin(i * 0.628) * reach]).flat();
      canvas.fill([round(half * 1.5)], (at, from, to) => darken(canvas, at, from, to, 0.8));
      canvas.fill([round(half)], (at, from, to) => canvas.pixels.fill(colour(0x3d2f22), at, at + to - from));
      canvas.fill([round(half * 0.66)], (at, from, to) => canvas.pixels.fill(colour(0x6b543c), at, at + to - from), -1, -1);
    }
  }

  /** Roofs and crowns, transparent where the ground shows. */
  roofs(left: number, top: number): Uint32Array | null {
    const { houses, props } = this.tile;
    const canvas = new Canvas(BLOCK, left, top);
    const { pixels } = canvas;
    let drawn = drawOverhead(canvas, this.tile, false);
    const near = houses.filter(({ bounds }) => canvas.touches(bounds, 6)).sort((a, b) => a.height - b.height);
    for (const house of near) drawRoof(canvas, house, this.x, this.y);
    drawn ||= near.length > 0;
    for (const { kind, raised, x, y, angle } of props) {
      const art = raised ? this.art.props.get(kind) : undefined;
      if (!art || !canvas.touches({ minX: x, minY: y, maxX: x, maxY: y }, REACH)) continue;
      canvas.stamp(art.base, x, y, angle);
      drawn = true;
    }
    if (drawn) this.dark(left, top)?.forEach((dark, at) => { if (dark === 1 && pixels[at] !== 0) pixels[at] = shade(pixels[at], SHADED); });
    for (const { crown, x, y } of this.crowns(canvas)) {
      canvas.stamp(crown, x, y, 0, (value) => made(value, LEAVES));
      drawn = true;
    }
    if (drawn && this.light) shadeHills(pixels, BLOCK, left, top, this.light, (alpha) => alpha === LEAVES);
    drawn = drawOverhead(canvas, this.tile, true) || drawn;
    return drawn ? pixels : null;
  }

  /** All crowns that show in a picture, low ones first, with the way from the foot of the tree to its shadow. */
  private crowns(canvas: Canvas): { crown: Texture; x: number; y: number; high: number }[] {
    const found: { crown: Texture; x: number; y: number; high: number }[] = [];
    for (const { kind, raised, x, y } of this.tile.props) {
      const crown = raised ? null : this.art.props.get(kind)?.crown;
      if (crown && canvas.touches({ minX: x, minY: y, maxX: x, maxY: y }, REACH)) found.push({ crown, x, y, high: TREE * 1.6 });
    }
    const large = this.tile.trees.filter(({ x, y, kind, crown }) => canvas.touches({ minX: x, minY: y, maxX: x, maxY: y }, reachOf(kind, crown) + SHADOW_REACH)).sort((a, b) => a.height - b.height);
    for (const { x, y, kind, crown, height } of large) found.push({ crown: crownOf(kind, crown, x + this.x, y + this.y), x, y, high: Math.min(height * WIDEST, 14) * HEIGHT });
    return found;
  }

  /** What houses keep the sun from, see `shadowOf`. Roofs and ground both ask for the same picture. */
  private dark(left: number, top: number): Uint8Array | null {
    if (this.lastDark?.left !== left || this.lastDark.top !== top) this.lastDark = { left, top, dark: shadowOf(this.tile.houses, left, top, BLOCK, this.y) };
    return this.lastDark.dark;
  }

  /** Solid where a bridge covers what is below it, null without any. */
  decks(left: number, top: number, alpha: number): Uint32Array | null {
    if (this.tile.decks.length === 0) return null;
    const canvas = new Canvas(BLOCK, left, top);
    const value = ((alpha << 24) | (alpha << 16) | (alpha << 8) | alpha) >>> 0;
    let drawn = false;
    canvas.fill(this.tile.decks, (at, from, to) => {
      canvas.pixels.fill(value, at, at + to - from);
      drawn = true;
    });
    return drawn ? canvas.pixels : null;
  }

  /** Shadows as black with full cover, or null where the sun shines everywhere. */
  shade(left: number, top: number): Uint32Array | null {
    const canvas = new Canvas(BLOCK, left, top);
    const black = colour(0);
    const dark = this.dark(left, top);
    dark?.forEach((value, at) => { if (value === 1) canvas.pixels[at] = black; });
    const hedges = this.hedges(this.tile.strokes.filter(({ level, bounds }) => level === 0 && canvas.touches(bounds, 40)));
    for (const { hedge, points } of hedges) along(points, undefined, (ax, ay, bx, by) => shadeHedge(canvas, hedge, ax, ay, bx, by, black));
    // None of them lies in its own shadow.
    for (const { hedge: { half }, points } of hedges) {
      along(points, undefined, (ax, ay, bx, by) => canvas.bar(ax, ay, bx, by, half, half * 0.5, (at, from, to) => {
        for (const end = at + to - from; at < end; at++) canvas.pixels[at] = dark?.[at] === 1 ? black : 0;
      }));
    }
    const crowns = this.crowns(canvas);
    for (const { crown, x, y, high } of crowns) canvas.stamp(crown, x + high * SUN.x, y + high * SUN.y, 0, () => black);
    const hung = shadeOverhead(canvas, this.tile);
    return dark || hung || crowns.length + hedges.length > 0 ? canvas.pixels : null;
  }
}

function tinted(value: number, [r, g, b]: readonly [number, number, number]): number {
  return ((value & 0xff000000) | (Math.min(((value >> 16) & 255) * b, 255) << 16) | (Math.min(((value >> 8) & 255) * g, 255) << 8) | Math.min((value & 255) * r, 255)) >>> 0;
}
