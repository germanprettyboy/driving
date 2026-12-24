import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { blots, colour, mix, noise, shade, type Canvas } from './canvas.ts';
import { insideRing } from './shapes.ts';
import { COVER, HOUSE, type Box, type House, type RoofFace } from './tile.ts';

/** Light comes from the north-west. */
const SUN = { x: -0.607, y: -0.795 };
/** Roofs that rise less than this per metre are flat. */
const FLAT = 0.09;
/** Pieces of a roof whose heights differ by less than this at a common edge belong together, in m. */
const STEP = 0.35;
/** Length and width of a roof tile in px. */
const TILE = { row: 6.6, column: 6 };

type Border = 'ridge' | 'valley' | 'eave' | 'verge' | 'top' | 'rim' | 'foot';

interface Edge {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  border: Border;
  /** Direction into the face. */
  nx: number;
  ny: number;
}

/** A face of a roof with everything that its picture needs. */
export interface Plane {
  face: RoofFace;
  rings: number[][];
  bounds: Box;
  /** Height in m at a place in px: `h + x * gx + y * gy`. */
  h: number;
  gx: number;
  gy: number;
  /** Direction downhill, and how much the roof falls per metre. */
  dx: number;
  dy: number;
  fall: number;
  /** How far the eaves lie downhill. */
  low: number;
  /** Size in m², as seen from above. */
  area: number;
  /** Colour as the sun shows it. */
  base: number;
  edges: Edge[];
}

const known = new WeakMap<House, Plane[]>();

/** The faces of a house, low ones first. */
export function planesOf(house: House): Plane[] {
  let planes = known.get(house);
  if (!planes) {
    planes = house.faces.map((face) => planeOf(house, face)).filter((plane) => plane !== null);
    for (const plane of planes) plane.edges = edgesOf(plane, planes);
    planes.sort((a, b) => heightAt(a, (a.bounds.minX + a.bounds.maxX) / 2, (a.bounds.minY + a.bounds.maxY) / 2) - heightAt(b, (b.bounds.minX + b.bounds.maxX) / 2, (b.bounds.minY + b.bounds.maxY) / 2));
    known.set(house, planes);
  }
  return planes;
}

export function heightAt({ h, gx, gy }: Plane, x: number, y: number): number {
  return h + x * gx + y * gy;
}

function planeOf({ corners, kind }: House, face: RoofFace): Plane | null {
  const rings = face.rings.map((ring) => ring.flatMap((corner) => [corners[corner * 3], corners[corner * 3 + 1]]));
  const outline = face.rings[0];
  const bounds: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  // The sum of all cross products points straight up from the face, also where its corners do not quite lie in one plane.
  let [nx, ny, nz, mx, my, mz] = [0, 0, 0, 0, 0, 0];
  outline.forEach((corner, i) => {
    const next = outline[(i + 1) % outline.length] * 3;
    const [ax, ay, az] = [corners[corner * 3], corners[corner * 3 + 1], corners[corner * 3 + 2] / 10];
    const [bx, by, bz] = [corners[next], corners[next + 1], corners[next + 2] / 10];
    nx += (ay - by) * (az + bz);
    ny += (az - bz) * (ax + bx);
    nz += (ax - bx) * (ay + by);
    [mx, my, mz] = [mx + ax / outline.length, my + ay / outline.length, mz + az / outline.length];
    bounds.minX = Math.min(bounds.minX, ax);
    bounds.maxX = Math.max(bounds.maxX, ax);
    bounds.minY = Math.min(bounds.minY, ay);
    bounds.maxY = Math.max(bounds.maxY, ay);
  });
  if (Math.abs(nz) < 1) return null;
  const [gx, gy] = [-nx / nz, -ny / nz];
  const fall = Math.hypot(gx, gy) * M;
  const [dx, dy] = fall > 0.001 ? [(-gx * M) / fall, (-gy * M) / fall] : [0, 1];
  const low = Math.max(...outline.map((corner) => corners[corner * 3] * dx + corners[corner * 3 + 1] * dy));
  // The colour was measured on the sunny side. A slope that turns away is darker, a flat roof keeps what the photo showed.
  const lean = fall / Math.sqrt(1 + fall * fall);
  const light = fall < FLAT ? 1 : 1 + 0.27 * lean * (dx * SUN.x + dy * SUN.y) - 0.13 * Math.min(lean / 0.5, 1);
  return { face, rings, bounds, h: mz - mx * gx - my * gy, gx, gy, dx, dy, fall, low, area: Math.abs(nz) / 2 / M / M, base: shade(colour(face.colour), kind === HOUSE.glasshouse ? 1 : light), edges: [] };
}

function contains({ rings, bounds }: Plane, x: number, y: number): boolean {
  return x >= bounds.minX && y >= bounds.minY && x <= bounds.maxX && y <= bounds.maxY && rings.filter((ring) => insideRing(x, y, ring)).length % 2 === 1;
}

/** Tells for every edge of a face what is on its other side. */
function edgesOf(plane: Plane, all: readonly Plane[]): Edge[] {
  const edges: Edge[] = [];
  const slopes = plane.fall >= FLAT;
  plane.rings.forEach((ring, number) => {
    let area = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
    }
    // Holes run the other way round than outlines, whatever that way is.
    const inwards = area > 0 === (number === 0) ? 1 : -1;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const [ax, ay, bx, by] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
      const length = Math.hypot(bx - ax, by - ay);
      if (length < 2) continue;
      const [nx, ny] = [(-(by - ay) / length) * inwards, ((bx - ax) / length) * inwards];
      const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
      const other = all.find((one) => one !== plane && contains(one, x - nx * 3, y - ny * 3));
      const add = (border: Border): void => void edges.push({ ax, ay, bx, by, border, nx, ny });
      if (other) {
        const step = heightAt(other, x, y) - heightAt(plane, x, y);
        if (Math.abs(step) < STEP) {
          // How much both sides rise away from their common edge.
          const rise = (plane.gx * nx + plane.gy * ny - other.gx * nx - other.gy * ny) * M;
          if (rise < -0.14) add('ridge');
          else if (rise > 0.14) add('valley');
          continue;
        }
        if (step > 0) {
          add('foot');
          continue;
        }
      }
      if (!slopes) add('rim');
      else {
        const outwards = -(plane.dx * nx + plane.dy * ny);
        add(outwards > 0.8 ? 'eave' : outwards < -0.8 ? 'top' : 'verge');
      }
    }
  });
  return edges;
}

const wrap = (value: number, period: number): number => ((value % period) + period) % period;
const ZINC = colour(0x8d9298);
const DARK = colour(0x3a3a3e);

/** Draws a whole roof. `x` and `y` are the corner of the tile in px of the city, so that every house has its own grain. */
export function drawRoof(canvas: Canvas, house: House, x: number, y: number): void {
  const planes = planesOf(house);
  for (const plane of planes) {
    if (!canvas.touches(plane.bounds, 4)) continue;
    cover(canvas, house, plane, x, y);
  }
  for (const plane of planes) if (canvas.touches(plane.bounds, 4)) for (const edge of plane.edges) if (edge.border !== 'rim') finish(canvas, plane, edge);
  for (const plane of planes) if (canvas.touches(plane.bounds, 4)) rims(canvas, house, plane);
}

function cover(canvas: Canvas, house: House, plane: Plane, x: number, y: number): void {
  const { pixels, left, top } = canvas;
  const { face, base, dx, dy, low, fall } = plane;
  /** What the picture is made of at a place: how far uphill from the eaves, how far along them, and the place in the city. */
  const paint = (value: (up: number, along: number, px: number, py: number) => number): void => {
    canvas.fill(plane.rings, (at, from, to, line) => {
      const py = top + line + 0.5;
      let px = left + from + 0.5;
      for (const end = at + to - from; at < end; at++, px++) pixels[at] = value(low - px * dx - py * dy, px * dy - py * dx, px + x, py + y);
    });
  };
  const seed = Math.round(plane.bounds.minX + x) * 7 + Math.round(plane.bounds.minY + y) * 13;
  switch (fall < FLAT && face.cover !== COVER.green && face.cover !== COVER.glass && face.cover !== COVER.seam ? COVER.gravel : face.cover) {
    case COVER.tiles: {
      const row = Math.max(TILE.row / Math.sqrt(1 + fall * fall), 4);
      const { column } = TILE;
      paint((up, along, px, py) => {
        const course = Math.floor(up / row);
        const down = up - course * row;
        const place = (along + (course & 1) * column * 0.5) / column;
        const tile = Math.floor(place);
        let factor = down < 1.1 ? 0.8 : down > row - 1.1 ? 1.07 : 1;
        if ((place - tile) * column < 1) factor *= 0.9;
        factor *= 0.93 + noise(tile + seed, course) * 0.09 + blots(px, py, 70) * 0.08;
        // Moss and dirt gather towards the gutter.
        return shade(base, up < 30 ? factor * 0.96 : factor);
      });
      return;
    }
    case COVER.seam:
      paint((_, along, px, py) => {
        const rib = wrap(along, 11);
        return shade(base, (rib < 1 ? 0.8 : rib < 2.1 ? 1.12 : 1) * (0.95 + blots(px, py, 60) * 0.1));
      });
      return;
    case COVER.sheet: {
      // Strips of light plastic let daylight into halls.
      const bright = house.kind === HOUSE.hall && plane.area > 220;
      const deep = plane.bounds.maxX - plane.bounds.minX + plane.bounds.maxY - plane.bounds.minY;
      paint((up, along, px, py) => {
        const rib = wrap(along, 6);
        const value = shade(base, (rib < 1.2 ? 0.86 : rib < 2.4 ? 1.07 : 1) * (0.96 + blots(px, py, 90) * 0.08));
        const bay = wrap(along + seed, 280);
        return bright && bay > 126 && bay < 150 && up > 50 && up < deep * 0.4 ? mix(value, colour(0xd9e6e2), 0.55) : value;
      });
      return;
    }
    case COVER.green:
      paint((_, __, px, py) => {
        const plant = blots(px, py, 26) * 0.6 + blots(py, px, 9) * 0.4;
        return shade(mix(base, colour(plant > 0.62 ? 0x8a7a4a : plant > 0.45 ? 0x7d8f4e : 0x66803f), 0.5), 0.88 + noise(px | 0, py | 0) * 0.22);
      });
      return;
    case COVER.glass:
      paint((up, along, px, py) => {
        if (wrap(along, 22) < 1.5 || wrap(up, 30) < 1.5) return colour(0x6f8a90);
        return shade(mix(base, colour(0xa9cfd6), 0.7), 0.94 + blots(px, py, 30) * 0.16);
      });
      return;
    default: {
      // Gravel, or sheets of felt side by side. They follow the longest wall.
      const felt = face.cover === COVER.felt || face.cover === COVER.tiles;
      const longest = plane.edges.reduce<Edge | null>((a, b) => (a && Math.hypot(a.bx - a.ax, a.by - a.ay) >= Math.hypot(b.bx - b.ax, b.by - b.ay) ? a : b), null);
      const [ex, ey] = longest ? [longest.nx, longest.ny] : [0, 1];
      paint((_, __, px, py) => {
        const value = 0.95 + noise(px | 0, py | 0) * (felt ? 0.05 : 0.1) + (blots(px, py, 64) - 0.5) * 0.1;
        return shade(base, felt && wrap(px * ex + py * ey, 20) < 1 ? value * 0.88 : value);
      });
    }
  }
}

function finish(canvas: Canvas, { base }: Plane, { ax, ay, bx, by, border, nx, ny }: Edge): void {
  const line = (away: number, half: number, value: number): void => {
    const [x, y] = [nx * away, ny * away];
    canvas.bar(ax + x, ay + y, bx + x, by + y, half, border === 'ridge' ? 1 : 0, (at, from, to) => canvas.pixels.fill(value, at, at + to - from));
  };
  switch (border) {
    case 'ridge':
      // Both sides draw their half of the cap.
      line(1.2, 1.3, shade(base, 1.2));
      line(2.6, 0.5, shade(base, 0.78));
      break;
    case 'valley':
      line(0.6, 1, shade(ZINC, 0.72));
      break;
    case 'eave':
      line(1.5, 1.2, ZINC);
      line(0.4, 0.6, DARK);
      break;
    case 'verge':
      line(1.2, 1.4, shade(base, 0.66));
      line(1.2, 0.6, shade(base, 1.2));
      break;
    case 'top':
      line(1, 1, shade(base, 1.18));
      break;
    default:
      line(0.6, 0.7, shade(base, 0.6));
  }
}

/** The low wall around a flat roof: a cap of metal, and on the sunny side the shade that it throws onto the roof. */
function rims(canvas: Canvas, house: House, plane: Plane): void {
  const own = plane.edges.filter(({ border }) => border === 'rim');
  if (own.length === 0) return;
  const { pixels } = canvas;
  const thick = plane.area < 40 || house.kind === HOUSE.canopy ? 1.5 : plane.area < 160 ? 3 : 4.5;
  const cap = mix(shade(plane.base, 1.12), colour(0xcfcabe), 0.5);
  const inside = new Set<number>();
  if (thick > 2) {
    for (const { ax, ay, bx, by, nx, ny } of own) {
      const lit = nx * -SUN.x + ny * -SUN.y;
      const reach = lit > 0.1 ? 3 + 6 * lit : 1.2;
      canvas.bar(ax + nx * (thick + reach / 2), ay + ny * (thick + reach / 2), bx + nx * (thick + reach / 2), by + ny * (thick + reach / 2), reach / 2, 0, (at, from, to) => {
        for (const end = at + to - from; at < end; at++) {
          if (pixels[at] === 0 || inside.has(at)) continue;
          inside.add(at);
          pixels[at] = shade(pixels[at], lit > 0.1 ? 0.76 : 0.88);
        }
      });
    }
  }
  const draw = (away: number, half: number, value: number): void => {
    for (const { ax, ay, bx, by, nx, ny } of own) canvas.bar(ax + nx * away, ay + ny * away, bx + nx * away, by + ny * away, half, 0, (at, from, to) => pixels.fill(value, at, at + to - from));
  };
  draw(thick / 2, thick / 2, cap);
  draw(0.5, 0.6, shade(plane.base, 0.45));
}
