"""What is painted where streets meet and where people cross them, after marking.py has read the lines that run along the streets.

No line along a street runs through a crossing: it ends where drivers wait in front of it. So the crossings are read from the photos on their own (across.py), and the ground between their lines stays free of
everything else. Across the mouth of a side street a lane for bicycles goes on between two broken lines, red if the photo shows red there. Red asphalt ends in straight edges beside its lines and not where pixels
end, and red that lies beside the street without any cycle path near it is an awning.

`python3 junctions.py` reads <cache>/network.pickle and <cache>/markings.pickle and writes <cache>/junctions.pickle, whose parts take the place of those with the same names in bake.py."""
import math
import os
import pickle
import time
from collections import Counter

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
import shapely.ops
from shapely import STRtree

import across
import cycle
import rows
import streets
from area import CACHE

# Broken lines go on with their next whole stroke behind a crossing: strokes and gaps, metres.
PERIODS = {'centre': (3, 6), 'lane': (3, 6), 'motorway_lane': (6, 12), 'rural_lane': (4, 8), 'rural_centre': (4, 8), 'cycle_line': (1, 1), 'block_line': (3, 3), 'motorway_block': (6, 6), 'warn': (3, 1.5),
           'rural_warn': (4, 2), 'junction_line': (3, 3), 'guide': (1.5, 1.5)}
# Half the depth of the ground that belongs to stripes on which people cross.
STRIPES = 2.35
# What the lines of a crossing explain: strokes that lie in it or so close beside it.
CLOSE = 0.7
# Red paint on a lane: places every so many metres, how much of the width has to be red, holes that signs and cars leave, and pieces too short to be painted.
STEP, SHARE, HOLE, LEAST = 0.5, 0.4, 4.0, 2.0
# Whatever is red and shorter than this may be a car.
CAR = 7.0
# From this share of its length on a whole lane is red, and the mouth of a street.
WHOLE, MOUTH = 0.55, 0.35


def cut(style, line, holes):
    """What is left of a painted line outside of some ground: [(style, line)]. Broken lines go on with a whole stroke."""
    rest = [part for part in shapely.get_parts(line.difference(holes)) if part.geom_type == 'LineString' and part.length > 0.3]
    if style not in PERIODS:
        return [(style, part) for part in rest]
    stroke, gap = PERIODS[style]
    start, result = shapely.Point(line.coords[0]), []
    for part in rest:
        if part.distance(start) > 0.05:
            at = line.project(shapely.Point(part.coords[0]))
            more = -at % (stroke + gap)
            # Most of a stroke may be left of the one that the crossing cuts.
            more = 0 if stroke + gap - more < 0.4 * stroke else more
            if part.length - more < 0.5:
                continue
            part = shapely.ops.substring(part, more, part.length) if more else part
        result.append((style, part))
    return result


def lane_of(edge, side):
    """The lane for bicycles on one side of a street: (number of its line among those that the rules want, offset of this line, that of its other border), or nothing."""
    wide = edge['bikes'][side][0]
    if wide <= 0.8:
        return None
    for number, (_, what, at, _) in enumerate(streets.wanted(edge)):
        if what == 'cycle' and (at > edge['mid']) == (side == 1):
            return number, at, at + wide * (1 if side else -1)
    return None


def course(known, number, at):
    """How far to the right of the street the line of a lane was seen, as a function of the way."""
    spans = [span for span in known.get(number, []) if span[2] in ('seen', 'course') and span[3] is not None]
    return streets.led(spans, at) if spans else at


class Both:
    """An offset beside another one."""

    def __init__(self, place, by):
        self.place, self.by, self.cuts = place, by, getattr(place, 'cuts', [])

    def __call__(self, s):
        return (self.place(s) if callable(self.place) else np.full(np.shape(s), float(self.place))) + self.by


def strip(edge, one, other, start, stop):
    """The ground between two offsets, whichever lies further to the left."""
    middle = np.array((start + stop) / 2)
    value = lambda place: float(place(middle[None])[0]) if callable(place) else float(place)
    low, high = (one, other) if value(one) < value(other) else (other, one)
    return streets.ribbon(edge['line'], low, high, start, stop)


def runs(there, step):
    """From where to where something is, without short holes and short pieces."""
    found = []
    for k in np.flatnonzero(there):
        if found and (k - found[-1][1]) * step <= HOLE:
            found[-1][1] = k
        else:
            found.append([k, k])
    return [(a * step, (b + 1) * step) for a, b in found if (b + 1 - a) * step >= LEAST]


def side_arms(net, index, end, side):
    """The streets that lead off on one side of a street at one of its ends, if it goes on there itself: [(street, angle)]."""
    edges, edge = net['edges'], net['edges'][index]
    on = net['next'].get((index, end))
    if on is None:
        return []
    ahead = rows.heading(edge['line'], end) + math.pi
    result = []
    for other, at in net['arms'][edge['b' if end else 'a']]:
        arm = edges[other]
        if other in (index, on[0]) or arm['level'] != edge['level'] or arm['rank'] < 1:
            continue
        turn = math.remainder(rows.heading(arm['line'], at) - ahead, math.tau)
        # Seen from the street towards its end, but its sides belong to the direction of its line.
        if (turn > 0) == ((side == 1) == (end == 1)) and 0.35 < abs(turn) < math.pi - 0.35:
            result.append((other, abs(turn)))
    return result


def junctions(network, marks):
    edges, net = network['edges'], rows.net(network)
    found = across.read(net)
    verdicts, zones, lines, waits, stops = dict(marks['crossings']), [], [], [], {}
    tally = Counter()
    for (index, s), (what, broken, thick) in found.items():
        tally[what] += 1
        verdicts[index, s] = 'bare' if what == 'bare' else 'seen'
        if not broken:
            continue
        zones.append(across.ground(broken, thick))
        lines += [('furt', shapely.LineString(line)) for line in broken]
        edge = edges[index]
        for way, line, at in thick:
            waits.append(shapely.LineString(line))
            end = 1 if way == 0 else 0
            rest = edge['line'].length - at if end else at
            # Drivers wait there in front of the junction, in front of the first crossing if there are two.
            if edge['control'][end] in (1, 2, 4) and 0.3 < rest < 32 and rest > stops.get((index, end), 0) and not (stops.get((index, end), 99) + 9 < rest):
                stops[index, end] = rest
    lines += [('stop', line) for line in waits]
    print('crossings between broken lines', dict(tally), len(zones), 'to paint,', len(waits), 'thick lines,', len(stops), 'ends of streets where drivers wait at them', flush=True)

    # The ground of zebra crossings, as wide as their street.
    for k, edge in enumerate(edges):
        if edge['level'] == 0 and edge['rank'] >= 1:
            for s, sort, paint, *_ in edge['crossings']:
                if verdicts.get((k, round(float(s), 1))) == 'striped' or 'zebra' in paint or sort == 'zebra':
                    zones.append(streets.ribbon(edge['line'], edge['off'] - edge['half'], edge['off'] + edge['half'], max(s - STRIPES, 0), min(s + STRIPES, edge['line'].length)))
    for index, s in marks['zebras']:
        edge = edges[index]
        zones.append(streets.ribbon(edge['line'], edge['off'] - edge['half'], edge['off'] + edge['half'], max(s - STRIPES, 0), min(s + STRIPES, edge['line'].length)))
    zones = [zone for zone in zones if not zone.is_empty and zone.area > 1]
    zone_tree = STRtree(zones)

    red = cycle.Paint(marks['red'])
    if red.tree is not None:
        shapely.prepare(red.shapes)
    mouths, crossed, painted, gone = [], [], [], []
    for index, edge in enumerate(edges):
        if edge['level'] != 0 or edge['rank'] < 2 or edge['tunnel']:
            continue
        length = edge['line'].length
        for side in (0, 1):
            lane = lane_of(edge, side)
            if lane is None:
                continue
            number, at, outer = lane
            place = course(marks['lines'].get(index, ({}, []))[0], number, at)
            sign, wide = (1 if side else -1), abs(outer - at)
            # Where side streets lead off.
            opens = []
            for end in (0, 1):
                arms = side_arms(net, index, end, side)
                if not arms:
                    continue
                reach = max((edges[other]['half'] + 2.0) / math.sin(max(angle, 0.5)) for other, angle in arms)
                away = [zones[k] for k in zone_tree.query(strip(edge, place, outer, *((0, min(reach + 8, length)) if end == 0 else (max(length - reach - 8, 0), length))), predicate='intersects')]
                if away:
                    # Up to the crossing on foot beside it.
                    axis = shapely.get_parts(shapely.union_all(away).intersection(edge['axis']))
                    ends = [edge['line'].project(shapely.Point(c)) for part in axis if part.geom_type == 'LineString' and not part.is_empty for c in (part.coords[0], part.coords[-1])]
                    near = [s if end == 0 else length - s for s in ends]
                    if near and min(near) > 1.5:
                        reach = min(near)
                reach = min(reach, length)
                opens.append((0.0, reach) if end == 0 else (length - reach, length))
            if len(opens) == 2 and opens[0][1] > opens[1][0]:
                opens = [(0.0, length)]
            # Red from the line to the other border.
            s = np.arange(STEP / 2, length, STEP)
            if red.tree is not None and len(s):
                points, right, _ = streets.frame(edge['line'], s)
                here = place(s) if callable(place) else np.full(len(s), float(place))
                across_ = here[:, None] + sign * wide * np.array((0.15, 0.32, 0.5, 0.68, 0.85))[None]
                all_ = (points[:, None] + right[:, None] * across_[..., None]).reshape(-1, 2)
                hit = np.zeros(len(all_), dtype=bool)
                hit[red.tree.query(shapely.points(all_), predicate='intersects')[0]] = True
                share = hit.reshape(-1, 5).mean(axis=1) >= SHARE
                parts = [(0.0, length)] if share.mean() >= WHOLE else [(a, min(b, length)) for a, b in runs(share, STEP)]
                for low, high in opens:
                    inside = (s >= low) & (s <= high)
                    if inside.any() and share[inside].mean() >= MOUTH:
                        parts.append((low, high))
                shapes = [strip(edge, Both(place, sign * 0.1), Both(place, sign * wide), a, b) for a, b in parts]
                painted += [shape for shape in shapes if not shape.is_empty]
                gone.append(strip(edge, Both(place, -sign * 0.9), Both(place, sign * (wide + 0.9)), 0.0, length))
            for low, high in opens:
                if high - low < 1.5:
                    continue
                mouths.append(strip(edge, Both(place, -sign * 0.5), Both(place, sign * 0.5), low, high))
                for by in (0.0, sign * wide):
                    line = streets.beside(edge['line'], Both(place, by), low, high)
                    if line is not None:
                        crossed.append(('cycle_furt', line))
    mouth_tree = STRtree(mouths)
    print(len(mouths), 'mouths of streets that lanes for bicycles cross,', len(painted), 'red pieces of lanes', flush=True)

    # Lines along the streets.
    kept, short = [], Counter()
    for style, level, points in marks['rows']:
        if len(points) < 2:
            continue
        line = shapely.LineString(np.asarray(points, float))
        if level != 0:
            kept.append((style, level, points))
            continue
        holes = [zones[k] for k in zone_tree.query(line, predicate='intersects')]
        if style in ('cycle_solid', 'cycle_line'):
            holes += [mouths[k] for k in mouth_tree.query(line, predicate='intersects')]
        if not holes:
            kept.append((style, level, points))
            continue
        for name, part in cut(style, line, shapely.union_all(holes)):
            kept.append((name, level, shapely.get_coordinates(part).astype(np.float32)))
            short[name] -= part.length
        short[style] += line.length
    print('km of lines that ended up in crossings', {name: round(value / 1000, 2) for name, value in short.most_common() if value > 50}, flush=True)

    # Single strokes that the crossings and the lanes explain.
    free, taken = [], shapely.STRtree([zone.buffer(CLOSE) for zone in zones])
    lost = Counter()
    for style, points in marks['free']:
        line = shapely.LineString(np.asarray(points, float))
        middle = line.interpolate(0.5, normalized=True)
        if any(taken.geometries[k].intersection(line).length > 0.6 * line.length for k in taken.query(middle, predicate='intersects')) or len(mouth_tree.query(middle, predicate='dwithin', distance=0.4)) and style != 'bar':
            lost[style] += 1
            continue
        holes = [zones[k] for k in zone_tree.query(line, predicate='intersects')] if style != 'furt' else []
        free += [(name, shapely.get_coordinates(part).astype(np.float32)) for name, part in (cut(style, line, shapely.union_all(holes)) if holes else [(style, line)])]
    print('single strokes that crossings explain', dict(lost), flush=True)
    for style, line in crossed:
        holes = [zones[k] for k in zone_tree.query(line, predicate='intersects')]
        lines += [(style, part) for part in (shapely.get_parts(line.difference(shapely.union_all(holes))) if holes else [line]) if part.geom_type == 'LineString' and part.length > 0.8]
    free += [(style, shapely.get_coordinates(line).astype(np.float32)) for style, line in lines]

    shapes = coloured(network, marks['red'], painted, gone)
    print('red', round(sum(shape.area for shape in marks['red'])), 'm2 before,', round(sum(shape.area for shape in shapes)), 'now', flush=True)
    return dict(rows=kept, free=free, crossings=verdicts, red=shapes, zones=zones, stops=stops)


def coloured(network, raw, painted, gone):
    """Red asphalt: that of lanes with straight edges, and the rest as the photo shows it where bicycles may be."""
    ground = [edge['axis'].buffer(edge['half'], quad_segs=3) for edge in network['edges'] if edge['level'] == 0 and edge['rank'] >= 1]
    street_tree, lane_tree = STRtree(ground), STRtree(gone) if gone else None
    ways = [path['line'] for path in network['paths'] if path['kind'] == 'cycleway' or path['shared'] or path['sub'] == 'cycle_crossing'] + [line for _, line in cycle.facilities()]
    way_tree = STRtree(ways)
    result = list(painted)
    for shape in raw:
        near = lane_tree.query(shape, predicate='intersects') if lane_tree else []
        rest = shape.difference(shapely.union_all([gone[k] for k in near])) if len(near) else shape
        for part in shapely.get_parts(rest):
            if part.geom_type != 'Polygon' or part.area < 3 or len(near) and part.buffer(-0.4).is_empty:
                continue
            under = street_tree.query(part, predicate='intersects')
            on = part.intersection(shapely.union_all([ground[k] for k in under])).area / part.area if len(under) else 0.0
            # Beside the streets only along a path for bicycles, and on them no red cars.
            if (on < 0.5 or cycle.direction(part)[1] < CAR) and not len(way_tree.query(part, predicate='dwithin', distance=1.5)):
                continue
            result.append(part)
    return result


def main():
    started = time.time()
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        network = pickle.load(file)
    with open(os.path.join(CACHE, 'markings.pickle'), 'rb') as file:
        marks = pickle.load(file)
    result = junctions(network, marks)
    with open(os.path.join(CACHE, 'junctions.pickle'), 'wb') as file:
        pickle.dump(result, file)
    print(round(time.time() - started), 's', flush=True)


if __name__ == '__main__':
    main()
