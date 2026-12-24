import { arrow, type Arrow } from '../markings/symbols.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { CityArt } from './art.ts';
import { blots, Canvas, colour, mix, noise, shade } from './canvas.ts';
import { drawRoof, roofCorner } from './roofs.ts';
import { ROOF, type Stroke, type Tile, type TileProp } from './tile.ts';

/** Edge length of one picture. */
export const BLOCK = 500;
/** Where shadows fall, per px of height; the sun stands in the north-west. */
const SUN = { x: 0.42, y: 0.55 };
const TALLEST = 420;
/** Height of a crown of leaves above the ground in px, as far as its shadow is concerned. */
const TREE = 26;
const DECK = 80;
/** The largest picture reaches further: a block needs everything whose middle is this close. */
export const REACH = 330;

/**
 * How much a pixel covers tells the shader what it is, see `render/stage-shader.ts`. Nothing shines through by that, because
 * colours are not multiplied with it and nothing lies below. Crowns let a hint of the ground through that nobody sees.
 */
const WATER = 224;
const HARD = 240;
const LEAVES = 250;
const MATERIALS: Readonly<Record<string, number>> = {
  water: WATER, shallows: WATER, asphalt: HARD, setts: HARD, cobble: HARD, paving: HARD, concrete: HARD, pavement: HARD, cycle: HARD,
};
const made = (value: number, material: number): number => ((value & 0xffffff) | (material << 24)) >>> 0;

const WHITE = colour(0xe8e8e0);
const KERB = 5;
const GUTTER = 5;

interface Look {
  /** Width in px. */
  width: number;
  /** Dash and gap in px. */
  dash?: readonly [number, number];
  colour?: number;
  wear?: number;
}

const LOOKS: Record<string, Look> = {
  centre: { width: 3, dash: [3 * M, 6 * M] },
  centre_solid: { width: 3 },
  lane: { width: 3, dash: [3 * M, 6 * M] },
  lane_solid: { width: 3 },
  edge: { width: 3 },
  motorway_lane: { width: 3, dash: [6 * M, 12 * M] },
  motorway_edge: { width: 6 },
  rural_edge: { width: 3 },
  rural_centre: { width: 3, dash: [4 * M, 8 * M] },
  cycle_line: { width: 3, dash: [M, M] },
  block_line: { width: 6, dash: [3 * M, 3 * M] },
  stop: { width: 0.5 * M },
  yield: { width: 0.5 * M, dash: [0.5 * M, 0.25 * M] },
  furt: { width: 3, dash: [0.5 * M, 0.2 * M] },
  zebra: { width: 4 * M, dash: [0.5 * M, 0.5 * M] },
  bay: { width: 2 },
  chalk: { width: 2, wear: 0.02 },
};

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

  constructor(tile: Tile, size: number, art: CityArt) {
    this.tile = tile;
    this.art = art;
    this.x = tile.column * size;
    this.y = tile.row * size;
  }

  /** The same tile with things of a neighbour that reach into a block, so that no crown ends where a tile does. */
  withThings(from: CityDrawer, left: number, top: number): CityDrawer {
    const [dx, dy] = [from.x - this.x, from.y - this.y];
    const guests = from.tile.props
      .map((prop): TileProp => ({ ...prop, x: prop.x + dx, y: prop.y + dy }))
      .filter(({ x, y }) => x > left - REACH && y > top - REACH && x < left + BLOCK + REACH && y < top + BLOCK + REACH);
    if (guests.length === 0) return this;
    const both = new CityDrawer({ ...this.tile, props: [...this.tile.props, ...guests] }, 0, this.art);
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

  private texture(name: string): import('./canvas.ts').Texture {
    return this.art.ground.get(name) ?? (this.art.ground.get('grass') as import('./canvas.ts').Texture);
  }

  private patches(canvas: Canvas, level: number): void {
    const { pixels, labels } = canvas;
    this.tile.ground.forEach(({ surface, level: own, kerbed, rings, bounds }, index) => {
      if (own !== level || !canvas.touches(bounds, KERB + 2)) return;
      const label = (index % 255) + 1;
      const edges = (half: number, name: string, only: number): void => {
        const texture = this.texture(name);
        for (const ring of rings) {
          for (let i = 0; i < ring.length; i += 2) {
            const j = i + 2 === ring.length ? 0 : i + 2;
            // Edges where the tile was cut out are none.
            if ((ring[i] === ring[j] && (ring[i] < 0 || ring[i] > 10000)) || (ring[i + 1] === ring[j + 1] && (ring[i + 1] < 0 || ring[i + 1] > 10000))) continue;
            canvas.bar(ring[i], ring[i + 1], ring[j], ring[j + 1], half, half * 0.35, (at, from, to, row) => {
              const line = ((this.y + canvas.top + row) % texture.height) * texture.width;
              for (let column = from; column < to; column++, at++) {
                if (only > 0 && labels[at] !== only) continue;
                pixels[at] = texture.pixels[line + ((this.x + canvas.left + column) % texture.width)];
              }
            });
          }
        }
      };
      if (kerbed && level === 0) edges(KERB, 'kerb', 0);
      canvas.texture(rings, this.texture(surface), this.x, this.y, label);
      const material = MATERIALS[surface];
      if (material) canvas.fill(rings, (at, from, to) => { for (const end = at + to - from; at < end; at++) pixels[at] = made(pixels[at], material); });
      if (kerbed && surface === 'asphalt') edges(GUTTER, 'gutter', label);
      if (surface === 'asphalt') this.wearOff(canvas, rings);
      if (surface === 'water' || surface === 'pavement' || surface === 'asphalt') return;
      if (surface === 'wheat' || surface === 'field' || surface === 'greens') this.furrows(canvas, rings, bounds);
    });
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

  /** Every field was worked in its own direction. */
  private furrows(canvas: Canvas, rings: readonly Int32Array[], { minX, minY, maxX, maxY }: { minX: number; minY: number; maxX: number; maxY: number }): void {
    if (maxX - minX < 400 || maxY - minY < 400) return;
    const angle = noise(rings[0].length, Math.round(rings[0][0] + this.x) >> 8) * Math.PI;
    const [nx, ny] = [Math.cos(angle), Math.sin(angle)];
    canvas.fill(rings, (at, from, to, row) => {
      let across = (this.x + canvas.left + from) * nx + (this.y + canvas.top + row) * ny;
      for (const end = at + to - from; at < end; at++, across += nx) {
        const place = ((across % 420) + 420) % 420;
        if (place < 16) canvas.pixels[at] = shade(canvas.pixels[at], 0.82);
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
      if (!look) {
        if (style === 'rail') this.rail(canvas, points);
        else if (style === 'tram') this.tram(canvas, points);
        else tall.push(stroke);
        continue;
      }
      const span = plain(look.colour ?? WHITE, look.wear);
      const flat = style === 'zebra' || style === 'stop' || style === 'yield' || style === 'furt';
      along(points, look.dash, (ax, ay, bx, by) => canvas.bar(ax, ay, bx, by, look.width / 2, flat ? 0 : look.dash ? 0 : 0.6, span));
    }
    for (const { kind, level: own, x, y, angle } of this.tile.symbols) {
      if (own !== level || !canvas.touches({ minX: x, minY: y, maxX: x, maxY: y }, 110)) continue;
      const [fx, fy] = [Math.cos(angle), Math.sin(angle)];
      for (const shape of arrow(kind as Arrow, 5)) {
        canvas.fill([shape.flatMap(({ x: right, y: forward }) => [x + fx * forward - fy * right, y + fy * forward + fx * right])], plain(WHITE));
      }
    }
    for (const stroke of tall) this.barrier(canvas, stroke);
  }

  private rail(canvas: Canvas, points: Int32Array): void {
    const sleeper = colour(0x6d655a);
    const dark = colour(0x4a453e);
    along(points, [5, 7], (ax, ay, bx, by) => {
      const length = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2) || 1;
      const [mx, my, sx, sy] = [(ax + bx) / 2, (ay + by) / 2, (-(by - ay) / length) * 25, ((bx - ax) / length) * 25];
      canvas.bar(mx - sx, my - sy, mx + sx, my + sy, 2.5, 0, (at, from, to) => canvas.pixels.fill(sleeper, at, at + to - from));
      canvas.bar(mx - sx, my - sy + 1, mx + sx, my + sy + 1, 0.6, 0, (at, from, to) => canvas.pixels.fill(dark, at, at + to - from));
    });
    this.twoRails(canvas, points, colour(0x57504a), colour(0xc3c8ce), 4);
  }

  private tram(canvas: Canvas, points: Int32Array): void {
    this.twoRails(canvas, points, colour(0x25262a), colour(0x9aa0a8), 4);
  }

  private twoRails(canvas: Canvas, points: Int32Array, dark: number, light: number, width: number): void {
    const gauge = (1.435 * M) / 2;
    along(points, undefined, (ax, ay, bx, by) => {
      const length = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
      const [sx, sy] = [-(by - ay) / length, (bx - ax) / length];
      for (const side of [gauge, -gauge]) {
        const [px, py, qx, qy] = [ax + sx * side, ay + sy * side, bx + sx * side, by + sy * side];
        canvas.bar(px, py, qx, qy, width / 2, 0.6, (at, from, to) => canvas.pixels.fill(dark, at, at + to - from));
        canvas.bar(px, py, qx, qy, width / 4, 0.6, (at, from, to) => canvas.pixels.fill(light, at, at + to - from));
      }
    });
  }

  /** Fences, walls and hedges stand on the ground and throw a small shadow. */
  private barrier(canvas: Canvas, { style, points }: Stroke): void {
    const { pixels } = canvas;
    const looks: Record<string, [half: number, dark: number, light: number, high: number]> = {
      fence: [1.5, 0x4c5a4c, 0x7f917f, 10], rail_fence: [1.5, 0x55585f, 0x9aa0a8, 10], wall: [4.5, 0x6b675f, 0xb4aea2, 16], hedge: [8, 0x2c4420, 0x4f7a34, 14],
      guard: [3, 0x565b66, 0xc9ced6, 8], parapet: [5, 0x5f5d5a, 0xb9b5ab, 0], tunnel_wall: [7, 0x3b3a3d, 0x77746d, 0], portal: [12, 0x4b4842, 0xa9a497, 0],
    };
    const [half, dark, light, high] = looks[style] ?? looks.fence;
    if (high > 0) along(points, undefined, (ax, ay, bx, by) => canvas.bar(ax + high * SUN.x, ay + high * SUN.y, bx + high * SUN.x, by + high * SUN.y, half, half * 0.5, (at, from, to) => darken(canvas, at, from, to, 0.78)));
    along(points, undefined, (ax, ay, bx, by) => canvas.bar(ax, ay, bx, by, half, half * 0.6, (at, from, to) => pixels.fill(colour(dark), at, at + to - from)));
    along(points, undefined, (ax, ay, bx, by) => canvas.bar(ax - 0.6, ay - 0.6, bx - 0.6, by - 0.6, half - 1, half * 0.5, (at, from, to, row) => {
      for (let column = from; column < to; column++, at++) {
        const grain = style === 'hedge' ? 0.72 + noise(this.x + canvas.left + column, this.y + canvas.top + row) * 0.55 : 1;
        pixels[at] = shade(colour(light), grain);
      }
    }));
    if (style === 'fence') along(points, [3, 47], (ax, ay, bx, by) => canvas.bar(ax, ay, bx, by, 2.5, 0, (at, from, to) => pixels.fill(colour(0x39443a), at, at + to - from)));
  }

  /** The strip of pebbles along the walls of a house, and the wall's own shade. */
  private eaves(canvas: Canvas): void {
    for (const { kind, rings, bounds } of this.tile.houses) {
      if (kind === ROOF.canopy || !canvas.touches(bounds, 14)) continue;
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
  }

  /** Roofs and crowns, transparent where the ground shows. */
  roofs(left: number, top: number): Uint32Array | null {
    const { houses, props } = this.tile;
    const canvas = new Canvas(BLOCK, left, top);
    let drawn = false;
    const near = houses.filter(({ bounds }) => canvas.touches(bounds, 6)).sort((a, b) => a.height - b.height);
    for (const house of near) {
      drawRoof(canvas, house, this.x, this.y);
      drawn = true;
    }
    for (const { kind, raised, x, y, angle } of props) {
      const art = this.art.props.get(kind);
      if (!art || (!raised && !art.crown) || !canvas.touches({ minX: x, minY: y, maxX: x, maxY: y }, REACH)) continue;
      if (raised) canvas.stamp(art.base, x, y, angle);
      else if (art.crown) canvas.stamp(art.crown, x, y, 0, (value) => made(value, LEAVES));
      drawn = true;
    }
    return drawn ? canvas.pixels : null;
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
    let drawn = false;
    const cast = (at: number, from: number, to: number): void => {
      canvas.pixels.fill(black, at, at + to - from);
      drawn = true;
    };
    for (const { height, rings, bounds, kind } of this.tile.houses) {
      const high = Math.min(height * 8.5, TALLEST) * (kind === ROOF.church ? 1.2 : 1);
      const [dx, dy] = [high * SUN.x, high * SUN.y];
      if (!canvas.touches({ minX: bounds.minX, minY: bounds.minY, maxX: bounds.maxX + dx, maxY: bounds.maxY + dy }, 2)) continue;
      canvas.fill(rings, cast);
      canvas.fill(rings, cast, dx, dy);
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i += 2) {
          const j = (i + 2) % ring.length;
          canvas.fill([[ring[i], ring[i + 1], ring[j], ring[j + 1], ring[j] + dx, ring[j + 1] + dy, ring[i] + dx, ring[i + 1] + dy]], cast);
        }
      }
    }
    for (const { kind, raised, x, y } of this.tile.props) {
      const crown = raised ? null : this.art.props.get(kind)?.crown;
      if (!crown || !canvas.touches({ minX: x, minY: y, maxX: x, maxY: y }, REACH)) continue;
      canvas.stamp(crown, x + TREE * SUN.x * 1.6, y + TREE * SUN.y * 1.6, 0, () => black);
      drawn = true;
    }
    return drawn ? canvas.pixels : null;
  }
}

export { roofCorner, mix };
