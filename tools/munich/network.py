"""Turns the streets and tracks of OpenStreetMap into edges between nodes: lanes, widths, levels and the rules at their ends. Writes network.pickle.

What the map says about lanes, widths, parking and pavements is taken as it is. Where it is silent, the width of the street space in the land register and the German
rules for new roads (RAA for motorways, RAL for the country, RASt for towns, see docs/real-cities.md) fill the gap."""
import math
import os
import pickle
import re
import sys
from collections import defaultdict
from multiprocessing import Pool

import numpy as np
import shapely
from shapely import STRtree
from shapely.ops import substring

import arrows
import city
import curves
import gutter
import kerb
import lanes
import verge
from area import BOTTOM, CACHE, CITY, LEFT, RIGHT, TOP

# Rank decides who has right of way. Lane width in metres in town and in the country, usual speeds there.
#            rank town land  speeds   surface
KINDS = {
    'motorway':      (9, 3.75, 3.75, 130, 130, 'asphalt'),
    'motorway_link': (8, 4.50, 4.50, 60, 80, 'asphalt'),
    'trunk':         (7, 3.35, 3.50, 60, 100, 'asphalt'),
    'primary':       (6, 3.25, 3.50, 50, 100, 'asphalt'),
    'secondary':     (5, 3.25, 3.25, 50, 100, 'asphalt'),
    'tertiary':      (4, 3.10, 3.00, 50, 80, 'asphalt'),
    'unclassified':  (3, 2.90, 2.75, 50, 70, 'asphalt'),
    'residential':   (2, 2.75, 2.75, 30, 50, 'asphalt'),
    'living_street': (1, 2.50, 2.50, 10, 10, 'asphalt'),
    'service':       (0, 2.00, 1.80, 20, 30, 'asphalt'),
    'driveway':      (0, 1.50, 1.50, 10, 10, 'asphalt'),
    'parking_aisle': (0, 2.90, 2.90, 10, 10, 'asphalt'),
    'pedestrian':    (0, 3.00, 3.00, 10, 10, 'paving'),
    'track':         (0, 1.40, 1.40, 30, 30, 'dirt'),
}
NAMES = list(KINDS)
SURFACE = {
    'asphalt': 'asphalt', 'concrete': 'concrete', 'concrete:plates': 'concrete', 'concrete:lanes': 'concrete', 'paved': 'asphalt', 'paving_stones': 'setts', 'sett': 'cobble', 'cobblestone': 'cobble',
    'unhewn_cobblestone': 'cobble', 'grass_paver': 'grass', 'compacted': 'gravel', 'gravel': 'gravel', 'fine_gravel': 'gravel', 'pebblestone': 'gravel', 'unpaved': 'gravel', 'dirt': 'dirt', 'ground': 'dirt',
    'earth': 'dirt', 'mud': 'dirt', 'sand': 'sand', 'grass': 'grass',
}
LONGEST = 400
# Tunnels of small roads that are longer lead into garages below the ground.
PASSAGE = 45
WALKS = ('footway', 'path', 'steps', 'cycleway', 'bridleway')
RAILS = ('rail', 'light_rail', 'subway', 'narrow_gauge', 'disused', 'funicular')
# What a turn lane allows, one bit each.
LEFTWARDS, STRAIGHT, RIGHTWARDS, MERGE_LEFT, MERGE_RIGHT = 1, 2, 4, 8, 16
TURNS = {'left': 1, 'slight_left': 1, 'sharp_left': 1, 'reverse': 1, 'through': 2, 'right': 4, 'slight_right': 4, 'sharp_right': 4, 'merge_to_left': 8, 'merge_to_right': 16}
# How far parked cars reach from the kerb.
PARKED = {'parallel': 2.0, 'diagonal': 4.6, 'perpendicular': 5.0}


def number(text, default=None):
    found = re.match(r'\s*(\d+(?:[.,]\d+)?)', text or '')
    return float(found.group(1).replace(',', '.')) if found else default


def side_of(tags, key, side, default=None):
    """`key:left`, `key:both` or `key`, whichever the mapper chose."""
    for name in (f'{key}:{side}', f'{key}:both'):
        if name in tags:
            return tags[name]
    said = tags.get(key)
    if said in ('both', 'yes'):
        return 'yes'
    if said in ('left', 'right'):
        return 'yes' if said == side else 'no'
    return said if said is not None else default


def turns_of(text, count):
    lanes = [sum({TURNS.get(word.strip(), 0) for word in part.split(';')}) for part in (text or '').split('|')]
    return lanes if text and len(lanes) == count and any(lanes) else []


def limit(tags, default):
    said = tags.get('maxspeed', '')
    if said == 'none':
        return 130
    if said == 'signals':
        return 120
    if said in ('walk', 'DE:living_street'):
        return 7
    return int(number(said, default))


def kind_of(tags):
    kind = tags.get('highway')
    if kind == 'motorway_link':
        return kind, True
    if kind.endswith('_link'):
        return kind[:-5], True
    if kind == 'service' and tags.get('service') in ('driveway', 'parking_aisle'):
        return tags['service'], False
    if kind == 'busway':
        return 'service', False
    return kind, False


def section(tags, kind, link, town):
    """Lanes and what lies beside them, from the middle to the kerb. Widths in metres, sides as seen along the line."""
    rank, inner, outer, slow, fast, surface = KINDS[kind]
    oneway = tags.get('oneway') in ('yes', '1', 'true', '-1', 'reversible') or kind == 'motorway' or kind == 'motorway_link' and tags.get('oneway') != 'no' or tags.get('junction') in ('roundabout', 'circular')
    lanes, fore, back = (int(number(tags.get(key), 0)) for key in ('lanes', 'lanes:forward', 'lanes:backward'))
    known = lanes > 0
    ahead, behind = tags.get('turn:lanes:forward'), tags.get('turn:lanes:backward')
    unsure = False
    if oneway:
        ahead = ahead or tags.get('turn:lanes')
        fore, back = lanes or (ahead.count('|') + 1 if ahead else 2 if rank in (7, 9) and not link else 1), 0
    else:
        if ahead and not fore:
            fore = ahead.count('|') + 1
        if behind and not back:
            back = behind.count('|') + 1
        if fore and not back:
            back = max(lanes - fore, 1)
        elif back and not fore:
            fore = max(lanes - back, 1)
        elif not fore:
            fore, back = max(math.ceil(lanes / 2), 1), max(lanes // 2, 1)
            # Three lanes: which way goes the second one? Found out later, see `lean`.
            unsure = lanes >= 3 and lanes % 2 == 1
    count = fore + back
    lane = inner if town else outer
    if kind == 'motorway':
        # RQ 31 has 3.75 for both lanes, RQ 36 and RQ 43.5 have 3.75 for the first and 3.50 for the others.
        lane = 3.75 if count <= 2 else (3.75 + 3.5 * (count - 1)) / count
    elif kind == 'motorway_link' and count > 1:
        lane = 3.6
    elif rank in (7, 6, 5) and not town and count >= 3:
        lane = 3.4
    elif link and rank < 8:
        lane = 3.75 if count == 1 else 3.25
    part = dict(oneway=oneway, fore=fore, back=back, lane=lane, turns=(turns_of(ahead, fore), turns_of(behind, back)), known=known, unsure=unsure)

    # Strips beside the lanes: paint at the edge, a hard shoulder, a lane for bicycles, cars at the kerb.
    strip = [0.0, 0.0]
    shoulder = 0.0
    said = side_of(tags, 'shoulder', 'right')
    if kind == 'motorway':
        strip = [0.75, 0.3]
        shoulder = 0.45 if said == 'no' else 3.0 if count <= 2 else 2.5
    elif kind == 'motorway_link':
        strip = [0.75, 0.75] if count == 1 else [0.5, 0.5]
    elif said in ('yes', 'right', 'both') and rank >= 5 and not town:
        strip, shoulder = [0.5, 0.25], 2.0
    elif rank >= 4 and not town:
        strip = [0.5, 0.5] if rank >= 6 else [0.25, 0.25]
    bikes, parks, walks = [], [], []
    for side in ('left', 'right'):
        cycle = side_of(tags, 'cycleway', side, 'no')
        wide = 0.0
        if cycle == 'lane' and not (oneway and side == 'left' and 'cycleway:left' not in tags):
            strict = tags.get(f'cycleway:{side}:lane', tags.get('cycleway:both:lane', 'exclusive' if rank >= 5 else 'advisory'))
            wide = 1.85 if strict == 'exclusive' else 1.5
        bikes.append((wide, wide == 1.85, cycle in ('track', 'opposite_track')))
        place = side_of(tags, 'parking', side)
        way = tags.get(f'parking:{side}:orientation', tags.get('parking:both:orientation'))
        if place is None:
            old = tags.get(f'parking:lane:{side}', tags.get('parking:lane:both'))
            if old in PARKED:
                place, way = 'lane', old
            elif old:
                place = 'no'
        if place in ('yes', 'on_street', 'parallel', 'marked'):
            place = 'lane'
        elif place in ('no_parking', 'no_stopping', 'separate', 'fire_lane', 'none'):
            place = 'no'
        parks.append((place, way if way in PARKED else 'parallel'))
        walk = side_of(tags, 'sidewalk', side)
        walks.append({'yes': 'yes', 'separate': 'separate', 'no': 'no', 'none': 'no'}.get(walk))
    part.update(strip=strip, shoulder=shoulder, bikes=bikes, parks=parks, walks=walks, width=number(tags.get('width:carriageway', tags.get('width'))), placement=tags.get('placement', ''))
    return part


def shift_of(part):
    """How far the middle of the lanes lies to the right of the line that was mapped."""
    whole = (part['fore'] + part['back']) * part['lane']
    found = re.match(r'(right_of|left_of|middle_of):(\d+)$', part['placement'])
    if not found or not part['oneway']:
        return 0.0
    place, index = found.group(1), int(found.group(2))
    if index > part['fore']:
        return 0.0
    return whole / 2 - part['lane'] * {'right_of': index, 'left_of': index - 1, 'middle_of': index - 0.5}[place]


def level_of(tags):
    """Level and whether it is a tunnel. The way through a house is on the ground."""
    layer = int(number(tags.get('layer', '0').lstrip('-+'), 0)) * (-1 if tags.get('layer', '').startswith('-') else 1)
    if tags.get('tunnel') not in (None, 'no', 'building_passage'):
        return -1, True
    if tags.get('bridge') not in (None, 'no'):
        return max(layer, 1), False
    return layer, False


def main():
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        base = pickle.load(file)
    box = shapely.box(LEFT - 300, TOP - 300, RIGHT + 300, BOTTOM + 300)
    built = shapely.STRtree([shape for _, shape, tags in base['areas'] if 'building' in tags and shape.area > 40])
    drive, degree = [], defaultdict(int)
    walks, rails, trams = [], [], []
    for number_, refs, coords, tags in base['lines']:
        line = shapely.LineString(coords)
        # Rails hang together even where a piece is only centimetres long.
        if line.length < (0.001 if 'railway' in tags else 0.2) or not line.intersects(box) or tags.get('indoor') == 'yes':
            continue
        way = tags.get('highway')
        level, tunnel = level_of(tags)
        if way in WALKS or way == 'platform':
            walks.append((refs, coords, line, tags, level, tunnel))
        elif way:
            kind, link = kind_of(tags)
            if kind not in KINDS or tags.get('area') == 'yes':
                continue
            if KINDS[kind][0] == 0 and (level < 0 and (not tunnel or line.length > PASSAGE)):
                continue
            if tags.get('oneway') == '-1':
                refs, coords, line = refs[::-1], coords[::-1], shapely.reverse(line)
            drive.append((refs, coords, line, tags, kind, link, level, tunnel))
            for k, ref in enumerate(refs):
                degree[ref] += 1 if k in (0, len(refs) - 1) else 2
        elif tags.get('railway') in RAILS or tags.get('railway') == 'tram':
            if tunnel or level < 0:
                continue
            item = dict(line=line, level=max(level, 0), refs=refs, id=number_, gauge=number(tags.get('gauge'), 1000 if tags['railway'] == 'narrow_gauge' or tags['railway'] == 'tram' and CITY == 'heidelberg' else 1435) / 1000, surface=tags.get('surface') or tags.get('embedded_rails'),
                        service=tags.get('service', ''), speed=number(tags.get('maxspeed'), 0), wire=tags.get('electrified') == 'contact_line',
                        oneway=tags.get('oneway') == 'yes' or tags.get('railway:preferred_direction') == 'forward' and tags.get('railway:bidirectional') != 'regular',
                        turned=tags.get('railway:preferred_direction') == 'backward')
            # Overland trams run on tracks that are mapped as narrow gauge railways.
            (trams if tags['railway'] == 'tram' or tags['railway'] == 'narrow_gauge' and item['gauge'] == 1 else rails).append(item)

    drive = [(refs, coords, shapely.LineString(coords), *rest) for (refs, coords), (_, _, _, *rest) in zip(curves.rounded([way[:2] for way in drive], [way[4].replace('_link', '') for way in drive]), drive)]
    walks = [(refs, coords, shapely.LineString(coords), *rest) for (refs, coords), (_, _, _, *rest) in zip(curves.rounded([way[:2] for way in walks], [way[3]['highway'] for way in walks]), walks)]
    for item, (refs, coords) in zip(rails + trams, curves.rounded([(item['refs'], shapely.get_coordinates(item['line'])) for item in rails + trams], [item['gauge'] for item in rails + trams])):
        item['refs'], item['line'] = refs, shapely.LineString(coords)

    nodes, places = {}, []

    def node(key, point):
        if key not in nodes:
            nodes[key] = len(places)
            places.append((float(point[0]), float(point[1])))
        return nodes[key]

    edges = []
    marks = {ref: (tags, x, y) for ref, x, y, tags in base['points'] if tags.get('highway') in ('traffic_signals', 'give_way', 'stop', 'crossing') or 'traffic_calming' in tags or 'crossing' in tags}
    for refs, coords, line, tags, kind, link, level, tunnel in drive:
        steps = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(coords, axis=0).T))))
        town = is_town(tags, line, built)
        part = section(tags, kind, link, town)
        rank, _, _, slow, fast, surface = KINDS[kind]
        said = SURFACE.get(tags.get('surface', '').split(';')[0])
        if said and not (rank >= 3 and said in ('grass', 'gravel', 'dirt', 'sand')):
            surface = said
        elif kind == 'track':
            surface = {'grade1': 'gravel', 'grade2': 'gravel'}.get(tags.get('tracktype'), 'dirt')
        cuts = [0] + [k for k in range(1, len(refs) - 1) if degree[refs[k]] > 2] + [len(refs) - 1]
        for low, high in zip(cuts, cuts[1:]):
            if steps[high] - steps[low] < 0.2:
                continue
            piece = coords[low:high + 1]
            count = max(math.ceil((steps[high] - steps[low]) / LONGEST), 1)
            whole = shapely.LineString(piece)
            points = [(float(steps[k] - steps[low]), refs[k]) for k in range(low, high + 1) if refs[k] in marks]
            for k in range(count):
                along = substring(whole, k / count, (k + 1) / count, normalized=True) if count > 1 else whole
                c = shapely.get_coordinates(along)
                a = node(refs[low] if k == 0 else (refs[low], refs[high], k), c[0])
                b = node(refs[high] if k == count - 1 else (refs[low], refs[high], k + 1), c[-1])
                start = whole.length * k / count
                edges.append(dict(line=along, a=a, b=b, kind=kind, rank=rank, link=link, level=level, tunnel=tunnel, surface=surface, town=town, speed=limit(tags, slow if town else fast),
                                  round=tags.get('junction') in ('roundabout', 'circular'), passage=tags.get('tunnel') == 'building_passage' or tags.get('covered') == 'yes',
                                  painted=tags.get('lane_markings', 'yes') != 'no', bus=tags.get('highway') == 'busway' or tags.get('access') == 'no' and 'bus' in tags,
                                  marks=[(s - start, ref) for s, ref in points if start - 0.01 <= s <= start + along.length + 0.01], **part))

    paths = []
    for refs, coords, line, tags, level, tunnel in walks:
        if tunnel or level < 0 and tags.get('covered') == 'yes':
            continue
        way = tags['highway']
        crossing = 'crossing' in (tags.get('footway'), tags.get('cycleway'), tags.get('path'))
        sub = ('cycle_crossing' if way == 'cycleway' else 'crosswalk') if crossing else 'sidewalk' if tags.get('footway') == 'sidewalk' or tags.get('path') == 'sidewalk' else ''
        kind = 'cycleway' if way == 'path' and tags.get('bicycle') == 'designated' and tags.get('segregated') != 'no' and tags.get('foot') not in ('designated', 'yes') else way
        paths.append(dict(line=line, kind=kind, sub=sub, level=1 if level > 0 else 0, width=number(tags.get('width')), surface=tags.get('surface', '').split(';')[0], shared=tags.get('segregated') == 'yes',
                          paint=tags.get('crossing:markings', ''), sort=tags.get('crossing', ''), bridge=tags.get('bridge') not in (None, 'no')))

    edges = lower(edges, places, [rail['line'] for rail in rails + trams if rail['level'] == 0])
    edges = [edge for edge in edges if edge['a'] != edge['b'] or edge['line'].length > 15]
    print(len(edges), 'edges', len(places), 'nodes', round(sum(edge['line'].length for edge in edges) / 1000), 'km;', len(rails), 'rails', len(trams), 'trams', len(paths), 'paths')
    for edge in edges:
        edge['level'] = max(min(edge['level'], 1), -1)
    edges, bays = fit(edges, places)
    rules(edges, places, marks)
    lean(edges)
    with open(os.path.join(CACHE, 'streets.pickle'), 'wb') as file:
        pickle.dump(dict(edges=edges, places=places, marks=marks, rails=rails, trams=trams, paths=paths, bays=bays), file)
    read_paint(edges, places, marks, rails, trams, paths, bays)


def read_paint(edges, places, marks, rails, trams, paths, bays):
    """The second half: what lies painted on the lanes. `python3 network.py paint` repeats it alone."""
    seen = arrows.search(edges, [index for index, edge in enumerate(edges) if arrows.matters(edge) and edge['line'].length > 3])
    for index in arrows.settle(edges, seen):
        edges[index]['axis'] = beside(edges[index]['line'], edges[index]['off'])
    split = rules(edges, places, marks)
    arrows.place(edges, seen)
    for edge in edges:
        del edge['marks']
    with open(os.path.join(CACHE, 'network.pickle'), 'wb') as file:
        pickle.dump(dict(edges=edges, nodes=np.array(places), forks=split, rails=rails, trams=trams, paths=paths, bays=bays), file)
    report(edges)


def is_town(tags, line, built):
    zone = tags.get('zone:traffic', tags.get('maxspeed:type', ''))
    if 'urban' in zone:
        return True
    if 'rural' in zone or 'motorway' in zone:
        return False
    speed = number(tags.get('maxspeed'), 0)
    if speed >= 70 or tags.get('highway') in ('motorway', 'motorway_link', 'track'):
        return False
    if tags.get('sidewalk') in ('both', 'left', 'right') or 0 < speed <= 30:
        return True
    # Lamps stand along the streets of towns, also where trees or a square lie between the street and the houses.
    if tags.get('lit', 'no') not in ('no', 'disused'):
        return True
    count = max(int(line.length / 20), 1)
    probes = [line.interpolate((k + 0.5) / count, normalized=True) for k in range(count)]
    hits = built.query(probes, predicate='dwithin', distance=35)[0]
    return len(set(hits)) > (0.5 if 'lit' not in tags else 0.7) * count


def lower(edges, places, tracks):
    """Roads in a cutting are on the ground like everything else, except where something really passes above."""
    above = [edge for edge in edges if edge['level'] == 0 and edge['rank'] >= 1]
    ground = tracks + [edge['line'] for edge in above]
    owner = [None] * len(tracks) + above
    tree = STRtree(ground)
    result = []
    for edge in edges:
        if edge['level'] >= 0 or edge['tunnel']:
            result.append(edge)
            continue
        line = edge['line']
        spans = []
        for hit in tree.query(line, predicate='crosses'):
            other = owner[hit]
            if other and {other['a'], other['b']} & {edge['a'], edge['b']}:
                continue
            half = 2.5 if other is None else (other['fore'] + other['back']) * other['lane'] / 2 + 2.5
            for point in shapely.get_parts(shapely.intersection(line, ground[hit])):
                if point.geom_type != 'Point':
                    continue
                s = line.project(point)
                spans.append((s - half - 1, s + half + 1))
        spans.sort()
        merged = []
        for low, high in spans:
            if merged and low < merged[-1][1] + 6:
                merged[-1][1] = max(merged[-1][1], high)
            else:
                merged.append([low, high])
        cuts = [(0, 0)]
        for low, high in merged:
            cuts += [(max(low, 0), -1), (min(high, line.length), 0)]
        cuts.append((line.length, 0))
        first = edge['a']
        pieces = [(low, high, level) for (low, level), (high, _) in zip(cuts, cuts[1:]) if high - low > 0.2]
        for k, (low, high, level) in enumerate(pieces):
            last = edge['b'] if k == len(pieces) - 1 else len(places)
            part = substring(line, low, high)
            if last == len(places):
                places.append(tuple(shapely.get_coordinates(part)[-1]))
            result.append({**edge, 'line': part, 'a': first, 'b': last, 'level': level, 'tunnel': level < 0, 'marks': [(s - low, ref) for s, ref in edge['marks'] if low <= s <= high]})
            first = last
    return result


REACH, CELL = 26, 1000
_land = {}


def street_space(area):
    """Everything around a place that the land register calls a street, a way or a square, in one piece. `area` is a box."""
    if 'tree' not in _land:
        with open(os.path.join(CACHE, 'land.pickle'), 'rb') as source:
            shapes = np.array([shape for kind, word, shape in pickle.load(source) if kind in ('street', 'zone', 'square')], dtype=object)
        _land['shapes'] = shapely.make_valid(shapes)
        _land['tree'] = STRtree(_land['shapes'])
    near = _land['shapes'][_land['tree'].query(area, predicate='intersects')]
    if len(near) == 0:
        return []
    whole = shapely.union_all(shapely.intersection(near, area), grid_size=0.01)
    # Slits between neighbours are no borders of a street.
    whole = whole.buffer(0.15, join_style='mitre').buffer(-0.15, join_style='mitre')
    return [part for part in shapely.get_parts(whole) if part.geom_type == 'Polygon' and part.area > 3]


def nearest(away, rays, starts, shapes):
    """Shortens every ray to where it first meets the outline of one of the shapes."""
    coords = [shapely.get_coordinates(ring) for part in shapes for ring in (part.exterior, *part.interiors)]
    walls = shapely.linestrings(np.concatenate([np.stack((c[:-1], c[1:]), axis=1) for c in coords]))
    lines = shapely.linestrings(rays)
    found, hits = STRtree(walls).query(lines, predicate='intersects')
    known = np.isfinite(away[found])
    found, hits = found[known], hits[known]
    np.minimum.at(away, found, shapely.distance(shapely.intersection(lines[found], walls[hits]), starts[found]))


def measure(job):
    """How far some rays get before they leave the street space, and before they meet a house; not a number for those that begin outside of it or inside of a house."""
    (x, y), rays = job
    border, gap = np.full(len(rays), np.nan), np.full(len(rays), float(REACH))
    area = shapely.box(x - REACH - 4, y - REACH - 4, x + CELL + REACH + 4, y + CELL + REACH + 4)
    starts = shapely.points(rays[:, 0])
    space = street_space(area)
    if space:
        border[STRtree(space).query(starts, predicate='within')[0]] = REACH
        nearest(border, rays, starts, space)
    houses = shapely.get_parts(_land['houses'][_land['house_tree'].query(area)])
    houses = houses[shapely.get_type_id(houses) == shapely.GeometryType.POLYGON]
    if len(houses):
        gap[STRtree(houses).query(starts, predicate='within')[0]] = np.nan
        nearest(gap, rays, starts, houses)
    return border, gap


def room(edges, houses):
    """Every few metres along each street: the place, and the distance from there to the left and right border of the street space and to the next house on both sides."""
    rays, owners, places = [], [], []
    for index, edge in enumerate(edges):
        line = edge['line']
        length = line.length
        count = max(int(length / 6), 1) if edge['rank'] and edge['town'] else min(max(int(length / 9), 1), 14)
        margin = min(7, length * 0.25)
        s = margin + (length - 2 * margin) * (np.arange(count) + 0.5) / count
        points, right = kerb.frame(line, s)
        good = np.hypot(*right.T) > 0.5
        points, right = points[good], right[good]
        rays.append(np.stack((np.repeat(points, 2, axis=0), (points[:, None] + right[:, None] * np.array((-REACH, REACH))[None, :, None]).reshape(-1, 2)), axis=1))
        owners.append(np.full(len(points), index))
        places.append(s[good])
    rays, owners, places = np.concatenate(rays), np.concatenate(owners), np.concatenate(places)
    cells = np.floor(rays[:, 0] / CELL).astype(int)
    names, member = np.unique(cells, axis=0, return_inverse=True)
    order = np.argsort(member.ravel(), kind='stable')
    borders = np.searchsorted(member.ravel()[order], np.arange(len(names) + 1))
    groups = [order[low:high] for low, high in zip(borders, borders[1:])]
    street_space(shapely.box(0, 0, 1, 1))
    _land.update(houses=houses, house_tree=STRtree(houses))
    found = np.full((len(rays), 2), np.nan)
    with Pool(4) as pool:
        for mine, (border, gap) in zip(groups, pool.imap(measure, [(tuple(name * CELL), rays[mine]) for name, mine in zip(names, groups)])):
            found[mine, 0], found[mine, 1] = border, gap
    found = found.reshape(-1, 2, 2)
    ends = np.searchsorted(owners, np.arange(len(edges) + 1))
    return [(places[low:high], found[low:high, :, 0], found[low:high, :, 1]) for low, high in zip(ends, ends[1:])]


def cut(edges, places, stations, kerbs):
    """Cuts every street where its kerbs jump. Each piece knows its kerbs, the borders of the street space and the next houses."""
    result = []
    degree = defaultdict(int)
    for edge in edges:
        degree[edge['a']] += 1
        degree[edge['b']] += 1
    for index, edge in enumerate(edges):
        s, borders, gaps = stations[index]
        seen, found = kerbs.get(index, (np.zeros(0), np.zeros((0, 2))))
        line, length = edge['line'], edge['line'].length
        at = [0.0, length]
        if len(seen) >= 2 * gutter.SHORTEST:
            # Signs and lights belong to the junction ahead of them, arrows need room in front of it.
            margin = [0.0, 0.0]
            for end, key in ((0, edge['a']), (1, edge['b'])):
                if degree[key] > 2:
                    margin[end] = 30 if edge['fore'] + edge['back'] >= 3 or any(edge['turns']) else 12
                    margin[end] = max([margin[end], *(away + 3 for away, _ in ((mark if end == 0 else length - mark, ref) for mark, ref in edge['marks']) if away < 70)])
            first, last = np.searchsorted(seen, margin[0]), np.searchsorted(seen, length - margin[1])
            if last > first:
                at = [0.0, *((seen[k - 1] + seen[k]) / 2 for k in gutter.breaks(found, first, last)), length]
        nodes = [edge['a'], *range(len(places), len(places) + len(at) - 2), edge['b']]
        for low, high, a, b in zip(at, at[1:], nodes, nodes[1:]):
            piece = edge if len(at) == 2 else dict(edge)
            if len(at) > 2:
                piece.update(line=substring(line, low, high), a=a, b=b, marks=[(mark - low, ref) for mark, ref in edge['marks'] if low <= mark < high or mark >= high == length])
                if high < length:
                    places.append(piece['line'].coords[-1])
            here, there = (s >= low) & (s <= high), (seen >= low) & (seen <= high)
            here = here if here.any() else np.abs(s - (low + high) / 2) <= np.abs(s - (low + high) / 2).min(initial=math.inf)
            piece['space'] = typical(borders[here], 0.6)
            piece['kerbs'] = typical(found[there], 0.35)
            # Along how many metres somebody looked for them.
            piece['seen'] = float(np.ptp(seen[there])) + gutter.BLOCK if there.any() else 0.0
            if 'asphalt' in piece:
                piece['kerbs'], piece['seen'] = piece['asphalt'], high - low
            # One house that juts out does not make a street narrow, unless its lanes would lead into it.
            near = np.sort(np.where(np.isfinite(gaps[here]), gaps[here], REACH), axis=0)
            piece['gaps'] = tuple(near[min(len(near) // 5, 2)]) if len(near) else (REACH, REACH)
            piece['tight'] = tuple(near[0]) if len(near) else (REACH, REACH)
            result.append(piece)
    return result


def typical(values, least):
    """The median of both columns, not a number where fewer than a share of `least` is known."""
    if len(values) == 0:
        return math.nan, math.nan
    good = np.isfinite(values)
    return tuple(float(np.median(values[good[:, side], side])) if good[:, side].mean() >= least else math.nan for side in (0, 1))


def fit(edges, places):
    """Gives every street its true width: what the photo and the terrain show, what the map says, or what the register leaves room for. The line moves to the middle of the asphalt. Returns
    the streets, cut where their width changes, and parking bays beyond their kerbs."""
    lanes.measure(edges, places, shift_of)
    verge.follow(edges, places, [k for k, edge in enumerate(edges) if (1 <= edge['rank'] <= 7 and not edge['town'] or edge['rank'] == 8 and edge.get('read'))
                                 and edge['level'] == 0 and not edge['tunnel'] and not edge['round'] and edge['line'].length > 25], shift_of)
    with open(os.path.join(CACHE, 'houses.pickle'), 'rb') as file:
        found = pickle.load(file)
    # Under a roof without walls one can drive.
    houses = found['walls'][found['house'][:, 0] != 6]
    stations = room(edges, houses)
    streets = {k: stations[k][:2] for k, edge in enumerate(edges) if edge['level'] == 0 and 1 <= edge['rank'] <= 7 and edge['town'] and not edge['round'] and not edge['tunnel'] and not edge['passage']}
    kerbs = gutter.measure(edges, streets, shift_of)
    print('kerbs looked for on', len(streets), 'streets, found on', len(kerbs), 'and in', verge.within(kerbs, verge.measure(edges, list(kerbs), shift_of)), 'places behind a verge', flush=True)
    before = len(edges)
    edges = cut(edges, places, stations, kerbs)
    print(len(edges) - before, 'cuts where the width changes')
    borrow(edges)
    lines = np.array([edge['line'] for edge in edges], dtype=object)
    # Neighbours whose windows look onto the street want to park there.
    middle = shapely.line_interpolate_point(lines, 0.5, normalized=True)
    crowd = np.zeros(len(edges))
    index, hits = STRtree(houses).query(middle, predicate='dwithin', distance=45)
    np.add.at(crowd, index, np.minimum(shapely.area(houses)[hits], 900))
    crowd /= 6360
    # Half of the streets say nothing about parking. There the photo shows whether cars stand at the kerb, once it is known where that is.
    drafts = {}
    for k, edge in enumerate(edges):
        if edge['level'] == 0 and 1 <= edge['rank'] <= 6 and edge['town'] and not edge['link'] and not edge['round'] and edge['line'].length > 15:
            drafts[k] = dict(edge)
            carriageway(drafts[k], float(crowd[k]))
    # Some cities publish who may park where.
    changed, bays = city.parking(edges, drafts)
    for k in changed:
        drafts[k] = dict(edges[k])
        carriageway(drafts[k], float(crowd[k]))
    seen = kerb.measure(drafts, list(drafts))
    told = {word: [] for word in ('lane', 'no')}
    for k, (sides, deep) in seen.items():
        edge = edges[k]
        parks = list(edge['parks'])
        for side in (0, 1):
            inside, outside = sides[2 * side], sides[2 * side + 1]
            place = parks[side][0]
            if place in told:
                told[place].append((inside[1], outside[1], inside[0], outside[0]))
            if place is None:
                taken = max((value for value, _ in (inside, outside) if value == value), default=math.nan)
                if taken == taken:
                    # Cars that reach farther into the street than others stand across it.
                    across = deep[side][0] > kerb.BUSY and inside[0] > kerb.BUSY and 2 * drafts[k]['half'] > (9.6 if edge['oneway'] else 11)
                    parks[side] = ('lane' if taken > kerb.BUSY else 'no', 'perpendicular' if across else parks[side][1])
        edge['parks'] = parks
        good = [value for value, _ in sides if value == value]
        if good:
            edge['taken'] = max(good)
    for word, values in told.items():
        values = np.array(values)
        print('parking', word, len(values), 'light changes', np.nanpercentile(np.nanmax(values[:, :2], axis=1), [10, 25, 50, 75, 90]).round(3), 'taken', np.nanpercentile(np.nanmax(values[:, 2:], axis=1), [10, 25, 50, 75, 90]).round(2))
    for k, edge in enumerate(edges):
        carriageway(edge, float(crowd[k]))
        for name in ('space', 'kerbs', 'seen', 'gaps', 'tight'):
            del edge[name]
    return edges, bays


def borrow(edges):
    """Short pieces between two junctions, where hardly anybody could look for kerbs, are as wide as the street before and behind them."""
    arms = defaultdict(list)
    for index, edge in enumerate(edges):
        if edge['level'] == 0 and 1 <= edge['rank'] <= 7 and edge['town'] and not edge['round']:
            arms[edge['a']].append((index, 0, heading(edge['line'], True)))
            arms[edge['b']].append((index, 1, heading(edge['line'], False)))
    lent = {}
    for index in {name for list_ in arms.values() for name, *_ in list_}:
        edge = edges[index]
        own, sure = edge['kerbs'], edge['seen'] >= SURE
        if edge['line'].length > 45 or sure and not any(math.isnan(value) for value in own):
            continue
        found = []
        for end, key in ((0, edge['a']), (1, edge['b'])):
            mine = heading(edge['line'], end == 0)
            for other, at, way in arms[key]:
                arm = edges[other]
                if other == index or arm['seen'] < SURE or arm['kind'] != edge['kind'] or arm['oneway'] != edge['oneway'] or arm['fore'] + arm['back'] != edge['fore'] + edge['back'] \
                        or abs(math.remainder(way - mine, math.tau)) < 2.6:
                    continue
                low, high = arm['kerbs']
                found.append((low, high) if at != end else (-high, -low))
        if found:
            theirs = typical(np.array(found), 0.4)
            # What was seen on a few metres counts if the neighbours do not contradict.
            lent[index] = tuple(b if math.isnan(a) or not sure and abs(a - b) > 1.5 else a for a, b in zip(own, theirs))
    for index, kerbs in lent.items():
        edges[index]['kerbs'] = kerbs


# From so many metres on nobody doubts the kerbs that were seen.
SURE = 14
# Where cars stand on the street itself.
AT_KERB = ('lane', 'street_side', 'half_on_kerb', 'shoulder')


def carriageway(edge, crowd):
    """Shares the asphalt out: lanes, room for bicycles, parked cars."""
    rank, town = edge['rank'], edge['town']
    count = edge['fore'] + edge['back']
    left, right = edge['space']
    known = left == left and right == right
    space = left + right if known else math.nan
    parks, bikes, walks = list(edge['parks']), edge['bikes'], list(edge['walks'])
    calm = rank in (1, 2, 3, 4) and town and not edge['link'] and not edge['round']
    edge['fill'] = min(max(edge['taken'], 0.3) if 'taken' in edge else 0.25 + crowd * 1.6, 0.92)
    shift = shift_of(edge) + edge.get('nudge', 0)
    wide = [bike[0] for bike in bikes]
    # How far the asphalt reaches from the line to either side: to the kerb, or as far as the register leaves room for it.
    reach = [-edge['kerbs'][0], edge['kerbs'][1]]
    measured = [value == value for value in reach]
    for side, limit_ in enumerate((left, right)):
        if measured[side] and limit_ == limit_ and walks[side] is None and town and rank < 8:
            walks[side] = 'yes' if limit_ - reach[side] > 0.9 else 'no'
    if calm and rank > 1 and walks == [None, None] and known and space > 7.5:
        walks = ['yes', 'yes']
    if sum(measured) == 1:
        # The street ends at a pavement or at a fence there, but it is no wider than such streets are.
        side = measured.index(False)
        usual = count * (3.25 if rank >= 4 else 2.8) + (0.8 if count == 1 else 0) + sum(wide)
        usual += sum(PARKED[way] if place in AT_KERB else 1.0 if place is None and calm else 0 for place, way in parks)
        reach[side] = usual - reach[1 - side]
        limit_ = (left, right)[side]
        if known:
            # Where nobody knows better, both pavements are alike.
            pave = min(max(space * 0.19, 1.5), 3.2) if walks[side] in ('yes', 'separate') else min(max((left, right)[1 - side] - reach[1 - side], 0.4), 2.5) if walks[side] is None else 0.4
            reach[side] = min(reach[side], limit_ - pave)
        reach[side] = max(reach[side], count * 2.05 - reach[1 - side], 1.2)
    if any(measured):
        # Houses are right where somebody measured both.
        reach = [min(value, max(gap - 0.2, 1.2)) for value, gap in zip(reach, edge['gaps'])]
    # Lanes that nobody could drive on mean that this was no kerb, and so does a street with room for lanes that nobody knows of.
    if any(measured) and (2.3 * count if rank >= 4 else 2.0 * count if count > 2 else 2.6) + sum(wide) <= sum(reach) <= 4.5 * count + 11:
        half, middle, bays, side = shared(edge, reach, shift, parks, wide)
    else:
        half, middle, bays, side = guessed(edge, (left, right) if known else None, shift, parks, walks, wide, crowd, calm)
        measured = [False, False]
    line = shapely.simplify(edge['line'], 0.08)
    edge['line'] = line
    # The mapped line runs on from street to street. The middle of the asphalt lies `off` to the right of it, the line between the directions `mid`.
    edge['off'] = middle
    edge['half'] = half
    edge['mid'] = middle - half + side[0] + bays[0] + edge['back'] * edge['lane']
    edge['axis'] = beside(line, middle)
    edge['bays'] = bays
    edge['strip'] = [max(side[k] - wide[k] - (edge['shoulder'] if k else 0), 0) for k in (0, 1)]
    edge['bikes'] = [(min(wide_, side[k]), strict, track) for k, (wide_, strict, track) in enumerate(bikes)]
    edge['parks'] = [(place or 'no', way) for place, way in parks]
    edge['walks'] = [walk or ('yes' if town and rank >= 2 and rank < 8 else 'no') for walk in walks]
    edge['width'] = 2 * half
    edge['kerbed'] = sum(measured)
    free = min(edge['gaps'])
    edge['room'] = free
    # How far the street space reaches to either side of the mapped line, None where the register knows no street.
    edge['border'] = (left, right) if known else None
    # How wide a pavement is where nobody knows better.
    pave = 0.0
    if 'yes' in edge['walks'] or 'separate' in edge['walks'] and town:
        pave = min(max(free - abs(middle) - half, 0), 2.4 if rank <= 2 else 3.0)
    edge['pave'] = pave if 1 <= rank < 8 else 0.0


def shared(edge, reach, shift, parks, wide):
    """What lies where between two kerbs. Returns half the width, the middle, the width of the parked cars at both sides and what else lies beside the lanes."""
    count, rank = edge['fore'] + edge['back'], edge['rank']
    want = [PARKED[way] * (0.5 if place == 'half_on_kerb' else 1) if place in AT_KERB and not edge['link'] else 0.0 for place, way in parks]
    if edge.get('read'):
        # The lanes are where their paint is, everything else beside them.
        outer = [count * edge['lane'] / 2 - shift, count * edge['lane'] / 2 + shift]
        reach = [max(value, lanes + 0.1) for value, lanes in zip(reach, outer)]
        rest = [value - lanes - bike for value, lanes, bike in zip(reach, outer, wide)]
        bays = [squeezed([place, 0.0], spare)[0] for place, spare in zip(want, rest)]
        side = [value - lanes - bay for value, lanes, bay in zip(reach, outer, bays)]
    else:
        whole = sum(reach) - sum(wide)
        # In back streets two cars just fit past each other.
        bays = squeezed(want, whole - (2.7 * count if edge['oneway'] else 2.05 * count if rank <= 3 else 2.5 * count))
        lanes = whole - sum(bays)
        # Lanes do not get wider for ever, the rest is room beside them.
        spare = max(lanes - count * (3.6 if count > 1 else 4.5), 0)
        edge['lane'] = (lanes - spare) / count
        side = [bike + spare / 2 for bike in wide]
    for k, (place, way) in enumerate(parks):
        if bays[k] < want[k] and way != 'parallel':
            parks[k] = place, 'parallel'
    return sum(reach) / 2, (reach[1] - reach[0]) / 2, bays, side


def squeezed(bays, spare):
    """The room that parked cars get if there is only so much: what they need, or less and they stand on the pavement with two wheels, or none on one side, or none at all."""
    larger = bays[0] > bays[1]
    for kept in (bays, [bays[0] if larger else 0.0, 0.0 if larger else bays[1]]):
        count = sum(bay > 0 for bay in kept)
        flat = [min(bay, 2.0) for bay in kept]
        if sum(kept) <= spare:
            return list(kept)
        if sum(flat) <= spare:
            return flat
        if spare >= 1.2 * count:
            return [min(bay, spare / count) for bay in kept]
    return [0.0, 0.0]


def guessed(edge, border, shift, parks, walks, wide, crowd, calm):
    """The same where nobody found a kerb: from what the map says, from the street space, and from the rules for new roads."""
    kind, rank = edge['kind'], edge['rank']
    count = edge['fore'] + edge['back']
    known = border is not None
    space = sum(border) if known else math.nan
    kept = [1.8 if walk == 'yes' else 0.3 for walk in walks]
    if edge.get('read'):
        pass
    elif calm and not edge['width'] and known and rank <= 3:
        # The register knows from fence to fence. Pavements take their share, the rest is for cars.
        sides = [min(max(space * 0.19, 1.5), 3.2) if walk in ('yes', 'separate') else 0.5 for walk in walks]
        width = min(max(space - sum(sides), 3.4 if edge['oneway'] or space < 5 else 4.4), 11 if any(place not in (None, 'no') for place, _ in parks) else 8.5)
        width = min(width, space)
        if parks == [(None, 'parallel'), (None, 'parallel')] and crowd > 0.1:
            spare = width - (3.3 if edge['oneway'] else 4.6 if crowd < 0.3 else 3.6)
            if spare > 3.9:
                parks[:] = [('lane', 'parallel'), ('lane', 'parallel')]
            elif spare > 1.9:
                parks[:] = [('no', 'parallel'), ('lane', 'parallel')]
        depth = [PARKED[way] if place in ('lane', 'street_side') else 0 for place, way in parks]
        lanes = min(max(width - sum(depth) - sum(wide), 2.8 * (1 if edge['oneway'] else 1.2)), 3.2 * count + 0.6)
        edge['lane'] = lanes / count
    elif edge['width'] and rank < 9:
        depth = [PARKED[way] if place == 'lane' else 0 for place, way in parks]
        width = edge['width']
        if kind in ('service', 'driveway', 'parking_aisle', 'track', 'pedestrian'):
            edge['lane'] = min(max(width, 1.8), 14) / count
        else:
            lanes = width - sum(wide) - sum(edge['strip']) - edge['shoulder']
            if (lanes - sum(depth)) / count > 2.2:
                lanes -= sum(depth)
            if 1.5 < lanes / count < 5:
                edge['lane'] = lanes / count
    elif edge['width'] and 2.9 < (edge['width'] / count) < 4.1:
        edge['lane'] = edge['width'] / count
    elif kind in ('service', 'driveway', 'pedestrian') and edge['oneway']:
        edge['lane'] = {'service': 3.3, 'driveway': 3.0, 'pedestrian': 5.0}[kind]
    side = [edge['strip'][0] + wide[0], edge['strip'][1] + wide[1] + edge['shoulder']]
    bays = [0.0, 0.0]
    for k, (place, way) in enumerate(parks):
        if place in AT_KERB and not edge['link'] and rank < 8:
            bays[k] = PARKED[way] * (0.5 if place == 'half_on_kerb' else 1)
    width = count * edge['lane']
    if edge['level'] == 0 and rank < 9:
        if known:
            for k, limit_ in enumerate((border[0] + shift, border[1] - shift)):
                # What the register calls a street ends at the fence; a pavement needs its room as well.
                over = width / 2 + side[k] + bays[k] + kept[k] - limit_
                if over > 0 and rank <= 7:
                    cut_ = min(over, bays[k] if calm and parks[k][0] != 'street_side' and bays[k] < 2.1 else 0)
                    bays[k] -= cut_ if bays[k] - cut_ < 0.5 else 0
        # Between houses a street makes way for the nearer one before it becomes narrow.
        gaps = [max(gap - 0.4, 0.6) for gap in edge['tight' if rank else 'gaps']]
        if width + sum(side) + sum(bays) > sum(gaps):
            bays = [0.0, 0.0]
            scale = min(max(sum(gaps), 2.6) / (width + sum(side)), 1)
            edge['lane'] *= scale
            side = [value * scale for value in side]
            width *= scale
        low, high = shift - width / 2 - side[0] - bays[0], shift + width / 2 + side[1] + bays[1]
        shift += max(-gaps[0] - low, 0) if low < -gaps[0] else min(gaps[1] - high, 0)
    half = (width + sum(side) + sum(bays)) / 2
    return half, shift + (side[1] + bays[1] - side[0] - bays[0]) / 2, bays, side


def beside(line, offset):
    """The line moved to the right, or to the left if `offset` is negative."""
    if abs(offset) < 0.05 or line.length < 0.5:
        return line
    moved = shapely.offset_curve(line, offset, quad_segs=2, join_style='mitre', mitre_limit=3)
    if moved.geom_type != 'LineString' or moved.is_empty or abs(moved.length - line.length) > 0.25 * line.length + 2 * abs(offset):
        return line
    return moved


def lean(edges):
    """Where a road has three lanes and nobody wrote down which way the third one goes: towards the traffic lights."""
    for edge in edges:
        if edge['unsure'] and edge['control'][0] in (1, 2, 4) and edge['control'][1] not in (1, 2, 4):
            edge['fore'], edge['back'] = edge['back'], edge['fore']
            edge['mid'] += (edge['back'] - edge['fore']) * edge['lane']


def heading(line, from_start):
    c = shapely.get_coordinates(line)
    if not from_start:
        c = c[::-1]
    reach, far = 0, c[1]
    for p, q in zip(c, c[1:]):
        reach += math.dist(p, q)
        far = q
        if reach > 8:
            break
    return math.atan2(far[1] - c[0][1], far[0] - c[0][0])


def forks(edges, arms):
    """Where a street divides into its two directions, each with a carriageway of its own: (street, end) -> (the one that leaves, the one that arrives), each as (street, end)."""
    result = {}
    for list_ in arms.values():
        single = [(index, end) for index, end in list_ if edges[index]['oneway'] and not edges[index]['round'] and edges[index]['rank'] >= 1]
        if len(single) < 2:
            continue
        for index, end in list_:
            edge = edges[index]
            if edge['oneway'] or edge['rank'] < 1 or edge['round']:
                continue
            found = {}
            for other, at in single:
                arm = edges[other]
                # How far it turns away from going straight on, to the right if positive.
                turn = math.remainder(arm['heads'][at] - edge['heads'][end] - math.pi, math.tau)
                if arm['level'] == edge['level'] and abs(arm['rank'] - edge['rank']) <= 1 and abs(turn) < 0.95 and (at not in found or abs(turn) < abs(found[at][0])):
                    found[at] = turn, other
            # Traffic keeps to the right, and nothing else goes on where the street divides.
            if len(found) == 2 and found[0][0] > found[1][0] and not any(abs(math.remainder(edges[other]['heads'][at] - edge['heads'][end], math.tau)) > 2.7 for other, at in list_ if other not in (index, found[0][1], found[1][1])):
                result[index, end] = (found[0][1], 0), (found[1][1], 1)
    return result


def settle(edges):
    """
    Somebody always goes first. `rules` looks at one street after the other, this looks at whole junctions: where only one street leads in, nobody has to wait there, and where all of them would wait for each
    other, one goes on. SUMO's netconvert, which reads the same map with rules of its own, brought these places to light. Changes `control` and returns how many junctions of both kinds there were.
    """
    arms = defaultdict(list)
    for index, edge in enumerate(edges):
        arms[edge['a']].append((index, 0))
        arms[edge['b']].append((index, 1))
    comes, leaves = (lambda arm: edges[arm[0]]['fore' if arm[1] else 'back']), (lambda arm: edges[arm[0]]['back' if arm[1] else 'fore'])
    control, head = (lambda arm: edges[arm[0]]['control'][arm[1]]), (lambda arm: edges[arm[0]]['heads'][arm[1]])

    def put(arm, value):
        edges[arm[0]]['control'][arm[1]] = value
    alone = blocked = 0
    for list_ in arms.values():
        inward = [arm for arm in list_ if comes(arm)]
        if len(list_) < 3 or not inward:
            continue
        if len(inward) == 1:
            if control(inward[0]) in (2, 5):
                put(inward[0], 0)
                alone += 1
            continue
        if any(control(arm) not in (2, 4) for arm in inward):
            continue
        blocked += 1
        # A road goes before a ramp, and a ramp before whatever leads to a house or a field.
        standing = [(0, 0) if edge['rank'] < 3 else (1 if edge['link'] else 2, edge['rank']) for edge in (edges[index] for index, _ in inward)]
        tops = [arm for arm, one in zip(inward, standing) if one == max(standing)]
        ramp, rank = max(standing)[0] == 1, max(standing)[1]
        if rank == 0 or rank == 3 and len(tops) > 2:
            # Without signs the right goes before the left.
            for arm in inward:
                put(arm, 5 if control(arm) == 2 else 4)
            continue
        # The one that goes straight on, among ramps the one with more lanes, and whoever comes towards it.
        ways = [(-comes(arm) if ramp else 0, abs(math.remainder(head(other) - head(arm) - math.pi, math.tau)), arm, other) for arm in tops for other in list_ if other != arm and leaves(other)]
        first = min(ways)[2:] if ways else tops[:1]
        for arm in tops:
            if arm in first:
                put(arm, 0 if ramp else 3)
    return alone, blocked


def rules(edges, places, marks):
    """Right of way, traffic lights and where to stop, for both ends of every edge. Returns where streets divide."""
    arms = defaultdict(list)
    for index, edge in enumerate(edges):
        edge['control'] = [0, 0]
        edge['clear'] = [0.0, 0.0]
        edge['stop'] = [0.0, 0.0]
        edge['group'] = [-1, -1]
        edge['phase'] = [0, 0]
        edge['heads'] = [heading(edge['line'], True), heading(edge['line'], False)]
        arms[edge['a']].append((index, 0))
        arms[edge['b']].append((index, 1))
    split = forks(edges, arms)
    # Nobody has to give way where a street only divides.
    simple = {(edges[index]['a'], edges[index]['b'])[end] for index, end in split}
    real = {key: list_ for key, list_ in arms.items() if len(list_) > 2 and not (len(list_) == 3 and key in simple)}
    for list_ in real.values():
        for index, end in list_:
            edge = edges[index]
            clear = 0
            for other, at in list_:
                if (other, at) == (index, end):
                    continue
                arm = edges[other]
                turn = abs(math.remainder(arm['heads'][at] - edge['heads'][end], math.tau))
                if turn > 2.7 or (arm['rank'] == 0 and edge['rank'] > 0):
                    continue
                sine = max(math.sin(turn), 0.3)
                clear = max(clear, min((arm['half'] + edge['half'] * math.cos(turn)) / sine, 24))
            edge['clear'][end] = min(max(clear, 0) + 0.8, edge['line'].length * 0.48)

    lit, marked = set(), {}
    edge_marks(edges, marks, real, lit, marked)
    # Junctions of divided roads consist of several nodes that share their lights.
    lights = sorted(lit)
    parent = list(range(len(lights)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    if lights:
        spots = shapely.points([places[key] for key in lights])
        for i, j in zip(*STRtree(spots).query(spots, predicate='dwithin', distance=38)):
            parent[root(i)] = root(j)
    group = {key: root(i) for i, key in enumerate(lights)}
    # Whatever connects two nodes of such a junction lies inside it.
    for key in real:
        if key in group:
            continue
        for index, end in real[key]:
            edge = edges[index]
            other = edge['b'] if end == 0 else edge['a']
            if edge['line'].length < 26 and other in group and edge['rank'] > 3:
                group[key] = group[other]
                break
    axis = {}
    for key, name in group.items():
        for index, end in real.get(key, ()):
            edge = edges[index]
            best = axis.get(name)
            if best is None or (edge['rank'], edge['half']) > best[0]:
                axis[name] = ((edge['rank'], edge['half']), edge['heads'][end])
    for key, list_ in real.items():
        ranks = [edges[index]['rank'] for index, _ in list_]
        top = max(ranks)
        tops = [arm for arm, rank in zip(list_, ranks) if rank == top]
        circle = any(edges[index]['round'] for index, _ in list_)
        for (index, end), rank in zip(list_, ranks):
            edge = edges[index]
            other = edge['b'] if end == 0 else edge['a']
            mark = marked.get((index, end))
            edge['stop'][end] = edge['clear'][end] + 0.5
            incoming = not (edge['oneway'] and end == 0)
            if key in group and rank > 0:
                inner = other in group and group[other] == group[key] and edge['line'].length < 45 and not (mark and mark[0] == 'traffic_signals')
                edge['group'][end] = group[key]
                turn = abs(math.remainder(edge['heads'][end] - axis[group[key]][1], math.pi))
                edge['phase'][end] = 0 if turn < math.pi / 4 else 1
                if inner:
                    edge['control'][end] = 6
                elif incoming:
                    edge['control'][end] = 1
                    edge['stop'][end] = max(mark[1] if mark and mark[0] == 'traffic_signals' else 0, edge['clear'][end] + (0.6 if mark else 4.5))
            elif not incoming:
                continue
            elif circle and rank > 0:
                # In a roundabout one has right of way.
                edge['control'][end] = 3 if edge['round'] else 2
            elif edge['line'].length < 14 and other in real and rank > 3:
                edge['control'][end] = 6
            elif mark and mark[0] != 'traffic_signals':
                edge['control'][end] = 4 if mark[0] == 'stop' else 2
            elif rank >= 8:
                edge['control'][end] = 3 if edge['kind'] == 'motorway' else 2
            elif rank < top:
                edge['control'][end] = 2
            elif len(tops) < len(list_) and len(tops) <= 2:
                edge['control'][end] = 3
            elif top <= 2:
                edge['control'][end] = 5
            else:
                # The road that goes straight on keeps right of way.
                straight = any(abs(math.remainder(edges[i]['heads'][e] - edge['heads'][end], math.tau)) > 2.5 for i, e in tops if (i, e) != (index, end))
                edge['control'][end] = 3 if straight else 2
            edge['stop'][end] = min(edge['stop'][end], edge['line'].length * 0.9)
    settle(edges)
    tally = defaultdict(int)
    for edge in edges:
        for control in edge['control']:
            tally[control] += 1
    print('controls', dict(tally), 'light groups', len(set(group.values())), 'real nodes', len(real), 'streets that divide', len(split))
    return split


def edge_marks(edges, marks, real, lit, marked):
    """Signs and lights that somebody mapped on a street belong to the junction ahead of them. Also collects where people cross."""
    for index, edge in enumerate(edges):
        length = edge['line'].length
        edge['crossings'] = []
        for s, ref in edge['marks']:
            tags = marks[ref][0]
            name = tags.get('highway')
            if name == 'crossing' or 'crossing' in tags and name != 'traffic_signals':
                edge['crossings'].append((s, tags.get('crossing', ''), tags.get('crossing:markings', ''), tags.get('crossing:island') == 'yes', tags.get('crossing:signals', '')))
            if tags.get('traffic_calming') == 'island':
                edge['crossings'].append((s, 'island', 'no', True, ''))
            if name == 'traffic_signals' and tags.get('crossing') in ('traffic_signals', 'pedestrian_signals') or tags.get('traffic_signals') in ('pedestrian_crossing', 'crossing_only'):
                edge['crossings'].append((s, 'traffic_signals', tags.get('crossing:markings', ''), False, 'yes'))
            if name not in ('traffic_signals', 'give_way', 'stop') or edge['rank'] == 0:
                continue
            said = tags.get('traffic_signals:direction', tags.get('direction', ''))
            ends = []
            for end, away in ((0, s), (1, length - s)):
                place = (edge['a'], edge['b'])[end]
                if edge['oneway'] and end == 0 and away > 3 or said == ('backward', 'forward')[1 - end] and away > 3:
                    continue
                if away < 70 and place in real:
                    ends.append((away, end, place))
            if not ends:
                continue
            away, end, place = min(ends)
            if away < 3 and name == 'traffic_signals':
                lit.add(place)
            else:
                marked[index, end] = (name, away)
                if name == 'traffic_signals':
                    lit.add(place)


def report(edges):
    """Numbers to compare with the real network."""
    lanes = defaultdict(lambda: defaultdict(float))
    widths = defaultdict(list)
    for edge in edges:
        length = edge['line'].length / 1000
        lanes[edge['kind']][f"{edge['fore']}+{edge['back']}" if edge['back'] else str(edge['fore'])] += length
        widths[edge['kind']].append((edge['width'], length))
    for kind, list_ in widths.items():
        width, length = np.array(list_).T
        order = np.argsort(width)
        share = np.cumsum(length[order]) / length.sum()
        marks_ = [round(float(width[order][np.searchsorted(share, q)]), 1) for q in (0.1, 0.5, 0.9)]
        print(f'{kind:14s} {length.sum():6.0f} km, width {marks_}, lanes', {k: round(v, 1) for k, v in sorted(lanes[kind].items(), key=lambda item: -item[1])[:7]})


if __name__ == '__main__':
    if 'paint' in sys.argv:
        with open(os.path.join(CACHE, 'streets.pickle'), 'rb') as source:
            read_paint(**pickle.load(source))
    else:
        main()
