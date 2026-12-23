import { grow } from './districts.ts';
import { kinds } from './kinds.ts';
import { Kit } from './kit.ts';
import { PLACES, type PlaceName } from './places.ts';
import { type Box, roofSpec, type Site, sizeOf } from './site.ts';

const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });

function hall(site: Site, roof: string, x: number, y: number, turned = false): void {
  const { w, d } = sizeOf(roof);
  if (!site.hasTwin(roof, box(x, y, x + w, y + d), 15)) site.build(roofSpec(roof), x, y, { turned });
}

/** Closed track of tarmac with rounded ends, its middle stays green. */
function oval(site: Site, { x0, y0, x1, y1 }: Box, r: number, ground: string): void {
  const shape = [];
  for (const [cx, cy, from] of [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]]) {
    for (let k = 0; k <= 9; k++) {
      const angle = ((from + k * 10) * Math.PI) / 180;
      shape.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
    }
  }
  site.path('areas', ground, shape, true);
}

const THEMES: Record<PlaceName, (kit: Kit, area: Box, site: Site) => void> = {
  airfield(kit, { x0, y0, x1, y1 }, site) {
    const runway = box(x0 + 25, y0 + 22, x1 - 25, y0 + 52);
    site.rectangle('areas', 'asphalt', runway);
    for (const x of [x0 + 130, x1 - 170]) site.rectangle('areas', 'asphalt', box(x, y0 + 52, x + 16, y0 + 120));
    const apron = box(x0 + 60, y0 + 120, x1 - 60, y0 + 330);
    site.rectangle('areas', 'concrete', apron);
    site.rectangle('areas', 'asphalt', box(x0 + 470, y0 + 330, x0 + 484, y1 + 6));
    for (const y of [runway.y0 - 1.2, runway.y1 + 1.2]) kit.row('runway_lights', runway.x0, y, runway.x1, y, 18);
    kit.row('runway_lights', runway.x0 + 40, (runway.y0 + runway.y1) / 2, runway.x1 - 40, (runway.y0 + runway.y1) / 2, 30);
    // The terminal with its jets, hangars to the right of it.
    hall(site, 'atrium_office', x0 + 90, y0 + 336);
    hall(site, 'hotel_terrace', x0 + 126, y0 + 340);
    hall(site, 'office_ac', x0 + 168, y0 + 337);
    hall(site, 'warehouse', x0 + 540, y0 + 336);
    hall(site, 'logistics', x0 + 620, y0 + 336);
    hall(site, 'warehouse', x0 + 710, y0 + 336);
    hall(site, 'police_post', x0 + 440, y0 + 342);
    kit.shelve('jet', box(x0 + 85, y0 + 280, x0 + 330, y0 + 312), { gap: 14 });
    kit.row('jet_bridge', x0 + 90, y0 + 324, x0 + 330, y0 + 324, 34);
    kit.shelve('plane biplane glider', box(x0 + 420, y0 + 270, x1 - 80, y0 + 325), { gap: 6 });
    kit.shelve('helipad', box(x0 + 420, y0 + 160, x0 + 520, y0 + 175), { gap: 8 });
    kit.shelve('helicopter', box(x0 + 420, y0 + 190, x1 - 90, y0 + 215), { gap: 9 });
    kit.shelve('fuel_bowser baggage_tug baggage_carts baggage_belt fire_truck_airport airstairs', box(x0 + 350, y0 + 280, x0 + 400, y0 + 325), { gap: 3 });
    kit.shelve('fuel_bowser baggage_carts baggage_belt fire_truck_airport airstairs baggage_tug', box(x0 + 85, y0 + 250, x0 + 300, y0 + 268), { gap: 9 });
    kit.shelve('windsock radar satellite_large antenna_mast cell_tower', box(x0 + 200, y0 + 64, x0 + 330, y0 + 100), { gap: 12 });
    kit.fill('container_short', box(x0 + 640, y0 + 390, x0 + 700, y0 + 410), 8, 6);
    kit.strew('jerrycans gas_bottles suitcases pallet_boxes', box(x0 + 545, y0 + 366, x0 + 780, y0 + 384), 16);
    kit.fence('fence_mesh', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 's', 24);
  },
  camping(kit, { x0, y0, x1, y1 }, site) {
    for (const y of [y0 + 70, y0 + 150, y0 + 230]) site.rectangle('areas', 'gravel', box(x0 + 10, y, x1 - 10, y + 6));
    site.rectangle('areas', 'gravel', box(x0 + 150, y0 - 4, x0 + 157, y1 - 50));
    hall(site, 'thatched_cottage', x0 + 166, y0 + 10);
    hall(site, 'inn_terrace', x0 + 190, y0 + 8);
    // Caravans in the north, tents towards the woods.
    kit.fill('caravan camper_van trailer_small horse_trailer boat_trailer', box(x0 + 12, y0 + 12, x0 + 146, y0 + 68), 13, 11);
    kit.fill('caravan camper_van horse_trailer boat_trailer', box(x0 + 12, y0 + 80, x1 - 12, y0 + 146), 14, 12, {}, 0.85);
    kit.fill('tent_dome tent', box(x0 + 14, y0 + 162, x1 - 14, y0 + 226), 10, 9, { turn: 'any' }, 0.9);
    kit.fill('tent_dome tent', box(x0 + 14, y0 + 240, x1 - 14, y1 - 8), 11, 10, { turn: 'any' }, 0.7);
    for (const [x, y] of [[50, 195], [170, 190], [270, 200], [120, 262], [230, 262]]) {
      kit.put('campfire', x0 + x, y0 + y, { gap: 0 });
      kit.strew('log log_birch chopping_block', grow(box(x0 + x, y0 + y, x0 + x, y0 + y), 6), 4);
    }
    kit.strew('log_seats', box(x0 + 20, y0 + 160, x1 - 20, y1 - 10), 5);
    kit.strew('hammock', box(x0 + 20, y0 + 160, x1 - 20, y1 - 10), 12);
    kit.strew('cooler grill_kettle grill_gas picnic_table guitar_case firewood_stack clothes_dryer bicycle picnic_blanket armchair_green', box(x0 + 12, y0 + 12, x1 - 12, y1 - 10), 90);
    kit.shelve('toilet_cabin', box(x0 + 226, y0 + 20, x1 - 12, y0 + 30), { gap: 1.5 });
    kit.fence('fence_picket', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 'nw', 26);
  },
  fairground(kit, { x0, y0, x1, y1 }, site) {
    site.rectangle('areas', 'paving', box(x0 + 150, y0 + 10, x0 + 172, y1 - 12));
    site.rectangle('areas', 'paving', box(x0 + 12, y0 + 130, x1 - 12, y0 + 148));
    // Big tops and rides in the four quarters, small stands along both ways.
    kit.shelve('circus_tent circus', box(x0 + 14, y0 + 14, x0 + 144, y0 + 62), { gap: 5 });
    kit.shelve('tent_round tent_party', box(x0 + 14, y0 + 68, x0 + 144, y0 + 116), { gap: 3.5 });
    kit.shelve('carousel ferris_wheel hot_air_balloon', box(x0 + 182, y0 + 14, x1 - 14, y0 + 60), { gap: 7 });
    kit.shelve('bouncy_castle shooting_gallery boxing_ring', box(x0 + 182, y0 + 70, x1 - 14, y0 + 116), { gap: 5 });
    const arena = box(x0 + 186, y0 + 160, x0 + 246, y0 + 200);
    site.rectangle('areas', 'concrete', arena);
    kit.fill('bumper_car', grow(arena, -3), 9, 8, { turn: 'any' });
    kit.fence('railing_yellow', arena, 'ns', 8);
    kit.shelve('stage', box(x0 + 30, y0 + 168, x0 + 60, y0 + 176), { gap: 4 });
    kit.shelve('drum_kit speakers mixing_desk piano', box(x0 + 26, y0 + 178, x0 + 60, y0 + 184), { gap: 1.5 });
    kit.put('dance_floor', x0 + 42, y0 + 194);
    kit.fill('bench_long', box(x0 + 26, y0 + 202, x0 + 62, y0 + 224), 5, 4);
    kit.fill('beer_table standing_table buffet_table cake_table restaurant_table', box(x0 + 74, y0 + 162, x0 + 144, y0 + 232), 6, 6);
    for (const x of [x0 + 145, x0 + 177]) kit.fill('food_truck ice_cream_van', box(x - 4, y0 + 14, x + 4, y0 + 126), 8, 9);
    for (const y of [y0 + 124, y0 + 153]) {
      kit.row('hotdog_cart gelato_cart candy_floss_cart popcorn_cart lemonade_stand photo_booth', x0 + 16, y, x1 - 16, y, 7);
    }
    kit.fill('stall_toys stall_hats stall_nuts stall_cakes stall_records stall_rugs stall_shoes', box(x0 + 186, y0 + 210, x1 - 20, y0 + 250), 8, 7);
    kit.strew('balloons confetti litter beach_ball', box(x0 + 12, y0 + 12, x1 - 12, y1 - 10), 60, { gap: 0 });
    kit.row('portable_toilet', x0 + 20, y1 - 12, x0 + 110, y1 - 12, 3);
    kit.row('generator', x0 + 120, y1 - 12, x0 + 150, y1 - 12, 6);
    kit.fence('fence_planks_white', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 'nsew', 26);
  },
  sports(kit, { x0, y0, x1, y1 }) {
    const courts = kinds('court -court_beach pitch_mini');
    kit.shelve(courts, box(x0 + 10, y0 + 12, x0 + 250, y1 - 12), { gap: 6 });
    // The nets and hoops belong to the courts, the rest stands on the grass.
    kit.shelve('giant_draughts', box(x0 + 262, y0 + 14, x0 + 270, y0 + 24));
    kit.shelve('minigolf', box(x0 + 262, y0 + 30, x0 + 300, y0 + 60), { gap: 3 });
    kit.shelve('boules_court', box(x0 + 262, y0 + 64, x0 + 300, y0 + 72));
    kit.shelve('table_tennis', box(x0 + 262, y0 + 80, x0 + 300, y0 + 96), { gap: 3 });
    kit.fill('track_lanes', box(x0 + 310, y0 + 12, x0 + 424, y0 + 20), 16, 8, { gap: 0 });
    kit.row('hurdles', x0 + 316, y0 + 16, x0 + 420, y0 + 16, 14, { gap: -10 });
    kit.fill('long_jump_pit', box(x0 + 312, y0 + 26, x0 + 354, y0 + 30), 14, 4);
    kit.shelve('high_jump podium gym_mats balls_basket outdoor_gym basketball_hoop football_goal volleyball_net tennis_net umpire_chair', box(x0 + 312, y0 + 36, x0 + 380, y0 + 70), { gap: 4 }, 2);
    kit.row('bleachers', x0 + 312, y0 + 84, x0 + 420, y0 + 84, 10);
    kit.row('dugout', x0 + 312, y0 + 92, x0 + 350, y0 + 92, 8);
    kit.shelve('skate_quarter skate_funbox skate_rail', box(x0 + 312, y0 + 104, x0 + 360, y0 + 130), { gap: 4 }, 3);
    kit.shelve('dirt_jump starting_gate', box(x0 + 368, y0 + 104, x0 + 420, y0 + 130), { gap: 5 }, 2);
    kit.fence('fence_mesh', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 'nsew', 20);
  },
  cemetery(kit, { x0, y0, x1, y1 }, site) {
    const middle = (x0 + x1) / 2;
    site.rectangle('areas', 'gravel', box(middle - 3, y0 + 4, middle + 3, y1 - 4));
    site.rectangle('areas', 'gravel', box(x0 + 8, (y0 + y1) / 2 - 3, x1 - 8, (y0 + y1) / 2 + 3));
    kit.shelve('mausoleum', box(middle - 14, y0 + 8, middle - 6, y0 + 16));
    kit.shelve('mausoleum', box(middle + 6, y0 + 8, middle + 12, y0 + 16));
    kit.fill('angel_statue', box(middle - 9, y0 + 20, middle - 4, y1 - 6), 5, 22);
    const rows = kinds('grave');
    for (const side of [box(x0 + 10, y0 + 18, middle - 12, y1 - 10), box(middle + 10, y0 + 18, x1 - 10, y1 - 10)]) kit.fill(rows, side, 4.2, 6.6, {}, 0.86);
    kit.row('bench_stone', middle + 5, y0 + 20, middle + 5, y1 - 10, 18, { turn: 90 });
    kit.strew('topiary_cone topiary_ball topiary_spiral grave_flowers planter_stone', box(x0 + 8, y0 + 8, x1 - 8, y1 - 8), 40, { turn: 0 });
    kit.fence('fence_iron', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 'ns', 10);
  },
  scrapyard(kit, { x0, y0, x1, y1 }, site) {
    site.rectangle('areas', 'concrete', box(x0 + 150, y0 + 6, x0 + 162, y1 - 8));
    hall(site, 'warehouse', x0 + 14, y0 + 14);
    kit.shelve('car_burnt bus_wreck boat_wreck', box(x0 + 75, y0 + 12, x0 + 144, y0 + 40), { gap: 3 }, 2);
    kit.fill('car_wreck car_cubes', box(x0 + 14, y0 + 48, x0 + 144, y0 + 116), 7, 6, { turn: 'any' }, 0.8);
    kit.fill('car_cubes scrap_heap', box(x0 + 172, y0 + 14, x0 + 260, y0 + 60), 8, 7);
    kit.fill('tyres_stack tyre drum_rusty drum_fire drums_fallen bike_wreck', box(x0 + 172, y0 + 66, x0 + 260, y0 + 110), 5, 5, { turn: 'any' });
    // What people throw out.
    kit.fill('armchair sofa couch mattress fridge washing_machine television stove bathtub toilet wardrobe shelf desk', box(x0 + 14, y0 + 124, x0 + 144, y0 + 180), 5.5, 5, { turn: 'any' });
    kit.fill('skip skip_rubble skip_planks skip_garden_waste skip_soil', box(x0 + 172, y0 + 118, x1 - 14, y0 + 170), 9, 6);
    kit.fill('dumpster rubbish_bags', box(x0 + 172, y0 + 176, x0 + 260, y0 + 196), 5, 5, { turn: 'square' });
    kit.shelve('wheel_loader digger_grab excavator tow_truck', box(x0 + 268, y0 + 14, x1 - 12, y0 + 110), { gap: 5 });
    kit.strew('rubble oil glass_shards newspapers litter scorch mud', box(x0 + 8, y0 + 8, x1 - 8, y1 - 8), 90, { gap: 0 });
    kit.strew('dog_black dog_shepherd', box(x0 + 150, y0 + 10, x0 + 162, y0 + 60), 2);
    kit.fence('fence_planks', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 'ns', 16);
  },
  depot(kit, { x0, y0, x1, y1 }, site) {
    site.rectangle('areas', 'concrete', box(x0 + 60, y0 + 120, x1 - 20, y0 + 136));
    hall(site, 'warehouse', x0 + 14, y0 + 14);
    hall(site, 'slab_block', x0 + 80, y0 + 16);
    hall(site, 'slab_block', x0 + 150, y0 + 16);
    hall(site, 'boiler_house', x0 + 220, y0 + 14);
    kit.fill('=tank tank_desert tank_snow army_truck', box(x0 + 60, y0 + 60, x1 - 20, y0 + 112), 14, 9, {}, 0.8);
    kit.fill('tent_olive tent_medical camo_net', box(x0 + 60, y0 + 146, x0 + 240, y0 + 220), 12, 11);
    kit.fill('crates_military jerrycans drums_pallet', box(x0 + 250, y0 + 146, x1 - 20, y0 + 190), 6, 5);
    kit.fill('tank_trap concrete_block concrete_barrier spike_strip', box(x0 + 250, y0 + 200, x1 - 20, y0 + 230), 8, 6);
    kit.shelve('sandbags_nest sandbags_wall', box(x0 + 60, y0 + 230, x1 - 20, y0 + 250), { gap: 12 }, 6);
    kit.shelve('helipad helicopter_green', box(x0 + 60, y0 + 256, x0 + 120, y0 + 272), { gap: 6 });
    for (const [x, y] of [[x0 + 8, y0 + 8], [x1 - 8, y0 + 8], [x0 + 8, y1 - 8], [x1 - 8, y1 - 8]]) kit.put('watchtower', x, y);
    kit.put('gate_booth', x1 - 6, y0 + 142);
    kit.fence('fence_razor', box(x0 + 3, y0 + 3, x1 - 3, y1 - 3), 'e', 22);
  },
  gardens: allotments,
  gardens2: allotments,
  farm: farmyard,
  farm2: farmyard,
  farm3: farmyard,
  farm4: farmyard,
  railyard(kit, { x0, y0, x1, y1 }, site) {
    const wagons = kinds('wagon');
    const tracks = 11;
    const pitch = 9;
    for (let i = 0; i < tracks; i++) {
      const y = y0 + 22 + i * pitch;
      for (let x = x0 + 22; x < x1 - 60; x += 10) kit.site.put('rail_track_tram', x + 5, y, 0, { on: ['railyard'], gap: 0 });
      site.put('buffer_stop', x0 + 19, y, 0, { on: ['railyard'], gap: 0 });
      let x = x0 + 26 + site.random() * 30;
      for (let k = 0; k < 14 && x < x1 - 80; k++) {
        const kind = wagons.reduce((best, other) => ((site.used.get(other) ?? 0) < (site.used.get(best) ?? 0) ? other : best), wagons[Math.floor(site.random() * wagons.length)]);
        // Wagons stand on the track that lies there already, so only their own row counts.
        site.point('props', kind, x + 7, y);
        site.occupy(box(x, y - 1.4, x + 14, y + 1.4));
        x += 14.6 + (site.random() < 0.25 ? 16 : 0);
      }
    }
    kit.fill('rails_stack sleepers_stack handcar', box(x0 + 20, y1 - 58, x0 + 120, y1 - 40), 11, 6);
    kit.shelve('platform_shelter', box(x0 + 130, y1 - 60, x0 + 230, y1 - 40), { gap: 3 });
    kit.row('level_crossing_gate', x1 - 50, y0 + 24, x1 - 50, y1 - 60, 9);
    kit.fence('fence_mesh', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 'es', 30);
  },
  containers: containerYard,
  containers2: containerYard,
  busyard(kit, { x0, y0, x1, y1 }) {
    kit.shelve('city_bus coach bus minibus school_bus double_decker', box(x0 + 14, y0 + 12, x1 - 14, y0 + 78), { gap: 3 });
    kit.shelve('garbage_truck street_sweeper snow_plough fire_engine ambulance police_van', box(x0 + 14, y0 + 84, x1 - 14, y1 - 12), { gap: 3 });
    kit.row('lamp', x0 + 20, y0 + 81, x1 - 20, y0 + 81, 24);
  },
  truckstop(kit, { x0, y0, x1, y1 }) {
    kit.shelve('petrol_canopy car_wash', box(x0 + 12, y0 + 10, x0 + 60, y0 + 20), { gap: 6 });
    kit.shelve('petrol_pumps petrol_pump', box(x0 + 12, y0 + 24, x0 + 60, y0 + 34), { gap: 3 });
    kit.shelve('air_pump vacuum_station car_lift engine_hoist', box(x0 + 66, y0 + 10, x0 + 90, y0 + 32), { gap: 3 });
    kit.shelve('box_truck log_truck cement_truck tank_truck tow_truck tipper_truck trailer_curtain trailer_flat_empty tractor_unit car_transporter', box(x0 + 98, y0 + 10, x1 - 10, y1 - 10), { gap: 2.4 });
    kit.shelve('flatbed', box(x0 + 12, y0 + 42, x0 + 92, y1 - 10), { gap: 2.4 });
    kit.strew('oil tyre_marks asphalt_patch puddle', box(x0 + 8, y0 + 8, x1 - 8, y1 - 8), 26, { gap: 0 });
  },
  works(kit, { x0, y0, x1, y1 }, site) {
    hall(site, 'factory_sawtooth', x0 + 14, y0 + 14);
    hall(site, 'boiler_house', x0 + 68, y0 + 16);
    kit.shelve('cooling_tower chimney_round', box(x0 + 110, y0 + 14, x1 - 14, y0 + 44), { gap: 5 }, 2);
    kit.shelve('tank_large tank_steel tank_green tank_white tank_grey silo', box(x0 + 110, y0 + 50, x1 - 14, y0 + 92), { gap: 3 });
    kit.shelve('tank_small gas_tank silos_double ibc_tank', box(x0 + 14, y0 + 60, x0 + 104, y0 + 100), { gap: 2 });
    kit.shelve('pipe pipe_straight pipe_corner pipe_valve pipe_tee pipe_cross pipe_end pipe_vertical', box(x0 + 14, y0 + 108, x0 + 150, y0 + 156), { gap: 1.2 });
    kit.shelve('pump_unit transformer weighbridge loading_dock conveyor grain_auger', box(x0 + 158, y0 + 100, x1 - 14, y0 + 156), { gap: 3 });
    kit.shelve('heap_coal heap_compost heap_salt heap_bark heap_red_sand heap_chippings heap_grain heap_sawdust heap_ash heap_turf heap_soil heap_sand heap_gravel', box(x0 + 14, y0 + 166, x0 + 150, y0 + 206), { gap: 2.5 });
    kit.fill('drum drums_pallet drum_rusty', box(x0 + 158, y0 + 164, x1 - 14, y0 + 206), 3.4, 3.4, { turn: 0 }, 0.6);
    kit.fill('pallet pallet_stack pallet_boxes pallet_wrapped pallet_tiles pallet_sacks pallet_cans pallet_crates forklift', box(x0 + 14, y0 + 214, x0 + 200, y1 - 12), 4.4, 4.4, { turn: 'square' }, 0.7);
    kit.shelve('forklift', box(x0 + 210, y0 + 216, x1 - 12, y0 + 240), { gap: 3 });
    kit.fence('wall_concrete', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 'nse', 18);
  },
  construction(kit, { x0, y0, x1, y1 }, site) {
    const pit = box(x0 + 12, y0 + 24, x0 + 74, y0 + 96);
    site.rectangle('areas', 'concrete', pit);
    kit.fill('scaffold', box(pit.x0, pit.y0 - 3, pit.x1, pit.y0), 6.4, 3);
    kit.fill('scaffold', box(pit.x0, pit.y1, pit.x1, pit.y1 + 3), 6.4, 3);
    kit.fill('rebar steel_beams pallet_bricks pallet_blocks pallet_timber pallet_insulation pallet_glass pallet_paving pallet_slabs pallet_pipes cement_bags', grow(pit, -5), 8, 6, { turn: 'square' }, 0.8);
    kit.shelve('crane_base mobile_crane', box(x0 + 80, y0 + 10, x1 - 8, y0 + 52), { gap: 4 });
    kit.shelve('digger_drill digger_grab digger_breaker digger_wide_bucket excavator mini_digger bulldozer wheel_loader road_roller cherry_picker', box(x0 + 80, y0 + 56, x1 - 8, y0 + 132), { gap: 2.5 });
    kit.shelve('site_office generator light_tower portable_toilet', box(x0 + 10, y0 + 106, x0 + 76, y0 + 142), { gap: 2 });
    kit.shelve('cement_mixer wheelbarrow tool_box paint_buckets ladder planks_stack cable_drum cable_drum_standing pipes_concrete pipes', box(x0 + 10, y0 + 148, x1 - 10, y0 + 186), { gap: 1.6 });
    kit.fill('heap_soil heap_sand heap_gravel skip_rubble skip_soil skip_planks', box(x0 + 10, y0 + 192, x1 - 10, y1 - 10), 9, 7);
    kit.strew('mud steel_plate sawdust barrel_beacon cones_stack', box(x0 + 8, y0 + 8, x1 - 8, y1 - 8), 40, { gap: 0 });
    kit.fence('fence_mesh', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 'we', 16);
  },
  raceway(kit, { x0, y0, x1, y1 }, site) {
    const track = box(x0 + 30, y0 + 30, x1 - 30, y1 - 80);
    oval(site, track, 88, 'asphalt');
    oval(site, grow(track, -16), 72, 'grass');
    const [left, right] = [track.x0 + 95, track.x1 - 95];
    kit.row('tyre_wall', left, track.y0 - 3, right, track.y0 - 3, 6);
    kit.row('tyre_wall', left, track.y0 + 19, right, track.y0 + 19, 6);
    kit.row('tyre_wall', left, track.y1 - 19, right, track.y1 - 19, 6);
    for (const [x, y] of [[track.x0 + 14, track.y0 + 14], [track.x1 - 14, track.y0 + 14], [track.x0 + 14, track.y1 - 14], [track.x1 - 14, track.y1 - 14]]) kit.strew('tyre_wall tyres_stack', grow(box(x, y, x, y), 9), 6);
    const pits = box(track.x0 + 40, track.y1 + 14, track.x1 - 40, y1 - 14);
    site.rectangle('areas', 'concrete', pits);
    kit.shelve('racing_car', box(pits.x0 + 6, pits.y0 + 6, pits.x1 - 6, pits.y0 + 12), { gap: 4 });
    kit.shelve('go_kart', box(pits.x0 + 6, pits.y0 + 15, pits.x1 - 6, pits.y0 + 19), { gap: 3 }, 3);
    kit.shelve('motorcycle motorbike_blue scooter -scooter_electric quad_bike', box(pits.x0 + 6, pits.y0 + 24, pits.x1 - 6, pits.y0 + 38), { gap: 1.8 });
    kit.row('bleachers', left, track.y0 - 11, right, track.y0 - 11, 9);
    kit.shelve('starting_gate podium tent_party', box(track.x0 + 110, track.y0 + 60, track.x1 - 100, track.y0 + 84), { gap: 8 });
    kit.strew('tyre_marks oil', track, 24, { gap: 0, turn: 0 });
    kit.fence('crash_barrier_red', box(x0 + 6, y0 + 6, x1 - 6, y1 - 6), 'nsew', 24);
  },
  winter(kit, { x0, y0, x1, y1 }) {
    kit.put('ice_rink', x0 + 40, y0 + 40);
    kit.shelve('xmas_stall', box(x0 + 60, y0 + 14, x1 - 12, y0 + 54), { gap: 4 }, 2);
    kit.put('advent_wreath', x0 + 40, y0 + 62);
    kit.fill('presents present_small present_large', box(x0 + 14, y0 + 70, x0 + 80, y0 + 90), 3.4, 3.4, { turn: 'square' }, 0.7);
    kit.shelve('igloo', box(x0 + 90, y0 + 74, x0 + 100, y0 + 82));
    kit.shelve('igloo', box(x0 + 110, y0 + 78, x0 + 120, y0 + 86));
    kit.strew('snowman sledge', box(x0 + 60, y0 + 64, x1 - 10, y1 - 10), 22);
    kit.shelve('tent_olive_snow camo_net_snow army_truck_snow', box(x0 + 14, y0 + 100, x0 + 60, y0 + 116), { gap: 4 });
    kit.strew('grit_box heap_snow rock_snowy bush_snowy tree_christmas', box(x0 + 8, y0 + 8, x1 - 8, y1 - 8), 26, { turn: 0 });
    kit.strew('snow_patch ice_patch hail', box(x0 + 8, y0 + 8, x1 - 8, y1 - 8), 26, { gap: 0 });
    kit.fence('fence_ranch', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 'nse', 16);
  },
  ruins(kit, { x0, y0, x1, y1 }) {
    kit.shelve('plane_wreck', box(x0 + 20, y0 + 20, x0 + 40, y0 + 36));
    kit.strew('ruin columns_ancient well', box(x0 + 40, y0 + 10, x1 - 10, y1 - 10), 26);
    kit.strew('rock -rock_snowy rocks_group pebbles stump branches log grass_dry bush_dry', box(x0 + 6, y0 + 6, x1 - 6, y1 - 6), 90);
    kit.strew('wall_dry_stone', box(x0 + 10, y0 + 10, x1 - 10, y1 - 10), 16);
    kit.strew('horse_carriage hay_wagon', box(x0 + 10, y0 + 10, x1 - 10, y1 - 10), 2);
  },
  beachclub(kit, { x0, y0, x1, y1 }, site) {
    const terrace = box(x0 + 14, y0 + 14, x1 - 14, y0 + 118);
    site.rectangle('areas', 'paving', terrace);
    kit.shelve('pool -pool_kids', box(x0 + 24, y0 + 20, x1 - 24, y0 + 78), { gap: 9 });
    kit.shelve('jacuzzi pool_kids diving_tower', box(x0 + 24, y0 + 84, x1 - 24, y0 + 92), { gap: 8 });
    kit.fill('lounger parasol inflatable_flamingo inflatable_donut inflatable_mattress', box(x0 + 20, y0 + 16, x1 - 20, y0 + 116), 4.4, 4.2, { turn: 0 }, 0.7);
    kit.shelve('beach_bar pizza_oven kiosk', box(x0 + 24, y0 + 124, x1 - 24, y0 + 130), { gap: 7 });
    kit.fill('dining cafe_round', box(x0 + 24, y0 + 134, x1 - 24, y1 - 10), 6, 6, { turn: 0 }, 0.7);
    kit.row('planter_palm agave cactus_round', x0 + 14, y0 + 119, x1 - 14, y0 + 119, 6);
    kit.fence('wall_capped', box(x0 + 2, y0 + 2, x1 - 2, y1 - 2), 'nsew', 18);
  },
  quay(kit, { x0, y0, y1 }) {
    // Cranes at the water's edge, freight behind them.
    kit.fill('harbour_crane', box(x0 + 94, y0 + 10, x0 + 154, y1 - 8), 60, 34);
    for (let y = y0 + 20; y < y1 - 30; y += 60) {
      kit.fill('container_long container containers_stack container_tank', box(x0 + 40, y, x0 + 130, y + 34), 14, 4, {}, 0.55);
      kit.fill('crate barrel cable_drum bollard_mooring rope_coil lobster_pots nets_pile pallet_wrapped anchor life_ring', box(x0 + 36, y + 36, x0 + 150, y + 56), 8, 7, { turn: 'square' }, 0.6);
    }
    kit.put('lighthouse', x0 + 80, y0 + 6);
    kit.strew('puddle oil crack', box(x0 + 5, y0 + 5, x0 + 150, y1 - 5), 70, { gap: 0 });
    kit.strew('gate_boom gate_booth', box(x0 + 4, y0 + 10, x0 + 30, y1 - 10), 10);
  },
};

/** Small gardens in a grid, each with a shed and something of its own. */
function allotments(kit: Kit, { x0, y0, x1, y1 }: Box, site: Site): void {
  const [wide, deep] = [15, 14];
  let turn = 0;
  for (let y = y0 + 6; y + deep < y1 - 4; y += deep + (turn % 2 === 0 ? 0 : 4)) {
    for (let x = x0 + 8; x + wide < x1 - 6; x += wide) {
      if (!site.isFreeOf(box(x, y, x + wide, y + deep), ['gardens', 'gardens2'])) continue;
      kit.fence(['fence_picket', 'fence_ranch', 'fence_planks'][Math.floor(site.random() * 3)], box(x + 0.6, y + 0.6, x + wide - 0.6, y + deep - 0.6), turn % 2 === 0 ? 'n' : 's', 5);
      const inside = box(x + 1.6, y + 1.6, x + wide - 1.6, y + deep - 1.6);
      kit.strew('shed greenhouse polytunnel', inside, 1);
      kit.strew('bed_salad bed_carrots bed_tomatoes bed_herbs bed_strawberries bed_peppers bed_aubergines bed_pumpkins bed_beans bed_radishes bed_chillies bed_cucumbers bed_beetroot bed_courgettes', inside, 3);
      kit.strew('pool -pool_kids trampoline gazebo pavilion pond pergola garden_set swing_set hammock clothes_dryer arch_roses pizza_oven dog_house rabbit_hutch chicken_coop', inside, 1);
      kit.strew('compost rain_barrel watering_can garden_hose lawn_mower pots beehives bird_bath sundial terracotta_pots wheelbarrow grill_kettle grill_gas scarecrow', inside, 3);
      kit.strew('patch bush -bush_snowy -bush_dry -bush_autumn', inside, 5);
    }
    turn++;
  }
}

/** Sheds round a yard, beasts beside it, strips of crops behind. */
function farmyard(kit: Kit, { x0, y0, x1, y1 }: Box, site: Site): void {
  hall(site, 'us_red_barn', x0 + 12, y0 + 12);
  hall(site, 'red_gable', x0 + 46, y0 + 12);
  hall(site, 'thatched_cottage', x0 + 76, y0 + 14);
  const right = x1 - 12;
  kit.shelve('tractor tractor_farm tractor_old combine_harvester farm_trailer_hay plough seed_drill harrow sprayer baler slurry_tanker hay_wagon horse_trailer flatbed_hay', box(x0 + 100, y0 + 10, right, y0 + 46), { gap: 2 });
  kit.shelve('silo_steel silos_double silage_clamp milk_tank corn_crib grain_auger manure_heap well', box(x0 + 12, y0 + 36, x0 + 94, y0 + 52), { gap: 2.5 });
  const pens = [box(x0 + 12, y0 + 58, x0 + 52, y0 + 88), box(x0 + 58, y0 + 58, x0 + 98, y0 + 88), box(x0 + 104, y0 + 58, x0 + 144, y0 + 88)];
  const beasts = ['cow bull calf', 'horse donkey goat -horse_trailer -horse_carriage', 'pig sheep turkey geese'];
  pens.forEach((pen, i) => {
    kit.fence('fence_ranch', pen, 's', 5);
    kit.strew(['feed_rack water_trough', 'round_pen jump_fence', 'pig_trough feed_trough'][i], grow(pen, -2), 2, { turn: 0 });
    kit.strew(beasts[i], grow(pen, -1.5), 14);
  });
  kit.strew('chickens rooster cat dog -dog_waste_station beehives milk_churns chopping_block scarecrow rabbit_hutch chicken_coop', box(x0 + 12, y0 + 34, right, y0 + 100), 16);
  kit.strew('hay_bale_round hay_bale_wrapped hay_bales_square hay_heap', box(x0 + 150, y0 + 50, right, y0 + 96), 26);
  kit.strew('mud', box(x0 + 6, y0 + 6, x1 - 6, y0 + 100), 14, { gap: 0 });
  // Every kind of crop in beds of 4 by 4 tiles.
  const crops = kinds('field');
  for (let y = y0 + 102; y + 8 <= y1; y += 9) {
    for (let x = x0 + 8; x + 16 <= x1 - 4; x += 18) {
      const crop = crops.reduce((best, kind) => ((site.used.get(kind) ?? 0) < (site.used.get(best) ?? 0) ? kind : best));
      for (let i = 0; i < 8; i++) kit.put([crop], x + 2 + (i % 4) * 4, y + 2 + Math.floor(i / 4) * 4, { gap: -0.1 });
    }
  }
  kit.fence('fence_ranch', box(x0 + 2, y0 + 2, x1 - 2, y1 - 1), 'nsew', 20);
}

/** Stacks in long rows with lanes between them that are wide enough for a chase. */
function containerYard(kit: Kit, { x0, y0, x1, y1 }: Box): void {
  for (let y = y0 + 14; y + 14 < y1 - 8; y += 26) {
    for (let x = x0 + 12; x + 52 < x1 - 6; x += 64) kit.fill('container container_long container_short containers_stack container_tank', box(x, y, x + 54, y + 13.5), 13, 3.3, { gap: 0.1 }, 0.9);
  }
  kit.strew('forklift skip pallet_stack', box(x0 + 6, y0 + 6, x1 - 6, y1 - 6), 14);
  kit.strew('crack puddle oil', box(x0 + 6, y0 + 6, x1 - 6, y1 - 6), 40, { gap: 0 });
}

export function furnishPlaces(site: Site): void {
  for (const [name, { x0, y0, x1, y1 }] of Object.entries(PLACES)) THEMES[name as PlaceName](new Kit(site, name), { x0, y0, x1, y1 }, site);
}
