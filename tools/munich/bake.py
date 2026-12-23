"""Makes the packs in public/munich from network.pickle and the downloaded tables. See docs/superpowers/specs/2026-12-23-munich-design.md."""
import gzip
import json
import math
import os
import pickle
import sys
import time
from collections import defaultdict
from multiprocessing import Pool

import numpy as np
import pyarrow.parquet as pq
import shapely
from shapely import STRtree, box
from shapely.ops import substring

import furnish
from area import BOTTOM, CACHE, LEFT, OUT, PACK, PIXELS, RIGHT, TILE, TOP, flat
from network import NAMES
from stream import Stream

SURFACES = ['grass', 'meadow', 'wheat', 'field', 'greens', 'gravel', 'dirt', 'sand', 'concrete', 'paving', 'setts', 'cobble', 'asphalt', 'pavement', 'water',
            'shallows', 'cycle', 'pitch', 'forest', 'track', 'court', 'deck']
STYLES = ['centre', 'centre_solid', 'lane', 'lane_solid', 'edge', 'motorway_lane', 'motorway_edge', 'stop', 'yield', 'furt', 'zebra', 'bay', 'chalk', 'rail', 'tram',
          'fence', 'wall', 'hedge', 'guard', 'parapet', 'tunnel_wall', 'portal', 'rail_fence', 'rural_edge', 'rural_centre', 'cycle_line', 'block_line']
ARROWS = ['straight', 'left', 'right', 'straight_left', 'straight_right', 'left_right']
MARGIN = 2
FLAT = dict(cap_style='flat', join_style='round', quad_segs=3)
ROUND = dict(cap_style='round', join_style='round', quad_segs=3)
G = {}

LAND_USE = {
    'residential': ('grass', 0), 'commercial': ('concrete', 0), 'retail': ('concrete', 0), 'industrial': ('concrete', 0), 'works': ('concrete', 0),
    'railway': ('gravel', 0), 'farmyard': ('dirt', 1), 'garages': ('asphalt', 1), 'construction': ('dirt', 1), 'brownfield': ('dirt', 1), 'greenfield': ('meadow', 1),
    'quarry': ('gravel', 1), 'landfill': ('dirt', 1), 'military': ('grass', 0), 'school': ('paving', 1), 'schoolyard': ('paving', 1), 'university': ('paving', 1),
    'college': ('paving', 1), 'education': ('paving', 1), 'kindergarten': ('grass', 1), 'hospital': ('grass', 1), 'clinic': ('grass', 1), 'religious': ('paving', 1),
    'park': ('grass', 1), 'grass': ('grass', 3), 'garden': ('grass', 3), 'village_green': ('grass', 2), 'recreation_ground': ('grass', 1), 'dog_park': ('grass', 2),
    'cemetery': ('grass', 1), 'grave_yard': ('grass', 1), 'allotments': ('greens', 1), 'orchard': ('meadow', 1), 'plant_nursery': ('greens', 1), 'vineyard': ('greens', 1),
    'greenhouse_horticulture': ('greens', 1), 'meadow': ('meadow', 2), 'golf_course': ('grass', 1), 'fairway': ('pitch', 2), 'green': ('pitch', 3), 'tee': ('pitch', 3),
    'driving_range': ('pitch', 2), 'rough': ('meadow', 2), 'bunker': ('sand', 4), 'water_hazard': ('water', 4), 'lateral_water_hazard': ('water', 4),
    'playground': ('sand', 4), 'plaza': ('paving', 4), 'pedestrian': ('paving', 4), 'traffic_island': ('grass', 4), 'flowerbed': ('greens', 4), 'pitch': ('pitch', 4),
    'track': ('track', 4), 'camp_site': ('meadow', 1), 'zoo': ('grass', 1), 'theme_park': ('paving', 1), 'water_park': ('grass', 1), 'stadium': ('concrete', 1),
    'sled': ('meadow', 2), 'animal_keeping': ('dirt', 2), 'barracks': ('concrete', 1), 'range': ('meadow', 1),
}
LAND = {'grassland': ('meadow', 2), 'grass': ('grass', 2), 'meadow': ('meadow', 2), 'wetland': ('meadow', 2), 'heath': ('meadow', 2), 'scrub': ('meadow', 2), 'shrubbery': ('greens', 3),
        'wood': ('forest', 2), 'forest': ('forest', 2), 'shingle': ('gravel', 5), 'scree': ('gravel', 5), 'bare_rock': ('gravel', 5), 'rock': ('gravel', 5), 'sand': ('sand', 5), 'beach': ('sand', 5)}
FARM = ['wheat', 'field', 'greens', 'meadow', 'wheat', 'meadow', 'field', 'greens']
PATHS = {'footway': 1.9, 'path': 1.4, 'steps': 2.4, 'cycleway': 2.0, 'bridleway': 2.0}


def table(name):
    data = pq.read_table(os.path.join(CACHE, f'{name}.parquet')).to_pydict()
    shapes = shapely.transform(shapely.from_wkb(data.pop('geometry')), flat)
    return data, shapes


def noise(*numbers):
    """A number from 0 to 1 that depends on a place only."""
    x = 0.0
    for k, number in enumerate(numbers):
        x += number * (12.9898, 78.233, 37.719)[k]
    x = math.sin(x) * 43758.5453
    return x - math.floor(x)


def unary_union(shapes):
    """On a grid of 5 mm, which keeps nearly equal edges from confusing the sums."""
    try:
        return shapely.union_all(shapes, grid_size=0.005)
    except shapely.errors.GEOSException:
        return shapely.union_all([shapely.make_valid(shape).buffer(0) for shape in shapes], grid_size=0.02)


def polygons(shape):
    return [part for part in shapely.get_parts(shape) if part.geom_type == 'Polygon'] if shape.geom_type != 'Polygon' else [shape]


def load():
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        network = pickle.load(file)
    edges = network['edges']
    G['edges'] = edges
    G['lines'] = np.array([edge['line'] for edge in edges], dtype=object)
    for name in ('half', 'pave', 'level', 'rank', 'a', 'b', 'parking', 'lanes', 'width'):
        G[name] = np.array([edge[name] for edge in edges])
    G['tree'] = STRtree(G['lines'])
    G['nodes'] = network['nodes']
    arms = defaultdict(list)
    for index, edge in enumerate(edges):
        arms[edge['a']].append((index, 0))
        arms[edge['b']].append((index, 1))
    G['arms'] = arms
    G['tunnels'] = tunnels(edges, arms)
    for name in ('rails', 'trams', 'paths'):
        G[name] = network[name]
        G[name + '_tree'] = STRtree([item['line'] for item in network[name]])

    data, shapes = table('land_use')
    names = data['class']
    use = []
    for shape, name in zip(shapes, names):
        if shape.geom_type not in ('Polygon', 'MultiPolygon'):
            continue
        if name == 'farmland':
            c = shape.representative_point()
            use.append((shape, FARM[int(noise(round(c.x), round(c.y)) * 8)], 1, name))
        elif name in LAND_USE:
            use.append((shape, *LAND_USE[name], name))
    data, shapes = table('land')
    points = []
    for shape, name in zip(shapes, data['class']):
        if name == 'tree' and shape.geom_type == 'Point':
            points.append((shape.x, shape.y))
        elif name == 'tree_row' and shape.geom_type == 'LineString':
            count = max(int(shape.length / 9), 1)
            points += [(p.x, p.y) for p in (shape.interpolate(k / count, normalized=True) for k in range(count + 1))]
        elif name in LAND and shape.geom_type in ('Polygon', 'MultiPolygon'):
            use.append((shape, *LAND[name], name))
    G['trees'] = np.array(points)
    data, shapes = table('water')
    streams = []
    for shape, name, level in zip(shapes, data['class'], data['level']):
        if (level or 0) < 0:
            continue
        if shape.geom_type in ('Polygon', 'MultiPolygon'):
            use.append((shape, 'water', 6, name))
        elif shape.geom_type == 'LineString' and name in ('stream', 'ditch', 'drain', 'canal'):
            streams.append((shape, {'stream': 1.3, 'canal': 2.0}.get(name, 0.7)))
    data, shapes = table('infrastructure')
    G['points'] = defaultdict(list)
    G['walls'] = []
    G['lots'] = []
    G['spaces'] = []
    styles = {'fence': 'fence', 'wall': 'wall', 'hedge': 'hedge', 'retaining_wall': 'wall', 'guard_rail': 'guard', 'handrail': 'fence', 'jersey_barrier': 'guard'}
    G['areas'] = []
    for shape, name, level in zip(shapes, data['class'], data['level']):
        if (level or 0) < 0:
            continue
        if shape.geom_type == 'Point':
            G['points'][name].append((shape.x, shape.y))
        elif name in styles:
            G['walls'].append((shape if shape.geom_type == 'LineString' else shape.boundary, styles[name]))
        elif name == 'parking' and shape.geom_type in ('Polygon', 'MultiPolygon'):
            G['lots'].append(shape)
            use.append((shape, 'asphalt', 4, name))
        elif name == 'parking_space' and shape.geom_type == 'Polygon':
            G['spaces'].append(shape)
            use.append((shape, 'asphalt', 4, name))
        elif name == 'platform' and shape.geom_type == 'Polygon':
            use.append((shape, 'paving', 7, name))
            G['areas'].append((shape, name))
        elif name in ('apron', 'helipad', 'substation', 'storage_tank') and shape.geom_type == 'Polygon':
            use.append((shape, 'concrete', 3, name))
            G['areas'].append((shape, name))
        elif shape.geom_type == 'Polygon':
            G['areas'].append((shape, name))
    if os.path.exists(os.path.join(CACHE, 'fuel.parquet')):
        data, shapes = table('fuel')
        for shape, sure in zip(shapes, data['confidence']):
            # Every brand and shop on the same forecourt has its own entry.
            if sure > 0.6 and all(math.dist((shape.x, shape.y), other) > 45 for other in G['points']['fuel']):
                G['points']['fuel'].append((shape.x, shape.y))
    G['points'] = {name: np.array(list_) for name, list_ in G['points'].items() if len(list_)}
    G['point_trees'] = {name: STRtree(shapely.points(list_)) for name, list_ in G['points'].items()}
    G['use'] = use
    G['use_tree'] = STRtree([item[0] for item in use])
    G['streams'] = streams
    G['streams_tree'] = STRtree([item[0] for item in streams])
    G['walls_tree'] = STRtree([item[0] for item in G['walls']])
    G['lots_tree'] = STRtree(G['lots'])
    G['spaces_tree'] = STRtree(G['spaces'])
    G['areas_tree'] = STRtree([item[0] for item in G['areas']])
    G['trees_tree'] = STRtree(shapely.points(G['trees']))
    houses()


# Kinds of roof as src/city/roofs.ts draws them.
FLAT_ROOF, PITCHED, GREEN, INDUSTRY, GLASS, CHURCH, SHED, CANOPY = range(8)
FLATTISH = {'office', 'commercial', 'retail', 'parking', 'school', 'kindergarten', 'university', 'sports_centre', 'hospital', 'hotel', 'supermarket', 'garages', 'garage', 'carport',
            'public', 'civic', 'sports_hall', 'college', 'train_station', 'transportation', 'service', 'bunker'}
SHEDS = {'industrial', 'warehouse', 'hangar', 'manufacture', 'factory'}


def houses():
    data, shapes = table('building')
    good = np.array([shape.geom_type in ('Polygon', 'MultiPolygon') for shape in shapes]) & (shapely.area(shapes) > 5) & ~np.array([bool(deep) for deep in data['is_underground']])
    shapes = shapely.make_valid(shapely.simplify(shapes, 0.12))
    area = shapely.area(shapes)
    centre = shapely.get_coordinates(shapely.centroid(shapes))
    found = []
    for index in np.flatnonzero(good):
        name = data['class'][index]
        shape_name = data['roof_shape'][index]
        floors, height = data['num_floors'][index], data['height'][index]
        size = area[index]
        roll = noise(*np.round(centre[index]))
        if name in ('roof', 'carport'):
            kind = CANOPY
        elif name == 'greenhouse' or data['roof_material'][index] == 'glass':
            kind = GLASS
        elif name in ('church', 'chapel', 'cathedral'):
            kind = CHURCH
        elif name in SHEDS or (size > 2500 and name is None):
            kind = INDUSTRY
        elif shape_name in ('gabled', 'hipped', 'half_hipped', 'saltbox', 'gambrel', 'mansard', 'pyramidal', 'skillion'):
            kind = PITCHED
        elif shape_name in ('flat', 'round', 'dome'):
            kind = FLAT_ROOF
        elif name in ('shed', 'allotment_house', 'hut', 'farm_auxiliary', 'barn'):
            kind = SHED
        elif name in FLATTISH:
            kind = FLAT_ROOF
        elif size > 900:
            kind = FLAT_ROOF if roll < 0.75 else PITCHED
        else:
            kind = PITCHED if roll < 0.82 else FLAT_ROOF
        if kind == FLAT_ROOF and (data['roof_material'][index] == 'grass' or (size > 60 and roll * 7 % 1 < 0.16)):
            kind = GREEN
        if not height:
            height = floors * 3.1 + (2.5 if kind == PITCHED else 0.5) if floors else {CANOPY: 3, GLASS: 3.5, SHED: 2.6, INDUSTRY: 9, CHURCH: 18}.get(kind)
        if not height:
            height = 3 if size < 45 else 7.5 if size < 220 else 12 if size < 900 else 10
        colour = data['roof_color'][index]
        tone = 0
        if colour and colour.startswith('#') and len(colour) == 7:
            tone = int(colour[1:], 16) + 1
        found.append((index, kind, min(height, 200), tone, name, roll))
    keep = np.array([item[0] for item in found])
    G['houses'] = shapes[keep]
    G['house'] = [(kind, height, tone, name, roll) for _, kind, height, tone, name, roll in found]
    G['house_tree'] = STRtree(G['houses'])
    G['house_area'] = area[keep]


def tunnels(edges, arms):
    """Ways through tunnels from daylight to daylight, for those who look for a way from above."""
    import heapq
    mouths = {}
    for key, list_ in arms.items():
        inside = [index for index, _ in list_ if edges[index]['level'] < 0]
        outside = [(index, end) for index, end in list_ if edges[index]['level'] >= 0]
        if inside and outside:
            index, end = max(outside, key=lambda arm: edges[arm[0]]['half'])
            line = edges[index]['line']
            away = min(9, line.length * 0.8)
            point = line.interpolate(away if end == 0 else line.length - away)
            mouths[key] = (point.x, point.y)
    links = []
    for start, place in mouths.items():
        best = {start: 0}
        queue = [(0, start)]
        while queue:
            cost, key = heapq.heappop(queue)
            if cost > best[key]:
                continue
            if key != start and key in mouths:
                if start < key:
                    links.append((*place, *mouths[key], cost + 18))
                continue
            for index, end in arms[key]:
                edge = edges[index]
                if edge['level'] >= 0:
                    continue
                other = edge['b'] if end == 0 else edge['a']
                total = cost + edge['line'].length
                if total < best.get(other, 6000):
                    best[other] = total
                    heapq.heappush(queue, (total, other))
    return links


class Pack:
    """Everything of one pack, before it is cut into tiles."""

    def __init__(self, x, y):
        self.x, self.y = x, y
        self.rect = box(x, y, x + PACK, y + PACK)
        self.region = self.rect.buffer(45, join_style='mitre')
        self.ground = []  # order, surface, level, kerbed, shape
        self.strokes = []  # style, level, line
        self.symbols = []
        self.cars = []
        self.stripes = []
        self.props = []
        self.zones = defaultdict(list)

    def near(self, tree):
        return np.sort(tree.query(self.region, predicate='intersects'))

    def add(self, order, surface, shape, level=0, kerbed=False):
        if not shape.is_empty:
            self.ground.append((order, SURFACES.index(surface), level, kerbed, shape))

    def stroke(self, style, line, level=0):
        for part in shapely.get_parts(line):
            if part.geom_type == 'LineString' and part.length > 0.2:
                self.strokes.append((STYLES.index(style), level, part))


def bake(place):
    pack = Pack(*place)
    land(pack)
    roads(pack)
    lots(pack)
    markings(pack)
    rails(pack)
    walls(pack)
    furnish.furnish(pack, G, noise)
    return place, write(pack)


def land(pack):
    use = [G['use'][index] for index in pack.near(G['use_tree'])]
    use.sort(key=lambda item: item[2])
    groups = {}
    for shape, surface, order, name in use:
        groups.setdefault((order, surface), []).append(shape)
        pack.zones[name].append(shape)
    # Dense blocks have paved yards.
    houses_ = pack.near(G['house_tree'])
    dense = [G['blocks'][index] for index in pack.near(G['blocks_tree'])]
    if dense:
        pack.add(0.5, 'concrete', unary_union(dense).buffer(6).buffer(-6))
    for (order, surface), shapes in groups.items():
        shape = unary_union([part if part.is_valid else part.buffer(0) for part in shapes])
        if surface == 'water':
            pack.add(order, 'shallows', shape)
            pack.add(order + 0.1, 'water', shape.buffer(-1.6, quad_segs=2))
            pack.water = shape
        else:
            pack.add(order, surface, shape)
    streams = [G['streams'][index] for index in pack.near(G['streams_tree'])]
    if streams:
        pack.add(5.9, 'shallows', unary_union([line.buffer(half, quad_segs=2) for line, half in streams]))
    pack.houses = houses_


def fronts(pack, ring, lines, wide):
    """In the inner city people walk on slabs right up to the houses: whatever narrow strip is left between them and the pavement."""
    near = [k for k in np.flatnonzero(wide) if math.hypot(*G['middle'][pack.near_edges[k]]) < 4200]
    houses_ = [G['houses'][index] for index in pack.houses if math.hypot(*shapely.get_coordinates(shapely.centroid(G['houses'][index]))[0]) < 4400]
    if not near or not houses_:
        return shapely.Polygon()
    reach = 7
    close = unary_union(shapely.buffer(lines[near], 22, quad_segs=2))
    walls_ = unary_union([shape for shape in houses_ if shape.intersects(close)])
    front = unary_union([ring, walls_]).buffer(reach, join_style='mitre').buffer(-reach, join_style='mitre').difference(walls_).intersection(close)
    front = front.buffer(-0.3).buffer(0.35, quad_segs=2)
    pack.add(6.4, 'pavement', front)
    return front


def roads(pack):
    edges = G['edges']
    near = pack.near(G['tree'])
    pack.near_edges = near
    lines, half, level, rank = G['lines'][near], G['half'][near], G['level'][near], G['rank'][near]
    pave = G['pave'][near]
    kind = np.array([edges[index]['kind'] for index in near])
    surface = np.array([edges[index]['surface'] for index in near])
    # Where people have the street to themselves, small roads look like the rest of the square.
    walk = [shape for name in ('pedestrian', 'plaza') for shape in pack.zones.get(name, [])]
    if walk and len(near):
        zone = unary_union([shape.buffer(0) for shape in walk])
        inside = shapely.length(shapely.intersection(lines, zone)) > shapely.length(lines) * 0.5
        calm = inside & (rank <= 2) & (level == 0)
        surface[calm] = 'paving'
        pave = np.where(calm, 0, pave)
    buffers = shapely.buffer(lines, half, **ROUND) if len(near) else np.array([])
    kerbed = pave > 0
    pack.decks, pack.tubes, pack.ups, pack.downs = [], [], [], []
    pack.under = []
    pack.pavement = pack.front = shapely.Polygon()

    # Rounded corners where streets meet: closing gaps narrower than the radius, but only near the junction.
    position = {index: k for k, index in enumerate(near)}
    corners = defaultdict(list)
    seen = set()
    for index in near:
        for key in (edges[index]['a'], edges[index]['b']):
            if key in seen:
                continue
            seen.add(key)
            arms = [index for index, _ in G['arms'][key]]
            if len(arms) < 3 and not (len(arms) == 2 and abs(edges[arms[0]]['half'] - edges[arms[1]]['half']) > 0.3):
                continue
            x, y = G['nodes'][key]
            if not pack.region.contains(shapely.Point(x, y)):
                continue
            best = max(arms, key=lambda index: edges[index]['rank'])
            top = edges[best]
            here = top['level']
            shapes = [buffers[position[index]] for index in arms if index in position and edges[index]['level'] == here]
            if len(shapes) < 2:
                continue
            radius = 6 if top['rank'] >= 4 else 4 if top['rank'] >= 1 else 2
            disc = shapely.Point(x, y).buffer(top['half'] + radius + 5, quad_segs=4)
            mixed = unary_union(shapes)
            local = mixed.intersection(disc)
            filled = local.buffer(radius, quad_segs=4).buffer(-radius, quad_segs=4).difference(mixed)
            if not filled.is_empty:
                k = position.get(best)
                corners[here, top['surface'] if k is None else surface[k], (edges[best]['pave'] if k is None else pave[k]) > 0].append(filled)

    for lvl in (0, 1, -1):
        here = level == lvl
        if not here.any():
            continue
        base = {0: 7, 1: 20, -1: 40}[lvl]
        for k, name in enumerate(('dirt', 'gravel', 'paving', 'setts', 'asphalt')):
            for main in (False, True):
                chosen = here & (surface == name) & (kerbed == main)
                shapes = list(buffers[chosen]) + corners.get((lvl, name, main), [])
                if shapes:
                    shape = unary_union(shapes).simplify(0.06)
                    pack.add(base + 0.1 * k + (2 if main else 0), name, shape, lvl, main or (name == 'setts' and lvl == 0))
        wide = here & kerbed
        if wide.any():
            ring = unary_union(shapely.buffer(lines[wide], half[wide] + pave[wide], **ROUND)).buffer(2, quad_segs=2).buffer(-2, quad_segs=2).simplify(0.08)
            pack.add(base + 1, 'pavement', ring, lvl)
            if lvl == 0:
                pack.front = fronts(pack, ring, lines, wide)
                pack.pavement = unary_union([ring, pack.front])
    ground = level == 0
    pack.carriage = unary_union(list(buffers[ground]) + [shape for (lvl, _, _), list_ in corners.items() if lvl == 0 for shape in list_]) if ground.any() else shapely.Polygon()
    pack.main = unary_union(list(buffers[ground & (rank > 0)])) if (ground & (rank > 0)).any() else shapely.Polygon()

    # Decks, tubes and the ways onto them.
    for lvl, areas, entries, extra in ((1, pack.decks, pack.ups, 0.4), (-1, pack.tubes, pack.downs, 0.3)):
        here = np.flatnonzero(level == lvl)
        for k in here:
            areas.append(shapely.buffer(lines[k], half[k] + pave[k] + extra, **FLAT))
            edge = edges[near[k]]
            for key in (edge['a'], edge['b']):
                arms = [(index, end) for index, end in G['arms'][key] if edges[index]['level'] == 0]
                if not arms and lvl == 1 and len(G['arms'][key]) == 1:
                    continue
                for index, end in arms:
                    other = edges[index]
                    line = other['line'] if end == 0 else shapely.reverse(other['line'])
                    entries.append(substring(line, 0, 10).buffer(other['half'] + (other['pave'] if lvl == 1 else 0) + extra, **FLAT))
                    # A joint in the middle of the deck would leave a gap at the bend.
                areas.append(shapely.Point(G['nodes'][key]).buffer(half[k] * 0.98, quad_segs=3)) if not arms else None
        areas += [shape for (at, _, _), list_ in corners.items() if at == lvl for shape in list_]
        # The rounded ends of a road up here would lie across the one that leads on.
        if areas:
            whole = unary_union(areas)
            pack.ground = [item if item[2] != lvl else (*item[:4], item[4].intersection(whole)) for item in pack.ground]
    road_decks = unary_union(pack.decks) if pack.decks else shapely.Polygon()
    if not road_decks.is_empty:
        sides = road_decks.boundary.difference(unary_union(pack.ups).buffer(0.3)) if pack.ups else road_decks.boundary
        pack.stroke('parapet', sides, 1)
    tube = unary_union(pack.tubes) if pack.tubes else shapely.Polygon()
    if not tube.is_empty:
        mouths = unary_union(pack.downs) if pack.downs else shapely.Polygon()
        pack.stroke('tunnel_wall', tube.boundary.difference(mouths.buffer(0.3)), -1)
        pack.stroke('portal', tube.boundary.intersection(mouths.buffer(0.3)), 0)
        pack.add(39, 'concrete', tube, -1)

    paths = [G['paths'][index] for index in pack.near(G['paths_tree'])]
    pack.crossings = []
    groups = defaultdict(list)
    for path in paths:
        if path['sub'] in ('crosswalk', 'cycle_crossing'):
            pack.crossings.append(path)
            continue
        width = path['width'] if path['width'] and 0.6 < path['width'] < 8 else PATHS[path['kind']]
        name = {'gravel': 'gravel', 'dirt': 'dirt', 'unpaved': 'gravel', 'paving_stones': 'paving', 'paved': 'pavement', 'metal': 'concrete'}.get(path['surface'])
        if path['kind'] == 'cycleway':
            name = 'cycle' if name in (None, 'pavement', 'paving') else name
        elif path['kind'] == 'steps':
            name = 'paving'
        elif name is None:
            name = 'gravel' if path['kind'] == 'footway' else 'dirt'
        shape = path['line'].buffer(width / 2, **ROUND)
        groups[path['level'], name].append(shape)
        if path['level'] == 1:
            pack.decks.append(path['line'].buffer(width / 2 + 0.2, **FLAT))
            for end in (0, 1):
                ends = shapely.get_coordinates(path['line'])
                a, b = (ends[0], ends[1]) if end == 0 else (ends[-1], ends[-2])
                d = math.dist(a, b) or 1
                out = (a[0] - (b[0] - a[0]) / d * 5, a[1] - (b[1] - a[1]) / d * 5)
                pack.ups.append(shapely.LineString([a, out]).buffer(width / 2 + 0.2, **FLAT))
    order = {'dirt': 0, 'gravel': 1, 'pavement': 2, 'paving': 3, 'concrete': 4, 'cycle': 5}
    pack.footways = {}
    for (lvl, name), shapes in groups.items():
        shape = unary_union(shapes).simplify(0.06)
        whole = shape
        if lvl == 0:
            # On pavements and squares only cycle paths stand out.
            covered = [] if name == 'cycle' else [pack.pavement]
            if name != 'gravel':
                covered += [part.buffer(0) for zone in ('pedestrian', 'plaza', 'platform') for part in pack.zones.get(zone, [])]
            shape = shape.difference(unary_union(covered)) if covered else shape
        # Cycle paths on a pavement are drawn above it.
        pack.add((8.5 if name == 'cycle' else 6.5 + order[name] * 0.01) if lvl == 0 else 21.5, name, shape, lvl)
        if lvl == 0:
            pack.footways[name] = whole


def markings(pack):
    edges = G['edges']
    near = pack.near_edges
    if len(near) == 0:
        return
    chosen = [index for index in near if edges[index]['rank'] >= 3 and not (edges[index]['rank'] == 3 and edges[index]['pave'] > 0)]
    lines = [G['lines'][index] for index in near]
    tree = STRtree(lines)
    built = unary_union([shape for name in ('residential', 'commercial', 'industrial', 'retail') for shape in pack.zones.get(name, [])])
    shapely.prepare(built)
    crossings = []
    for index in chosen:
        edge = edges[index]
        line, length, level = edge['line'], edge['line'].length, edge['level']
        rank, half = edge['rank'], edge['half']
        if edge['control'][0] == 6 or edge['control'][1] == 6:
            if length < 28:
                continue
        real = [len(G['arms'][key]) > 2 for key in (edge['a'], edge['b'])]
        start = edge['clear'][0] + 0.8 if real[0] and edge['control'][0] != 3 and edge['kind'] != 'motorway' else 0
        controlled = real[1] and edge['control'][1] in (1, 2, 4)
        end = length - (edge['stop'][1] if controlled else edge['clear'][1] + 0.8 if real[1] and edge['control'][1] != 3 and edge['kind'] != 'motorway' else 0)
        back = edge['stop'][0] if real[0] and edge['control'][0] in (1, 2, 4) and not edge['oneway'] else start
        if end - start < 4:
            continue
        # Lines of a road end where another carriageway runs into it.
        others = [G['lines'][near[k]].buffer(edges[near[k]]['half'] - 0.2, **FLAT) for k in tree.query(line, predicate='dwithin', distance=half + 8)
                  if near[k] != index and edges[near[k]]['level'] == level and edges[near[k]]['rank'] >= min(rank, 8) - (1 if rank >= 8 else 0)
                  and not goes_on(edge, edges[near[k]])]
        hole = unary_union(others) if others else None

        def mark(style, offset, low, high):
            if high - low < 1:
                return
            piece = substring(line, low, high)
            if offset:
                piece = shapely.offset_curve(piece, offset, quad_segs=2)
                if offset < 0 and piece.geom_type == 'LineString' and piece.length > 0:
                    first = shapely.get_coordinates(piece)[0]
                    if math.dist(first, line.interpolate(low).coords[0]) > math.dist(first, line.interpolate(high).coords[0]):
                        piece = shapely.reverse(piece)
            if hole is not None:
                piece = piece.difference(hole)
            pack.stroke(style, piece, level)

        lane, lanes = edge['lane'], edge['lanes']
        motorway = rank >= 8
        town = built.intersects(line) or edge['pave'] > 0
        if edge['oneway']:
            wide = min(lane, (2 * half - 0.4) / max(lanes, 1))
            left = -wide * lanes / 2
            if motorway or not town:
                mark('motorway_edge' if motorway else 'rural_edge', left, start, end)
                mark('motorway_edge' if motorway else 'rural_edge', left + wide * lanes, start, end)
            for k in range(1, lanes):
                if motorway:
                    mark('motorway_lane', left + wide * k, start, end)
                else:
                    solid = max(end - 18, start) if edge['control'][1] == 1 else end
                    mark('lane', left + wide * k, start, solid)
                    mark('lane_solid', left + wide * k, solid, end)
        elif half >= 2.6:
            solid = max(end - 18, (start + end) / 2) if edge['control'][1] in (1, 4) else end
            early = min(back + 18, (start + end) / 2) if edge['control'][0] in (1, 4) else start
            mark('centre' if town else 'rural_centre', 0, max(early, start), solid)
            mark('centre_solid', 0, start, early)
            mark('centre_solid', 0, solid, end)
            for k in range(1, lanes):
                mark('lane', lane * k, start, end)
                mark('lane', -lane * k, start, end)
            if not town:
                mark('rural_edge', half - 0.35, start, end)
                mark('rural_edge', -half + 0.35, start, end)

        for at_end, control in ((True, edge['control'][1]), (False, edge['control'][0])):
            if not real[at_end] or control not in (1, 2, 4) or motorway or (edge['oneway'] and not at_end) or edge['link'] and control == 2 and length < 15:
                continue
            s = length - edge['stop'][1] if at_end else edge['stop'][0]
            p = line.interpolate(s)
            q = line.interpolate(s + (0.5 if at_end else -0.5))
            d = math.dist(p.coords[0], q.coords[0])
            if d < 0.1:
                continue
            fx, fy = (q.x - p.x) / d, (q.y - p.y) / d
            low, high = (-half + 0.15, half - 0.15) if edge['oneway'] else (0.1, half - (2.1 if edge['parking'] else 0.15))

            def beside(right, forward):
                return (p.x + fx * forward - fy * right, p.y + fy * forward + fx * right)
            bar = shapely.LineString([beside(low, 0), beside(high, 0)])
            if hole is not None and hole.contains(bar.centroid):
                continue
            pack.stroke('yield' if control == 2 else 'stop', bar, level)
            if control != 1:
                continue
            crossings.append((shapely.Point(beside(0, 2.6)), shapely.LineString([beside(-half - 0.3, 2.6), beside(half + 0.3, 2.6)]), level))
            count = lanes if edge['oneway'] else lanes
            wide = min(lane, (2 * half - 0.4) / count) if edge['oneway'] else lane
            if count < 2 or end - start < 22:
                continue
            for k in range(count):
                offset = (-wide * count / 2 + wide * (k + 0.5)) if edge['oneway'] else wide * (k + 0.5)
                name = 'straight_right' if k == count - 1 else 'left' if k == 0 and count > 2 else 'straight_left' if k == 0 else 'straight'
                for away in (10, 26):
                    if away + 6 < end - start:
                        pack.symbols.append((ARROWS.index(name), level, *beside(offset, -away), math.atan2(fy, fx)))

    # Where people cross: mapped crossings, and one in front of every light without any.
    mapped = [path['line'] for path in pack.crossings]
    known = STRtree(mapped) if mapped else None
    lights = STRtree([point for point, _, _ in crossings]) if crossings else None
    for point, line, level in crossings:
        if known is None or len(known.query(point, predicate='dwithin', distance=7)) == 0:
            furt(pack, line, 2.6, level)
    for path in pack.crossings:
        for part in shapely.get_parts(path['line'].intersection(pack.main)):
            if part.geom_type != 'LineString' or part.length < 2.5:
                continue
            c = shapely.get_coordinates(part)
            straight = shapely.LineString([c[0], c[-1]])
            middle = straight.centroid
            if lights is not None and len(lights.query(middle, predicate='dwithin', distance=16)):
                furt(pack, straight, 3.0, path['level'])
            elif part.length > 4.5 and noise(round(middle.x), round(middle.y)) < 0.45:
                pack.stroke('zebra', straight, path['level'])
                # A sign for either direction, on the right in front of it.
                dx, dy = (c[-1] - c[0]) / math.dist(c[0], c[-1])
                for side in (1, -1):
                    fx, fy = side * dy, -side * dx
                    reach = part.length / 2 + 0.8
                    pack.stripes.append((middle.x - fy * reach - fx * 2.6, middle.y + fx * reach - fy * 2.6, math.atan2(fy, fx)))


def furt(pack, line, wide, level):
    """Two broken lines with room for people in between."""
    for side in (1, -1):
        pack.stroke('furt', shapely.offset_curve(line, side * wide / 2), level)


def goes_on(edge, other):
    """Whether another edge only continues this one."""
    if other['rank'] < edge['rank'] and edge['rank'] < 8:
        return True
    for end, key in enumerate((edge['a'], edge['b'])):
        for at, name in enumerate((other['a'], other['b'])):
            if key == name:
                turn = abs(math.remainder(other['heads'][at] - edge['heads'][end], math.tau))
                if turn > 2.6:
                    return edge['rank'] < 8 or other['kind'] == edge['kind']
    return False


def lots(pack):
    """Car parks along their aisles, single spaces, and cars at the kerb."""
    edges = G['edges']
    near = pack.near_edges
    spots = []
    lots_ = [G['lots'][index] for index in pack.near(G['lots_tree'])]
    houses_ = STRtree(G['houses'][pack.houses]) if len(pack.houses) else None
    if lots_:
        ground = unary_union([lot.buffer(0) for lot in lots_])
        shapely.prepare(ground)
        lines, places = [], []
        taken = []
        for index in near:
            edge = edges[index]
            if edge['kind'] not in ('parking_aisle', 'service', 'driveway') or edge['level'] != 0 or not ground.intersects(edge['line']):
                continue
            line, half = edge['line'], max(edge['half'], 2.5)
            for side in (1, -1):
                count = int((line.length - 3) // 2.5)
                for k in range(count):
                    s = 1.5 + 2.5 * k
                    p, q = line.interpolate(s), line.interpolate(s + 2.5)
                    d = math.dist(p.coords[0], q.coords[0])
                    if d < 2.3:
                        continue
                    fx, fy = (q.x - p.x) / d, (q.y - p.y) / d
                    rx, ry = -fy * side, fx * side
                    corners = [(p.x + rx * a + fx * b, p.y + ry * a + fy * b) for a, b in ((half, 0), (half + 5, 0), (half + 5, 2.5), (half, 2.5))]
                    lines.append(corners)
                    places.append((p.x + rx * (half + 2.4) + fx * 1.25, p.y + ry * (half + 2.4) + fy * 1.25, math.atan2(ry, rx)))
        if lines:
            boxes = shapely.polygons(np.array(lines))
            inner = shapely.buffer(boxes, -0.35)
            good = shapely.contains(ground, inner)
            roads_ = STRtree(G['lines'][near])
            hits, others = roads_.query(inner, predicate='dwithin', distance=0.9)
            good[hits] = False
            if houses_ is not None:
                hits, _ = houses_.query(inner, predicate='intersects')
                good[hits] = False
            order = np.flatnonzero(good)
            pairs = STRtree(inner[order]).query(inner[order], predicate='intersects') if len(order) else [[], []]
            for i, j in zip(*pairs):
                if i > j and good[order[j]]:
                    good[order[i]] = False
            for k in np.flatnonzero(good):
                pack.stroke('bay', shapely.LineString([lines[k][0], lines[k][1]]))
                pack.stroke('bay', shapely.LineString([lines[k][3], lines[k][2]]))
                x, y, angle = places[k]
                if noise(x, y) < 0.55:
                    pack.cars.append((x, y, angle if noise(y, x) < 0.7 else angle + math.pi))
    for index in pack.near(G['spaces_tree']):
        space = G['spaces'][index]
        pack.stroke('bay', space.boundary)
        rect = shapely.get_coordinates(space.minimum_rotated_rectangle)
        if len(rect) < 5 or not 9 < space.area < 26:
            continue
        a, b, c = rect[:3]
        if math.dist(a, b) < math.dist(b, c):
            a, b, c = b, c, rect[3]
        x, y = rect[:4].mean(axis=0)
        if noise(x, y) < 0.6:
            pack.cars.append((x, y, math.atan2(b[1] - a[1], b[0] - a[0])))

    # At the kerb, on both sides, facing the way they drove.
    points, angles, owners = [], [], []
    for index in near:
        edge = edges[index]
        if edge['parking'] != 2 or edge['level'] != 0:
            continue
        line = edge['line']
        s = edge['clear'][0] + 6
        last = line.length - edge['clear'][1] - 6
        while s < last:
            p, q = line.interpolate(s - 1), line.interpolate(s + 1)
            d = math.dist(p.coords[0], q.coords[0])
            if d > 1.9:
                fx, fy = (q.x - p.x) / d, (q.y - p.y) / d
                for side in (1, -1):
                    if noise(p.x * side, p.y) < 0.6:
                        points.append(((p.x + q.x) / 2 - fy * side * (edge['half'] - 1.05), (p.y + q.y) / 2 + fx * side * (edge['half'] - 1.05)))
                        flip = math.pi if side < 0 and not edge['oneway'] else 0
                        angles.append(math.atan2(fy, fx) + flip)
                        owners.append(index)
            s += 6.1
    if points:
        places = shapely.points(points)
        good = np.ones(len(points), dtype=bool)
        hits, others = STRtree(G['lines'][near]).query(places, predicate='dwithin', distance=5.5)
        for i, j in zip(hits, others):
            other = edges[near[j]]
            if near[j] != owners[i] and good[i] and other['level'] == 0:
                gap = other['half'] + (1.2 if other['rank'] > 0 else 1.6)
                if G['lines'][near[j]].distance(places[i]) < gap:
                    good[i] = False
        blocked = [path['line'] for path in pack.crossings] + [shapely.Point(p) for name in ('bus_stop', 'traffic_signals') if name in G['points']
                                                               for p in G['points'][name][pack.near(G['point_trees'][name])]]
        if blocked:
            hits, _ = STRtree(blocked).query(places, predicate='dwithin', distance=5)
            good[hits] = False
        for k in np.flatnonzero(good):
            pack.cars.append((*points[k], angles[k]))


def rails(pack):
    lines = {0: [], 1: []}
    for index in pack.near(G['rails_tree']):
        rail = G['rails'][index]
        level = min(rail['level'], 1)
        lines[level].append(rail['line'])
        pack.stroke('rail', rail['line'], level)
    if lines[0]:
        pack.add(6.3, 'gravel', unary_union([line.buffer(1.75, **ROUND) for line in lines[0]]).buffer(1).buffer(-1).simplify(0.08))
    if lines[1]:
        shape = unary_union([line.buffer(2.3, **FLAT) for line in lines[1]]).buffer(1).buffer(-1)
        pack.add(21.2, 'gravel', shape, 1)
        pack.decks.append(shape)
        pack.stroke('parapet', shape.boundary, 1)
    beds = []
    for index in pack.near(G['trams_tree']):
        tram = G['trams'][index]
        level = min(tram['level'], 1)
        pack.stroke('tram', tram['line'], level)
        if level == 0:
            beds.append(tram['line'].buffer(1.5, **ROUND))
    if beds:
        # Beside the street tracks lie in grass or gravel, in the street in the asphalt.
        pack.add(6.4, 'grass', unary_union(beds).buffer(0.8).buffer(-0.8).simplify(0.08))


def walls(pack):
    open_ = [pack.carriage.buffer(0.4)] + [shape.buffer(0.2) for shape in pack.footways.values()]
    gaps = unary_union([shape for shape in open_ if not shape.is_empty]) if open_ else shapely.Polygon()
    shapely.prepare(gaps)
    for index in pack.near(G['walls_tree']):
        line, style = G['walls'][index]
        pack.stroke(style, line.difference(gaps) if gaps.intersects(line) else line)
    # Barriers beside motorways, open where slip roads leave.
    edges = G['edges']
    chosen = [index for index in pack.near_edges if edges[index]['kind'] in ('motorway', 'motorway_link')]
    if chosen:
        whole = unary_union([edges[index]['line'].buffer(edges[index]['half'] + 0.75, **ROUND) for index in chosen if edges[index]['level'] == 0])
        others = unary_union([edges[index]['line'].buffer(edges[index]['half'] + 0.5, **ROUND) for index in pack.near_edges if edges[index]['level'] == 0 and index not in chosen] or [shapely.Polygon()])
        for part in polygons(whole):
            pack.stroke('guard', part.boundary.difference(others))


def write(pack):
    counts = 0
    tiles = []
    shapes = np.array([item[4] for item in pack.ground], dtype=object)
    lines = np.array([item[2] for item in pack.strokes], dtype=object)
    shape_tree, line_tree = STRtree(shapes), STRtree(lines)
    deck = unary_union(pack.decks) if pack.decks else shapely.Polygon()
    tube = unary_union(pack.tubes) if pack.tubes else shapely.Polygon()
    ups = unary_union(pack.ups).difference(deck) if pack.ups else shapely.Polygon()
    downs = unary_union(pack.downs).difference(tube) if pack.downs else shapely.Polygon()
    under = links(pack, deck)
    roof_tree = STRtree(G['houses'][pack.houses])
    house_shapes = open_houses(pack)
    reaches = [0 if not (spec.get('fixed') or spec.get('flat')) else math.hypot(spec['length'], spec['width']) / 2 / PIXELS + (6 if spec.get('canopy') else 0) for spec in furnish.PROPS.values()]
    for row in range(PACK // TILE):
        for column in range(PACK // TILE):
            x, y = pack.x + column * TILE, pack.y + row * TILE
            rect = box(x - MARGIN, y - MARGIN, x + TILE + MARGIN, y + TILE + MARGIN)
            origin = np.array([x, y])
            out = Stream()

            def rings(shape):
                parts = [ring for part in polygons(shape) if part.area > 0.04 for ring in (part.exterior, *part.interiors)]
                out.put(len(parts))
                for ring in parts:
                    out.line((shapely.get_coordinates(ring)[:-1] - origin) * PIXELS)

            found = sorted(shape_tree.query(rect, predicate='intersects'), key=lambda k: (pack.ground[k][0], k))
            pieces = [(pack.ground[k], shapely.intersection(shapes[k], rect)) for k in found]
            pieces = [(item, piece) for item, piece in pieces if piece.area > 0.05]
            out.put(len(pieces))
            for (_, surface, level, kerbed, _), piece in pieces:
                out.put(surface, level, int(kerbed))
                rings(piece)

            wide = box(x - 6, y - 6, x + TILE + 6, y + TILE + 6)
            strokes = []
            for k in np.sort(line_tree.query(wide, predicate='intersects')):
                style, level, line = pack.strokes[k]
                # A dashed line keeps its rhythm across tiles, so it is not cut.
                strokes += [(style, level, part) for part in ([line] if line.length < 120 else shapely.get_parts(line.intersection(wide))) if part.geom_type == 'LineString']
            out.put(len(strokes))
            for style, level, line in strokes:
                out.put(style, level)
                out.line((shapely.get_coordinates(line) - origin) * PIXELS)

            inside = lambda px, py: x <= px < x + TILE and y <= py < y + TILE
            symbols = [item for item in pack.symbols if x - 6 <= item[2] < x + TILE + 6 and y - 6 <= item[3] < y + TILE + 6]
            out.put(len(symbols))
            for kind, level, px, py, angle in symbols:
                out.put(kind, level, round((px - x) * PIXELS), round((py - y) * PIXELS), round(angle / math.tau * 256) % 256)

            roofs = [k for k in roof_tree.query(box(x - 40, y - 40, x + TILE + 2, y + TILE + 2), predicate='intersects')]
            out.put(len(roofs))
            for k in np.sort(roofs):
                kind, height, tone, name, roll = G['house'][pack.houses[k]]
                shape = house_shapes[k]
                centre = shape.centroid
                if shape.is_empty:
                    out.put(0, 0, 0, 0, 0, 0, 0)
                    continue
                own = shape.intersects(box(x, y, x + TILE, y + TILE))
                out.put(kind, round(height * 10), tone, int(roll * 65536), int(own))
                rings(shape)
                mask = pack.gables.get(k)
                out.put(len(mask) if mask is not None else 0)
                if mask is not None:
                    out.put(*mask)

            # What reaches over the edge of a tile is drawn in both of them; only its own one makes it solid.
            own = [item for item in pack.props if inside(item[1], item[2]) or x - (r := reaches[item[0] >> 1]) < item[1] < x + TILE + r and y - r < item[2] < y + TILE + r]
            out.put(len(own))
            for kind, px, py, angle in own:
                out.put(kind, round((px - x) * PIXELS), round((py - y) * PIXELS), round(angle / math.tau * 256) % 256)

            own = [item for item in pack.cars if inside(item[0], item[1])]
            out.put(len(own))
            for px, py, angle in own:
                out.put(round((px - x) * PIXELS), round((py - y) * PIXELS), round(angle / math.tau * 256) % 256)

            for shape in (deck, ups, tube, downs):
                rings(shapely.intersection(shape, rect) if shape.intersects(rect) else shapely.Polygon())
            woods = [shape for name in ('wood', 'forest') for shape in pack.zones.get(name, []) if shape.intersects(rect)]
            clear = pack.clearing
            woods = unary_union([shape.buffer(0) for shape in woods]).intersection(rect).difference(clear) if woods else shapely.Polygon()
            rings(woods.simplify(0.5))

            lanes = [index for index in pack.near_edges if G['rank'][index] >= 1 and inside(*G['middle'][index])]
            out.put(len(lanes))
            for index in lanes:
                edge = G['edges'][index]
                out.put(int(index), int(edge['a']), int(edge['b']), NAMES.index(edge['kind']), int(edge['oneway']), edge['level'], edge['lanes'], round(edge['lane'] * 20),
                        round(edge['half'] * 20), int(edge['parking'] > 0), int(edge['speed']), *edge['control'], *(round(v * 20) for v in edge['stop']),
                        *(round(v * 20) for v in edge['clear']), *(v + 1 for v in edge['group']), *edge['phase'])
                out.line((shapely.get_coordinates(edge['line']) - origin) * PIXELS)
            tracks = [index for index in pack.near(G['tracks_tree']) if inside(*G['tracks'][index]['middle'])] if G['tracks'] else []
            out.put(len(tracks))
            for index in tracks:
                track = G['tracks'][index]
                out.put(int(index), track['a'], track['b'], track['heading'], track['level'], len(track['stops']), *(round(s * 20) for s in track['stops']))
                out.line((shapely.get_coordinates(track['line']) - origin) * PIXELS)
            own = [link for link in under if inside(link[0], link[1])]
            out.put(len(own))
            for ax, ay, bx, by, length, half in own:
                out.put(*(round(v * PIXELS) for v in (ax - x, ay - y, bx - x, by - y, length, half)))
            tiles.append(out.bytes())
    os.makedirs(OUT, exist_ok=True)
    head = np.array([len(tile) for tile in tiles], dtype='<u4').tobytes()
    data = gzip.compress(head + b''.join(tiles), 9, mtime=0)
    with open(os.path.join(OUT, f'{pack.x // PACK}_{pack.y // PACK}.bin'), 'wb') as file:
        file.write(data)
    return len(data)


def links(pack, deck):
    """Ways of the ground below a deck."""
    found = []
    if not deck.is_empty:
        for index in pack.near_edges:
            edge = G['edges'][index]
            if edge['level'] != 0 or not edge['line'].intersects(deck):
                continue
            line = edge['line']
            for part in shapely.get_parts(line.intersection(deck)):
                if part.geom_type != 'LineString':
                    continue
                c = shapely.get_coordinates(part)
                s, t = sorted((line.project(shapely.Point(c[0])), line.project(shapely.Point(c[-1]))))
                if s < 4 or t > line.length - 4:
                    # The way goes on in the next edge; its middle decides.
                    pass
                a, b = line.interpolate(max(s - 4, 0)), line.interpolate(min(t + 4, line.length))
                if t - s > 2:
                    found.append((a.x, a.y, b.x, b.y, t - s + 8, edge['half']))
    found += [(ax, ay, bx, by, length, 3) for ax, ay, bx, by, length in G['tunnels'] if pack.rect.contains(shapely.Point(ax, ay))]
    return found


def open_houses(pack):
    """Houses, with a way through where a road passes. Also finds the edges where a roof does not slope: party walls and gables."""
    shapes = G['houses'][pack.houses].copy()
    pack.gables = {}
    if len(shapes) == 0:
        return shapes
    tree = STRtree(shapes)
    edges = G['edges']
    chosen = [index for index in pack.near_edges if edges[index]['level'] == 0]
    if chosen:
        found, hits = tree.query([edges[index]['line'] for index in chosen], predicate='intersects')
        cuts = defaultdict(list)
        for f, h in zip(found, hits):
            edge = edges[chosen[f]]
            cuts[h].append(edge['line'].buffer(max(min(edge['half'], 6), 1.7) + 0.2, **FLAT))
        for h, list_ in cuts.items():
            shapes[h] = shapes[h].difference(unary_union(list_))
    touching = defaultdict(list)
    for i, j in zip(*tree.query(shapes, predicate='dwithin', distance=0.35)):
        if i != j:
            touching[i].append(j)
    for k, shape in enumerate(shapes):
        kind = G['house'][pack.houses[k]][0]
        if kind not in (PITCHED, CHURCH, SHED) or shape.is_empty or shape.geom_type != 'Polygon' or len(shape.interiors) > 3:
            continue
        ring = shapely.get_coordinates(shape.exterior)
        count = len(ring) - 1
        if count > 60:
            continue
        lengths = np.hypot(*np.diff(ring, axis=0).T)
        mask = np.zeros(count, dtype=int)
        others = touching.get(k, ())
        for i in range(count):
            if others and lengths[i] > 0.5:
                middle = shapely.Point((ring[i] + ring[i + 1]) / 2)
                if any(shapes[j].distance(middle) < 0.45 for j in others):
                    mask[i] = 1
        # A house of its own has a gable at both short ends, or a hipped roof.
        if count <= 6 and G['house'][pack.houses[k]][4] > 0.3:
            order = np.argsort(-lengths)
            long_ = ring[order[0] + 1] - ring[order[0]]
            direction = math.atan2(long_[1], long_[0])
            for i in range(count):
                step = ring[i + 1] - ring[i]
                if abs(math.sin(math.atan2(step[1], step[0]) - direction)) > 0.8:
                    mask[i] = 1
        if mask.all():
            mask[np.argmax(lengths)] = 0
        if mask.any():
            pack.gables[k] = [int(v) for v in mask]
    return shapes


def FOREST(furnish):
    """Kinds that stand close together in forests, conifers beside conifers."""
    wanted = 'spruce pine_medium pine_large fir_ larch douglas birch beech hornbeam oak_a oak_b maple ash_ rowan linden elm'.split(' ')
    return [kind for word in wanted for kind in furnish.CONIFERS + furnish.BROAD if word in kind]


def index_file(sizes):
    import furnish
    with open(os.path.join(OUT, 'index.json'), 'w') as file:
        json.dump(dict(about='Made by tools/munich. See README.md.', tile=TILE, pack=PACK, left=LEFT, top=TOP, right=RIGHT, bottom=BOTTOM, surfaces=SURFACES, styles=STYLES, arrows=ARROWS,
                       roads=NAMES, props=furnish.KINDS,
                       trees=[furnish.KINDS.index(kind) for kind in FOREST(furnish)]), file)


def dense_blocks():
    """What lies between streets, wherever houses take up a good part of it."""
    streets = G['lines'][(G['rank'] >= 1) & (G['level'] == 0)]
    faces = shapely.get_parts(shapely.polygonize([streets]))
    faces = faces[shapely.area(faces) < 90000]
    tree = STRtree(faces)
    built = np.zeros(len(faces))
    houses_, hits = tree.query(shapely.centroid(G['houses']), predicate='within')
    np.add.at(built, hits, np.asarray(G['house_area'])[houses_])
    return faces[built > shapely.area(faces) * 0.34]


def main():
    started = time.time()
    load()
    G['middle'] = shapely.get_coordinates(shapely.line_interpolate_point(G['lines'], 0.5, normalized=True))
    import tracks
    G['tracks'] = tracks.build(G)
    G['blocks'] = dense_blocks()
    G['blocks_tree'] = STRtree(G['blocks'])
    G['tracks_tree'] = STRtree([track['line'] for track in G['tracks']])
    print('loaded', round(time.time() - started), flush=True)
    places = [(x, y) for y in range(TOP, BOTTOM, PACK) for x in range(LEFT, RIGHT, PACK)]
    if len(sys.argv) > 1:
        # `rest` bakes only what is missing.
        wanted = [tuple(int(v) * PACK for v in word.split(',')) for word in sys.argv[1:] if word != 'rest']
        places = [place for place in places if place in wanted or 'rest' in sys.argv and not os.path.exists(os.path.join(OUT, f'{place[0] // PACK}_{place[1] // PACK}.bin'))]
    sizes = {}
    with Pool(4) as pool:
        for place, size in pool.imap_unordered(bake, places):
            sizes[place] = size
            print(len(sizes), place, size, round(time.time() - started), flush=True)
    index_file(sizes)
    print('total', sum(sizes.values()) / 1e6, 'MB')


if __name__ == '__main__':
    main()
