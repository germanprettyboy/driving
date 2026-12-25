"""Makes the map that the player opens with M: map.bin with simplified shapes of the whole area, map.json with names of places and with good
spots to start from. Closer than about 1.4 m per pixel the game draws the packs themselves. src/chart/atlas.ts reads both.

    python3 places.py      # once, downloads the names of towns and districts
    python3 atlas.py
    python3 atlas.py names   # only map.json
"""
import gzip
import json
import math
import os
import sys
from collections import defaultdict
from multiprocessing import Pool

import numpy as np
import shapely
from shapely.geometry import box

import bake
import hills
from area import BOTTOM, LEFT, OUT, PACK, PIXELS, RIGHT, TOP
from houses import HALL
from stream import Stream

# Layers from below to above, numbers as in src/chart/atlas.ts.
LAYERS = ['town', 'works', 'field', 'wheat', 'crop', 'meadow', 'park', 'garden', 'sport', 'graves', 'sand', 'plaza', 'forest', 'water', 'block', 'hall',
          'track', 'minor', 'street', 'collector', 'main', 'trunk', 'motorway', 'rail', 'tram', 'stream']
AREAS = {
    'town': ['residential', 'commercial', 'retail', 'school', 'schoolyard', 'university', 'college', 'education', 'kindergarten', 'hospital', 'clinic', 'religious', 'farmyard', 'garages'],
    'works': ['industrial', 'works', 'railway', 'construction', 'brownfield', 'quarry', 'landfill', 'military', 'barracks', 'apron', 'theme_park', 'stadium'],
    'park': ['park', 'grass', 'garden', 'village_green', 'recreation_ground', 'dog_park', 'golf_course', 'zoo', 'grassland', 'water_park', 'sled', 'heath', 'scrub', 'greenfield', 'camp_site'],
    'garden': ['allotments', 'orchard', 'plant_nursery', 'vineyard', 'greenhouse_horticulture'],
    'meadow': ['meadow', 'wetland', 'rough'],
    'sport': ['pitch', 'track', 'fairway', 'green', 'driving_range'],
    'graves': ['cemetery', 'grave_yard'],
    'sand': ['beach', 'sand', 'shingle', 'bunker'],
    'plaza': ['plaza', 'pedestrian'],
    'forest': ['wood', 'forest'],
}
FARMS = {'wheat': 'wheat', 'field': 'field', 'greens': 'crop', 'meadow': 'meadow'}
ROADS = {'motorway': 'motorway', 'motorway_link': 'motorway', 'trunk': 'trunk', 'primary': 'main', 'secondary': 'collector', 'tertiary': 'collector',
         'unclassified': 'street', 'residential': 'street', 'living_street': 'minor', 'pedestrian': 'minor', 'track': 'track'}
UNIT = 0.5  # metres per step
# Metres between two heights of the ground, and metres per step of one, as in src/chart/atlas.ts.
CELL, RISE = 50, 0.5
LEAST = {'sport': 700, 'plaza': 400, 'sand': 300, 'water': 150, 'park': 500}
G = bake.G


def blocks(place):
    """Houses of one pack, those close together melted into one shape."""
    rect = box(*place, place[0] + PACK, place[1] + PACK)
    hits = G['house_tree'].query(rect, predicate='intersects')
    found = []
    for name, wanted in (('block', lambda kind: kind != HALL), ('hall', lambda kind: kind == HALL)):
        shapes = [G['houses'][k] for k in hits if G['house_area'][k] > 25 and wanted(G['house'][k][0])]
        if not shapes:
            continue
        melted = shapely.union_all(shapely.buffer(shapes, 2.5, quad_segs=1, join_style='mitre')).buffer(-1.8, join_style='mitre')
        melted = shapely.simplify(shapely.intersection(melted, rect), 1.6)
        found += [(name, part) for part in bake.polygons(melted) if part.area > 40]
    return found


def lines(shapes, tolerance):
    merged = shapely.line_merge(shapely.multilinestrings(shapes)) if len(shapes) > 1 else shapes[0]
    return [shapely.simplify(part, tolerance) for part in shapely.get_parts(merged)]


def starts():
    """Quiet spots on ordinary streets, spread over the whole area, denser where the city is. Px from the corner, and the direction of the traffic."""
    cells = {}
    for index, edge in enumerate(G['edges']):
        line = edge['line']
        if edge['level'] != 0 or edge['kind'] not in ('secondary', 'tertiary', 'residential', 'primary', 'unclassified') or line.length < 70:
            continue
        middle = line.interpolate(0.5, normalized=True)
        if not (LEFT + 300 < middle.x < RIGHT - 300 and TOP + 300 < middle.y < BOTTOM - 300):
            continue
        size = 900 if math.hypot(middle.x, middle.y) < 7000 else 1800
        cell = (size, int(middle.x // size), int(middle.y // size))
        score = edge['rank'] * 0.4 + bake.noise(round(middle.x), round(middle.y)) * 3
        if score > cells.get(cell, (0,))[0]:
            cells[cell] = (score, index)
    found = []
    for _, index in sorted(cells.values(), key=lambda item: item[1]):
        edge = G['edges'][index]
        line = edge['line']
        a, b = line.interpolate(line.length / 2 - 1), line.interpolate(line.length / 2 + 1)
        dx, dy = (b.x - a.x) / 2, (b.y - a.y) / 2
        side = 0 if edge['oneway'] else edge['lane'] / 2
        x, y = (a.x + b.x) / 2 - dy * side, (a.y + b.y) / 2 + dx * side
        found.append([round((x - LEFT) * PIXELS), round((y - TOP) * PIXELS), round(math.atan2(dy, dx), 3)])
    return found


def names():
    """Towns, villages and districts: name, rank from 1 (city) to 4, place in px."""
    data, shapes = bake.table('division')
    found = []
    seen = set()
    for shape, sub, kind, name, people in zip(shapes, data['subtype'], data['class'], data['names'], data['population']):
        rank = {'city': 1, 'town': 2, 'village': 3}.get(kind) if sub == 'locality' else 3 if sub == 'macrohood' else 4 if sub == 'neighborhood' else None
        title = name['primary']
        if rank is None or title in seen or any(word in title.lower() for word in ('platz', 'straße', 'friedhof', 'zelt', 'wiese')) or not (LEFT < shape.x < RIGHT and TOP < shape.y < BOTTOM):
            continue
        seen.add(title)
        found.append((rank, -(people or 0), title, round((shape.x - LEFT) * PIXELS), round((shape.y - TOP) * PIXELS)))
    return [[title, rank, x, y] for rank, _, title, x, y in sorted(found)]


def index_file():
    labels, spots = names(), starts()
    with open(os.path.join(OUT, 'map.json'), 'w', encoding='utf8') as file:
        json.dump(dict(unit=UNIT, layers=LAYERS, labels=labels, starts=spots), file, ensure_ascii=False, separators=(',', ':'))
    print(len(labels), 'names', len(spots), 'starts')


def main():
    bake.load()
    index_file()
    if 'names' in sys.argv:
        return
    layers = defaultdict(list)
    layer_of = {name: layer for layer, list_ in AREAS.items() for name in list_}
    # Fields as the map draws them, not every plot of the register below them.
    areas = [(shape, 'water' if surface == 'water' else FARMS[surface]) for index, (shape, surface, order, _) in enumerate(G['use']) if surface == 'water' or index in G['farms'] and order >= 1]
    for shape, layer in areas + [(shape, layer_of.get(name)) for shape, name in G['zones']]:
        if layer:
            for part in bake.polygons(shapely.make_valid(shapely.simplify(shape, 1.2 if layer == 'water' else 2))):
                if part.area > LEAST.get(layer, 900):
                    layers[layer].append(part)
    places = [(x, y) for y in range(TOP, BOTTOM, PACK) for x in range(LEFT, RIGHT, PACK)]
    with Pool(4) as pool:
        for found in pool.imap_unordered(blocks, places, chunksize=4):
            for name, part in found:
                layers[name].append(part)
    roads = defaultdict(list)
    for edge in G['edges']:
        layer = ROADS.get(edge['kind'])
        if layer and not edge['tunnel'] and edge['level'] >= 0:
            roads[layer].append(edge['line'])
    for name, list_ in roads.items():
        layers[name] = [line for line in lines(list_, 1.2) if line.length > (120 if name == 'track' else 12)]
    layers['rail'] = [line for line in lines([item['line'] for item in G['rails'] if item['level'] >= 0], 1.5) if line.length > 150]
    layers['tram'] = lines([item['line'] for item in G['trams'] if item['level'] >= 0], 1.2)
    layers['stream'] = [line for line in lines([line for line, half in G['streams'] if half > 1], 2) if line.length > 200]

    stream = Stream()
    area = box(LEFT, TOP, RIGHT, BOTTOM)
    corner = np.array([LEFT, TOP])
    stream.put(len(LAYERS))
    for name in LAYERS:
        shapes = layers[name]
        if name in AREAS or name in FARMS.values() or name == 'water':
            # Without overlaps, so that a hole in one shape is not a hole in another.
            shapes = bake.polygons(shapely.union_all(shapes))
        filled = LAYERS.index(name) <= LAYERS.index('hall')
        clipped = []
        for shape in shapes:
            shape = shape if area.contains(shape) else shapely.intersection(shapely.make_valid(shape), area)
            clipped += [part for part in shapely.get_parts(shape) if part.geom_type == ('Polygon' if filled else 'LineString')]
        if filled:
            clipped.sort(key=lambda part: -part.area)
        stream.put(len(clipped))
        for part in clipped:
            rings = [part.exterior, *(ring for ring in part.interiors if shapely.Polygon(ring).area > 60)] if filled else [part]
            stream.put(len(rings))
            for ring in rings:
                coords = shapely.get_coordinates(ring)
                stream.line(((coords[:-1] if filled else coords) - corner) / UNIT)
        print(name, len(clipped), flush=True)
    columns, rows = (RIGHT - LEFT) // CELL, (BOTTOM - TOP) // CELL
    stream.put(columns, rows, CELL)
    stream.raw(hills.packed(np.rint(hills.heights(LEFT + CELL / 2, TOP + CELL / 2, columns, rows, CELL) / RISE).astype(np.int64)))
    data = gzip.compress(stream.bytes(), 9, mtime=0)
    with open(os.path.join(OUT, 'map.bin'), 'wb') as file:
        file.write(data)
    print(len(data) / 1e6, 'MB')


if __name__ == '__main__':
    main()
