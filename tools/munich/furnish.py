"""Puts things where they stand in a real city. KINDS are the names of data/props.json in the order that the packs count them."""
import json
import math
import os
import random

import numpy as np
import shapely
from PIL import Image, ImageDraw

from area import PACK, PIXELS, ROOT

with open(os.path.join(ROOT, 'data/props.json')) as file:
    PROPS = json.load(file)
KINDS = list(PROPS)
NUMBER = {name: index for index, name in enumerate(KINDS)}
SIZE = {name: (spec['length'] / PIXELS, spec['width'] / PIXELS) for name, spec in PROPS.items()}

CELL = 0.5
EDGE = 40
HOUSE, ROAD, PATH, WATER, THING, RAIL = 1, 2, 4, 8, 16, 32

known = {}


def kinds(words):
    """All props whose names begin with one of these words. `-word` leaves some out again, `=word` means just this one."""
    if words in known:
        return known[words]

    def matching(word):
        found = [kind for kind in KINDS if kind == word or kind.startswith(word + '_')]
        if not found:
            raise ValueError(f'No prop is called {word}')
        return found
    list_ = words.split(' ')
    without = {kind for word in list_ if word.startswith('-') for kind in matching(word[1:])}
    found = {}
    for word in list_:
        for kind in [word[1:]] if word.startswith('=') else [] if word.startswith('-') else matching(word):
            if kind not in without:
                found[kind] = True
    known[words] = list(found)
    return known[words]


TREES = kinds('tree')


def having(words, taken=()):
    return [kind for kind in TREES if any(word in kind for word in words.split(' ')) and not any(kind in other for other in taken)]


ODD = having('fallen')
SNOWY = having('snow', (ODD,))
AUTUMN = having('autumn', (SNOWY, ODD))
PALMS = having('palm')
BARE = having('bare dead')
CONIFERS = having('pine cedar douglas juniper thuja yew spruce fir_ larch christmas', (SNOWY, AUTUMN))
FRUIT = having('apple plum pear cherry peach orange lemon olive almond fig mulberry walnut', (SNOWY, AUTUMN))
BLOSSOM = having('magnolia jacaranda hawthorn laburnum crape flame tulip', (SNOWY, AUTUMN, FRUIT))
BROAD = [kind for kind in TREES if not any(kind in other for other in (ODD, SNOWY, AUTUMN, PALMS, BARE, CONIFERS, FRUIT, BLOSSOM))]

BUSHES = 'bush -bush_snowy -bush_dry'
BEDS = 'bed_salad bed_carrots bed_tomatoes bed_herbs bed_strawberries bed_peppers bed_aubergines bed_pumpkins bed_beans bed_radishes bed_chillies bed_cucumbers bed_beetroot bed_courgettes'
GARDEN = ('trampoline pool_kids pool_round pool_square swing_set slide gazebo pergola pavilion pond hammock garden_set grill_gas grill_kettle lounger parasol_square clothes_line '
          'clothes_dryer compost rain_barrel watering_can garden_hose lawn_mower pots beehives bird_bath sundial terracotta_pots wheelbarrow path_slabs path_cobbles arch_roses pizza_oven dog_house rabbit_hutch '
          'chicken_coop firewood_stack stepping_stones gravel_bed deck deck_light path_round terrace_slabs jacuzzi greenhouse shed bench_wood picnic_table cat')
YARD = ('post_van quad_bike wheelie_bin planter crate barrel bicycle bike_rack bench_stone pots flowerbed_square cat pallet dumpster rubbish_bags clothes_line car_covered scooter motorcycle litter_bin_round '
        'boules_court table_tennis sandpit book_exchange armchair sofa couch mattress fridge washing_machine television stove bathtub toilet wardrobe shelf desk rug doormat')
WORKS = ('container container_short pallet pallet_stack pallet_wrapped pallet_boxes pallet_tiles pallet_sacks pallet_cans pallet_crates drums_pallet skip dumpster box_truck tractor_unit '
         'trailer_curtain trailer_flat_empty forklift cable_drum drum pipes crate gas_tank tyres_stack car_wreck car_cubes ibc_tank generator tank_small gas_bottles flatbed tipper_truck '
         'cement_truck tank_truck log_truck delivery_van van van_ladder tow_truck car_transporter pump_unit weighbridge loading_dock conveyor')
PLANT = ('tank_large tank_steel tank_green tank_white tank_grey silo silos_double silo_steel cooling_tower chimney_round pipe pipe_straight pipe_corner pipe_valve pipe_tee pipe_cross pipe_end '
         'pipe_vertical transformer containers_stack container_long container_tank')
HEAPS = 'heap_coal heap_compost heap_salt heap_bark heap_red_sand heap_chippings heap_grain heap_sawdust heap_ash heap_turf heap_soil heap_sand heap_gravel'
SITE = ('digger_drill digger_grab digger_breaker digger_wide_bucket excavator mini_digger bulldozer wheel_loader road_roller cherry_picker crane_base mobile_crane site_office generator '
        'light_tower portable_toilet scaffold cement_mixer wheelbarrow tool_box paint_buckets ladder planks_stack cable_drum_standing pipes_concrete pipes rebar steel_beams pallet_bricks '
        'pallet_blocks pallet_timber pallet_insulation pallet_glass pallet_paving pallet_slabs pallet_pipes cement_bags heap_soil heap_sand heap_gravel skip_rubble skip_soil skip_planks')
FARM = ('tractor tractor_farm tractor_old combine_harvester farm_trailer_hay plough seed_drill harrow sprayer baler slurry_tanker hay_wagon horse_trailer flatbed_hay silo_steel silage_clamp '
        'milk_tank corn_crib grain_auger manure_heap well hay_bale_round hay_bale_wrapped hay_bales_square hay_heap milk_churns chopping_block feed_rack water_trough pig_trough feed_trough '
        'polytunnel horse_carriage quad_bike round_pen jump_fence')
BEASTS = 'cow bull calf horse donkey goat pig sheep turkey geese chickens rooster dog -horse_trailer -horse_carriage -dog_waste_station -dog_house'
MARKET = 'stall crate_apples crate_green_apples crate_oranges crate_lemons crate_aubergines crate_potatoes crate_bottles crate_fish crate_tomatoes crate_peppers crate_carrots crate_cabbages crate_plums crate_pears crate_peaches crate_onions crate_beetroot crate_limes crate_coconuts crate_mushrooms crate_melons crate_cherries crate_avocados'
CAFE = 'cafe_set_round cafe_set_square cafe_set_bistro cafe_round cafe_two dining restaurant_table parasol -parasol_beach_rainbow standing_table barrel_table'
SQUARE = 'planter flowerbed_round flowerbed_square flowerbed_long bench_round bench_long bench_double advert_column advert_board phone_booth phone_box post_box post_box_square newspaper_boxes vending info_pillar drinking_fountain defibrillator_post sculpture_rings kiosk flower_kiosk pigeons gelato_cart hotdog_cart mosaic chess_table'
ROOF_BIG = ('ac_3x1 ac_4x1 ac_2x2 ac_3x2 ac_4x2 ac_1x3 solar_row solar_2x1 solar_2x2 solar_2x3 solar_3x1 solar_3x2 solar_3x3 solar_5x1 solar_5x2 solar_5x3 skylight_long skylight_gable '
            'skylight_pyramid duct stair_head water_tank antenna_mast roof_garden_bed ac_unit ac_unit_double ac_1x2 satellite_dish satellite_large skylight_dome vent_pipe vent_turbine')
ROOF_TERRACE = 'parasol_square lounger garden_set planter_wood deck deck_light terrace_slabs roof_garden_bed'
PLAY = ('swing_set swing_nest slide climbing_tower climbing_dome seesaw merry_go_round trampoline_ground balance_beams play_train table_tennis sandpit bench_wood bench_red litter_bin_square pram chalk')
SPORT = 'high_jump podium gym_mats balls_basket outdoor_gym basketball_hoop football_goal volleyball_net tennis_net umpire_chair hurdles bleachers dugout long_jump_pit'
SKATE = 'skate_quarter skate_funbox skate_rail dirt_jump'
FAIR_BIG = 'circus_tent circus tent_round tent_party carousel ferris_wheel hot_air_balloon bouncy_castle shooting_gallery boxing_ring stage'
FAIR = ('hotdog_cart gelato_cart candy_floss_cart popcorn_cart lemonade_stand photo_booth food_truck ice_cream_van beer_table standing_table buffet_table cake_table restaurant_table '
        'stall bumper_car balloons confetti dance_floor drum_kit speakers mixing_desk piano generator portable_toilet toilet_cabin ticket_machine fence_planks_white go_kart starting_gate')
WINTER = 'ice_rink advent_wreath presents present_small present_large igloo snowman sledge grit_box heap_snow rock_snowy bush_snowy tree_christmas snow_patch ice_patch hail xmas'
CAMP = 'caravan camper_van trailer_small tent_dome tent tent_olive campfire log_seats cooler grill_kettle picnic_table guitar_case clothes_dryer picnic_blanket boat_trailer hammock'
BEACH = ('towel blanket rug picnic_blanket parasol_beach_rainbow parasol -parasol_square beach_ball inflatable cooler lounger sandcastle seashells sand_patch pebbles surfboard surfboards_rack '
         'beach_basket beach_hut beach_bar lifeguard_tower volleyball_net court_beach tree_palm rock_sand')
WATERS = 'boat -boat_wreck -boat_trailer -boat_barge buoy raft pontoon ducks swans water_lilies jetty_end jetty_long wooden_bridge'
HARBOUR = 'boat_barge fish_farm'
QUAY = 'life_ring lobster_pots nets_pile rope_coil anchor bollard_mooring boat_trailer boat_wreck lighthouse'
ARMY = ('=tank tank_desert tank_snow army_truck tent_olive tent_medical camo_net crates_military jerrycans tank_trap concrete_block concrete_barrier spike_strip police_barrier sandbags_nest sandbags_wall '
        'watchtower gate_booth helicopter_green tent_olive_snow camo_net_snow army_truck_snow')
AIRPORT = ('jet plane biplane glider helicopter fuel_bowser baggage_tug baggage_carts baggage_belt fire_truck_airport airstairs windsock radar satellite_large jet_bridge runway_lights')
BUSES = 'city_bus coach bus minibus school_bus double_decker'
CITY_CARS = 'garbage_truck street_sweeper snow_plough fire_engine ambulance police_van'
RAILS = 'rails_stack sleepers_stack handcar buffer_stop level_crossing_gate rail_track_tram pallet_stack container containers_stack'
WOODS = 'log log_birch branches stump log_pile rock_mossy heap_leaves tree_fallen fern deer fox mud leaves tree_dead bush_dry'
DIRTY = 'puddle oil crack crack_long asphalt_patch litter leaves tyre_marks paint'
BATH = 'pool -pool_kids diving_tower lounger parasol_square agave cactus_round planter_palm towel jacuzzi parasol'
JUNK = ('car_burnt bus_wreck boat_wreck car_wreck car_cubes scrap_heap tyres_stack tyre drum_rusty drum_fire drums_fallen bike_wreck bottle_bank rubble oil glass_shards newspapers litter scorch mud '
        'skip skip_rubble skip_planks skip_garden_waste skip_soil sawdust steel_plate barrel_beacon cones_stack cone')


class Room:
    """Which half metres of a pack are taken, and by what."""

    def __init__(self, pack):
        self.pack = pack
        self.x, self.y = pack.x - EDGE, pack.y - EDGE
        self.size = int((PACK + 2 * EDGE) / CELL)
        self.map = np.zeros((self.size, self.size), dtype=np.uint8)
        self.masks = {}
        self.random = random.Random(pack.x * 7919 + pack.y)

    def draw(self, shapes, mark):
        image = Image.new('L', (self.size, self.size), 0)
        pen = ImageDraw.Draw(image)

        def points(ring):
            return [tuple(p) for p in (shapely.get_coordinates(ring) - (self.x, self.y)) / CELL]
        for shape in shapes:
            for part in shapely.get_parts(shape):
                if part.geom_type == 'Polygon' and not part.is_empty:
                    pen.polygon(points(part.exterior), fill=1)
                    for hole in part.interiors:
                        pen.polygon(points(hole), fill=0)
        self.map |= np.asarray(image, dtype=np.uint8) * np.uint8(mark)

    def mask(self, length, width, angle):
        turn = round(angle / math.tau * 32) % 32
        key = (round(length, 1), round(width, 1), turn)
        found = self.masks.get(key)
        if found is None:
            reach = math.hypot(length, width) / 2 + CELL
            n = int(reach / CELL) + 1
            gy, gx = np.mgrid[-n:n + 1, -n:n + 1] * CELL
            c, s = math.cos(turn / 32 * math.tau), math.sin(turn / 32 * math.tau)
            inside = (np.abs(gx * c + gy * s) <= length / 2 + 0.1) & (np.abs(gy * c - gx * s) <= width / 2 + 0.1)
            found = self.masks[key] = (n, inside)
        return found

    def put(self, name, x, y, angle=0.0, bad=255, gap=0.3, raised=False, must=0, mark=THING):
        length, width = SIZE[name]
        if PROPS[name].get('canopy'):
            length = width = min(length, 1.2)
        n, inside = self.mask(length + gap, width + gap, angle)
        cx, cy = int((x - self.x) / CELL), int((y - self.y) / CELL)
        if cx < n or cy < n or cx + n >= self.size or cy + n >= self.size:
            return False
        part = self.map[cy - n:cy + n + 1, cx - n:cx + n + 1]
        cells = part[inside]
        if (cells & bad).any() or (must and not (cells & must).all()):
            return False
        if mark:
            part[inside] |= mark
        self.pack.props.append((NUMBER[name] * 2 + int(raised), x, y, angle))
        return True


def direction(shape):
    ring = shapely.get_coordinates(shapely.minimum_rotated_rectangle(shape))
    if len(ring) < 4:
        return 0.0
    a, b, c = ring[:3]
    if math.dist(a, b) < math.dist(b, c):
        a, b = b, c
    return math.atan2(b[1] - a[1], b[0] - a[0]) % math.pi


def furnish(pack, G, noise):
    room = Room(pack)
    roll = room.random
    houses = [G['houses'][index] for index in pack.houses]
    room.draw([pack.carriage.buffer(0.3)], ROAD)
    room.draw([*pack.footways.values(), pack.front], PATH)
    water = getattr(pack, 'water', None)
    if water is not None:
        room.draw([water], WATER)
    room.draw([line.buffer(2.2) for line in ([G['rails'][i]['line'] for i in pack.near(G['rails_tree'])] + [G['trams'][i]['line'] for i in pack.near(G['trams_tree'])])], RAIL)
    # Cars that stand somewhere keep their place.
    room.draw([shapely.box(x - 2.4, y - 2.4, x + 2.4, y + 2.4) for x, y, _ in pack.cars], THING)
    room.draw(houses, HOUSE)
    pack.clearing = shapely.union_all([pack.carriage.buffer(2.5), *(shape.buffer(1.2) for shape in pack.footways.values()), *(shape.buffer(1.5) for shape in houses)], grid_size=0.01)
    zones = pack.zones

    def points(name):
        if name not in G['points']:
            return []
        return [(float(x), float(y)) for x, y in G['points'][name][pack.near(G['point_trees'][name])]]

    def pick(words):
        return roll.choice(kinds(words) if isinstance(words, str) else words)

    def nudge(words, x, y, angle=None, bad=255, reach=2.5, gap=0.2):
        """At a mapped point, or a little beside it if something is in the way."""
        for tried in range(7):
            turn = roll.uniform(0, math.tau)
            away = 0 if tried == 0 else reach * tried / 6
            a = angle if angle is not None else round(roll.random() * 4) * math.pi / 2
            if room.put(pick(words), x + math.cos(turn) * away, y + math.sin(turn) * away, a, bad, gap):
                return True
        return False

    def strew(words, shape, count, bad=255, gap=0.4, turn='any', mark=THING):
        if shape.is_empty or count <= 0:
            return
        x0, y0, x1, y1 = shape.bounds
        x0, y0, x1, y1 = max(x0, pack.x), max(y0, pack.y), min(x1, pack.x + PACK), min(y1, pack.y + PACK)
        if x1 - x0 < 1 or y1 - y0 < 1:
            return
        # Zones that reach into other packs get their share from each.
        share = min((x1 - x0) * (y1 - y0) / max(shape.area, 1), 1.0) if shape.area > (x1 - x0) * (y1 - y0) else 1.0
        count = count * share
        count = int(count) + (roll.random() < count % 1)
        if count == 0:
            return
        shapely.prepare(shape)
        base = direction(shape) if turn == 'zone' else 0
        tries = max(count * 4, 6)
        xs = [roll.uniform(x0, x1) for _ in range(tries)]
        ys = [roll.uniform(y0, y1) for _ in range(tries)]
        good = shapely.contains_xy(shape, xs, ys)
        for x, y, ok in zip(xs, ys, good):
            if count == 0:
                return
            if not ok:
                continue
            angle = base + round(roll.random() * 4) * math.pi / 2 if turn == 'zone' else roll.uniform(0, math.tau) if turn == 'any' else turn
            if room.put(pick(words), x, y, angle, bad, gap, mark=mark):
                count -= 1

    def grid(words, shape, dx, dy, chance=1.0, bad=255, gap=0.1, order=None):
        """Rows along the longer side of a zone."""
        inner = shape.buffer(-min(dx, dy) * 0.4)
        if inner.is_empty:
            return
        shapely.prepare(inner)
        angle = direction(shape)
        c, s = math.cos(angle), math.sin(angle)
        middle = shape.centroid
        reach = min(shapely.minimum_bounding_radius(shape), 700)
        list_ = kinds(words) if isinstance(words, str) else words
        for j in range(-int(reach / dy), int(reach / dy) + 1):
            for i in range(-int(reach / dx), int(reach / dx) + 1):
                x, y = middle.x + i * dx * c - j * dy * s, middle.y + i * dx * s + j * dy * c
                if not (pack.x <= x < pack.x + PACK and pack.y <= y < pack.y + PACK) or not shapely.contains_xy(inner, x, y) or roll.random() > chance:
                    continue
                name = roll.choice(list_) if order is None else list_[(order + (i // 3) * 7 + (j // 3) * 13) % len(list_)]
                room.put(name, x, y, angle, bad, gap)

    def shapes(*names):
        return [part for name in names for shape in zones.get(name, []) for part in shapely.get_parts(shape) if part.geom_type == 'Polygon']

    street_things(pack, G, room, noise, points, nudge, pick, strew)

    # Trees first: they are the ones that really stand there.
    for index in pack.near(G['trees_tree']):
        x, y = G['trees'][index]
        near = noise(int(x // 130), int(y // 130))
        own = noise(round(x * 3), round(y * 3))
        list_ = BROAD if own < 0.8 else AUTUMN if own < 0.86 else CONIFERS if own < 0.93 else BLOSSOM if own < 0.965 else FRUIT if own < 0.985 else BARE
        name = list_[int(near * len(list_))] if noise(round(y), round(x)) < 0.65 else roll.choice(list_)
        room.put(name, float(x), float(y), 0, HOUSE | THING | RAIL, -0.4)

    around = [(PLAY, 'playground', 110, 'any'), (FARM, 'farmyard', 230, 'zone'), (BEASTS, 'animal_keeping', 160, 'any'), (BEASTS, 'zoo', 700, 'any'), (SITE, 'construction', 210, 'zone'),
              (JUNK, 'brownfield', 260, 'any'), (JUNK, 'landfill', 700, 'any'), (HEAPS, 'quarry', 420, 'any'), (CAMP, 'camp_site', 130, 'any'), (ARMY, 'military', 1300, 'zone'), (ARMY, 'barracks', 900, 'zone'),
              (ARMY, 'range', 2500, 'any'), (FAIR_BIG, 'theme_park', 900, 'zone'), (FAIR, 'theme_park', 160, 'any'), (BATH, 'water_park', 260, 'any'), (SPORT, 'stadium', 500, 'zone'),
              (SPORT, 'track', 260, 'zone'), (SKATE, 'recreation_ground', 1700, 'zone'), (SPORT, 'recreation_ground', 1500, 'zone'), ('hay_bale_round hay_bale_wrapped hay_bales_square', 'meadow', 3500, 'any'),
              ('picnic_table bench_wood bird_bath sundial blanket picnic_blanket topiary_ball topiary_cone topiary_spiral hedge_cube guitar_case dog', 'park', 1500, 'any'),
              (BUSHES, 'park', 420, 'any'), ('flowerbed_round flowerbed_round_large flowerbed_long flowerbed_strip patch', 'park', 1500, 'any'), (BUSHES, 'garden', 160, 'any'),
              ('patch flowerbed_strip flowerbed_round_small', 'flowerbed', 12, 'zone'), (BUSHES, 'scrub', 28, 'any'), (BUSHES, 'shrubbery', 10, 'any'), ('fern grass_tuft grass_dry bush_dry rock', 'heath', 160, 'any'),
              ('golf_cart minigolf', 'driving_range', 900, 'any'), ('golf_cart', 'fairway', 9000, 'any'), (CITY_CARS, 'works', 700, 'zone'), ('table_tennis chalk bike_rack basketball_hoop bench_long court_badminton pitch_mini', 'school', 700, 'zone'),
              ('table_tennis chalk bike_rack basketball_hoop bench_long', 'schoolyard', 260, 'zone'), (PLAY, 'kindergarten', 230, 'any'), ('ambulance wheelchair bench_white flowerbed_square', 'hospital', 1800, 'zone'),
              (BEDS, 'plant_nursery', 60, 'zone'), ('greenhouse polytunnel pots terracotta_pots crate_tomatoes', 'plant_nursery', 210, 'zone'), ('greenhouse polytunnel', 'greenhouse_horticulture', 260, 'zone'),
              (AIRPORT, 'apron', 420, 'zone'), ('helipad helicopter', 'helipad', 220, 'zone'), ('transformer power_cabinet', 'substation', 40, 'zone'), ('rock rocks_group rock_sand pebbles', 'shingle', 160, 'any'),
              ('snow_plough street_sweeper garbage_truck', 'garages', 2600, 'zone'), ('mausoleum angel_statue', 'cemetery', 1300, 'zone'), ('bench_stone topiary_ball topiary_cone planter_stone', 'cemetery', 700, 'zone'),
              ('scarecrow tractor_farm hay_heap water_trough', 'farmland', 26000, 'any'), ('fuel_bowser petrol_canopy petrol_pumps petrol_pump car_wash air_pump vacuum_station car_lift engine_hoist', 'retail', 3400, 'zone'),
              ('shopping_trolley pallet_boxes bike_rack bench_round planter food_truck advert_board', 'retail', 420, 'zone'), ('go_kart racing_car tyre_wall crash_barrier_red bumper_car', 'driving_school', 200, 'zone')]
    for name in ('cemetery', 'grave_yard'):
        for shape in shapes(name):
            grid('grave', shape, 2.9, 4.4, 0.8)
    for shape in shapes('allotments'):
        allotment(shape, grid, strew)
    for shape in shapes('orchard'):
        grid(FRUIT, shape, 8, 8, 0.9)
    for shape in shapes('pitch'):
        pitch(pack, room, shape, pick, strew)
    for words, name, per, turn in around:
        for shape in shapes(name):
            strew(words, shape.buffer(-1), shape.area / per, turn=turn)
    for shape in shapes('farmland'):
        if shape.area > 4000 and noise(round(shape.centroid.x), 5) < 0.22:
            # A corner of the field with something sown in rows.
            c = shape.representative_point()
            crop = roll.choice(kinds('field'))
            grid([crop], shape.intersection(c.buffer(26)), 4, 4, 1, gap=-0.1)
    for shape in shapes('industrial', 'commercial'):
        strew(WORKS, shape.buffer(-2), shape.area / 520, turn='zone')
        if shape.area > 25000:
            strew(PLANT, shape.buffer(-6), shape.area / 3600, turn='zone')
            strew(BUSES, shape.buffer(-6), shape.area / 9000, turn='zone')
            strew(HEAPS, shape.buffer(-6), shape.area / 16000, turn='any')
            strew('ice_cream_van digger_grab wheel_loader forklift', shape.buffer(-6), shape.area / 12000, turn='zone')
    borders = [('fence_mesh fence_planks barrier_red barrier_water barrier_red', 'construction', 0.5), ('fence_razor wall_concrete gate_steel', 'military', 0.35), ('fence_razor wall_concrete', 'barracks', 0.4),
               ('fence_planks gate_steel pillar_wood wall_dry_stone fence_ranch', 'farmyard', 0.4), ('fence_iron wall_capped wall_dry_stone wall_hedge_stone pillar_stone', 'cemetery', 0.3),
               ('railing fence_mesh pillar_steel', 'school', 0.25), ('railing fence_mesh', 'schoolyard', 0.3), ('fence_picket fence_planks gate_garden wall_hedge_stone', 'kindergarten', 0.4),
               ('fence_mesh fence_razor pillar_concrete wall_concrete', 'industrial', 0.05), ('fence_ranch fence_planks', 'animal_keeping', 0.7), ('railing', 'playground', 0.2)]
    for words, name, chance in borders:
        for shape in shapes(name):
            border(pack, room, words, shape, chance)
    for shape in shapes('railway'):
        if shape.area > 60000:
            strew('harbour_crane', shape.buffer(-10), shape.area / 150000, turn='zone', bad=255 & ~RAIL)
        strew(RAILS, shape.buffer(-2), shape.area / 1500, turn='zone')
    for shape in shapes('sand', 'beach'):
        if shape.area > 300:
            strew(BEACH, shape, shape.area / 24)
    lakes = [shape for shape in shapes('water', 'lake', 'pond', 'reservoir', 'basin') if shape.area > 2500]
    for shape in lakes:
        strew(WATERS, shape.buffer(-3), shape.area / (900 if shape.area < 60000 else 2600), bad=255 & ~WATER, gap=1)
        if shape.area > 60000:
            strew(HARBOUR, shape.buffer(-8), shape.area / 45000, bad=255 & ~WATER, gap=2)
        strew(QUAY, shape.buffer(5).difference(shape.buffer(1.5)), shape.length / 170)
        if shape.area > 9000:
            strew(BEACH, shape.buffer(16).difference(shape.buffer(2)), shape.length / 16)
    for shape in shapes('swimming_pool'):
        strew('lounger parasol towel inflatable_mattress', shape.buffer(4).difference(shape.buffer(0.8)), 5)
        strew('inflatable_flamingo inflatable_donut beach_ball', shape.buffer(-1), 0.6, bad=255 & ~WATER)
    for shape in zones.get('river', []):
        strew('ducks swans boat_kayak boat_canoe raft', shape, shape.area / 9000, bad=255 & ~WATER)
    for shape in shapes('wood', 'forest'):
        strew(WOODS, shape.difference(pack.clearing), shape.area / 900)
        if shape.area > 30000:
            strew('columns_ancient ruin campfire plane_wreck well', shape, 0.35)
    for shape in shapes('pedestrian', 'plaza'):
        strew(CAFE, shape.buffer(-1), shape.area / 95, turn='zone', gap=0.8)
        strew(SQUARE, shape.buffer(-2), shape.area / 260, turn='zone', gap=1)
        strew('fountain fountain_square monument_rider obelisk sundial_plaza wind_chime_tree giant_draughts chess_giant', shape.buffer(-8), 0.5 if shape.area > 1500 else 0, gap=2)
        strew(DIRTY, shape, shape.area / 500, gap=0, mark=0)
    for shape, name in [G['areas'][index] for index in pack.near(G['areas_tree'])]:
        if name == 'platform' and shape.area > 30:
            platform(shape, room, pick, roll)
        elif name in ('storage_tank', 'silo'):
            strew('tank_steel tank_white silo', shape, 1)
        elif name == 'bus_stop' and shape.area > 8:
            strew('bus_shelter', shape.buffer(1), 0.7, turn='zone')
    # In front of the houses of the inner city.
    solid = 255 & ~PATH
    for part in shapely.get_parts(pack.front):
        if part.geom_type == 'Polygon' and part.area > 25:
            strew(CAFE, part, part.area / 190, bad=solid, turn='zone', gap=0.8)
            strew(SQUARE, part, part.area / 380, bad=solid, turn='zone', gap=0.8)
    events(pack, strew, grid, FAIR, FAIR_BIG)
    gardens(pack, G, room, strew, roll)
    rooftops(pack, G, room, noise, roll)
    trains(pack, G, room, noise, roll)
    seldom(pack, zones, strew, roll)
    strew(DIRTY, pack.main, pack.main.area / 420, bad=0, gap=0, mark=0)


# Where something is on in December, in degrees of latitude and longitude: market halls, fairs, Christmas markets. Places, no names.
EVENTS = [(48.1351, 11.5763, 45, 'market'), (48.1373, 11.5755, 34, 'christmas'), (48.1313, 11.5497, 230, 'fair'), (48.1303, 11.5462, 120, 'christmas'), (48.1731, 11.5561, 90, 'winter'),
          (48.1525, 11.5925, 45, 'christmas'), (48.1289, 11.6035, 35, 'market'), (48.1586, 11.5858, 30, 'christmas'), (48.1346, 11.6925, 120, 'fair'), (48.1190, 11.5400, 40, 'market')]


def events(pack, strew, grid, fair, big):
    from area import EAST, LAT, LON, NORTH
    for lat, lon, reach, what in EVENTS:
        disc = shapely.Point((lon - LON) * EAST, (LAT - lat) * NORTH).buffer(reach)
        if not disc.intersects(pack.rect):
            continue
        area = disc.area
        if what == 'market':
            strew(MARKET, disc, area / 24, turn='zone', gap=0.6)
            strew(CAFE, disc, area / 60, gap=0.6)
        elif what == 'fair':
            strew(big, disc, area / 1500, turn='zone', gap=2)
            strew(fair, disc, area / 90, turn='zone', gap=0.8)
            strew('horse_carriage beer_table bench_long rickshaw', disc, area / 300, turn='zone')
        elif what == 'winter':
            strew(WINTER, disc, area / 60, turn='any', gap=0.6)
            strew(SNOWY, disc, area / 200)
        else:
            strew('tree_christmas xmas', disc, area / 150, turn='zone', gap=1)
            strew(WINTER, disc, area / 110, turn='any', gap=0.8)


def border(pack, room, words, shape, chance):
    """Pieces of fence along the edge of a zone, with gaps. Those ending in _v are drawn upright."""
    roll = room.random
    line = shape.buffer(-0.6).boundary
    for part in shapely.get_parts(line):
        s = roll.uniform(0, 3)
        name = roll.choice(kinds(words))
        while s < part.length - 1:
            if roll.random() < 0.12:
                name = roll.choice(kinds(words))
            upright = SIZE[name][1] > SIZE[name][0] * 1.05
            long_ = max(SIZE[name])
            if roll.random() < chance and s + long_ < part.length:
                p, q = part.interpolate(s), part.interpolate(s + long_)
                if math.dist(p.coords[0], q.coords[0]) > long_ * 0.96:
                    x, y = (p.x + q.x) / 2, (p.y + q.y) / 2
                    if pack.x <= x < pack.x + PACK and pack.y <= y < pack.y + PACK:
                        room.put(name, x, y, math.atan2(q.y - p.y, q.x - p.x) + (math.pi / 2 if upright else 0), 255, 0)
            s += long_


def allotment(shape, grid, strew):
    grid('fence_picket hedge_long fence_ranch', shape, 16, 17, 0.4)
    grid(BEDS, shape, 5.5, 6, 0.34)
    strew('shed greenhouse polytunnel', shape, shape.area / 400, turn='zone')
    strew(GARDEN, shape, shape.area / 110, turn='zone')
    strew(FRUIT, shape, shape.area / 260)
    strew(BUSHES, shape, shape.area / 120)
    strew('scarecrow', shape, shape.area / 4000)


def pitch(pack, room, shape, pick, strew):
    """Lines and goals on grass of the right size, a finished court on small ones."""
    ring = shapely.get_coordinates(shapely.minimum_rotated_rectangle(shape))
    if len(ring) < 5:
        return
    a, b, c = ring[:3]
    if math.dist(a, b) < math.dist(b, c):
        a, b, c = b, c, ring[3]
    long_, wide = math.dist(a, b), math.dist(b, c)
    angle = math.atan2(b[1] - a[1], b[0] - a[0])
    middle = shape.centroid
    if shape.area / max(long_ * wide, 1) < 0.75 or not pack.region.contains(middle):
        return
    fx, fy = math.cos(angle), math.sin(angle)

    def at(u, v):
        return middle.x + fx * u - fy * v, middle.y + fy * u + fx * v
    if long_ > 45 and wide > 28:
        u, v = min(long_ / 2 - 2, 52), min(wide / 2 - 2, 34)
        deep, high = min(16.5, u * 0.32), min(20.1, v * 0.62)
        circle = [at(math.cos(k / 24 * math.tau) * 9, math.sin(k / 24 * math.tau) * 9) for k in range(25)]
        lines = [[at(-u, -v), at(u, -v), at(u, v), at(-u, v), at(-u, -v)], [at(0, -v), at(0, v)], circle]
        for side in (1, -1):
            lines.append([at(side * u, -high), at(side * (u - deep), -high), at(side * (u - deep), high), at(side * u, high)])
            lines.append([at(side * u, -high * 0.45), at(side * (u - 5.5), -high * 0.45), at(side * (u - 5.5), high * 0.45), at(side * u, high * 0.45)])
        for line in lines:
            pack.stroke('chalk', shapely.LineString(line))
        for side in (1, -1):
            x, y = at(side * (u + 1), 0)
            goal = SIZE['football_goal']
            room.put('football_goal', x, y, angle + (math.pi / 2 if goal[0] > goal[1] else 0) + (math.pi if side > 0 else 0), 255)
            strew('dugout bleachers balls_basket', shape.buffer(5).difference(shape), 0.4, turn='zone')
        return
    fits = [name for name in kinds('court pitch_mini boules_court') if max(SIZE[name]) <= long_ + 1.5 and min(SIZE[name]) <= wide + 1.5 and max(SIZE[name]) > long_ * 0.5]
    if fits:
        name = room.random.choice(fits)
        turn = angle + (math.pi / 2 if SIZE[name][1] > SIZE[name][0] else 0)
        room.put(name, middle.x, middle.y, turn, HOUSE | ROAD | WATER, 0)
        strew('umpire_chair basketball_hoop balls_basket bench_wood', shape.buffer(2.5).difference(shape), 0.8, turn='zone')
    elif long_ > 9 and wide > 5:
        pack.stroke('chalk', shapely.LineString([at(-long_ / 2 + 1, -wide / 2 + 1), at(long_ / 2 - 1, -wide / 2 + 1), at(long_ / 2 - 1, wide / 2 - 1), at(-long_ / 2 + 1, wide / 2 - 1), at(-long_ / 2 + 1, -wide / 2 + 1)]))
        strew(SPORT, shape.buffer(-1), 1.5, turn='zone')


def platform(shape, room, pick, roll):
    angle = direction(shape)
    c, s = math.cos(angle), math.sin(angle)
    middle = shape.centroid
    ring = shapely.get_coordinates(shapely.minimum_rotated_rectangle(shape))
    long_ = max(math.dist(ring[0], ring[1]), math.dist(ring[1], ring[2]))
    wide = min(math.dist(ring[0], ring[1]), math.dist(ring[1], ring[2]))
    s0 = -long_ / 2 + 6
    turn = 0
    while s0 < long_ / 2 - 5:
        words = ('platform_shelter' if wide > 2.6 else 'platform_bench', 'platform_bench', 'ticket_machine', 'litter_bin', 'info_pillar', 'platform_bench', 'vending')[turn % 7]
        room.put(pick(words), middle.x + c * s0, middle.y + s * s0, angle, HOUSE | ROAD | THING, 0.2)
        s0 += 7 + roll.random() * 3
        turn += 1


def street_things(pack, G, room, noise, points, nudge, pick, strew):
    """What stands along streets: lamps, signs, bins, stops."""
    edges = G['edges']
    solid = HOUSE | ROAD | THING | RAIL | WATER
    bus = [G['points']['bus_stop'][i] for i in pack.near(G['point_trees']['bus_stop'])] if 'bus_stop' in G['points'] else []
    chosen = [index for index in pack.near_edges if edges[index]['level'] == 0 and edges[index]['rank'] >= 1]
    tree = shapely.STRtree([edges[index]['line'] for index in chosen]) if chosen else None

    def beside(x, y):
        """Direction of the nearest street, turned so that its kerb lies behind."""
        if tree is None:
            return None
        k = tree.query_nearest(shapely.Point(x, y), max_distance=30, all_matches=False)
        if len(k) == 0:
            return None
        edge = edges[chosen[k[0]]]
        line = edge['line']
        s = line.project(shapely.Point(x, y))
        p, q = line.interpolate(max(s - 1, 0)), line.interpolate(min(s + 1, line.length))
        d = math.dist(p.coords[0], q.coords[0]) or 1
        fx, fy = (q.x - p.x) / d, (q.y - p.y) / d
        side = 1 if (x - p.x) * -fy + (y - p.y) * fx > 0 else -1
        return edge, p, fx, fy, side

    for x, y in points('street_lamp'):
        nudge(['lamp'], x, y, 0, solid, 1.5)
    lamps = shapely.STRtree(shapely.points(points('street_lamp'))) if points('street_lamp') else None
    for x, y in bus:
        found = beside(x, y)
        if not found:
            continue
        edge, p, fx, fy, side = found
        angle = math.atan2(fy, fx)
        for away in (edge['half'] + 1.6, edge['half'] + 2.4, edge['half'] + 1.2):
            if room.put(pick('bus_shelter'), p.x - fy * side * away, p.y + fx * side * away, angle + (math.pi if side > 0 else 0), solid, 0.2):
                break
    for name, words in (('bench', 'bench_wood bench_green bench_red bench_blue bench_stone bench_white bench_black bench_long bench_double'),
                        ('waste_basket', 'litter_bin litter_bin_round litter_bin_square bin bin_round'), ('vending_machine', 'vending parcel_lockers'), ('atm', 'vending_white'),
                        ('post_box', 'post_box post_box_square parcel_lockers'), ('street_cabinet', 'power_cabinet traffic_cabinet'), ('charging_station', 'charging_station parking_meter'),
                        ('bicycle_parking', 'bike_rack bike_rack bicycle scooter_electric scooter'), ('recycling', 'bottle_bank bottle_bank_igloo clothes_bank dumpster'),
                        ('information', 'info_pillar advert_board advert_column'), ('artwork', 'sculpture_rings sundial_plaza wind_chime_tree angel_statue obelisk'), ('toilets', 'toilet_cabin'),
                        ('subway_station', 'subway_stairs elevator_glass'), ('drinking_water', 'drinking_fountain'), ('fountain', 'fountain fountain_square'), ('transformer', 'transformer'),
                        ('mobile_phone_tower', 'cell_tower antenna_mast'), ('bollard', 'bollard -bollard_mooring -bollard_chain'), ('block', 'concrete_block planter_stone'), ('stone', 'rock_mossy rocks_group'),
                        ('waste_disposal', 'dumpster rubbish_bags skip'), ('bicycle_rental', 'bike_rack rickshaw'), ('motorcycle_parking', 'motorcycle motorbike_blue scooter'), ('lift_gate', 'gate_boom'),
                        ('telephone', 'phone_booth phone_box'), ('siren', 'antenna_mast'), ('lighting', 'light_tower'), ('silo', 'silo silos_double'), ('storage_tank', 'tank_steel'), ('planter', 'planter')):
        for x, y in points(name):
            found = beside(x, y) if name in ('bench', 'vending_machine', 'post_box', 'bicycle_parking', 'street_cabinet') else None
            angle = math.atan2(found[3], found[2]) if found else None
            nudge(words, x, y, angle, solid if name not in ('lift_gate',) else HOUSE | THING)
    for x, y in points('fire_hydrant'):
        if noise(round(x), round(y)) < 0.12:
            nudge('hydrant', x, y, 0, solid)
    for name in ('manhole', 'sewer', 'drain'):
        for x, y in points(name):
            room.put(pick('manhole_grid manhole_rings manhole_star manhole_studs drain_grate'), x, y, 0, THING, 0, mark=0)

    for x, y, angle in pack.stripes:
        room.put('sign_zebra', x, y, angle + math.pi / 2, solid, 0.1)
    for index in chosen:
        edge = edges[index]
        line, half, length = edge['line'], edge['half'], edge['line'].length
        rank = edge['rank']

        def place(s, right, words, turn=0.0, bad=solid, backwards=False):
            p, q = line.interpolate(max(s - 0.6, 0)), line.interpolate(min(s + 0.6, length))
            d = math.dist(p.coords[0], q.coords[0])
            if d < 0.1:
                return False
            fx, fy = (q.x - p.x) / d, (q.y - p.y) / d
            if backwards:
                fx, fy = -fx, -fy
            return room.put(pick(words), (p.x + q.x) / 2 - fy * right, (p.y + q.y) / 2 + fx * right, math.atan2(fy, fx) + turn, bad, 0.1)
        for end in (0, 1):
            control = edge['control'][end]
            if edge['oneway'] and end == 0:
                if length > 30 and rank < 8 and control and noise(index, 3) < 0.7:
                    place(3 + edge['clear'][0], half + 0.7, ['sign_one_way'])
                    place(length - edge['clear'][1] - 1, -half - 0.7, ['sign_no_entry'], math.pi / 2, backwards=True)
                continue
            s = length - edge['stop'][1] - 0.5 if end == 1 else edge['stop'][0] + 0.5
            sign = {2: 'sign_give_way', 4: 'sign_stop', 3: 'sign_priority_next' if rank < 5 else 'sign_priority_road'}.get(control)
            if sign and length > 18 and not (rank <= 1) and (control != 3 or noise(index, end) < 0.45):
                for away in (0.7, 1.1, 1.6):
                    if place(s, half + away, [sign], math.pi / 2, backwards=end == 0):
                        break
        if length > 60 and noise(index, 9) < 0.3 and rank < 8:
            limit = f"sign_speed_{min(max(int(edge['speed']) // 10 * 10, 10), 90)}"
            place(length * 0.35, half + 0.8, ['sign_zone_30'] if edge['speed'] == 30 and rank <= 2 and noise(index, 4) < 0.5 else [limit], math.pi / 2)
        if rank >= 8 or length < 24:
            if rank >= 8 and noise(index, 2) < 0.03:
                place(length / 2, half + 2, ['sign_road_works', 'sign_bend'], math.pi / 2)
            continue
        # Lamps where nobody mapped any, bins and odds and ends on the pavement.
        if edge['pave'] > 1 or rank == 1:
            s, side = 14.0, 1 if noise(index, 1) < 0.5 else -1
            while s < length - 10:
                p = line.interpolate(s)
                if lamps is None or len(lamps.query(p, predicate='dwithin', distance=28)) == 0:
                    place(s, side * (half + 0.55), ['lamp'])
                side = -side
                s += 27
            for k in range(int(length / 30 + noise(index, 7))):
                s = 8 + (length - 16) * noise(index, k + 20)
                side = 1 if noise(k, index) < 0.5 else -1
                what = noise(index * 3, k)
                room_beside = edge['room'] - half
                if what < 0.38:
                    place(s, side * (half + max(edge['pave'] - 0.5, 0.6)), 'wheelie_bin rubbish_bags bicycle scooter_electric bike_rack')
                elif what < 0.6 and rank <= 3:
                    place(s, side * (half + max(edge['pave'] - 0.4, 0.6)), 'planter flowerbed_strip bench_wood planter_dark planter_square')
                elif what < 0.7:
                    place(s, side * (half + 0.7), 'parking_meter power_cabinet traffic_cabinet hydrant post_box_square litter_bin dog_waste_station')
                elif what < 0.8 and rank >= 3 and room_beside > 4:
                    place(s, side * (half + 1.6), 'advert_column advert_board newspaper_boxes phone_booth kiosk')
                elif what < 0.93:
                    place(s, side * (half + 0.8), 'suitcases pram wheelchair pigeons litter newspapers leaves petals puddle', bad=HOUSE | THING)
            if noise(index, 11) < 0.012 and length > 50:
                # Somebody digs up the street.
                s = length * 0.5
                for k, word in enumerate(('cone', 'barrel_beacon', 'digger_grab', 'heap_sand', 'crash_barrier_red', 'cones_stack', 'pipes_concrete')):
                    place(s + (k - 3) * 3.4, half - 1, word, bad=HOUSE | THING)


def gardens(pack, G, room, strew, roll):
    """Gardens around small houses, yards behind large ones."""
    for index in pack.houses:
        shape = G['houses'][index]
        kind, height, tone, name, chance = G['house'][index]
        area = G['house_area'][index]
        c = shape.centroid
        if area < 45 or not (pack.x <= c.x < pack.x + PACK and pack.y <= c.y < pack.y + PACK) or name in ('garage', 'garages', 'carport', 'roof', 'shed'):
            continue
        ring = shape.buffer(9, quad_segs=2).difference(shape.buffer(1.2, quad_segs=2))
        if area < 260:
            if chance < 0.55:
                fence = shape.buffer(8 + chance * 4, join_style='mitre')
                border(pack, room, ('fence_planks', 'wall_brick pillar_brick', 'fence_picket gate_garden pillar_white', 'wall_capped', 'railing', 'hedge_long wall_hedge_stone')[int(chance * 100) % 6], fence, 0.55)
            strew(GARDEN, ring, 1.7, turn='zone')
            strew(BUSHES, ring, 2.2)
            strew('patch flowerbed_strip flowerbed_round_small wheelie_bin', ring, 1.1, turn='zone')
            if chance < 0.12:
                strew(FRUIT, ring, 1)
            if chance > 0.94:
                strew('caravan camper_van trailer_small boat_trailer car_covered pool_long pool_oval', shape.buffer(14).difference(shape.buffer(2)), 1, turn='zone')
        elif name in ('industrial', 'warehouse', 'commercial', 'retail', 'supermarket'):
            strew(WORKS, ring, area / 700, turn='zone')
        else:
            strew(YARD, ring, 1.6 + area / 900, turn='zone')
            strew(BUSHES, ring, 1.5)
            strew('swing_set slide seesaw table_tennis bench_wood bike_rack flowerbed_round', shape.buffer(16).difference(shape.buffer(3)), 0.9, turn='zone')


def rooftops(pack, G, room, noise, roll):
    """Machines, panels and chimneys, in line with the walls below them."""
    from bake import CANOPY, CHURCH, FLAT_ROOF, GREEN, INDUSTRY, PITCHED
    for index in pack.houses:
        kind, height, tone, name, chance = G['house'][index]
        shape = G['houses'][index]
        area = G['house_area'][index]
        c = shape.centroid
        if area < 60 or kind not in (FLAT_ROOF, GREEN, INDUSTRY, PITCHED) or not (pack.x <= c.x < pack.x + PACK and pack.y <= c.y < pack.y + PACK):
            continue
        ring = shapely.get_coordinates(shape)
        steps = np.diff(ring, axis=0)
        longest = steps[np.argmax(np.hypot(steps[:, 0], steps[:, 1]))]
        angle = math.atan2(longest[1], longest[0])
        if kind == PITCHED:
            inner = shape.buffer(-1.7)
            if inner.is_empty:
                continue
            for _ in range(1 + int(area / 160)):
                p = shapely.get_coordinates(inner.representative_point())[0] if roll.random() < 0.2 else random_point(inner, roll)
                if p is not None:
                    room.put(roll.choice(kinds('chimney_brick chimney_white chimney_grey skylight_dome satellite_dish solar_2x1 solar_3x1 solar_panel skylight_gable_small')), p[0], p[1], angle, 0, 0, True, HOUSE, 0)
            continue
        inner = shape.buffer(-2.2)
        if inner.is_empty:
            continue
        taken = []
        for _ in range(min(2 + int(area / (90 if kind != INDUSTRY else 260)), 60)):
            p = random_point(inner, roll)
            if p is None:
                continue
            what = kinds(ROOF_TERRACE) if name in ('hotel', 'apartments') and roll.random() < 0.3 else kinds(ROOF_BIG)
            word = roll.choice(what)
            reach = max(SIZE[word]) / 2 + 0.5
            if any(math.dist(p, other) < reach + far for *other, far in taken) or not inner.contains(shapely.Point(p).buffer(reach * 0.8, quad_segs=2)):
                continue
            taken.append((p[0], p[1], reach))
            room.put(word, p[0], p[1], angle, 0, 0, True, 0, 0)
        if area > 1800 and chance > 0.93 and name in ('hospital', 'office', 'hotel', None):
            p = shapely.get_coordinates(inner.representative_point())[0]
            if not any(math.dist(p, other) < 9 + far for *other, far in taken):
                room.put(roll.choice(kinds('helipad cell_tower')), p[0], p[1], angle, 0, 0, True, 0, 0)


def random_point(shape, roll):
    x0, y0, x1, y1 = shape.bounds
    for _ in range(6):
        x, y = roll.uniform(x0, x1), roll.uniform(y0, y1)
        if shapely.contains_xy(shape, x, y):
            return x, y
    return None


# Kinds that hardly any zone asks for, and where one of them may stand now and then.
SELDOM = [('bench_yellow bench_orange bench_teal bench_purple bench_grey bench_brown chess_giant giant_draughts tree_juniper_small_snow', 'park garden cemetery', 'any'),
          ('ice_rink chess_giant giant_draughts', 'plaza pedestrian', 'zone'), ('water_wheel', 'park meadow farmland', 'any'),
          ('racing_car track_lanes', 'stadium recreation_ground industrial retail', 'zone'), ('motorbike_blue manhole_open drain_long bollard_chain', 'retail industrial commercial school', 'zone')]


def seldom(pack, zones, strew, roll):
    for words, names, turn in SELDOM:
        for kind in kinds(words):
            if roll.random() > 0.35:
                continue
            fitting = [part for name in names.split(' ') for shape in zones.get(name, []) for part in shapely.get_parts(shape) if part.geom_type == 'Polygon' and part.area > SIZE[kind][0] * SIZE[kind][1] * 6]
            if fitting:
                strew([kind], roll.choice(fitting).buffer(-0.5), 1, turn=turn)


def trains(pack, G, room, noise, roll):
    """Trains on the wide yards, where nobody has to cross."""
    yards = [shape.buffer(0) for shape in pack.zones.get('railway', [])]
    if not yards:
        return
    ground = shapely.union_all(yards, grid_size=0.01).buffer(-3)
    if ground.is_empty:
        return
    crossing = pack.carriage.buffer(6)
    people = kinds('wagon_passenger')
    engines = kinds('wagon_loco wagon_eloco')
    freight = kinds('wagon -wagon_passenger -wagon_loco -wagon_eloco')
    for index in pack.near(G['rails_tree']):
        rail = G['rails'][index]
        if rail['level'] != 0:
            continue
        for part in shapely.get_parts(rail['line'].intersection(ground).difference(crossing)):
            if part.geom_type != 'LineString' or part.length < 60 or noise(index, 2) > 0.45:
                continue
            passenger = noise(index, 6) < 0.4
            livery = roll.choice(people)
            s = 8 + 30 * noise(index, 4)
            count = 0
            while s < part.length - 10 and count < 14:
                name = engines[int(noise(index, 8) * len(engines))] if count == 0 else livery if passenger else roll.choice(freight)
                long_ = SIZE[name][0]
                p, q = part.interpolate(s), part.interpolate(s + long_)
                d = math.dist(p.coords[0], q.coords[0])
                if d < long_ * 0.99:
                    s += 5
                    continue
                x, y = (p.x + q.x) / 2, (p.y + q.y) / 2
                if not room.put(name, x, y, math.atan2(q.y - p.y, q.x - p.x), HOUSE | ROAD | THING, 0):
                    break
                s += long_ + 0.5
                count += 1
