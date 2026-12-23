import { PIXELS_PER_METRE } from '../core/units.ts';
import type { Point } from '../physics/polygon.ts';

/** One finished roof picture from data/roofs.json. Its file is assets/roofs/<id>.png. */
export interface RoofSpec {
  id: string;
  name: string;
  category: string;
  /** Size in pixels, equal to the size of the picture. */
  width: number;
  depth: number;
  /** Kinds of maps it suits. */
  regions: string[];
  /** Solid rectangles around the middle of the picture; together they cover L, T and U shapes. */
  parts: Point[][];
}

/** Heights only set the length of shadows: about 10 px for houses and shops, 30 px for towers. */
const HEIGHTS: Record<string, number> = { tower: 55, office: 36, apartment: 30, landmark: 30, public: 24, industry: 24 };
const HOUSE_HEIGHT = 18;

export function roofHeight({ category }: RoofSpec): number {
  return HEIGHTS[category] ?? HOUSE_HEIGHT;
}

/** Checks data/roofs.json and reports every problem at once. */
export function parseRoofs(data: unknown): Map<string, RoofSpec> {
  if (!Array.isArray(data)) throw new Error('data/roofs.json must be a list of roofs');
  const problems: string[] = [];
  const roofs = new Map<string, RoofSpec>();
  (data as Record<string, unknown>[]).forEach((row, index) => {
    const id = typeof row.id === 'string' && /^[a-z0-9_]+$/.test(row.id) ? row.id : '';
    const label = id || `entry ${index + 1}`;
    if (!id) problems.push(`${label} needs an id of small letters, digits and _`);
    if (roofs.has(id)) problems.push(`${label} is used twice`);
    for (const key of ['name', 'category']) if (typeof row[key] !== 'string') problems.push(`${label}.${key} must be a text`);
    for (const key of ['width_m', 'depth_m']) {
      const value = row[key];
      if (typeof value !== 'number' || !(value >= 1 && value <= 200)) problems.push(`${label}.${key} must be between 1 and 200`);
    }
    if (!Array.isArray(row.maps)) problems.push(`${label}.maps must be a list`);
    const boxes = Array.isArray(row.collision_m) ? (row.collision_m as unknown[]) : [];
    const valid = boxes.length > 0 && boxes.every((box) =>
      Array.isArray(box) && box.length === 4 && box.every((n) => Number.isFinite(n)) && box[2] > 0 && box[3] > 0);
    if (!valid) problems.push(`${label}.collision_m must list rectangles [x, y, width, depth]`);
    roofs.set(id, {
      id,
      name: row.name as string,
      category: row.category as string,
      width: Math.round((row.width_m as number) * PIXELS_PER_METRE),
      depth: Math.round((row.depth_m as number) * PIXELS_PER_METRE),
      regions: row.maps as string[],
      parts: valid ? (boxes as [number, number, number, number][]).map(rectangle) : [],
    });
  });
  if (problems.length > 0) throw new Error(`data/roofs.json has problems:\n- ${problems.join('\n- ')}`);
  return roofs;
}

function rectangle([left, top, width, depth]: readonly [number, number, number, number]): Point[] {
  const [x0, y0, x1, y1] = [left, top, left + width, top + depth].map((metres) => metres * PIXELS_PER_METRE);
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

/** Moves the solid parts to where the roof stands. */
export function placeRoof(roof: RoofSpec, x: number, y: number, turned: boolean, mirrored: boolean): Point[][] {
  const flipX = turned !== mirrored ? -1 : 1;
  const flipY = turned ? -1 : 1;
  return roof.parts.map((part) => part.map((p) => ({ x: x + p.x * flipX, y: y + p.y * flipY })));
}
