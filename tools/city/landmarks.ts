import { districtOf, grow } from './districts.ts';
import { type Box, roofSpec, type Site, sizeOf } from './site.ts';

/** A building that belongs near a place. It takes the nearest free spot, at most `within` metres away. */
interface Landmark {
  roof: string;
  x: number;
  y: number;
  turned?: boolean;
  /** Free space kept around it in metres, and its ground. */
  clear?: number;
  ground?: string;
  within?: number;
}

const FORECOURT = { clear: 10, ground: 'asphalt' };

export const LANDMARKS: readonly Landmark[] = [
  // Old town, round the market square.
  { roof: 'church', x: 2440, y: 1780, clear: 6, ground: 'paving' },
  { roof: 'town_hall', x: 2440, y: 1895, clear: 4, ground: 'paving' },
  { roof: 'market_hall', x: 2590, y: 1800, clear: 4, ground: 'paving' },
  // On the island.
  { roof: 'atrium_office', x: 2425, y: 2350, clear: 4, ground: 'paving' },
  { roof: 'market_hall', x: 2592, y: 2350, clear: 4, ground: 'paving' },
  // Public buildings.
  { roof: 'station', x: 3440, y: 1740, clear: 7, ground: 'paving' },
  { roof: 'hospital', x: 1230, y: 1290, clear: 14, ground: 'asphalt' },
  { roof: 'hospital', x: 5640, y: 1600, clear: 12, ground: 'asphalt' },
  { roof: 'police_hq', x: 2090, y: 1500, clear: 8, ground: 'asphalt' },
  { roof: 'fire_station', x: 2920, y: 2110, ...FORECOURT },
  { roof: 'fire_station', x: 1480, y: 960, ...FORECOURT },
  { roof: 'fire_station', x: 6030, y: 2590, ...FORECOURT },
  { roof: 'school', x: 1240, y: 2420, clear: 10, ground: 'paving' },
  { roof: 'school', x: 2050, y: 950, clear: 10, ground: 'paving' },
  { roof: 'school', x: 2700, y: 2620, clear: 8, ground: 'paving' },
  { roof: 'school', x: 5640, y: 2060, clear: 10, ground: 'paving' },
  { roof: 'clinic', x: 2250, y: 2860, clear: 4 },
  { roof: 'clinic', x: 1760, y: 1500, clear: 4 },
  { roof: 'clinic', x: 6170, y: 1530, clear: 4 },
  ...[[2300, 1610], [2960, 1500], [1500, 2560], [2990, 890], [3600, 2150], [5480, 1260], [260, 1890], [5290, 4060], [2540, 3090]].map(([x, y]) => ({ roof: 'police_post', x, y, clear: 3, ground: 'asphalt' })),
  // Villages have a church as well.
  { roof: 'church', x: 6120, y: 1740, clear: 7 },
  { roof: 'church', x: 1850, y: 3835, clear: 7 },
  { roof: 'church', x: 260, y: 1790, clear: 7 },
  { roof: 'church', x: 1790, y: 2600, clear: 7 },
  // Shops.
  { roof: 'mall', x: 2780, y: 830, clear: 10, ground: 'paving' },
  { roof: 'mall', x: 1470, y: 1640, clear: 10, ground: 'asphalt' },
  { roof: 'mall', x: 5640, y: 700, clear: 10, ground: 'paving' },
  ...[[2140, 2690], [1220, 1900], [2950, 2690], [1880, 830], [5640, 1160], [6300, 2590], [340, 2440], [2620, 3700]].map(([x, y]) => ({ roof: 'supermarket', x, y, clear: 9, ground: 'asphalt' })),
  ...[[3460, 1050], [3460, 2070], [3560, 2500]].map(([x, y]) => ({ roof: 'car_dealer', x, y, clear: 9, ground: 'asphalt' })),
  { roof: 'parking_deck', x: 2300, y: 1500, clear: 5, ground: 'asphalt' },
  { roof: 'parking_deck', x: 2990, y: 950, clear: 5, ground: 'asphalt' },
  // Pumps face the street; the canopy is at the bottom, turned buildings have it at the top.
  { roof: 'fuel_station', x: 2540, y: 600, ...FORECOURT },
  { roof: 'fuel_station', x: 1100, y: 1820, ...FORECOURT },
  { roof: 'fuel_station', x: 3460, y: 960, ...FORECOURT },
  { roof: 'fuel_station', x: 2460, y: 3100, turned: true, ...FORECOURT },
  { roof: 'fuel_station', x: 3340, y: 1900, turned: true, ...FORECOURT },
  { roof: 'fuel_station', x: 5860, y: 1460, ...FORECOURT },
  { roof: 'fuel_station', x: 240, y: 2455, ...FORECOURT },
  { roof: 'fuel_station', x: 1600, y: 3690, turned: true, ...FORECOURT },
  { roof: 'fuel_station', x: 6960, y: 2240, ...FORECOURT },
  // Workshops.
  ...[[3600, 2600], [1580, 2350], [3240, 2250], [5880, 2300], [1160, 3700], [2250, 1000]].map(([x, y]) => ({ roof: 'respray_garage', x, y, clear: 6, ground: 'asphalt' })),
  { roof: 'inn_terrace', x: 2680, y: 2262, clear: 9 },
  { roof: 'inn_terrace', x: 5480, y: 2620, clear: 6 },
  { roof: 'inn_terrace', x: 4640, y: 3800, clear: 6 },
];

/** Open places that stay free of houses. */
export interface Square extends Box {
  ground: string;
  use: 'market' | 'plaza' | 'park' | 'playground';
}
export const SQUARES: readonly Square[] = [
  { x0: 2512, y0: 1866, x1: 2634, y1: 1950, ground: 'paving', use: 'market' },
  { x0: 2186, y0: 1456, x1: 2324, y1: 1562, ground: 'grass', use: 'park' },
  { x0: 2680, y0: 1456, x1: 2790, y1: 1560, ground: 'paving', use: 'market' },
  { x0: 3400, y0: 1795, x1: 3480, y1: 1832, ground: 'paving', use: 'plaza' },
  { x0: 2352, y0: 1312, x1: 2408, y1: 1425, ground: 'paving', use: 'plaza' },
  { x0: 3208, y0: 1752, x1: 3270, y1: 1832, ground: 'grass', use: 'playground' },
  { x0: 1826, y0: 1995, x1: 1966, y1: 2114, ground: 'grass', use: 'park' },
  { x0: 1826, y0: 1756, x1: 1966, y1: 1826, ground: 'paving', use: 'market' },
  { x0: 1360, y0: 922, x1: 1660, y1: 1100, ground: 'meadow', use: 'park' },
  { x0: 1360, y0: 1780, x1: 1540, y1: 1826, ground: 'grass', use: 'playground' },
  { x0: 1160, y0: 2100, x1: 1320, y1: 2205, ground: 'grass', use: 'park' },
  { x0: 2902, y0: 916, x1: 3066, y1: 1002, ground: 'concrete', use: 'plaza' },
  { x0: 2714, y0: 660, x1: 2850, y1: 752, ground: 'concrete', use: 'plaza' },
  { x0: 2160, y0: 2600, x1: 2275, y1: 2672, ground: 'grass', use: 'playground' },
  { x0: 2805, y0: 2585, x1: 2935, y1: 2675, ground: 'paving', use: 'market' },
  { x0: 2250, y0: 2945, x1: 2355, y1: 3040, ground: 'grass', use: 'playground' },
  { x0: 2775, y0: 2946, x1: 2885, y1: 3040, ground: 'grass', use: 'park' },
  { x0: 2060, y0: 2820, x1: 2215, y1: 2918, ground: 'meadow', use: 'park' },
  { x0: 5480, y0: 1760, x1: 5800, y1: 1880, ground: 'grass', use: 'park' },
  { x0: 5480, y0: 1010, x1: 5560, y1: 1100, ground: 'paving', use: 'market' },
];

export interface CarPark {
  x: number;
  y: number;
  /** Bays per row. */
  bays: number;
  rows: 1 | 2;
  wheelchairs?: number;
  /** Share of taken bays. */
  full: number;
}

/** Car parks near a place, like the landmarks. */
export const CAR_PARKS: readonly CarPark[] = [
  { x: 2780, y: 880, bays: 32, rows: 2, wheelchairs: 4, full: 0.5 },
  { x: 1470, y: 1700, bays: 30, rows: 2, wheelchairs: 4, full: 0.45 },
  { x: 5640, y: 760, bays: 34, rows: 2, wheelchairs: 3, full: 0.55 },
  { x: 3540, y: 1790, bays: 24, rows: 2, wheelchairs: 3, full: 0.6 },
  { x: 1230, y: 1340, bays: 26, rows: 2, wheelchairs: 5, full: 0.5 },
  { x: 5640, y: 1660, bays: 26, rows: 2, wheelchairs: 5, full: 0.4 },
  { x: 2140, y: 2650, bays: 18, rows: 1, wheelchairs: 1, full: 0.5 },
  { x: 1220, y: 1950, bays: 22, rows: 2, wheelchairs: 1, full: 0.5 },
  { x: 2950, y: 2740, bays: 18, rows: 1, wheelchairs: 1, full: 0.5 },
  { x: 1880, y: 790, bays: 18, rows: 1, wheelchairs: 1, full: 0.5 },
  { x: 5640, y: 1210, bays: 24, rows: 2, wheelchairs: 2, full: 0.5 },
  { x: 2050, y: 1560, bays: 20, rows: 2, full: 0.5 },
  { x: 3190, y: 1080, bays: 22, rows: 2, wheelchairs: 2, full: 0.5 },
  { x: 2620, y: 3760, bays: 16, rows: 1, wheelchairs: 1, full: 0.4 },
  { x: 5290, y: 4000, bays: 18, rows: 1, full: 0.4 },
  { x: 3250, y: 3075, bays: 34, rows: 2, wheelchairs: 3, full: 0.5 },
  { x: 850, y: 2300, bays: 24, rows: 2, wheelchairs: 2, full: 0.4 },
];

/** Offsets round a place, nearest first. */
const SPIRAL: readonly (readonly [number, number])[] = Array.from({ length: 61 * 61 }, (_, i) => [((i % 61) - 30) * 3, (Math.floor(i / 61) - 30) * 3] as const)
  .sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));

/** The nearest free spot for a rectangle round a place, null within `within` metres. */
export function findRoom(site: Site, x: number, y: number, w: number, d: number, clear: number, within = 90): Box | null {
  for (const [dx, dy] of SPIRAL) {
    if (Math.hypot(dx, dy) > within) return null;
    const box = { x0: Math.round(x + dx - w / 2), y0: Math.round(y + dy - d / 2), x1: Math.round(x + dx - w / 2) + w, y1: Math.round(y + dy - d / 2) + d };
    if (site.isFree(grow(box, clear))) return box;
  }
  return null;
}

/** Puts squares, landmarks and car parks on the empty site. Returns everything that did not fit. */
export function placeLandmarks(site: Site): string[] {
  const problems: string[] = [];
  for (const square of SQUARES) {
    if (square.ground !== 'grass') site.rectangle('areas', square.ground, square);
    site.takeFree(square, square.use);
  }
  for (const { roof, x, y, turned = false, clear = 0, ground, within } of LANDMARKS) {
    const { w, d } = sizeOf(roof);
    const box = findRoom(site, x, y, w, d, Math.min(clear, 4), within);
    if (!box) {
      problems.push(`${roof} at ${x},${y} has no room`);
      continue;
    }
    site.build(roofSpec(roof), box.x0, box.y0, { turned });
    const around = grow(box, clear);
    if (ground) site.rectangle('areas', ground, around);
    site.takeFree(around, 'yard');
  }
  for (const { x, y, ...park } of CAR_PARKS) {
    const box = findRoom(site, x, y, park.bays * BAY.width, BAY.depth * park.rows + AISLE, 1, 120);
    if (!box || !placeCarPark(site, box.x0, box.y0, park)) problems.push(`car park at ${x},${y} has no room`);
  }
  return problems;
}

const BAY = { width: 2.5, depth: 5.5 };
const AISLE = 6.5;
const CARS = ['aal', 'tern', 'sommer', 'wasp', 'vesper', 'libelle', 'brise', 'falter', 'zephyr', 'ferro', 'kaiser', 'flitzer', 'flitzer', 'ferro', 'kaiser', 'comet', 'stier'];

export function parkedCar(site: Site): { vehicle: string } {
  return { vehicle: CARS[Math.floor(site.random() * CARS.length)] };
}

function placeCarPark(site: Site, x0: number, y0: number, { bays, rows, wheelchairs = 0, full }: Omit<CarPark, 'x' | 'y'>): boolean {
  const x1 = x0 + bays * BAY.width;
  const y1 = y0 + BAY.depth * rows + AISLE;
  const ground = grow({ x0, y0, x1, y1 }, 1);
  site.rectangle('areas', 'asphalt', grow(ground, 3));
  for (let row = 0; row < rows; row++) {
    const top = row === 0 ? y0 : y1 - BAY.depth;
    site.rectangle('markings', 'car_park', { x0, y0: top, x1, y1: top + BAY.depth }, row === 1, wheelchairs > 0 && row === 0 ? { value: wheelchairs } : undefined);
    for (let i = row === 0 ? wheelchairs : 0; i < bays; i++) {
      if (site.random() >= full) continue;
      // Some drive in forwards, some back in.
      site.point('spawns', 'vehicle', x0 + (i + 0.5) * BAY.width, top + BAY.depth / 2, site.random() < 0.7 === (row === 0) ? -90 : 90, parkedCar(site));
    }
  }
  site.take(ground, 'car park');
  return true;
}

export const isTown = (x: number, y: number): boolean => districtOf(x, y) !== null;
