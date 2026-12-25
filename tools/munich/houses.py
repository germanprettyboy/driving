"""Every building as it stands: walls and roof faces from the official 3D model (roofs.py), what is newer or missing there from OpenStreetMap, colours from the aerial photo.
Writes <cache>/houses.pickle.

All corners of all roofs lie in flat arrays: a house has faces `first[k]:first[k + 1]`, a face has rings `faces[f]:faces[f + 1]`, a ring has points `rings[r]:rings[r + 1]`."""
import glob
import math
import os
import pickle
import sys
import time
from multiprocessing import Pool

import numpy as np
import shapely
from PIL import Image, ImageDraw
from shapely import STRtree

import measured
import photo
from area import BOTTOM, CACHE, LEFT, PACK, RIGHT, TOP
from network import number

# What a house is, for everything that asks: src/city/tile.ts has the same list.
HOME, OFFICE, HALL, SHED, CHURCH, GLASSHOUSE, CANOPY, GARAGE = range(8)
# What a face of a roof is made of, see src/city/roofs.ts.
GRAVEL, TILES, SEAM, SHEET, GREEN, GLASS, FELT = range(7)

# Numbers of the survey: https://www.adv-online.de, GeoInfoDok, AX_Gebaeudefunktion.
SKIP = {'31001_2465', '53001_1800', '53009_2050', '53009_2030', '51009_1700', '51007_1500', '51002_1251', '51009_1750', '51009_1780'}
CANOPIES = {'51009_1610', '31001_2612'}
GARAGES = {'2463', '2461', '2460', '2523', '2501', '2513', '9998'}
SHEDS = {'2721', '2723', '2724', '2726', '2727', '2728', '2729', '1313', '1312', '2732', '2735'}
HALLS = {'2110', '2111', '2112', '2113', '2114', '2120', '2121', '2130', '2140', '2141', '2142', '2143', '2150', '2160', '2170', '2210', '2211', '2220', '2320', '2430', '2431', '2440', '2443', '2444'}
HOMES = {'1000', '1010', '1020', '1021', '1022', '1023', '1024', '1025', '1100', '1110', '1120', '1121', '1122', '1123', '1130', '1131', '1210', '1220', '1221', '1222', '1223', '1310', '1311'}


def kind_of(function):
    group, _, code = function.partition('_')
    if function in CANOPIES:
        return CANOPY
    if group in ('51003', '51002', '51001'):
        return HALL
    if code in ('2740', '2741'):
        return GLASSHOUSE
    if code in ('3041', '3042', '3043', '3044', '3045', '3047', '3048', '3049') and code not in ('3044', '3048'):
        return CHURCH
    if code in GARAGES:
        return GARAGE
    if code in SHEDS:
        return SHED
    if code in HALLS:
        return HALL
    return HOME if code in HOMES else OFFICE


# What people wrote on the map, where the survey only knows that there is a house. Munich's calls half of the old town `unspecified` and every shed a business.
VAGUE = {'31001_2000', '31001_9998', '31001_3000'}
WORDS = {HOME: 'residential apartments house detached semidetached_house terrace bungalow farm dormitory hotel villa', HALL: 'industrial warehouse hangar manufacture depot factory supermarket sports_hall sports_centre '
         'riding_hall train_station transportation boathouse', SHED: 'shed hut cabin allotment_house barn farm_auxiliary stable', GARAGE: 'garage garages carport', CHURCH: 'church chapel cathedral monastery mosque synagogue',
         GLASSHOUSE: 'greenhouse', OFFICE: 'office commercial retail school university hospital public civic government kindergarten college museum theatre bank parking'}
WORDS = {word: kind for kind, words in WORDS.items() for word in words.split()}


def told_apart(store, vague):
    """Finds out what those houses are whose number says little: from the map, and otherwise from their size and roof."""
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        areas = pickle.load(file)['areas']
    found = [(shape, tags['building']) for _, shape, tags in areas if tags.get('building', 'no') not in ('no', 'yes', 'roof')]
    known = {}
    middles = shapely.point_on_surface(np.array([store.walls[k] for k in vague], dtype=object))
    houses, theirs = STRtree([shape for shape, _ in found]).query(middles, predicate='within')
    for house, k in zip(houses, theirs):
        if found[k][1] in WORDS:
            known[vague[house]] = WORDS[found[k][1]]
    count = np.zeros(8, dtype=int)
    for k in vague:
        _, height, storeys, source = store.house[k]
        size = store.walls[k].area
        # How much of the roof is steep.
        steep = 0
        for f in range(store.first[k], store.first[k + 1]):
            ring = store.points[store.faces[f]]
            normal = np.cross(ring, np.roll(ring, -1, axis=0)).sum(axis=0) / 2
            steep += abs(normal[2]) if math.hypot(normal[0], normal[1]) > 0.3 * abs(normal[2]) else 0
        kind = known.get(k)
        if kind is None or kind in (HOME, OFFICE) and size < 45 and height < 4.5:
            kind = GARAGE if size < 60 and height < 4.6 else SHED if size < 30 else HOME if steep > 0.5 * size else HALL if size > 700 and height < 14 and 0 < height / max(storeys, 1) < 30 and height > 4.8 * max(storeys, 1) else OFFICE
        store.house[k] = (kind, height, storeys, source)
        count[kind] += 1
    print('vague houses', len(vague), 'of which the map knows', len(known), 'now', dict(zip(('homes', 'offices', 'halls', 'sheds', 'churches', 'glasshouses', 'canopies', 'garages'), count.tolist())), flush=True)


class Store:
    def __init__(self):
        self.walls, self.house = [], []
        self.points, self.rings, self.faces, self.first = [], [0], [0], [0]

    def add(self, walls, kind, height, storeys, faces, source):
        """`faces`: lists of rings with three numbers per point."""
        if not walls.is_valid:
            walls = shapely.make_valid(walls)
        self.walls.append(walls)
        self.house.append((kind, height, storeys, source))
        for rings in faces:
            for ring in rings:
                self.points.append(ring)
                self.rings.append(self.rings[-1] + len(ring))
            self.faces.append(len(self.rings) - 1)
        self.first.append(len(self.faces) - 1)


def clean(ring):
    """Without corners that repeat or lie on a straight line."""
    keep = np.any(np.abs(ring - np.roll(ring, 1, axis=0)) > 0.02, axis=1)
    ring = ring[keep]
    if len(ring) < 4:
        return ring
    before, after = np.roll(ring, 1, axis=0), np.roll(ring, -1, axis=0)
    cross = np.linalg.norm(np.cross(ring - before, after - ring), axis=1)
    long = np.linalg.norm(after - before, axis=1)
    keep = cross > 0.03 * np.maximum(long, 0.1)
    return ring[keep] if keep.sum() >= 3 else ring


def survey_houses(store):
    seen, vague = set(), []
    for file in sorted(glob.glob(os.path.join(CACHE, 'lod2', '*.pickle'))):
        with open(file, 'rb') as source:
            houses = pickle.load(source)
        for house in houses:
            if house['function'] in SKIP or not house['grounds']:
                continue
            rings = [ring for ring in house['grounds'][0] if len(ring) > 2]
            if not rings:
                continue
            walls = shapely.Polygon(rings[0], rings[1:])
            x, y = walls.centroid.coords[0] if walls.area > 0 else rings[0][0]
            key = (round(float(x), 1), round(float(y), 1), round(house['height']))
            if key in seen or walls.area < 3.5 or not (LEFT - 60 < x < RIGHT + 60 and TOP - 60 < y < BOTTOM + 60):
                continue
            seen.add(key)
            faces = [[clean(ring) for ring in face] for face in house['faces']]
            faces = [[ring for ring in face if len(ring) > 2] for face in faces]
            if house['function'] in VAGUE:
                vague.append(len(store.walls))
            store.add(walls, kind_of(house['function']), house['height'], house['storeys'], [face for face in faces if face], 0)
    if vague:
        told_apart(store, vague)


def simple_roof(shape, form, eaves, top):
    """A gabled or hipped roof over four corners, a flat one over anything else."""
    ring = shapely.get_coordinates(shape.exterior)[:-1]
    if len(shape.interiors) == 0 and form in ('gabled', 'hipped', 'half_hipped', 'pyramidal') and top > eaves + 0.3:
        corners = clean(np.column_stack((ring, np.zeros(len(ring)))))[:, :2]
        if len(corners) == 4:
            if math.dist(corners[0], corners[1]) > math.dist(corners[1], corners[2]):
                corners = np.roll(corners, -1, axis=0)
            a, b, c, d = corners
            p, q = (a + b) / 2, (c + d) / 2
            if form != 'gabled':
                deep = min(math.dist(a, b) / 2, math.dist(p, q) * 0.5) / math.dist(p, q)
                p, q = p + (q - p) * deep, q + (p - q) * deep
            low, high = lambda point: (*point, eaves), lambda point: (*point, top)
            faces = [[low(b), low(c), high(q), high(p)], [low(d), low(a), high(p), high(q)]]
            if form != 'gabled':
                faces += [[low(a), low(b), high(p)], [low(c), low(d), high(q)]]
            return [[np.array(face, dtype=np.float32)] for face in faces]
    return [[np.column_stack((shapely.get_coordinates(r)[:-1], np.full(len(r.coords) - 1, top))).astype(np.float32) for r in (shape.exterior, *shape.interiors)]]


def mapped_houses(store):
    """Houses that only OpenStreetMap knows: new ones, sheds, roofs without walls."""
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        areas = pickle.load(file)['areas']
    found = [(shape, tags) for _, shape, tags in areas if tags.get('building', 'no') not in ('no', 'construction', 'collapsed') and shape.area > 5]
    shapes = np.array([shape for shape, _ in found], dtype=object)
    shapes = shapely.make_valid(shapely.simplify(shapes, 0.1))
    known = np.array(store.walls, dtype=object)
    tree = STRtree(known)
    mine, theirs = tree.query(shapes, predicate='intersects')
    covered = np.zeros(len(shapes))
    np.add.at(covered, mine, shapely.area(shapely.intersection(shapes[mine], known[theirs])))
    added = 0
    for k, (shape, tags) in enumerate(zip(shapes, (tags for _, tags in found))):
        if covered[k] > 0.25 * shape.area or tags.get('location') == 'underground' or tags.get('layer', '0').startswith('-') or tags.get('building') in ('parking_entrance', 'bridge') or tags.get('ruins') == 'yes':
            continue
        name = tags['building']
        form = tags.get('roof:shape')
        levels = number(tags.get('building:levels'), 0)
        top = number(tags.get('height'), 0)
        for part in shapely.get_parts(shape):
            if part.geom_type != 'Polygon' or part.area < 4:
                continue
            size = part.area
            kind = {'roof': CANOPY, 'carport': CANOPY, 'greenhouse': GLASSHOUSE, 'garage': GARAGE, 'garages': GARAGE, 'service': GARAGE, 'shed': SHED, 'hut': SHED, 'allotment_house': SHED, 'cabin': SHED, 'barn': SHED,
                    'farm_auxiliary': SHED, 'stable': SHED, 'industrial': HALL, 'warehouse': HALL, 'hangar': HALL, 'manufacture': HALL, 'depot': HALL, 'church': CHURCH, 'chapel': CHURCH}.get(name)
            if kind is None:
                kind = HOME if name in ('house', 'detached', 'semidetached_house', 'terrace', 'residential', 'apartments', 'bungalow', 'farm', 'dormitory') else OFFICE if size > 260 or levels > 3 else HOME if size > 60 else SHED
            high = top or (levels * 3.1 + (2.4 if form in ('gabled', 'hipped') else 0.4) if levels else {CANOPY: 3.4, GLASSHOUSE: 3.4, GARAGE: 2.7, SHED: 2.7, HALL: 8.0, CHURCH: 14.0, HOME: 8.0}.get(kind, 9.0))
            if form is None and kind in (HOME, SHED) and size < 260:
                form = 'gabled'
            rise = min(math.sqrt(size) * 0.28, high * 0.45)
            store.add(part, kind, high, int(levels), simple_roof(part, form, high - rise, high), 1)
            added += 1
    print('only on the map', added, flush=True)


def look_again(part):
    """Roofs of some houses as measured from the air, where that differs from the model."""
    store = H['store']
    random = np.random.default_rng(int(part[0]))
    found = []
    for k in part:
        faces = [store.points[r:s] for r, s in ((store.faces[f], store.faces[f + 1]) for f in range(store.first[k], store.first[k + 1]))]
        try:
            new = measured.better(store.walls[k], faces, random)
        except (shapely.errors.GEOSException, np.linalg.LinAlgError):
            new = None
        if new:
            found.append((k, new))
    return found


def remeasured(store):
    """All houses again, with a better roof for those whose model does not fit the measured heights."""
    started = time.time()
    if not measured.together():
        return store
    H['store'] = store
    large = np.flatnonzero(shapely.area(np.array(store.walls, dtype=object)) >= 40)
    parts = [large[k:k + 400] for k in range(0, len(large), 400)]
    new = {}
    with Pool(4) as pool:
        for k, found in enumerate(pool.imap_unordered(look_again, parts), 1):
            new.update(found)
            if k % 60 == 0:
                print(k, 'of', len(parts), 'parts,', len(new), 'new roofs', round(time.time() - started), 's', flush=True)
    result = Store()
    for k, (walls, (kind, height, storeys, source)) in enumerate(zip(store.walls, store.house)):
        faces = new.get(k)
        if faces is None:
            faces = [store.points[store.faces[f]:store.faces[f + 1]] for f in range(store.first[k], store.first[k + 1])]
        else:
            height = float(max(ring[:, 2].max() for face in faces for ring in face))
        result.add(walls, kind, height, storeys, faces, source)
    print('measured again', len(new), 'of', len(large), 'larger houses', round(time.time() - started), 's', flush=True)
    H.clear()
    return result


def normals(points, rings, faces):
    """Direction in which every face looks, from its first ring."""
    count = len(faces) - 1
    result = np.zeros((count, 3))
    starts, ends = rings[faces[:-1]], rings[faces[:-1] + 1]
    lengths = ends - starts
    index = np.repeat(starts - np.concatenate(([0], np.cumsum(lengths)[:-1])), lengths) + np.arange(lengths.sum())
    owner = np.repeat(np.arange(count), lengths)
    place = np.arange(len(index)) - np.repeat(np.concatenate(([0], np.cumsum(lengths)[:-1])), lengths)
    following = np.where(place + 1 < np.repeat(lengths, lengths), index + 1, np.repeat(starts, lengths))
    origin = points[starts][owner]
    p, q = points[index] - origin, points[following] - origin
    cross = np.cross(p.astype(float), q.astype(float))
    for axis in range(3):
        result[:, axis] = np.bincount(owner, weights=cross[:, axis], minlength=count)
    area = np.abs(result[:, 2]) / 2
    length = np.linalg.norm(result, axis=1, keepdims=True)
    result = result / np.maximum(length, 1e-9)
    result[result[:, 2] < 0] *= -1
    return result, area


H = {}


def colours(place):
    """Median colour of the sunny part of every face whose house lies in a pack, and how much its pixels differ."""
    column, row = place
    x0, y0 = column * PACK, row * PACK
    mine = np.flatnonzero((H['x'] >= x0) & (H['x'] < x0 + PACK) & (H['y'] >= y0) & (H['y'] < y0 + PACK))
    if len(mine) == 0 or not os.path.exists(os.path.join(photo.FOLDER, f'{column}_{row}.jpg')):
        return np.zeros(0, dtype=int), np.zeros((0, 3)), np.zeros(0)
    pixels, left, top = photo.of_pack(column, row)
    size = pixels.shape[0]
    plan = Image.new('I', (size, size), 0)
    pen = ImageDraw.Draw(plan)
    chosen = np.concatenate([np.arange(H['first'][k], H['first'][k + 1]) for k in mine])
    # Higher roofs hide lower ones.
    heights = H['points'][H['rings'][H['faces'][chosen]], 2]
    for f in chosen[np.argsort(heights, kind='stable')]:
        ring = H['faces'][f]
        outline = H['points'][H['rings'][ring]:H['rings'][ring + 1], :2]
        flat = ((outline - (left, top)) / photo.SCALE - 0.5).ravel().tolist()
        pen.polygon(flat, fill=int(f) + 1)
    plan = np.asarray(plan)
    # The edge of a face is mixed with whatever lies beside it.
    core = plan[1:-1, 1:-1].copy()
    for shifted in (plan[:-2, 1:-1], plan[2:, 1:-1], plan[1:-1, :-2], plan[1:-1, 2:]):
        core[shifted != core] = 0
    inner = np.zeros_like(plan)
    inner[1:-1, 1:-1] = core
    counts = np.bincount(inner[inner > 0], minlength=1)
    few = np.setdiff1d(chosen + 1, np.flatnonzero(counts > 5))
    lonely = np.isin(plan, few) & (plan > 0)
    inner[lonely] = plan[lonely]
    spots = np.flatnonzero(inner)
    names = inner.ravel()[spots]
    values = pixels.reshape(-1, 3)[spots].astype(np.float32)
    light = values @ (0.299, 0.587, 0.114)
    order = np.lexsort((light, names))
    names, values, light = names[order], values[order], light[order]
    borders = np.flatnonzero(np.diff(names, prepend=-1))
    ends = np.append(borders[1:], len(names))
    result, spread = np.zeros((len(borders), 3)), np.zeros(len(borders))
    for i, (low, high) in enumerate(zip(borders, ends)):
        n = high - low
        # Not the brightest pixels, which are windows and sheet metal, and not the shaded half.
        a, b = low + int(n * 0.5), low + max(int(n * 0.85), int(n * 0.5) + 1)
        result[i] = np.median(values[a:b], axis=0)
        spread[i] = light[low + int(n * 0.9)] - light[low + int(n * 0.1)]
    return names[borders] - 1, result, spread


def cover(houses):
    """What every face is made of, from its colour, slope and size."""
    kind = np.repeat(houses['house'][:, 0].astype(int), np.diff(houses['first']))
    whole = np.repeat(shapely.area(houses['walls']), np.diff(houses['first']))
    colour, tilt, size = houses['colour'], houses['tilt'], houses['area']
    light = colour @ (0.299, 0.587, 0.114)
    # Most flat roofs are grey. What the photo makes of grey tells how far it leans towards a colour.
    grey = np.median(colour[(tilt < 0.09) & (size > 100) & (light > 100)], axis=0)
    r, g, b = (colour / (grey / grey[1])).T
    print('grey', grey.round(1))
    flat = tilt < 0.09
    planted = (2 * g - r - b > 12) & (g > b + 9) & (light < 165) & (size > 12)
    # Copper turns blue-green, not green like leaves.
    copper = (g > r + 4) & (g < b + 9) & (light > 95)
    shed = kind == SHED
    stuff = np.select([
        kind == GLASSHOUSE,
        flat & planted, flat & copper & (g > r + 8), flat & (shed | (kind == GARAGE) & (size < 60) & (light < 120)), flat & np.isin(kind, (HALL, CANOPY)) & (light > 128), flat,
        (r - b > 14) & (r > g + 10), (g > r + 4) & (light > 95), np.isin(kind, (HALL, CANOPY)) & (whole > 300) | (tilt < 0.16) & (size > 60), shed & (light < 130), shed, light > 150,
    ], [GLASS, GREEN, SEAM, FELT, SHEET, GRAVEL, TILES, SEAM, SHEET, FELT, SHEET, SEAM], TILES)
    houses['stuff'] = stuff.astype(np.uint8)
    stuffs = 'gravel tiles seam sheet green glass felt'.split()
    print('houses', len(houses['walls']), 'faces', len(stuff), {name: int((stuff == k).sum()) for k, name in enumerate(stuffs)})


def paint(store):
    """Colour and material of every face. Faces of one house that look alike get the same colour, the one on the sunny side."""
    points = np.concatenate(store.points).astype(np.float32)
    rings, faces, first = (np.array(list_, dtype=np.int64) for list_ in (store.rings, store.faces, store.first))
    walls = np.array(store.walls, dtype=object)
    x, y = shapely.get_coordinates(shapely.centroid(walls)).T
    direction, area = normals(points, rings, faces)
    H.update(points=points, rings=rings, faces=faces, first=first, x=x, y=y)
    places = [(c, r) for r in range(TOP // PACK, BOTTOM // PACK) for c in range(LEFT // PACK, RIGHT // PACK)]
    colour = np.full((len(faces) - 1, 3), -1.0)
    spread = np.zeros(len(faces) - 1)
    started = time.time()
    with Pool(4) as pool:
        for k, (names, values, wide) in enumerate(pool.imap_unordered(colours, places), 1):
            colour[names], spread[names] = values, wide
            if k % 40 == 0:
                print(k, 'packs measured', round(time.time() - started), 's', flush=True)
    kinds = np.array([house[0] for house in store.house])
    tilt = np.sqrt(np.maximum(1 - direction[:, 2] ** 2, 0))
    light = colour @ (0.299, 0.587, 0.114)
    usual = {}
    for k in range(len(first) - 1):
        low, high = first[k], first[k + 1]
        mine = np.arange(low, high)
        seen = mine[colour[mine, 0] >= 0]
        if len(seen) == 0:
            colour[mine] = usual.get(kinds[k], (150, 146, 138))
        else:
            steep = seen[tilt[seen] >= 0.09]
            if len(steep):
                # What a face in the shade would look like in the sun: like its neighbour of the same tint.
                weight = (area[steep] + 0.01) * np.clip(light[steep], 1, 255) ** 3
                best = steep[np.argmax(weight)]
                bright = steep[(light[steep] >= 0.86 * light[best]) & (area[steep] >= 0.2 * area[best])]
                base = np.average(colour[bright], axis=0, weights=area[bright] + 0.01)
                tint = base / base.sum()
                own = colour[steep] / np.maximum(colour[steep].sum(axis=1, keepdims=True), 1)
                # Only sides that look north are dark because of the sun. Others are dark because slates lie on them.
                alike = (np.abs(own - tint).max(axis=1) < 0.045) | (area[steep] < 8) | (light[steep] < 0.62 * light[best]) & (direction[steep, 1] < 0.1)
                colour[steep[alike]] = base
                usual[kinds[k]] = base
            level = seen[tilt[seen] < 0.09]
            if len(level) > 1:
                best = level[np.argmax(area[level])]
                # Small parts of a flat roof and those in the shade follow the largest one.
                weak = (area[level] < 5) | (light[level] < 0.5 * light[best])
                colour[level[weak]] = colour[best]
            unseen = mine[colour[mine, 0] < 0]
            if len(unseen):
                colour[unseen] = colour[seen[np.argmax(area[seen])]]
    return dict(walls=walls, house=np.array(store.house, dtype=np.float32), points=points, rings=rings.astype(np.int32), faces=faces.astype(np.int32), first=first.astype(np.int32), colour=colour.astype(np.float32),
                spread=spread.astype(np.float32), tilt=tilt.astype(np.float32), area=area.astype(np.float32), x=x, y=y)


# What a building is called in OpenStreetMap, where it says more than "yes": arrangements in front of it depend on that.
CALLED = {'shop': 'retail', 'office': 'office', 'tourism': 'hotel', 'amenity': None, 'leisure': 'sports_centre'}


def names(walls):
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        areas = pickle.load(file)['areas']
    found = [(shape, tags) for _, shape, tags in areas if tags.get('building', 'no') != 'no']
    tree = STRtree(np.array([shape for shape, _ in found], dtype=object))
    result = [''] * len(walls)
    size = np.zeros(len(walls))
    for house, hit in zip(*tree.query(shapely.point_on_surface(walls), predicate='within')):
        shape, tags = found[hit]
        name = tags['building']
        if name == 'yes':
            name = next((word or tags[key] for key, word in CALLED.items() if key in tags), '')
        if name and (not size[house] or shape.area < size[house]):
            result[house], size[house] = name, shape.area
    return result


def main():
    started = time.time()
    file = os.path.join(CACHE, 'houses.pickle')
    if 'cover' in sys.argv:
        # Only the last step, on houses that were measured before.
        with open(file, 'rb') as stream:
            houses = pickle.load(stream)
    else:
        store = Store()
        survey_houses(store)
        print('from the survey', len(store.walls), round(time.time() - started), 's', flush=True)
        mapped_houses(store)
        houses = paint(remeasured(store))
        houses['name'] = names(houses['walls'])
    cover(houses)
    with open(file, 'wb') as stream:
        pickle.dump(houses, stream, protocol=5)
    print(round(time.time() - started), 's')


if __name__ == '__main__':
    main()
