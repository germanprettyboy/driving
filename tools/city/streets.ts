import { type Corner, Net, type Pair, type Street } from './net.ts';
import { bankStreet } from './water.ts';

export const WIDTH = 7200;
export const HEIGHT = 4300;
/** Middle of the old town. */
export const CENTRE = { x: 2500, y: 1850 };

/** Half the size of the three rings, and the radius of their corners. */
export const OLD_RING = { x: 340, y: 270, r: 120 };
export const MIDDLE_RING = { x: 880, y: 720, r: 260 };
const OUTER = { left: 1060, top: 640, bottom: 3060, r: 450 };

/** Places where slanted avenues cross the corners of the rings: old town ring, middle ring, outer ring. */
const NW: readonly Pair[] = [[2195.1, 1615.1], [1696.2, 1206.2], [1191.8, 771.8]];
const SW: readonly Pair[] = [[2195.1, 2084.9], [1696.2, 2493.8], [1191.8, 2928.2]];
const NE: readonly Pair[] = [[2804.9, 1615.1], [3303.8, 1206.2]];
const SE: readonly Pair[] = [[2804.9, 2084.9], [3303.8, 2493.8]];

export const MAIN_NORTH = 260;
/** Straight parts of the Autobahn, where roads with slip roads cross it. */
export const LOOP: readonly Corner[] = [
  [560, 760, 500], [1000, 260, 600], [3160, 260, 600], [3800, 900, 600], [6300, 900, 600], [6680, 1300, 600], [6680, 2900, 600], [6200, 3480, 600], [3600, 3420, 2500],
  [1100, 3560, 450], [560, 3100, 450],
];

const TRAM = { lanes: 2, tags: 'tram_separate' };
const parking = { tags: 'parking' };
const bridge = { bridge: true };

const net = new Net();

/** Exits and entries on both sides of a road that crosses the Autobahn at a right angle. `along` is the direction of the Autobahn there. */
function slipRoads(x: number, y: number, along: Pair, away: Pair = [-along[1], along[0]]): void {
  const [ax, ay] = along;
  const [nx, ny] = [-ay, ax];
  const at = (u: number, v: number): Corner => [x + ax * u + nx * v, y + ay * u + ny * v];
  const meet = (v: number): Corner => [x + away[0] * v, y + away[1] * v];
  const more = { oneway: true, corner: 500, speed: 60 };
  // Whoever drives along the line of the Autobahn is on the side of the normal.
  for (const side of [1, -1]) {
    net.add('rural', [at(-205 * side, 13 * side), at(-145 * side, 26 * side), at(-78 * side, 62 * side), meet(74 * side)], more);
    net.add('rural', [meet(74 * side), at(78 * side, 62 * side), at(145 * side, 26 * side), at(205 * side, 13 * side)], more);
  }
}

/** A closed ring street round a place. */
function ring(kind: string, x: number, y: number, a: number, b: number, r: number, more: Street['more'] = {}): void {
  net.add(kind, [[x - a, y - b, r], [x + a, y - b, r], [x + a, y + b, r], [x - a, y + b, r]], more, true);
}

function skeleton(): void {
  const { x, y } = CENTRE;
  net.add('autobahn', LOOP, { lanes: 3, bridge: true }, true);
  ring('city_main', x, y, OLD_RING.x, OLD_RING.y, OLD_RING.r, TRAM);
  ring('city_main', x, y, MIDDLE_RING.x, MIDDLE_RING.y, MIDDLE_RING.r, { lanes: 3, median: 80, speed: 60 });
  net.add('city_main', [[3420, 780], [3290, OUTER.top, 160], [OUTER.left, OUTER.top, OUTER.r], [OUTER.left, OUTER.bottom, OUTER.r], [3300, OUTER.bottom, 200], [3541.5, 2688.8]], { speed: 60 });

  // Straight avenues carry the trams, and beyond the outer ring they lead over the Autobahn.
  net.add('city_main', [[x, 1580], [x, OUTER.top]], TRAM);
  net.add('city_main', [[x, 2120], [x, OUTER.bottom]], TRAM);
  net.add('city_main', [[2160, y], [OUTER.left, y]], TRAM);
  net.add('city_main', [[2840, y], [3980, y]], TRAM);
  net.add('city_main', [[x, OUTER.top], [x, 120]], bridge);
  net.add('city_main', [[x, OUTER.bottom], [x, 3660]], bridge);
  net.add('city_main', [[OUTER.left, y], [200, y]], bridge);
  slipRoads(x, 260, [1, 0]);
  slipRoads(x, 3481.6, [-0.99843, 0.0559], [0, -1]);
  slipRoads(560, y, [0, -1]);

  // Slanted avenues.
  net.add('city_main', NW.map(([a, b]) => [a, b]), {});
  net.add('city_main', SW.map(([a, b]) => [a, b]), {});
  net.add('city_main', [...NE, [3420, 1090, 120], [3420, 700]], {});
  net.add('city_main', [...SE, [3700, 2820]], {});
  net.add('rural', [NW[2], [590, 253, 120], [420, 253]], { ...bridge, speed: 70 });
  net.add('rural', [SW[2], [620, 3420, 120], [430, 3560]], { ...bridge, speed: 70 });
  net.add('rural', [[3420, 700], [3640, 480, 120], [3640, 120]], { ...bridge, speed: 70 });
}

function countryRoads(): void {
  // One long way round the outside of the loop, over the mountains in the south. Only the bay interrupts it.
  net.add('rural', [[3940, 120], [420, 120, 90], [420, 330, 120], [200, 640, 160], [200, 3220, 160], [430, 3560]], { speed: 80 });
  net.add('rural', [[430, 3560], [620, 3660, 200], [2500, 3660]], { speed: 80 });
  net.add('rural', [
    [2500, 3660], [3240, 3690, 300], [3560, 3930, 60], [3760, 3640, 50], [3950, 4060, 55], [4200, 3800, 60], [4560, 3830, 200], [4900, 4090, 130], [5230, 4090],
  ], { speed: 60 });
  net.add('rural', [[5230, 4090], [5560, 4090, 90], [5760, 3820, 60], [6000, 4110, 60], [6260, 3830, 100], [6720, 3700, 180], [7000, 3320, 200], [7000, 2200]], { speed: 60 });
  net.add('rural', [[7000, 2200], [7000, 560, 140], [5820, 560]], { speed: 80 });

  // Eastern shore and the villages behind it.
  net.add('city', [[5460, 60], [5460, 2560]], { tags: 'cycle_lane' });
  net.add('rural', [[3700, 2820], [4080, 3010, 260], [5230, 2985]], { speed: 80 });
  net.add('rural', [[5230, 2985], [5460, 2790, 160], [5460, 2560]], { speed: 80 });
  net.add('rural', [[5820, 400], [5820, 2560]], { ...bridge, speed: 80 });
  slipRoads(5820, 900, [1, 0]);
  for (const at of [400, 1300, 1900, 2560]) net.add('city', [[5460, at], [5820, at]]);
  net.add('rural', [[5820, 1500], [7000, 1500]], { ...bridge, speed: 80 });
  net.add('rural', [[5820, 2200], [7000, 2200]], { ...bridge, speed: 80 });
  slipRoads(6680, 2200, [0, 1]);
  net.add('rural', [[5820, 2560], [6330, 2560]], { speed: 70 });
  net.add('rural', [[5230, 2985], [5230, 4090]], { ...bridge, speed: 70 });

  // Lanes from the outer ring to the west.
  net.add('rural', [[OUTER.left, 1230], [200, 1230]], { ...bridge, speed: 70 });
  net.add('rural', [[OUTER.left, 2480], [200, 2480]], { ...bridge, speed: 70 });
  for (const [from, to] of [[1230, 1850], [1850, 2480]]) net.add('dirt', [[330, from], [345, (from + to) / 2 - 90, 80], [312, (from + to) / 2 + 90, 80], [330, to]]);
}

function harbourStreets(): void {
  net.add('city', [[3420, 1010], [3980, 1010, 40], [3980, 1850]]);
  net.add('city', [[3980, 1850], [3980, 2190, 40], [3700, 2190]]);
  net.add('city', [[3700, 1010], [3700, 1850]]);
  net.add('city', [[3700, 1850], [3700, 2820]]);
  net.add('city', [[3380, 1500], [3980, 1500]]);
  net.add('city', [[3380, 2110], [3700, 2110]]);
}

/** Streets on both banks, from the middle ring to the middle ring. */
function banks(): void {
  for (const side of [-1, 1] as const) {
    const street = bankStreet(side);
    const inside = street.filter(([x, y]) => x > 1700 && x < 3378 && y < 2568);
    const [a, b] = [street[street.indexOf(inside[0]) - 1], inside[0]];
    const [c, d] = [inside[inside.length - 1], street[street.indexOf(inside[inside.length - 1]) + 1]];
    const south: Pair = [a[0] + ((b[0] - a[0]) * (2570 - a[1])) / (b[1] - a[1]), 2570];
    const east: Pair = [3380, c[1] + ((d[1] - c[1]) * (3380 - c[0])) / (d[0] - c[0])];
    net.add('city', [south, ...inside.slice(2, -2), east], { tags: 'cycle_lane' });
  }
}

function innerCity(): void {
  const across: Pair = [1, 0];
  const down: Pair = [0, 1];
  // Two more rings of streets that turn at the slanted avenues.
  net.add('city', [[1982, 1440.4], [3018, 1440.4]], parking);
  net.add('city', [[1808, 1297.7], [3192, 1297.7]]);
  net.add('city', [[1982, 1440.4], [1982, 2259.6]], parking);
  net.add('city', [[1808, 1297.7], [1808, 2402.3]]);
  net.add('city', [[3018, 1440.4], [3018, 2259.6]], parking);
  net.settle();
  const [end] = net.arrive(3192, 1700, 0, 1);
  net.add('city', [[3192, 1297.7], end]);
  net.settle();
  // North.
  net.through('pedestrian', [[2340, 1500]], down);
  net.through('residential', [[2660, 1500]], down, parking);
  for (const x of [2160, 2340, 2660, 2840]) net.through('residential', [[x, 1370]], down, parking);
  for (const x of [1990, 2250, 2420, 2600, 2750, 3010]) net.through('residential', [[x, 1200]], down, x % 20 === 0 ? parking : {});
  // West and east.
  net.through('residential', [[2080, 1720]], across, parking);
  net.through('pedestrian', [[2080, 1980]], across);
  net.through('residential', [[2920, 1720]], across, parking);
  net.through('residential', [[2920, 1980]], across);
  for (const y of [1590, 1740, 1980, 2130]) net.through('residential', [[1895, y]], across, parking);
  for (const y of [1590, 1740, 1980, 2130]) net.through('residential', [[3105, y]], across, parking);
  for (const y of [1460, 1665, 2060, 2230]) net.through('residential', [[1714, y]], across);
  for (const y of [1420, 1650, 2060]) net.through('residential', [[3286, y]], across, parking);
  // Between the old town and the river, and beyond it.
  for (const x of [2400, 2600]) net.through('city', [[x, 2200]], across);
  for (const x of [2230, 2370, 2630, 2770]) net.through('residential', [[x, 2230]], down);
  for (const x of [2130, 2290, 2400, 2640, 2790, 2950, 3090]) net.through('residential', [[x, 2500]], down, parking);
}

/** Crooked lanes, mostly for walking, round the market square. */
function oldTown(): void {
  net.settle();
  const lane = { corner: 160 };
  net.add('residential', [[2340, 1580], [2352, 1690, 40], [2326, 1800, 40], [2338, 1905, 40], [2358, 2010, 40], [2340, 2120]], { surface: 'cobble', ...lane });
  net.add('residential', [[2660, 1580], [2648, 1680, 40], [2676, 1790, 40], [2660, 1900, 40], [2638, 2020, 40], [2660, 2120]], { surface: 'cobble', ...lane });
  net.settle();
  net.through('pedestrian', [[2230, 1700], [2280, 1690, 30]], [1, 0.02]);
  net.through('pedestrian', [[2230, 1990], [2290, 2004, 30]], [1, -0.05]);
  net.add('pedestrian', [[2160, 1850], [2250, 1842, 40], [2331, 1852]]);
  net.add('pedestrian', [[2331, 1852], [2430, 1862, 30], [2570, 1846, 30], [2667, 1850]]);
  net.add('pedestrian', [[2667, 1850], [2760, 1858, 40], [2840, 1850]]);
  net.add('pedestrian', [[2500, 1580], [2488, 1680, 60], [2506, 1770, 40], [2502, 1853]]);
  net.add('pedestrian', [[2502, 1853], [2494, 1950, 40], [2512, 2040, 60], [2500, 2120]]);
  net.add('pedestrian', [[2351, 1691.4], [2420, 1712, 30], [2492, 1700]]);
  net.add('pedestrian', [[2501, 1732], [2580, 1740, 30], [2664, 1730]]);
  net.add('pedestrian', [[2355.8, 2000.7], [2420, 1985, 30], [2503, 1996]]);
  net.add('pedestrian', [[2505, 1968], [2570, 1962, 30], [2649, 1968]]);
}

/** Everything between the middle and the outer ring: garden city, towers, estates and terraces. */
function outerCity(): void {
  const across: Pair = [1, 0];
  const down: Pair = [0, 1];
  net.add('city', [[1339.6, 899.1], [3420, 899.1]]);
  net.add('city', [[1339.6, 899.1], [1339.6, 2800.9]]);
  net.add('city', [[1339.6, 2800.9], [3468.5, 2800.9]], { tags: 'cycle_lane' });
  net.settle();
  // Towers in the north-east: wide straight streets.
  net.through('city_main', [[2880, 1000]], down, { lanes: 2, median: 80 });
  net.through('city', [[2690, 1000]], down, parking);
  net.through('city', [[3080, 1000]], down, parking);
  net.settle();
  net.add('city', [[2500, 770], [3080, 770]], parking);
  net.through('city', [[2600, 1015]], across, parking);
  net.through('city', [[2780, 1015]], across, parking);
  net.through('city', [[2980, 1015]], across, parking);
  net.through('city', [[3150, 1015]], across, {});
  net.through('city', [[2690, 760]], down, parking);
  net.through('city', [[3080, 760]], down, parking);
  net.through('city_main', [[2880, 760]], down, { lanes: 2, median: 80 });
  // Garden city in the north-west: streets that bend.
  net.through('residential', [[2320, 960], [2290, 1010, 60], [2320, 1070, 60]], down);
  net.through('residential', [[2110, 960], [2140, 1015, 60], [2110, 1070, 60]], down);
  net.through('residential', [[1890, 960], [1860, 1015, 60], [1890, 1070, 60]], down);
  net.through('residential', [[1690, 980], [1720, 1040, 60]], [0.05, 1]);
  net.through('residential', [[2320, 850], [2290, 790, 50], [2320, 710, 50]], [0, -1]);
  net.through('residential', [[2050, 830], [2085, 760, 50], [2050, 700, 50]], [0, -1]);
  net.through('residential', [[1800, 850], [1770, 780, 50], [1800, 710, 50]], [0, -1]);
  net.through('residential', [[1560, 850], [1590, 770, 50], [1560, 710, 50]], [0, -1]);
  net.settle();
  net.through('residential', [[2400, 1010]], across);
  net.through('residential', [[2180, 1015], [2230, 1035, 40]], across);
  net.through('residential', [[1960, 1015], [2010, 995, 40]], across);
  net.through('residential', [[2160, 770], [2210, 755, 40]], across);
  net.through('residential', [[1900, 780], [1950, 795, 40]], across);
  net.through('residential', [[1660, 770], [1700, 780, 40]], across);
  net.through('residential', [[2400, 770]], across);
  net.through('residential', [[1460, 830]], across);
  // Estates in the west: long loops between slabs.
  for (const [y0, y1] of [[1380, 1520], [1620, 1760], [1940, 2080], [2180, 2320]]) {
    net.add('residential', [[1339.6, y0], [1540, y0, 40], [1540, y1, 40], [1339.6, y1]], parking);
    net.add('residential', [[1339.6, y0 + 40], [1140, y0 + 40, 40], [1140, y1 + 20, 40], [1339.6, y1 + 20]], y0 % 200 === 0 ? parking : {});
  }
  net.settle();
  net.through('residential', [[1580, 1450]], across);
  net.through('residential', [[1580, 2250]], across);
  net.through('residential', [[1100, 1690]], across);
  net.through('residential', [[1100, 2150]], across);
  // The corners between avenue and estates.
  net.through('residential', [[1460, 1120]], down);
  net.through('residential', [[1220, 1050]], down);
  net.through('residential', [[1220, 1050]], across);
  net.through('residential', [[1460, 2600]], down);
  net.through('residential', [[1250, 2650]], down);
  net.through('residential', [[1250, 2650]], across);
  // Terraces south of the river: a fine grid.
  for (const x of [2010, 2140, 2290, 2390]) net.through('residential', [[x, 2690]], down, x % 20 === 10 ? parking : {});
  for (const x of [2640, 2790, 2950, 3110, 3270]) net.through('residential', [[x, 2690]], down, x % 20 === 10 ? parking : {});
  for (const x of [1940, 2080, 2230, 2370]) net.through('residential', [[x, 2930]], down);
  for (const x of [2620, 2760, 2900, 3050, 3200]) net.through('residential', [[x, 2930]], down, parking);
  net.settle();
  for (const x of [2075, 2215, 2340, 2450, 2570, 2715, 2870, 3030, 3190]) net.through('residential', [[x, 2686]], across);
  for (const x of [2010, 2155, 2300, 2430, 2560, 2690, 2830, 2975, 3125]) net.through('residential', [[x, 2932]], across);
  net.through('residential', [[1560, 2700]], [1, 0.0]);
  // Workshops between the ring and the harbour.
  net.add('city', [[3700, 2470], [3500, 2470, 30], [3500, 2655]]);
}

type Place = (u: number, v: number) => Corner;

/** A frame for a small neighbourhood: `u` runs along the road that it hangs on, `v` leads away from it. */
function frame(x: number, y: number, [vx, vy]: Pair): Place {
  return (u, v) => [x + vy * u + vx * v, y - vx * u + vy * v];
}

const quiet = { pavement: 36 };

/** Small neighbourhoods. Every one hangs on a road at `x`, `y` and grows in a direction. */
export type HoodShape = 'green' | 'comb' | 'horseshoe' | 'lollipop' | 'ladder' | 'fork';
export interface Hood {
  shape: HoodShape;
  x: number;
  y: number;
  way: Pair;
  /** How its houses look, see DISTRICTS. */
  style: 'village' | 'suburb' | 'villas' | 'resort' | 'alpine';
}

const NORTHWARD: Pair = [0, -1];
const SOUTHWARD: Pair = [0, 1];
const EASTWARD: Pair = [1, 0];
const WESTWARD: Pair = [-1, 0];

export const HOODS: readonly Hood[] = [
  // Inside the loop, beyond the outer ring.
  { shape: 'green', x: 1700, y: 640, way: NORTHWARD, style: 'suburb' },
  { shape: 'ladder', x: 2130, y: 640, way: NORTHWARD, style: 'suburb' },
  { shape: 'comb', x: 2880, y: 640, way: NORTHWARD, style: 'villas' },
  { shape: 'horseshoe', x: 1060, y: 1500, way: WESTWARD, style: 'suburb' },
  { shape: 'fork', x: 1060, y: 2200, way: WESTWARD, style: 'suburb' },
  { shape: 'ladder', x: 1700, y: 3060, way: SOUTHWARD, style: 'suburb' },
  { shape: 'green', x: 2170, y: 3060, way: SOUTHWARD, style: 'suburb' },
  { shape: 'comb', x: 2920, y: 3060, way: SOUTHWARD, style: 'villas' },
  // Hamlets and villages outside.
  { shape: 'green', x: 3800, y: 120, way: SOUTHWARD, style: 'village' },
  { shape: 'lollipop', x: 820, y: 120, way: SOUTHWARD, style: 'village' },
  { shape: 'lollipop', x: 200, y: 980, way: EASTWARD, style: 'village' },
  { shape: 'fork', x: 200, y: 2050, way: EASTWARD, style: 'village' },
  { shape: 'horseshoe', x: 200, y: 2820, way: EASTWARD, style: 'village' },
  { shape: 'comb', x: 1000, y: 3660, way: SOUTHWARD, style: 'village' },
  { shape: 'green', x: 1850, y: 3660, way: SOUTHWARD, style: 'village' },
  { shape: 'ladder', x: 2760, y: 3670, way: SOUTHWARD, style: 'village' },
  // Eastern shore.
  { shape: 'comb', x: 5460, y: 230, way: EASTWARD, style: 'resort' },
  { shape: 'ladder', x: 5820, y: 1100, way: EASTWARD, style: 'villas' },
  { shape: 'green', x: 6120, y: 1500, way: SOUTHWARD, style: 'village' },
  { shape: 'horseshoe', x: 6250, y: 2560, way: SOUTHWARD, style: 'village' },
  { shape: 'lollipop', x: 5820, y: 2380, way: EASTWARD, style: 'village' },
  { shape: 'comb', x: 7000, y: 1850, way: WESTWARD, style: 'village' },
  { shape: 'lollipop', x: 7000, y: 2700, way: WESTWARD, style: 'village' },
  { shape: 'horseshoe', x: 5350, y: 4090, way: NORTHWARD, style: 'alpine' },
];

function hood({ shape, x, y, way }: Hood): void {
  const at = frame(x, y, way);
  const put = (corners: readonly Corner[]): void => {
    net.add('residential', corners.map(([u, v, r]) => [...at(u, v).slice(0, 2), r] as unknown as Corner), quiet);
  };
  if (shape === 'green') {
    put([[0, 0], [0, 50]]);
    put([[0, 50], [-85, 50, 28], [-85, 150, 28], [0, 150]]);
    put([[0, 50], [85, 50, 28], [85, 150, 28], [0, 150]]);
    put([[0, 150], [0, 215]]);
    put([[-85, 100], [-150, 100]]);
  } else if (shape === 'comb') {
    put([[0, 0], [0, 56]]);
    put([[-150, 62], [-75, 56, 60], [0, 56]]);
    put([[0, 56], [80, 56, 60], [160, 64]]);
    for (const u of [-110, -40, 45, 120]) put([[u, u === -110 ? 59 : u === 120 ? 60 : 56], [u, 118, 40], [u + 12, 165]]);
  } else if (shape === 'horseshoe') {
    put([[-90, 0], [-90, 120, 45], [90, 120, 45], [90, 0]]);
    put([[0, 120], [0, 190]]);
    put([[-90, 62], [90, 62]]);
  } else if (shape === 'lollipop') {
    put([[0, 0], [12, 50, 60], [0, 100]]);
    put([[0, 100], [-55, 100, 26], [-55, 180, 26], [55, 180, 26], [55, 100, 26], [0, 100]]);
  } else if (shape === 'ladder') {
    put([[-65, 0], [-65, 190]]);
    put([[65, 0], [65, 190]]);
    put([[-65, 70], [65, 70]]);
    put([[-130, 135], [-65, 135]]);
    put([[-65, 135], [65, 135]]);
    put([[65, 135], [135, 135]]);
  } else {
    put([[0, 0], [0, 80]]);
    put([[0, 80], [-70, 130, 30], [-80, 205]]);
    put([[0, 80], [70, 130, 30], [80, 205]]);
    put([[-74.67, 165], [74.67, 165]]);
  }
}

skeleton();
countryRoads();
harbourStreets();
banks();
innerCity();
oldTown();
outerCity();
HOODS.forEach(hood);

export const STREETS: readonly Street[] = net.streets;
