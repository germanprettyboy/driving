"""Makes the packs in public/munich from what the other tools prepared: streets (network.py), houses (houses.py), ground (land.py, ground.py) and trees (trees.py). See README.md."""
import gc
import gzip
import json
import math
import os
import pickle
import sys
import time
from collections import Counter, defaultdict

import numpy as np
import pyarrow.parquet as pq
import shapely
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely import STRtree, box
from shapely.ops import substring

import bumps
import city
import flow
import furnish
import ground
import hedges
import hills
import kerb
import mapped
import overhead
import photo
import sprites
import streets
import tracks
import vines
import workers
from area import BOTTOM, CACHE, CITY, LEFT, OUT, PACK, PIXELS, RIGHT, TILE, TOP, flat
from houses import CANOPY, HOME, SEAM, TILES
from network import NAMES, number
from stream import Stream, whole
from streets import EMPTY, FLAT, ROUND, gather, union

SURFACES = ['grass', 'meadow', 'wheat', 'field', 'greens', 'gravel', 'dirt', 'sand', 'concrete', 'paving', 'setts', 'cobble', 'asphalt', 'pavement', 'water',
            'shallows', 'cycle', 'pitch', 'forest', 'track', 'court', 'deck', 'foam']
STYLES = ['centre', 'centre_solid', 'lane', 'lane_solid', 'edge', 'motorway_lane', 'motorway_edge', 'stop', 'yield', 'furt', 'zebra', 'bay', 'chalk', 'rail', 'tram',
          'fence', 'wall', 'hedge', 'guard', 'parapet', 'tunnel_wall', 'portal', 'rail_fence', 'rural_edge', 'rural_centre', 'cycle_line', 'block_line',
          'motorway_left', 'rural_lane', 'cycle_solid', 'rail_metre', 'tram_metre', 'wire', 'kerb', 'noise_wall', 'span', 'beam', 'cable', 'furrow', 'panels', 'truss', 'brace', 'vines', 'warn', 'rural_warn', 'guide', 'bar', 'motorway_block', 'junction_line', 'cycle_furt',
          *hedges.STYLES]
ARROWS = ['straight', 'left', 'right', 'straight_left', 'straight_right', 'left_right', 'merge_left', 'merge_right']
ARROWS += [name + '_long' for name in ARROWS]
# Signs on gantries, one for each lane below.
ARROWS += ['over_ahead', 'over_exit', 'over_both', 'over_light', 'over_ahead_yellow', 'over_exit_yellow', 'over_both_yellow']
ARROWS += ['bicycle', 'wheelchair']
MARGIN = 2
# Ground is written with a number: 1 if it has a kerb, and this more if it is a street, which has no kerb towards other streets.
STREET = 2
# And this more if the kerb of a street stops where it leads into it: streets without a kerb, ways for buses and trams.
OPEN = 4
G = {}

# How land use is drawn, and in which order. Built-up areas are not here: their yards are measured on the photo, see `yards`.
LAND_USE = {
    'greenfield': ('meadow', 1), 'quarry': ('gravel', 1), 'grass': ('grass', 3), 'garden': ('grass', 3), 'village_green': ('grass', 2), 'recreation_ground': ('grass', 1), 'dog_park': ('grass', 2),
    'allotments': ('greens', 1), 'orchard': ('meadow', 1), 'plant_nursery': ('greens', 1), 'vineyard': ('vineyard', 1),
    'greenhouse_horticulture': ('greens', 1), 'meadow': ('meadow', 2), 'golf_course': ('grass', 1), 'fairway': ('pitch', 2), 'green': ('pitch', 3), 'tee': ('pitch', 3),
    'driving_range': ('pitch', 2), 'rough': ('meadow', 2), 'bunker': ('sand', 4), 'water_hazard': ('water', 4), 'lateral_water_hazard': ('water', 4),
    'playground': ('sand', 4), 'plaza': ('paving', 4), 'pedestrian': ('paving', 4), 'traffic_island': ('grass', 4), 'flowerbed': ('greens', 4), 'pitch': ('pitch', 4),
    'track': ('track', 4), 'camp_site': ('meadow', 1), 'sled': ('meadow', 2), 'animal_keeping': ('dirt', 2), 'range': ('meadow', 1),
}
LAND = {'grassland': ('meadow', 2), 'grass': ('grass', 2), 'meadow': ('meadow', 2), 'wetland': ('meadow', 2), 'heath': ('meadow', 2), 'scrub': ('meadow', 2), 'shrubbery': ('greens', 3),
        'wood': ('forest', 2), 'forest': ('forest', 2), 'shingle': ('gravel', 6.6), 'scree': ('gravel', 5), 'bare_rock': ('gravel', 5), 'rock': ('gravel', 5), 'sand': ('sand', 6.6), 'beach': ('sand', 6.6)}
# What the land register calls a piece of ground, where nothing better is known.
REGISTER = {'zone': ('paving', 0.4), 'square': ('paving', 0.4), 'parking': ('asphalt', 0.4), 'rail': ('meadow', 0.2), 'plots': ('greens', 0.2), 'forest': ('forest', 0.2), 'grove': ('meadow', 0.2),
            'heath': ('meadow', 0.2), 'meadow': ('meadow', 0.2), 'pit': ('gravel', 0.2)}
# Where the photo decides what is paved.
YARDS = ('homes', 'works', 'public', 'bare', 'air', 'none', 'sport', 'rail', 'parking', 'street', 'graves', 'square', 'pit')
# Surfaces whose colour is measured: how a field, a lawn or a car park differs from the usual one.
# How the planks of a jetty differ from a bridge of concrete.
PLANKS = (0.8, 0.76, 0.66)
TONED = {'meadow', 'wheat', 'field', 'greens', 'grass', 'pitch', 'track', 'court', 'water', 'paving', 'asphalt', 'sand', 'gravel'}
STONES = ('setts', 'cobble')
SHADED = ('asphalt', 'concrete', *STONES)
# How far from its line the houses beside a street for people may stand.
STROLL = 17
# m² from which a lawn is looked at in parts.
LAWN = 3000
PATHS = {'footway': 2.0, 'path': 1.4, 'steps': 2.6, 'cycleway': 2.0, 'bridleway': 2.0, 'platform': 2.6}


def table(name):
    data = pq.read_table(os.path.join(CACHE, f'{name}.parquet')).to_pydict()
    shapes = shapely.transform(shapely.from_wkb(data.pop('geometry')), flat)
    return data, shapes


def noise(*numbers):
    """A number from 0 to 1 that depends on a place only."""
    x = 0.0
    for k, number_ in enumerate(numbers):
        x += number_ * (12.9898, 78.233, 37.719)[k]
    x = math.sin(x) * 43758.5453
    return x - math.floor(x)


def minus(shape, other):
    """What is left of one shape without another. Borders that touch themselves by a hair stop the exact way; then both are made valid on a fine grid."""
    try:
        return shape.difference(other)
    except shapely.errors.GEOSException:
        return shapely.set_precision(shapely.difference(shapely.make_valid(shape), shapely.make_valid(other), grid_size=0.001), 0, mode='pointwise')


def polygons(shape):
    return [part for part in shapely.get_parts(shape) if part.geom_type == 'Polygon'] if shape.geom_type != 'Polygon' else [shape]


# The directions in which the game can draw rows, see `turned` in src/city/art.ts.
WAYS = np.arctan2((0, 1, 1, 2, 1, 2, 1, 1), (1, 2, 1, 1, 0, -1, -1, -2))


def turned(tone, angle):
    """Adds the direction of rows to a tone."""
    off = np.abs((WAYS - angle + math.pi / 2) % math.pi - math.pi / 2)
    return tone + (int(off.argmin()) << 15) if tone else 0


def neutral():
    """What the photo makes of a grey as bright as white is long: streets are grey, and photos lean towards a colour."""
    grey = np.median(G['street_colours'], axis=0)
    return grey / ground.light_of(grey)


def tone_of(colour, usual, strength=0.85):
    """How a measured colour differs from the usual one of its kind, in 15 bits: 32 steps from half to one and a half times. 0 where nothing was measured."""
    if colour is None or not np.isfinite(colour).all():
        return 0
    usual = np.broadcast_to(np.asarray(usual, dtype=float), 3)
    ratio = (np.asarray(colour) / usual) ** strength
    # What is far brighter or darker than usual keeps at least its hue, or dry grass would shine in fresh green.
    light = float(ground.light_of(ratio * usual) / ground.light_of(usual))
    ratio = np.clip(ratio * np.clip(light, 0.6, 1.32) / light, 0.5, 1.5)
    r, g, b = (int(round(v)) for v in (ratio - 0.5) * 31)
    return 1 + r + (g << 5) + (b << 10)


def parts():
    """The few areas and lines of OpenStreetMap that carry more than the tables of Overture tell. Kept in <cache>/parts.pickle."""
    file, source = os.path.join(CACHE, 'parts.pickle'), os.path.join(CACHE, 'osm.pickle')
    if os.path.exists(file) and os.path.getmtime(file) > os.path.getmtime(source):
        with open(file, 'rb') as stream:
            return pickle.load(stream)
    with open(source, 'rb') as stream:
        base = pickle.load(stream)
    found = dict(bridges=[], lots=[], strips=[], spaces=[], platforms=[], islands=[], weirs=[], walls=[], trees=[])
    for _, shape, tags in base['areas']:
        deep = tags.get('layer', '0').startswith('-') or tags.get('location') == 'underground' or tags.get('tunnel') == 'yes'
        if tags.get('man_made') == 'bridge':
            found['bridges'].append((shape, tags))
        elif tags.get('amenity') == 'parking' and not deep:
            kind = tags.get('parking', 'surface')
            if kind in ('street_side', 'lane', 'on_kerb', 'half_on_kerb', 'shoulder', 'layby'):
                found['strips'].append((shape, tags))
            elif kind in ('surface', 'yes', 'carports', 'garage_boxes'):
                found['lots'].append((shape, tags))
        elif tags.get('amenity') == 'parking_space' and not deep and tags.get('parking') not in ('underground', 'multi-storey'):
            found['spaces'].append((shape, tags))
        elif (tags.get('railway') == 'platform' or tags.get('public_transport') == 'platform' or tags.get('highway') == 'platform') and not deep:
            found['platforms'].append((shape, tags))
        elif tags.get('area:highway') == 'traffic_island':
            found['islands'].append((shape, tags))
        elif tags.get('waterway') in ('weir', 'dam') or tags.get('natural') == 'shoal':
            found['weirs'].append((shape, tags))
    for _, _, coords, tags in base['lines']:
        if tags.get('waterway') in ('weir', 'waterfall', 'dam'):
            found['weirs'].append((shapely.LineString(coords), tags))
        elif tags.get('railway') == 'platform' or tags.get('public_transport') == 'platform':
            found['platforms'].append((shapely.LineString(coords).buffer(1.3, cap_style='flat'), tags))
        elif 'noise_barrier' in (tags.get('wall'), tags.get('barrier')):
            found['walls'].append((shapely.LineString(coords), 'noise_wall'))
    for _, x, y, tags in base['points']:
        if tags.get('natural') == 'tree':
            found['trees'].append((x, y, number(tags.get('height'), 0), number(tags.get('diameter_crown'), 0), tags.get('leaf_type', ''), tags.get('genus', '')))
    with open(file, 'wb') as out:
        pickle.dump(found, out, protocol=5)
    print({name: len(list_) for name, list_ in found.items()}, flush=True)
    return found


def busways(edges):
    """Streets without everyday traffic that buses take all the same: stations, loops, lanes across squares. Known once buses.py has run."""
    found, file = np.zeros(len(edges), dtype=bool), os.path.join(OUT, 'buses.json')
    if not os.path.exists(file):
        print('no buses.json, so buses will not get through their stations')
        return found
    with open(file) as data:
        found[np.cumsum(json.load(data)['streets'])] = True
    found &= np.array([edge['rank'] < 1 for edge in edges])
    print('ways for buses only', int(found.sum()), 'with', round(sum(edges[k]['line'].length for k in np.flatnonzero(found)) / 1000, 1), 'km')
    return found


def load():
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        network = pickle.load(file)
    edges = network['edges']
    G['edges'] = edges
    G['lines'] = np.array([edge['line'] for edge in edges], dtype=object)
    G['axes'] = np.array([edge['axis'] for edge in edges], dtype=object)
    for name in ('half', 'pave', 'level', 'rank', 'a', 'b'):
        G[name] = np.array([edge[name] for edge in edges])
    G['tree'] = STRtree(G['lines'])
    G['nodes'] = network['nodes']
    arms = defaultdict(list)
    for index, edge in enumerate(edges):
        arms[edge['a']].append((index, 0))
        arms[edge['b']].append((index, 1))
    G['arms'] = arms
    G['next'] = streets.neighbours(edges, arms)
    G['divided'] = streets.divided(edges, network['forks'])
    G['tunnels'] = tunnels(edges, arms)
    G['shade'] = street_tones(edges)
    for name in ('rails', 'trams', 'paths'):
        G[name] = network[name]
        G[name + '_tree'] = STRtree([item['line'] for item in network[name]])

    more = parts()
    for name in ('bridges', 'strips', 'platforms', 'islands', 'weirs'):
        G[name] = more[name]
        G[name + '_tree'] = STRtree([shape for shape, _ in more[name]])
    G['lots'] = [shape for shape, _ in more['lots']]
    G['spaces'] = [shape for shape, _ in more['spaces']]

    use = []
    data, shapes = table('land_use')
    G['zones'] = []
    for shape, name in zip(shapes, data['class']):
        if shape.geom_type not in ('Polygon', 'MultiPolygon'):
            continue
        G['zones'].append((shape, name))
        if name == 'farmland':
            use.append((shape, 'farm', 1))
        elif name in LAND_USE:
            use.append((shape, *LAND_USE[name]))
    data, shapes = table('land')
    for shape, name in zip(shapes, data['class']):
        if name in LAND and shape.geom_type in ('Polygon', 'MultiPolygon'):
            G['zones'].append((shape, name))
            use.append((shape, *LAND[name]))
    data, shapes = table('water')
    streams = []
    for shape, name, level in zip(shapes, data['class'], data['level']):
        if (level or 0) < 0:
            continue
        if shape.geom_type in ('Polygon', 'MultiPolygon'):
            G['zones'].append((shape, name))
            use.append((shape, 'water', 6))
        elif shape.geom_type == 'LineString' and name in ('stream', 'ditch', 'drain', 'canal'):
            streams.append((shape, {'stream': 1.3, 'canal': 2.0}.get(name, 0.7)))
    data, shapes = table('infrastructure')
    G['points'] = defaultdict(list)
    G['walls'] = list(more['walls'])
    styles = {'fence': 'fence', 'wall': 'wall', 'hedge': 'hedge', 'retaining_wall': 'wall', 'guard_rail': 'guard', 'handrail': 'fence', 'jersey_barrier': 'guard'}
    G['areas'] = []
    for shape, name, level in zip(shapes, data['class'], data['level']):
        if (level or 0) < 0:
            continue
        if shape.geom_type == 'Point':
            G['points'][name].append((shape.x, shape.y))
        elif name in styles:
            G['walls'].append((shape if shape.geom_type == 'LineString' else shape.boundary, styles[name]))
        elif name in ('parking', 'parking_space'):
            continue
        elif name in ('apron', 'helipad', 'substation', 'storage_tank') and shape.geom_type == 'Polygon':
            use.append((shape, 'concrete', 3))
            G['areas'].append((shape, name))
        elif shape.geom_type == 'Polygon':
            G['areas'].append((shape, name))
    use += [(shape, 'asphalt', 4) for shape in G['lots'] + G['spaces']]
    if os.path.exists(os.path.join(CACHE, 'fuel.parquet')):
        data, shapes = table('fuel')
        for shape, sure in zip(shapes, data['confidence']):
            # Every brand and shop on the same forecourt has its own entry.
            if sure > 0.6 and all(math.dist((shape.x, shape.y), other) > 45 for other in G['points']['fuel']):
                G['points']['fuel'].append((shape.x, shape.y))
    G['points'] = {name: np.array(list_) for name, list_ in G['points'].items() if len(list_)}
    with open(os.path.join(CACHE, 'markings.pickle'), 'rb') as file:
        marks = pickle.load(file)
    with open(os.path.join(CACHE, 'junctions.pickle'), 'rb') as file:
        marks.update(pickle.load(file))
    G['free_ground'], G['free_ground_tree'] = marks['zones'], STRtree(marks['zones'])
    G['waits'] = marks['stops']
    for (index, end), away in marks['stops'].items():
        network['edges'][index]['stop'][end] = away
    with open(os.path.join(CACHE, 'boats.pickle'), 'rb') as file:
        afloat = pickle.load(file)
    G['boats'], G['jetties'] = afloat['boats'], afloat['jetties']
    G['boats_tree'], G['jetties_tree'] = STRtree(shapely.points(G['boats'][:, :2])), STRtree(G['jetties'])
    G['blind'], G['rise'] = flow.blind(network['edges']), hills.along(network['edges'])
    G['busways'] = busways(network['edges'])
    G['seen'], G['verdicts'], G['gone'] = marks['lines'], marks['crossings'], set(marks['gone'])
    for index, s in marks['zebras']:
        network['edges'][index]['crossings'].append((s, 'zebra', 'zebra', False, ''))
    G['stripes'] = marks['stripes']
    G['loose'] = [(style, shapely.LineString(points)) for style, points in marks['free']]
    G['loose_tree'] = STRtree([line for _, line in G['loose']])
    G['rows'] = [(style, level, shapely.LineString(points)) for style, level, points in marks['rows'] if len(points) > 1]
    G['rows_tree'] = STRtree([line for *_, line in G['rows']])
    for name in ('red', 'green'):
        G[name], G[name + '_tree'] = marks[name], STRtree(marks[name])
    G['cycle_tracks'] = marks['tracks']
    G['cycle_tracks_tree'] = STRtree([line for line, _ in marks['tracks']])
    G['bays'] = network.get('bays', [])
    G['bays_tree'] = STRtree([bay['shape'] for bay in G['bays']])
    city.load(G)

    with open(os.path.join(CACHE, 'land.pickle'), 'rb') as file:
        land_ = pickle.load(file)
    shapes = shapely.make_valid(np.array([shape for _, _, shape in land_], dtype=object))
    G['land'] = [(kind, shape) for (kind, _, _), shape in zip(land_, shapes)]
    G['land_tree'] = STRtree(shapes)
    for kind, shape in G['land']:
        if kind == 'field':
            use.append((shape, 'farm', 0.3))
        elif kind in REGISTER:
            use.append((shape, *REGISTER[kind]))
    G['use'] = toned(use)
    # Lanes for bicycles of pale green asphalt.
    pale = ground.measure(G['green'], 'green', 60, looks=['stone'] * len(G['green'])) if len(G['green']) > 20 else np.zeros((0, 3))
    G['pale'] = tone_of(np.nanmedian(pale, axis=0), np.median(G['street_colours'], axis=0), 1) if len(pale) else tone_of((0.95, 1.08, 0.97), 1, 1)
    # The usual colour of pavements, a step beside the kerb.
    walks = [edge['axis'].offset_curve(edge['half'] + 1.1).buffer(0.3, cap_style='flat') for edge in G['edges'] if 2 <= edge['rank'] <= 6 and edge['town'] and edge['level'] == 0 and edge['walks'][1] in ('yes', 'separate') and edge['line'].length > 40][::6]
    colours = ground.measure(walks, 'pavement', 40, looks=['stone'] * len(walks))
    seen = colours / neutral()
    paved = np.isfinite(seen).all(axis=1) & (np.abs(ground.green_of(seen)) < 0.1 * ground.light_of(seen)) & (ground.light_of(seen) > 110)
    G['usual']['pavement'] = np.median(colours[paved], axis=0)
    print('pavements', int(paved.sum()), 'of', len(walks), 'in the sun,', G['usual']['pavement'].round(), flush=True)
    # The usual colour of tracks of earth, wherever nothing grows on them.
    ways = [edge['axis'].buffer(min(edge['half'], 1.2) * 0.7, cap_style='flat') for edge in G['edges'] if edge['surface'] == 'dirt' and edge['level'] == 0 and edge['line'].length > 30][::3]
    colours = ground.measure(ways, 'ways', 40)
    seen = colours / neutral()
    bare = np.isfinite(seen).all(axis=1) & (ground.green_of(seen) < 0.13 * ground.light_of(seen)) & (ground.light_of(seen) > 80) & (ground.light_of(seen) < 150)
    G['usual']['dirt'] = np.median(colours[bare], axis=0) if bare.sum() > 20 else np.array((150, 132, 104))
    print('tracks of earth', int(bare.sum()), 'of', len(ways), 'bare,', G['usual']['dirt'].round(), flush=True)
    G['use_tree'] = STRtree([item[0] for item in use])
    G['zones_tree'] = STRtree([item[0] for item in G['zones']])
    G['streams'] = streams
    G['streams_tree'] = STRtree([item[0] for item in streams])
    G['walls_tree'] = STRtree([item[0] for item in G['walls']])
    G['lots_tree'] = STRtree(G['lots'])
    G['spaces_tree'] = STRtree(G['spaces'])
    G['areas_tree'] = STRtree([item[0] for item in G['areas']])

    with open(os.path.join(CACHE, 'houses.pickle'), 'rb') as file:
        found = pickle.load(file)
    G['houses'] = found.pop('walls')
    G['house_data'] = found
    G['house_area'] = shapely.area(G['houses'])
    roll = [noise(round(x), round(y)) for x, y in zip(found['x'], found['y'])]
    G['house'] = [(int(kind), float(height), 0, name, own) for (kind, height, _, _), name, own in zip(found['house'], found['name'], roll)]
    G['house_tree'] = STRtree(G['houses'])
    # Which share of a roof is flat.
    owner = np.repeat(np.arange(len(G['houses'])), np.diff(found['first']))
    whole = np.bincount(owner, found['area'], len(G['houses']))
    G['flat'] = np.bincount(owner, found['area'] * (found['tilt'] < 0.09), len(G['houses'])) / np.maximum(whole, 0.01)
    load_trees(more['trees'])
    G['beds'] = tracks.beds(G)
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        base = pickle.load(file)
    G['signs'] = ARROWS
    overhead.load(base, G)
    mapped.load(base, G)
    G['point_trees'] = {name: STRtree(shapely.points(list_)) for name, list_ in G['points'].items()}


def street_tones(edges):
    """Old asphalt is light, new asphalt is dark, some motorways are of concrete, some squares of granite: some shades per street, alike along a street."""
    chosen = [index for index, edge in enumerate(edges) if edge['level'] >= 0 and (edge['rank'] >= 1 and edge['surface'] in ('asphalt', 'concrete') or edge['surface'] in STONES)]
    surface = np.array([edges[index]['surface'] for index in chosen], dtype=object)
    colours = ground.measure([edges[index]['axis'].buffer(min(edges[index]['half'] * 0.6, 2.5), cap_style='flat') for index in chosen], 'streets', most=40)
    light = ground.light_of(colours)
    # Streets in the shade of houses say nothing.
    good = np.isfinite(light) & (light > 78)
    main = np.isin(surface, ('asphalt', 'concrete'))
    G['street_colours'] = colours[good & main]
    # Shadows are blue, and so is the dark asphalt on some photos. Nothing that throws a shadow stands close to the middle of a wide road out of town.
    blue = colours[:, 2] / np.maximum(colours[:, 0], 1)
    usual_blue = np.median(blue[good & main])
    limit = np.array([0.86 if edges[index]['town'] or edges[index]['rank'] < 7 else 0.6 for index in chosen])
    value = np.full(len(edges), np.nan)
    G['usual'] = {}
    for mine, name in ((main, None), *((surface == stone, stone) for stone in STONES)):
        if not (good & mine).any():
            continue
        usual = np.median(light[good & mine])
        clear = good & mine & ~((light < limit * usual) & (blue > 1.025 * usual_blue))
        value[np.array(chosen)[clear]] = light[clear] / usual
        if name and clear.sum() > 30:
            G['usual'][name] = np.median(colours[clear], axis=0)
    around = defaultdict(list)
    for (index, _), (other, _) in G['next'].items():
        around[index].append(other)
    for (index, _), sides in G['divided'].items():
        around[index] += [side[0] for side in sides if side]
    # A short piece knows less about its asphalt than the street that goes on behind it.
    trust = np.clip(shapely.length([edge['line'] for edge in edges]) / 120, 0.1, 0.6)
    for _ in range(5):
        old = value.copy()
        for index in chosen:
            near = [old[other] for other in around.get(index, ()) if np.isfinite(old[other])]
            if near:
                value[index] = np.mean(near) if not np.isfinite(old[index]) else trust[index] * old[index] + (1 - trust[index]) * np.mean(near)
    steps = np.array([0.8, 0.85, 0.9, 0.95, 1.0, 1.05, 1.1, 1.15, 1.2])
    return steps[np.abs(np.nan_to_num(value, nan=1.0)[:, None] - steps).argmin(axis=1)]


def ballast():
    """Most gravel lies under the railway, so its colour is the usual one. Quarries and screes are half overgrown."""
    beds = [rail['line'].buffer(1.2, cap_style='flat') for rail in G['rails'] if rail['level'] == 0 and rail['line'].length > 30]
    colours = ground.measure(beds, 'ballast', 40, looks=['stone'] * len(beds))
    seen = colours / neutral()
    bare = np.isfinite(seen).all(axis=1) & (ground.green_of(seen) < 0.1 * ground.light_of(seen))
    return dict(gravel=np.median(colours[bare], axis=0)) if bare.sum() > 20 else {}


def toned(use):
    """Gives every area its measured colour, and fields the crop that they look like."""
    chosen = [index for index, (_, surface, _) in enumerate(use) if surface in TONED or surface in ('farm', 'vineyard')]
    G['farms'] = {index for index, (_, surface, _) in enumerate(use) if surface == 'farm'}
    G['vineyards'] = {index for index, (_, surface, _) in enumerate(use) if surface == 'vineyard'}
    colours = np.full((len(use), 3), np.nan, dtype=np.float32)
    looks = ['plants' if use[index][1] in ('meadow', 'grass', 'greens') else 'stone' if use[index][1] in ('paving', 'asphalt', 'gravel') else None for index in chosen]
    colours[chosen] = ground.measure([use[index][0] for index in chosen], 'use', looks=looks, grey=np.median(G['street_colours'], axis=0))
    kinds = [surface for _, surface, _ in use]
    grey = neutral()
    farms = Counter()
    for index in chosen:
        c = colours[index]
        if kinds[index] == 'pitch' and np.isfinite(c).all():
            # Lawn is green, clay orange, tartan red, and the rest grey like a car park or bright like sand.
            green, red = ground.green_of(c), c[0] - c[1]
            kinds[index] = 'pitch' if green > 30 else ('track' if c[2] > 0.82 * c[1] else 'court') if red > 28 else 'sand' if c[0] - c[2] > 26 and ground.light_of(c) > 150 else 'asphalt'
        if kinds[index] not in ('farm', 'vineyard'):
            continue
        if not np.isfinite(c).all():
            kinds[index] = 'field' if kinds[index] == 'farm' else 'meadow'
            continue
        if kinds[index] == 'vineyard':
            # Between the rows there is grass or bare earth.
            kinds[index] = 'meadow' if ground.green_of(c / grey) > 0.12 * ground.light_of(c / grey) else 'dirt'
            continue
        # Against the grey of the streets on the same photo: what grows is greener than red, stubble and ripe corn are yellow, soil is brown.
        c = c / grey
        kinds[index] = 'meadow' if c[1] - c[0] > 7 else 'wheat' if c[0] - c[2] > 32 and ground.light_of(c) > 120 else 'field'
        farms[kinds[index]] += 1
    print('fields', dict(farms), flush=True)
    kinds = np.array(kinds, dtype=object)
    result = []
    usual = {}
    for name in set(kinds[chosen]):
        mine = colours[kinds == name]
        mine = mine[np.isfinite(mine).all(axis=1)]
        if len(mine):
            usual[name] = np.median(mine, axis=0)
    usual = G['usual'] = {**G['usual'], **usual, **ballast()}
    print('usual colours', {name: [int(v) for v in colour] for name, colour in usual.items()}, flush=True)
    for (shape, _, order), name, colour in zip(use, kinds, colours):
        if name in ('paving', 'asphalt', 'gravel') and ground.light_of(colour) < 0.62 * ground.light_of(usual[name]) and colour[2] * usual[name][0] > 1.02 * colour[0] * usual[name][2]:
            # All of it lies in the shade of a house, which is blue.
            colour = None
        result.append((shape, name, order, tone_of(colour, usual[name]) if name in usual else 0))
    return result


def grounds():
    """Colours of the kinds of ground for the game: as the photo shows them, but with the grey of its streets made neutral and a little clearer."""
    grey = neutral()
    # How bright and how colourful each of them is drawn, and how much of its usual green a lawn keeps after a dry summer.
    looks = dict(water=(0.84, 1.45), paving=(0.92, 1.1), setts=(0.78, 1.1), cobble=(0.74, 1.1), pavement=(0.86, 1.0), gravel=(0.9, 1.1), sand=(0.98, 1.3), track=(0.92, 1.15), court=(0.9, 1.05), field=(0.9, 1.2), wheat=(0.98, 1.25))
    fresh = dict(grass=(92, 108, 66), meadow=(99, 118, 68), pitch=(96, 124, 66), greens=(101, 112, 66))
    # Stone is seen against the asphalt beside it, whose brightness is the same in all cities. The photos of one city are darker than those of another.
    street = max(185 / ground.light_of(np.median(G['street_colours'], axis=0)), 1)
    result = {}
    for name, colour in G['usual'].items():
        colour = colour / grey * (street if name in ('setts', 'cobble', 'paving', 'pavement') else 1)
        light = ground.light_of(colour)
        bright, clear = looks.get(name, (0.96, 1.35))
        colour = (light + (colour - light) * clear) * bright
        if name in fresh:
            colour = 0.5 * colour + 0.5 * np.array(fresh[name])
        if name == 'asphalt':
            colour = np.array((114, 115, 114))
        result[name] = [int(value) for value in np.clip(np.rint(colour), 20, 235)]
    return result


def load_trees(mapped):
    """Trees with their height and the width of their crown: those of the survey, and what people mapped beside them."""
    file = os.path.join(CACHE, 'trees.npy')
    trees = np.load(file) if os.path.exists(file) else np.zeros((0, 3), dtype=np.float32)
    points = trees[:, :2]
    G['surveyed'] = len(trees) > 0
    extra = np.array([(x, y, height, crown) for x, y, height, crown, _, _ in mapped], dtype=np.float32).reshape(-1, 4)
    if len(trees):
        away, _ = cKDTree(points).query(extra[:, :2], distance_upper_bound=4.5)
        extra = extra[~np.isfinite(away)]
        crowns = trees[:, 3] if trees.shape[1] > 3 else None
        if crowns is None:
            # As wide as crowns were measured in the other city: up to 14 m a good half of the height, then hardly more. Neighbours leave each other room.
            near, _ = cKDTree(points).query(points, k=3, workers=4)
            free = 2.4 + 0.55 * np.minimum(trees[:, 2], 14) + 0.2 * np.maximum(trees[:, 2] - 14, 0)
            crowns = np.minimum(free, np.maximum(near[:, 1] * 0.72 + near[:, 2] * 0.5, 2.8))
        trees = np.column_stack((points, trees[:, 2], np.clip(crowns, 2.4, 20)))
    else:
        trees = np.zeros((0, 4), dtype=np.float32)
    height = np.where(extra[:, 2] > 1, extra[:, 2], 8)
    trees = np.concatenate((trees, np.column_stack((extra[:, :2], height, np.where(extra[:, 3] > 1, extra[:, 3], 5.5))))).astype(np.float32)
    order = np.lexsort((trees[:, 1], np.floor(trees[:, 0] / 50)))
    G['trees'] = trees[order]
    # Those that somebody has seen on the spot.
    G['tree_sure'] = (np.arange(len(trees)) >= len(trees) - len(extra))[order]
    G['tree_cells'] = np.floor(G['trees'][:, 0] / 50)
    conifer = [(x, y) for x, y, _, _, leaf, genus in mapped if leaf == 'needleleaved' or genus in ('Pinus', 'Picea', 'Abies', 'Larix', 'Taxus', 'Thuja')]
    G['conifers'] = STRtree(shapely.points(conifer)) if conifer else STRtree([])
    print('trees', len(G['trees']), flush=True)


def trees_in(x0, y0, x1, y1):
    cells, trees = G['tree_cells'], G['trees']
    found = []
    for cell in range(math.floor(x0 / 50), math.floor(x1 / 50) + 1):
        a, b = np.searchsorted(cells, (cell, cell + 1))
        low, high = a + np.searchsorted(trees[a:b, 1], (y0, y1))
        found.append(np.arange(low, high))
    found = np.concatenate(found)
    return found[(trees[found, 0] >= x0) & (trees[found, 0] < x1)]


class Pack:
    """Everything of one pack, before it is cut into tiles."""

    def __init__(self, x, y):
        self.x, self.y = x, y
        self.rect = box(x, y, x + PACK, y + PACK)
        self.region = self.rect.buffer(45, join_style='mitre')
        self.ground = []  # order, surface, level, kerbed, shape, tone
        self.strokes = []  # style, level, line
        self.symbols = []
        self.cars = []
        self.stripes = []
        self.steps = []
        self.islands = []
        self.props = []
        self.dormers = []
        # Walls, fences and hedges of the map as (line, style), and hedges and fences as they were measured, as (line, width).
        self.mapped = []
        self.hedges = []
        self.zones = defaultdict(list)
        # Whether the survey knows every tree here.
        self.planted = G['surveyed']

    def near(self, tree):
        return np.sort(tree.query(self.region, predicate='intersects'))

    def add(self, order, surface, shape, level=0, kerbed=False, tone=0):
        if not shape.is_empty:
            self.ground.append((order, SURFACES.index(surface), level, kerbed, shape, tone))

    def stroke(self, style, line, level=0):
        for part in shapely.get_parts(line):
            if part.geom_type == 'LineString' and part.length > 0.2:
                self.strokes.append((STYLES.index(style), level, part))
            elif part.geom_type in ('MultiLineString', 'GeometryCollection'):
                self.stroke(style, part, level)


def bake(place):
    pack = Pack(*place)
    file = os.path.join(CACHE, 'photo', f'{pack.x // PACK}_{pack.y // PACK}.jpg')
    pack.look = ground.Look(pack.x // PACK, pack.y // PACK) if os.path.exists(file) else None
    pack.houses = pack.near(G['house_tree'])
    land(pack)
    roads(pack)
    yards(pack)
    vineyards(pack)
    lots(pack)
    streets.markings(pack, G, noise, ARROWS)
    streets.parked(pack, G, noise)
    rails(pack)
    walls(pack)
    mapped.parks(pack, G)
    pack.trees = plant(pack)
    # Neither a forest nor a thicket grows this close to streets, paths and houses.
    pack.clearing = gather([pack.carriage.buffer(2.5), *(shape.buffer(1.2) for shape in pack.footways.values()), *(shape.buffer(1.5) for shape in G['houses'][pack.houses])], 0.01)
    scrub(pack)
    low(pack)
    furnish.furnish(pack, G, noise)
    pack.dormers = paint_dormers(pack.dormers)
    return place, write(pack)


def land(pack):
    groups = {}
    farms = []
    for index in pack.near(G['use_tree']):
        shape, surface, order, tone = G['use'][index]
        if index in G['farms'] and pack.look is not None:
            farms.append(shape)
        else:
            groups.setdefault((order, surface, tone), []).append(shape)
    fields(pack, farms)
    for index in pack.near(G['zones_tree']):
        shape, name = G['zones'][index]
        pack.zones[name].append(shape)
    water = []
    for (order, surface, tone), shapes in sorted(groups.items(), key=lambda item: (item[0][0], item[0][1])):
        shape = shapes[0] if len(shapes) == 1 else union([part if part.is_valid else part.buffer(0) for part in shapes])
        shape = shapely.intersection(shape if shape.is_valid else shape.buffer(0), pack.region)
        if surface == 'water':
            pack.add(order, 'shallows', shape, tone=tone)
            pack.add(order + 0.1, 'water', shape.buffer(-1.6, quad_segs=2), tone=tone)
            water.append(shape)
        else:
            pack.add(order, surface, shape, tone=tone)
    streams = [G['streams'][index] for index in pack.near(G['streams_tree'])]
    if streams:
        pack.add(5.9, 'shallows', union([line.buffer(half, quad_segs=2) for line, half in streams]))
    pack.water = union(water) if water else None
    foam = []
    for index in pack.near(G['weirs_tree']):
        shape, tags = G['weirs'][index]
        if tags.get('natural') == 'shoal':
            pack.add(6.6, 'gravel', shape)
        elif shape.geom_type == 'LineString':
            foam.append(shape.buffer(2.6, **FLAT))
        else:
            foam.append(shape)
    if foam and pack.water is not None:
        pack.add(6.2, 'foam', union(foam).intersection(pack.water))
    pack.jetties = union([G['jetties'][index] for index in pack.near(G['jetties_tree'])])
    pack.add(6.4, 'deck', pack.jetties, tone=tone_of(PLANKS, 1))
    pack.register = defaultdict(list)
    for index in pack.near(G['land_tree']):
        kind, shape = G['land'][index]
        pack.register[kind].append(shape)
    space = [shape for kind in ('street', 'zone', 'square') for shape in pack.register[kind]]
    if space:
        whole = shapely.union_all([shapely.intersection(shape, pack.region) for shape in space], grid_size=0.01)
        pack.space = union(polygons(whole.buffer(0.15, join_style='mitre').buffer(-0.15, join_style='mitre')))
    else:
        pack.space = EMPTY
    lawns(pack)


def fields(pack, farms):
    """Every field with the crop, the colour and the direction of the plough that the photo shows."""
    pack.furrows = []
    if not farms:
        return
    where = union([part if part.is_valid else part.buffer(0) for part in farms]).intersection(pack.region)
    grey = np.median(G['street_colours'], axis=0)
    found, pack.furrows = ground.crops(pack.look, where, grey)
    share = Counter()
    for surface, shape, _, _ in found:
        share[surface] += shape.area
    pack.add(0.95, share.most_common(1)[0][0] if share else 'field', where)
    for surface, shape, colour, angle in found:
        pack.add(1, surface, shape, tone=turned(tone_of(colour, G['usual'].get(surface, colour)), angle))


def lawns(pack):
    """Large lawns and meadows in patches, fresh ones, dry ones and bare ground, as the photo shows them."""
    if pack.look is None:
        return
    mine, over = defaultdict(list), []
    rail = {id(shape) for shape in pack.register['rail']}
    for index in pack.near(G['use_tree']):
        shape, surface, order, _ = G['use'][index]
        if index in G['farms'] or index in G['vineyards'] or surface not in ('meadow', 'grass'):
            over.append((0.95 if index in G['farms'] else order, shape))
        elif shape.area > LAWN and id(shape) not in rail:
            mine[order].append(shape)
    where = []
    for order, shapes in mine.items():
        whole = union([shapely.intersection(shape if shape.is_valid else shape.buffer(0), pack.region) for shape in shapes])
        above = [shape if shape.is_valid else shape.buffer(0) for other, shape in over if other >= order]
        where.append(whole.difference(union(above)) if above else whole)
    where = union(polygons(union(where))) if where else EMPTY
    if where.is_empty:
        return
    # Trees and houses hide the ground.
    x0, y0, x1, y1 = pack.region.bounds
    hidden = pack.look.mask(list(G['houses'][pack.houses]) + [shapely.Point(x, y).buffer(crown / 2 + 0.8, quad_segs=2) for x, y, _, crown in G['trees'][trees_in(x0, y0, x1, y1)] if shapely.intersects_xy(where, x, y)])
    lawns_ = [G['use'][index][0] for index in pack.near(G['use_tree']) if G['use'][index][1] == 'grass']
    mown = STRtree(lawns_)
    for surface, shape, colour in ground.lawns(pack.look, where, np.median(G['street_colours'], axis=0), hidden):
        if surface == 'meadow' and not shape.is_empty and len(mown.query(shape.representative_point(), predicate='intersects')):
            surface = 'grass'
        pack.add(3.02, surface, shape, tone=tone_of(colour, G['usual'].get(surface, colour)))


def vineyards(pack):
    """Rows of vines where they really stand."""
    shapes = [G['use'][index][0] for index in pack.near(G['use_tree']) if index in G['vineyards']]
    if pack.look is None or not shapes:
        return
    where = union([shape if shape.is_valid else shape.buffer(0) for shape in shapes]).intersection(pack.region)
    rows = np.array(vines.rows_in(pack.x // PACK, pack.y // PACK, where), dtype=object)
    if len(rows) == 0:
        return
    closed = union([pack.carriage.buffer(0.9), *(shape.buffer(0.6) for shape in pack.footways.values()), *(shape.buffer(1) for shape in G['houses'][pack.houses] if shape.intersects(where))])
    for part in shapely.get_parts(shapely.difference(rows, closed)):
        if part.length > 4:
            pack.stroke('vines', part)


def yards(pack):
    """Paved yards, car parks and station grounds as the photo shows them."""
    if pack.look is None:
        return
    where = [shape for kind in YARDS for shape in pack.register[kind]]
    if not where:
        return
    where = shapely.union_all([shapely.intersection(shape, pack.region) for shape in where], grid_size=0.02)
    where = union(polygons(where.buffer(0.2, join_style='mitre').buffer(-0.2, join_style='mitre')))
    hidden = [*G['houses'][pack.houses], pack.carriage]
    found = ground.yards(pack.look, where, hidden)
    rail = union([shape for shape in pack.register['rail']]).intersection(pack.region) if pack.register['rail'] else EMPTY
    homes = union([shape for shape in pack.register['homes']]).intersection(pack.region) if pack.register['homes'] else EMPTY
    covered = gather([pack.carriage, pack.pavement])
    # Beside a motorway everything between the barrier and the fence is green, whatever a shadow looks like.
    beside = pack.fast.buffer(7) if not pack.fast.is_empty else EMPTY
    for kind, shape in found.items():
        if not beside.is_empty:
            shape = shape.difference(beside)
        if not covered.is_empty:
            # Only what is well inside of a street; the exact edges are drawn above.
            shape = shape.difference(covered.buffer(-0.6))
        if kind == 'soil':
            pack.add(0.6, 'dirt', shape)
            continue
        if kind == 'brick':
            seen = pack.look.colour[pack.look.mask([shape])]
            if len(seen):
                pack.add(0.8, 'paving', shape, tone=tone_of(np.median(seen, axis=0), G['usual']['paving']))
            continue
        if not rail.is_empty:
            pack.add(0.7, 'gravel', shape.intersection(rail))
            shape = shape.difference(rail)
        lived = shape.intersection(homes) if not homes.is_empty else EMPTY
        rest = shape.difference(homes) if not homes.is_empty else shape
        light = kind == 'light'
        pack.add(0.8, 'paving' if light else 'setts', lived)
        pack.add(0.8, 'concrete' if light else 'asphalt', rest, tone=0 if light else tone_of((1.06, 1.06, 1.06), 1))


def served():
    """Where the trains of the timetable run: nothing may stand there. The file is written before the packs are."""
    with open(os.path.join(OUT, 'trains.json')) as file:
        lines = [np.cumsum(np.reshape(track[1:], (-1, 2)), axis=0) / PIXELS + (LEFT, TOP) for track in json.load(file)['tracks']]
    return STRtree([shapely.LineString(line) for line in lines])


def is_strand(edge):
    """A lane that only buses use, often together with trams."""
    return edge['bus'] and edge['rank'] == 0


def corners(pack, near, shapes, surface, sort, shade):
    """Rounded corners where streets meet: closing gaps narrower than the radius, but only near the junction. They belong to the side street that they widen."""
    edges = G['edges']
    position = {index: k for k, index in enumerate(near)}
    found = defaultdict(list)
    seen = set()
    for index in near:
        for key in (edges[index]['a'], edges[index]['b']):
            if key in seen:
                continue
            seen.add(key)
            arms = [index for index, _ in G['arms'][key]]
            if len(arms) < 3 and not (len(arms) == 2 and (arms[0], 0) not in G['next'] and (arms[0], 1) not in G['next']):
                continue
            x, y = G['nodes'][key]
            if not pack.region.contains(shapely.Point(x, y)):
                continue
            best = max(arms, key=lambda index: edges[index]['rank'])
            top = edges[best]
            here = top['level']
            # Ways for buses and trams come as single lanes close to each other, and between those no corner is rounded.
            mine = [shapes[position[index]] for index in arms if index in position and edges[index]['level'] == here and not is_strand(edges[index])]
            if len(mine) < 2:
                continue
            small = min(edges[index]['rank'] for index in arms)
            radius = 9 if top['rank'] >= 5 and small >= 4 else 6 if top['rank'] >= 4 and small >= 2 else 4 if top['rank'] >= 1 and small >= 1 else 2
            disc = shapely.Point(x, y).buffer(top['half'] + abs(top['off']) + radius + 5, quad_segs=4)
            mixed = union(mine)
            filled = mixed.intersection(disc).buffer(radius, quad_segs=4).buffer(-radius, quad_segs=4).difference(mixed)
            sides = [position[index] for index, end in G['arms'][key] if index in position and edges[index]['level'] == here]
            order = sorted(sides, key=lambda k: max(streets.rank_at(G, near[k], end) for end in (0, 1) if (edges[near[k]]['a'], edges[near[k]]['b'])[end] == key))
            for part in polygons(filled):
                # Of the two streets that a corner lies between, the one that ends here widens.
                touched = [k for k in order if shapes[k].distance(part) < 0.05 and edges[near[k]]['rank'] > 0] or [k for k in order if edges[near[k]]['rank'] > 0] or order
                k = touched[0]
                found[here, surface[k], int(sort[k]), shade[k]].append(part)
    return found


def bare(pack, line, name, sides=(0.0,)):
    """How a way without asphalt looks on the photo: what it is made of and its tone, 'ruts' where grass grows on it. Under trees nobody sees it, so what the map says counts there."""
    if pack.look is None or name not in ('dirt', 'gravel', 'sand') or line.length < 5:
        return name, 0
    s = np.linspace(1, line.length - 1, min(max(int(line.length / 4), 4), 40))
    middle, right = kerb.frame(line, s)
    if len(pack.canopy.query(shapely.points(middle), predicate='within')[0]) > 0.5 * len(middle):
        return name, 0
    best = None
    for side in sides:
        points = middle + right * side
        points = points[shapely.contains_xy(pack.region, points)]
        if len(points) < 3:
            continue
        c = pack.look.at(points) / neutral()
        light = ground.light_of(c)
        c = np.median(c[light >= np.percentile(light, 35)], axis=0)
        # The line of the map may lie a step beside the way.
        green = ground.green_of(c) / max(ground.light_of(c), 1)
        if best is None or green < best[0]:
            best = green, c
    if best is None:
        return name, 0
    green, c = best
    if green > 0.12:
        return ('ruts', 0) if len(sides) > 1 else (name, 0)
    name = 'gravel' if ground.light_of(c) > 126 else 'dirt'
    return name, tone_of(c * neutral(), G['usual'][name])


def roads(pack):
    edges = G['edges']
    near = pack.near(G['tree'])
    pack.near_edges = near
    pack.decks, pack.tubes, pack.ups, pack.downs = [], [], [], []
    pack.pavement = pack.front = pack.carriage = pack.main = EMPTY
    pack.footways, pack.crossings = {}, []
    pack.bare = pack.deck_walks = pack.deck_roads = EMPTY
    lines, level, rank = G['lines'][near], G['level'][near], G['rank'][near]
    surface = np.array([edges[index]['surface'] for index in near], dtype=object)
    shade = G['shade'][near] if len(near) else np.zeros(0)
    # Where people have the street to themselves, small roads look like the rest of the square.
    walk = [shape for name in ('pedestrian', 'plaza') for shape in pack.zones.get(name, [])] + pack.register['zone']
    kerbed = np.array([1 <= edges[index]['rank'] < 8 and edges[index]['town'] and (edges[index]['kerbed'] > 0 or any(walk_ in ('yes', 'separate') for walk_ in edges[index]['walks'])) for index in near], dtype=bool)
    if walk and len(near):
        zone = union([shape.buffer(0) for shape in walk])
        inside = shapely.length(shapely.intersection(lines, zone)) > shapely.length(lines) * 0.5
        calm = inside & (rank <= 2) & (level == 0)
        surface[calm] = 'paving'
        kerbed &= ~calm
        # On a square that is paved all over a street does not show.
        square = [G['use'][index][0] for index in pack.near(G['use_tree']) if G['use'][index][1] == 'paving' and G['use'][index][2] == 4]
        if square:
            hidden = calm & (shapely.length(shapely.intersection(lines, union([shape.buffer(0.6) for shape in square]))) > shapely.length(lines) * 0.92)
            surface[hidden] = 'none'
    pack.canopy = STRtree(pack.register['forest'] + pack.register['grove'])
    bare_tone = {}
    for k in np.flatnonzero((level == 0) & np.isin(surface, ('dirt', 'gravel', 'sand'))):
        surface[k], bare_tone[k] = bare(pack, lines[k], surface[k], (0.0, -1.6, 1.6) if edges[near[k]]['kind'] == 'track' else (0.0,))
        if surface[k] == 'ruts':
            pack.furrows += [edges[near[k]]['axis'].offset_curve(side) for side in (-0.75, 0.75)]
    shapes = streets.covered(G, near, [(surface[k], bool(kerbed[k]), shade[k]) for k in range(len(near))])
    # With a kerb, small ways that lead over the kerb of others, and streets where that ends.
    sort = np.where(kerbed, 1, np.where(rank >= 1, OPEN, 0))
    round_ = corners(pack, near, shapes, surface, sort, shade) if len(near) else {}
    here = level == 0
    small = here & (rank == 0)
    strand = here & np.array([is_strand(edges[index]) for index in near], dtype=bool)
    if here.any():
        filled = [shape for (lvl, *_), list_ in round_.items() if lvl == 0 for shape in list_]
        pack.main = union(list(shapes[here & (rank > 0)]))
        pack.carriage = union([*shapes[here], *filled])
        pack.roadway = union([*shapes[here & ~small], *filled])
    else:
        pack.roadway = EMPTY
    for lvl in (0, 1, -1):
        base = {0: 7, 1: 20, -1: 40}[lvl]
        groups = defaultdict(list)
        for k in np.flatnonzero(level == lvl):
            if not strand[k]:
                groups[surface[k], int(sort[k]), shade[k] if surface[k] in SHADED else 1.0, bare_tone.get(k, 0)].append(shapes[k])
        for (at, name, kind, tint), list_ in round_.items():
            if at == lvl:
                groups[name, kind, tint if name in SHADED else 1.0, 0] += list_
        order = ['dirt', 'grass', 'sand', 'gravel', 'paving', 'setts', 'cobble', 'concrete', 'asphalt']
        # Major roads lie above minor ones, so that their paint and their kerb stay whole.
        for (name, kind, tint, tone), list_ in groups.items():
            if name not in ('ruts', 'none'):
                main = kind == 1
                pack.add(base + 0.1 * order.index(name) + (2 if main else 0) + tint * 0.01, name, union(list_).simplify(0.05), lvl, STREET + int(main or (name == 'cobble' and lvl == 0)) + (OPEN if kind == OPEN else 0),
                         tone or (tone_of((tint,) * 3, 1, 1) if tint != 1 else 0))
    medians(pack, shapes, rank, here)
    strolls(pack, near, surface, shade)
    walks, verge = streets.pavements(pack, G)
    # Small roads that lead across the pavement do not interrupt it, but ways for buses and trams do. Nothing is left between two of their lanes.
    if strand.any():
        lanes = union(list(shapes[strand])).buffer(1.3, quad_segs=2).buffer(-1.3, quad_segs=2)
        beside = pack.roadway.intersection(lanes.buffer(5))
        gaps = polygons(union([lanes, beside]).buffer(1.3, quad_segs=2).buffer(-1.3, quad_segs=2).difference(beside).intersection(lanes.buffer(2.6)).difference(lanes))
        # The tips of islands stay.
        lanes = union([lanes, *(gap for gap in gaps if gap.intersection(walks).area < 0.5 * gap.area)])
        pack.add(7.8, 'asphalt', lanes.simplify(0.05), 0, STREET + OPEN)
        walks = walks.difference(lanes)
    pack.pavement = walks
    pack.add(8, 'pavement', walks, 0)
    if math.hypot(pack.x + PACK / 2, pack.y + PACK / 2) < 5600:
        pack.front = walks.buffer(-1.3).buffer(1.3, quad_segs=2).intersection(shapely.Point(0, 0).buffer(4300))
    bridges(pack, near, shapes, round_)
    tubes(pack, near)
    paths(pack)


def strolls(pack, near, surface, shade):
    """A street for people is paved from house to house, although the map only knows a line in the middle of it."""
    edges = G['edges']
    walls = [G['houses'][index] for index in pack.houses if G['house'][index][0] != CANOPY]
    mine = [k for k, index in enumerate(near) if edges[index]['kind'] == 'pedestrian' and edges[index]['level'] == 0 and edges[index]['town'] and surface[k] in SHADED and edges[index]['line'].length > 4]
    if not mine or not walls:
        return
    walls = gather(walls)
    shapely.prepare(walls)
    found = defaultdict(list)
    for k in mine:
        edge = edges[near[k]]
        count = max(int(edge['line'].length / 1.5), 2)
        points, normals = kerb.frame(edge['line'], np.linspace(0, edge['line'].length, count + 1))
        borders = []
        for side in (-1, 1):
            far = points + normals * side * STROLL
            hits = shapely.intersection(shapely.linestrings(np.stack((points, far), axis=1)), walls)
            free = shapely.distance(shapely.points(points), hits)
            wall = np.flatnonzero(np.isfinite(free))
            if len(wall) == 0:
                free = np.full(count + 1, edge['half'])
            else:
                # Side streets leave gaps in the row of houses, a park has none.
                gap = np.abs(np.arange(count + 1)[:, None] - wall[None]).min(axis=1)
                free = np.where(gap > 5, edge['half'], np.interp(np.arange(count + 1), wall, free[wall]))
            borders.append(points + normals * side * (np.maximum(free, 0.5) + 0.4)[:, None])
        left, right = borders
        found[surface[k], shade[k]].append(union([part for part in shapely.polygons(np.stack((left[:-1], left[1:], right[1:], right[:-1]), axis=1)).tolist() if part.is_valid]))
    for (name, tint), shapes in found.items():
        whole = union(shapes).buffer(1.2).buffer(-1.2)
        pack.add(0.9 + 0.01 * tint, name, whole.simplify(0.1), tone=tone_of((tint,) * 3, 1, 1) if tint != 1 else 0)
        pack.zones.setdefault('pedestrian', []).extend(part for part in polygons(whole) if part.area > 80)


def medians(pack, shapes, rank, here):
    """What lies between the two halves of a motorway: gravel, concrete or grass, as the photo shows it."""
    pack.fast = union(list(shapes[here & (rank >= 8)])) if (here & (rank >= 8)).any() else EMPTY
    pack.median = EMPTY
    if pack.fast.is_empty or pack.look is None:
        return
    grey = neutral()
    between = pack.fast.buffer(3.4, join_style='mitre').buffer(-3.4, join_style='mitre').difference(pack.fast)
    found = []
    for part in polygons(between):
        if part.area < 12:
            continue
        # A part of a kilometre may begin green and end grey.
        x0, y0, x1, y1 = part.bounds
        pieces = [part] if max(x1 - x0, y1 - y0) < 90 else [piece for i in range(math.ceil((x1 - x0) / 80)) for k in range(math.ceil((y1 - y0) / 80))
                                                            for piece in polygons(part.intersection(box(x0 + 80 * i, y0 + 80 * k, x0 + 80 * i + 80, y0 + 80 * k + 80)))]
        for piece in pieces:
            if piece.area < 1:
                continue
            inner = piece.buffer(-0.5)
            if inner.is_empty:
                inner = piece
            bx0, by0, bx1, by1 = inner.bounds
            points = np.random.default_rng(3).uniform((bx0, by0), (bx1, by1), (1500, 2))
            points = points[shapely.contains_xy(inner, points)][:160]
            if len(points) < 5:
                continue
            c = pack.look.at(points) / grey
            green, light = np.median(ground.green_of(c)), np.median(ground.light_of(c))
            found.append((piece, 'grass' if green > 0.1 * light else 'concrete' if light > 160 else 'gravel' if light > 112 else 'asphalt'))
    for name in ('grass', 'concrete', 'gravel', 'asphalt'):
        mine = [piece for piece, surface in found if surface == name]
        if mine:
            pack.add(6.9, name, union(mine).buffer(0.1, join_style='mitre'))
    pack.median = union([piece for piece, _ in found]) if found else EMPTY


def stretched(line, more):
    """The line, longer at both ends."""
    c = shapely.get_coordinates(line)
    if len(c) < 2:
        return line

    def out(a, b):
        d = math.dist(a, b) or 1
        return (a[0] + (a[0] - b[0]) / d * more, a[1] + (a[1] - b[1]) / d * more)
    return shapely.LineString([out(c[0], c[1]), *c, out(c[-1], c[-2])])


def deck_tone(pack, shape):
    """The colour of the stone or concrete of a bridge."""
    inner = shape.buffer(-0.4)
    if pack.look is None or inner.area < 25:
        return 0
    x0, y0, x1, y1 = inner.bounds
    points = np.random.default_rng(4).uniform((x0, y0), (x1, y1), (4000, 2))
    points = points[shapely.contains_xy(inner, points)][:400]
    if len(points) < 12:
        return 0
    c = pack.look.at(points)
    plain = c[:, 0] - c[:, 1] < 0.055 * ground.light_of(c)
    # A red cycle track is not what the bridge is made of.
    c = c[plain] if plain.sum() > 0.25 * len(c) else c
    # Half of it may lie in the shade of a parapet or of trees.
    c = np.median(c[ground.light_of(c) >= np.percentile(ground.light_of(c), 60)], axis=0)
    grey = np.median(G['street_colours'], axis=0)
    return tone_of(c / grey * ground.light_of(grey) * 0.86, np.array((158, 157, 150)), 1)


def truss(pack, outline, carried):
    """Iron frames to both sides of what crosses a bridge, held together above it."""
    core = union([line.intersection(outline).buffer(half, **FLAT) for line, half in carried if line.intersects(outline)])
    ring = shapely.get_coordinates(shapely.minimum_rotated_rectangle(core))
    if len(ring) < 5:
        return
    sides = np.diff(ring[:3], axis=0)
    long_ = sides[np.hypot(*sides.T).argmax()]
    long_ = long_ / np.hypot(*long_)
    for part in polygons(core):
        c = shapely.get_coordinates(part.simplify(0.3).exterior)
        step = np.diff(c, axis=0)
        along = np.abs(step @ long_) > 0.9 * np.hypot(*step.T)
        pack.stroke('truss', shapely.line_merge(shapely.multilinestrings([c[k:k + 2] for k in np.flatnonzero(along)])), 1)
    middle, reach = ring[:4].mean(axis=0), np.hypot(*sides.T).max() / 2
    across = np.array((-long_[1], long_[0]))
    for s in np.arange(-reach + 6, reach - 5, 5.5):
        p = middle + long_ * s
        for part in shapely.get_parts(shapely.LineString([p - across * 40, p + across * 40]).intersection(core)):
            if part.geom_type == 'LineString' and part.length < 30:
                pack.stroke('brace', part, 1)


def bridges(pack, near, shapes, round_):
    """Decks with the outline that was mapped, parapets along their sides, and the ways onto them."""
    edges = G['edges']
    level = G['level'][near]
    here = np.flatnonzero(level == 1)
    paths_ = [G['paths'][index] for index in pack.near(G['paths_tree']) if G['paths'][index]['level'] == 1]
    rails_ = [item for name in ('rails', 'trams') for index in pack.near(G[name + '_tree']) for item in [G[name][index]] if item['level'] >= 1]
    carried = [(edges[near[k]]['axis'], edges[near[k]]['half'], 'path' if edges[near[k]]['kind'] == 'pedestrian' else 'road') for k in here] + [(path['line'], path_width(path) / 2, 'path') for path in paths_] + [(rail['line'], 1.7, 'rail') for rail in rails_]
    if not carried:
        return
    tree = STRtree([line for line, _, _ in carried])
    covered, bare = [], []
    openings = [stretched(line, 4).buffer(max(half - 0.25, 0.6), **FLAT) for line, half, _ in carried]
    for index in pack.near(G['bridges_tree']):
        outline, tags = G['bridges'][index]
        outline = outline if outline.is_valid else outline.buffer(0)
        on = [k for k in tree.query(outline, predicate='intersects') if carried[k][0].intersection(outline).length > min(4, carried[k][0].length * 0.4)]
        if not on:
            continue
        kinds = {carried[k][2] for k in on}
        surface = 'gravel' if kinds == {'rail'} else 'deck'
        pack.add(19 if surface == 'deck' else 19.1, surface, outline, 1, tone=0 if surface != 'deck' else deck_tone(pack, outline.difference(union([carried[k][0].buffer(carried[k][1]) for k in on if carried[k][2] != 'path'] or [EMPTY]))))
        covered.append(outline)
        if kinds == {'path'}:
            bare.append(outline)
        if tags.get('bridge:structure') == 'truss' and kinds & {'road', 'rail'} and len(G['house_tree'].query(outline.centroid, predicate='within')) == 0:
            truss(pack, outline, [(line, half + (0.7 if kind == 'road' else 0.9)) for line, half, kind in (carried[k] for k in on) if kind == ('road' if 'road' in kinds else 'rail')])
    known = union(covered) if covered else EMPTY
    # A bridge for people alone looks the same from side to side.
    pack.bare = union(bare) if bare else EMPTY
    lone = []
    for line, half, kind in carried:
        if known.is_empty or line.intersection(known).length < 0.6 * line.length:
            wide = half + (1.4 if kind == 'road' else 0.35 if kind == 'path' else 0.6)
            lone.append(line.buffer(wide, **FLAT))
            pack.add(19, 'gravel' if kind == 'rail' else 'deck', lone[-1], 1)
    whole = union([known, *lone])
    pack.decks.append(whole)
    # Pavements beside the roads on it.
    main = union([shapes[k] for k in here] + [shape for (lvl, *_), list_ in round_.items() if lvl == 1 for shape in list_])
    if not main.is_empty:
        pack.deck_roads = main
        beside = union([edges[near[k]]['axis'].buffer(edges[near[k]]['half'] + 5, **FLAT) for k in here if edges[near[k]]['town'] and 2 <= edges[near[k]]['rank'] < 8]).intersection(whole).difference(main)
        pack.add(19.5, 'pavement', beside, 1)
        pack.deck_walks = beside
    # Paint and asphalt of a street end where its bridge does.
    allowed = whole.buffer(0.3).difference(pack.bare)
    pack.ground = [item if item[2] != 1 or item[0] < 20 else (*item[:4], item[4].intersection(allowed), item[5]) for item in pack.ground]
    for k in here:
        edge = edges[near[k]]
        for key in (edge['a'], edge['b']):
            for index, end in G['arms'][key]:
                other = edges[index]
                if other['level'] == 0:
                    line = other['axis'] if end == 0 else shapely.reverse(other['axis'])
                    pack.ups.append(substring(line, 0, 10).buffer(other['half'] + 0.4, **FLAT))
    for path in paths_:
        c = shapely.get_coordinates(path['line'])
        for a, b in ((c[0], c[1]), (c[-1], c[-2])):
            d = math.dist(a, b) or 1
            pack.ups.append(shapely.LineString([a, (a[0] - (b[0] - a[0]) / d * 5, a[1] - (b[1] - a[1]) / d * 5)]).buffer(path_width(path) / 2 + 0.2, **FLAT))
    sides = whole.buffer(-0.12, join_style='mitre').boundary.difference(union(openings))
    pack.stroke('parapet', sides, 1)


def tubes(pack, near):
    """Tunnels and the ways into them."""
    edges = G['edges']
    here = np.flatnonzero(G['level'][near] == -1)
    for k in here:
        edge = edges[near[k]]
        pack.tubes.append(edge['axis'].buffer(edge['half'] + 0.6, **ROUND))
        for key in (edge['a'], edge['b']):
            for index, end in G['arms'][key]:
                other = edges[index]
                if other['level'] == 0:
                    line = other['axis'] if end == 0 else shapely.reverse(other['axis'])
                    pack.downs.append(substring(line, 0, 10).buffer(other['half'] + 0.3, **FLAT))
    tube = union(pack.tubes) if pack.tubes else EMPTY
    if tube.is_empty:
        return
    mouths = union(pack.downs) if pack.downs else EMPTY
    # A tube ends with a straight edge where daylight begins.
    tube = tube.difference(mouths) if not mouths.is_empty else tube
    pack.tubes = [tube]
    pack.stroke('tunnel_wall', tube.boundary.difference(mouths.buffer(0.3)), -1)
    pack.stroke('portal', tube.boundary.intersection(mouths.buffer(0.3)), 0)
    pack.add(39, 'concrete', tube, -1)


def path_width(path):
    return path['width'] if path['width'] and 0.6 < path['width'] < 9 else PATHS.get(path['kind'], 1.8) + (1.0 if path['shared'] else 0)


def paths(pack):
    groups = defaultdict(list)
    pads = []
    for index in pack.near(G['paths_tree']):
        path = G['paths'][index]
        if path['sub'] in ('crosswalk', 'cycle_crossing'):
            pack.crossings.append(path)
            if path['level'] == 0:
                continue
        if path['kind'] == 'cycleway' and index in G['gone']:
            continue
        name = {'gravel': 'gravel', 'fine_gravel': 'gravel', 'compacted': 'gravel', 'pebblestone': 'gravel', 'dirt': 'dirt', 'ground': 'dirt', 'earth': 'dirt', 'unpaved': 'gravel', 'paving_stones': 'paving', 'sett': 'setts',
                'cobblestone': 'cobble', 'asphalt': 'asphalt', 'paved': 'asphalt', 'concrete': 'concrete', 'metal': 'concrete', 'wood': 'dirt', 'grass': 'grass'}.get(path['surface'])
        if path['kind'] == 'steps':
            name = 'paving'
        elif path['kind'] == 'platform':
            pads.append(path['line'].buffer(path_width(path) / 2, **FLAT))
            continue
        elif name is None:
            name = 'asphalt' if path['kind'] == 'cycleway' or path['sub'] == 'sidewalk' else 'gravel' if path['kind'] == 'footway' else 'dirt'
        if name in ('grass',):
            continue
        tone = 0
        wide = path_width(path) / 2
        if path['kind'] == 'cycleway' and name in ('asphalt', 'paving'):
            # Red where bicycles cross the way of cars, or all along.
            red = streets.red_parts(pack, G, path['line'])
            if red:
                groups[path['level'], 'cycle', True, 0] += [part.buffer(wide, **(ROUND if part is path['line'] else FLAT)) for part in red]
                if red[0] is path['line']:
                    continue
        if path['level'] == 0:
            name, tone = bare(pack, path['line'], name)
        groups[path['level'], name, path['kind'] == 'cycleway', tone].append(path['line'].buffer(wide, **ROUND))
    # Tracks that the city maintains lie where it says.
    own = [G['cycle_tracks'][k] for k in pack.near(G['cycle_tracks_tree'])]
    for line, wide in own:
        red = streets.red_parts(pack, G, line)
        groups[0, 'cycle', True, 0] += [part.buffer(wide / 2, **(ROUND if part is line else FLAT)) for part in red]
        if not red or red[0] is not line:
            groups[0, 'asphalt', True, 0].append(line.buffer(wide / 2, **ROUND))
    order = {'dirt': 0, 'gravel': 1, 'concrete': 2, 'setts': 3, 'cobble': 4, 'paving': 5, 'asphalt': 6, 'cycle': 7}
    squares = union([pack.pavement, *(part.buffer(0) for zone in ('pedestrian', 'plaza') for part in pack.zones.get(zone, []))])
    for (lvl, name, cycle, tone), shapes in groups.items():
        shape = union(shapes).simplify(0.06)
        if lvl == 0:
            pack.footways[name, cycle, tone] = shape
            # On pavements and squares only cycle paths stand out.
            if not cycle:
                shape = minus(shape, pack.pavement if name == 'gravel' else squares)
            if cycle:
                shape = shape.difference(pack.roadway)
        elif lvl > 0 and not pack.bare.is_empty:
            shape = shape.difference(pack.bare)
        # Cycle paths on a pavement are drawn above it.
        pack.add((8.5 + 0.01 * (name == 'cycle') if cycle else 6.5 + order[name] * 0.01) if lvl == 0 else 21.5 + 0.01 * (name == 'cycle'), name, shape, lvl, tone=tone_of((1.12, 1.12, 1.12), 1) if name == 'asphalt' else tone)
    # Cycle tracks that belong to a street and have no line of their own.
    lanes = defaultdict(list)
    own = STRtree([line for line, _ in own]) if own else None
    for index in pack.near_edges:
        edge = G['edges'][index]
        if edge['level'] < 0 or edge['rank'] < 2:
            continue
        for side, (_, _, track) in enumerate(edge['bikes']):
            if track:
                at = edge['off'] + (edge['half'] + 0.55 if side else -edge['half'] - 2.15)
                if own and edge['level'] == 0:
                    places, right = kerb.frame(edge['line'], (np.arange(6) + 0.5) / 6 * edge['line'].length)
                    if len(np.unique(own.query(shapely.points(places + right * (at + 0.8)), predicate='dwithin', distance=4)[0])) > 2:
                        continue
                from_, to = edge['clear'][0], edge['line'].length - edge['clear'][1]
                lanes[edge['level'], 'asphalt'].append(streets.ribbon(edge['line'], at, at + 1.6, from_, to))
                for start, stop in streets.red_runs(pack, G, edge['line'], at + 0.8):
                    if min(stop, to) - max(start, from_) > 1:
                        lanes[edge['level'], 'cycle'].append(streets.ribbon(edge['line'], at, at + 1.6, max(start, from_), min(stop, to)))
    for (lvl, name), list_ in lanes.items():
        where = union(list_).intersection(pack.deck_walks if lvl else pack.pavement)
        if not where.is_empty:
            pack.add((19.6 if lvl else 8.6) + 0.01 * (name == 'cycle'), name, where, lvl, tone=tone_of((1.12, 1.12, 1.12), 1) if name == 'asphalt' else 0)
    side_by_side(pack)
    for index in pack.near(G['platforms_tree']):
        shape, tags = G['platforms'][index]
        pads.append(shape if shape.is_valid else shape.buffer(0))
        pack.zones['platform'].append(shape)
    if pads:
        pack.add(8.8, 'pavement', union(pads).difference(pack.roadway) if not pack.roadway.is_empty else union(pads), 0, True)
    for index in pack.near(G['islands_tree']):
        pack.islands.append(G['islands'][index][0])


def side_by_side(pack):
    """Cycle tracks that share a path with people on foot but keep to their own side of it, which is that of the street."""
    both = [path for path in (G['paths'][index] for index in pack.near(G['paths_tree']) if index not in G['gone']) if path['shared'] and path['sub'] in ('', 'sidewalk') and path['kind'] != 'steps' and path['line'].length > 4]
    found = defaultdict(list)
    for level in (0, 1):
        roads_ = [G['edges'][index] for index in pack.near_edges if G['edges'][index]['rank'] >= 1 and min(G['edges'][index]['level'], 1) == level]
        if not roads_:
            continue
        tree = STRtree([edge['axis'] for edge in roads_])
        for path in both:
            line = path['line']
            if path['level'] != level:
                continue
            count = max(int(line.length / 8), 2)
            points, right = kerb.frame(line, (np.arange(count) + 0.5) / count * line.length)
            asked, hit = tree.query_nearest(shapely.points(points), max_distance=18, all_matches=False)
            if len(asked) < 0.5 * count:
                continue
            axes = shapely.get_parts([roads_[k]['axis'] for k in hit])
            to = shapely.get_coordinates(shapely.line_interpolate_point(axes, shapely.line_locate_point(axes, shapely.points(points[asked])))) - points[asked]
            across, away = (to * right[asked]).sum(axis=1), np.hypot(*to.T)
            along = np.abs(across) > 0.9 * away
            if along.sum() < 0.4 * count:
                continue
            side = 1 if np.median(np.sign(across[along])) > 0 else -1
            free = np.percentile((away - np.array([roads_[k]['half'] for k in hit]))[along], 25)
            # From its outer edge inwards, a step away from the kerb.
            start = min(path_width(path) / 2 + 0.3, free - (0.45 if level == 0 else 0.1))
            wide = min(1.7, start + path_width(path) / 2 - 0.6)
            if wide < 0.9:
                continue
            red = max((streets.red_runs(pack, G, line, side * (start - wide / 2 + more)) for more in (0, 0.5, -0.5)), key=lambda runs: sum(stop - start for start, stop in runs))
            low, high = sorted((side * start, side * (start - wide)))
            found[level, 'asphalt'].append(streets.ribbon(line, low, high))
            found[level, 'cycle'] += [streets.ribbon(line, low, high, *run) for run in red]
    for (level, name), shapes in found.items():
        shape = union(shapes).buffer(0.3, join_style='mitre').buffer(-0.3, join_style='mitre').simplify(0.05)
        if level == 0:
            shape = shape.difference(pack.roadway) if not pack.roadway.is_empty else shape
            pack.footways[name, 'beside', 0] = shape
        pack.add((8.55 if level == 0 else 21.6) + 0.01 * (name == 'cycle'), name, shape, level, tone=tone_of((1.12, 1.12, 1.12), 1) if name == 'asphalt' else 0)


def lots(pack):
    """Car parks along their aisles, single spaces, and strips beside the street."""
    edges = G['edges']
    near = pack.near_edges
    pack.strips = [G['strips'][index][0] for index in pack.near(G['strips_tree'])]
    pack.bays = [G['bays'][index] for index in pack.near(G['bays_tree'])]
    if pack.strips or pack.bays:
        shape = union([strip if strip.is_valid else strip.buffer(0) for strip in [*pack.strips, *(bay['shape'] for bay in pack.bays)]])
        pack.add(8.7, 'setts', shape.difference(pack.roadway) if not pack.roadway.is_empty else shape)
    lots_ = [G['lots'][index] for index in pack.near(G['lots_tree'])]
    houses_ = STRtree(G['houses'][pack.houses]) if len(pack.houses) else None
    taken = [G['spaces'][index] for index in pack.near(G['spaces_tree'])]
    if lots_:
        area = union([lot.buffer(0) for lot in lots_])
        shapely.prepare(area)
        lines, places = [], []
        for index in near:
            edge = edges[index]
            if edge['kind'] not in ('parking_aisle', 'service', 'driveway') or edge['level'] != 0 or not area.intersects(edge['line']):
                continue
            line, half = edge['line'], max(edge['half'], 2.7)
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
                    lines.append([(p.x + rx * a + fx * b, p.y + ry * a + fy * b) for a, b in ((half, 0), (half + 5, 0), (half + 5, 2.5), (half, 2.5))])
                    places.append((p.x + rx * (half + 2.4) + fx * 1.25, p.y + ry * (half + 2.4) + fy * 1.25, math.atan2(ry, rx)))
        if lines:
            boxes = shapely.polygons(np.array(lines))
            inner = shapely.buffer(boxes, -0.35)
            good = shapely.contains(area, inner)
            good[STRtree(G['lines'][near]).query(inner, predicate='dwithin', distance=0.9)[0]] = False
            if houses_ is not None:
                good[houses_.query(inner, predicate='intersects')[0]] = False
            if taken:
                good[STRtree(taken).query(inner, predicate='intersects')[0]] = False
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
    for space in taken:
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


def rails(pack):
    """Railway on ballast, trams in whatever really lies between their rails: grass, paving or the asphalt of the street."""
    beds = {0: [], 1: []}
    for index in pack.near(G['rails_tree']):
        rail = G['rails'][index]
        level = min(rail['level'], 1)
        beds[level].append(rail['line'])
        pack.stroke('rail_metre' if rail['gauge'] < 1.1 else 'rail', rail['line'], level)
        if rail['wire'] and rail['service'] not in ('yard', 'spur'):
            pack.stroke('wire', rail['line'], level)
    if beds[0]:
        pack.add(6.3, 'gravel', union([line.buffer(2.0, **ROUND) for line in beds[0]]).buffer(1.2).buffer(-1.2).simplify(0.08))
    if beds[1]:
        pack.add(21.2, 'gravel', union([line.buffer(1.8, **FLAT) for line in beds[1]]).buffer(1).buffer(-1), 1)
    ground_, over = defaultdict(list), []
    open_ = pack.roadway.buffer(-0.4) if not pack.roadway.is_empty else EMPTY
    for index in pack.near(G['trams_tree']):
        tram = G['trams'][index]
        level = min(tram['level'], 1)
        line, metre = tram['line'], tram['gauge'] < 1.1
        pack.stroke('wire', line, level)
        if level or pack.look is None:
            pack.stroke('tram_metre' if metre else 'tram', line, level)
            if level:
                over.append(line.buffer(1.65 if not metre else 1.5, **FLAT))
            continue
        for part in shapely.get_parts(line.intersection(open_)):
            if part.geom_type == 'LineString' and part.length > 0.1:
                pack.stroke('tram_metre' if metre else 'tram', part, 0)
        for low, high, name in G['beds'][index]:
            for part in shapely.get_parts(substring(line, low, high).difference(open_)):
                if part.geom_type == 'LineString' and part.length > 0.1:
                    ground_[name].append(part.buffer(1.65 if not metre else 1.5, **ROUND))
                    pack.stroke(('rail' if name == 'gravel' else 'tram') + ('_metre' if metre else ''), part, 0)
    for k, (name, shapes) in enumerate(sorted(ground_.items())):
        shape = union(shapes).buffer(0.9).buffer(-0.9).simplify(0.08)
        pack.add(8.2 + 0.01 * k, name, shape.difference(pack.roadway) if not pack.roadway.is_empty else shape)
    if over:
        # On a bridge the asphalt reaches from the lanes on one side of the tracks to those on the other.
        deck = union(over)
        pack.add(19.8, 'asphalt', union([deck, pack.deck_roads]).buffer(1.6, join_style='mitre').buffer(-1.6, join_style='mitre').intersection(deck.buffer(4)), 1)


def walls(pack):
    open_ = [pack.carriage.buffer(0.4)] + [shape.buffer(0.2) for shape in pack.footways.values()]
    gaps = gather(open_)
    shapely.prepare(gaps)
    for index in pack.near(G['walls_tree']):
        line, style = G['walls'][index]
        line = line.difference(gaps) if gaps.intersects(line) else line
        pack.mapped.append((line, style))
        if style != 'hedge' or not measured_plants(pack):
            pack.stroke(style, line)
    for line in pack.furrows:
        pack.stroke('furrow', line.difference(gaps) if gaps.intersects(line) else line)
    # Barriers beside motorways, open where slip roads leave.
    edges = G['edges']
    chosen = [index for index in pack.near_edges if edges[index]['rank'] >= 8 and edges[index]['level'] == 0]
    if chosen:
        whole = union([shape.buffer(0.75, join_style='mitre') for shape in streets.covered(G, chosen)])
        others = union([edges[index]['axis'].buffer(edges[index]['half'] + 0.6, **ROUND) for index in pack.near_edges if edges[index]['level'] == 0 and edges[index]['rank'] < 8])
        decks = union(pack.decks) if pack.decks else EMPTY
        for part in polygons(whole):
            pack.stroke('guard', shapely.simplify(part.boundary.difference(others).difference(pack.rect.buffer(44).boundary.buffer(2)).difference(decks.buffer(-0.5)), 0.05))


def measured_plants(pack):
    """Whether hedges and bushes of a pack are known one by one."""
    return G['heights'] and pack.look is not None


def low(pack):
    """Hedges, fences and bushes that a laser saw."""
    if not measured_plants(pack):
        return
    gardens_ = [G['use'][index][0] for index in pack.near(G['use_tree']) if index in G['vineyards']]
    shut = [*shapely.buffer(G['houses'][pack.houses], hedges.WALLS), pack.carriage.buffer(0.3), *pack.footways.values(), pack.woods, *gardens_, *pack.decks,
            *(G['rails'][index]['line'].buffer(1.7) for index in pack.near(G['rails_tree'])), *(G['trams'][index]['line'].buffer(1.6) for index in pack.near(G['trams_tree'])),
            *(G['solar_parks'][index] for index in pack.near(G['solar_parks_tree'])), *(shapely.Point(x, y).buffer(crown / 2 + 0.4, quad_segs=3) for x, y, _, crown, _ in pack.trees)]
    if pack.water is not None:
        shut.append(pack.water)
    x0, y0, x1, y1 = pack.region.bounds
    # Trees that were taken for something else are high all the same.
    shut += [shapely.Point(x, y).buffer(crown / 2 + 0.4, quad_segs=3) for x, y, _, crown in G['trees'][trees_in(x0, y0, x1, y1)]]
    lots_ = [G['lots'][index] for index in pack.near(G['lots_tree'])] + [G['spaces'][index] for index in pack.near(G['spaces_tree'])]
    hedges.grow(pack, G, neutral(), [shape for shape in shut if not shape.is_empty], lots_)
    if not pack.scrub.is_empty:
        pack.scrub = union(polygons(pack.scrub.difference(gather([pack.woods, pack.clearing]))))


def tunnels(edges, arms):
    """Ways through tunnels from daylight to daylight, for those who look for a way from above."""
    import heapq
    mouths = {}
    for key, list_ in arms.items():
        inside = [index for index, _ in list_ if edges[index]['level'] < 0]
        outside = [(index, end) for index, end in list_ if edges[index]['level'] >= 0]
        if inside and outside:
            index, end = max(outside, key=lambda arm: edges[arm[0]]['half'])
            line = edges[index]['axis']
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


def links(pack, deck):
    """Ways of the ground below a deck."""
    found = []
    if not deck.is_empty:
        for index in pack.near_edges:
            edge = G['edges'][index]
            if edge['level'] != 0 or not edge['axis'].intersects(deck):
                continue
            line = edge['axis']
            for part in shapely.get_parts(line.intersection(deck)):
                if part.geom_type != 'LineString':
                    continue
                c = shapely.get_coordinates(part)
                s, t = sorted((line.project(shapely.Point(c[0])), line.project(shapely.Point(c[-1]))))
                a, b = line.interpolate(max(s - 4, 0)), line.interpolate(min(t + 4, line.length))
                if t - s > 2:
                    found.append((a.x, a.y, b.x, b.y, t - s + 8, edge['half']))
    found += [(ax, ay, bx, by, length, 3) for ax, ay, bx, by, length in G['tunnels'] if pack.rect.contains(shapely.Point(ax, ay))]
    return found


def open_houses(pack):
    """What nobody can drive through: the walls, open where a street leads through a house. Its roof stays whole."""
    shapes = G['houses'][pack.houses].copy()
    if len(shapes) == 0:
        return shapes
    tree = STRtree(shapes)
    edges = G['edges']
    chosen = [index for index in pack.near_edges if edges[index]['level'] == 0]
    if chosen:
        found, hits = tree.query([edges[index]['axis'] for index in chosen], predicate='intersects')
        cuts = defaultdict(list)
        for f, h in zip(found, hits):
            edge = edges[chosen[f]]
            c = shapely.get_coordinates(edge['axis'])
            ends = [len(G['arms'][key]) < 2 and shapely.contains_xy(shapes[h], *c[at]) for key, at in ((edge['a'], 0), (edge['b'], -1))]
            # A drive that ends in a garage does not open it.
            if any(ends) and not edge['passage']:
                continue
            cuts[h].append(edge['axis'].buffer(max(min(edge['half'], 7), 1.7) + 0.2, **FLAT))
        for h, list_ in cuts.items():
            shapes[h] = shapes[h].difference(union(list_))
    return shapes


# How many colours all roofs of a city share.
COLOURS = 1000


def palette():
    """Colours that all roofs of the city get along with. Rare clear ones, such as old copper, count for more than another grey."""
    data = G['house_data']
    colours = vivid(data['colour'])
    clear = colours.max(axis=1) - colours.min(axis=1)
    weight = np.maximum(data['area'], 1) ** 0.5 * (0.3 + clear / 40)
    random = np.random.default_rng(3)
    chosen = colours[random.choice(len(weight), 200_000, p=weight / weight.sum())]
    found = chosen[random.choice(len(chosen), COLOURS, replace=False)]
    for _ in range(12):
        member = cKDTree(found).query(chosen, workers=4)[1]
        count = np.bincount(member, minlength=COLOURS)
        sums = np.column_stack([np.bincount(member, chosen[:, k], COLOURS) for k in range(3)])
        found = np.where(count[:, None] > 0, sums / np.maximum(count, 1)[:, None], chosen[random.choice(len(chosen), COLOURS)])
    # The most common colours have the shortest numbers.
    found = np.rint(found[np.argsort(-count)])
    G['palette_tree'] = cKDTree(found)
    G['tint'] = G['palette_tree'].query(colours, workers=4)[1].astype(np.int16)
    G['palette'] = [int(r) << 16 | int(g) << 8 | int(b) for r, g, b in found]


def vivid(colours, balanced=False):
    """Photos from an aeroplane are pale; the game is drawn in clear colours."""
    if not balanced:
        # The grey of the streets in the same photo is neutral.
        grey = np.median(G['street_colours'], axis=0)
        colours = colours / (grey / ground.light_of(grey))
    light = ground.light_of(colours)[:, None]
    # Tiles and copper gain most, grey roofs stay grey.
    warm = np.clip((colours[:, :1] - colours[:, 2:]) / 60, 0, 1)
    copper = np.clip((colours[:, 1:2] - colours[:, :1]) / 24, 0, 1)
    return np.clip((light + (colours - light) * (1.05 + 0.5 * warm + 0.8 * copper)) * (0.95 - 0.06 * warm), 18, 238)


def paint_dormers(dormers):
    """Each gets the colour of the palette that is closest to what the photo shows, and sheet metal instead of tiles where it is not as red as those."""
    if not dormers:
        return []
    colours = np.array([colour for *_, colour in dormers])
    tints = G['palette_tree'].query(vivid(colours, balanced=True))[1]
    red = colours[:, 0] - colours[:, 2]
    return [(height, middle, faces, SEAM if stuff == TILES and warm < 26 else stuff, int(tint)) for (height, middle, faces, stuff, _), tint, warm in zip(dormers, tints, red)]


def write_small(out, height, faces, stuff, tint, origin):
    """A dormer or a box on a roof: faces without walls of their own."""
    pool, members = {}, []
    for face in faces:
        members.append([pool.setdefault((round((x - origin[0]) * PIXELS), round((y - origin[1]) * PIXELS), round(z * 10)), len(pool)) for x, y, z in face])
    out.put(HOME, round(height * 10), 0, 0, len(pool))
    out.raw(np.diff(np.array(list(pool), dtype=np.int64), axis=0, prepend=np.zeros((1, 3), dtype=np.int64)).ravel())
    out.put(0, len(faces))
    for face in members:
        out.put(stuff, tint - 96, len(face))
        # Every corner as the distance from the one before it.
        out.raw(np.diff(np.array(face, dtype=np.int64), prepend=0))


def write_house(out, k, solid, origin, own):
    """Corners once, then every face of the roof as a list of them."""
    data = G['house_data']
    kind, height, storeys, _ = data['house'][k]
    first, faces, rings, points = data['first'], data['faces'], data['rings'], data['points']
    f0, f1 = first[k], first[k + 1]
    r0, r1 = faces[f0], faces[f1]
    p0, p1 = rings[r0], rings[r1]
    corners_ = np.column_stack((np.rint((points[p0:p1, :2] - origin) * PIXELS), np.rint(points[p0:p1, 2] * 10))).astype(np.int64)
    pool, member = np.unique(corners_, axis=0, return_inverse=True)
    # In the order in which they are used, so that neighbours have neighbouring numbers.
    member = member.ravel()
    order = np.full(len(pool), -1)
    used = []
    for index in member:
        if order[index] < 0:
            order[index] = len(used)
            used.append(index)
    pool, member = pool[used], order[member]
    out.put(int(kind), round(float(height) * 10), int(storeys), int(own), len(pool))
    out.raw(np.diff(pool, axis=0, prepend=np.zeros((1, 3), dtype=np.int64)).ravel())
    places = {}
    for index, (x, y, _) in enumerate(pool):
        places.setdefault((x, y), index)
    parts_ = [ring for part in polygons(solid) if part.area > 0.3 for ring in (part.exterior, *part.interiors)]
    out.put(len(parts_))
    for ring in parts_:
        c = np.rint((shapely.get_coordinates(ring)[:-1] - origin) * PIXELS).astype(np.int64)
        numbers = []
        for x, y in c:
            index = places.get((x, y))
            if index is None:
                index = next((places[x + dx, y + dy] for dx in (-1, 0, 1) for dy in (-1, 0, 1) if (x + dx, y + dy) in places), None)
            if index is None:
                numbers += [-1, x - pool[0][0], y - pool[0][1]] if len(pool) else [-1, x, y]
            else:
                numbers.append(index)
        out.put(len(c))
        out.raw(np.array(numbers, dtype=np.int64))
    out.put(f1 - f0)
    stuff, tint = data['stuff'], G['tint']
    for f in range(f0, f1):
        a, b = faces[f], faces[f + 1]
        out.put(int(stuff[f]) + 8 * (b - a > 1), int(tint[f]) - 96)
        if b - a > 1:
            out.put(b - a)
        for r in range(a, b):
            mine = member[rings[r] - p0:rings[r + 1] - p0]
            out.put(len(mine))
            out.raw(np.diff(mine, prepend=0))


def leafy(pack, trees, sure):
    """Which trees are some. In narrow lanes the heights measured from the air are a mixture of roof and ground, which looks like a tree, but nothing is green there."""
    if pack.look is None:
        return np.ones(len(trees), dtype=bool)
    around = [(0, 0)] + [(math.cos(k * math.pi / 4) * 0.3, math.sin(k * math.pi / 4) * 0.3) for k in range(8)]
    c = np.stack([pack.look.at(trees[:, :2] + trees[:, 3:4] * spot) for spot in around], axis=1) / neutral()
    light = np.maximum(ground.light_of(c), 1)
    green = ground.green_of(c) / light
    beside = np.zeros(len(trees), dtype=bool)
    if len(pack.houses):
        beside[STRtree(G['houses'][pack.houses]).query(shapely.points(trees[:, :2]), predicate='dwithin', distance=5)[0]] = True
    shaded = ((light < 72) & (green > -0.05)).mean(axis=1) >= 0.5
    # Copper beeches and their like.
    red = ((c[..., 0] > c[..., 2] + 8) & (light < 110)).mean(axis=1) >= 0.5
    return sure | ((green > 0.12).mean(axis=1) > 0.3) | ~beside & (shaded | red & (trees[:, 3] > 5))


def plant(pack):
    """Every tree that the survey from the air knows. Between those of a forest the game plants smaller ones, which it could not see."""
    woods = [shape for name in ('wood', 'forest') for shape in pack.zones.get(name, [])] + pack.register['forest']
    pack.woods = union([shapely.intersection(shape.buffer(0), pack.region) for shape in woods]) if woods else EMPTY
    chosen = trees_in(pack.x, pack.y, pack.x + PACK, pack.y + PACK)
    if len(chosen) == 0:
        return []
    trees = G['trees'][chosen].copy()
    points = shapely.points(trees[:, :2])
    good = np.ones(len(trees), dtype=bool)
    if len(pack.houses):
        good[STRtree(G['houses'][pack.houses]).query(points, predicate='within')[0]] = False
    true = leafy(pack, trees, G['tree_sure'][chosen])
    if not pack.woods.is_empty:
        true[STRtree(polygons(pack.woods)).query(points, predicate='within')[0]] = True
    good &= true
    # What stands out on a bridge or in a river is a lamp, a wire or a boat.
    for shape in (pack.water.buffer(-1.5) if pack.water is not None else EMPTY, union(pack.decks) if pack.decks else EMPTY):
        if not shape.is_empty:
            good[STRtree(polygons(shape)).query(points, predicate='within')[0]] = False
    trees, points = trees[good], points[good]
    # The top of a crown may be above the street, its trunk stands beside it.
    streets_ = pack.roadway
    if len(trees) and not streets_.is_empty:
        shapely.prepare(streets_)
        inside = np.flatnonzero(shapely.contains(streets_, points))
        border = streets_.boundary
        keep = np.ones(len(trees), dtype=bool)
        for k in inside:
            near = shapely.shortest_line(points[k], border)
            (ax, ay), (bx, by) = shapely.get_coordinates(near)
            d = math.dist((ax, ay), (bx, by))
            if d > 3.5:
                keep[k] = False
            elif d > 0.01:
                trees[k, 0], trees[k, 1] = bx + (bx - ax) / d * 0.7, by + (by - ay) / d * 0.7
        trees, points = trees[keep], points[keep]
    if len(trees) == 0:
        return []
    kinds = np.zeros(len(trees), dtype=int)
    if pack.look is not None:
        c = pack.look.at(trees[:, :2])
        light, green = ground.light_of(c), ground.green_of(c)
        # Needles are darker than leaves and rather blue than yellow.
        kinds[(light < 62) & (c[:, 2] > c[:, 0] - 6) & (trees[:, 2] > 7)] = 1
        kinds[(c[:, 0] > c[:, 1] + 5) & (light < 120)] = 3
        kinds[(green > 26) & (light > 96)] = 2
        if not pack.woods.is_empty:
            inside = np.zeros(len(trees), dtype=bool)
            inside[STRtree(polygons(pack.woods)).query(shapely.points(trees[:, :2]), predicate='within')[0]] = True
            conifers(pack, trees, kinds, np.flatnonzero(inside))
    if len(G['conifers'].geometries):
        kinds[G['conifers'].query(shapely.points(trees[:, :2]), predicate='dwithin', distance=2.5)[0]] = 1
    return [(float(x), float(y), float(h), float(d), int(kind)) for (x, y, h, d), kind in zip(trees, kinds)]


def scrub(pack):
    """Where shrubs cover the ground: what the map calls scrub, as far as the photo is dark green there. The game plants them, no survey counts them."""
    pack.scrub = EMPTY
    where = [shape for name in ('scrub', 'shrubbery') for shape in pack.zones.get(name, [])] + pack.register['grove'] + pack.register['heath']
    if not where or pack.look is None:
        return
    where = union([part if part.is_valid else part.buffer(0) for part in where]).intersection(pack.region)
    taken = [shape for shape in (pack.woods, pack.carriage.buffer(1.5), pack.pavement, pack.clearing) if not shape.is_empty]
    if taken:
        where = where.difference(gather(taken))
    if where.is_empty:
        return
    look = pack.look
    dark = look.mask([where]) & (look.green > 9) & (look.light < 104)
    pack.scrub = look.outline(ndimage.gaussian_filter(dark.astype(np.float32), 1.6), 30).intersection(where)


def conifers(pack, trees, kinds, inside):
    """Which trees of a forest have needles: the darkest and least yellow ones with their neighbours, as many as the light in this forest tells."""
    if len(inside) < 30:
        return
    colour = np.stack([ndimage.gaussian_filter(pack.look.colour[..., k], 1.4) for k in range(3)], axis=-1)
    k = np.clip(((trees[inside, :2] - (pack.look.x, pack.look.y)) / ground.CELL).astype(int), 0, pack.look.size - 1)
    c = colour[k[:, 1], k[:, 0]]
    value = ground.light_of(c) + c[:, 0] - c[:, 2]
    _, near = cKDTree(trees[inside, :2]).query(trees[inside, :2], k=8, workers=1)
    value = 0.4 * value + 0.6 * value[near].mean(axis=1)
    tiles = np.floor((trees[inside, :2] - (pack.x, pack.y)) / TILE).astype(int)
    for column, row in np.unique(tiles, axis=0):
        mine = np.flatnonzero((tiles == (column, row)).all(axis=1))
        x, y = pack.x + column * TILE, pack.y + row * TILE
        share = needles(pack.woods.intersection(box(x, y, x + TILE, y + TILE)), pack, x, y) / 10
        dark = value[mine] <= np.quantile(value[mine], share)
        kinds[inside[mine[dark]]] = 1
        kinds[inside[mine[~dark]]] = np.where(kinds[inside[mine[~dark]]] == 1, 0, kinds[inside[mine[~dark]]])


def clip(shape, rect):
    """The part of a shape inside of a rectangle, also for shapes that nearly touch themselves."""
    try:
        return shapely.intersection(shape, rect)
    except shapely.errors.GEOSException:
        return shapely.intersection(shapely.make_valid(shape), rect, grid_size=0.02)


def put_rings(out, shape, origin):
    parts_ = [whole((shapely.get_coordinates(ring)[:-1] - origin) * PIXELS, True) for part in polygons(shape) if part.area > 0.04 for ring in (part.exterior, *part.interiors)]
    # Slivers may be nothing but a line once they are drawn.
    parts_ = [points for points in parts_ if len(points) > 2]
    out.put(len(parts_))
    for points in parts_:
        out.line(points)


def put_strokes(out, strokes_, line_tree, x, y):
    """The strokes that a tile at x, y needs, of all those of a pack."""
    wide = box(x - 6, y - 6, x + TILE + 6, y + TILE + 6)
    strokes = []
    for k in np.sort(line_tree.query(wide, predicate='intersects')):
        style, level, line = strokes_[k]
        # A dashed line keeps its rhythm across tiles, so it is not cut.
        strokes += [(style, level, part) for part in ([line] if line.length < 120 else shapely.get_parts(line.intersection(wide))) if part.geom_type == 'LineString' and part.length > 0.2]
    out.put(len(strokes))
    for style, level, line in strokes:
        out.put(style, level)
        out.line((shapely.get_coordinates(line) - (x, y)) * PIXELS)


def put_lanes(out, near_edges, x, y):
    """The streets whose middle lies in a tile."""
    inside = lambda px, py: x <= px < x + TILE and y <= py < y + TILE
    lanes = [index for index in near_edges if (G['rank'][index] >= 1 or G['busways'][index]) and inside(*G['middle'][index])]
    out.put(len(lanes))
    for index in lanes:
        edge = G['edges'][index]
        flags = int(edge['oneway']) + 2 * int(edge['link']) + 4 * int(edge['round']) + 8 * int(any(deep > 0.9 for deep in edge['bays'])) + 16 * int(edge['town']) + 32 * int(G['blind'][index, 0]) + 64 * int(G['blind'][index, 1]) + 128 * int(edge['bus'] or G['busways'][index])
        out.put(int(index), int(edge['a']), int(edge['b']), NAMES.index(edge['kind']), flags, edge['level'], edge['fore'], edge['back'], *(round(edge[name] * PIXELS) for name in ('lane', 'half', 'off', 'mid')),
                int(edge['speed']), *edge['control'], *(round(v * PIXELS) for v in edge['stop']), *(round(v * PIXELS) for v in edge['clear']), *(v + 1 for v in edge['group']), *edge['phase'])
        for turns in edge['turns']:
            out.put(len(turns), *turns)
        rise = np.rint(G['rise'][index] / hills.STEP).astype(np.int64)
        out.put(len(rise))
        out.raw(np.diff(rise, prepend=0))
        out.line((shapely.get_coordinates(edge['line']) - (x, y)) * PIXELS)


def write(pack):
    tiles = []
    shapes = np.array([item[4] for item in pack.ground], dtype=object)
    for k in np.flatnonzero(~shapely.is_valid(shapes)):
        shapes[k] = union([shapely.make_valid(shapes[k])])
    lines = np.array([item[2] for item in pack.strokes], dtype=object)
    shape_tree, line_tree = STRtree(shapes), STRtree(lines)
    deck = union(pack.decks) if pack.decks else EMPTY
    tube = union(pack.tubes) if pack.tubes else EMPTY
    ups = union(pack.ups).difference(deck) if pack.ups else EMPTY
    downs = union(pack.downs).difference(tube) if pack.downs else EMPTY
    under = links(pack, deck)
    roof_tree = STRtree(G['houses'][pack.houses])
    solids, land_ = open_houses(pack), hills.of_pack(pack.x, pack.y)
    reaches = [0 if not (spec.get('fixed') or spec.get('flat')) else math.hypot(spec['length'], spec['width']) / 2 / PIXELS + (6 if spec.get('canopy') else 0) for spec in furnish.PROPS.values()]
    for row in range(PACK // TILE):
        for column in range(PACK // TILE):
            x, y = pack.x + column * TILE, pack.y + row * TILE
            rect = box(x - MARGIN, y - MARGIN, x + TILE + MARGIN, y + TILE + MARGIN)
            origin = np.array([x, y])
            out = Stream()

            def rings(shape):
                put_rings(out, shape, origin)

            found = sorted(shape_tree.query(rect, predicate='intersects'), key=lambda k: (pack.ground[k][0], k))
            pieces = [(pack.ground[k], clip(shapes[k], rect)) for k in found]
            pieces = [(item, piece) for item, piece in pieces if piece.area > 0.05]
            out.put(len(pieces))
            for (_, surface, level, kerbed, _, tone), piece in pieces:
                out.put(surface, level, int(kerbed), tone)
                rings(piece)

            put_strokes(out, pack.strokes, line_tree, x, y)

            inside = lambda px, py: x <= px < x + TILE and y <= py < y + TILE
            symbols = [item for item in pack.symbols if x - 9 <= item[2] < x + TILE + 9 and y - 9 <= item[3] < y + TILE + 9]
            out.put(len(symbols))
            for kind, level, px, py, angle in symbols:
                out.put(kind, level, round((px - x) * PIXELS), round((py - y) * PIXELS), round(angle / math.tau * 256) % 256)

            # Shadows fall to the south-east, so houses from the other side belong to a tile as well.
            roofs = np.sort(roof_tree.query(box(x - 9, y - 12, x + TILE + 1, y + TILE + 1), predicate='intersects'))
            small = [dormer for dormer in pack.dormers if x - 5 <= dormer[1][0] < x + TILE + 5 and y - 5 <= dormer[1][1] < y + TILE + 5]
            out.put(len(roofs) + len(small))
            square = box(x, y, x + TILE, y + TILE)
            for k in roofs:
                index = pack.houses[k]
                write_house(out, index, EMPTY if G['house'][index][0] == CANOPY else solids[k], origin, G['houses'][index].intersects(square))
            for height, _, faces_, stuff, tint in small:
                write_small(out, height, faces_, stuff, tint, origin)

            own = [tree for tree in pack.trees if inside(tree[0], tree[1])]
            own.sort(key=lambda tree: (tree[1] // 25, tree[0]))
            out.put(len(own))
            last = (0, 0)
            for px, py, height, crown, kind in own:
                at = (round((px - x) * 10), round((py - y) * 10))
                wide = (crown - 0.6) * 10 if kind == hedges.KIND else (crown - 2) * 2
                out.put(at[0] - last[0], at[1] - last[1], min(max(round(wide), 0), 31) + 32 * min(max(round(height / 1.5), 1), 31) + 1024 * kind)
                last = at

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
                rings(clip(shape, rect) if shape.intersects(rect) else EMPTY)
            woods = pack.woods.intersection(rect).difference(pack.clearing) if pack.woods.intersects(rect) else EMPTY
            rings(woods.simplify(0.5))
            rings(clip(pack.scrub, rect) if pack.scrub.intersects(rect) else EMPTY)
            out.put(needles(woods, pack, x, y))
            out.raw(hills.packed(land_[row, column]))

            put_lanes(out, pack.near_edges, x, y)
            tracks = [index for index in pack.near(G['tracks_tree']) if inside(*G['tracks'][index]['middle'])] if G['tracks'] else []
            out.put(len(tracks))
            for index in tracks:
                track = G['tracks'][index]
                out.put(int(index), track['a'], track['b'], track['heading'], max(min(track['level'], 1), -1))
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


# Between conifers it is dark, crowns of leaves form a more even roof: how uneven the light over a tenth of the forests is and over nine tenths, and the share of conifers there.
UNEVEN = {'munich': (0.31, 0.58, 0.3, 0.95), 'heidelberg': (0.26, 0.40, 0.1, 0.8)}[CITY]


def needles(woods, pack, x, y):
    """How many tenths of the trees of a forest are conifers, by its look from above."""
    if woods.area < 900:
        return 5
    points = np.random.default_rng(1).random((500, 2)) * TILE + (x, y)
    points = points[shapely.contains_xy(woods, points)]
    if len(points) < 40:
        return 5
    pixels, left, top = photo.of_pack(pack.x // PACK, pack.y // PACK)
    k = ((points - (left, top)) / photo.SCALE).astype(int)
    light = pixels[k[:, 1], k[:, 0]] @ np.array((0.299, 0.587, 0.114))
    low, high, few, most = UNEVEN
    share = few + (light.std() / max(np.median(light), 1) - low) / (high - low) * (most - few)
    return round(10 * min(max(share, few), most))


def small_trees():
    """For each kind of tree, see `plant`, the sprites that look like it: their numbers and how wide their crowns are, in decimetres."""
    lists = [[], [], [], [], []]
    for kind in furnish.CONIFERS + furnish.BROAD + furnish.BLOSSOM + furnish.FRUIT:
        pixels = np.asarray(sprites.picture(kind), dtype=float)
        solid = pixels[..., 3] > 128
        crown = round(math.sqrt(solid.sum() / 0.785) / PIXELS * 10)
        r, g, b = pixels[solid][:, :3].mean(axis=0)
        sort = 1 if kind in furnish.CONIFERS else 3 if r > g else 2 if g > 125 else 0
        # Blossoms are rare, wherever they stand.
        if kind in furnish.BLOSSOM and noise(crown, len(kind)) > 0.3:
            continue
        lists[sort].append((furnish.KINDS.index(kind), crown))
    for kind in furnish.kinds(furnish.BUSHES + ' -bush_autumn'):
        # Most of them are plain green.
        plain = kind in ('bush_green', 'bush_dark', 'bush_light', 'bush_small', 'bush_large') or any(word in kind for word in ('elder', 'holly', 'firethorn', 'blueberry'))
        lists[hedges.KIND] += [(furnish.KINDS.index(kind), round(max(furnish.SIZE[kind]) * 10))] * (4 if plain else 1)
    return lists


def index_file():
    with open(os.path.join(OUT, 'index.json'), 'w') as file:
        json.dump(dict(about='Made by tools/munich. See README.md.', tile=TILE, pack=PACK, left=LEFT, top=TOP, right=RIGHT, bottom=BOTTOM, surfaces=SURFACES, styles=STYLES, arrows=ARROWS,
                       roads=NAMES, props=furnish.KINDS, trees=small_trees(), grounds=grounds(), palette=G['palette']), file)


def dense_blocks():
    """What lies between streets, wherever houses take up a good part of it."""
    streets_ = G['lines'][(G['rank'] >= 1) & (G['level'] == 0)]
    faces = shapely.get_parts(shapely.polygonize([streets_]))
    faces = faces[shapely.area(faces) < 90000]
    tree = STRtree(faces)
    built = np.zeros(len(faces))
    houses_, hits = tree.query(shapely.centroid(G['houses']), predicate='within')
    np.add.at(built, hits, np.asarray(G['house_area'])[houses_])
    return faces[built > shapely.area(faces) * 0.34]


def prepare():
    """Everything that all packs share. What it leaves behind is shut out from the collection of garbage: looking at it would copy it into every process."""
    load()
    G['middle'] = shapely.get_coordinates(shapely.line_interpolate_point(G['lines'], 0.5, normalized=True))
    G['tracks'] = tracks.build(G)
    G['served'] = served()
    G['tracks_tree'] = STRtree([track['line'] for track in G['tracks']])
    G['blocks'] = dense_blocks()
    G['blocks_tree'] = STRtree(G['blocks'])
    G['bumps'] = bumps.load()
    G['heights'] = hedges.load()
    palette()
    gc.collect()
    gc.freeze()


def main():
    started = time.time()
    prepare()
    print('loaded', round(time.time() - started), flush=True)
    places = [(x, y) for y in range(TOP, BOTTOM, PACK) for x in range(LEFT, RIGHT, PACK)]
    if len(sys.argv) > 1:
        # `rest` bakes only what is missing.
        wanted = [tuple(int(v) * PACK for v in word.split(',')) for word in sys.argv[1:] if word != 'rest']
        places = [place for place in places if place in wanted or 'rest' in sys.argv and not os.path.exists(os.path.join(OUT, f'{place[0] // PACK}_{place[1] // PACK}.bin'))]
        # Those that were named first come first.
        places.sort(key=lambda place: wanted.index(place) if place in wanted else len(wanted))
    index_file()
    total = 0
    for done, which in enumerate(workers.run([(bake, (place,)) for place in places]), 1):
        x, y = places[which]
        size = os.path.getsize(os.path.join(OUT, f'{x // PACK}_{y // PACK}.bin'))
        total += size
        print(done, places[which], size, round(time.time() - started), flush=True)
    print('total', total / 1e6, 'MB')


if __name__ == '__main__':
    main()
