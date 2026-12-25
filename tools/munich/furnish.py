"""Puts things where they stand in a real city. KINDS are the names of data/props.json in the order that the packs count them."""
import math
import os
import random

import numpy as np
import shapely
from PIL import Image, ImageDraw

import hedges
import overhead
import rooftops
import streets
from area import CITY, EAST, LAT, LON, NORTH, PACK, ROOT
from houses import HOME
from plan import KINDS, PROPS, SIZE, every as kinds
from scenery import HOUSE, PATH, PUBLIC, RAIL, ROAD, THING, WATER, Scenery

NUMBER = {name: index for index, name in enumerate(KINDS)}

CELL = 0.5
EDGE = 40

TREES = kinds('tree')


def having(words, taken=()):
    return [kind for kind in TREES if any(word in kind for word in words.split(' ')) and not any(kind in other for other in taken)]


ODD = having('fallen')
SNOWY = having('snow', (ODD,))
AUTUMN = having('autumn', (SNOWY, ODD))
PALMS = having('palm')
# Snow lies only where winter is staged.
BARE = ['tree_bare_a' if name == 'tree_bare_snow' else name for name in having('bare dead')]
CONIFERS = having('pine cedar douglas juniper thuja yew spruce fir_ larch christmas', (SNOWY, AUTUMN))
FRUIT = having('apple plum pear cherry peach orange lemon olive almond fig mulberry walnut', (SNOWY, AUTUMN))
BLOSSOM = having('magnolia jacaranda hawthorn laburnum crape flame tulip', (SNOWY, AUTUMN, FRUIT))
BROAD = [kind for kind in TREES if not any(kind in other for other in (ODD, SNOWY, AUTUMN, PALMS, BARE, CONIFERS, FRUIT, BLOSSOM))]

BUSHES = 'bush -bush_snowy -bush_dry'
BEDS = 'bed_salad bed_carrots bed_tomatoes bed_herbs bed_strawberries bed_peppers bed_aubergines bed_pumpkins bed_beans bed_radishes bed_chillies bed_cucumbers bed_beetroot bed_courgettes'
HEAPS = 'heap_coal heap_compost heap_salt heap_bark heap_red_sand heap_chippings heap_grain heap_sawdust heap_ash heap_turf heap_soil heap_sand heap_gravel'
BOATS = kinds('boat -boat_wreck -boat_trailer -boat_barge -boat_jetski')
RAILS = 'rails_stack sleepers_stack handcar buffer_stop level_crossing_gate rail_track_tram pallet_stack container containers_stack'
WOODS = 'log -log_truck -log_seats log_birch branches stump log_pile rock_mossy heap_leaves tree_fallen fern deer fox mud leaves tree_dead bush_dry'
# Lies flat on the ground, so cars roll over it.
DIRTY = 'puddle oil crack asphalt_patch litter -litter_bin leaves tyre_marks'
WORN = 'asphalt_patch crack'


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

    def cells(self, length, width, x, y, angle):
        n, inside = self.mask(length, width, angle)
        cx, cy = int((x - self.x) / CELL), int((y - self.y) / CELL)
        if cx < n or cy < n or cx + n >= self.size or cy + n >= self.size:
            return None
        return self.map[cy - n:cy + n + 1, cx - n:cx + n + 1], inside

    def free(self, length, width, x, y, angle, bad):
        found = self.cells(length, width, x, y, angle)
        return found is not None and not (found[0][found[1]] & bad).any()

    def cover(self, length, width, x, y, angle, mark):
        found = self.cells(length, width, x, y, angle)
        if found is not None:
            found[0][found[1]] |= mark

    def set(self, name, x, y, angle, mark, raised=False):
        """Without looking whether there is room."""
        if mark:
            length, width = SIZE[name]
            if PROPS[name].get('canopy'):
                length = width = min(length, 1.2)
            self.cover(length, width, x, y, angle, mark)
        self.pack.props.append((NUMBER[name] * 2 + int(raised), x, y, angle))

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
    room.draw([pack.jetties], PATH)
    room.draw([line.buffer(2.2) for line in ([G['rails'][i]['line'] for i in pack.near(G['rails_tree'])] + [G['trams'][i]['line'] for i in pack.near(G['trams_tree'])])], RAIL)
    # Cars that stand somewhere keep their place.
    room.draw([shapely.box(x - 2.4, y - 2.4, x + 2.4, y + 2.4) for x, y, _ in pack.cars], THING)
    room.draw(houses, HOUSE)
    # Trees stand where they really stand, each with a trunk of its own (bake.plant). Nothing else fits there.
    for x, y, _, crown, kind in pack.trees:
        wide = crown if kind == hedges.KIND else 1.1
        room.cover(wide, wide, x, y, 0, THING)
    room.draw([line.buffer(wide / 2 + 0.2, cap_style='flat') for line, wide in pack.hedges], THING)
    room.draw([pack.scrub], THING)
    # Whether every hedge and every bush was measured. Then none is made up.
    pack.known = bool(G['heights']) and pack.look is not None
    room.draw([pack.front, *pack.footways.values(), *(shape for name in ('pedestrian', 'plaza') for shape in pack.zones.get(name, []))], PUBLIC)
    overhead.hang(pack, G, room, G['signs'])
    zones = pack.zones
    dug = open_sites(pack, G, room, houses)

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

    def clumps(words, shape, count):
        """Groups of two or three kinds that grow together."""
        if shape.is_empty:
            return
        x0, y0, x1, y1 = shape.bounds
        a0, b0, a1, b1 = max(x0, pack.x), max(y0, pack.y), min(x1, pack.x + PACK), min(y1, pack.y + PACK)
        if a0 >= a1 or b0 >= b1:
            return
        count *= (a1 - a0) * (b1 - b0) / max((x1 - x0) * (y1 - y0), 1)
        count = int(count) + (roll.random() < count % 1)
        shapely.prepare(shape)
        for _ in range(count):
            place = random_point(shape, roll)
            if place is None or not (pack.x <= place[0] < pack.x + PACK and pack.y <= place[1] < pack.y + PACK):
                continue
            mix = [pick(words) for _ in range(roll.choice((1, 2, 2, 3)))]
            step = max(max(SIZE[name]) for name in mix) * 0.85
            for k in range(roll.randint(4, 9)):
                # Outwards in a spiral, as gardeners set them.
                turn, away = k * 2.4, step * math.sqrt(k)
                x, y = place[0] + math.cos(turn) * away, place[1] + math.sin(turn) * away
                if shapely.contains_xy(shape, x, y):
                    room.put(mix[k % len(mix)], x, y, roll.uniform(0, math.tau), 255, 0)

    def shapes(*names):
        return [part for name in names for shape in zones.get(name, []) for part in shapely.get_parts(shape) if part.geom_type == 'Polygon']

    scenery = Scenery(pack, room, direction)
    events(pack, scenery)
    street_things(pack, G, room, noise, points, nudge, pick, scenery)

    for part in dug:
        border(pack, room, '=fence_mesh =barrier_red', part, 0.94)
        inner = part.buffer(-0.7)
        scenery.fill('site_small', inner, 36 if part.area < 150 else 160, gap=0.4, chance=1, tries=5)
    arrange(pack, G, zones, shapes, points, scenery, noise)
    for name in ('cemetery', 'grave_yard'):
        for shape in shapes(name):
            grid('grave', shape, 2.9, 4.4, 0.8)
    for shape in shapes('allotments'):
        allotment(shape, grid, clumps, pack.planted, pack.known)
    for shape in shapes('plant_nursery', 'greenhouse_horticulture'):
        grid('greenhouse polytunnel', shape, 9, 9, 0.7)
    if not pack.planted:
        for shape in shapes('orchard'):
            grid(FRUIT, shape, 8, 8, 0.9)
    for shape in shapes('pitch'):
        pitch(pack, room, shape, pick, strew)
    # What grew there by itself may stand anywhere, but in groups.
    for name, per in (('park', 1100), ('garden', 420), ('scrub', 1400 if pack.look is not None else 90), ('shrubbery', 90), ('cemetery', 1500), ('heath', 700), ('zoo', 1500)):
        for shape in shapes(name) if not pack.known else ():
            clumps(BUSHES, shape.buffer(-1), shape.area / per)
    for name, words, per in (('park', 'patch', 2600), ('meadow', 'patch', 5200), ('heath', 'fern grass_tuft grass_dry bush_dry', 500), ('shingle', 'rock_sand pebbles rocks_group rock', 900)):
        for shape in shapes(name):
            clumps(words, shape.buffer(-1), shape.area / per)
    for shape in shapes('quarry'):
        strew(HEAPS, shape.buffer(-3), shape.area / 420)
    for shape in shapes('flowerbed'):
        grid('patch', shape, 1.7, 1.6)
    for shape in shapes('substation'):
        grid('transformer', shape, 6, 6, 0.8)
    for shape in shapes('farmland'):
        if shape.area > 4000 and noise(round(shape.centroid.x), 5) < 0.22:
            # A corner of the field with something sown in rows.
            c = shape.representative_point()
            crop = roll.choice(kinds('field'))
            grid([crop], shape.intersection(c.buffer(26)), 4, 4, 1, gap=-0.1)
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
    afloat(pack, G, room, roll)
    # Birds and water lilies keep to the bank.
    for shape in shapes('water', 'lake', 'pond', 'reservoir', 'basin'):
        if shape.area > 600:
            bank = shape.buffer(-1).difference(shape.buffer(-9))
            strew('water_lilies', bank, bank.area / 420, bad=255 & ~WATER, gap=1)
            strew('ducks ducks swans', bank, bank.area / 700, bad=255 & ~WATER, gap=1)
    for shape in shapes('river'):
        bank = shape.buffer(-2).difference(shape.buffer(-12))
        strew('ducks ducks swans', bank, bank.area / 2200, bad=255 & ~WATER)
    for shape in shapes('wood', 'forest'):
        strew(WOODS, shape.difference(pack.clearing), shape.area / 900)
        if shape.area > 30000:
            strew('columns_ancient ruin campfire plane_wreck well', shape, 0.35)
    for shape in shapes('pedestrian', 'plaza'):
        strew(DIRTY, shape, shape.area / 900, gap=0, mark=0)
    for shape, name in [G['areas'][index] for index in pack.near(G['areas_tree'])]:
        if name in ('storage_tank', 'silo'):
            strew('tank_steel tank_white silo', shape, 1)
    gardens(pack, G, room, scenery, grid, roll)
    pack.dormers = rooftops.survey(pack, G, room, scenery, roll) if pack.look else []
    trains(pack, G, room, noise, roll)
    seldom(pack, zones, strew, roll)
    slow = pack.main.difference(pack.fast) if not pack.fast.is_empty else pack.main
    strew(DIRTY, slow, slow.area / 900, bad=0, gap=0, mark=0)
    # Nothing stays lying on a motorway, but it gets mended.
    strew(WORN, pack.fast, pack.fast.area / 4000, bad=0, gap=0, mark=0)


# Where something is on, in degrees of latitude and longitude: market halls, fairs, Christmas markets, an airfield with a museum of aircraft (nothing flies from the one in Heidelberg any more).
# Places, no names. Then reach in metres and what it is.
EVENTS = {
    'munich': [(48.1351, 11.5763, 45, 'market'), (48.1373, 11.5755, 34, 'christmas'), (48.1298, 11.5507, 55, 'flea'), (48.1313, 11.5497, 230, 'fair'), (48.1303, 11.5462, 120, 'christmas'), (48.1731, 11.5561, 90, 'winter'),
          (48.1525, 11.5925, 45, 'christmas'), (48.1289, 11.6035, 35, 'market'), (48.1586, 11.5858, 30, 'christmas'), (48.1346, 11.6925, 120, 'fair'), (48.1190, 11.5400, 40, 'market'), (48.2405, 11.5590, 170, 'airshow')],
    'heidelberg': [(49.4105, 8.7062, 32, 'christmas'), (49.4120, 8.7101, 28, 'christmas'), (49.4116, 8.7118, 24, 'christmas'), (49.4098, 8.6936, 40, 'christmas'), (49.4124, 8.7134, 34, 'winter'),
                   (49.3836, 8.6676, 40, 'flea'), (49.3829, 8.6668, 110, 'fair'), (49.3842, 8.5722, 45, 'christmas'), (49.4079, 8.6900, 30, 'market'), (49.4735, 8.6085, 28, 'market'), (49.4720, 8.6590, 60, 'fair')],
}[CITY]


# Castles and palaces with their grounds: no solar panels, pools or trampolines there. Latitude, longitude, reach in metres.
OLD = {
    'munich': [(48.1583, 11.5036, 330), (48.1414, 11.5790, 130), (48.2487, 11.5682, 260), (48.2443, 11.5552, 90)],
    'heidelberg': [(49.4106, 8.7158, 190), (49.3838, 8.5700, 190)],
}[CITY]


def is_old(shape):
    c = shape.centroid
    return any(math.dist((c.x, c.y), ((lon - LON) * EAST, (LAT - lat) * NORTH)) < reach for lat, lon, reach in OLD)


def events(pack, scenery):
    for lat, lon, reach, what in EVENTS:
        disc = shapely.Point((lon - LON) * EAST, (LAT - lat) * NORTH).buffer(reach)
        disc = disc.intersection(shapely.box(pack.x, pack.y, pack.x + PACK, pack.y + PACK))
        if disc.area < 60:
            continue
        scenery.centre(what, disc, bad=255 & ~PUBLIC & ~PATH)
        scenery.each(what, disc, bad=255 & ~PUBLIC & ~PATH)
        if what in ('fair', 'christmas', 'airshow') and reach > 60:
            scenery.fill(what, disc, 1500 if what == 'airshow' else 900, stands=('middle',), bad=255 & ~PUBLIC & ~PATH, gap=3, turns=(0, 1))
        scenery.fill(what, disc, {'fair': 190, 'airshow': 700}.get(what, 90), bad=255 & ~PUBLIC & ~PATH, gap=1.4, chance=1, tries=6)


# Which zones ask for which arrangements, and how many square metres belong to each of them.
USES = [('playground', 'playground', 130), ('farmyard', 'farmyard', 420), ('animal_keeping', 'pasture', 260), ('zoo', 'pasture', 700), ('construction', 'site', 300), ('brownfield', 'junk', 520),
        ('landfill', 'junk', 900), ('camp_site', 'camp', 190), ('military', 'barracks', 1700), ('barracks', 'barracks', 1200), ('range', 'barracks', 5000), ('theme_park', 'fair', 420), ('water_park', 'pool', 420),
        ('stadium', 'stadium', 900), ('track', 'track', 900), ('recreation_ground', 'recreation', 1700), ('meadow', 'meadow', 9000), ('garden', 'garden', 420), ('school', 'school', 700), ('schoolyard', 'school', 260),
        ('kindergarten', 'kindergarten', 230), ('hospital', 'hospital', 1500), ('plant_nursery', 'nursery', 260), ('apron', 'apron_small', 2600), ('works', 'depot', 700), ('garages', 'depot', 3000),
        ('cemetery', 'cemetery', 1300), ('grave_yard', 'cemetery', 900), ('allotments', 'allotment', 330), ('driving_range', 'golf', 1500), ('golf_course', 'golf', 9000), ('retail', 'retail', 520),
        ('commercial', 'commercial', 620), ('industrial', 'industry', 480), ('sand', 'beach', 110), ('beach', 'beach', 70), ('driving_school', 'karts', 420), ('university', 'campus', 1100), ('college', 'campus', 800),
        ('education', 'campus', 1100), ('park', 'park', 1300), ('village_green', 'park', 700), ('orchard', 'pasture', 2600), ('dog_park', 'park', 900), ('pedestrian', 'plaza', 260), ('plaza', 'plaza', 260)]
WALLED = {'front', 'plaza', 'industry', 'commercial', 'retail', 'courtyard', 'school', 'campus', 'site', 'junk', 'depot', 'farmyard', 'garden', 'garden_large', 'allotment', 'stadium', 'golf', 'hospital', 'fuel', 'station'}


def arrange(pack, G, zones, shapes, points, scenery, noise):
    """Whole arrangements: first what a place is about, then what leans against walls, then rows of the rest."""
    roll = scenery.roll
    solid = 255 & ~PATH & ~PUBLIC
    houses = [G['houses'][index] for index in pack.houses]
    tree = shapely.STRtree(houses) if houses else None
    front = pack.front
    if tree is not None and not front.is_empty:
        shapely.prepare(front)
        for k in tree.query(front, predicate='dwithin', distance=1):
            scenery.along('front', houses[k], bad=solid, within=None, chance=0.42, most=3, pause=6)
    for x, y in points('subway_station'):
        for away, turn in ((0, 0), (12, 0), (12, 2), (12, 1), (12, 3), (20, 0.5), (20, 2.5)):
            if scenery.attempt('station', ('free',), x + math.cos(turn * math.pi / 2) * away, y + math.sin(turn * math.pi / 2) * away, round(roll.random() * 4) * math.pi / 2, solid, 1):
                break
    for x, y in points('fuel'):
        # Entries lie anywhere on the forecourt, often on the shop.
        straight = direction(houses[tree.nearest(shapely.Point(x, y))]) if tree is not None else 0.0
        around = [(x + math.cos(turn * math.pi / 4) * away, y + math.sin(turn * math.pi / 4) * away) for away in (0, 8, 14, 20, 27) for turn in range(8 if away else 1)]
        for stands in (('middle',), ('free',)):
            if any(scenery.attempt('fuel', stands, px, py, straight, solid, 0.5, tries=1, turns=(0, 1)) for px, py in around):
                break
    for name, use, per in USES:
        for shape in shapes(name):
            if shape.area < 25:
                continue
            inner = shape.buffer(-0.6)
            if inner.is_empty:
                continue
            if use == 'garden' and is_old(inner):
                use, per = 'park', 1300
            for part in shapely.get_parts(inner):
                if part.area < 20:
                    continue
                if use in ('plaza', 'park', 'campus', 'cemetery', 'pasture', 'camp', 'fair', 'site', 'beach'):
                    scenery.centre(use, part, bad=255 & ~PUBLIC & ~PATH)
                    if part.area > 9000 and use in ('park', 'fair', 'site', 'beach'):
                        scenery.fill(use, part, 9000 if use == 'park' else 2600, stands=('middle',), gap=3, turns=(0, 1), chance=0.7)
                if use in WALLED and tree is not None:
                    chance = {'industry': 0.5, 'retail': 0.5, 'commercial': 0.45}.get(use, 0.4)
                    for k in tree.query(part, predicate='intersects'):
                        scenery.along(use, houses[k], chance=chance, most=4, pause=4)
                if use == 'industry' and part.area > 20000:
                    scenery.fill('industry_large', part, 2600, gap=3, tries=4)
                if use == 'plaza' and tree is not None:
                    for k in tree.query(part, predicate='dwithin', distance=1):
                        scenery.along('front', houses[k], bad=solid, chance=0.42, most=3, pause=6)
                scenery.fill(use, part, per, bad=255 & ~PUBLIC & ~PATH, gap=2.4 if use in ('industry', 'commercial', 'site', 'junk') else 1.4, chance=0.8, tries=3)
                if use == 'garden' and part.area > 500:
                    scenery.fill('garden_large', part, 1500)
    for shape in shapes('retail'):
        if shape.area > 2500:
            scenery.fill('fuel', shape.buffer(-1), 5200, stands=('middle', 'free'), gap=2, chance=0.6)
    if zones.get('apron'):
        for shape in shapes('apron'):
            if shape.area > 5000:
                scenery.fill('apron', shape.buffer(-2), 3200, stands=('middle', 'free'), gap=4)
    for shape in shapes('helipad'):
        p = shape.centroid
        scenery.attempt('helipad', ('middle',), p.x, p.y, 0, HOUSE | ROAD, 0, turns=(0,), tries=1)
    for shape in shapes('swimming_pool'):
        around = shape.buffer(9).difference(shape.buffer(0.8))
        for part in shapely.get_parts(around)[:1]:
            scenery.fill('beach' if shape.area > 400 else 'pool', part, 70, stands=('free',), chance=0.5)
    for shape in shapes('pitch'):
        if shape.area > 450:
            box = shape.buffer(0.5)
            if box.geom_type == 'Polygon':
                scenery.along('pitchside', box, chance=0.3, most=2, away=1.2)
    for shape in shapes('water', 'lake', 'pond', 'reservoir', 'basin'):
        if shape.area > 2500:
            shore(shape, scenery)
    # Yards inside blocks, in line with the houses around them.
    blocks = [G['blocks'][index] for index in pack.near(G['blocks_tree'])]
    for block in blocks:
        c = block.centroid
        if not (pack.x <= c.x < pack.x + PACK and pack.y <= c.y < pack.y + PACK):
            continue
        near = [houses[k] for k in tree.query(block, predicate='intersects')] if tree is not None else []
        yard = block.buffer(-3).difference(shapely.union_all(near, grid_size=0.01).buffer(0.8)) if near else block.buffer(-3)
        # Nobody has a sandpit behind an office or a court of law.
        built = {}
        for k in (tree.query(block, predicate='intersects') if tree is not None else ()):
            index = pack.houses[k]
            built[G['house'][index][0]] = built.get(G['house'][index][0], 0) + G['house_area'][index]
        lived_in = built.get(HOME, 0) > 0.55 * sum(built.values()) and not (near and is_old(block))
        for part in shapely.get_parts(yard):
            if part.geom_type == 'Polygon' and part.area > 45:
                if lived_in:
                    scenery.fill('courtyard', part, 260, gap=1, chance=0.7, tries=4)
                elif part.area > 400:
                    scenery.fill('campus', part, 1500, gap=2, chance=0.6)


def paint(name, cache={}):
    """The colour of a thing on the whole."""
    if name not in cache:
        with Image.open(os.path.join(ROOT, 'assets', PROPS[name]['sprite'] + '.png')) as picture:
            pixels = np.asarray(picture.convert('RGBA'), dtype=float).reshape(-1, 4)
        cache[name] = pixels[pixels[:, 3] > 200, :3].mean(axis=0)
    return cache[name]


def afloat(pack, G, room, roll):
    """Boats lie where the photo shows some, each as the one that comes closest to it in size and colour. Ships are too large for any."""
    for index in pack.near(G['boats_tree']):
        x, y, angle, long, wide, *colour = G['boats'][index]
        if not (pack.x <= x < pack.x + PACK and pack.y <= y < pack.y + PACK) or long > 15:
            continue

        def far(name):
            size = abs(math.log(long / SIZE[name][0])) + 0.6 * abs(math.log(wide / SIZE[name][1]))
            # Two hulls side by side are rare, and broad.
            return size + float(np.abs(paint(name) - colour).mean()) / 160 + 0.08 * roll.random() + ('catamaran' in name and wide < 0.48 * long)
        room.set(min(BOATS, key=far), x, y, angle, THING)


def shore(shape, scenery):
    """Jetties reach out from the edge, boats and beach chairs lie behind it."""
    ring = shape.exterior
    s = 20 * scenery.roll.random()
    sandy = shape.area > 9000
    while s < ring.length:
        p, q = ring.interpolate(s), ring.interpolate(min(s + 2, ring.length))
        d = math.dist(p.coords[0], q.coords[0])
        if d > 1 and scenery.inside(p.x, p.y):
            fx, fy = (q.x - p.x) / d, (q.y - p.y) / d
            side = 1 if shape.contains(shapely.Point(p.x - fy * 2, p.y + fx * 2)) else -1
            nx, ny = -fy * side, fx * side
            along = math.atan2(fy, fx)
            what = scenery.roll.random()
            if what < 0.16:
                scenery.attempt('lake', ('free',), p.x + nx * 7, p.y + ny * 7, math.atan2(ny, nx), HOUSE | ROAD | PATH | THING, 0, turns=(0,), tries=1)
            elif what < 0.75 and sandy:
                scenery.attempt('beach', ('free',), p.x - nx * 7, p.y - ny * 7, along, 255, 1)
            elif what < 0.9:
                scenery.attempt('quay', ('free',), p.x - nx * 4.5, p.y - ny * 4.5, along, 255, 1)
        s += 17 + 14 * scenery.roll.random()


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


def allotment(shape, grid, clumps, planted, known):
    if not known:
        grid('fence_picket hedge_long fence_ranch', shape, 16, 17, 0.4)
    grid(BEDS, shape, 5.5, 6, 0.3)
    if not planted:
        grid(FRUIT, shape, 16, 17, 0.5)
    if not known:
        clumps(BUSHES, shape, shape.area / 700)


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
        return
    fits = [name for name in kinds('court pitch_mini boules_court') if max(SIZE[name]) <= long_ + 1.5 and min(SIZE[name]) <= wide + 1.5 and max(SIZE[name]) > long_ * 0.5]
    if fits:
        name = room.random.choice(fits)
        turn = angle + (math.pi / 2 if SIZE[name][1] > SIZE[name][0] else 0)
        room.put(name, middle.x, middle.y, turn, HOUSE | ROAD | WATER, 0)
    elif long_ > 9 and wide > 5:
        pack.stroke('chalk', shapely.LineString([at(-long_ / 2 + 1, -wide / 2 + 1), at(long_ / 2 - 1, -wide / 2 + 1), at(long_ / 2 - 1, wide / 2 - 1), at(-long_ / 2 + 1, wide / 2 - 1), at(-long_ / 2 + 1, -wide / 2 + 1)]))


STOP_ROOFS = '=bus_shelter =bus_shelter_blue =bus_shelter_green'
PLATFORM_ROOFS = '=platform_shelter =platform_shelter_grey =platform_shelter_blue'


def stop_roofs(pack, G, room, noise):
    """Shelters exactly where they stand, open towards the track or the street in front of them."""
    ways = [G['trams'][k]['line'] for k in pack.near(G['trams_tree'])] + [G['edges'][k]['axis'] for k in pack.near_edges if G['edges'][k]['rank'] >= 1 and G['edges'][k]['level'] == 0]
    tree = shapely.STRtree(ways) if ways else None
    for k in pack.near(G['shelters_tree']):
        x, y, angle, length, width, is_stop = G['shelters'][k]
        if not (pack.x <= x < pack.x + PACK and pack.y <= y < pack.y + PACK):
            continue
        near = tree.query_nearest(shapely.Point(x, y), max_distance=40, all_matches=False) if tree is not None else []
        if len(near):
            line = ways[near[0]]
            p = line.interpolate(line.project(shapely.Point(x, y)))
            if (p.x - x) * -math.sin(angle) + (p.y - y) * math.cos(angle) < 0:
                angle += math.pi
        # All shelters around one stop look alike.
        roll = noise(round(x / 60), round(y / 60))
        words = kinds(PLATFORM_ROOFS if length > 6.6 else STOP_ROOFS)
        name = words[int(roll * len(words))]
        count = max(round(length / SIZE[name][0]), 1)
        for n in range(count):
            away = (n - (count - 1) / 2) * max(length / count, SIZE[name][0])
            px, py = x + math.cos(angle) * away, y + math.sin(angle) * away
            if room.free(*SIZE[name], px, py, angle, ROAD | HOUSE):
                room.set(name, px, py, angle, THING)


def platform(shape, tags, pack, G, room, pick, roll):
    """What people need while they wait. What is mapped there already stands, the rest follows from what mappers noted."""
    angle = direction(shape)
    c, s = math.cos(angle), math.sin(angle)
    middle = shape.centroid
    if not (pack.x <= middle.x < pack.x + PACK and pack.y <= middle.y < pack.y + PACK):
        return
    ring = shapely.get_coordinates(shapely.minimum_rotated_rectangle(shape))
    long_ = max(math.dist(ring[0], ring[1]), math.dist(ring[1], ring[2]))
    wide = min(math.dist(ring[0], ring[1]), math.dist(ring[1], ring[2]))

    def is_near(name):
        return name in G['point_trees'] and len(G['point_trees'][name].query(shape, predicate='dwithin', distance=2.5)) > 0
    words = []
    roofed = len(G['shelters_tree'].query(shape, predicate='dwithin', distance=3)) > 0 or any(G['houses'][k].intersects(shape) for k in G['house_tree'].query(shape))
    if tags.get('shelter') == 'yes' and not roofed:
        words.append(PLATFORM_ROOFS if wide > 2.6 and long_ > 14 else STOP_ROOFS)
    if tags.get('bench') != 'no' and not is_near('bench'):
        words += ['platform_bench'] * (1 + int(long_ / 45))
    if tags.get('bin') != 'no' and not is_near('waste_basket'):
        words += ['litter_bin_square'] * (1 + int(long_ / 70))
    words.append('info_pillar')
    if long_ > 140 and not is_near('vending'):
        words += ['vending', 'vending']
    for k, name in enumerate(words):
        at = (k + 0.5) / len(words) * (long_ - 8) - (long_ - 8) / 2 + roll.uniform(-1, 1)
        for tried in range(5):
            # Along the middle, or a little to one side of it.
            off = (0, 0.6, -0.6, 1.1, -1.1)[tried]
            if room.put(pick(name), middle.x + c * at - s * off, middle.y + s * at + c * off, angle, HOUSE | ROAD | THING | RAIL, 0.1):
                break


def open_sites(pack, G, room, houses):
    """Building sites of the day as the city announces them. The lanes stay open; parked cars, pavements and squares give way. Returns the fenced areas."""
    found = [G['sites'][k] for k in pack.near(G['sites_tree'])] if G['sites'] else []
    if not found:
        return []
    whole = streets.union(found)
    shapely.prepare(whole)
    taken = [house.buffer(0.3) for house in houses if whole.intersects(house)] + ([pack.water] if pack.water is not None else [])
    taken += [G[name][k]['line'].buffer(2.4) for name in ('rails', 'trams') for k in pack.near(G[name + '_tree']) if whole.intersects(G[name][k]['line'])]
    beside = []
    for index in pack.near_edges:
        edge = G['edges'][index]
        if any(edge['bays']) and edge['level'] == 0 and whole.intersects(edge['line'].buffer(9)):
            low, high = edge['off'] - edge['half'], edge['off'] + edge['half']
            beside += [streets.ribbon(edge['line'], *sides) for sides, deep in (((low - 0.2, low + edge['bays'][0]), edge['bays'][0]), ((high - edge['bays'][1], high + 0.2), edge['bays'][1])) if deep > 0.9]
    lanes = pack.carriage.intersection(whole.buffer(2))
    lanes = (lanes.difference(streets.union(beside)) if beside else lanes).buffer(0.4)
    parts = [part for part in shapely.get_parts(whole.difference(streets.union([lanes, *taken])).buffer(-0.5).buffer(0.5)) if part.geom_type == 'Polygon' and part.area > 14]
    before = room.map.copy()
    room.map[:] = 0
    room.draw(parts, 1)
    inside = room.map > 0
    room.map[:] = np.where(inside, before & ~np.uint8(ROAD | PATH | PUBLIC), before)
    pack.zones['construction'] = [*pack.zones.get('construction', []), *(part for part in parts if part.area >= 150)]
    return parts


def street_things(pack, G, room, noise, points, nudge, pick, scenery):
    """What stands along streets: lamps, signs, bins, stops."""
    edges = G['edges']
    roll = room.random
    solid = HOUSE | ROAD | THING | RAIL | WATER
    chosen = [index for index in pack.near_edges if edges[index]['level'] == 0 and edges[index]['rank'] >= 1]
    tree = shapely.STRtree([edges[index]['axis'] for index in chosen]) if chosen else None

    def beside(x, y):
        """Direction of the nearest street, turned so that its kerb lies behind."""
        if tree is None:
            return None
        k = tree.query_nearest(shapely.Point(x, y), max_distance=30, all_matches=False)
        if len(k) == 0:
            return None
        edge = edges[chosen[k[0]]]
        line = edge['axis']
        s = line.project(shapely.Point(x, y))
        p, q = line.interpolate(max(s - 1, 0)), line.interpolate(min(s + 1, line.length))
        d = math.dist(p.coords[0], q.coords[0]) or 1
        fx, fy = (q.x - p.x) / d, (q.y - p.y) / d
        side = 1 if (x - p.x) * -fy + (y - p.y) * fx > 0 else -1
        return edge, p, fx, fy, side

    for x, y in points('street_lamp'):
        nudge(['lamp'], x, y, 0, solid, 1.5)
    lamps = shapely.STRtree(shapely.points(points('street_lamp'))) if points('street_lamp') else None
    stop_roofs(pack, G, room, noise)
    for shape, tags in [G['platforms'][k] for k in pack.near(G['platforms_tree'])]:
        if shape.area > 12:
            platform(shape, tags, pack, G, room, pick, roll)
    for k in pack.near(G['stops_tree']):
        x, y, shelter, bench, bin_ = G['stops'][k]
        found = beside(x, y)
        if not found or not (pack.x <= x < pack.x + PACK and pack.y <= y < pack.y + PACK):
            continue
        edge, p, fx, fy, side = found
        angle = math.atan2(fy, fx) + (math.pi if side > 0 else 0)

        def put(name, along, aways, gap=0.1):
            return any(room.put(name, p.x - fy * side * (edge['half'] + away) + fx * along, p.y + fx * side * (edge['half'] + away) + fy * along, angle, solid, gap) for away in aways)
        # The sign stands where the front door of the bus stops, the rest behind it.
        back = -1 if side > 0 else 1
        put('sign_bus_stop', 0, (0.5, 0.9, 1.4))
        roofed = len(G['shelters_tree'].query(shapely.Point(x, y), predicate='dwithin', distance=16)) > 0
        if shelter == 'yes' and not roofed:
            put(pick(STOP_ROOFS), back * 4, (1.6, 2.4, 3.2, 1.2), 0.2)
        elif bench == 'yes' and not roofed:
            put(pick('bench_wood =bench_grey'), back * 3, (1.7, 2.3, 1.2))
        if bin_ == 'yes':
            put(pick('litter_bin_round litter_bin_square'), back * 0.9, (0.6, 1.1, 1.6))
    for name, words in (('bench', 'bench_wood bench_green bench_red bench_blue bench_stone bench_white bench_black bench_long bench_double'),
                        ('waste_basket', 'litter_bin litter_bin_round litter_bin_square bin bin_round'), ('vending', 'vending'), ('atm', 'vending_white'), ('parking_meter', '=parking_meter'),
                        ('newspaper_boxes', '=newspaper_boxes'), ('dog_waste', '=dog_waste_station'), ('cigarettes', '=vending_red =vending_white'), ('tickets', 'ticket_machine'), ('parcel_locker', '=parcel_lockers'),
                        ('column', 'advert_column'), ('billboard', '=advert_board'), ('grit_bin', '=grit_box'), ('defibrillator', '=defibrillator_post'), ('picnic_table', '=picnic_table'), ('statue', '=statue'),
                        ('post_box', 'post_box post_box_square'), ('street_cabinet', 'power_cabinet traffic_cabinet'), ('charging_station', 'charging_station'),
                        ('bicycle_parking', 'bike_rack bike_rack bicycle scooter_electric scooter'), ('recycling', 'bottle_bank bottle_bank_igloo clothes_bank dumpster'),
                        ('information', 'info_pillar info_pillar advert_board'), ('artwork', 'sculpture_rings sundial_plaza wind_chime_tree angel_statue obelisk'), ('toilets', 'toilet_cabin'),
                        ('subway_station', 'subway_stairs elevator_glass'), ('drinking_water', 'drinking_fountain'), ('fountain', 'fountain fountain_square'), ('transformer', 'transformer'),
                        ('mobile_phone_tower', 'cell_tower antenna_mast'), ('bollard', 'bollard -bollard_mooring -bollard_chain'), ('block', 'concrete_block planter_stone'), ('stone', 'rock_mossy rocks_group'),
                        ('waste_disposal', 'dumpster rubbish_bags skip'), ('bicycle_rental', 'bike_rack bike_rack_empty'), ('motorcycle_parking', 'motorcycle motorbike_blue scooter'), ('lift_gate', 'gate_boom'),
                        ('telephone', 'phone_booth phone_box'), ('siren', 'antenna_mast'), ('lighting', 'light_tower'), ('silo', 'silo silos_double'), ('storage_tank', 'tank_steel'), ('planter', 'planter')):
        for k, (x, y) in enumerate(points(name)):
            # Boards that hang on every corner of a square would be a crowd.
            if name == 'information' and any(math.dist((x, y), other) < 14 for other in points(name)[:k]):
                continue
            found = beside(x, y) if name in ('bench', 'vending', 'tickets', 'newspaper_boxes', 'parcel_locker', 'billboard', 'cigarettes', 'post_box', 'bicycle_parking', 'street_cabinet') else None
            angle = math.atan2(found[3], found[2]) if found else None
            nudge(words, x, y, angle, solid if name not in ('lift_gate',) else HOUSE | THING)
    for k in pack.near(G['glass_tree']):
        # As many containers as the city counts there: glass, packaging, clothes.
        x, y, white, brown, green, light, clothes = G['glass'][k]
        found = beside(x, y)
        angle = math.atan2(found[3], found[2]) if found else 0.0
        row = ['bottle_bank_igloo'] * (white + brown + green) + ['dumpster_yellow'] * light + [pick('clothes_bank')] * clothes
        wide = [SIZE[name][0] + 0.25 for name in row]
        if not row or not (pack.x <= x < pack.x + PACK and pack.y <= y < pack.y + PACK):
            continue
        spots = []
        for i, name in enumerate(row):
            along = sum(wide[:i]) + wide[i] / 2 - sum(wide) / 2
            spots.append((name, along))
        # All of them move together until there is room.
        for across, away in sorted(((a, b) for a in (0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4) for b in (0, 2, -2, 5, -5)), key=lambda move: abs(move[0]) * 2 + abs(move[1])):
            at = [(name, x + math.cos(angle) * (s + away) - math.sin(angle) * across, y + math.sin(angle) * (s + away) + math.cos(angle) * across) for name, s in spots]
            if all(room.free(*SIZE[name], px, py, angle, solid) for name, px, py in at):
                for name, px, py in at:
                    room.put(name, px, py, angle, solid, 0)
                break
        else:
            for name in row:
                nudge([name], x, y, angle, solid, 4)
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
        # Beside the asphalt, wherever its middle lies.
        line, half, length = edge['axis'], edge['half'], edge['axis'].length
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
                edge_of = side * (half + max(edge['pave'] - 0.5, 0.6))
                if what < 0.16:
                    # The bins of a house, waiting side by side.
                    for i, word in enumerate(('wheelie_bin_black', 'wheelie_bin_blue', 'wheelie_bin_brown')):
                        place(s + i * 0.95, edge_of, [word], math.pi / 2)
                elif what < 0.3:
                    place(s, edge_of, 'bike_rack -bike_rack_empty', 0 if side > 0 else math.pi)
                elif what < 0.52 and rank <= 3:
                    # A bench between two flower boxes.
                    box = pick('planter_dark planter_square planter_round planter_brick')
                    if place(s, edge_of, 'bench_wood bench_green bench_black bench_brown'):
                        place(s - 1.9, edge_of, [box])
                        place(s + 1.9, edge_of, [box])
                elif what < 0.7:
                    place(s, side * (half + 0.7), 'parking_meter power_cabinet traffic_cabinet hydrant post_box_square litter_bin dog_waste_station')
                elif what < 0.78 and rank >= 3 and room_beside > 4:
                    place(s, side * (half + 1.6), 'advert_column advert_board newspaper_boxes phone_booth')
                elif what < 0.93:
                    place(s, side * (half + 0.8), 'litter newspapers leaves petals puddle', bad=HOUSE | THING)
            if noise(index, 11) < 0.012 and length > 50 and not G['sites']:
                # Somebody digs up the street. Some cities tell where, see `open_sites`.
                s = length * 0.5
                for k, word in enumerate(('cone', 'barrel_beacon', 'digger_grab', 'heap_sand', 'crash_barrier_red', 'cones_stack', 'pipes_concrete')):
                    place(s + (k - 3) * 3.4, half - 1, word, bad=HOUSE | THING | RAIL)


def gardens(pack, G, room, scenery, grid, roll):
    """Gardens around small houses, yards behind large ones."""
    blocks = G['blocks_tree']
    for index in pack.houses:
        shape = G['houses'][index]
        kind, height, tone, name, chance = G['house'][index]
        area = G['house_area'][index]
        c = shape.centroid
        if area < 45 or not (pack.x <= c.x < pack.x + PACK and pack.y <= c.y < pack.y + PACK) or name in ('garage', 'garages', 'carport', 'roof', 'shed'):
            continue
        if is_old(shape):
            if not pack.known:
                hem(room, shape, roll, 'bush -bush_snowy -bush_dry -bush_large', 0.4)
            continue
        crowded = len(blocks.query(c, predicate='within')) > 0
        if area < 260:
            if chance < 0.55 and not crowded and not pack.known:
                fence = shape.buffer(8 + chance * 4, join_style='mitre')
                border(pack, room, ('fence_planks', 'wall_brick pillar_brick', 'fence_picket gate_garden pillar_white', 'wall_capped', 'railing', 'hedge_long wall_hedge_stone')[int(chance * 100) % 6], fence, 0.55)
            # A seat at the wall, one thing further out, and shrubs in a row below the windows.
            scenery.along('garden', shape, chance=0.8, most=1, pause=4)
            angle = direction(shape)
            deep = math.sqrt(area) / 2 + 5
            for turn in roll.sample(range(4), 4)[:2]:
                a = angle + turn * math.pi / 2
                if scenery.attempt('garden_large' if chance > 0.9 and turn % 2 else 'garden', ('free',), c.x + math.cos(a) * (deep + 1), c.y + math.sin(a) * (deep + 1), a + math.pi / 2, 255, 0.8, tries=3):
                    break
            if not pack.known:
                hem(room, shape, roll, 'bush -bush_snowy -bush_dry -bush_large', 0.5)
        elif name in ('industrial', 'warehouse', 'commercial', 'retail', 'supermarket'):
            scenery.along('retail' if name in ('retail', 'supermarket') else 'industry', shape, chance=0.4, most=3, pause=5)
        else:
            scenery.along('courtyard', shape, chance=0.45, most=1 + int(area / 900), pause=8)
            hem(room, shape, roll, 'flowerbed_strip_mixed' if pack.known else 'bush -bush_snowy -bush_dry -bush_large flowerbed_strip_mixed', 0.1 if pack.known else 0.35)


def hem(room, shape, roll, words, chance):
    """The same shrub again and again along a wall."""
    ring = shapely.get_coordinates(shape.exterior if shape.geom_type == 'Polygon' else shapely.get_parts(shape)[0].exterior)
    if not shapely.is_ccw(shapely.LinearRing(ring)):
        ring = ring[::-1]
    for a, b in zip(ring[:-1], ring[1:]):
        long_ = math.dist(a, b)
        if long_ < 4 or roll.random() > chance:
            continue
        name = roll.choice(kinds(words))
        length, width = SIZE[name]
        fx, fy = (b[0] - a[0]) / long_, (b[1] - a[1]) / long_
        away = width / 2 + 0.3
        count = min(int((long_ - 1) / (length + 0.35)), 6)
        for k in range(count):
            s = 0.8 + length / 2 + k * (length + 0.35)
            room.put(name, a[0] + fx * s + fy * away, a[1] + fy * s - fx * away, math.atan2(fy, fx), 255, 0)


def random_point(shape, roll):
    x0, y0, x1, y1 = shape.bounds
    for _ in range(6):
        x, y = roll.uniform(x0, x1), roll.uniform(y0, y1)
        if shapely.contains_xy(shape, x, y):
            return x, y
    return None


# Kinds that hardly any zone asks for, and where one of them may stand now and then.
SELDOM = [('paint', 'industrial construction', 'any'), ('mosaic_star8_large mosaic_rings_red_large mosaic_star5_small mosaic_sectors_small', 'school pedestrian plaza', 'zone'), ('tree_juniper_small', 'park garden cemetery', 'any'),
          ('water_wheel', 'park meadow farmland', 'any'),
          ('track_lanes', 'stadium recreation_ground industrial retail', 'zone'), ('drain_long', 'retail industrial commercial school', 'zone'),
          ('boat_barge fish_farm', 'reservoir', 'any'), ('buoy raft pontoon wooden_bridge', 'lake reservoir', 'any')]
WET = ('reservoir', 'lake reservoir')


def seldom(pack, zones, strew, roll):
    for words, names, turn in SELDOM:
        for kind in kinds(words):
            if roll.random() > 0.35:
                continue
            fitting = [part for name in names.split(' ') for shape in zones.get(name, []) for part in shapely.get_parts(shape) if part.geom_type == 'Polygon' and part.area > SIZE[kind][0] * SIZE[kind][1] * 6]
            if fitting:
                strew([kind], roll.choice(fitting).buffer(-0.5), 1, bad=255 & ~WATER if names in WET else 255, turn=turn)


def trains(pack, G, room, noise, roll):
    """Trains on the wide yards, where nobody has to cross and no other train comes."""
    yards = [shape.buffer(0) for shape in pack.zones.get('railway', [])]
    if not yards:
        return
    ground = shapely.union_all(yards, grid_size=0.01).buffer(-3)
    if ground.is_empty:
        return
    busy = [G['served'].geometries[k] for k in G['served'].query(ground, predicate='intersects')]
    crossing = shapely.union_all([pack.carriage.buffer(6), *(line.intersection(ground).buffer(3.4) for line in busy)])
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
