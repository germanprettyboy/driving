import { type Block, type Box, roofSpec, type Site, sizeOf } from './site.ts';
import { BOULEVARD, LOWER, NORTH, SOUTH, UPPER } from './streets.ts';

/** How a part of the city is built. Lengths in metres. */
export interface District {
  /** Ground between the houses. */
  ground: string;
  /** Distance of the houses from the pavement, and between neighbours. */
  setback: readonly [number, number];
  gap: readonly [number, number];
  /** Roofs with how often they are picked. */
  roofs: Readonly<Record<string, number>>;
  /** Smaller things behind the houses. */
  yard: Readonly<Record<string, number>>;
  /** One tree for so many free square metres. */
  trees: number;
  /** Whether courtyards may become car parks. */
  parking: number;
  /** One attempt at a building behind the houses for so many square metres. */
  packed?: number;
}

const HOUSES = {
  red_gable: 4, brown_skylights: 4, slate_hip: 3, grey_solar: 3, red_t_gable: 3, blue_dormers: 3, slate_cross: 2, modern_deck: 2, town_dormers: 1,
};

export const DISTRICTS = {
  suburb: { ground: 'grass', setback: [4, 7], gap: [5, 10], roofs: HOUSES, yard: { us_garage: 4, green_pyramid: 2, ...HOUSES }, trees: 95, parking: 0 },
  terraces: {
    ground: 'grass', setback: [3, 5], gap: [3, 7],
    roofs: { ...HOUSES, town_row: 9, town_dormers: 3, solar_block: 4, green_roof: 3, inn_terrace: 1 }, yard: { us_garage: 5, ...HOUSES }, trees: 110, parking: 0.2,
  },
  inner: {
    ground: 'paving', setback: [1, 2], gap: [0, 3],
    roofs: {
      gravel_block: 4, slab_block: 2, corner_terrace: 3, green_roof: 3, u_apartments: 3, mansard_zinc: 4, solar_block: 4, courtyard_block: 2, town_corner: 2,
      town_dormers: 2, town_row: 2, hotel_terrace: 1, office_ac: 1,
    },
    yard: { us_garage: 1 }, trees: 120, parking: 0.35, packed: 900,
  },
  old: {
    ground: 'cobble', setback: [0, 1], gap: [0, 1],
    roofs: { town_dormers: 5, town_row: 3, town_corner: 4, town_narrow: 6, courtyard_block: 2, mansard_zinc: 3, inn_terrace: 1, red_gable: 1, corner_terrace: 1 },
    yard: { town_dormers: 3, red_gable: 2, brown_skylights: 2, town_narrow: 3, slate_hip: 1, town_corner: 1 }, trees: 260, parking: 0,
  },
  towers: {
    ground: 'concrete', setback: [4, 8], gap: [6, 14],
    roofs: {
      tower_core: 3, tower_steps: 3, tower_garden: 3, tower_twin: 3, tower_helipad: 3, tower_dome: 3, office_ac: 3, atrium_office: 3, hotel_terrace: 2, parking_deck: 1,
    },
    yard: {}, trees: 150, parking: 0.5,
  },
  industry: {
    ground: 'concrete', setback: [4, 7], gap: [7, 16],
    roofs: { factory_sawtooth: 3, warehouse: 4, logistics: 3, boiler_house: 2, tank_farm: 2, respray_garage: 2, car_dealer: 1, office_ac: 1 },
    yard: {}, trees: 700, parking: 0.6,
  },
} satisfies Record<string, District>;

export type DistrictName = keyof typeof DISTRICTS;

/** Which part of the city a block belongs to, or null for everything outside. */
export function districtOf({ x0, y0, x1, y1 }: Box): DistrictName | null {
  const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
  // The land around the city hangs together and is no block.
  if (y1 - y0 > 160) return null;
  if (x < 200 || x > 2800 || y < NORTH) return null;
  if (y > SOUTH) return x > 600 && x < 2400 ? 'industry' : null;
  if (x < 600) return y > UPPER && y < LOWER && x > 400 ? 'terraces' : 'suburb';
  if (x < 1000) return y > LOWER ? 'terraces' : 'inner';
  if (x < 1500) return y < BOULEVARD ? 'old' : y < LOWER ? 'inner' : 'terraces';
  if (x < 1860) return 'towers';
  if (x < 2004) return null;
  if (x < 2400) return y > LOWER ? 'terraces' : 'inner';
  return y > BOULEVARD && y < LOWER ? 'terraces' : 'suburb';
}

/** Equal roofs should stand this far apart; the map check asks for 15 m. */
const TWINS = [90, 45, 16];

export function between(site: Site, [low, high]: readonly [number, number]): number {
  return low + site.random() * (high - low);
}

/** Roofs in random order, frequent ones earlier. */
function shuffled(site: Site, roofs: Readonly<Record<string, number>>): string[] {
  return Object.entries(roofs).map(([id, weight]) => ({ id, key: site.random() ** (1 / weight) })).sort((a, b) => b.key - a.key).map(({ id }) => id);
}

type Side = 'top' | 'bottom' | 'left' | 'right';

/** Builds along the four sides of a block, then behind the houses. */
export function buildBlock(site: Site, block: Block, district: District): void {
  for (const side of ['top', 'bottom', 'left', 'right'] as const) buildSide(site, block, district, side);
  const tries = Math.floor(block.area / (district.packed ?? 260));
  for (let i = 0; i < tries && Object.keys(district.yard).length > 0; i++) {
    const [id] = shuffled(site, district.yard);
    const { w, d } = sizeOf(id);
    const [x, y] = [block.x0 + 3 + site.random() * (block.x1 - block.x0 - w - 6), block.y0 + 3 + site.random() * (block.y1 - block.y0 - d - 6)];
    const box = { x0: x, y0: y, x1: x + w, y1: y + d };
    if (site.hasRoom(box, 3) && !site.hasTwin(id, box, 16)) site.build(roofSpec(id), x, y);
  }
}

export function grow({ x0, y0, x1, y1 }: Box, by: number): Box {
  return { x0: x0 - by, y0: y0 - by, x1: x1 + by, y1: y1 + by };
}

function buildSide(site: Site, block: Block, district: District, side: Side): void {
  const isRow = side === 'top' || side === 'bottom';
  const [start, end] = isRow ? [block.x0, block.x1] : [block.y0, block.y1];
  const depth = isRow ? block.y1 - block.y0 : block.x1 - block.x0;
  let along = start + between(site, district.setback);
  while (along < end - 6) {
    const setback = between(site, district.setback);
    const fitting = (twins: number): { id: string; left: number; top: number; size: number } | null => {
      for (const id of shuffled(site, district.roofs)) {
        const { w, d } = sizeOf(id);
        // Leave room for a row on the other side of the block.
        if ((isRow ? d : w) > depth - setback * 2 || (isRow ? w : d) > end - along - 1) continue;
        const left = isRow ? along : side === 'left' ? block.x0 + setback : block.x1 - setback - w;
        const top = isRow ? (side === 'top' ? block.y0 + setback : block.y1 - setback - d) : along;
        const box = { x0: left, y0: top, x1: left + w, y1: top + d };
        const room = Math.min(district.gap[0], 3);
        if (site.hasRoom(box, room) && !site.hasTwin(id, box, twins)) return { id, left, top, size: isRow ? w : d };
      }
      return null;
    };
    const found = TWINS.reduce<ReturnType<typeof fitting>>((best, twins) => best ?? fitting(twins), null);
    if (!found) {
      along += 2;
      continue;
    }
    const { id, left, top, size } = found;
    // The corner of an L points into the block at its top left; mirrored it fits the top right corner.
    const mirrored = isL(id) && side === 'top' && along + size > end - 12;
    const built = site.build(roofSpec(id), left, top, { mirrored });
    along = (isRow ? built.x1 : built.y1) + between(site, district.gap);
  }
}

const isL = (id: string): boolean => id === 'town_corner' || id === 'corner_terrace';
