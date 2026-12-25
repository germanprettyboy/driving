"""Scenes put together by hand: what stands together in a street café, on a square, in a park, in a yard. `furnish.py` looks for places where they fit.

Every scene is drawn around its own middle in metres, x to the right and y down. `wall` scenes lean with their upper side against a wall or an edge,
`middle` scenes belong into the centre of an open space, `free` ones stand anywhere in line with it. `python3 gallery.py` draws all of them."""
from plan import SIZE, kinds

SCENES = {}

SHADY = 'tree_linden_a tree_plane tree_maple_a tree_hornbeam_medium tree_ash_medium tree_elm_medium tree_sycamore_medium tree_chestnut'
SLIM = 'tree_young_a tree_young_b tree_street tree_hornbeam_small tree_ash_small tree_rowan_small tree_ginkgo_small tree_whitebeam_small'
BLOOM = 'tree_cherry_white_small tree_cherry_dark_small tree_hawthorn_small tree_crape_myrtle_small tree_peach_small tree_laburnum_small tree_magnolia'
FRUITS = 'tree_apple tree_plum tree_pear_small tree_cherry tree_walnut'
BENCH = 'bench_wood bench_green bench_black bench_brown bench_grey'
GAY_BENCH = 'bench_red bench_blue bench_yellow bench_orange bench_teal bench_purple bench_white'
LONG_BENCH = 'bench_long'
POTTED = 'planter_dark planter_square planter_round planter_brick'
STONE_POT = 'planter_stone planter_round'
TROUGH = 'planter_wood planter_long'
HORSE = 'horse -horse_trailer -horse_carriage'
BASKET = 'litter_bin_round litter_bin_square bin_round'
FLOWERS = 'bush_hydrangea_blue bush_hydrangea_pink bush_lavender bush_roses_red bush_roses_white bush_azalea_small bush_weigela_small bush_hibiscus_small'
GREENS = 'bush_green bush_light bush_small bush_holly_small bush_elder_small bush_jasmine_small bush_blueberry_small bush_firethorn_small'
FRUIT_CRATES = 'crate_apples crate_green_apples crate_oranges crate_lemons crate_plums crate_pears crate_peaches crate_limes crate_coconuts crate_melons crate_cherries crate_avocados'
ROOT_CRATES = 'crate_aubergines crate_potatoes crate_tomatoes crate_peppers crate_carrots crate_cabbages crate_onions crate_beetroot crate_mushrooms'
FOOD_STALL = 'stall_fruit stall_vegetables stall_bread stall_cheese stall_fish stall_spices stall_berries stall_olives stall_nuts stall_eggs stall_honey stall_jam stall_meat stall_cakes'
CRAFT_STALL = 'stall_clothes stall_books stall_pottery stall_postcards stall_records stall_toys stall_hats stall_rugs stall_shoes stall_flowers stall_plants'
VEG_BED = ('bed_salad bed_carrots bed_tomatoes bed_herbs bed_strawberries bed_peppers bed_aubergines bed_pumpkins bed_beans bed_radishes bed_chillies bed_cucumbers bed_beetroot bed_courgettes')


def scene(name, title, group, where, stand='free', on='grass', often=1.0, most=999):
    """`where` names the zones that ask for it, see `USES` in furnish.py; `on` is the ground it is shown on, `often` how likely it is against others, `most` how many a part of the city of 2 x 2 km may get."""
    def keep(build):
        if name in SCENES:
            raise ValueError(f'Two scenes are called {name}')
        SCENES[name] = dict(name=name, title=title, group=group, where=where.split(' '), stand=stand, on=on, often=often, most=most, build=build)
        return build
    return keep


def line(p, names, step, x=0.0, y=0.0, turn=0.0, down=False, over=False):
    """One of each, side by side."""
    names = names.split(' ')
    for i, name in enumerate(names):
        at = (i - (len(names) - 1) / 2) * step
        p.one([name], x if down else x + at, y + at if down else y, turn, over)
    return p


# ---------------------------------------------------------------- cafés and food

@scene('cafe_terrace', 'Café terrace', 'Cafés and food', 'front plaza', 'wall', 'paving', 3)
def _(p):
    c = p.colour('cafe_round_{}', 'parasol_{}_small')
    p.row([f'cafe_round_{c}'], 4, 3.1).row([f'parasol_{c}_small'], 4, 3.1, over=True)
    p.pair('planter_boxwood', 6.9)


@scene('bistro_row', 'Bistro row along the wall', 'Cafés and food', 'front', 'wall', 'pavement', 3)
def _(p):
    p.row('cafe_two cafe_set_bistro', 4, 3.6).row(['planter_boxwood'], 5, 3.6)


@scene('cafe_square', 'Café under square parasols', 'Cafés and food', 'plaza', 'free', 'setts', 2)
def _(p):
    c = p.colour('parasol_square_{}', 'cafe_round_{}')
    p.grid([f'cafe_round_{c}'], 3, 2, 3.7, 3.7).grid([f'parasol_square_{c}'], 3, 2, 3.7, 3.7, over=True)
    p.row(TROUGH, 4, 3.2, y=4.1).pair('planter_boxwood', 6.4, -1.85).pair('planter_boxwood', 6.4, 1.85)


@scene('restaurant_deck', 'Restaurant on a wooden deck', 'Cafés and food', 'front plaza', 'wall', 'paving', 2)
def _(p):
    deck = p.pick('deck_brown_large deck_grey_large deck_light_large')
    p.pair([deck], 3.5).row('dining', 2, 6.2, y=-0.4)
    p.row(TROUGH, 4, 3.5, y=3.4).pair('planter_palm', 7.7, -1.6).pair('planter_palm', 7.7, 1.6)


@scene('trattoria', 'Trattoria with pizza oven', 'Cafés and food', 'front', 'wall', 'setts')
def _(p):
    p.one('pizza_oven', -5.6, -0.2).one('firewood_stack', -6.0, 2.0).row('restaurant_table', 3, 3.9, x=1.6)
    p.row('=tree_olive', 2, 10.4, x=1.8, y=2.4).row('planter_wood', 3, 3.3, x=1.6, y=2.4)


@scene('tapas_bar', 'Wine barrels in front of a bar', 'Cafés and food', 'front', 'wall', 'setts', 2)
def _(p):
    c = p.colour('parasol_{}_plain')
    p.row('barrel_table', 3, 2.9, y=-0.7).row('barrel_table', 2, 2.9, y=1.2).pair([f'parasol_{c}_plain'], 1.45, 0.2, over=True)
    p.pair('planter_dark', 4.9, 0.4)


@scene('beer_garden', 'Beer garden under chestnuts', 'Cafés and food', 'plaza park', 'free', 'gravel', 2)
def _(p):
    p.grid('beer_table', 4, 3, 4.1, 3.6).grid('=tree_chestnut', 3, 2, 8.2, 7.2, y=0)
    p.one('beach_bar', 11.4, 0, 90).row('barrel_table', 3, 2.2, x=8.4, y=0, down=True).one('dumpster', 14.3, 4.2, 90)


@scene('ice_cream_corner', 'Ice cream parlour', 'Cafés and food', 'front plaza', 'wall', 'paving', 2)
def _(p):
    c = p.colour('cafe_two_{}', 'parasol_{}_small')
    p.one('gelato_cart', -4.6, -0.3).one('advert_board', -4.8, 1.9).row([f'cafe_two_{c}'], 3, 3.0, x=0.9, y=-0.6)
    p.row([f'parasol_{c}_small'], 3, 3.0, x=0.9, y=-0.6, over=True).row(TROUGH, 2, 3.4, x=1.8, y=1.9).one(BASKET, -2.4, 1.6)


@scene('coffee_kiosk', 'Coffee kiosk with standing tables', 'Cafés and food', 'plaza', 'free', 'paving', 2)
def _(p):
    p.one('kiosk', 0, -2.1).ring('standing_table', 3, 3.6, 0, -1.6, 40, until=100, same=True)
    p.one('advert_board', -4.4, -0.6, 90).one(BASKET, 3.0, -0.7).pair('planter_round', 3.3, -3.0)


@scene('hotdog_corner', 'Sausage stand', 'Cafés and food', 'plaza front', 'free', 'pavement')
def _(p):
    c = p.colour('parasol_{}_plain')
    p.one('hotdog_cart', 0, -1.3).row('standing_table', 3, 1.9, y=1.0).one([f'parasol_{c}_plain'], 0, 1.0, over=True).one(BASKET, 2.4, -1.2).one('cooler', -2.2, -1.3)


@scene('food_truck_stop', 'Food truck with tables', 'Cafés and food', 'plaza retail campus', 'free', 'asphalt')
def _(p):
    p.one('food_truck', 0, -3.0).one('generator', -5.3, -3.2).row('beer_table', 3, 3.6, y=1.1).one('dumpster', 5.2, -3.2).one('advert_board', 6.4, 0.6, 90)


@scene('food_truck_yard', 'Food trucks around a courtyard', 'Cafés and food', 'event', 'middle', 'asphalt')
def _(p):
    p.one('food_truck', 0, -7.6).one('food_truck', -8.4, 0, -90).one('food_truck', 8.4, 0, 90).grid('beer_table', 3, 2, 3.7, 3.4, y=-0.4)
    p.row('standing_table', 4, 2.8, y=4.4).pair(BASKET, 5.4, -4.6).pair('=tree_plane', 5.6, 5.8)


@scene('breakfast_corner', 'Bakery with breakfast tables', 'Cafés and food', 'front', 'wall', 'pavement', 2)
def _(p):
    p.row('cafe_set_square', 3, 2.0, x=-1.2).one('newspaper_boxes', 3.6, -0.6).one('planter_square', -4.4, 0).one('bicycle', 3.5, 0.9)


@scene('hotel_entrance', 'Hotel entrance', 'Cafés and food', 'front', 'wall', 'paving', 0.7)
def _(p):
    c = p.pick('rug')
    p.one([c], 0, 0, 90).pair('topiary_spiral', 1.9, -1.2).pair('topiary_cone', 1.9, 1.2).pair('planter_long', 4.4, -0.9).pair('bench_white', 4.4, 0.7)


@scene('garden_restaurant', 'Restaurant garden behind hedges', 'Cafés and food', 'plaza park', 'free', 'gravel')
def _(p):
    c = p.colour('parasol_square_{}', 'dining_{}')
    p.grid([f'dining_{c}'], 2, 2, 5.4, 4.4).grid([f'parasol_square_{c}'], 2, 2, 5.4, 4.4, over=True)
    p.row('=hedge_long', 3, 4.0, y=-4.9).row('=hedge_long', 3, 4.0, x=-6.5, down=True, turn=90).row('=hedge_long', 3, 4.0, x=6.5, down=True, turn=90)
    p.one('=arch_roses', 0, 5.2).pair('topiary_ball', 4.6, 5.2)


# ---------------------------------------------------------------- squares

@scene('round_fountain', 'Fountain with a ring of benches', 'Squares', 'plaza park', 'middle', 'setts', 2)
def _(p):
    p.one('=fountain', 0, 0).ring(BENCH, 6, 6.0).ring(STONE_POT, 6, 6.0, start=30).corners(BASKET, 6.4, 6.4)


@scene('long_fountain', 'Water basin between boxwood', 'Squares', 'plaza', 'middle', 'paving')
def _(p):
    p.one('fountain_square', 0, 0).pair(LONG_BENCH, 0, 4.0, across=True).pair(LONG_BENCH, 4.8, 0, 90).corners('planter_boxwood', 4.6, 3.9)


@scene('rider_monument', 'Rider on a pedestal', 'Squares', 'plaza', 'middle', 'setts')
def _(p):
    bed = p.pick('flowerbed_strip -flowerbed_strip_red_white_v -flowerbed_strip_blue_white_v -flowerbed_strip_purple_yellow_v -flowerbed_strip_pink_v -flowerbed_strip_orange_v -flowerbed_strip_white_v -flowerbed_strip_mixed_v -flowerbed_strip_sunset_v')
    p.one('monument_rider', 0, 0).pair([bed], 0, 3.0, across=True).pair([bed], 4.4, 0, 90).pair('bollard_chain', 0, 4.6, across=True).pair(BENCH, 6.4, 0, 90).corners('=bollard', 4.4, 4.6)


@scene('obelisk_star', 'Obelisk between four flower beds', 'Squares', 'plaza park', 'middle', 'gravel')
def _(p):
    bed = p.pick('flowerbed_round_small')
    p.one('obelisk', 0, 0).corners([bed], 3.6, 3.6).ring('bench_stone', 4, 4.6).ring('topiary_cone', 4, 7.0, start=45)


@scene('sundial_circle', 'Large sundial with stone seats', 'Squares', 'plaza park campus', 'middle', 'paving')
def _(p):
    p.one('sundial_plaza', 0, 0).ring('bench_stone', 8, 4.6, start=22.5).ring(STONE_POT, 4, 6.4)


@scene('sculpture_court', 'Sculpture on a round pavement', 'Squares', 'plaza campus', 'middle', 'paving')
def _(p):
    p.one('path_round', 0, 0).one('sculpture_rings', 0, 0).ring('bench_grey bench_white bench_black', 3, 4.3, start=90).one('info_pillar', 3.4, -3.4).ring(SLIM, 3, 5.6, start=30)


@scene('wind_chimes', 'Wind chime tree', 'Squares', 'plaza park', 'middle', 'grass', 0.6)
def _(p):
    p.one('wind_chime_tree', 0, 0).ring('stepping_stones', 6, 4.8).ring('bush_lavender', 6, 3.0, start=30)


@scene('mosaic_place', 'Mosaic in the pavement', 'Squares', 'plaza', 'middle', 'paving', 2)
def _(p):
    p.one([p.pick([k for k in kinds('mosaic') if k.endswith('large')])], 0, 0).ring(LONG_BENCH, 4, 4.6).corners('planter_stone', 3.9, 3.9)


@scene('small_mosaics', 'Row of small mosaics between trees', 'Squares', 'plaza', 'free', 'paving', 0.7)
def _(p):
    p.row([k for k in kinds('mosaic') if k.endswith('small')], 4, 5.0, same=False).row(SLIM, 5, 5.0).row(BENCH, 4, 5.0, y=2.6, turn=180)


@scene('tree_benches', 'Trees with round benches', 'Squares', 'plaza campus', 'free', 'setts', 3)
def _(p):
    p.row('bench_round', 3, 8.0).row(SHADY, 3, 8.0).row(BASKET, 2, 8.0)


@scene('lime_avenue', 'Avenue with benches', 'Squares', 'plaza park', 'free', 'gravel', 2)
def _(p):
    tree, bench = p.pick(SHADY), p.pick(BENCH)
    for side, turn in ((-1, 0), (1, 180)):
        p.row([tree], 4, 7.0, y=3.0 * side).row([bench], 3, 7.0, y=3.2 * side, turn=turn)


@scene('chess_corner', 'Chess tables in the shade', 'Squares', 'plaza park campus', 'free', 'paving', 1.5)
def _(p):
    p.row('chess_table', 3, 4.0, y=0.4).pair(SHADY, 2.0, -2.0).row(BENCH, 3, 4.0, y=-2.2).one(BASKET, 6.6, -2.0)


@scene('giant_chess', 'Giant chess', 'Squares', 'plaza park campus', 'free', 'grass', 0.8)
def _(p):
    p.one('chess_giant', 0, 0).pair(LONG_BENCH, 0, 5.0, across=True).pair(BENCH, 5.0, 0, 90).corners('hedge_cube', 5.2, 5.2)


@scene('giant_draughts_game', 'Giant draughts', 'Squares', 'plaza park school', 'free', 'paving', 0.7)
def _(p):
    p.one('giant_draughts', 0, 0).pair(GAY_BENCH, 0, 4.2, across=True).pair('planter_square', 4.2, 2.0).pair('planter_square', 4.2, -2.0)


@scene('boules', 'Boules under plane trees', 'Squares', 'plaza park', 'free', 'gravel')
def _(p):
    p.one('boules_court', 0, 0).row(BENCH, 3, 4.4, y=3.0, turn=180).row('=tree_plane', 4, 4.4, y=-3.4).one('cafe_round', 8.6, 0.6).one(BASKET, 8.2, 3.0)


@scene('pocket_garden', 'Planters and seats in a zigzag', 'Squares', 'plaza', 'free', 'concrete', 2)
def _(p):
    pot = p.pick('planter_wood')
    p.row([pot], 3, 5.2, y=-1.5).row(GAY_BENCH, 3, 5.2, y=-0.3).row([pot], 2, 5.2, y=1.5).row(GAY_BENCH, 2, 5.2, y=0.3).pair(SLIM, 7.4, 1.3).pair('planter_square', 7.4, -1.4)


@scene('info_point', 'Information point', 'Squares', 'plaza station park', 'free', 'pavement')
def _(p):
    p.one('advert_board', 0, -1.2).one('info_pillar', -2.4, -1.2).one('info_pillar', 2.4, -1.2).one(BENCH, 0, 1.2).one(BASKET, 1.8, 1.2)


@scene('phone_and_post', 'Post box, telephone and parcel lockers', 'Squares', 'front station retail', 'wall', 'pavement')
def _(p):
    p.one('parcel_lockers', -2.6, 0).one('post_box post_box_square', 1.3, 0).one('phone_booth phone_box', 3.0, 0).one('vending_white vending_yellow', 4.7, 0)


@scene('news_kiosk', 'Newsagent', 'Squares', 'plaza station', 'free', 'pavement', 1.5)
def _(p):
    p.one('kiosk', 0, -0.6).one('newspaper_boxes', -3.6, 0.6).one('=post_box_red', 3.0, 0.9).one('advert_column', 4.2, -1.0).one(BASKET, -2.4, 2.0).one('bicycle', 2.6, 2.6)


@scene('flower_seller', 'Flower seller', 'Squares', 'plaza front station', 'free', 'paving')
def _(p):
    p.one('flower_kiosk', 0, -1.0).pair('pots', 3.3, -1.6, 0).pair('planter_round', 2.7, 0.5).row('pots', 2, 2.7, y=1.9, same=False).one('wheelbarrow', -4.9, 0.4, 20)


@scene('underground_exit', 'Stairs to the underground', 'Squares', 'station', 'free', 'pavement', 2)
def _(p):
    p.one('subway_stairs', 0, 0).one('elevator_glass', 4.2, -1.2).one('info_pillar', 2.6, 2.4).one('ticket_machine', -2.7, -1.6, 90).one('bike_rack', -4.8, 0.4).one(BASKET, 2.4, -2.6)


@scene('bike_station', 'Bicycle stands', 'Squares', 'plaza campus station retail', 'free', 'pavement', 2)
def _(p):
    p.row('=bike_rack', 3, 3.2, x=-1.0).one('bike_rack_empty', 4.6, 0).one('info_pillar', 6.0, -1.6).one(BASKET, 6.0, 1.6)


@scene('scooter_station', 'Hire scooters in a row', 'Squares', 'plaza station campus', 'free', 'pavement')
def _(p):
    p.row('=scooter_electric', 5, 1.0, turn=90).one('charging_station', 3.4, -0.4).pair('bollard_steel', 4.2, 1.0).pair('bollard_steel', 4.2, -1.2)


@scene('street_musician', 'Street musician', 'Squares', 'plaza', 'free', 'setts', 0.8)
def _(p):
    p.one('piano', 0, -1.8).one('guitar_case_open', 0, 0.8).one('speakers', 2.4, -1.6).ring(BENCH, 3, 4.6, 0, -0.6, 45, until=90).one('pigeons', -3.4, 0.2)


@scene('drinking_place', 'Drinking fountain and pigeons', 'Squares', 'plaza park', 'free', 'setts')
def _(p):
    p.one('drinking_fountain', 0, 0).pair(BENCH, 2.7, 0, 90).one('pigeons', 0.3, 2.0).one(BASKET, 2.7, -1.8).one(SHADY, 0, -2.2)


@scene('book_nook', 'Public bookcase', 'Squares', 'plaza park campus', 'free', 'paving')
def _(p):
    p.one('book_exchange', 0, -1.4).pair(BENCH, 2.3, 0.2, 35).pair('planter_dark', 1.8, -1.6).one(SLIM, 0, 1.6)


@scene('open_air_stage', 'Open-air stage with benches', 'Squares', 'event', 'middle', 'paving', 0.7)
def _(p):
    p.one('stage_small', 0, -6.4).grid(LONG_BENCH, 3, 4, 4.0, 1.7, y=1.6, turn=180).one('mixing_desk', 0, 6.4).pair('speakers', 6.0, -5.6).pair(SHADY, 8.6, 2.0)


# ---------------------------------------------------------------- markets

@scene('market_lane', 'Market lane', 'Markets', 'market plaza', 'free', 'setts', 2)
def _(p):
    p.row(FOOD_STALL, 3, 6.2, y=-3.6, same=False).row(FOOD_STALL, 3, 6.2, y=3.6, turn=180, same=False)
    p.pair(FRUIT_CRATES, 3.1, -3.6, same=False).pair(ROOT_CRATES, 3.1, 3.6, same=False).pair('crate', 0, 6.2, across=True)


@scene('greengrocer', 'Greengrocer', 'Markets', 'market front', 'wall', 'pavement', 2)
def _(p):
    left, right = p.roll.sample(['fruit_display', '=vegetable_display', 'vegetable_display_green'], 2)
    p.one(left, -3.1, 0).one(right, 3.1, 0)
    p.row(FRUIT_CRATES, 3, 1.6, x=-3.1, y=2.2, same=False).row(ROOT_CRATES, 3, 1.6, x=3.1, y=2.2, same=False).pair(POTTED, 6.9, -0.4)


@scene('fruit_stand', 'Fruit and vegetable stand', 'Markets', 'market fair flea', 'free', 'setts', 1.5)
def _(p):
    p.one('fruit_display', -3.2, -1.5).one('=vegetable_display', 3.2, -1.5).one('=stall_fruit', -3.2, 3.0, 180).one('stall_vegetables', 3.2, 3.0, 180)


@scene('market_ring', 'Stalls around a tree', 'Markets', 'market', 'middle', 'setts')
def _(p):
    p.ring(FOOD_STALL + ' ' + CRAFT_STALL, 6, 8.0, same=False, face='in').one('bench_round', 0, 0).one(SHADY, 0, 0).ring(BASKET, 3, 4.4, start=30)


@scene('fishmonger', 'Fish stall', 'Markets', 'market', 'free', 'setts')
def _(p):
    p.one('stall_fish', 0, 0).pair('crate_fish', 3.0, 0.7, 90).one('barrel', 3.0, -1.2).one('cooler', -3.0, -1.0).one('puddle_little', 0.6, 2.4)


@scene('flea_market', 'Flea market', 'Markets', 'flea event', 'free', 'asphalt', 1.5)
def _(p):
    # Two rows of sellers face each other across an aisle.
    line(p, 'flea_china flea_records flea_lamps', 5.6, y=-3.0).pair('clothes_rail', 9.4, -3.0, 90)
    line(p, 'flea_toys flea_books flea_boxes', 5.6, y=2.6)
    p.one('armchair', -9.0, 2.4, 180).one('wardrobe', 8.8, 2.6, 180)


@scene('flea_blankets', 'Sellers with blankets', 'Markets', 'flea market event', 'free', 'asphalt')
def _(p):
    p.one('flea_pictures', -5.6, 0).one('flea_instruments', 0, 0).one('clothes_rail', 5.4, -0.6).one('flea_boxes', 5.4, 1.8).row('suitcases', 2, 5.6, x=-2.8, y=2.4)


@scene('book_market', 'Book stalls', 'Markets', 'market event plaza', 'free', 'paving', 0.6)
def _(p):
    p.row('stall_books stall_postcards stall_records', 3, 5.2, y=-1.6, same=False).pair('armchair', 1.7, 2.1, 0).one('rug', 0, 2.2).one('shelf', 4.6, 2.2, 90)


@scene('farmers_market', 'Farmer with a van', 'Markets', 'market', 'free', 'asphalt')
def _(p):
    p.one('van', -1.0, -3.6).one('stall_vegetables', -3.2, 0).one('stall_eggs stall_honey stall_jam', 1.8, 0).row(ROOT_CRATES, 3, 1.8, x=5.6, y=0, down=True, same=False).one('pallet_crates', 4.4, -3.2)


@scene('plant_market', 'Plant sale', 'Markets', 'market retail nursery', 'free', 'paving')
def _(p):
    p.one('stall_plants', -3.0, -1.6).one('stall_flowers', 3.0, -1.6).row('pots', 4, 2.8, y=1.2, same=False).row('planter_palm', 5, 2.4, y=2.9).pair(SLIM, 6.2, -1.2)


@scene('craft_market', 'Craft market', 'Markets', 'market event', 'free', 'setts')
def _(p):
    p.row(CRAFT_STALL, 4, 5.0, y=-2.6, same=False).row(BENCH, 3, 5.0, y=1.6, turn=180).pair('advert_board', 9.0, 1.2, 90)


@scene('christmas_village', 'Christmas market', 'Markets', 'christmas', 'middle', 'setts', 2)
def _(p):
    p.row('xmas_stall', 3, 5.6, y=-6.2, same=False).row('xmas_stall', 3, 5.6, y=6.2, turn=180, same=False).one('tree_christmas', 0, 0).ring('present_large present_small', 6, 2.6, same=False)
    p.pair('standing_table', 4.4, -1.6).pair('standing_table', 4.4, 1.6).pair('standing_table', 6.6, 0)


@scene('mulled_wine', 'Mulled wine corner', 'Markets', 'christmas', 'free', 'setts', 2)
def _(p):
    p.one('=xmas_stall_gluhwein', 0, -2.4).row('barrel_table', 3, 2.4, y=1.2).pair('tree_christmas', 3.9, -2.4).one('drum_fire', 0, 3.0).one(BASKET, 4.4, 0.6)


@scene('christmas_tree', 'Christmas tree with presents', 'Markets', 'christmas plaza front', 'middle', 'paving', 0.3)
def _(p):
    p.one('tree_christmas', 0, 0).ring('present_large', 5, 2.5, same=False).ring('present_small', 5, 2.4, start=36, same=False).ring(BENCH, 4, 4.6, start=45).one('advent_wreath', 0, 5.4)


@scene('ice_rink_place', 'Ice rink', 'Markets', 'winter christmas', 'middle', 'paving')
def _(p):
    p.one('ice_rink', 0, 0).row(BENCH, 4, 2.8, y=4.4, turn=180).row('xmas_stall', 2, 5.4, y=-6.0).pair('tree_christmas', 6.6, 0).pair('presents', 7.0, 4.0).one('grit_box', 7.2, -3.6)


@scene('snow_play', 'Children in the snow', 'Markets', 'winter', 'free', 'grass')
def _(p):
    p.one('snow_patch', 0, 0).one('snow_patch', 3.8, 1.8).one('igloo', -4.2, -0.4).row('snowman', 2, 2.4, x=1.4, y=-1.4, same=False).one('sledge', 3.6, 0.8, 25).one('sledge', 2.4, 2.8, -30).one('bush_snowy', 5.6, -1.6)


# ---------------------------------------------------------------- parks

@scene('picnic_lawn', 'Picnic on the lawn', 'Parks', 'park beach', 'free', 'grass', 2)
def _(p):
    p.one('picnic_blanket', -2.6, 0.4, 8).one('blanket', 2.2, -0.8, -12).one('cooler', -0.6, 1.8, 15).one('beach_ball', 0.4, 0.2).one('guitar_case_open', 4.6, 0.2, 40).one(SHADY, -1.6, -3.0)


@scene('picnic_tables', 'Picnic place', 'Parks', 'park camp', 'free', 'grass', 2)
def _(p):
    p.grid('picnic_table', 2, 2, 4.6, 4.2).one(SHADY, 0, 0).one(BASKET, 4.6, 0).one('grill_kettle', -4.6, 0)


@scene('barbecue', 'Barbecue place', 'Parks', 'park camp', 'free', 'grass')
def _(p):
    p.one('gravel_bed', 0, 0).row('grill_kettle', 2, 2.2).pair('picnic_table', 5.2).one('firewood_stack', 0, -3.0).one('cooler', 2.8, 2.6, 10).pair(BASKET, 3.0, -2.6)


@scene('rose_garden', 'Rose garden', 'Parks', 'park cemetery', 'middle', 'grass')
def _(p):
    p.one('path_round', 0, 0).one('=sundial', 0, 0).corners('patch_roses_large', 3.4, 2.6).ring('bush_roses_red bush_roses_white', 8, 6.4, start=22.5).pair('=arch_roses', 0, 7.2, across=True).pair('bench_white', 5.6, 0, 90)


@scene('parterre', 'Formal garden', 'Parks', 'park', 'middle', 'gravel')
def _(p):
    bed = p.pick('flowerbed_square')
    p.one('fountain_square', 0, 0).grid([bed], 2, 2, 11.0, 7.6)
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.one('=hedge_long', sx * 5.5, sy * 5.7).one('=hedge_long', sx * 8.0, sy * 3.2, 90)
    p.pair('topiary_cone', 0, 4.2, across=True).pair('topiary_spiral', 4.6, 0).pair('bench_white', 0, 6.0, across=True)


@scene('topiary_walk', 'Walk between clipped trees', 'Parks', 'park cemetery', 'free', 'grass')
def _(p):
    path = p.pick('path_slabs path_cobbles')
    p.row([path], 3, 6.0)
    for i, kind in enumerate(('topiary_ball', 'topiary_cone', 'topiary_spiral', 'topiary_cone', 'topiary_ball')):
        p.one(kind, (i - 2) * 3.6, -2.4).one(kind, (i - 2) * 3.6, 2.4)


@scene('duck_pond', 'Garden pond with a seat', 'Parks', 'park', 'free', 'grass')
def _(p):
    p.one('pond', 0, 0).one(BENCH, 0, 3.4, 180).one('rocks_group', -4.8, 0.4).pair('fern', 3.9, -2.4).pair('grass_tuft', 3.4, 2.4).one('=tree_willow', 4.8, 0.6)


@scene('rock_garden', 'Rock garden', 'Parks', 'park garden cemetery', 'free', 'gravel')
def _(p):
    stone = p.colour('rock_{}_large', 'rock_{}_medium', 'rock_{}_small', 'rock_{}_flat')
    p.one([f'rock_{stone}_large'], 0, 0).one([f'rock_{stone}_medium'], 3.2, 0.8, 20).one([f'rock_{stone}_flat'], -3.4, 0.6, -15).one([f'rock_{stone}_small'], 1.2, 2.2).one([f'rock_{stone}_small'], -1.6, -2.2)
    p.one('patch_heather_medium', 2.0, -1.9).one('fern', -3.4, -1.9).one('bush_lavender', -1.4, 2.4).one('grass_dry', 4.8, -0.8)


@scene('lavender_beds', 'Lavender in rows', 'Parks', 'park garden', 'free', 'grass')
def _(p):
    p.grid('bush_lavender', 5, 3, 1.7, 2.4).one('bench_white', 6.2, 0, 90).one('bird_bath', -5.6, 0)


@scene('park_pavilion', 'Pavilion with flowers', 'Parks', 'park', 'middle', 'grass')
def _(p):
    p.one('pavilion', 0, 0).ring(BENCH, 4, 4.4, start=0).corners('flowerbed_round_small', 4.0, 4.0).ring('bush_hydrangea_pink bush_hydrangea_blue', 4, 6.4)


@scene('bandstand', 'Bandstand with rows of seats', 'Parks', 'park', 'middle', 'gravel', 0.7)
def _(p):
    p.one('=pavilion', 0, -4.2)
    for reach, count in ((6.6, 3), (8.6, 4), (10.6, 5)):
        p.ring(LONG_BENCH, count, reach, 0, -4.2, 54, until=72)
    p.pair(SHADY, 7.4, -5.0).pair('flowerbed_round_small', 4.6, -5.2)


@scene('tea_gazebo', 'Gazebo and tea tables', 'Parks', 'park', 'free', 'grass')
def _(p):
    c = p.colour('garden_set_{}', 'gazebo_{}')
    p.one([f'gazebo_{c}'], 0, 0).pair([f'garden_set_{c}'], 4.4, 0.4, 90).row('bush_roses_white', 4, 2.4, y=-3.2)


@scene('pergola_walk', 'Pergola walk', 'Parks', 'park cemetery', 'free', 'gravel')
def _(p):
    p.row('pergola', 3, 5.0).row(BENCH, 2, 5.0, y=3.0, turn=180).row('bush_camellia_medium bush_weigela_medium', 3, 5.0, y=-3.2)


@scene('reading_circle', 'Circle of benches', 'Parks', 'park campus school', 'middle', 'grass')
def _(p):
    p.one(SHADY, 0, 0).ring(BENCH, 6, 4.0).ring('stepping_stones', 2, 6.8, start=90).one('book_exchange', 6.0, 0, 90)


@scene('viewpoint', 'Bench under a tree', 'Parks', 'park cemetery playground campus', 'free', 'grass', 4)
def _(p):
    p.one(BENCH, 0, 0.4).one(SHADY, 0, -1.6).one(BASKET, 1.9, 0.4).pair(GREENS, 2.2, -1.6)


@scene('two_benches', 'Two benches face to face', 'Parks', 'park plaza campus', 'free', 'grass', 2)
def _(p):
    p.pair(BENCH, 0, 1.6, across=True).pair(FLOWERS, 2.4, 0).one(BASKET, 2.0, 1.7)


@scene('flower_bank', 'Large flower bed with borders', 'Parks', 'park plaza', 'middle', 'grass')
def _(p):
    c = p.colour('flowerbed_round_large_{}', 'flowerbed_strip_{}')
    p.one([f'flowerbed_round_large_{c}'], 0, 0).pair([f'flowerbed_strip_{c}'], 0, 4.4, across=True).pair([f'flowerbed_strip_{c}'], 4.4, 0, 90).corners('topiary_ball', 4.6, 4.6)


@scene('butterfly_meadow', 'Butterfly meadow with bee hives', 'Parks', 'park garden allotment', 'free', 'meadow')
def _(p):
    flowers = [k for k in kinds('patch') if k.endswith('_large') or k.endswith('_medium') or k in ('patch_poppies', 'patch_daisies', 'patch_cornflowers')]
    p.grid(flowers, 3, 2, 3.4, 2.8, same=False).one('beehives', 0, -4.0).one('info_pillar', 5.6, 1.6).one('bush_buddleia_medium', -6.0, 0)


@scene('fitness_trail', 'Outdoor gym', 'Parks', 'park recreation campus', 'free', 'grass')
def _(p):
    p.one('outdoor_gym', -3.2, 0).one('balance_beams', 3.2, -0.8).one(BENCH, 3.2, 2.0, 180).one(BASKET, 5.0, 2.0)


@scene('angel_garden', 'Statue among roses', 'Parks', 'park cemetery', 'free', 'grass', 0.8)
def _(p):
    p.one('angel_statue', 0, -0.6).pair('bush_roses_white', 2.4, -0.6).pair('hedge_cube', 4.6, -0.6).one('bench_stone', 0, 2.4).pair('patch_roses_small', 1.6, 1.2)


@scene('hammock_grove', 'Hammocks between trees', 'Parks', 'park camp garden', 'free', 'grass', 0.7)
def _(p):
    p.pair('hammock', 0, 1.9, across=True, same=False).pair('=tree_birch', 3.6, 0).one('cooler', 4.2, 1.8)


@scene('yoga_lawn', 'Yoga on the lawn', 'Parks', 'park', 'free', 'grass', 0.5)
def _(p):
    p.grid('towel', 4, 3, 2.4, 3.0, turn=90, same=False).one('towel', 0, -5.6).one('speakers', 2.6, -5.8)


@scene('dog_meadow', 'Dog meadow', 'Parks', 'park', 'free', 'grass')
def _(p):
    p.row('jump_fence', 2, 4.6, y=-1.2).one('dog_waste_station', 5.4, 1.6).one(BENCH, 3.2, 1.8, 180).one('dog_brown dog_black dog_white dog_shepherd', -1.4, 0.9, 20).one('dog_brown dog_black dog_white', 0.4, 1.4, -40)


@scene('old_well', 'Old well', 'Parks', 'park plaza farmyard', 'middle', 'cobble', 0.7)
def _(p):
    p.one('=well', 0, 0).pair('bench_stone', 3.0, 0, 90).corners('pots', 2.6, 2.6)


@scene('bee_and_birds', 'Bird bath with shrubs', 'Parks', 'park garden cemetery', 'free', 'grass')
def _(p):
    p.one('bird_bath', 0, 0).ring(FLOWERS + ' ' + GREENS, 5, 2.4, same=False).one(BENCH, 0, 4.0, 180)


# ---------------------------------------------------------------- play and school

@scene('swings', 'Swings', 'Play and school', 'playground', 'free', 'sand', 2)
def _(p):
    p.pair('swing_set', 0, 1.9, across=True, same=False).pair(BENCH, 4.6, 0, 90).one(SHADY, 5.6, -2.4).one(BASKET, 4.6, 1.8)


@scene('climbing_fort', 'Climbing tower with sandpit', 'Play and school', 'playground', 'free', 'sand', 2)
def _(p):
    p.one('climbing_tower', -1.6, -1.4).one('sandpit', 5.0, -0.6).one('slide', -2.0, 3.0).row(GAY_BENCH, 2, 2.6, x=5.0, y=2.8, turn=180).one('pram', 8.0, 2.8, 90).one(BASKET, 2.2, 2.8)


@scene('toddler_corner', 'Corner for small children', 'Play and school', 'playground kindergarten courtyard', 'free', 'grass', 2)
def _(p):
    p.one('sandpit', -2.8, 0).one('play_train', 2.8, -1.4).one('seesaw', 2.8, 1.2).one(GAY_BENCH, -2.8, 3.2, 180).one('pram', -0.8, 3.1, 90)


@scene('dome_corner', 'Climbing dome and roundabout', 'Play and school', 'playground', 'free', 'sand')
def _(p):
    p.one('climbing_dome', -3.0, 0).one('merry_go_round', 1.4, -1.0).one('trampoline_ground', 4.6, -1.2).one('trampoline_ground', 4.6, 1.4).one(BENCH, 1.4, 2.2, 180)


@scene('nature_play', 'Playing with wood', 'Play and school', 'playground kindergarten', 'free', 'grass')
def _(p):
    p.one('balance_beams', -2.6, -1.4).one('swing_nest', 2.6, -0.8).one('=log', -3.0, 1.8, 8).row('=stump', 3, 2.0, x=3.2, y=2.4).one(SHADY, 5.6, 0.4)


@scene('school_break', 'School yard with table tennis', 'Play and school', 'school', 'free', 'asphalt', 2)
def _(p):
    p.pair('table_tennis', 3.0, -1.2, same=False).row(GAY_BENCH, 3, 3.4, y=2.0, turn=180).one('chalk_hopscotch', 7.0, 0).one(BASKET, -6.0, 2.0).one(SHADY, -6.6, -1.0)


@scene('chalk_corner', 'Chalk drawings', 'Play and school', 'school kindergarten', 'free', 'asphalt')
def _(p):
    p.one('chalk_sun', -3.6, -1.0).one('chalk_house', -0.6, -1.0).one('chalk_heart chalk_flower chalk_fish chalk_spiral', 2.4, -0.8).one('chalk_smiley chalk_stars chalk_rocket chalk_train chalk_racetrack', 6.2, -0.4).row(GAY_BENCH, 2, 3.4, y=2.2, turn=180)


@scene('street_ball', 'Basketball corner', 'Play and school', 'school recreation courtyard', 'wall', 'asphalt')
def _(p):
    p.one('basketball_hoop', 0, -2.2).one('balls_basket', 3.0, -2.2).pair(BENCH, 4.4, 1.0, 90).one('beach_ball', 1.0, 1.0)


@scene('bicycle_school', 'Bicycles of a school', 'Play and school', 'school campus', 'wall', 'pavement')
def _(p):
    p.row('=bike_rack', 4, 3.0).one('bike_rack_empty', 7.0, 0)


@scene('skate_plaza', 'Skate park', 'Play and school', 'recreation', 'free', 'concrete')
def _(p):
    p.one('skate_quarter', -8.0, 0).one('skate_quarter', 8.0, 0, 180).one('skate_funbox', 0, -1.4).one('skate_rail', 0, 2.2).pair(BENCH, 4.0, 4.4, 180).one(BASKET, 0, 4.4)


@scene('dirt_track', 'Pump track', 'Play and school', 'recreation', 'free', 'dirt')
def _(p):
    p.row('dirt_jump', 3, 6.2).one('starting_gate', -10.6, 0, 90).row('tyre_wall', 3, 5.4, y=3.4)


@scene('kindergarten_garden', 'Kindergarten garden', 'Play and school', 'kindergarten', 'free', 'grass')
def _(p):
    p.one('slide', -3.6, -1.6).one('play_train', 2.2, -1.8).row('bed_strawberries bed_carrots', 2, 4.6, y=1.0, same=False).one('watering_can', 5.4, 1.0).one('picnic_table', -5.6, 1.4).one('tent_dome', 6.2, -1.6)


# ---------------------------------------------------------------- sport

@scene('athletics', 'Long jump and high jump', 'Sport', 'track stadium', 'free', 'grass')
def _(p):
    p.one('long_jump_pit', 0, -3.6).one('high_jump', -4.6, 1.8).row('hurdles', 3, 2.6, x=3.6, y=2.2).one(BENCH, 7.6, -3.4, 90)


@scene('award_ceremony', 'Podium', 'Sport', 'track stadium', 'free', 'grass')
def _(p):
    p.one('podium', 0, -1.2).pair('speakers', 3.4, -1.2).row(LONG_BENCH, 3, 3.8, y=2.4, turn=180).pair('advert_board', 5.8, -1.4)


@scene('team_benches', 'Team benches', 'Sport', 'pitchside stadium', 'wall', 'grass')
def _(p):
    p.pair('dugout', 4.4, 0).one('balls_basket', 0, 0).one('cooler', 1.6, 0.2)


@scene('grandstand', 'Grandstand', 'Sport', 'stadium pitchside', 'wall', 'gravel')
def _(p):
    p.pair('bleachers', 4.6, 0).one(BASKET, 0, 1.6).pair('vending', 9.6, 0.4)


@scene('gymnasts', 'Gymnastics in the open', 'Sport', 'stadium recreation', 'free', 'grass')
def _(p):
    p.row('gym_mats', 3, 3.4, y=-1.2).one('balance_beams', 0, 1.6).one('balls_basket', 4.0, 1.4).one('speakers', -4.0, 1.4)


@scene('minigolf_course', 'Minigolf', 'Sport', 'golf recreation', 'free', 'grass')
def _(p):
    p.one('minigolf_1', 0, -5.6).one('minigolf_3', 0, -1.4).one('minigolf_4', 0, 4.4).pair(BENCH, 6.6, 0, 90).pair(FLOWERS, 6.4, -5.4)


@scene('golf_carts', 'Golf carts at the club house', 'Sport', 'golf', 'wall', 'paving')
def _(p):
    p.row('golf_cart', 4, 1.9, turn=90, same=False).pair('planter_round', 5.4, 0).one('minigolf_2', 0, 6.2)


# ---------------------------------------------------------------- water

@scene('beach_family', 'Family at the beach', 'Water', 'beach', 'free', 'sand', 3)
def _(p):
    p.pair('towel', 1.0, 0, 90, same=False).one('=parasol_beach_rainbow', 0, -1.4, over=True).one('cooler', 2.8, -0.8).one('sandcastle', -3.2, 1.4).one('beach_ball', 2.4, 1.6)


@scene('beach_chairs', 'Wicker beach chairs', 'Water', 'beach', 'free', 'sand', 2)
def _(p):
    p.row('beach_basket', 4, 3.4, same=False).pair('towel', 1.7, 2.4, 90, same=False).one('seashells', 4.4, 2.4)


@scene('sun_loungers', 'Sun loungers with parasols', 'Water', 'beach pool', 'free', 'sand', 2)
def _(p):
    c = p.colour('lounger_{}', 'parasol_{}_small')
    for x in (-4.0, 0, 4.0):
        p.one([f'lounger_{c}'], x - 1.1, 0, 90).one([f'lounger_{c}'], x + 1.1, 0, 90).one([f'parasol_{c}_small'], x, -0.9, over=True)


@scene('beach_bar', 'Beach bar', 'Water', 'beach', 'free', 'sand')
def _(p):
    p.one('=beach_bar', 0, -2.6).row('standing_table', 3, 2.4, y=1.2).pair('tree_palm_small tree_palm_date tree_palm_coconut', 4.8, -2.4).pair('lounger', 5.0, 1.0, 90).pair('lounger', 6.4, 1.0, 90)


@scene('surf_hire', 'Surfboards and beach hut', 'Water', 'beach', 'free', 'sand')
def _(p):
    p.one('beach_hut', -2.6, -0.6).one('surfboards_rack', 1.8, 0).row('surfboard', 3, 1.2, x=5.4, turn=90, same=False)


@scene('beach_huts', 'Beach huts', 'Water', 'beach', 'free', 'sand')
def _(p):
    p.row('beach_hut', 4, 3.6, same=False).row('towel', 2, 7.2, y=3.0, same=False)


@scene('beach_volleyball', 'Beach volleyball', 'Water', 'beach', 'middle', 'sand')
def _(p):
    p.one('court_beach', 0, 0).one('volleyball_net', 0, 0).pair('towel', 4.0, 6.4, same=False).one('cooler', 0, 6.4).one('=beach_ball', 2.4, 1.8)


@scene('lifeguards', 'Lifeguard station', 'Water', 'beach', 'free', 'sand')
def _(p):
    p.one('lifeguard_tower', 0, 0).one('life_ring', 3.2, 0.8).one('boat_rowing', -4.4, 0.8, 80).one('info_pillar', 3.4, -1.2)


@scene('water_fun', 'Inflatables', 'Water', 'beach pool', 'free', 'sand')
def _(p):
    p.one('inflatable', -2.4, 0).one('inflatable', 1.0, 0.4, 20).one('beach_ball', 3.0, -0.6).one('towel', -0.4, 2.4)


@scene('boat_landing', 'Boats on the shore', 'Water', 'quay', 'free', 'gravel')
def _(p):
    p.row('boat_rowing boat_canoe boat_kayak', 3, 2.2, turn=90, same=False).one('life_ring', 4.0, -1.0).one('rope_coil', 4.0, 0.8).one(BENCH, -4.6, 0, -90)


@scene('fishing_spot', 'Angler\'s place', 'Water', 'quay', 'free', 'grass')
def _(p):
    p.one('lobster_pots', -2.6, 0).one('nets_pile', 1.0, 0).one('rope_coil', 3.4, 0.6).one('barrel', 3.4, -1.0).one('anchor', -5.2, 0.2)


@scene('jetty', 'Jetty with boats', 'Water', 'lake', 'free', 'water', 2)
def _(p):
    p.one('jetty_long', -3.4, 0).one('jetty_end', 1.7, 0).one('boat_rowing', -4.6, -2.4).one('boat_rowing', -2.0, 2.4, 180).one('boat_motor', 5.6, 0.4, 90)


@scene('pool_deck', 'Pool with loungers', 'Water', 'pool', 'free', 'paving')
def _(p):
    p.one('=pool', 0, 0).row('lounger', 4, 2.0, y=-4.4, turn=90).row('lounger', 4, 2.0, y=4.4, turn=90).pair('planter_palm', 5.6, 3.4).pair('planter_palm', 5.6, -3.4).one('jacuzzi', 7.4, 0)


@scene('oasis', 'Palm garden', 'Water', 'pool', 'free', 'sand')
def _(p):
    p.one('tree_palm_date tree_palm_royal tree_palm_washingtonia', 0, 0).pair('agave', 2.6, 0.8).pair('cactus_round', 1.8, -1.6).one('rock_sand', 0, 2.6).pair('tree_palm_dwarf', 4.8, -0.6)


# ---------------------------------------------------------------- gardens

@scene('patio', 'Terrace with garden table', 'Gardens', 'garden', 'wall', 'grass', 4)
def _(p):
    c = p.colour('garden_set_{}', 'parasol_square_{}')
    p.one('terrace_slabs', 0, 0)
    p.one([f'garden_set_{c}'], 0, 0.2).one([f'parasol_square_{c}'], 0, 0.2, over=True).one('grill_gas grill_kettle', -4.2, -1.2).one('terracotta_pots', 4.3, -1.4)


@scene('deck_lounge', 'Deck with loungers', 'Gardens', 'garden', 'wall', 'grass', 3)
def _(p):
    c = p.colour('lounger_{}', 'parasol_{}_small')
    p.one('deck_brown_large deck_grey_large deck_light_large', 0, 0).pair([f'lounger_{c}'], 1.3, 0.4, 90).one([f'parasol_{c}_small'], 0, -0.6, over=True).pair('planter_palm', 2.6, -1.4)


@scene('kitchen_garden', 'Vegetable beds', 'Gardens', 'garden allotment', 'free', 'grass', 3)
def _(p):
    p.grid(VEG_BED, 2, 2, 5.0, 2.6, same=False).one('compost', 6.2, -1.4).one('rain_barrel', 6.2, 0.8).one('watering_can', 0, 0, 90)


@scene('greenhouse_corner', 'Greenhouse', 'Gardens', 'garden allotment nursery', 'free', 'grass')
def _(p):
    p.one('greenhouse', 0, 0).one('rain_barrel', -3.5, -0.8).one('wheelbarrow', -3.9, 1.2).row('pots', 2, 2.8, y=2.6, same=False).one('garden_hose', 3.8, 0.4)


@scene('tool_shed', 'Shed with firewood', 'Gardens', 'garden allotment', 'wall', 'grass', 2)
def _(p):
    p.one('shed', 0, 0).one('firewood_stack', 4.0, -0.6).one('chopping_block', 3.6, 1.1).one('lawn_mower', -3.4, 0.4, 90)


@scene('family_garden', 'Swing, slide and sandpit', 'Gardens', 'garden courtyard', 'free', 'grass', 2)
def _(p):
    p.one('swing_set', -2.8, -1.4).one('sandpit', 2.6, -0.2).one('slide', -2.8, 1.6)


@scene('trampoline_garden', 'Trampoline', 'Gardens', 'garden', 'free', 'grass', 2)
def _(p):
    p.one('trampoline', 0, 0).one('pool_kids', 3.6, 0.6).one('beach_ball', 2.6, -1.4)


@scene('round_pool', 'Round pool', 'Gardens', 'garden', 'free', 'grass')
def _(p):
    p.one('pool_round', 0, 0).row('lounger', 2, 1.4, x=4.2, down=True).one('inflatable_flamingo inflatable_donut', 0, 3.4)


@scene('swimming_pool', 'Swimming pool with paving', 'Gardens', 'garden_large', 'free', 'grass')
def _(p):
    c = p.colour('pool_long_{}', 'pool_oval_{}', 'pool_square_{}')
    p.one([f'pool_long_{c}', f'pool_oval_{c}', f'pool_square_{c}', f'pool_round_corner_{c}'], 0, 0).row('lounger', 3, 2.8, y=3.6).pair('planter_palm', 5.6, 3.4)


@scene('hen_yard', 'Chicken yard', 'Gardens', 'garden allotment farmyard', 'free', 'grass')
def _(p):
    p.one('chicken_coop', -2.6, -1.0).one('chickens', 1.0, -0.2).one('rooster', 2.8, 0.8).one('water_trough', 0.6, 1.8).one('feed_rack', 4.6, -1.0)


@scene('laundry_garden', 'Clothes drying', 'Gardens', 'garden courtyard', 'free', 'grass', 2)
def _(p):
    p.one('clothes_dryer', 0, 0).one(BENCH, 0, 2.6, 180).one('pots', 3.2, 0, 90)


@scene('fire_pit', 'Campfire', 'Gardens', 'garden_large camp', 'free', 'grass')
def _(p):
    p.one('log_seats', 0, 0).one('firewood_stack', 0, -3.0).one('guitar_case_open', 3.2, 1.0, 30)


@scene('water_garden', 'Pond with stones', 'Gardens', 'garden_large', 'free', 'grass')
def _(p):
    p.one('pond', 0, 0).one('stepping_stones', 0, 3.2).one('lamp', 3.6, 1.6).pair('fern', 3.9, -2.4).one('=sundial', -3.8, 1.6)


@scene('orchard_corner', 'Fruit trees at harvest', 'Gardens', 'garden_large allotment farmyard', 'free', 'grass')
def _(p):
    p.row(FRUITS, 3, 5.0, y=-1.2).one('ladder', 0.4, 1.4, 12).pair('crate_apples crate_pears crate_plums crate_cherries', 4.0, 1.2, same=False).one('wheelbarrow', 6.4, 1.4)


@scene('front_garden', 'Front garden', 'Gardens', 'garden', 'free', 'grass', 3)
def _(p):
    p.one('path_slabs', 0, 0, 90).pair(FLOWERS, 1.9, -1.6, same=False).pair(FLOWERS, 1.9, 1.6, same=False).one('wheelie_bin', 3.8, -1.8).one('wheelie_bin', 4.7, -1.8)


@scene('rose_seat', 'Seat below a rose arch', 'Gardens', 'garden cemetery', 'free', 'grass')
def _(p):
    p.one('=arch_roses', 0, -1.0).one('bench_white', 0, 0.6).pair('bush_roses_red bush_roses_white', 2.4, 0) .one('path_round', 0, 3.4)


@scene('dog_corner', 'Dog house', 'Gardens', 'garden', 'free', 'grass')
def _(p):
    p.one('dog_house', 0, 0).one('dog_brown dog_black dog_white dog_shepherd', 2.2, 1.0, 30).one(GREENS, -2.4, 0)


@scene('rabbits', 'Rabbit hutch', 'Gardens', 'garden', 'wall', 'grass')
def _(p):
    p.one('rabbit_hutch', 0, 0).one('patch_clover patch_dandelions', 0, 1.8).one('watering_can', 2.2, 0.3)


@scene('outdoor_kitchen', 'Outdoor kitchen', 'Gardens', 'garden_large', 'wall', 'paving')
def _(p):
    p.one('pizza_oven', -3.0, 0).one('grill_gas', 0, -0.4).one('buffet_table', 0, 2.2).one('firewood_stack', 3.6, -0.4).one('garden_set', 4.2, 2.6)


@scene('camper_drive', 'Camper in the drive', 'Gardens', 'garden_large', 'free', 'gravel', 0.6)
def _(p):
    p.one('caravan camper_van', 0, 0).one('tool_box', 0.6, 2.0).one('bicycle', -2.4, 2.3)


@scene('boat_in_garden', 'Boat on its trailer', 'Gardens', 'garden_large', 'free', 'gravel', 0.4)
def _(p):
    p.one('boat_trailer', 0, 0).one('jerrycans', 4.4, 0.4).one('car_covered', 0, 2.9)


@scene('hobby_workshop', 'Motorcycle being repaired', 'Gardens', 'garden_large courtyard', 'wall', 'concrete', 0.6)
def _(p):
    p.one('motorcycle motorbike_blue', 0, 0.2).one('tool_box', 2.0, 0.6, 30).one('=tyre', -2.2, 0.2).one('oil_small', 0.4, 1.2).one('jerrycans', 2.6, -0.8)


# ---------------------------------------------------------------- courtyards

@scene('bin_store', 'Bins for the house', 'Courtyards', 'courtyard retail', 'wall', 'concrete', 3)
def _(p):
    p.one('=wheelie_bin_black', -4.2, 0).one('=wheelie_bin_blue', -3.3, 0).one('=wheelie_bin_yellow', -2.4, 0).one('=wheelie_bin_brown', -1.5, 0).row('dumpster', 2, 2.4, x=1.6).one('rubbish_bags', 4.9, 0.3)


@scene('bike_yard', 'Bicycles in the yard', 'Courtyards', 'courtyard', 'free', 'concrete', 2)
def _(p):
    p.pair('=bike_rack', 1.6).one('bicycle', 4.2, -1.0).one('bicycle', 4.2, 0.8).one('bike_wreck', -4.0, 1.2)


@scene('yard_garden', 'Bench in the yard', 'Courtyards', 'courtyard', 'free', 'grass', 3)
def _(p):
    p.one(SLIM, 0, -1.2).one(BENCH, 0, 0.8).pair(TROUGH, 3.0, 0.6).one('cafe_two', -0.2, 2.6)


@scene('washing_lines', 'Washing lines', 'Courtyards', 'courtyard', 'free', 'grass')
def _(p):
    p.pair('clothes_line', 0, 1.2, across=True).one(BENCH, 4.8, 0, 90)


@scene('bulky_waste', 'Bulky waste for collection', 'Courtyards', 'courtyard', 'wall', 'pavement')
def _(p):
    p.one('sofa couch', -3.6, 0).one('mattress', -0.6, 0.1).one('fridge washing_machine stove', 1.6, 0).one('television', 3.2, 0.1).one('wardrobe shelf desk', 5.4, 0).one('rubbish_bags', -6.6, 0.1)


@scene('moving_day', 'Moving day', 'Courtyards', 'courtyard', 'free', 'asphalt', 0.7)
def _(p):
    p.one('box_truck', -2.4, -1.4).one('armchair', 3.4, -1.6).one('piano', 5.8, -1.2).one('shelf', 3.4, 0.4).one('mattress', 1.6, 1.6).row('=crate', 2, 2.4, x=5.4, y=1.8)


@scene('new_bathroom', 'Old bathroom beside a skip', 'Courtyards', 'courtyard', 'free', 'asphalt', 0.5)
def _(p):
    p.one('skip', 0, 0).one('bathtub', 4.2, -0.6, 10).one('=toilet', 4.0, 1.0).one('washing_machine', 6.2, 0.8).one('doormat', 5.6, -1.6)


@scene('yard_workshop', 'Workshop in the yard', 'Courtyards', 'courtyard', 'wall', 'concrete')
def _(p):
    p.one('pallet_timber', -3.2, 0).one('tool_box', -1.4, 0.2).one('cement_mixer', 1.0, 0).one('paint_buckets', 3.4, 0.2).one('=ladder', 0, 1.8)


@scene('raised_beds', 'Shared vegetable boxes', 'Courtyards', 'courtyard campus', 'free', 'gravel', 1.5)
def _(p):
    p.grid(VEG_BED, 2, 3, 4.8, 2.4, same=False).one('rain_barrel', 5.8, -2.0).one('compost', 5.8, 0.6).one(BENCH, 0, 4.4, 180)


# ---------------------------------------------------------------- work

@scene('pallet_store', 'Pallets with goods', 'Work', 'industry retail_yard', 'wall', 'concrete', 3)
def _(p):
    p.grid('pallet_boxes pallet_bricks pallet_blocks pallet_wrapped pallet_tiles pallet_slabs pallet_sacks pallet_timber pallet_insulation pallet_glass pallet_paving pallet_pipes pallet_cans pallet_crates', 5, 2, 2.0, 1.7, same=False)
    p.one('forklift', 7.4, 0, 180).one('pallet_stack', -6.2, 0)


@scene('container_row', 'Containers side by side', 'Work', 'industry port', 'free', 'concrete', 2)
def _(p):
    p.row('container_red container_blue container_green container_orange container_white container_rusty container_teal container_yellow container_purple container_black container_navy container_wine container_sky container_lime container_brown container_pink', 4, 3.0, down=True, same=False)
    p.one('container_open', 7.6, -3.0).one('forklift', 6.6, 1.6, 160)


@scene('container_port', 'Stacked containers', 'Work', 'port industry_large', 'free', 'concrete')
def _(p):
    p.grid('containers_stack', 2, 3, 7.4, 3.6, same=False).pair('container_long', 0, 7.2, across=True, same=False)


@scene('tank_containers', 'Tank containers', 'Work', 'industry_large port', 'free', 'concrete')
def _(p):
    p.row('container_tank', 3, 3.2, down=True, same=False).one('pump_unit', 5.6, 0).row('ibc_tank', 3, 2.4, x=8.8, down=True, same=False)


@scene('loading_bay', 'Loading bay', 'Work', 'industry retail_yard', 'wall', 'concrete', 2)
def _(p):
    p.row('loading_dock', 3, 5.4, y=0).one('box_truck', 0, 6.4, -90).one('pallet_boxes', 5.0, 3.0).one('forklift', -5.0, 3.6, -80)


@scene('truck_stand', 'Lorries in a row', 'Work', 'industry industry_large', 'free', 'asphalt', 2)
def _(p):
    p.row('box_truck_red box_truck_orange box_truck_green box_truck_teal box_truck_blue flatbed_boxes flatbed_steel flatbed_tarp flatbed_tanks flatbed_empty tipper_truck cement_truck tank_truck log_truck', 3, 3.6, down=True, same=False)


@scene('semitrailers', 'Tractor units and trailers', 'Work', 'industry_large', 'free', 'asphalt')
def _(p):
    p.one('trailer_curtain trailer_flat_empty', 0, -3.4).one('trailer_curtain trailer_flat_empty', 0, 0).one('tractor_unit', 9.8, -3.4).one('tractor_unit', 9.8, 0).one('tractor_unit', 9.8, 3.4).one('flatbed_machine flatbed_car', 0, 3.4)


@scene('van_fleet', 'Vans of a craftsman', 'Work', 'industry commercial', 'wall', 'asphalt', 2)
def _(p):
    p.row('van van_ladder delivery_van', 4, 2.9, turn=90, same=False)


@scene('tank_battery', 'Tanks with pipes', 'Work', 'industry_large', 'free', 'concrete')
def _(p):
    p.row('tank_large tank_steel =tank_green =tank_white', 3, 6.6, y=-2.4).row('pipe_valve', 3, 5.6, y=2.2).row('pipe_straight', 2, 5.6, y=4.2).one('pump_unit', 11.8, 1.6)


@scene('silo_plant', 'Silos with conveyor', 'Work', 'industry_large farmyard', 'free', 'concrete')
def _(p):
    p.row('silo_steel silo_green silo_blue silo_cream silo_red silo_orange', 3, 3.7, y=-1.6).one('conveyor', 0, 2.2).one('heap_grain =heap_sand =heap_gravel', 8.0, 1.8)


@scene('boiler_house', 'Boiler house', 'Work', 'industry_large', 'free', 'concrete', 0.6)
def _(p):
    p.one('cooling_tower', -5.4, 0).one('chimney_round', 0.6, -2.0).one('transformer', 4.8, -1.6).one('pipe_corner', 0.8, 2.0).one('pipe_tee', 4.2, 2.0).one('=heap_coal =heap_ash', 9.4, 1.6)


@scene('pipe_rack', 'Pipework', 'Work', 'industry_large', 'free', 'concrete', 0.7)
def _(p):
    c = p.colour('pipe_straight_{}', 'pipe_corner_{}', 'pipe_valve_{}', 'pipe_cross_{}', 'pipe_tee_{}', 'pipe_end_{}', 'pipe_vertical_{}')
    p.one([f'pipe_end_{c}'], -8.6, 0).one([f'pipe_straight_{c}'], -5.2, 0).one([f'pipe_valve_{c}'], -1.1, 0).one([f'pipe_cross_{c}'], 2.0, 0).one([f'pipe_vertical_{c}'], 2.0, 4.1).one([f'pipe_tee_{c}'], 5.1, 0).one([f'pipe_corner_{c}'], 8.2, 0)


@scene('gas_store', 'Gas bottles and drums', 'Work', 'industry commercial', 'wall', 'concrete')
def _(p):
    p.one('gas_tank', -4.4, 0).one('gas_bottles', 0, 0).one('drums_pallet', 3.0, 0).row('drum_blue drum_red drum_green drum_yellow drum_orange drum_white drum_black', 3, 1.4, x=6.6, same=False)


@scene('cable_yard', 'Cable drums and pipes', 'Work', 'industry site', 'free', 'gravel')
def _(p):
    p.row('cable_drum_standing', 4, 1.9, x=-3.0, same=False).one('=cable_drum', 2.4, 0).one('pipes', 6.6, -0.6).one('steel_beams', 6.8, 1.6)


@scene('scrapyard', 'Scrapyard', 'Work', 'junk', 'free', 'dirt', 2)
def _(p):
    p.one('scrap_heap', -5.6, -1.4).row('car_cubes', 3, 3.2, x=2.6, y=-1.8).row('car_wreck', 2, 5.2, x=1.4, y=1.8).one('tyres_stack', 8.0, 1.6).one('car_burnt', -6.0, 3.0).one('oil', 4.4, 3.8)


@scene('wreck_corner', 'Forgotten corner', 'Work', 'junk', 'free', 'gravel')
def _(p):
    p.one('bus_wreck', 0, -2.4).one('drum_rusty', -4.6, 0.4).one('drums_fallen', -1.8, 0.9).one('=tyre', 1.0, 0.8).one('bathtub', 3.4, 0.6, 20).one('rubble', 6.0, 1.2).one('glass_shards', 0.4, 2.4).one('bush_dry', 7.4, -1.8)


@scene('recycling_yard', 'Recycling yard', 'Work', 'junk commercial', 'wall', 'concrete')
def _(p):
    p.row('skip_rubble skip_planks skip_garden_waste skip_soil', 4, 3.4, y=0, turn=90, same=False).one('pallet_stack', 8.4, 0).one('fridge', -8.2, -0.6).one('television', -8.2, 1.0)


@scene('bottle_banks', 'Bottle banks', 'Work', 'retail', 'wall', 'asphalt', 1.5)
def _(p):
    p.row('=bottle_bank', 2, 3.6, x=-2.4).one('bottle_bank_igloo', 1.9, 0).one('bottle_bank_igloo', 3.9, 0).one('clothes_bank', 5.8, 0)


@scene('site_compound', 'Building site offices', 'Work', 'site', 'wall', 'gravel', 2)
def _(p):
    p.pair('site_office', 3.4, 0).one('portable_toilet', 7.8, -0.4).one('generator', -8.6, 0).one('litter_bin_full', 0, 2.2)


@scene('dig', 'Digger at work', 'Work', 'site', 'free', 'dirt', 2)
def _(p):
    p.one('excavator digger_grab digger_breaker digger_wide_bucket digger_drill', -2.6, 0, 15).one('heap_soil', 4.4, -1.6).one('tipper_truck', 4.4, 4.4, 180).pair('barrier_red', 9.0, 0, 90).one('mud', 0, 0)


@scene('material_store', 'Bricks, cement and steel', 'Work', 'site', 'free', 'gravel', 2)
def _(p):
    p.row('pallet_bricks', 3, 1.9, x=-4.0, y=-1.6).row('pallet_blocks', 3, 1.9, x=-4.0, y=0).one('cement_bags', 0.4, -1.6).one('cement_mixer', 0.8, 0.6).one('heap_sand heap_gravel', 4.6, -0.6).one('rebar', -3.4, 2.0).one('wheelbarrow', 2.2, 2.6, -20)


@scene('crane_place', 'Tower crane', 'Work', 'site', 'middle', 'gravel')
def _(p):
    p.one('crane_base', 0, 0).corners('concrete_block', 4.0, 3.6).one('steel_beams', 0, 5.6).one('planks_stack', 0, -4.6).one('light_tower', 6.6, 0)


@scene('scaffolding', 'Scaffolding', 'Work', 'site', 'wall', 'concrete')
def _(p):
    p.pair('scaffold', 3.1, 0).one('paint_buckets', -1.6, 1.8).one('tool_box', 0.6, 1.7).one('=ladder', 4.2, 1.7)


@scene('road_builders', 'Road builders', 'Work', 'site', 'free', 'asphalt')
def _(p):
    p.one('road_roller', -4.4, 0).one('mini_digger', 1.8, 0).one('=heap_chippings', 6.4, -0.2).row('=cone', 6, 2.6, y=2.4).one('cones_stack', 7.8, 2.4)


@scene('manhole_work', 'Work in a manhole', 'Work', 'site retail', 'free', 'asphalt')
def _(p):
    p.one('manhole_open', 0, 0).ring('barrel_beacon', 4, 2.7, start=45).one('van', 5.4, 0).one('generator', -4.2, 0.2, 90).one('=tool_box', 0.4, 2.4)


@scene('pavement_open', 'Pavement open for cables', 'Work', 'site_small', 'free', 'pavement', 2)
def _(p):
    p.one('cable_drum_standing', -4.4, 0, 90).one('=wheelbarrow', -2.4, 0, 90).pair('pallet_paving', 0.85, 0).one('=heap_red_sand =heap_chippings', 3.5, 0)


@scene('toilet_and_skip', 'Skip and portable toilet', 'Work', 'site_small', 'free', 'pavement', 2)
def _(p):
    p.one('skip_rubble skip_soil', -1.0, 0).one('portable_toilet', 2.7, 0).one('=pallet_wrapped', 4.5, 0)


@scene('mixer_corner', 'Mixer and cement', 'Work', 'site_small', 'free', 'pavement', 2)
def _(p):
    p.one('cement_mixer', -1.5, 0).one('cement_bags', 0.8, 0).one('=pallet_bricks', 2.6, 0)


@scene('small_digger', 'Small digger beside its heap', 'Work', 'site_small', 'free', 'pavement', 1.5)
def _(p):
    p.one('mini_digger', -1.6, 0).one('heap_soil', 2.9, 0)


# ---------------------------------------------------------------- farms

@scene('farm_machines', 'Farm machines', 'Farms', 'farmyard', 'free', 'gravel', 2)
def _(p):
    p.one('tractor_green tractor_farm tractor_red tractor_old', -5.2, 0).one('plough seed_drill harrow baler', -0.6, -0.3).one('slurry_tanker hay_wagon farm_trailer_hay horse_trailer', 5.6, 0).one('fuel_bowser gas_tank', 0, 3.8)


@scene('field_sprayer', 'Sprayer behind a tractor', 'Farms', 'farmyard', 'free', 'field', 0.6)
def _(p):
    p.one('sprayer', -3.4, 0).one('tractor_green tractor_farm tractor_red tractor_old', 2.2, 0).one('ibc_tank', 0.4, 4.0).one('jerrycans', 2.6, 3.8)


@scene('harvest', 'Harvester and grain', 'Farms', 'farmyard', 'free', 'gravel')
def _(p):
    p.one('combine_harvester', -4.4, 0).one('heap_grain', 4.0, -1.4).one('grain_auger', 5.0, 2.2).one('corn_crib', 9.6, -1.4)


@scene('hay_store', 'Hay bales', 'Farms', 'farmyard meadow', 'free', 'meadow', 2)
def _(p):
    p.grid('hay_bale_round hay_bale_wrapped', 3, 2, 2.1, 1.9).one('hay_bales_square', 5.6, -0.8).one('hay_heap', 5.8, 2.2)


@scene('cow_pasture', 'Cows at the trough', 'Farms', 'pasture', 'free', 'meadow', 2)
def _(p):
    p.one('water_trough', 0, -2.4).one('feed_rack', 5.0, -1.6).one('cow', -2.2, 0, 60).one('cow', 1.0, 0.4, -80).one('cow', 5.2, 1.8, 100).one('calf', -0.8, 2.6, 20).one('bull', -6.2, 0.6, -20)


@scene('horse_paddock', 'Horses', 'Farms', 'pasture', 'free', 'meadow')
def _(p):
    p.one(HORSE, -1.6, 0, 30).one(HORSE, 2.4, 1.4, -50).one('donkey', 5.2, -0.4, 80).one('water_trough', 0, -2.6).row('jump_fence', 2, 5.0, y=4.6)


@scene('riding_school', 'Riding ring', 'Farms', 'pasture', 'middle', 'sand', 0.5)
def _(p):
    p.one('round_pen', 0, 0).one('horse_trailer', 0, -8.4).one('horse_carriage', 7.8, -7.8)


@scene('sheep_and_goats', 'Sheep and goats', 'Farms', 'pasture', 'free', 'meadow')
def _(p):
    p.one('sheep', -3.0, 0, 20).one('sheep', -1.0, 1.4, -30).one('sheep', 0.8, -0.8, 80).one('goat', 3.0, 0.6, -60).one('goat', 4.6, -0.8, 10).one('feed_trough', 0.6, 3.2).one('dog_shepherd', -5.4, 1.4, 10)


@scene('pig_pen', 'Pigs', 'Farms', 'pasture farmyard', 'free', 'dirt')
def _(p):
    p.one('mud', 0, 0.6).one('pig_trough', 0, -2.0).one('pig_pink', -1.4, -0.4, 85).one('pig_pink', 0.6, -0.3, 95).one('pig_spotted', 2.6, 1.0, 20).one('shed_lean', -4.8, 0)


@scene('farmyard_birds', 'Geese, turkeys and hens', 'Farms', 'farmyard pasture', 'free', 'grass')
def _(p):
    p.one('chicken_coop', -3.4, -0.6).one('geese', 1.0, 0).one('turkey', 3.4, 0.8, 40).one('chickens', -0.6, 2.4).one('rooster', 1.6, 2.4)


@scene('dairy', 'Milk churns and tank', 'Farms', 'farmyard', 'wall', 'concrete')
def _(p):
    p.one('milk_tank', -2.4, 0).one('milk_churns', 1.2, -0.2).one('milk_churns', 3.2, -0.2).one('barrel', 5.2, 0)


@scene('dung_and_silage', 'Silage and dung', 'Farms', 'farmyard', 'free', 'concrete')
def _(p):
    p.one('silage_clamp', -4.0, 0).one('manure_heap', 4.2, 0).one('wheelbarrow', 7.4, 0.8)


@scene('farm_shop', 'Farm shop', 'Farms', 'farmyard', 'free', 'gravel')
def _(p):
    p.one('stall_vegetables stall_eggs stall_honey', 0, -0.6).row('crate_potatoes crate_onions crate_cabbages crate_apples', 3, 1.7, x=4.4, y=-0.4, same=False).one('bed_pumpkins', -5.0, 0).one('scarecrow', -5.0, -2.4)


@scene('nursery_rows', 'Rows of young plants', 'Farms', 'nursery', 'free', 'dirt', 2)
def _(p):
    p.grid(VEG_BED, 3, 3, 4.6, 2.3, same=False).one('polytunnel', 0, -5.8).one('wheelbarrow', 8.4, 0)


# ---------------------------------------------------------------- camping

@scene('tent_circle', 'Tents around a fire', 'Camping', 'camp', 'middle', 'grass', 2)
def _(p):
    p.one('log_seats', 0, 0).ring('tent_dome tent_orange tent_green tent_blue tent_red tent_yellow tent_purple tent_teal', 5, 6.0, same=False, start=-90).one('firewood_stack', 0, 3.0)


@scene('caravan_pitch', 'Caravan pitch', 'Camping', 'camp', 'free', 'grass', 3)
def _(p):
    p.one('caravan', 0, -1.4).one('picnic_table', -0.8, 1.6).one('grill_kettle', 2.0, 1.4).one('cooler', 3.6, 1.0).one('clothes_dryer', 5.4, -1.0)


@scene('camper_pitch', 'Camper with awning', 'Camping', 'camp', 'free', 'grass', 2)
def _(p):
    p.one('camper_van', 0, -1.6).one('cafe_two', 0, 0.9).one('bicycle', 4.6, -1.0, 80).one('hammock', 0, 3.4)


@scene('wash_house', 'Camp facilities', 'Camping', 'camp', 'free', 'gravel')
def _(p):
    p.pair('toilet_cabin', 1.8, 0).one('info_pillar', 4.4, 0.2).row('wheelie_bin', 3, 0.9, x=-5.0, same=False)


# ---------------------------------------------------------------- churchyards

@scene('chapel_corner', 'Mausoleum with lawn', 'Churchyards', 'cemetery', 'free', 'grass', 0.6)
def _(p):
    p.one('mausoleum', 0, 0).pair('topiary_cone', 3.4, 2.2).pair('tree_yew_small tree_thuja_small', 3.9, -1.6).one('bench_stone', 0, 4.4)


@scene('quiet_seat', 'Quiet seat', 'Churchyards', 'cemetery', 'free', 'grass', 3)
def _(p):
    p.one('bench_stone bench_wood', 0, 0).pair('topiary_ball', 2.0, 0).one('tree_yew_small tree_birch tree_linden_a', 0, -1.8).one('watering_can', 3.4, 0.2)


# ---------------------------------------------------------------- fairs

@scene('carousel_place', 'Carousel', 'Fairs', 'fair', 'middle', 'gravel', 2)
def _(p):
    p.one('carousel', 0, 0).ring(GAY_BENCH, 6, 6.2).one('ticket_machine', 5.4, 4.6).one('candy_floss_cart', -5.8, 4.8).one('popcorn_cart', -5.8, -4.8)


@scene('fair_lane', 'Fairground lane', 'Fairs', 'fair', 'free', 'asphalt', 2)
def _(p):
    p.one('shooting_gallery', -7.0, -2.6).one('candy_floss_cart', -1.6, -2.4).one('lemonade_stand', 1.8, -2.4).one('hotdog_cart', 5.0, -2.4).one('photo_booth', 8.6, -2.6).row('standing_table', 4, 3.2, y=1.6).one('balloons', 9.6, 1.2)


@scene('big_wheel', 'Ferris wheel', 'Fairs', 'fair', 'middle', 'gravel')
def _(p):
    p.one('ferris_wheel', 0, 0).pair('fence_planks_white', 3.4, 4.4, 90).pair('fence_planks_white', 3.4, -4.4, 90).one('ticket_machine', 4.8, 0, 90).one('popcorn_cart', 6.6, 2.6)


@scene('bumper_cars', 'Bumper cars', 'Fairs', 'fair', 'free', 'asphalt')
def _(p):
    p.one('steel_plate', -2.0, 0).one('steel_plate', 2.0, 0)
    for x, y, turn in ((-5.0, -1.8, 30), (-1.8, 0.8, -60), (1.4, -1.6, 140), (4.4, 1.2, 20), (-4.4, 2.2, 100), (6.0, -1.9, -120)):
        p.one('bumper_car', x, y, turn)
    p.pair('railing', 0, 4.2, across=True).pair('railing', 4.6, 4.2).pair('railing', 4.6, -4.2)


@scene('circus_ground', 'Circus', 'Fairs', 'fair', 'middle', 'grass')
def _(p):
    p.one('circus', 0, 0).row('caravan', 3, 6.4, y=-7.4, same=False).pair('popcorn_cart', 3.4, 6.4).one('ticket_machine', 0, 6.0).pair(HORSE, 7.4, 1.0, 90)


@scene('party_tents', 'Party tents', 'Fairs', 'fair event', 'free', 'grass')
def _(p):
    p.pair('tent_party', 3.2, -3.0, same=False).row('beer_table', 3, 3.8, y=1.8).one('buffet_table', 0, 4.6).pair('crate_bottles', 4.2, 4.6).one('portable_toilet', 8.4, -3.0).one('portable_toilet', 8.4, -1.2)


@scene('festival_stage', 'Festival stage', 'Fairs', 'fair', 'middle', 'grass')
def _(p):
    p.one('stage_large', 0, -5.6).pair('speakers', 7.6, -4.0).one('mixing_desk', 0, 6.4).pair('police_barrier', 1.6, 0.6).pair('police_barrier', 4.6, 0.6).pair('beer_table', 7.0, 4.0).one('generator', 10.4, -6.0)


@scene('children_fair', 'Bouncy castle', 'Fairs', 'fair event', 'free', 'grass')
def _(p):
    p.one('bouncy_castle', -3.6, 0).one('ice_cream_van', 4.6, -2.0).row(GAY_BENCH, 2, 2.6, x=4.4, y=1.8, turn=180).one('balloons', 0.8, 1.4)


@scene('wedding', 'Wedding party', 'Fairs', 'event park', 'free', 'grass', 0.4)
def _(p):
    p.one('dance_floor', 0, 0).one('confetti', 0, 0).one('drum_kit', 0, -6.2).pair('speakers', 3.4, -6.0).one('cake_table', 6.4, -2.0).one('buffet_table', 6.6, 1.4, 90).row('dining', 3, 4.6, y=6.2)


@scene('boxing', 'Boxing ring', 'Fairs', 'fair', 'middle', 'asphalt', 0.5)
def _(p):
    p.one('boxing_ring', 0, 0).pair(LONG_BENCH, 0, 5.0, across=True).pair(LONG_BENCH, 5.0, 0, 90).pair(LONG_BENCH, 0, 6.6, across=True)


@scene('kart_track', 'Kart start', 'Fairs', 'fair karts', 'free', 'asphalt', 0.7)
def _(p):
    p.one('starting_gate', 6.0, 0, 90).grid('go_kart', 3, 2, 3.0, 2.2, x=0.4, same=False).pair('tyre_wall', 0, 3.8, across=True)


@scene('balloon_launch', 'Hot-air balloon', 'Fairs', 'fair', 'middle', 'meadow', 0.4)
def _(p):
    p.one('hot_air_balloon', 0, 0).one('van', 9.0, 3.0, 90).one('gas_bottles', 7.0, -3.0).one('rope_coil', 6.4, -0.6)


# ---------------------------------------------------------------- shops, fuel, traffic

@scene('trolley_bay', 'Shopping trolleys', 'Shops and stations', 'retail', 'wall', 'asphalt', 2)
def _(p):
    c = p.pick('shopping_trolley')
    p.row([c], 5, 1.15, turn=90).pair('railing_white railing_black', 3.4, 0, 90).one(BASKET, 4.4, 0)


@scene('shop_front', 'Goods in front of a shop', 'Shops and stations', 'retail front', 'wall', 'pavement', 1.5)
def _(p):
    p.one('advert_board', -5.2, 0.4).row('pots', 2, 2.8, x=-0.8, same=False).one('stall_clothes stall_shoes stall_hats stall_toys', 4.4, 0)


@scene('petrol_station', 'Petrol station', 'Shops and stations', 'fuel', 'middle', 'concrete')
def _(p):
    p.one('petrol_canopy', 0, 0).one('air_pump', 8.0, -2.0).one('vacuum_station', 8.4, 1.0).one('advert_board', -8.6, 0, 90).pair('=bollard_yellow', 6.8, 4.2)


@scene('small_petrol_station', 'Old pumps', 'Shops and stations', 'fuel', 'free', 'concrete')
def _(p):
    p.pair('petrol_pumps', 0, 3.0, across=True).pair('petrol_pump', 4.6, 0).one('=tyres_stack', 7.4, 2.4).one('air_pump', 7.4, -1.6)


@scene('car_wash_place', 'Car wash', 'Shops and stations', 'fuel', 'free', 'concrete')
def _(p):
    p.one('car_wash', 0, 0).pair('vacuum_station', 6.4, 1.4, 90).one('puddle_medium', 5.6, -1.8).one(BASKET, -5.4, 2.0)


@scene('garage_yard', 'Repair shop', 'Shops and stations', 'fuel commercial', 'wall', 'concrete')
def _(p):
    p.one('car_lift', -4.0, 0).one('engine_hoist', 0.2, 0).one('tyres_stack', 3.0, -0.2).one('tool_box', 0.2, 1.8).one('=tyre', 5.0, 0.4).one('oil', -0.6, 3.0).one('drum_black', 6.8, -0.2)


@scene('station_forecourt', 'Station forecourt', 'Shops and stations', 'station', 'free', 'pavement', 1.5)
def _(p):
    p.row(LONG_BENCH, 3, 5.2, y=-1.4).row(STONE_POT, 2, 5.2, y=-1.4).one('ticket_machine', -8.0, -1.2).one('advert_column', 7.8, -1.0)


@scene('bus_yard', 'Buses in a depot', 'Shops and stations', 'depot industry_large', 'free', 'asphalt')
def _(p):
    p.row('city_bus bus_red_white bus_blue_white bus_green_cream bus_orange_grey bus_teal_white bus_purple_white coach school_bus double_decker minibus', 3, 3.8, down=True, same=False)


@scene('city_works', 'City works depot', 'Shops and stations', 'depot', 'free', 'asphalt')
def _(p):
    p.row('garbage_truck street_sweeper snow_plough fire_engine', 3, 4.6, down=True, same=False).one('heap_salt', 8.4, -3.0).one('grit_box', 7.4, 1.0).one('road_roller', 8.6, 4.2)


@scene('hospital_entrance', 'Ambulances', 'Shops and stations', 'hospital', 'wall', 'asphalt')
def _(p):
    p.row('ambulance', 2, 3.2, turn=90).one('wheelchair', 4.4, -1.0).one('bench_white', -4.6, -1.6).one('defibrillator_post', 4.4, 1.0)


@scene('hospital_garden', 'Hospital garden', 'Shops and stations', 'hospital', 'free', 'grass')
def _(p):
    p.pair('bench_white', 0, 2.8, across=True).one('flowerbed_round', 0, 0).one('wheelchair', 2.6, 2.6).pair(SHADY, 5.0, 0)


# ---------------------------------------------------------------- airfields and barracks

@scene('light_aircraft', 'Light aircraft', 'Airfields and barracks', 'apron_small apron', 'free', 'grass')
def _(p):
    p.one('plane_small', -5.4, 0).one('=biplane', 5.4, 0).one('fuel_bowser', 0, 7.6).one('windsock', -6.4, 7.4)


@scene('gliders', 'Gliders', 'Airfields and barracks', 'apron_small', 'free', 'grass')
def _(p):
    p.pair('glider', 5.2).one('quad_bike', 0, 0).one('windsock', 11.4, -5.0)


@scene('jet_stand', 'Airliner at the stand', 'Airfields and barracks', 'apron', 'middle', 'concrete')
def _(p):
    p.one('jet_red jet_blue jet_green jet_orange jet_teal', 0, 0).one('airstairs', 5.0, 16.4).one('baggage_tug', -4.4, 16.4).one('baggage_carts', -10.4, 16.4).one('baggage_belt', 0, -11.6).one('fire_truck_airport', 14.0, -6.0, 90)


@scene('helicopter_pad', 'Helicopter', 'Airfields and barracks', 'helipad apron', 'middle', 'concrete')
def _(p):
    p.one('helipad', 0, 0).one('helicopter_blue helicopter_yellow helicopter_white helicopter_orange', 0, 0).one('windsock', 7.2, -5.0).one('fuel_bowser', 0, 7.6)


@scene('checkpoint', 'Checkpoint', 'Airfields and barracks', 'barracks', 'free', 'asphalt')
def _(p):
    p.one('gate_booth', 0, 0).one('gate_boom', 4.8, 0).one('spike_strip', 4.8, 2.4).row('concrete_barrier', 3, 3.6, y=-3.0).one('sandbags_nest', -4.4, 0)


@scene('field_camp', 'Field camp', 'Airfields and barracks', 'barracks', 'free', 'grass', 2)
def _(p):
    s = p.colour('tent_olive_{}', 'camo_net_{}', 'crates_military_{}', 'jerrycans_{}')
    p.row([f'tent_olive_{s}'], 2, 7.4, y=-2.4).one([f'camo_net_{s}'], 0, 4.2).one([f'crates_military_{s}'], -5.4, 3.0).one([f'jerrycans_{s}'], -5.2, 5.4).one('tent_medical', 7.4, 3.6)


@scene('motor_pool', 'Army lorries', 'Airfields and barracks', 'barracks', 'free', 'concrete', 2)
def _(p):
    p.row('army_truck', 3, 3.8, down=True).one('=tank tank_desert tank_snow', 9.6, -2.4).one('drums_pallet', 6.4, 3.6).one('watchtower', 11.0, 3.6)


# ---------------------------------------------------------------- roofs

@scene('roof_terrace', 'Roof terrace', 'Roofs', 'roof_home', 'free', 'concrete', 2)
def _(p):
    c = p.colour('parasol_square_{}', 'garden_set_{}')
    p.one('deck_light_large deck_grey_large', 0, 0).one([f'garden_set_{c}'], -1.4, 0).one([f'parasol_square_{c}'], -1.4, 0, over=True).one('lounger', 2.2, 0, 90).row('planter_wood', 3, 2.6, y=-3.3)


@scene('roof_garden', 'Roof garden', 'Roofs', 'roof_home', 'free', 'grass')
def _(p):
    p.row('roof_garden_bed', 2, 4.4, y=-1.6, same=False).row('roof_garden_bed', 2, 4.4, y=1.6, same=False).one('bench_wood', 0, 0)


@scene('solar_field', 'Solar panels in rows', 'Roofs', 'roof', 'free', 'concrete', 3)
def _(p):
    panel = p.pick('solar_3x1 solar_5x1 solar_2x1 solar_row')
    p.row([panel], 4, SIZE[panel][1] + 0.7, down=True)


@scene('air_plant', 'Ventilation plant', 'Roofs', 'roof', 'free', 'concrete', 3)
def _(p):
    unit = p.pick('ac_2x2 ac_3x1 ac_3x2')
    p.pair([unit], 2.9, 0).one('duct_long', 0, 2.9).pair('vent_turbine', 1.2, -2.8)


@scene('roof_access', 'Stair head and tank', 'Roofs', 'roof', 'free', 'concrete', 2)
def _(p):
    p.one('stair_head', -2.6, 0).one('water_tank', 1.8, 0).one('satellite_dish', 4.8, -0.4).one('vent_pipe', 4.8, 1.4)


# ---------------------------------------------------------------- more of everything

@scene('parasol_cafe', 'Café with many parasols', 'Cafés and food', 'plaza front', 'free', 'paving', 2)
def _(p):
    shade = p.pick([k for k in kinds('parasol -parasol_square -parasol_beach_rainbow') if not k.endswith('_small')])
    p.grid('cafe_set_round', 3, 2, 3.4, 3.4).grid([shade], 3, 2, 3.4, 3.4, over=True).pair(POTTED, 5.6, 0).one('advert_board', 0, 3.8)


@scene('brewery_terrace', 'Long tables under square parasols', 'Cafés and food', 'plaza front', 'free', 'setts', 2)
def _(p):
    shade = p.pick('parasol_square')
    p.row('beer_table', 4, 3.7).row([shade], 4, 3.7, over=True).row(POTTED, 5, 3.4, y=2.6)


@scene('street_corner', 'Seats between flower boxes', 'Squares', 'plaza front campus', 'free', 'paving', 2)
def _(p):
    box = p.pick('planter_brick planter_wood planter_stone')
    p.row([box], 3, 4.6).row(BENCH + ' ' + GAY_BENCH, 2, 4.6).one(BASKET, 0, 1.4)


@scene('double_benches', 'Double benches down the middle', 'Squares', 'plaza', 'free', 'setts', 1.5)
def _(p):
    p.row('bench_double', 3, 5.6).row(SLIM, 2, 5.6).pair('bollard -bollard_mooring -bollard_chain', 7.8)


@scene('long_border', 'Long flower borders', 'Squares', 'plaza park', 'free', 'paving', 1.5)
def _(p):
    p.pair('flowerbed_long', 0, 2.2, across=True).row(BENCH, 2, 3.4).pair(BASKET, 4.4)


@scene('scooters', 'Scooters side by side', 'Squares', 'front courtyard campus', 'wall', 'pavement', 1.5)
def _(p):
    p.row('scooter -scooter_electric', 4, 1.3, turn=90, same=False)


@scene('travellers', 'Travellers with luggage', 'Squares', 'station', 'free', 'pavement', 1.5)
def _(p):
    p.one(LONG_BENCH, 0, 0).one('suitcases', -2.6, 0.2).one('suitcases', 1.0, 1.4, 20).one('info_pillar', 3.2, 0)


@scene('police_post', 'Police van on a square', 'Squares', 'station event', 'free', 'pavement', 0.4)
def _(p):
    p.one('police_van', 0, 0).pair('police_barrier', 2.4, 2.2)


@scene('tulip_beds', 'Small beds of one kind each', 'Parks', 'park garden flowerbed', 'free', 'grass', 1.5)
def _(p):
    p.grid([k for k in kinds('patch') if k.endswith('_small') or k in ('patch_tulips', 'patch_lavender')], 4, 2, 1.7, 1.5, same=False).one('bird_bath', 4.6, 0)


@scene('cats_corner', 'Cats in the sun', 'Gardens', 'garden courtyard allotment', 'wall', 'grass', 0.8)
def _(p):
    p.one('bench_wood', 0, 0).one('=cat_orange =cat_black =cat_grey', 1.8, 0.4, 60).one('terracotta_pots', -2.2, 0)


@scene('small_deck', 'Small deck under a gazebo', 'Gardens', 'garden', 'free', 'grass', 1.5)
def _(p):
    p.one('gazebo', 0, 0).one('deck_brown_small deck_grey_small deck_light_small', 0, 3.4).pair(FLOWERS, 2.8, 0.4)


@scene('shed_and_tractor', 'Sheds side by side', 'Gardens', 'allotment garden_large', 'free', 'grass')
def _(p):
    p.pair('shed', 2.4, 0, same=False).one('trailer_small', 6.4, 0).one('lawn_mower', -5.6, 0.4, 90)


@scene('covered_cars', 'Cars under covers', 'Courtyards', 'courtyard commercial', 'free', 'concrete')
def _(p):
    p.row('car_covered', 3, 2.9, turn=90, same=False).one('tyres_stack', 5.6, 0)


@scene('short_containers', 'Small containers', 'Work', 'industry commercial', 'free', 'concrete', 1.5)
def _(p):
    p.row('container_short', 4, 3.4, turn=90, same=False).row('=pallet', 3, 1.8, y=4.6)


@scene('drum_store', 'Drums in rows', 'Work', 'industry industry_large', 'wall', 'concrete')
def _(p):
    p.grid('drum -drum_rusty -drum_fire -drum_kit', 6, 2, 1.25, 1.25, same=False).one('forklift', 6.6, 0, 180)


@scene('small_tanks', 'Small tanks in a tray', 'Work', 'industry_large', 'free', 'concrete')
def _(p):
    p.grid('tank_small', 3, 2, 3.6, 3.6, same=False).one('pump_unit', 7.6, 0)


@scene('grain_silos', 'Double silos and weighbridge', 'Work', 'industry_large farmyard', 'free', 'concrete')
def _(p):
    p.pair('silos_double', 4.4, -2.6, same=True).one('weighbridge', 0, 3.4)


@scene('heavy_plant', 'Heavy machines in a line', 'Work', 'site', 'free', 'dirt', 1.5)
def _(p):
    p.row('bulldozer wheel_loader mini_digger road_roller', 3, 4.6, down=True, same=False).one('fuel_bowser', 9.0, 0, 90)


@scene('lifting', 'Mobile crane and platform', 'Work', 'site industry_large', 'free', 'gravel')
def _(p):
    p.one('mobile_crane', 0, -2.4).one('cherry_picker', 0, 2.4).one('steel_beams', 8.0, 2.4).row('barrier_water', 4, 2.6, y=5.4, same=False)


@scene('flatbeds', 'Loaded flatbeds', 'Work', 'industry_large site', 'free', 'asphalt')
def _(p):
    p.row('flatbed_bricks flatbed_drums flatbed_hay flatbed_pipes', 3, 3.6, down=True, same=False)


@scene('breakdown_service', 'Breakdown service', 'Shops and stations', 'commercial fuel', 'free', 'asphalt')
def _(p):
    p.one('tow_truck', 0, -2.0).one('car_transporter', 0, 2.2)


@scene('post_depot', 'Post vans', 'Shops and stations', 'commercial', 'free', 'asphalt')
def _(p):
    p.row('post_van', 3, 3.0, turn=90).pair('post_box_square', 5.6)


@scene('bulk_boxes', 'Bulk goods in heaps', 'Work', 'industry_large depot nursery', 'free', 'concrete')
def _(p):
    p.row([k for k in kinds('heap') if not k.endswith('_big') and k not in ('heap_snow', 'heap_leaves')], 4, 5.0, same=False).one('wheel_loader', 0, 5.0)


@scene('racing_paddock', 'Racing cars', 'Fairs', 'karts fair', 'free', 'asphalt', 0.5)
def _(p):
    p.grid('racing_car', 3, 2, 6.2, 2.8, same=False).pair('tyre_wall', 0, 4.4, across=True).one('tool_box', 10.2, 0)


@scene('striped_tents', 'Striped tents', 'Fairs', 'fair event', 'free', 'grass')
def _(p):
    p.pair('tent_round', 4.0, 0, same=False).row(LONG_BENCH, 2, 5.0, y=4.6, turn=180)


@scene('tennis_corner', 'Tennis court corner', 'Sport', 'pitchside', 'wall', 'grass')
def _(p):
    p.one('umpire_chair', 0, 0).pair(BENCH, 2.6).one('balls_basket', 4.8, 0)


@scene('pool_tower', 'Diving tower', 'Water', 'pool', 'free', 'paving')
def _(p):
    p.one('diving_tower', 0, -4.4).one('=pool', 0, 1.0).pair('life_ring', 5.6, 0)


@scene('small_boats', 'Boats pulled ashore', 'Water', 'quay beach', 'free', 'gravel')
def _(p):
    p.row('boat_dinghy boat_pedal boat_jetski', 3, 2.6, turn=90, same=False).one('life_ring', 4.8, 0)


@scene('winter_army', 'Winter camp', 'Airfields and barracks', 'barracks', 'free', 'grass', 0.7)
def _(p):
    p.one('tent_olive', -4.4, 0).one('camo_net', 4.4, 0).one('crates_military', -7.0, 4.6).one('army_truck army_truck_snow', 0, 5.4)


@scene('roof_lights', 'Skylights in a row', 'Roofs', 'roof', 'free', 'concrete', 1.5)
def _(p):
    light = p.pick('skylight_long skylight_pyramid skylight_dome skylight_gable_medium skylight_gable_wide')
    p.row([light], 3, SIZE[light][0] + 1.4)


@scene('solar_blocks', 'Blocks of solar panels', 'Roofs', 'roof', 'free', 'concrete', 2)
def _(p):
    panel = p.pick('solar_2x2 solar_2x3 solar_3x2 solar_3x3 solar_5x2 solar_5x3')
    p.pair([panel], 0, SIZE[panel][1] / 2 + 0.5, across=True)


@scene('roof_units', 'Air units and ducts', 'Roofs', 'roof', 'free', 'concrete', 2)
def _(p):
    unit = p.pick('ac_unit ac_unit_double ac_1x2 ac_1x3 ac_4x1 ac_4x2')
    gap = SIZE[unit][0] / 2 + 0.6
    p.pair([unit], gap).one('duct duct_short', 0, SIZE[unit][1] / 2 + 1.6)


@scene('roof_mast', 'Masts and dishes', 'Roofs', 'roof', 'free', 'concrete', 0.6)
def _(p):
    p.one('antenna_mast satellite_large', 0, 0).pair('satellite_dish', 3.4)


# ---------------------------------------------------------------- where every kind of a thing comes in its turn

@scene('snowy_broadleaves', 'Snowed-in broad-leaved trees', 'Markets', 'winter', 'free', 'grass')
def _(p):
    line(p, 'tree_ash_snow tree_hornbeam_snow tree_elm_snow tree_rowan_snow tree_hazel_snow', 6.0, y=-6.0)
    line(p, 'tree_aspen_snow tree_locust_snow tree_sycamore_snow tree_pear_snow tree_fig_snow', 6.0)
    line(p, 'tree_mulberry_snow tree_tulip_tree_snow tree_ginkgo_snow tree_catalpa_snow tree_oak_red_snow', 6.0, y=6.0)
    p.one('=tree_whitebeam_snow', 15.0, -3.0).one('=tree_snowy', 15.0, 3.0).one('=tree_juniper_small_snow', -15.0, -3.0).one('=tree_bare_snow', -15.0, 3.0).pair('=heap_snow', 6.0, 3.0)


@scene('snowy_conifers', 'Snowed-in conifers', 'Markets', 'winter', 'free', 'grass')
def _(p):
    for j, size in enumerate(('small', 'medium', 'large')):
        line(p, ' '.join(f'tree_{kind}_{size}_snow' for kind in ('pine', 'cedar', 'douglas', 'juniper', 'thuja', 'yew')), 5.6, y=(j - 1) * 5.6)
    p.one('=tree_fir_snow_a', 16.8, -2.8).pair('=ice_patch', 5.6, 2.8).one('=hail', 0, -2.8)


@scene('rug_seller', 'Rug sellers', 'Markets', 'market fair', 'free', 'setts', 0.7)
def _(p):
    line(p, 'stall_rugs_red stall_rugs_green stall_rugs_blue stall_rugs_yellow', 5.2, y=-1.8).one('rug', 0, 1.0).pair('=stall_pottery', 4.9, 2.4, 180)


@scene('delicatessen', 'Delicatessen stalls', 'Markets', 'market fair', 'free', 'setts', 0.7)
def _(p):
    line(p, 'stall_bread stall_cheese stall_berries_red', 5.2, y=-3.0)
    for name, x in zip('stall_olives_green stall_olives_blue stall_jam_green'.split(), (-5.2, 0, 5.2)):
        p.one([name], x, 3.0, 180)


@scene('sunbathing_lawn', 'Parasols on the lawn', 'Water', 'beach pool', 'free', 'grass')
def _(p):
    line(p, 'parasol_lime_small parasol_sky_small parasol_brown_small parasol_cream_small parasol_navy_small parasol_wine_small', 3.4, over=True)
    line(p, 'parasol_red parasol_cream parasol_blue parasol_yellow parasol_grey parasol_teal parasol_brown', 3.4, y=4.8, over=True)
    for i in range(6):
        p.one('towel', (i - 2.5) * 3.4, 1.0, 90)
    for i in range(7):
        p.one('towel', (i - 3) * 3.4, 6.0, 90)


@scene('volley_sand', 'Fresh sand by the water', 'Water', 'beach', 'free', 'sand', 0.6)
def _(p):
    for j in range(2):
        line(p, f'sand_patch_{j * 3 + 1} sand_patch_{j * 3 + 2} sand_patch_{j * 3 + 3}', 3.4, y=(j - 0.5) * 2.6)
    p.one('sandcastle', 0, 0).pair('beach_ball', 5.4, 0)


@scene('quad_hire', 'Quad bikes for hire', 'Fairs', 'fair camp', 'free', 'gravel', 0.8)
def _(p):
    line(p, 'quad_bike quad_bike_blue quad_bike_orange quad_bike_black quad_bike_green quad_bike_yellow', 2.2, turn=90).one('tyre_wall', 0, -2.6).one('advert_board', 0, 2.8)


@scene('works_yard', 'Municipal lorries', 'Shops and stations', 'industry_large depot', 'free', 'asphalt', 0.5)
def _(p):
    line(p, 'garbage_truck snow_plough fire_engine_yellow', 5.0, down=True).row('dumpster', 3, 3.0, x=7.6, down=True)


@scene('small_stage', 'Small stage with benches', 'Fairs', 'fair event market', 'free', 'grass', 0.8)
def _(p):
    p.one('=stage_small', 0, -4.6).grid([p.pick(LONG_BENCH)], 2, 3, 4.2, 1.8, y=1.6, turn=180)


@scene('lawn_tennis', 'Net on the lawn', 'Sport', 'recreation garden_large', 'free', 'grass', 0.25)
def _(p):
    p.one('=tennis_net', 0, 0).pair(BENCH, 7.0, 0, 90)


@scene('old_garden_set', 'Garden table by the hedge', 'Gardens', 'garden', 'free', 'grass')
def _(p):
    p.one('=garden_set', 0, 0).one('=parasol_square_sky', 0, 0, over=True).pair('terracotta_pots', 3.0, -0.6).one('hedge_long', 0, -2.6)


@scene('boat_graveyard', 'Old boat on the shore', 'Water', 'quay', 'free', 'grass', 0.3, 1)
def _(p):
    p.one('=boat_wreck', 0, 0).pair('=bollard_mooring', 4.4, 0).one('rope_coil', 0, 2.2)


@scene('harbour_light', 'Harbour light', 'Water', 'quay', 'free', 'gravel', 0.25, 1)
def _(p):
    p.one('=lighthouse', 0, 0).pair('=bollard_mooring', 3.4, 0.8).one('life_ring', -3.4, -0.8)


@scene('field_works', 'Field works', 'Airfields and barracks', 'barracks', 'free', 'dirt', 1.5)
def _(p):
    p.one('=tank_grey', 0, 0).row('=sandbags_wall', 2, 5.0, y=-4.4).row('=tank_trap', 4, 3.0, y=-6.8).one('=scorch', 7.4, 0).one('=scorch', -7.4, 0)


@scene('tent_village', 'Tents in two rows', 'Camping', 'camp', 'free', 'grass')
def _(p):
    line(p, 'tent_orange tent_blue tent_yellow tent_purple', 4.6, y=-3.2, turn=90)
    line(p, 'tent_grey tent_teal tent_brown tent_pink tent_lime', 4.6, y=3.2, turn=-90).row('log_seats', 1, 1)


@scene('bedding_show', 'Flower beds in rows', 'Parks', 'park plaza', 'free', 'grass', 0.5)
def _(p):
    line(p, ' '.join(f'flowerbed_strip_{c}_v' for c in 'red_white blue_white purple_yellow pink orange white sunset'.split()), 2.6).pair(BENCH, 10.0, 0, 90)


@scene('two_circuses', 'Circus in teal and cream', 'Fairs', 'fair', 'middle', 'grass')
def _(p):
    p.one('=circus_teal_cream', 0, 0).pair('=sawdust', 7.0, 5.0).pair('caravan', 9.4, -2.0, 90, same=False)


@scene('pink_circus', 'Circus in pink and white', 'Fairs', 'fair', 'middle', 'grass')
def _(p):
    p.one('=circus_pink_white', 0, 0).pair('=sawdust', 7.0, 5.0).pair('popcorn_cart', 3.4, 6.4)


@scene('steel_pipes', 'Pipework of steel', 'Roofs', 'roof', 'free', 'concrete', 0.7)
def _(p):
    p.one('=pipe_cross_steel', 0, 0).pair('=pipe_vertical_steel', 0, 4.0, across=True).pair('=pipe_end_steel', 2.4, 0, 0)


@scene('upright_ducts', 'Ducts in a row', 'Roofs', 'roof', 'free', 'concrete', 0.7)
def _(p):
    p.one('=duct_long_v', 0, 0).pair('=duct_short_v', 2.2, 0).pair('=duct_long_v', 4.4, 0)


@scene('long_skylights', 'Long skylights', 'Roofs', 'roof', 'free', 'concrete', 0.7)
def _(p):
    p.row('=skylight_gable_xl', 2, 3.6, down=True)


@scene('air_show_jets', 'Airliner on show', 'Airfields and barracks', 'airshow', 'middle', 'concrete', 3)
def _(p):
    p.one('=jet_red =jet_blue =jet_green =jet_orange =jet_teal', 0, 0).one('=jet_bridge', 17.0, -5.0).one('=airstairs', 0, 11.6).one('=runway_lights', 0, 14.0)


@scene('air_show_service', 'Airport vehicles', 'Airfields and barracks', 'airshow', 'free', 'concrete')
def _(p):
    line(p, 'fire_truck_airport baggage_carts baggage_belt baggage_tug', 4.6, down=True).one('=radar', 9.0, 0)


@scene('air_show_small', 'Light aircraft in a row', 'Airfields and barracks', 'airshow', 'free', 'grass')
def _(p):
    line(p, 'plane_small plane_small_orange plane_small_blue plane_small_yellow plane_small_black', 11.6)


@scene('air_show_helicopters', 'Helicopters in a row', 'Airfields and barracks', 'airshow', 'free', 'grass')
def _(p):
    line(p, 'helicopter helicopter_green helicopter_black', 11.0)


@scene('flea_tables', 'Three flea market tables', 'Markets', 'flea market event', 'free', 'setts', 1.5)
def _(p):
    p.row('flea_china flea_records flea_lamps flea_toys flea_books', 3, 5.2, y=-0.6, same=False).one('flea_boxes', -2.6, 2.4).one('armchair', 2.6, 2.4)


@scene('stall_quartet', 'Four stalls back to back', 'Markets', 'flea fair market', 'free', 'setts', 1.2)
def _(p):
    goods = p.pick(sorted({name.rsplit('_', 1)[0] for name in SIZE if name.startswith('stall_') and name.endswith('_yellow')}))
    for (colour, side) in zip(('red', 'green', 'blue', 'yellow'), (-1, 1, -1, 1)):
        p.one([f'{goods}_{colour}'], 2.6 if colour in ('blue', 'yellow') else -2.6, 1.9 * side, 0 if side > 0 else 180)


@scene('small_circus', 'Little circus tent', 'Fairs', 'fair', 'middle', 'grass')
def _(p):
    p.one('=circus_tent', 0, 0).pair('caravan', 9.4, -2.0, 90, same=False).one('ticket_machine', 0, 7.0)


@scene('navy_circus', 'Circus in navy and cream', 'Fairs', 'fair', 'middle', 'grass')
def _(p):
    p.one('=circus_navy_cream', 0, 0).pair('=sawdust', 7.0, 5.0).pair('ticket_machine', 2.4, 6.4)


@scene('blue_circus', 'Circus in blue and white', 'Fairs', 'fair', 'middle', 'grass')
def _(p):
    p.one('=circus_blue_white', 0, 0).pair('=sawdust', 7.0, 5.0).pair('candy_floss_cart', 3.4, 6.4)


@scene('air_show_colours', 'Three light aircraft', 'Airfields and barracks', 'airshow', 'free', 'grass')
def _(p):
    line(p, 'plane_small_purple plane_small_green plane_small_orange', 11.6)


@scene('air_show_garden', 'Beer garden for spectators', 'Airfields and barracks', 'airshow', 'free', 'grass')
def _(p):
    p.row('beer_table', 6, 3.4, y=-2.2).row('beer_table', 6, 3.4, y=2.2)
    line(p, 'parasol_sky parasol_purple parasol_wine parasol_lime parasol_navy parasol_cream', 3.4, y=-2.2, over=True)
    line(p, 'parasol_teal parasol_grey parasol_blue parasol_yellow parasol_orange parasol_red', 3.4, y=2.2, over=True)
