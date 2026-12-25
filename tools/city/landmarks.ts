import carList from '../../data/cars.json' with { type: 'json' };
import { carId } from '../../src/physics/cars.ts';
import { grow } from './districts.ts';
import { type Box, roofSpec, type Site, sizeOf } from './site.ts';
import { BOULEVARD, HARBOUR, LOWER, NORTH, SOUTH, UPPER } from './streets.ts';

/** A building with a fixed place: `x` is its middle, `y` its top or bottom edge. */
interface Landmark {
  roof: string;
  x: number;
  top?: number;
  bottom?: number;
  turned?: boolean;
  /** Free space kept around it in metres. */
  clear?: number;
}

/** Distance from the middle of the boulevard to the houses. */
const BESIDE_BOULEVARD = 20;

export const LANDMARKS: readonly Landmark[] = [
  // Old town, around the market square.
  { roof: 'church', x: 1218, bottom: UPPER - 6, clear: 5 },
  { roof: 'market_hall', x: 1318, bottom: UPPER - 6, clear: 3 },
  { roof: 'town_hall', x: 1318, bottom: BOULEVARD - BESIDE_BOULEVARD, clear: 3 },
  { roof: 'station', x: 1420, top: BOULEVARD + 26, clear: 6 },
  // Public buildings.
  { roof: 'hospital', x: 2056, top: NORTH + 14, clear: 8 },
  { roof: 'police_hq', x: 2300, top: BOULEVARD + 22, clear: 4 },
  { roof: 'fire_station', x: 860, top: LOWER + 10, clear: 4 },
  { roof: 'school', x: 252, top: LOWER - 58, clear: 5 },
  { roof: 'school', x: 2120, top: BOULEVARD + 24, clear: 5 },
  { roof: 'clinic', x: 452, top: NORTH + 9, clear: 3 },
  { roof: 'clinic', x: 2650, top: LOWER + 9, clear: 3 },
  { roof: 'police_post', x: 1019, bottom: BOULEVARD - BESIDE_BOULEVARD, clear: 2 },
  { roof: 'police_post', x: 2430, top: LOWER + 11, clear: 2 },
  { roof: 'police_post', x: 215, top: NORTH + 20, clear: 2 },
  // Shops along the boulevard and the southern ring.
  { roof: 'mall', x: 2500, bottom: BOULEVARD - 24, clear: 5 },
  { roof: 'supermarket', x: 2652, bottom: BOULEVARD - 24, clear: 4 },
  { roof: 'supermarket', x: 430, top: BOULEVARD + 22, clear: 4 },
  { roof: 'supermarket', x: 770, top: LOWER + 26, clear: 4 },
  { roof: 'parking_deck', x: 1046, top: BOULEVARD + 22, clear: 4 },
  { roof: 'parking_deck', x: 1542, top: LOWER + 10, clear: 4 },
  { roof: 'car_dealer', x: 1040, bottom: SOUTH - 20, clear: 4 },
  { roof: 'car_dealer', x: 1720, top: SOUTH + 22, clear: 4 },
  { roof: 'car_dealer', x: 2736, bottom: BOULEVARD - 22, clear: 4 },
  // Pumps face the street; the canopy is at the bottom, turned buildings have it at the top.
  { roof: 'fuel_station', x: 1500, bottom: NORTH - 14, clear: 9 },
  { roof: 'fuel_station', x: 560, top: BOULEVARD + 21, turned: true, clear: 9 },
  { roof: 'fuel_station', x: 1250, top: SOUTH + 21, turned: true, clear: 9 },
  { roof: 'fuel_station', x: 2540, top: BOULEVARD + 21, turned: true, clear: 9 },
  // Workshops hide behind other houses.
  { roof: 'respray_garage', x: 700, top: HARBOUR + 26, clear: 4 },
  { roof: 'respray_garage', x: 1590, top: UPPER + 40, clear: 4 },
  { roof: 'respray_garage', x: 2250, top: LOWER + 84, clear: 4 },
  // Beer garden at the river.
  { roof: 'inn_terrace', x: 2320, top: NORTH + 22, clear: 10 },
];

/** Open places that stay free of houses. */
export const SQUARES: readonly (Box & { ground: string; trees: number })[] = [
  { x0: 1255, y0: UPPER + 4, x1: 1380, y1: BOULEVARD - 48, ground: 'paving', trees: 420 },
  { x0: 1385, y0: BOULEVARD + 17, x1: 1492, y1: BOULEVARD + 26, ground: 'paving', trees: 900 },
  { x0: 2212, y0: NORTH + 8, x1: 2388, y1: UPPER - 8, ground: 'grass', trees: 55 },
  { x0: 1690, y0: UPPER + 8, x1: 1850, y1: UPPER + 50, ground: 'grass', trees: 80 },
];

/** Car parks: rows of bays with an aisle between them. `x0` and `x1` are multiples of 2.5 m apart. */
export interface CarPark {
  x0: number;
  y0: number;
  /** Bays per row. */
  bays: number;
  rows: 1 | 2;
  wheelchairs?: number;
  /** Share of taken bays. */
  full: number;
}

export const CAR_PARKS: readonly CarPark[] = [
  { x0: 2414, y0: UPPER + 12, bays: 30, rows: 2, wheelchairs: 4, full: 0.45 },
  { x0: 2610, y0: UPPER + 14, bays: 28, rows: 2, wheelchairs: 2, full: 0.4 },
  { x0: 455, y0: BOULEVARD + 22, bays: 15, rows: 2, wheelchairs: 2, full: 0.4 },
  { x0: 724, y0: LOWER + 9, bays: 24, rows: 1, wheelchairs: 1, full: 0.5 },
  { x0: 2014, y0: NORTH + 61, bays: 26, rows: 2, wheelchairs: 4, full: 0.5 },
  { x0: 1395, y0: BOULEVARD + 62, bays: 34, rows: 2, wheelchairs: 3, full: 0.55 },
  { x0: 2280, y0: BOULEVARD + 60, bays: 30, rows: 2, wheelchairs: 1, full: 0.5 },
];

/** Puts landmarks, squares and car parks on the empty site. Returns everything that did not fit. */
export function placeLandmarks(site: Site): string[] {
  const problems: string[] = [];
  for (const { roof, x, top, bottom, turned = false, clear = 0 } of LANDMARKS) {
    const { w, d } = sizeOf(roof);
    const y = top ?? (bottom ?? 0) - d;
    const box = { x0: x - w / 2, y0: y, x1: x + w / 2, y1: y + d };
    if (!site.isFree(box)) {
      problems.push(`${roof} at ${x},${y} has no room`);
      continue;
    }
    site.build(roofSpec(roof), box.x0, box.y0, { turned });
    const around = grow(box, clear);
    if (roof === 'fuel_station') site.rectangle('areas', 'asphalt', turned ? { ...around, y0: box.y0 - 6 } : { ...around, y1: box.y1 + 9 });
    site.takeFree(around, 'yard');
  }
  for (const park of CAR_PARKS) if (!placeCarPark(site, park)) problems.push(`car park at ${park.x0},${park.y0} has no room`);
  for (const square of SQUARES) {
    site.rectangle('areas', square.ground, square);
    site.takeFree(square, 'square');
  }
  return problems;
}

const BAY = { width: 2.5, depth: 5.5 };
const AISLE = 6.5;
/** How often a car of a class is parked: everyday cars fill the streets, a hypercar is a find. Race cars stay away. */
const PARKED: Readonly<Record<string, number>> = {
  'Hot hatch': 10, 'Sports sedan': 10, Coupe: 6, Roadster: 4, 'Grand tourer': 4, Muscle: 4, Classic: 3, Supercar: 2, Hypercar: 1,
};
const CARS = (carList as { name: string; class: string }[]).flatMap((car) => Array<string>(PARKED[car.class] ?? 0).fill(carId(car.name)));

export function parkedCar(site: Site): { vehicle: string } {
  return { vehicle: CARS[Math.floor(site.random() * CARS.length)] };
}

export function placeCarPark(site: Site, { x0, y0, bays, rows, wheelchairs = 0, full }: CarPark): boolean {
  const x1 = x0 + bays * BAY.width;
  const y1 = y0 + BAY.depth * rows + AISLE;
  const ground = grow({ x0, y0, x1, y1 }, 1);
  if (!site.isFree(ground)) return false;
  site.rectangle('areas', 'asphalt', ground);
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
