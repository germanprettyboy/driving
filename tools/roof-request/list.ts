import type { Box } from './plan.ts';
import {
  aircon, antenna, area, bays, chimney, dome, dormer, flat, helipad, hut, parasol, pitched, plain, redCross, roofWindow, sawTeeth, shadeOf,
  skylight, stack, tank, tree, vent, type Spot, type Step,
} from './shapes.ts';

export interface Request {
  id: string;
  name: string;
  group: string;
  category: string;
  /** In pixels, 20 per metre. */
  size: Spot;
  steps: Step[];
  /** Ground plan that stops cars, in pixels from the top left corner. */
  solid: Box[];
  /** Cars drive under it, so the ground plan is smaller than the roof. */
  open?: boolean;
}

const RED = '#c8392f';
const [CONCRETE, WHITE, GRAVEL, DARK] = [shadeOf('CONCRETE'), shadeOf('WHITE'), shadeOf('GRAVEL'), shadeOf('DARK')];
/** Evenly spaced positions along x. */
const row = (count: number, x: number, pitch: number, y: number): Spot[] => Array.from({ length: count }, (_, i) => [x + i * pitch, y] as const);

const OLD_TOWN = 'Old town';
const INNER_CITY = 'Inner city';
const TOWERS = 'High-rises';
const PUBLIC = 'Public buildings';
const TRADE = 'Shops and cars';
const INDUSTRY = 'Industry';

export const REQUESTS: readonly Request[] = [
  {
    id: 'town_dormers', name: 'Old town house with three dormers', group: OLD_TOWN, category: 'house', size: [280, 220], solid: [[0, 0, 280, 220]],
    steps: [
      pitched('RED_TILES', { shape: 'ridge_x', box: [0, 0, 280, 220] }),
      dormer('RED_TILES', [40, 142], [120, 142], [200, 142]),
      chimney(shadeOf('RED_TILES'), [220, 100]),
    ],
  },
  {
    id: 'town_row', name: 'Row of four terraced houses', group: OLD_TOWN, category: 'house', size: [560, 220], solid: [[0, 0, 560, 220]],
    steps: [
      pitched('RED_TILES', { shape: 'ridge_x', box: [0, 0, 140, 220] }),
      pitched('SLATE', { shape: 'ridge_x', box: [140, 0, 140, 220] }),
      pitched('BROWN_TILES', { shape: 'ridge_x', box: [280, 0, 140, 220] }),
      pitched('RED_TILES', { shape: 'ridge_x', box: [420, 0, 140, 220] }),
      plain('PARTY WALLS', '#c4a68c', [136, 0, 8, 220], [276, 0, 8, 220], [416, 0, 8, 220]),
      chimney('#5a3020', [130, 100], [270, 100], [410, 100]),
    ],
  },
  {
    id: 'town_corner', name: 'Old town corner house', group: OLD_TOWN, category: 'house', size: [360, 360], solid: [[0, 0, 360, 200], [0, 200, 200, 160]],
    steps: [
      pitched('BROWN_TILES', { shape: 'hip', box: [0, 0, 360, 200] }, { shape: 'hip', box: [0, 0, 200, 360] }),
      chimney(shadeOf('BROWN_TILES'), [220, 90]),
    ],
  },
  {
    id: 'town_narrow', name: 'Narrow old town house', group: OLD_TOWN, category: 'house', size: [160, 320], solid: [[0, 0, 160, 320]],
    steps: [
      pitched('ORANGE_TILES', { shape: 'ridge_y', box: [0, 0, 160, 320] }),
      roofWindow(shadeOf('ORANGE_TILES'), [106, 140]),
      chimney(shadeOf('ORANGE_TILES'), [70, 50]),
    ],
  },
  {
    id: 'courtyard_block', name: 'City block around a courtyard', group: OLD_TOWN, category: 'apartment', size: [600, 600], solid: [[0, 0, 600, 600]],
    steps: [
      pitched('ORANGE_TILES', { shape: 'hip', box: [0, 0, 600, 180] }, { shape: 'hip', box: [0, 420, 600, 180] },
        { shape: 'hip', box: [0, 0, 180, 600] }, { shape: 'hip', box: [420, 0, 180, 600] }),
      area('PAVING', [180, 180, 240, 240]),
      plain('SHADOW of the roof on the paving', '#8f8775', [182, 182, 236, 10], [182, 192, 6, 226]),
      tree('#8f8775', 80, [300, 300]),
    ],
  },
  {
    id: 'mansard_zinc', name: 'Zinc mansard with a long skylight', group: OLD_TOWN, category: 'apartment', size: [360, 280], solid: [[0, 0, 360, 280]],
    steps: [
      pitched('ZINC', { shape: 'hip', box: [0, 0, 360, 280], flatFrom: 60 }),
      skylight(shadeOf('ZINC'), 160, 40, [20, 40], [100, 120]),
    ],
  },
  {
    id: 'church', name: 'Church with a copper spire', group: OLD_TOWN, category: 'landmark', size: [400, 800],
    solid: [[120, 0, 160, 160], [80, 160, 240, 640], [0, 480, 80, 200], [320, 480, 80, 200]],
    steps: [
      pitched('SLATE', { shape: 'ridge_y', box: [80, 160, 240, 640] }, { shape: 'ridge_x', box: [0, 480, 400, 200] }),
      pitched('COPPER', { shape: 'hip', box: [120, 0, 160, 160] }),
      plain('GOLDEN BALL on the tip of the spire', '#f0cf62', [194, 74, 12, 12]),
    ],
  },
  {
    id: 'town_hall', name: 'Town hall with a copper tower', group: OLD_TOWN, category: 'landmark', size: [720, 480],
    solid: [[0, 0, 720, 200], [0, 200, 200, 280], [520, 200, 200, 280]],
    steps: [
      pitched('SLATE', { shape: 'hip', box: [0, 0, 720, 200] }, { shape: 'hip', box: [0, 0, 200, 480] }, { shape: 'hip', box: [520, 0, 200, 480] }),
      pitched('COPPER', { shape: 'hip', box: [296, 36, 128, 128] }),
      chimney(shadeOf('SLATE'), [90, 320], [610, 320]),
    ],
  },
  {
    id: 'market_hall', name: 'Market hall with a glass lantern', group: OLD_TOWN, category: 'landmark', size: [800, 400], solid: [[0, 0, 800, 400]],
    steps: [
      pitched('COPPER', { shape: 'ridge_x', box: [0, 0, 800, 400] }),
      skylight(shadeOf('COPPER'), 640, 48, [32, 24], [80, 176]),
    ],
  },
  {
    id: 'inn_terrace', name: 'Inn with a terrace', group: OLD_TOWN, category: 'house', size: [520, 400], solid: [[0, 0, 520, 240], [60, 240, 400, 160]],
    steps: [
      pitched('RED_TILES', { shape: 'hip', box: [0, 0, 520, 240] }),
      chimney(shadeOf('RED_TILES'), [150, 110]),
      area('DECKING', [60, 240, 400, 160]),
      parasol('#9e6a40', RED, [130, 282], [260, 282], [390, 282], [130, 352], [260, 352], [390, 352]),
    ],
  },
  {
    id: 'gravel_block', name: 'Apartment house with a gravel roof', group: INNER_CITY, category: 'apartment', size: [440, 280], solid: [[0, 0, 440, 280]],
    steps: [flat('GRAVEL', [[0, 0, 440, 280]]), hut(GRAVEL, 80, 60, [180, 110]), aircon(GRAVEL, [280, 124], [328, 124])],
  },
  {
    id: 'slab_block', name: 'Long apartment slab', group: INNER_CITY, category: 'apartment', size: [960, 240], solid: [[0, 0, 960, 240]],
    steps: [flat('CONCRETE', [[0, 0, 960, 240]]), hut(CONCRETE, 64, 64, ...row(3, 128, 320, 88))],
  },
  {
    id: 'corner_terrace', name: 'Corner house with a roof terrace', group: INNER_CITY, category: 'apartment', size: [520, 520],
    solid: [[0, 0, 520, 220], [0, 220, 220, 300]],
    steps: [
      pitched('SLATE', { shape: 'hip', box: [0, 0, 520, 220] }, { shape: 'hip', box: [0, 0, 220, 520] }),
      plain('WHITE WALL around the terrace', '#f4f4f0', [36, 36, 148, 148]),
      area('DECKING', [42, 42, 136, 136]),
    ],
  },
  {
    id: 'green_roof', name: 'Apartment house with a grass roof', group: INNER_CITY, category: 'apartment', size: [480, 320], solid: [[0, 0, 480, 320]],
    steps: [
      flat('CONCRETE', [[0, 0, 480, 320]]),
      area('LAWN', [28, 28, 424, 264]),
      area('PAVING', [28, 148, 182, 24], [270, 148, 182, 24]),
      hut('#4b7a3b', 60, 60, [210, 130]),
    ],
  },
  {
    id: 'u_apartments', name: 'U-shaped apartment house', group: INNER_CITY, category: 'apartment', size: [640, 520],
    solid: [[0, 0, 640, 200], [0, 200, 200, 320], [440, 200, 200, 320]],
    steps: [
      flat('WHITE', [[0, 0, 640, 200], [0, 0, 200, 520], [440, 0, 200, 520]]),
      hut(WHITE, 56, 56, [292, 72], [72, 332], [512, 332]),
    ],
  },
  {
    id: 'office_ac', name: 'Office block with four air conditioners', group: INNER_CITY, category: 'office', size: [600, 400], solid: [[0, 0, 600, 400]],
    steps: [flat('DARK', [[0, 0, 600, 400]]), aircon(DARK, ...row(4, 188, 64, 112)), hut(DARK, 120, 64, [240, 224])],
  },
  {
    id: 'atrium_office', name: 'Office block with a glass atrium', group: INNER_CITY, category: 'office', size: [600, 600], solid: [[0, 0, 600, 600]],
    steps: [flat('GRAVEL', [[0, 0, 600, 600]]), skylight(GRAVEL, 200, 200, [40, 40], [200, 200]), hut(GRAVEL, 64, 64, [68, 268], [468, 268])],
  },
  {
    id: 'hotel_terrace', name: 'Hotel with a roof terrace', group: INNER_CITY, category: 'office', size: [720, 320], solid: [[0, 0, 720, 320]],
    steps: [
      flat('WHITE', [[0, 0, 720, 320]]),
      area('DECKING', [40, 40, 360, 240]),
      parasol('#9e6a40', '#3f6ea5', ...row(4, 100, 80, 112), ...row(4, 100, 80, 208)),
      hut(WHITE, 120, 160, [460, 80]),
      aircon(WHITE, [632, 104], [632, 184]),
    ],
  },
  {
    id: 'tower_core', name: 'Tower with a lift core', group: TOWERS, category: 'tower', size: [600, 600], solid: [[0, 0, 600, 600]],
    steps: [flat('DARK', [[0, 0, 600, 600]], 16), hut(DARK, 200, 200, [200, 160]), aircon(DARK, ...row(4, 188, 64, 440))],
  },
  {
    id: 'tower_steps', name: 'Stepped tower', group: TOWERS, category: 'tower', size: [640, 640], solid: [[0, 0, 640, 640]],
    steps: [
      flat('CONCRETE', [[0, 0, 640, 640]], 16),
      plain('SHADOW of the middle step', CONCRETE, [112, 112, 440, 440]),
      flat('CONCRETE', [[100, 100, 440, 440]], 16),
      plain('SHADOW of the top step', CONCRETE, [212, 212, 240, 240]),
      flat('CONCRETE', [[200, 200, 240, 240]], 16),
      antenna(CONCRETE, [290, 290]),
    ],
  },
  {
    id: 'tower_garden', name: 'Tower with a roof garden', group: TOWERS, category: 'tower', size: [720, 480], solid: [[0, 0, 720, 480]],
    steps: [
      flat('CONCRETE', [[0, 0, 720, 480]], 16),
      area('LAWN', [36, 36, 312, 408]),
      tree('#4b7a3b', 72, [192, 96], [192, 192], [192, 288], [192, 384]),
      area('DECKING', [372, 36, 312, 408]),
    ],
  },
  {
    id: 'tower_twin', name: 'Twin towers with a glass bridge', group: TOWERS, category: 'tower', size: [880, 400],
    solid: [[0, 0, 400, 400], [400, 150, 80, 100], [480, 0, 400, 400]],
    steps: [
      flat('DARK', [[0, 0, 400, 400]], 16),
      flat('DARK', [[480, 0, 400, 400]], 16),
      skylight(null, 80, 100, [20, 50], [400, 150]),
      hut(DARK, 120, 120, [140, 140], [620, 140]),
    ],
  },
  {
    id: 'hospital', name: 'Hospital', group: PUBLIC, category: 'public', size: [960, 720],
    solid: [[0, 0, 320, 720], [320, 260, 320, 200], [640, 0, 320, 720]],
    steps: [
      flat('WHITE', [[0, 0, 320, 720], [320, 260, 320, 200], [640, 0, 320, 720]], 12),
      helipad(240, [800, 360]),
      redCross(120, 40, [420, 300]),
      aircon(WHITE, ...row(3, 80, 64, 344)),
    ],
  },
  {
    id: 'clinic', name: 'Clinic', group: PUBLIC, category: 'public', size: [360, 240], solid: [[0, 0, 360, 240]],
    steps: [flat('WHITE', [[0, 0, 360, 240]]), redCross(96, 32, [132, 72])],
  },
  {
    id: 'police_hq', name: 'Police headquarters', group: PUBLIC, category: 'public', size: [720, 560],
    solid: [[0, 0, 720, 220], [0, 220, 200, 340], [520, 220, 200, 340]],
    steps: [
      flat('BLUE_EDGE', [[0, 0, 720, 220], [0, 0, 200, 560], [520, 0, 200, 560]], 12),
      helipad(160, [360, 110]),
      antenna(shadeOf('BLUE_EDGE'), [70, 360]),
    ],
  },
  {
    id: 'police_post', name: 'Police post', group: PUBLIC, category: 'public', size: [200, 200], solid: [[0, 0, 200, 200]],
    steps: [flat('BLUE', [[0, 0, 200, 200]]), aircon(shadeOf('BLUE'), [84, 84])],
  },
  {
    id: 'fire_station', name: 'Fire station', group: PUBLIC, category: 'public', size: [560, 360], solid: [[0, 0, 560, 360]],
    steps: [
      flat('RED_EDGE', [[0, 0, 560, 360]], 12),
      skylight(shadeOf('RED_EDGE'), 60, 120, [30, 40], ...row(4, 40, 90, 120)),
      hut(shadeOf('RED_EDGE'), 100, 100, [420, 130]),
    ],
  },
  {
    id: 'school', name: 'School with a gym', group: PUBLIC, category: 'public', size: [800, 600], solid: [[0, 0, 800, 220], [480, 220, 320, 380]],
    steps: [
      flat('GRAVEL', [[0, 0, 800, 220], [480, 220, 320, 380]]),
      dome(GRAVEL, 60, ...row(6, 70, 120, 80)),
      skylight(GRAVEL, 200, 20, [40, 20], [540, 292], [540, 364], [540, 436], [540, 508]),
    ],
  },
  {
    id: 'station', name: 'Railway station', group: PUBLIC, category: 'landmark', size: [1120, 520],
    solid: [[0, 120, 360, 280], [360, 0, 400, 520], [760, 120, 360, 280]],
    steps: [
      pitched('SLATE', { shape: 'ridge_x', box: [0, 120, 360, 280] }),
      pitched('SLATE', { shape: 'ridge_x', box: [760, 120, 360, 280] }),
      pitched('ZINC', { shape: 'ridge_y', box: [360, 0, 400, 520] }),
      skylight(null, 280, 440, [40, 40], [420, 40]),
    ],
  },
  {
    id: 'parking_deck', name: 'Top deck of a car park', group: PUBLIC, category: 'office', size: [800, 640], solid: [[0, 0, 800, 640]],
    steps: [
      flat('DARK', [[0, 0, 800, 640]], 12),
      bays(12, [98, 18], 50, 100),
      bays(12, [98, 522], 50, 100),
      bays(8, [198, 218], 50, 100),
      bays(8, [198, 322], 50, 100),
      plain('LINE between the two middle rows', '#f4f4f0', [198, 318, 404, 4]),
      area('ASPHALT', [30, 220, 80, 200]),
      plain('RAMP LINES across the way down', '#f4f4f0', [40, 250, 60, 6], [40, 290, 60, 6], [40, 330, 60, 6], [40, 370, 60, 6]),
      hut(DARK, 72, 80, [698, 280]),
    ],
  },
  {
    id: 'supermarket', name: 'Supermarket', group: TRADE, category: 'shop', size: [800, 520], solid: [[0, 0, 800, 520]],
    steps: [
      flat('WHITE', [[0, 0, 800, 520]]),
      dome(WHITE, 80, ...row(3, 160, 200, 100), ...row(3, 160, 200, 340)),
      aircon(WHITE, [352, 244], [416, 244]),
    ],
  },
  {
    id: 'fuel_station', name: 'Fuel station with shop', group: TRADE, category: 'shop', size: [480, 440], open: true,
    solid: [[80, 0, 320, 160], [100, 260, 20, 20], [360, 260, 20, 20], [100, 360, 20, 20], [360, 360, 20, 20]],
    steps: [
      flat('DARK', [[80, 0, 320, 160]]),
      aircon(DARK, [224, 64]),
      flat('RED_EDGE', [[0, 200, 480, 240]], 16),
    ],
  },
  {
    id: 'car_dealer', name: 'Car dealer with a glass front', group: TRADE, category: 'shop', size: [560, 360], solid: [[0, 0, 560, 360]],
    steps: [
      flat('WHITE', [[0, 0, 560, 300]]),
      hut(WHITE, 80, 60, [240, 114]),
      skylight(null, 560, 60, [40, 30], [0, 300]),
    ],
  },
  {
    id: 'respray_garage', name: 'Workshop with two vents', group: TRADE, category: 'shop', size: [320, 240], solid: [[0, 0, 320, 240]],
    steps: [pitched('BLUE_SHEET', { shape: 'ridge_x', box: [0, 0, 320, 240] }), vent(shadeOf('BLUE_SHEET'), [100, 120], [220, 120])],
  },
  {
    id: 'mall', name: 'Shopping centre with a glass cross', group: TRADE, category: 'shop', size: [1200, 800], solid: [[0, 0, 1200, 800]],
    steps: [
      flat('WHITE', [[0, 0, 1200, 800]], 12),
      skylight(WHITE, 920, 120, [40, 40], [140, 340]),
      skylight(null, 120, 240, [40, 40], [540, 100], [540, 460]),
      hut(WHITE, 100, 100, [240, 160], [860, 160], [240, 540], [860, 540]),
    ],
  },
  {
    id: 'factory_sawtooth', name: 'Factory with a saw-tooth roof', group: INDUSTRY, category: 'industry', size: [880, 560], solid: [[0, 0, 880, 560]],
    steps: [sawTeeth(8, [0, 0, 880, 560], 30)],
  },
  {
    id: 'warehouse', name: 'Warehouse with light strips', group: INDUSTRY, category: 'industry', size: [960, 480], solid: [[0, 0, 960, 480]],
    steps: [
      pitched('ZINC', { shape: 'ridge_x', box: [0, 0, 960, 480] }),
      skylight(null, 24, 160, [24, 40], ...row(5, 148, 160, 40), ...row(5, 148, 160, 280)),
    ],
  },
  {
    id: 'logistics', name: 'Goods depot with a loading canopy', group: INDUSTRY, category: 'industry', size: [1120, 580],
    solid: [[0, 0, 1120, 520], [40, 520, 1040, 60]],
    steps: [
      pitched('BLUE_SHEET', { shape: 'ridge_x', box: [40, 460, 1040, 120] }),
      flat('GRAVEL', [[0, 0, 1120, 520]]),
      dome(GRAVEL, 48, ...row(6, 96, 176, 130), ...row(6, 96, 176, 342)),
    ],
  },
  {
    id: 'boiler_house', name: 'Boiler house with two smokestacks', group: INDUSTRY, category: 'industry', size: [480, 360], solid: [[0, 0, 480, 360]],
    steps: [
      flat('DARK', [[0, 0, 480, 360]]),
      plain('PIPE that joins the smokestacks', '#b2b6b9', [140, 168, 200, 24]),
      stack(DARK, [140, 180], [340, 180]),
    ],
  },
  {
    id: 'tank_farm', name: 'Four storage tanks', group: INDUSTRY, category: 'industry', size: [480, 480], solid: [[0, 0, 480, 480]],
    steps: [
      flat('CONCRETE', [[0, 0, 480, 480]]),
      plain('PIPES that cross in the middle', '#808589', [236, 40, 8, 400], [40, 236, 400, 8]),
      tank(CONCRETE, 180, [130, 130], [350, 130], [130, 350], [350, 350]),
    ],
  },
];
