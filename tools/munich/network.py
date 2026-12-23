"""Turns road and rail segments into edges between nodes, with widths, levels and the rules at their ends. Writes network.pickle."""
import json
import math
import os
import pickle
from collections import defaultdict

import numpy as np
import pyarrow.parquet as pq
import shapely
from shapely import STRtree
from shapely.ops import substring

from area import BOTTOM, CACHE, LEFT, RIGHT, TOP, flat

# Rank decides who has right of way. Widths in metres.
#            rank lane  one two  extra pave speed surface
KINDS = {
    'motorway':      (9, 3.75, 2, 2, 4.0, 0.0, 130, 'asphalt'),
    'motorway_link': (8, 4.50, 1, 1, 2.0, 0.0, 70, 'asphalt'),
    'trunk':         (7, 3.25, 2, 2, 1.0, 0.0, 60, 'asphalt'),
    'primary':       (6, 3.25, 2, 1, 1.0, 3.0, 50, 'asphalt'),
    'secondary':     (5, 3.25, 2, 1, 1.0, 3.0, 50, 'asphalt'),
    'tertiary':      (4, 3.25, 1, 1, 0.6, 2.5, 50, 'asphalt'),
    'unclassified':  (3, 2.90, 1, 1, 0.2, 1.8, 50, 'asphalt'),
    'residential':   (2, 2.75, 1, 1, 0.0, 2.2, 30, 'asphalt'),
    'living_street': (1, 2.60, 1, 1, 0.0, 0.0, 10, 'setts'),
    'service':       (0, 1.90, 1, 1, 0.0, 0.0, 20, 'asphalt'),
    'driveway':      (0, 1.50, 1, 1, 0.0, 0.0, 10, 'asphalt'),
    'parking_aisle': (0, 2.75, 1, 1, 0.0, 0.0, 10, 'asphalt'),
    'pedestrian':    (0, 3.50, 1, 1, 0.0, 0.0, 10, 'paving'),
    'track':         (0, 1.40, 1, 1, 0.0, 0.0, 30, 'dirt'),
}
NAMES = list(KINDS)
SURFACE = {'paving_stones': 'setts', 'gravel': 'gravel', 'dirt': 'dirt', 'unpaved': 'gravel'}
LONGEST = 400
# Tunnels of small roads that are longer lead into garages below the ground.
PASSAGE = 45


def ruled(rules, key, at, default=None):
    for rule in rules or ():
        span = rule['between']
        if span is None or span[0] <= at <= span[1]:
            return rule[key]
    return default


def borders(rules):
    return [end for rule in rules or () if rule['between'] for end in rule['between']]


def flags_at(rules, at):
    found = set()
    for rule in rules or ():
        if rule['between'] is None or rule['between'][0] <= at <= rule['between'][1]:
            found.update(rule['values'])
    return found


def is_oneway(rules, heading='backward'):
    for rule in rules or ():
        when = rule['when'] or {}
        if rule['access_type'] == 'denied' and when.get('heading') == heading and not when.get('mode') and not when.get('during'):
            return True
    return False


def read():
    rows = pq.read_table(os.path.join(CACHE, 'segment.parquet')).to_pylist()
    lines = shapely.from_wkb([row.pop('geometry') for row in rows])
    lines = shapely.transform(lines, flat)
    return rows, lines


def level_of(row, at, flags):
    level = ruled(row['level_rules'], 'value', at, 0) or 0
    if 'is_tunnel' in flags:
        return -1, True
    if 'is_bridge' in flags:
        return max(level, 1), False
    return level, False


def kind_of(row):
    kind = row['class']
    if kind == 'service' and row['subclass'] in ('driveway', 'parking_aisle'):
        return row['subclass']
    if row['subclass'] == 'link' and kind == 'motorway':
        return 'motorway_link'
    return kind


def main():
    rows, lines = read()
    box = shapely.box(LEFT - 300, TOP - 300, RIGHT + 300, BOTTOM + 300)
    near = shapely.intersects(lines, box)
    degree = defaultdict(int)
    drive = []
    for index, (row, line) in enumerate(zip(rows, lines)):
        if not near[index] or row['subtype'] != 'road':
            continue
        kind = kind_of(row)
        if kind not in KINDS:
            continue
        flags = flags_at(row['road_flags'], 0.5)
        if 'is_indoor' in flags or 'is_under_construction' in flags:
            continue
        level, tunnel = level_of(row, 0.5, flags)
        if KINDS[kind][0] == 0 and (level < 0 and (not tunnel or line.length > PASSAGE)) and row['road_flags']:
            continue
        drive.append((row, line, kind))
        for connector in row['connectors']:
            degree[connector['connector_id']] += 1 if connector['at'] in (0.0, 1.0) else 2

    nodes, places = {}, []

    def node(key, point):
        if key not in nodes:
            nodes[key] = len(places)
            places.append((point.x, point.y))
        return nodes[key]

    edges = []

    def add(line, a, b, row, kind, level, tunnel, at):
        rank, lane, one, two, extra, pave, speed, surface = KINDS[kind]
        oneway = is_oneway(row['access_restrictions']) or kind in ('motorway', 'motorway_link')
        turned = is_oneway(row['access_restrictions'], 'forward')
        if turned and not is_oneway(row['access_restrictions']):
            line, a, b, oneway = shapely.reverse(line), b, a, True
        refs = {route['ref'] for route in row['routes'] or () if route['ref']}
        lanes = one if oneway else two
        if kind == 'motorway' and refs & {'A 99', 'A 9'}:
            lanes = 3
        if row['subclass'] == 'link' and kind != 'motorway_link':
            lanes = 1
        if kind == 'trunk' and not oneway:
            lanes = 1 if level == 0 and rank < 7 else 2
        width = lane * lanes * (1 if oneway else 2) + extra
        if kind in ('service', 'driveway') and oneway:
            width = 3.2
        elif kind == 'residential' and oneway:
            width = 4.0
        elif kind == 'pedestrian':
            width = 6.0
        known = ruled(row['width_rules'], 'value', at)
        if known and rank < 7 and 0.6 * width < known < 2.2 * width:
            width = known
        limit = ruled(row['speed_limits'], 'max_speed', at)
        said = ruled(row['road_surface'], 'value', at)
        if rank < 4 and said in SURFACE:
            surface = SURFACE[said]
        edges.append(dict(line=line, a=a, b=b, kind=kind, rank=rank, oneway=oneway, lanes=lanes, lane=lane, width=width, pave=pave, level=level, tunnel=tunnel,
                          surface=surface, speed=limit['value'] if limit and limit['value'] else speed, link=row['subclass'] == 'link'))

    for number, (row, line, kind) in enumerate(drive):
        ends = {connector['at']: connector['connector_id'] for connector in row['connectors']}
        cuts = {at for at, key in ends.items() if degree[key] > 2 or at in (0.0, 1.0)} | {0.0, 1.0}
        cuts.update(at for rules in (row['level_rules'], row['road_flags'], row['road_surface']) for at in borders(rules))
        cuts = sorted(cuts)
        # Borders of rules and junctions often lie side by side.
        steps = [cuts[0]]
        for cut in cuts[1:]:
            if (cut - steps[-1]) * line.length < 0.3:
                if cut in ends and steps[-1] not in ends:
                    steps[-1] = cut
                continue
            steps.append(cut)
        if len(steps) < 2:
            continue
        steps[-1] = 1.0
        for start, end in zip(steps, steps[1:]):
            middle = (start + end) / 2
            level, tunnel = level_of(row, middle, flags_at(row['road_flags'], middle))
            piece = substring(line, start, end, normalized=True)
            if piece.length < 0.2:
                continue
            count = max(math.ceil(piece.length / LONGEST), 1)
            for k in range(count):
                part = substring(piece, k / count, (k + 1) / count, normalized=True) if count > 1 else piece
                names = [ends.get(at, (number, round(at, 6))) for at in (start, end)]
                keys = [names[0] if k == 0 else (number, start, k), names[1] if k == count - 1 else (number, start, k + 1)]
                coords = shapely.get_coordinates(part)
                a, b = node(keys[0], shapely.Point(coords[0])), node(keys[1], shapely.Point(coords[-1]))
                add(part, a, b, row, kind, level, tunnel, middle)

    # Roads in a cutting are on the ground like everything else, except where something really passes above.
    rails, trams = [], []
    paths = []
    for index, (row, line) in enumerate(zip(rows, lines)):
        if not near[index]:
            continue
        cuts = sorted({0.0, 1.0, *borders(row['level_rules']), *borders(row['road_flags']), *borders(row['rail_flags'])})
        rail = row['subtype'] == 'rail'
        if rail and row['class'] not in ('standard_gauge', 'tram', 'narrow_gauge', 'unknown', 'subway', 'light_rail'):
            continue
        if not rail and row['class'] not in ('footway', 'path', 'steps', 'cycleway', 'bridleway'):
            continue
        for start, end in zip(cuts, cuts[1:]):
            middle = (start + end) / 2
            flags = flags_at(row['rail_flags'] if rail else row['road_flags'], middle)
            level, tunnel = level_of(row, middle, flags)
            if tunnel or 'is_indoor' in flags or 'is_abandoned' in flags or 'is_under_construction' in flags or (level < 0 and rail):
                continue
            piece = substring(line, start, end, normalized=True)
            if piece.length < 0.5:
                continue
            if rail:
                names = [next((c['connector_id'] for c in row['connectors'] if abs(c['at'] - at) < 1e-6), None) for at in (start, end)]
                inner = [(c['connector_id'], c['at']) for c in row['connectors'] if start < c['at'] < end]
                if row['class'] == 'tram':
                    trams.append(dict(line=piece, level=max(level, 0), ends=names, inner=inner, span=(start, end), whole=line, oneway=is_oneway(row['access_restrictions'])))
                elif row['class'] != 'unknown' or 'is_disused' not in flags:
                    rails.append(dict(line=piece, level=max(level, 0)))
            else:
                known = ruled(row['width_rules'], 'value', middle)
                said = ruled(row['road_surface'], 'value', middle, '')
                paths.append(dict(line=piece, kind=row['class'], sub=row['subclass'] or '', level=1 if level > 0 else 0, width=known, surface=said))

    ground = [rail['line'] for rail in rails if rail['level'] == 0] + [edge['line'] for edge in edges if edge['level'] == 0 and edge['rank'] >= 1]
    owner = [None] * sum(rail['level'] == 0 for rail in rails) + [edge for edge in edges if edge['level'] == 0 and edge['rank'] >= 1]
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
            half = 2.5 if other is None else other['width'] / 2 + 1.5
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
                places.append(shapely.get_coordinates(part)[-1])
            result.append({**edge, 'line': part, 'a': first, 'b': last, 'level': level, 'tunnel': level < 0})
            first = last
    edges = [edge for edge in result if edge['a'] != edge['b'] or edge['line'].length > 15]
    print(len(edges), 'edges', len(places), 'nodes', round(sum(edge['line'].length for edge in edges) / 1000), 'km;', len(rails), 'rails', len(trams), 'trams', len(paths), 'paths')

    for edge in edges:
        edge['line'] = shapely.simplify(edge['line'], 0.12)
        edge['level'] = max(min(edge['level'], 1), -1)
    fit(edges)
    rules(edges, places)
    with open(os.path.join(CACHE, 'network.pickle'), 'wb') as file:
        pickle.dump(dict(edges=edges, nodes=np.array(places), rails=rails, trams=trams, paths=paths), file)


def fit(edges):
    """No street is wider than the room between the houses. What is left beside the lanes goes to parked cars and pavements."""
    rows = pq.read_table(os.path.join(CACHE, 'building.parquet'), columns=['geometry', 'class', 'is_underground'])
    houses = shapely.transform(shapely.from_wkb(rows['geometry'].to_numpy(zero_copy_only=False)), flat)
    keep = np.array([kind not in ('roof', 'carport') and not deep for kind, deep in zip(rows['class'].to_pylist(), rows['is_underground'].to_pylist())])
    tree = STRtree(houses[keep])
    lines = np.array([edge['line'] for edge in edges], dtype=object)
    (index, _), distance = tree.query_nearest(lines, max_distance=14, return_distance=True, all_matches=False)
    room = np.full(len(edges), 14.0)
    room[index] = distance
    for edge, free in zip(edges, room):
        half = edge['width'] / 2
        edge['parking'] = 0
        if edge['level'] == 0 and free > 1.5:
            if half > free - 0.4:
                half = max(free - 0.4, 1.4)
            elif edge['kind'] in ('residential', 'tertiary', 'living_street') and not edge['link']:
                spare = free - half - 1.4
                edge['parking'] = 2 if spare > 2.1 else 0
                half += 2.0 if edge['parking'] else 0
        edge['half'] = half
        edge['pave'] = min(edge['pave'], max(free - half, 0)) if edge['level'] == 0 else min(edge['pave'], 1.5)
        edge['room'] = float(free)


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


def rules(edges, places):
    """Right of way, traffic lights and where to stop, for both ends of every edge."""
    count = len(places)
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
    real = {key: list_ for key, list_ in arms.items() if len(list_) > 2}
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

    rows = pq.read_table(os.path.join(CACHE, 'infrastructure.parquet'), columns=['geometry', 'class']).to_pylist()
    points = {name: [] for name in ('traffic_signals', 'give_way', 'stop')}
    for row in rows:
        if row['class'] in points:
            points[row['class']].append(row['geometry'])
    points = {name: shapely.transform(shapely.from_wkb(list_), flat) if list_ else np.array([]) for name, list_ in points.items()}
    drive = [index for index, edge in enumerate(edges) if edge['rank'] > 0]
    tree = STRtree([edges[index]['line'] for index in drive])
    lit = set()
    marked = {}
    for name, list_ in points.items():
        if len(list_) == 0:
            continue
        found, hits = tree.query(list_, predicate='dwithin', distance=0.8)
        for f, h in zip(found, hits):
            index = drive[h]
            edge = edges[index]
            s = edge['line'].project(list_[f])
            length = edge['line'].length
            ends = []
            for end, away in ((0, s), (1, length - s)):
                place = (edge['a'], edge['b'])[end]
                if edge['oneway'] and end == 0 and away > 3:
                    continue
                if away < 60 and place in real:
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
    nodes_of = defaultdict(set)
    for key, name in group.items():
        nodes_of[name].add(key)
    # Whatever connects two nodes of such a junction lies inside it.
    spots = np.array(places)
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
        for (index, end), rank in zip(list_, ranks):
            edge = edges[index]
            other = edge['b'] if end == 0 else edge['a']
            mark = marked.get((index, end))
            edge['stop'][end] = edge['clear'][end] + 0.5
            incoming = not (edge['oneway'] and end == 0)
            if key in group and rank > 0:
                inner = other in group and group[other] == group[key] and edge['line'].length < 45
                edge['group'][end] = group[key]
                turn = abs(math.remainder(edge['heads'][end] - axis[group[key]][1], math.pi))
                edge['phase'][end] = 0 if turn < math.pi / 4 else 1
                if inner:
                    edge['control'][end] = 6
                elif incoming:
                    edge['control'][end] = 1
                    edge['stop'][end] = max(mark[1] if mark and mark[0] == 'traffic_signals' else 0, edge['clear'][end] + 4.5)
            elif not incoming:
                continue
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
    tally = defaultdict(int)
    for edge in edges:
        for control in edge['control']:
            tally[control] += 1
    print('controls', dict(tally), 'light groups', len(set(group.values())), 'real nodes', len(real))


if __name__ == '__main__':
    main()
