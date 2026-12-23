import type { Box } from './site.ts';

/** Places outside the usual streets, each with a purpose. They stay free of houses and get their furniture in themes.ts. */
export const PLACES = {
  airfield: { x0: 5950, y0: 75, x1: 6960, y1: 548, ground: 'meadow' },
  camping: { x0: 5480, y0: 2580, x1: 5806, y1: 2870, ground: 'grass' },
  fairground: { x0: 3085, y0: 3100, x1: 3440, y1: 3375, ground: 'gravel' },
  sports: { x0: 595, y0: 2300, x1: 1040, y1: 2466, ground: 'grass' },
  cemetery: { x0: 640, y0: 1246, x1: 900, y1: 1430, ground: 'grass' },
  scrapyard: { x0: 600, y0: 2496, x1: 960, y1: 2740, ground: 'dirt' },
  depot: { x0: 620, y0: 930, x1: 1000, y1: 1215, ground: 'gravel' },
  gardens: { x0: 1190, y0: 400, x1: 1535, y1: 618, ground: 'grass' },
  gardens2: { x0: 2550, y0: 385, x1: 2712, y1: 560, ground: 'grass' },
  farm: { x0: 6240, y0: 1530, x1: 6460, y1: 1700, ground: 'dirt' },
  farm2: { x0: 240, y0: 1290, x1: 500, y1: 1430, ground: 'dirt' },
  farm3: { x0: 5850, y0: 2020, x1: 6110, y1: 2170, ground: 'dirt' },
  farm4: { x0: 4220, y0: 3035, x1: 4420, y1: 3150, ground: 'dirt' },
  railyard: { x0: 3396, y0: 1514, x1: 3688, y1: 1700, ground: 'gravel' },
  containers: { x0: 3712, y0: 1514, x1: 3968, y1: 1836, ground: 'concrete' },
  containers2: { x0: 3712, y0: 1210, x1: 3968, y1: 1486, ground: 'concrete' },
  busyard: { x0: 3712, y0: 1868, x1: 3966, y1: 2010, ground: 'asphalt' },
  truckstop: { x0: 3490, y0: 1026, x1: 3686, y1: 1190, ground: 'asphalt' },
  works: { x0: 3400, y0: 1210, x1: 3686, y1: 1484, ground: 'concrete' },
  construction: { x0: 3098, y0: 655, x1: 3240, y1: 885, ground: 'dirt' },
  raceway: { x0: 3735, y0: 2440, x1: 4105, y1: 2790, ground: 'grass' },
  winter: { x0: 5050, y0: 3920, x1: 5214, y1: 4076, ground: 'snow' },
  ruins: { x0: 6330, y0: 3890, x1: 6500, y1: 4050, ground: 'meadow' },
  beachclub: { x0: 5480, y0: 1320, x1: 5800, y1: 1480, ground: 'grass' },
  quay: { x0: 3992, y0: 1000, x1: 4148, y1: 2195, ground: 'concrete' },
} satisfies Record<string, Box & { ground: string }>;

export type PlaceName = keyof typeof PLACES;
