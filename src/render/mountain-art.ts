import { createRng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { boundsOf } from '../map/junctions.ts';
import { distanceToSegment, insidePolygon } from '../map/shape.ts';
import type { Point } from '../physics/polygon.ts';

/** One lit face of a mountain. */
export interface Facet {
  points: [Point, Point, Point];
  surface: 'meadow' | 'rock' | 'snow';
  /** From -3 (turned away from the light) to 3. */
  tone: number;
}

const CELL = 8 * M;
/** Rise per pixel away from the foot, and how high it gets, in px. */
const STEEP = 0.85;
const TOP = 60 * M;
const SNOW_FROM = 27 * M;
const MEADOW_TO = 9 * M;
/** The sun stands in the north-west. */
const LIGHT = { x: -0.55, y: -0.6, z: 0.58 };

/** Breaks a massif into faces with ridges, light and shade, and snow on top. The same outline always gives the same mountain. */
export function carveMountain(points: readonly Point[], seed: number): Facet[] {
  const box = boundsOf(points);
  const random = createRng(seed * 31 + 7);
  const waves = Array.from({ length: 7 }, () => ({
    kx: (random() - 0.5) / (14 * M), ky: (random() - 0.5) / (14 * M), phase: random() * 7,
  }));
  const height = (x: number, y: number): number => {
    if (!insidePolygon(x, y, points)) return -1;
    const away = points.reduce((least, a, i) => Math.min(least, distanceToSegment(x, y, a, points[(i + 1) % points.length])), Infinity);
    const wave = waves.reduce((sum, { kx, ky, phase }) => sum + Math.sin(x * kx * 6 + y * ky * 6 + phase), 0) / waves.length;
    return Math.min(away * STEEP, TOP) * (1 + wave * 0.9) + random() * 3.5 * M;
  };
  const columns = Math.ceil((box.maxX - box.minX) / CELL) + 1;
  const rows = Math.ceil((box.maxY - box.minY) / CELL) + 1;
  const corners = Array.from({ length: rows * columns }, (_, i) => {
    const x = Math.round(box.minX + ((i % columns) + (random() - 0.5) * 0.7) * CELL);
    const y = Math.round(box.minY + (Math.floor(i / columns) + (random() - 0.5) * 0.7) * CELL);
    return { x, y, z: height(x, y) };
  });
  const facets: Facet[] = [];
  const add = (a: number, b: number, c: number): void => {
    const [p, q, r] = [corners[a], corners[b], corners[c]];
    if (Math.min(p.z, q.z, r.z) < 0) return;
    const [ux, uy, uz, vx, vy, vz] = [q.x - p.x, q.y - p.y, q.z - p.z, r.x - p.x, r.y - p.y, r.z - p.z];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(nx, ny, nz) * Math.sign(nz || 1);
    const light = (nx * LIGHT.x + ny * LIGHT.y + nz * LIGHT.z) / length;
    const mean = (p.z + q.z + r.z) / 3;
    const steep = Math.abs(nz / length);
    const surface = mean > SNOW_FROM && steep > 0.62 ? 'snow' : mean < MEADOW_TO && steep > 0.72 ? 'meadow' : 'rock';
    facets.push({
      points: [{ x: p.x, y: p.y }, { x: q.x, y: q.y }, { x: r.x, y: r.y }], surface,
      tone: Math.max(-3, Math.min(3, Math.round((light - 0.5) * 6))),
    });
  };
  for (let row = 0; row + 1 < rows; row++) {
    for (let column = 0; column + 1 < columns; column++) {
      const i = row * columns + column;
      if ((row + column) % 2 === 0) {
        add(i, i + 1, i + columns + 1);
        add(i, i + columns + 1, i + columns);
      } else {
        add(i, i + 1, i + columns);
        add(i + 1, i + columns + 1, i + columns);
      }
    }
  }
  return facets;
}
