import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import { CATALOG } from '../project.ts';
import { districtOf, fromRiver, grow } from './districts.ts';
import { kinds, pick } from './kinds.ts';
import { Kit } from './kit.ts';
import { SQUARES, type Square } from './landmarks.ts';
import { type Field, isCountry } from './nature.ts';
import type { Box, Site } from './site.ts';
import { ISLAND_SHAPE, PONDS, PROMENADE, RIVER } from './water.ts';

const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });
const around = (x: number, y: number, by: number): Box => box(x - by, y - by, x + by, y + by);

export function decorate(site: Site, fields: readonly Field[]): void {
  for (const square of SQUARES) SQUARE_USES[square.use](new Kit(site, square.use), square, site);
  beach(site);
  floatBoats(site);
  roofTops(site);
  terraces(site);
  gardens(site);
  yards(site);
  farmland(site, fields);
  wilds(site);
  island(site);
  site.takeFree(box(5230, 0, PROMENADE + 44, 2700), 'beach');
}

const SQUARE_USES: Record<Square['use'], (kit: Kit, square: Square, site: Site) => void> = {
  /** Stalls in rows round a fountain, tables beside them. */
  market(kit, { x0, y0, x1, y1 }, site) {
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    kit.put('fountain fountain_square monument_rider obelisk sculpture_rings', cx, cy);
    for (const [dx, dy] of [[-8, -8], [8, -8], [-8, 8], [8, 8]]) kit.put('mosaic', cx + dx, cy + dy, { gap: 0 });
    site.occupy(around(cx, cy, 9));
    kit.fill('stall', box(x0 + 8, y0 + 7, x1 - 26, y1 - 7), 8, 7.5, { turn: 0 }, 0.94);
    kit.fill('cafe_set_round cafe_set_square cafe_set_bistro cafe_round cafe_two dining restaurant_table parasol', box(x1 - 25, y0 + 5, x1 - 5, y1 - 5), 4.6, 4.4, { turn: 0 }, 0.8);
    kit.strew('crate_apples crate_green_apples crate_oranges crate_lemons crate_aubergines crate_potatoes crate_bottles crate_fish crate_tomatoes crate_peppers crate_carrots crate_cabbages crate_plums crate_pears crate_peaches crate_onions crate_beetroot crate_limes crate_coconuts crate_mushrooms crate_melons crate_cherries crate_avocados', box(x0 + 5, y0 + 4, x1 - 26, y1 - 4), 50, { turn: 'square', gap: 0.1 });
    kit.strew('pigeons bench_wood litter_bin_round barrel_table hotdog_cart gelato_cart', box(x0 + 3, y0 + 3, x1 - 3, y1 - 3), 16, { turn: 'square' });
  },
  plaza(kit, { x0, y0, x1, y1 }) {
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    kit.put('sundial_plaza sculpture_rings wind_chime_tree fountain obelisk', cx, cy);
    kit.fill('mosaic', box(x0 + 4, y0 + 4, x1 - 4, y1 - 4), 14, 12, { gap: 0 }, 0.6);
    kit.fill('planter flowerbed_round_small flowerbed_square bench_double', box(x0 + 3, y0 + 3, x1 - 3, y1 - 3), 11, 9, { turn: 0 }, 0.75);
    kit.strew('kiosk food_truck advert_column bench_round rickshaw chess_table advert_board', box(x0 + 3, y0 + 3, x1 - 3, y1 - 3), 9);
  },
  park(kit, { x0, y0, x1, y1 }) {
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    kit.put('pavilion gazebo pond fountain_square', cx, cy);
    kit.fill('path_slabs path_cobbles', box(x0 + 6, cy + 9, x1 - 6, cy + 11.5), 6, 2.5, { gap: 0 });
    kit.fill('flowerbed_round flowerbed_round_large flowerbed_long flowerbed_strip', box(x0 + 8, y0 + 8, x1 - 8, y1 - 8), 19, 15, { turn: 0 }, 0.8);
    kit.strew('flowerbed_square flowerbed_strip bench_wood bench_green picnic_table bird_bath angel_statue sundial picnic_blanket blanket hedge_long hedge_cube topiary_ball topiary_cone topiary_spiral', box(x0 + 5, y0 + 5, x1 - 5, y1 - 5), ((x1 - x0) * (y1 - y0)) / 260, { turn: 'square' });
    kit.strew('patch bush -bush_snowy -bush_dry fern', box(x0 + 4, y0 + 4, x1 - 4, y1 - 4), ((x1 - x0) * (y1 - y0)) / 130, { turn: 'square' });
  },
  playground(kit, { x0, y0, x1, y1 }) {
    kit.fill('sandpit', box(x0 + 10, y0 + 10, x0 + 24, y0 + 24), 14, 14, { gap: 0 });
    kit.fill('swing_set swing_nest slide climbing_tower climbing_dome seesaw merry_go_round trampoline trampoline_ground balance_beams play_train table_tennis outdoor_gym chess_table', box(x0 + 6, y0 + 6, x1 - 6, y1 - 6), 11.5, 9.5, {}, 0.85);
    kit.strew('football_goal basketball_hoop chess_giant boules_court', box(x0 + 6, y0 + 6, x1 - 6, y1 - 6), 5, { turn: 0 });
    kit.strew('bench_wood bench_red bush_green beach_ball sofa_red pram chalk litter_bin_square', box(x0 + 3, y0 + 3, x1 - 3, y1 - 3), 20, { turn: 'square' });
    kit.fence('fence_picket', box(x0 + 1.5, y0 + 1.5, x1 - 1.5, y1 - 1.5), 'nsew', 8);
  },
};

/** The nearest piece of the shore lies at x 5150 to 5330, the promenade begins at 5412. */
function beach(site: Site): void {
  const kit = new Kit(site, '');
  // Sand carries only '' as long as it is dry.
  const isSand = (x: number, y: number): boolean => site.at(x - 14, y) === '' && x < PROMENADE - 2 && y < 2560;
  const on = (words: string, x: number, y: number, turn: number | 'any' | 'square' = 0, gap = 0.4): void => {
    if (isSand(x, y) && Math.abs(y - 900) > 24) kit.put(words, x, y, { turn, gap });
  };
  const lines: [string, number, number, number, number | 'any' | 'square'][] = [
    ['beach_hut', 9, 6, 0.75, 0], ['parasol_beach_rainbow parasol -parasol_square', 28, 7, 0.75, 0], ['beach_basket', 36, 8, 0.55, 0], ['lounger', 42, 6, 0.45, 'square'],
    ['parasol -parasol_square', 50, 9, 0.6, 0],
  ];
  for (const [words, back, every, share, turn] of lines) {
    for (let y = 30; y < 2540; y += every) if (site.random() < share) on(words, PROMENADE - back + site.random() * 3, y, turn);
  }
  for (let y = 14; y < 2550; y += 1.6) {
    const x = PROMENADE - 14 - site.random() * 75;
    const roll = site.random();
    on(roll < 0.55 ? 'towel blanket rug picnic_blanket' : roll < 0.7 ? 'surfboard cooler beach_ball inflatable' : roll < 0.85 ? 'sandcastle seashells sand_patch pebbles' : 'rock_sand grass_dry cooler lounger', x, y, 'any');
  }
  for (let y = 120; y < 2500; y += 165) {
    on('lifeguard_tower', PROMENADE - 62, y);
    on('surfboards_rack', PROMENADE - 19, y + 30);
    on('beach_bar', PROMENADE - 20, y + 60);
    on('court_beach', PROMENADE - 44, y + 88, 0, 0);
    on('volleyball_net', PROMENADE - 44, y + 88, 0, -30);
    on('boat_catamaran boat_kayak boat_dinghy', PROMENADE - 70, y + 45);
    on('campfire', PROMENADE - 55, y + 120);
  }
  // Along the promenade.
  const walk = new Kit(site, '', 'yard');
  for (let y = 20; y < 2555; y += 13) {
    walk.put('bench_white bench_blue bench_long planter_palm planter_stone litter_bin_round tree_palm', PROMENADE + 6, y, { turn: 90 });
    if (site.random() < 0.3) walk.put('gelato_cart hotdog_cart food_truck kiosk ice_cream_van stall_postcards lemonade_stand', PROMENADE + 15, y + 5);
    if (site.random() < 0.22) walk.put('rickshaw bicycle golf_cart mosaic', PROMENADE + 24, y + 3, { turn: 'square' });
  }
}

/** Boats, landing stages and birds. Nothing there can be reached by car. */
function floatBoats(site: Site): void {
  const kit = new Kit(site, 'water');
  const boats = kinds('boat -boat_wreck');
  // A marina off the western shore, north of the bridge.
  for (let k = 0; k < 6; k++) {
    const y = 90 + k * 108;
    for (let x = 4170; x < 4330; x += 7) kit.put(['jetty_long'], x, y, { gap: 0 });
    kit.put(['jetty_end'], 4335, y, { gap: 0 });
    for (const side of [-1, 1]) for (let x = 4176; x < 4330; x += 15) if (site.random() < 0.85) kit.put(boats, x, y + side * 5.5, { gap: 0.2 });
  }
  // Freighters in the docks and at the quay.
  for (const y of [1165, 1375, 1625, 2015]) for (const [dx, dy] of [[4040, -20], [4070, 15], [4105, -15], [4130, 20]]) kit.put('boat_barge boat_fishing', dx, y + dy);
  for (let y = 1010; y < 2190; y += 16) kit.put('boat_barge boat_fishing', 4160, y);
  // Sails out in the bay.
  kit.strew('boat_sailing boat_catamaran boat_speed boat_motor boat_jetski', box(4360, 30, 5130, 2780), 150);
  kit.strew('buoy raft fish_farm', box(4200, 200, 5100, 2700), 70);
  kit.strew('boat_kayak boat_canoe boat_pedal boat_dinghy pontoon', box(5060, 60, 5230, 2500), 120);
  for (let i = 4; i < RIVER.length - 4; i += 2) {
    const [x, y] = RIVER[i];
    kit.strew('boat_rowing boat_canoe boat_kayak boat_pedal boat_motor boat_barge ducks swans', around(x, y, 34), 1);
  }
  for (const pond of PONDS) {
    const [xs, ys] = [pond.map((p) => p.x), pond.map((p) => p.y)];
    const area = box(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    kit.strew('water_lilies ducks swans boat_rowing pontoon', area, 16);
  }
  const mill = PONDS[1][8];
  kit.strew('water_wheel', around(mill.x, mill.y - 6, 14), 1);
}

/** Machines, panels and gardens on drawn flat roofs. They can only be seen from above, nobody drives into them. */
function roofTops(site: Site): void {
  const big = kinds('ac_3x1 ac_4x1 ac_2x2 ac_3x2 ac_4x2 ac_1x3 solar_row solar_2x1 solar_2x2 solar_2x3 solar_3x1 solar_3x2 solar_3x3 solar_5x1 solar_5x2 solar_5x3 skylight_long skylight_gable skylight_pyramid duct stair_head water_tank -water_tank_wood water_tank_wood antenna_mast satellite cell_tower helipad roof_garden_bed jacuzzi');
  const small = kinds('ac_unit ac_unit_double ac_1x2 solar_panel satellite_dish skylight_dome vent_pipe vent_turbine chimney_brick chimney_white chimney_grey parasol_square lounger garden_set planter_wood deck deck_light terrace_slabs');
  for (const { roof, x0, y0, x1, y1, shape } of site.buildings) {
    if (roof !== 'flat' && roof !== 'gravel') continue;
    const taken: Box[] = [];
    const inside = (b: Box): boolean => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].every(([x, y]) =>
      shape.xs.every((px, i) => (x * M - px) * shape.nxs[i] + (y * M - shape.ys[i]) * shape.nys[i] < -10));
    const attempt = (list: readonly string[]): void => {
      const kind = pick(site, list);
      const { length, width } = CATALOG.props[kind];
      const [w, d] = [length / M / 2, width / M / 2];
      for (let i = 0; i < 14; i++) {
        const [x, y] = [x0 + site.random() * (x1 - x0), y0 + site.random() * (y1 - y0)];
        const own = box(x - w, y - d, x + w, y + d);
        if (!inside(own) || taken.some((b) => b.x0 < own.x1 + 0.5 && own.x0 < b.x1 + 0.5 && b.y0 < own.y1 + 0.5 && own.y0 < b.y1 + 0.5)) continue;
        site.point('props', kind, Math.round(x * M) / M, Math.round(y * M) / M, 0, { raised: true });
        taken.push(own);
        return;
      }
    };
    attempt(big);
    attempt(small);
    attempt(small);
    if (site.random() < 0.5) attempt(big);
  }
}

/** Tables in front of the houses of the old town and the resort. */
function terraces(site: Site): void {
  const kit = new Kit(site, '');
  for (const { x0, y0, x1, y1 } of site.buildings) {
    const name = districtOf(x0, y0);
    if ((name !== 'old' && name !== 'resort' && name !== 'centre') || site.random() > 0.3) continue;
    const front = [box(x0, y1 + 0.6, x1, y1 + 6), box(x0, y0 - 6, x1, y0 - 0.6)][site.random() < 0.6 ? 0 : 1];
    kit.fill('cafe_set_round cafe_set_square cafe_set_bistro cafe_round cafe_two parasol standing_table barrel_table restaurant_table', front, 3.6, 3.2, { gap: 0.2 }, 0.6);
    if (site.random() < 0.4) kit.strew('planter flowerbed_strip bench_wood bicycle doormat arch_roses gelato_cart', grow(front, 2), 3, { turn: 'square' });
  }
}

const HOUSE_GARDEN: readonly { words: string; share: number }[] = [
  { words: 'trampoline pool_round pool_square pool_long pool_oval pool_round_corner swing_set slide gazebo pergola pavilion pond hammock greenhouse climbing_tower', share: 0.4 },
  { words: 'garden_set grill_gas grill_kettle lounger parasol_square clothes_line clothes_dryer pool_kids', share: 0.6 },
  { words: 'shed shed_gable shed_flat shed_lean shed_felt', share: 0.45 },
  { words: 'bed_salad bed_tomatoes bed_herbs bed_strawberries bed_pumpkins compost rain_barrel firewood_stack lawn_mower pots terracotta_pots wheelbarrow dog_house garden_hose stepping_stones gravel_bed deck path_round terrace_slabs', share: 0.7 },
  { words: 'bush -bush_snowy -bush_dry flowerbed_strip flowerbed_round_small patch topiary_ball', share: 0.95 },
  { words: 'car_covered caravan camper_van trailer_small van van_ladder motorcycle boat_trailer', share: 0.22 },
];

/** What families keep behind their houses, with a hedge or fence towards the neighbours. */
function gardens(site: Site): void {
  const kit = new Kit(site, '');
  const fences = kinds('fence_picket fence_planks wall_hedge_stone hedge_long wall_brick_yellow wall_brick_grey wall_brick_dark wall_dry_stone').filter((kind) => !kind.includes('half') && !kind.includes('double'));
  const homes = new Set(['garden', 'suburb', 'villas', 'village', 'terraces', 'alpine']);
  for (const house of site.buildings) {
    const name = districtOf(house.x0, house.y0);
    if (!name || !homes.has(name)) continue;
    const reach = grow(house, name === 'villas' ? 11 : 8);
    const least = name === 'terraces' ? 0.6 : 1;
    for (const { words, share } of HOUSE_GARDEN) if (site.random() < share * least * 0.8) kit.strew(words, reach, 1, { turn: 'square', gap: 0.5 });
    if (site.random() < 0.55) {
      const straight = pick(site, fences.filter((kind) => !kind.endsWith('_v')));
      const upright = `${straight}_v` in CATALOG.props ? `${straight}_v` : straight;
      const right = house.x1 + 3.2;
      for (let y = house.y0; y < house.y1 + 8; y += 4) kit.put([upright], right, y, { gap: -0.2 });
      for (let x = house.x0; x < right - 2; x += 4) kit.put([straight], x + 2, house.y1 + 9, { gap: -0.2 });
    }
  }
}

/** Behind apartment houses, offices, halls and landmarks. */
function yards(site: Site): void {
  const kit = new Kit(site, '', 'yard');
  const uses: Record<string, { words: string; area: number; turn?: 'any' | 'square' }[]> = {
    old: [
      { words: 'wheelie_bin planter barrel_table crate barrel bicycle bench_stone well pots flowerbed_square cat pallet', area: 260, turn: 'square' },
    ],
    centre: [
      { words: 'dumpster wheelie_bin bottle_bank clothes_bank skip pallet_stack bike_rack planter flowerbed_round flowerbed_square bench_round delivery_van post_van van box_truck', area: 330, turn: 'square' },
      { words: 'mosaic flowerbed_strip bench_double topiary_cone sculpture_rings advert_column', area: 900 },
    ],
    inner: [
      { words: 'swing_set slide seesaw table_tennis bench_wood picnic_table bike_rack wheelie_bin clothes_line sandpit flowerbed_round', area: 520, turn: 'square' },
      { words: 'bush -bush_snowy -bush_dry hedge_long patch flowerbed_strip', area: 260, turn: 'square' },
    ],
    estates: [
      { words: 'swing_set climbing_dome slide table_tennis bench_long clothes_dryer bike_rack dumpster car_covered hedge_long basketball_hoop skate_quarter', area: 620, turn: 'square' },
      { words: 'bush -bush_snowy -bush_dry patch flowerbed_long', area: 300, turn: 'square' },
    ],
    towers: [
      { words: 'flowerbed_square flowerbed_round_large planter_square planter_dark bench_round sculpture_rings charging_station golf_cart fountain_square bush_dark topiary_ball', area: 280 },
      { words: 'delivery_van post_van van_ladder box_truck dumpster', area: 1500 },
    ],
    industry: [
      { words: 'container container_short pallet pallet_stack pallet_wrapped drums_pallet skip dumpster box_truck tractor_unit trailer_curtain forklift cable_drum drum pipes crate gas_tank tyres_stack', area: 330, turn: 'square' },
      { words: 'oil crack paint rubble puddle', area: 700, turn: 'any' },
    ],
    resort: [
      { words: 'pool pool_oval lounger parasol_square agave cactus_round planter_palm bush_hibiscus bush_oleander garden_set jacuzzi golf_cart scooter', area: 330, turn: 'square' },
    ],
  };
  const size = 40;
  for (let y0 = 0; y0 < site.height; y0 += size) {
    for (let x0 = 0; x0 < site.width; x0 += size) {
      const name = districtOf(x0 + size / 2, y0 + size / 2);
      for (const { words, area, turn = 0 } of (name && uses[name]) || []) {
        const wanted = (size * size) / area;
        kit.strew(words, box(x0, y0, x0 + size, y0 + size), Math.floor(wanted + site.random()), { turn, gap: 1.2 });
      }
    }
  }
}

/** Machines and bales on the fields, beasts on the meadows. */
function farmland(site: Site, fields: readonly Field[]): void {
  for (const field of fields) {
    const kit = new Kit(site, field.crop);
    const inside = grow(field, -5);
    if (field.crop === 'wheat') {
      if (site.random() < 0.3) kit.strew('combine_harvester baler tractor_farm', inside, 1);
      if (site.random() < 0.5) kit.strew('hay_bale_round hay_bales_square', inside, 9);
    } else if (field.crop === 'field') {
      if (site.random() < 0.35) kit.strew('tractor tractor_old harrow seed_drill plough field_ploughed', inside, 2);
      if (site.random() < 0.4) kit.strew('scarecrow', inside, 1);
    } else if (field.crop === 'greens') {
      if (site.random() < 0.4) kit.strew('sprayer polytunnel scarecrow crate_cabbages wheelbarrow slurry_tanker', inside, 3);
    } else {
      const herd = ['cow bull calf', 'sheep', 'horse -horse_trailer -horse_carriage donkey', 'goat geese'][Math.floor(site.random() * 4)];
      if (site.random() < 0.6) kit.strew(herd, inside, 9);
      kit.strew('patch grass_tuft', inside, 10, { gap: 0 });
      kit.strew('water_trough hay_heap', inside, 1);
      if (site.random() < 0.6) kit.fence(site.random() < 0.6 ? 'fence_ranch' : 'wall_dry_stone', grow(field, -2), 'nsew', 14);
    }
  }
}

/** Woods, heath and mountain sides. */
function wilds(site: Site): void {
  const kit = new Kit(site, '', 'rock');
  for (let i = 0; i < 5200; i++) {
    const [x, y] = [site.random() * site.width, site.random() * site.height];
    if (!isCountry(x, y) || fromRiver(x, y) < 4) continue;
    const high = y > 3150 && x > 3300;
    const roll = site.random();
    const words = high
      ? roll < 0.6 ? 'rock -rock_sand rocks_group' : 'fern log branches stump bush_dry snow_patch heap_snow'
      : roll < 0.3 ? 'patch' : roll < 0.6 ? 'bush -bush_snowy fern' : roll < 0.75 ? 'grass_tuft grass_dry leaves pebbles' : roll < 0.9 ? 'stump log log_birch branches log_pile rock_mossy heap_leaves tree_fallen' : 'rock -rock_snowy deer fox mud';
    kit.put(words, x, y, { turn: 'any' });
  }
}

function island(site: Site): void {
  const kit = new Kit(site, '', 'yard');
  const [xs, ys] = [ISLAND_SHAPE.map((p) => p.x), ISLAND_SHAPE.map((p) => p.y)];
  const area = box(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  kit.strew('flowerbed_round_large flowerbed_round_small flowerbed_square flowerbed_long', area, 18, { turn: 0 });
  kit.strew('bench_wood bench_stone topiary_spiral hedge_cube wooden_bridge patch lamp', area, 50, { turn: 'square' });
}

/** Last chance for everything that found no place so far: open ground where it looks least odd. */
export function placeRest(site: Site): string[] {
  const missing = Object.keys(CATALOG.props).filter((kind) => !kind.startsWith('sign_') && !site.used.has(kind));
  const water = new Kit(site, 'water');
  const land = new Kit(site, '', 'yard');
  return missing.filter((kind) => {
    if (kind.startsWith('boat') || kind.startsWith('buoy')) return water.strew([kind], box(4200, 100, 5200, 2600), 1) === 0;
    if (kind.startsWith('tree')) return land.strew([kind], box(1300, 900, 1700, 1120), 1) === 0 && land.strew([kind], box(1060, 650, 3400, 3060), 1) === 0;
    return land.strew([kind], box(3400, 1000, 4000, 2850), 1) === 0 && land.strew([kind], box(1060, 650, 3400, 3060), 1) === 0;
  });
}
