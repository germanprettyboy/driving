import type { Point } from '../../src/physics/polygon.ts';

/** All lengths in the plan of the city are metres, x to the right, y down. */
export const WIDTH = 3000;
export const HEIGHT = 800;

export interface Street {
  kind: string;
  points: Point[];
  /** Custom properties, see docs/maps.md. */
  more?: Record<string, number | string | boolean>;
}

type Pair = readonly [number, number];

const line = (kind: string, points: readonly Pair[], more?: Street['more']): Street =>
  ({ kind, points: points.map(([x, y]) => ({ x, y })), more });

/** Rounds every corner with the radius given behind it, in steps so small that the game leaves them alone. */
export function sweep(corners: readonly (readonly [number, number, number?])[]): Pair[] {
  const result: Pair[] = [];
  corners.forEach(([x, y, radius = 0], i) => {
    const [before, after] = [corners[i - 1], corners[i + 1]];
    if (!before || !after || radius === 0) {
      result.push([x, y]);
      return;
    }
    const [inX, inY] = unit(before[0], before[1], x, y);
    const [outX, outY] = unit(x, y, after[0], after[1]);
    const bend = Math.acos(Math.min(Math.max(inX * outX + inY * outY, -1), 1));
    const side = Math.sign(inX * outY - inY * outX);
    const cut = radius * Math.tan(bend / 2);
    const [startX, startY] = [x - inX * cut, y - inY * cut];
    const [centreX, centreY] = [startX - inY * radius * side, startY + inX * radius * side];
    const start = Math.atan2(startY - centreY, startX - centreX);
    const pieces = Math.ceil(bend / 0.04);
    for (let k = 0; k <= pieces; k++) {
      const angle = start + (bend * side * k) / pieces;
      result.push([centreX + Math.cos(angle) * radius, centreY + Math.sin(angle) * radius]);
    }
  });
  return result;
}

function unit(ax: number, ay: number, bx: number, by: number): Pair {
  const length = Math.hypot(bx - ax, by - ay);
  return [(bx - ax) / length, (by - ay) / length];
}

/** Streets that run from west to east. */
export const NORTH = 170;
export const UPPER = 285;
export const BOULEVARD = 400;
export const LOWER = 530;
export const SOUTH = 670;
export const HARBOUR = 745;
/** Both ends of the inner city streets. */
export const WEST = 200;
export const EAST = 2800;
/** Streets on both banks of the river. */
export const WEST_BANK = 1860;
export const EAST_BANK = 2004;

/** Middle of the river at a given y; it winds a little. */
export const riverAt = (y: number): number => 1930 + Math.sin((y - 90) / 210) * 14;
export const RIVER_HALF = 27;

/** Exit and entry of the Autobahn on its inner side at the north: `y` is its middle there, `x` the avenue they serve. */
function northRamps(x: number, y: number): Street[] {
  const more = { oneway: true, corner: 500, speed: 60 };
  return [
    line('rural', [[x - 175, y + 13], [x - 120, y + 25], [x - 80, y + 46], [x - 80, NORTH]], more),
    line('rural', [[x + 80, NORTH], [x + 80, y + 46], [x + 120, y + 25], [x + 175, y + 13]], more),
  ];
}

function sideRamps(): Street[] {
  const more = { oneway: true, corner: 500, speed: 60 };
  return [
    line('rural', [[73, 565], [85, 510], [106, 470], [WEST, 470]], more),
    line('rural', [[WEST, 330], [106, 330], [85, 290], [73, 235]], more),
    line('rural', [[2927, 235], [2915, 290], [2894, 330], [EAST, 330]], more),
    line('rural', [[EAST, 470], [2894, 470], [2915, 510], [2927, 565]], more),
  ];
}

/** The three very long roads. Autobahn and southern ring close to one loop round the city. */
export const LONG_ROADS: readonly Street[] = [
  line('autobahn', sweep([
    [400, SOUTH], [60, SOUTH, 120], [60, 90, 120], [820, 90, 900], [1100, 50, 900], [1880, 50, 900], [2160, 90, 900], [2940, 90, 120], [2940, SOUTH, 120], [2600, SOUTH],
  ]), { lanes: 3 }),
  line('city_main', [[400, SOUTH], [2600, SOUTH]], { lanes: 3, median: 80, speed: 80, pavement: 60 }),
  // The boulevard changes its middle on the way: trees, then trams, then trees again.
  line('city_main', [[WEST, BOULEVARD], [1000, BOULEVARD]], { lanes: 3, median: 80 }),
  line('city_main', [[1000, BOULEVARD], [2400, BOULEVARD]], { lanes: 3, tags: 'tram_separate' }),
  line('city_main', [[2400, BOULEVARD], [EAST, BOULEVARD]], { lanes: 3, median: 80, tags: 'bus_lane' }),
];

const parking = { tags: 'parking' };

export const STREETS: readonly Street[] = [
  ...LONG_ROADS,
  ...northRamps(600, 90), ...northRamps(1500, 50), ...northRamps(2400, 90), ...sideRamps(),

  // Northern street with both of its ends, and the street south of the boulevard.
  line('city', [[WEST, LOWER], [WEST, NORTH], [EAST, NORTH], [EAST, LOWER]], { corner: 600 }),
  line('city', [[WEST, LOWER], [1000, LOWER]], { tags: 'cycle_lane' }),
  line('city', [[1000, LOWER], [2400, LOWER]], { tags: 'tram' }),
  line('city', [[2400, LOWER], [EAST, LOWER]], { tags: 'cycle_lane' }),
  line('city', [[600, HARBOUR], [2400, HARBOUR]]),

  // Avenues to the Autobahn and to the southern ring.
  line('city_main', [[600, NORTH], [600, SOUTH]]),
  line('city', [[600, SOUTH], [600, HARBOUR]]),
  line('city_main', [[1000, NORTH], [1000, BOULEVARD]]),
  line('city_main', [[1000, BOULEVARD], [1000, LOWER]], { tags: 'tram' }),
  line('city_main', [[1000, LOWER], [1000, SOUTH]]),
  line('city', [[1000, SOUTH], [1000, HARBOUR]]),
  line('city_main', [[1500, NORTH], [1500, SOUTH]]),
  line('city', [[1500, SOUTH], [1500, HARBOUR]]),
  line('city_main', [[2400, NORTH], [2400, BOULEVARD]]),
  line('city_main', [[2400, BOULEVARD], [2400, LOWER]], { tags: 'tram' }),
  line('city_main', [[2400, LOWER], [2400, SOUTH]]),
  line('city', [[2400, SOUTH], [2400, HARBOUR]]),

  // Side streets.
  line('city', [[400, NORTH], [400, LOWER]]),
  line('city', [[800, NORTH], [800, LOWER]], parking),
  line('city', [[1250, BOULEVARD], [1250, LOWER]], parking),
  line('city', [[1680, NORTH], [1680, LOWER]], parking),
  line('city', [[WEST_BANK, NORTH], [WEST_BANK, SOUTH]]),
  line('city', [[EAST_BANK, NORTH], [EAST_BANK, SOUTH]]),
  line('city', [[2200, NORTH], [2200, LOWER]], parking),
  line('city', [[2600, NORTH], [2600, LOWER]]),
  line('city', [[600, UPPER], [1000, UPPER]], parking),
  line('city', [[1500, UPPER], [WEST_BANK, UPPER]], parking),
  line('city', [[EAST_BANK, UPPER], [2400, UPPER]], parking),
  line('pedestrian', [[WEST_BANK, UPPER], [EAST_BANK, UPPER]]),

  // Western suburb.
  line('residential', [[WEST, UPPER], [600, UPPER]], parking),
  line('residential', [[300, NORTH], [300, 200], [318, 228], [300, 256], [300, UPPER]], { corner: 400 }),
  line('residential', [[500, NORTH], [500, UPPER]]),
  line('residential', [[300, UPPER], [300, BOULEVARD - 25], [345, BOULEVARD - 25], [345, UPPER]], { corner: 200 }),
  line('residential', [[500, UPPER], [500, 318], [480, 345], [500, 372], [500, BOULEVARD]], { corner: 400 }),
  line('residential', [[300, BOULEVARD], [300, LOWER]], parking),
  line('residential', [[500, BOULEVARD], [500, LOWER]]),
  line('residential', [[300, 465], [500, 465]]),
  line('residential', [[260, LOWER], [260, 612], [560, 612], [560, LOWER]], { corner: 500 }),
  line('residential', [[400, LOWER], [400, 612]]),

  // Between suburb and old town.
  line('residential', [[700, NORTH], [700, UPPER]], parking),
  line('residential', [[900, UPPER], [900, BOULEVARD]], parking),
  line('residential', [[700, BOULEVARD], [700, LOWER]], parking),
  line('residential', [[900, BOULEVARD], [900, LOWER]], parking),
  line('residential', [[700, LOWER], [700, 600], [900, 600], [900, LOWER]], { corner: 300 }),
  line('residential', [[1125, LOWER], [1125, 600], [1375, 600], [1375, LOWER]], { corner: 300 }),

  // Old town: walking first, driving possible.
  line('pedestrian', [[1000, UPPER], [1500, UPPER]]),
  line('pedestrian', [[1250, NORTH], [1250, BOULEVARD]]),
  line('pedestrian', [[1120, NORTH], [1120, BOULEVARD]]),
  line('pedestrian', [[1385, NORTH], [1385, BOULEVARD]]),

  // Eastern side.
  line('residential', [[1590, LOWER], [1590, 600], [1770, 600], [1770, LOWER]], { corner: 300 }),
  line('residential', [[2100, LOWER], [2100, 600], [2300, 600], [2300, LOWER]], { corner: 300 }),
  line('residential', [[2300, UPPER], [2300, BOULEVARD]], parking),
  line('residential', [[2400, UPPER], [EAST, UPPER]], parking),
  line('residential', [[2500, NORTH], [2500, UPPER]]),
  line('residential', [[2700, NORTH], [2700, 200], [2682, 228], [2700, 256], [2700, UPPER]], { corner: 400 }),
  line('residential', [[2500, LOWER], [2500, 612], [2740, 612], [2740, LOWER]], { corner: 500 }),
  line('residential', [[2620, LOWER], [2620, 612]]),
  line('residential', [[2700, BOULEVARD], [2700, LOWER]]),
];
