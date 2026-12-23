import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import type { GameMap, Road } from '../../src/map/types.ts';
import type { Point } from '../../src/physics/polygon.ts';
import { type Box, roofSpec, type Site, sizeOf } from './site.ts';
import { CENTRE, HOODS, MIDDLE_RING, OLD_RING } from './streets.ts';
import { RIVER, riverHalf } from './water.ts';

type Mix = Readonly<Record<string, number>>;

/** How a part of the city is built. Lengths in metres. */
export interface District {
  /** Distance of the houses from the pavement, and between neighbours. */
  setback: readonly [number, number];
  gap: readonly [number, number];
  /** Roofs with how often they are picked. */
  roofs: Mix;
  /** Smaller buildings behind the houses, and one attempt at one of them for so many square metres. */
  yard: Mix;
  packed: number;
  /** One tree for so many free square metres. */
  trees: number;
  /** Rows of houses with drawn roofs that follow slanted streets: depth and height of the houses, in metres and px. */
  rows?: { depth: number; length: readonly [number, number]; height: number; style: 'tiles' | 'flat' | 'gravel' };
}

const HOUSES: Mix = {
  red_gable: 4, brown_skylights: 4, slate_hip: 3, grey_solar: 3, red_t_gable: 3, blue_dormers: 3, slate_cross: 2, modern_deck: 2, town_dormers: 1,
};

export const DISTRICTS = {
  old: {
    setback: [0, 0.8], gap: [0, 1], packed: 300, trees: 420,
    roofs: { town_dormers: 5, town_row: 3, town_corner: 4, town_narrow: 7, courtyard_block: 1, mansard_zinc: 3, inn_terrace: 2, red_gable: 1, corner_terrace: 1 },
    yard: { town_dormers: 3, red_gable: 2, brown_skylights: 2, town_narrow: 3, slate_hip: 1, town_corner: 1 },
    rows: { depth: 11, length: [9, 16], height: 70, style: 'tiles' },
  },
  /** North of the old town: department stores, hotels, offices. */
  centre: {
    setback: [0.5, 1.5], gap: [0, 2], packed: 800, trees: 170,
    roofs: { mansard_zinc: 4, hotel_terrace: 3, office_ac: 3, corner_terrace: 3, atrium_office: 2, courtyard_block: 3, town_corner: 2, gravel_block: 2, parking_deck: 1, town_dormers: 1 },
    yard: { us_garage: 1, solar_block: 1 },
    rows: { depth: 14, length: [16, 28], height: 95, style: 'gravel' },
  },
  /** Apartment houses round green yards. */
  inner: {
    setback: [1, 2], gap: [0, 3], packed: 900, trees: 130,
    roofs: {
      gravel_block: 4, slab_block: 1, corner_terrace: 3, green_roof: 3, u_apartments: 3, mansard_zinc: 4, solar_block: 4, courtyard_block: 3, town_corner: 2, town_dormers: 2, town_row: 3,
    },
    yard: { us_garage: 2, red_gable: 1 },
    rows: { depth: 12, length: [14, 24], height: 85, style: 'tiles' },
  },
  terraces: {
    setback: [3, 5], gap: [3, 7], packed: 420, trees: 110,
    roofs: { ...HOUSES, town_row: 10, town_dormers: 3, solar_block: 4, green_roof: 2, inn_terrace: 0.5 },
    yard: { us_garage: 5, ...HOUSES },
  },
  garden: {
    setback: [4, 8], gap: [6, 11], packed: 420, trees: 85,
    roofs: { ...HOUSES, us_porch_hip: 2, us_garage_wing: 1 },
    yard: { us_garage: 4, green_pyramid: 2, ...HOUSES },
  },
  estates: {
    setback: [5, 9], gap: [9, 18], packed: 1500, trees: 120,
    roofs: { slab_block: 6, u_apartments: 4, gravel_block: 4, green_roof: 3, solar_block: 3, parking_deck: 0.6, supermarket: 0.5 },
    yard: { solar_block: 2, us_garage: 2, gravel_block: 1 },
  },
  towers: {
    setback: [4, 8], gap: [6, 14], packed: 2600, trees: 170,
    roofs: {
      tower_core: 3, tower_steps: 3, tower_garden: 3, tower_twin: 3, tower_helipad: 3, tower_dome: 3, tower_pool: 2, office_ac: 2, atrium_office: 3, hotel_terrace: 1, parking_deck: 1,
    },
    yard: { office_ac: 1, atrium_office: 1 },
  },
  industry: {
    setback: [5, 9], gap: [9, 20], packed: 3000, trees: 900,
    roofs: { factory_sawtooth: 3, warehouse: 4, logistics: 3, boiler_house: 2, tank_farm: 2, respray_garage: 2, car_dealer: 1, office_ac: 1 },
    yard: { warehouse: 1, boiler_house: 1, respray_garage: 1 },
  },
  suburb: {
    setback: [4, 7], gap: [5, 10], packed: 380, trees: 95,
    roofs: { ...HOUSES, us_ranch: 1, us_porch_hip: 1, us_garage_wing: 1 },
    yard: { us_garage: 4, green_pyramid: 2 },
  },
  villas: {
    setback: [6, 10], gap: [9, 16], packed: 700, trees: 80,
    roofs: { patio_villa: 4, modern_deck: 4, salmon_villa: 3, slate_cross: 2, us_garage_wing: 3, orange_l_hip: 2 },
    yard: { green_pyramid: 2, us_garage: 1 },
  },
  village: {
    setback: [3, 7], gap: [6, 12], packed: 420, trees: 90,
    roofs: { red_gable: 4, brown_skylights: 4, orange_l_hip: 4, thatched_cottage: 5, slate_hip: 2, red_t_gable: 3, town_dormers: 1, us_red_barn: 1.5, us_ranch: 1 },
    yard: { us_garage: 2, thatched_cottage: 2, us_red_barn: 1, us_mobile_home: 0.5 },
  },
  resort: {
    setback: [3, 6], gap: [5, 11], packed: 700, trees: 110,
    roofs: { hotel_terrace: 3, salmon_villa: 4, patio_villa: 4, orange_l_hip: 3, tower_pool: 2, corner_terrace: 1, inn_terrace: 1, modern_deck: 2, green_roof: 1 },
    yard: { salmon_villa: 1, green_pyramid: 2 },
  },
  alpine: {
    setback: [3, 6], gap: [5, 10], packed: 500, trees: 80,
    roofs: { slate_hip: 3, brown_skylights: 4, slate_cross: 3, inn_terrace: 1, thatched_cottage: 2, town_dormers: 2 },
    yard: { green_pyramid: 1, us_garage: 1 },
  },
} satisfies Record<string, District>;

export type DistrictName = keyof typeof DISTRICTS;

/** Outline of a rounded rectangle round the middle of the city. */
export function ringShape({ x, y, r }: { x: number; y: number; r: number }): Point[] {
  const shape: Point[] = [];
  for (const [sx, sy, from] of [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]]) {
    for (let k = 0; k <= 8; k++) {
      const angle = ((from + (k * 90) / 8) * Math.PI) / 180;
      shape.push({ x: CENTRE.x + sx * (x - r) + Math.cos(angle) * r, y: CENTRE.y + sy * (y - r) + Math.sin(angle) * r });
    }
  }
  return shape;
}

/** Distance to the water of the river, negative in it. */
export function fromRiver(x: number, y: number): number {
  let least = Infinity;
  for (const place of RIVER) {
    const away = Math.hypot(place[0] - x, place[1] - y);
    if (away - 60 < least) least = Math.min(least, away - riverHalf(place));
  }
  return least;
}

/** Which part of the city a place belongs to, or null in the open country. */
export function districtOf(x: number, y: number): DistrictName | null {
  const [dx, dy] = [x - CENTRE.x, y - CENTRE.y];
  if (Math.abs(dx) < OLD_RING.x && Math.abs(dy) < OLD_RING.y) return 'old';
  if (Math.abs(dx) < MIDDLE_RING.x && Math.abs(dy) < MIDDLE_RING.y) {
    if (dy < 0 && Math.abs(dy) > Math.abs(dx) * 0.82) return 'centre';
    return 'inner';
  }
  if (x > 1050 && x < 3420 && y > 630 && y < 3070) {
    if (y < 1130 && x > 2505) return 'towers';
    if (x < 1625 && y > 1210 && y < 2480) return 'estates';
    if (y < 1310) return 'garden';
    if (y > 2300) return x < 1625 ? 'garden' : 'terraces';
  }
  if (x > 3380 && x < 4000 && y > 1000 && y < 2900) return 'industry';
  if (x > 5440 && x < 5840 && y < 2620) return 'resort';
  for (const { x: hx, y: hy, way: [wx, wy], style } of HOODS) {
    const [px, py] = [x - hx, y - hy];
    const away = px * wx + py * wy;
    const along = Math.abs(px * wy - py * wx);
    if (away > -45 && away < 260 && along < 215) return style;
  }
  return null;
}

/** Equal roofs should stand this far apart; the map check asks for 15 m. */
const TWINS = [90, 45, 16];

export function between(site: Site, [low, high]: readonly [number, number]): number {
  return low + site.random() * (high - low);
}

/** Roofs in random order, frequent ones earlier. */
function shuffled(site: Site, roofs: Mix): string[] {
  return Object.entries(roofs).map(([id, weight]) => ({ id, key: site.random() ** (1 / weight) })).sort((a, b) => b.key - a.key).map(({ id }) => id);
}

const isL = (id: string): boolean => id === 'town_corner' || id === 'corner_terrace';
/** Streets that lean more than this get houses that follow them, where the district has such. */
const SLANTED = 0.2;

/** Builds along both sides of all streets, great ones first, then behind the houses. */
export function buildHouses(site: Site, map: GameMap): void {
  const roads = map.roads.filter(({ kind }) => kind !== 'autobahn' && kind !== 'dirt').sort((a, b) => b.spec.rank - a.spec.rank);
  for (const road of roads) for (const side of [1, -1] as const) buildSide(site, road, side);
  buildYards(site);
}

function buildSide(site: Site, road: Road, side: 1 | -1): void {
  const length = road.path.length / M;
  const edge = (road.section.half + road.section.bay + road.pavement) / M;
  let along = 2;
  while (along < length - 4) {
    const { x, y, dx, dy } = road.path.at(along * M);
    const [nx, ny] = [-dy * side, dx * side];
    const name = districtOf(x / M + nx * (edge + 4), y / M + ny * (edge + 4));
    if (!name || (road.kind === 'rural' && name !== 'village' && name !== 'alpine')) {
      along += 6;
      continue;
    }
    const district: District = DISTRICTS[name];
    const setback = edge + between(site, district.setback);
    const lean = Math.min(Math.abs(dx), Math.abs(dy));
    const built = lean > SLANTED && district.rows
      ? buildRow(site, road, side, along, setback, district.rows)
      : buildHouse(site, road, side, along, setback, district);
    along += built > 0 ? built + between(site, district.gap) : 2;
  }
}

/** Puts one finished roof beside a street and returns how much of the street it takes, 0 if nothing fits. */
function buildHouse(site: Site, road: Road, side: 1 | -1, along: number, setback: number, district: District): number {
  const start = road.path.at(along * M);
  for (const twins of TWINS) {
    for (const id of shuffled(site, district.roofs)) {
      const { w, d } = sizeOf(id);
      const extent = Math.abs(start.dx) * (w / 2) + Math.abs(start.dy) * (d / 2);
      const { x, y, dx, dy } = road.path.at((along + extent) * M);
      const [nx, ny] = [-dy * side, dx * side];
      const away = setback + Math.abs(nx) * (w / 2) + Math.abs(ny) * (d / 2);
      const [left, top] = [x / M + nx * away - w / 2, y / M + ny * away - d / 2];
      const box = { x0: left, y0: top, x1: left + w, y1: top + d };
      const room = Math.max(Math.min(district.gap[0], 3), 0.15);
      if (!site.hasRoom(box, room) || site.hasTwin(id, box, twins) || fromRiver(left + w / 2, top + d / 2) < 14 + d / 2) continue;
      // The corner of an L points into the block at its top left; mirrored it fits the top right corner.
      site.build(roofSpec(id), left, top, { mirrored: isL(id) && nx > 0.5 });
      return extent * 2;
    }
  }
  return 0;
}

/** Houses with drawn roofs whose fronts follow a slanted street. */
function buildRow(site: Site, road: Road, side: 1 | -1, along: number, setback: number, rows: NonNullable<District['rows']>): number {
  for (const share of [1, 0.6]) {
    const length = between(site, rows.length) * share;
    const [a, b] = [road.path.beside(along * M, side * setback * M), road.path.beside((along + length) * M, side * setback * M)];
    const width = Math.hypot(b.x - a.x, b.y - a.y) / M;
    if (width < 6) return 0;
    const [ux, uy] = [(b.x - a.x) / M / width, (b.y - a.y) / M / width];
    const depth = rows.depth * (0.9 + site.random() * 0.25);
    const [nx, ny] = [-uy * side, ux * side];
    const corners = [[0, 0], [width, 0], [width, depth], [0, depth]].map(([u, v]) => ({ x: a.x / M + ux * u + nx * v, y: a.y / M + uy * u + ny * v }));
    const [cx, cy] = [corners.reduce((sum, p) => sum + p.x, 0) / 4, corners.reduce((sum, p) => sum + p.y, 0) / 4];
    const inner = corners.map((p) => ({ x: p.x + (cx - p.x) * 0.04, y: p.y + (cy - p.y) * 0.04 }));
    const ordered = side < 0 ? [corners[2], corners[3], corners[0], corners[1]].reverse() : corners;
    if (!site.isOpen(inner) || site.hitsHouse(ordered) || fromRiver(cx, cy) < 14 + depth / 2) continue;
    site.draw(rows.style, ordered, rows.height + Math.round(site.random() * 20));
    return length;
  }
  return 0;
}

/** Small houses, garages and halls on what is left inside the blocks. */
function buildYards(site: Site): void {
  const size = 30;
  for (let y0 = 0; y0 < site.height; y0 += size) {
    for (let x0 = 0; x0 < site.width; x0 += size) {
      const name = districtOf(x0 + size / 2, y0 + size / 2);
      if (!name) continue;
      const district: District = DISTRICTS[name];
      for (let tries = (size * size) / district.packed; site.random() < tries; tries--) {
        const [id] = shuffled(site, district.yard);
        const { w, d } = sizeOf(id);
        const [x, y] = [x0 + site.random() * size, y0 + site.random() * size];
        const box = { x0: x, y0: y, x1: x + w, y1: y + d };
        if (site.hasRoom(box, 4) && !site.hasTwin(id, box, 16) && fromRiver(x, y) > 22 && fromRiver(x + w, y + d) > 22) site.build(roofSpec(id), x, y);
      }
    }
  }
}

export function grow({ x0, y0, x1, y1 }: Box, by: number): Box {
  return { x0: x0 - by, y0: y0 - by, x1: x1 + by, y1: y1 + by };
}
