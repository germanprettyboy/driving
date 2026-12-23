import type { Point } from '../../src/physics/polygon.ts';
import { beside, flow, type Pair } from './net.ts';

/** Middle of the river, from the southern edge of the map to the bay. */
const COURSE: readonly Pair[] = [
  [1250, 4310], [1290, 4000], [1270, 3760], [1350, 3480], [1500, 3160], [1730, 2790], [1930, 2530], [2150, 2400], [2500, 2350], [2850, 2355], [3180, 2325], [3500, 2275], [3850, 2290], [4170, 2300],
];
export const RIVER = flow(COURSE, 10);
export const RIVER_HALF = 27;
/** The island in the middle of the city, between two arms of the river. */
const ISLAND = { x: 2500, half: 34, length: 165 };

/** Half the width of the river at a point of its course. */
export function riverHalf([x, y]: Pair): number {
  const mouth = Math.max(0, (x - 3900) / 270) * 50;
  if (y > 2500 && x < 2000) return RIVER_HALF + mouth;
  const near = Math.min(Math.max((ISLAND.length + 130 - Math.abs(x - ISLAND.x)) / 200, 0), 1);
  return RIVER_HALF + mouth + 32 * (near * near * (3 - 2 * near));
}

/** Streets on both banks keep this distance from the water, measured to their middle. */
export const BANK_STREET = 15;

export function bankStreet(side: 1 | -1): Pair[] {
  return beside(RIVER, (i) => side * (riverHalf(RIVER[i]) + BANK_STREET));
}

const quay = (x0: number, y0: number, y1: number): Pair[] => [[4150, y0], [x0, y0], [x0, y1], [4150, y1]];

/** Outline of the bay, first down its western shore with the docks, then up the beach. */
const WEST_SHORE: readonly Pair[] = [
  ...flow([[4140, 0], [4110, 140], [4130, 330], [4085, 480], [4110, 640], [4150, 800]], 14), [4150, 1090],
  ...quay(4022, 1130, 1200), ...quay(4022, 1340, 1410), ...quay(4022, 1590, 1660), ...quay(4022, 1980, 2050), [4150, 2200],
];
const EAST_SHORE: readonly Pair[] = flow([
  [4150, 2400], [4180, 2560], [4290, 2740], [4500, 2850], [4760, 2870], [5010, 2790], [5170, 2620], [5232, 2380], [5268, 2050], [5290, 1700], [5298, 1350],
  [5270, 1050], [5258, 750], [5285, 420], [5320, 150], [5330, 0],
], 14);

const points = (pairs: readonly Pair[]): Point[] => pairs.map(([x, y]) => ({ x, y }));

export const BAY: readonly Point[] = points([...WEST_SHORE, ...EAST_SHORE]);

const banks = (side: 1 | -1): Pair[] => beside(RIVER, (i) => side * riverHalf(RIVER[i]));
export const RIVER_SHAPE: readonly Point[] = points([...banks(1), ...banks(-1).reverse()]);

export const ISLAND_SHAPE: readonly Point[] = Array.from({ length: 40 }, (_, i) => {
  const angle = (i / 40) * Math.PI * 2;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return { x: ISLAND.x + ISLAND.length * Math.sign(c) * Math.abs(c) ** 0.8, y: 2350 + ISLAND.half * Math.sign(s) * Math.abs(s) ** 0.9 };
});

/** The sandy part of the eastern shore, from its southern end upwards, and how far one can wade in. */
const SAND_FROM = EAST_SHORE.findIndex(([x]) => x > 5160);
const SHORE = EAST_SHORE.slice(SAND_FROM);
export const WADING = 16;
export const PROMENADE = 5412;
export const SHALLOWS: readonly Point[] = points([...SHORE, ...beside(SHORE, () => -WADING).reverse()]);
export const FLOATS: readonly Point[] = points(beside(SHORE, () => -WADING + 0.5));
export const SAND: readonly Point[] = points([...SHORE, [PROMENADE, 0], [PROMENADE, 2560], [5330, 2720]]);
export const isBeach = ({ x, y }: Point): boolean => y > -1 && x > 5160 && x < 5345 && y < 2625;
/** Small lakes in the countryside. */
const pond = (x: number, y: number, w: number, h: number): Point[] => Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2;
  const wobble = 1 + Math.sin(angle * 3 + x) * 0.12 + Math.sin(angle * 2 + y) * 0.1;
  return { x: x + Math.cos(angle) * w * wobble, y: y + Math.sin(angle) * h * wobble };
});
export const PONDS: readonly Point[][] = [pond(3090, 480, 90, 52), pond(6330, 2010, 80, 60), pond(780, 1690, 48, 34), pond(4080, 3180, 50, 34), pond(1590, 1010, 34, 24)];
export const WATERS: readonly (readonly Point[])[] = [BAY, RIVER_SHAPE, ...PONDS];
