"""What hangs above streets and rails: the wires of trams and trains with their masts, gantries with signs over motorways, power lines."""
import math

import numpy as np
import shapely
from shapely import STRtree

from scenery import HOUSE, RAIL, ROAD, THING

# Metres from one mast to the next, how far away a mast may stand from the outermost track, and up to which gap tracks share their masts.
TRAM = (33, 2.4, 18, 7.5)
TRAIN = (62, 2.9, 9, 10.5)


def supports(lines, spacing, gap, noted):
    """Where wires are held: (middle, direction of the track, how far the outermost tracks lie to both sides). Tracks beside each other share it."""
    tree, found, cells = STRtree(lines), [], {}
    size = spacing * 0.62

    def taken(x, y):
        c, r = math.floor(x / size), math.floor(y / size)
        return any(math.dist((x, y), other) < size for i in (-1, 0, 1) for k in (-1, 0, 1) for other in cells.get((c + i, r + k), ()))

    def hold(line, s):
        p, q = line.interpolate(max(s - 0.5, 0)), line.interpolate(min(s + 0.5, line.length))
        d = math.dist(p.coords[0], q.coords[0])
        if d < 0.1:
            return
        fx, fy = (q.x - p.x) / d, (q.y - p.y) / d
        x, y = (p.x + q.x) / 2, (p.y + q.y) / 2
        across = shapely.LineString([(x + fy * 30, y - fx * 30), (x - fy * 30, y + fx * 30)])
        offsets = [0.0]
        for k in tree.query(across, predicate='intersects'):
            other = lines[k]
            for cut in shapely.get_parts(other.intersection(across)):
                at = other.project(cut.centroid)
                a, b = other.interpolate(max(at - 0.5, 0)), other.interpolate(min(at + 0.5, other.length))
                if abs((b.x - a.x) * fx + (b.y - a.y) * fy) > 0.9 * math.dist(a.coords[0], b.coords[0]):
                    offsets.append((cut.centroid.x - x) * -fy + (cut.centroid.y - y) * fx)
        offsets.sort()
        low = high = offsets.index(0.0)
        while low > 0 and offsets[low] - offsets[low - 1] < gap:
            low -= 1
        while high < len(offsets) - 1 and offsets[high + 1] - offsets[high] < gap:
            high += 1
        low, high = offsets[low], offsets[high]
        middle = (low + high) / 2
        cx, cy = x - fy * middle, y + fx * middle
        if taken(cx, cy):
            return
        cells.setdefault((math.floor(cx / size), math.floor(cy / size)), []).append((cx, cy))
        found.append((cx, cy, fx, fy, (high - low) / 2))

    # Masts that somebody mapped come first.
    for x, y in noted:
        k = tree.query_nearest(shapely.Point(x, y), max_distance=9, all_matches=False)
        if len(k):
            hold(lines[k[0]], lines[k[0]].project(shapely.Point(x, y)))
    for line in lines:
        count = max(round(line.length / spacing), 1)
        if line.length > spacing * 0.5:
            for k in range(count):
                hold(line, line.length * (k + 0.5) / count)
    return np.array(found).reshape(-1, 5)


def load(base, G):
    """Collects everything for the whole city, so that neighbouring packs agree."""
    points = {'mast': [], 'tower': [], 'pole': []}
    for _, x, y, tags in base['points']:
        if 'catenary_mast' in (tags.get('power'), tags.get('railway')):
            points['mast'].append((x, y))
        elif tags.get('power') in ('tower', 'pole'):
            points[tags['power']].append((x, y))
    power, gantries = [], []
    for _, _, coords, tags in base['lines']:
        if len(coords) < 2 or tags.get('location') == 'underground' or tags.get('tunnel') == 'yes':
            continue
        if tags.get('man_made') == 'gantry':
            gantries.append((shapely.LineString(coords), 'AQ' in tags.get('ref', '') or tags.get('gantry:type') in ('VMS', 'variable_message_sign')))
        elif tags.get('power') in ('line', 'minor_line'):
            volts = max((int(part) for part in tags.get('voltage', '').split(';') if part.isdigit()), default=0)
            cables = sum(int(part) for part in tags.get('cables', '').split(';') if part.isdigit()) or 3
            high = tags['power'] == 'line'
            power.append((shapely.LineString(coords), min(cables, 8), (3.6 if volts > 150000 else 2.3) if high else 0.8, high))
    G['gantries'], G['power'] = gantries, power
    G['gantries_tree'], G['power_tree'] = STRtree([line for line, _ in gantries]), STRtree([line for line, *_ in power])
    # Which way the line runs at every tower, so that its arms lie across.
    for name in ('tower', 'pole'):
        held = []
        for x, y in points[name]:
            k = G['power_tree'].query_nearest(shapely.Point(x, y), max_distance=1.5, all_matches=False) if power else []
            if len(k):
                line, cables, step, high = power[k[0]]
                at = line.project(shapely.Point(x, y))
                a, b = line.interpolate(max(at - 3, 0)), line.interpolate(min(at + 3, line.length))
                held.append((x, y, math.atan2(b.y - a.y, b.x - a.x), step * (cables / 2 + 0.6)))
        G[name + 's'] = np.array(held).reshape(-1, 4)
        G[name + 's_tree'] = STRtree(shapely.points(G[name + 's'][:, :2]))
    noted = points['mast']
    trams = [tram['line'] for tram in G['trams'] if tram['service'] != 'yard']
    trains = [rail['line'] for rail in G['rails'] if rail['wire'] and rail['service'] not in ('yard', 'spur')]
    for name, lines, rule in (('tram', trams, TRAM), ('train', trains, TRAIN)):
        G[name + '_masts'] = supports(np.array(lines, dtype=object), rule[0], rule[3], noted if lines else ())
        G[name + '_masts_tree'] = STRtree(shapely.points(G[name + '_masts'][:, :2]))
    print('wires held at', len(G['tram_masts']), 'places for trams,', len(G['train_masts']), 'for trains;', len(gantries), 'gantries,', len(G['towers']), 'pylons', flush=True)


def anchor(room, x, y, nx, ny, nearest, farthest):
    """The first place to one side of the tracks where a mast can stand or where a wall holds the wire: (distance, whether it is a mast)."""
    away = nearest
    while away <= farthest:
        px, py = x + nx * away, y + ny * away
        found = room.cells(0.5, 0.5, px, py, 0)
        if found is None:
            return None
        here = int(np.bitwise_or.reduce(found[0][found[1]]))
        if here & HOUSE:
            return away + 0.3, False
        if not here & (ROAD | RAIL | THING):
            return away, True
        away += 0.5
    return None


def hang(pack, G, room, signs):
    """Masts, wires across the tracks, gantries, pylons and poles of a pack. `signs` are the names of the painted symbols."""
    def mine(x, y):
        return pack.x <= x < pack.x + 2000 and pack.y <= y < pack.y + 2000
    for name, (_, nearest, farthest, _) in (('tram', TRAM), ('train', TRAIN)):
        for k in pack.near(G[name + '_masts_tree']):
            x, y, fx, fy, half = G[name + '_masts'][k]
            ends = []
            for side in (-1, 1):
                found = anchor(room, x, y, -fy * side, fx * side, half + nearest, half + farthest)
                if found is None:
                    ends.append((x - fy * side * (half + 0.4), y + fx * side * (half + 0.4), False))
                    continue
                away, is_mast = found
                px, py = x - fy * side * away, y + fx * side * away
                ends.append((px, py, is_mast))
            # One mast is enough for a single track, the nearer one.
            if half < 1 and ends[0][2] and ends[1][2]:
                far = max((0, 1), key=lambda i: math.dist(ends[i][:2], (x, y)))
                side = (-1, 1)[far]
                ends[far] = (x - fy * side * 0.4, y + fx * side * 0.4, False)
            for px, py, is_mast in ends:
                if is_mast and mine(px, py):
                    room.set('catenary_mast', px, py, math.atan2(fy, fx), THING)
            pack.stroke('span', shapely.LineString([ends[0][:2], ends[1][:2]]))
    edges = G['edges']
    for k in pack.near(G['gantries_tree']):
        line, is_light = G['gantries'][k]
        pack.stroke('beam', line)
        c = shapely.get_coordinates(line)
        for px, py in (c[0], c[-1]):
            if mine(px, py) and room.free(0.5, 0.5, px, py, 0, ROAD):
                room.set('catenary_mast', px, py, 0, THING)
        for index in pack.near_edges:
            edge = edges[index]
            if edge['rank'] < 5 or not edge['axis'].intersects(line):
                continue
            s = edge['line'].project(shapely.centroid(edge['axis'].intersection(line)))
            p, q = edge['line'].interpolate(max(s - 1, 0)), edge['line'].interpolate(min(s + 1, edge['line'].length))
            d = math.dist(p.coords[0], q.coords[0]) or 1
            fx, fy = (q.x - p.x) / d, (q.y - p.y) / d
            x, y = (p.x + q.x) / 2, (p.y + q.y) / 2
            for way, lanes, sign in ((0, edge['fore'], 1), (1, edge['back'], -1)):
                turns = edge['turns'][way]
                for n in range(lanes):
                    # Counted from the middle of the street to the right of those who drive there.
                    right = sign * edge['mid'] + (n + 0.5) * edge['lane']
                    mask = turns[n] if n < len(turns) else 2
                    name = 'over_light' if is_light else 'over_exit' if mask & 20 and not mask & 2 else 'over_both' if mask & 20 else 'over_ahead'
                    # Blue is for motorways, yellow for other roads.
                    if not is_light and edge['rank'] < 9 and not edge['kind'].startswith('motorway'):
                        name += '_yellow'
                    px, py = x - fy * sign * right, y + fx * sign * right
                    # On the side from which people come.
                    pack.symbols.append((signs.index(name), 1 if edge['level'] > 0 else 0, px - fx * sign * 0.7, py - fy * sign * 0.7, math.atan2(fy * sign, fx * sign)))
    for k in pack.near(G['power_tree']):
        line, cables, step, _ = G['power'][k]
        for n in range(cables):
            # Half of them to each side, with some room for the mast between them.
            place = n - (cables - 1) / 2
            away = place * step + math.copysign(step * 0.4, place) if place else 0
            pack.stroke('cable', line.offset_curve(away, join_style='mitre') if away else line)
    for name, prop, mark in (('towers', 'power_pylon', THING), ('poles', 'power_pole', THING)):
        for k in pack.near(G[name + '_tree']):
            x, y, angle, reach = G[name][k]
            nx, ny = -math.sin(angle), math.cos(angle)
            pack.stroke('beam' if name == 'towers' else 'span', shapely.LineString([(x - nx * reach, y - ny * reach), (x + nx * reach, y + ny * reach)]))
            if mine(x, y):
                room.set(prop, x, y, angle, mark)
