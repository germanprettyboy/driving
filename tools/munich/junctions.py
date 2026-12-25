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
from multiprocessing import Pool

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
import shapely.ops
from shapely import STRtree

import across
import cycle
import rows
import sharp
import streets
import survey
from area import CACHE, CITY

# Broken lines go on with their next whole stroke behind a crossing: strokes and gaps, metres.
PERIODS = {'centre': (3, 6), 'lane': (3, 6), 'motorway_lane': (6, 12), 'rural_lane': (4, 8), 'rural_centre': (4, 8), 'cycle_line': (1, 1), 'block_line': (3, 3), 'motorway_block': (6, 6), 'warn': (3, 1.5),
           'rural_warn': (4, 2), 'junction_line': (3, 3), 'guide': (1.5, 1.5)}
# Half the depth of the ground that belongs to stripes on which people cross.
STRIPES = 2.35
# What the lines of a crossing explain: strokes that lie in it or so close beside it.
CLOSE = 0.7
# Red paint on a lane: places every so many metres, how much of the width has to be red, holes that signs and cars leave, and pieces too short to be painted.
STEP, SHARE, HOLE, LEAST, FULL = 0.5, 0.4, 4.0, 2.0, 0.6
# Whatever is red and shorter than this may be a car.
CAR = 7.0
# The usual colour of streets on the photos, and what tells red paint from bricks and earth once these are grey: more red than green and hardly more green than blue. Tried on 24 places judged by eye.
ASPHALT = {'heidelberg': [(159, 156, 152)], 'munich': [(188, 187, 172), (133, 132, 128)]}
PAINT = 0.17, 0.036
# From here on a line beside red asphalt is thought to be seen, and longer strips than this are lanes along a street that the map does not know.
WHITE, CROSSING = 0.05, 40.0
# Narrower and broader than this no strip for bicycles is painted.
THIN, BROAD = 1.0, 3.4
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


def colours(points, source):
    """Red, green and blue of a photo at places in metres, not a number where there is none."""
    cells, result = np.floor(survey.to_grid(points) / sharp.CELL).astype(int), np.full((len(points), 3), np.nan)
    for cell in {tuple(one) for one in cells.tolist()}:
        picture = sharp.colours(cell, source)
        if picture is not None:
            mine = (cells == cell).all(axis=1)
            column, row = np.clip(np.round(sharp.pixels(points[mine], cell)).astype(int), 0, len(picture) - 1).T
            result[mine] = np.asarray(picture)[row, column, :3]
    return result


def hues(shape):
    """How much more red than green and how much more green than blue there is in a piece of ground, in parts of its brightness, on every photo."""
    inner = shape.buffer(-0.35)
    inner = shape if inner.is_empty else inner
    x0, y0, x1, y1 = inner.bounds
    x, y = np.meshgrid(np.arange(x0, x1 + 0.25, 0.25), np.arange(y0, y1 + 0.25, 0.25))
    points = np.column_stack((x.ravel(), y.ravel()))
    points = points[shapely.contains_xy(inner, points[:, 0], points[:, 1])]
    found = []
    for source, plain in enumerate(ASPHALT[CITY]):
        seen = colours(points, source) if len(points) else np.zeros((0, 3))
        seen = seen[np.isfinite(seen).all(axis=1)]
        if len(seen) > 4:
            red, green, blue = np.median(seen, axis=0) / plain * np.mean(plain)
            light = (red + green + blue) / 3
            found.append(((red - green) / light, (green - blue) / light))
    return found


def is_paint(shape):
    """Whether red ground is painted asphalt: bricks and earth are rather brown, with more green than blue."""
    return any(more >= PAINT[0] and brown <= PAINT[1] for more, brown in hues(shape))


def shining(line):
    """How much brighter a line is than the ground on both sides of it, in parts of that, on the photo that shows it best."""
    s = np.arange(0.1, line.length, 0.2)
    if len(s) < 5:
        return 0.0
    points, right, _ = streets.frame(line, s)
    best = 0.0
    for source in range(len(sharp.SOURCES)):
        light = [np.nanmean(colours(points + right * by, source)) if len(points) else np.nan for by in (-0.8, -0.65, -0.1, 0.1, 0.65, 0.8)]
        if np.isfinite(light).all():
            best = max(best, (light[2] + light[3]) / 2 / (sum(light[:2] + light[4:]) / 4) - 1)
    return best


class Strip:
    """A piece of red asphalt as somebody painted it: with straight borders and the same width all along."""

    def __init__(self, shape, axis):
        """`axis` is a line that runs the same way."""
        self.low = self.high = None
        ends = shapely.line_locate_point(axis, shapely.points(shapely.get_coordinates(shape)))
        start, stop = float(ends.min()), float(ends.max())
        if stop - start < 3:
            return
        s = np.arange(start + 0.25, stop, 0.5)
        points, right, _ = streets.frame(axis, s)
        aside = np.arange(-60, 61) * 0.1
        places = points[:, None] + right[:, None] * aside[None, :, None]
        there = shapely.contains_xy(shape, places[..., 0], places[..., 1])
        some = there.any(axis=1)
        if some.mean() < 0.7:
            return
        left, other = aside[there.argmax(axis=1)], aside[there.shape[1] - 1 - there[:, ::-1].argmax(axis=1)]
        wide = float(np.median((other - left)[some])) + 0.1
        if not THIN < wide < BROAD:
            return
        # Dents and bumps do not count, bends do.
        middle = ((left + other) / 2)[some]
        knots = np.linspace(start, stop, max(round((stop - start) / 9), 1) + 1)
        fit = np.array([[max(0.0, 1 - abs(at - knot) / (knots[1] - knots[0])) for knot in knots] for at in s[some]])
        weight = np.ones(len(middle))
        for _ in range(4):
            course_, *_ = np.linalg.lstsq(fit * weight[:, None], middle * weight, rcond=None)
            weight = 1 / np.maximum(np.abs(middle - fit @ course_), 0.1)
        wide = min(max(wide, 1.5), 3.0)
        self.shape = streets.ribbon(axis, streets.Course(knots, course_ - wide / 2), streets.Course(knots, course_ + wide / 2), start, stop)
        self.low, self.high = (streets.beside(axis, streets.Course(knots, course_ + by), start, stop) for by in (-wide / 2, wide / 2))


def straightened(shape, near):
    """A piece of red asphalt as a strip, or nothing if it is none. `near` are lines that may run the same way: streets and paths."""
    run, length, wide = cycle.direction(shape)
    if length < 1.6 * wide or length < 3.5:
        return None
    options = []
    if wide < 1.5 * shape.area / length + 0.5:
        middle = shapely.get_coordinates(shapely.minimum_rotated_rectangle(shape).centroid)[0]
        options.append(shapely.LineString((middle - run * (length / 2 + 0.5), middle + run * (length / 2 + 0.5))))
    options += near
    best = None
    for axis in options:
        strip_ = Strip(shape, axis)
        if strip_.low is None or strip_.high is None or strip_.shape.is_empty:
            continue
        off = strip_.shape.symmetric_difference(shape).area / shape.area
        if off < 0.6 and (best is None or off < best[0]):
            best = off, strip_
    return best and best[1]


def junctions(network, marks):
    edges, net = network['edges'], rows.net(network)
    found = across.read(net, marks['crossings'])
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

    with Pool(int(os.environ.get('WORKERS', 4))) as pool:
        paint = pool.map(is_paint, marks['red'], chunksize=16)
    real = [shape for shape, good in zip(marks['red'], paint) if good]
    print('red ground', len(marks['red']), 'pieces,', len(real), 'of them paint', flush=True)
    red = cycle.Paint(real)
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
                # Short streets inside of a junction belong to nobody's way.
                arms = side_arms(net, index, end, side) if 6 not in edge['control'] else []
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
                # Red that lies half beside the lane is something else, which the map does not know well.
                parts = [(a, b) for a, b in parts if hit.reshape(-1, 5)[(s >= a) & (s <= b)].mean() > FULL]
                for low, high in opens:
                    inside = (s >= low) & (s <= high)
                    if inside.any() and share[inside].mean() >= MOUTH:
                        parts.append((low, high))
                shapes = [strip(edge, Both(place, sign * 0.1), Both(place, sign * wide), a, b) for a, b in parts]
                painted += [shape for shape in shapes if not shape.is_empty]
                if parts:
                    gone += [strip(edge, Both(place, -sign * 0.9), Both(place, sign * (wide + 0.9)), max(a - 2, 0.0), min(b + 2, length)) for a, b in parts]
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

    shapes, more, told = coloured(network, real, painted, gone)
    crossed += more
    print('red', round(sum(shape.area for shape in marks['red'])), 'm2 before,', round(sum(shape.area for shape in shapes)), 'now', flush=True)

    # Single strokes that the crossings and the lanes explain.
    mouth_tree = STRtree([*mouths, *told])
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

    return dict(rows=kept, free=free, crossings=verdicts, red=shapes, zones=zones, stops=stops)


def coloured(network, raw, painted, gone):
    """
    Red asphalt: that of lanes with straight edges, and the rest where bicycles may be, as strips if it has the shape of one. The rules want broken lines on both sides of those that lead over a street, and a line
    beside those that run along one: ([shapes], [(style, line)], [ground on which those lines say everything]).
    """
    edges = [edge for edge in network['edges'] if edge['level'] == 0 and edge['rank'] >= 1]
    ground = [edge['axis'].buffer(edge['half'], quad_segs=3) for edge in edges]
    street_tree, lane_tree = STRtree(ground), STRtree(gone) if gone else None
    ways = [path['line'] for path in network['paths'] if path['kind'] == 'cycleway' or path['shared'] or path['sub'] == 'cycle_crossing'] + [line for _, line in cycle.facilities()]
    way_tree = STRtree(ways)
    arms = Counter(edge[end] for edge in edges for end in ('a', 'b'))
    knots = STRtree([shapely.Point(edge['line'].coords[0 if end == 'a' else -1]).buffer(edge['half'] + 6) for edge in edges for end in ('a', 'b') if arms[edge[end]] > 2])
    result, lines, told, tally = list(painted), [], [], Counter()
    for shape in raw:
        near = lane_tree.query(shape, predicate='intersects') if lane_tree else []
        rest = shape.difference(shapely.union_all([gone[k] for k in near])) if len(near) else shape
        for part in shapely.get_parts(rest):
            if part.geom_type != 'Polygon' or part.area < 3 or len(near) and part.buffer(-0.4).is_empty:
                continue
            under = street_tree.query(part, predicate='intersects')
            road = shapely.union_all([ground[k] for k in under]) if len(under) else shapely.Polygon()
            on = part.intersection(road).area / part.area
            beside = way_tree.query(part, predicate='dwithin', distance=1.5)
            # Beside the streets only along a path for bicycles, and on them no red cars.
            if (on < 0.5 or cycle.direction(part)[1] < CAR) and not len(beside):
                continue
            strip_ = straightened(part, [*(ways[k] for k in beside), *(edges[k]['line'] for k in under)])
            if strip_ is None:
                tally['no strip'] += 1
                result.append(part)
                continue
            result.append(strip_.shape)
            borders = strip_.low, strip_.high
            # A path of its own beside the street needs none, unless the photo shows them.
            if on < 0.3 and len(beside) and min(shining(border) for border in borders) < WHITE:
                tally['beside the street'] += 1
                continue
            told.append(strip_.shape)
            if strip_.low.length < CROSSING:
                lines += [('cycle_furt', border) for border in borders]
            else:
                # A lane that the map does not know. Its lines are only broken where another street leads off, and the kerb needs none beside it.
                for border in borders:
                    crossing = shapely.union_all([knots.geometries[k] for k in knots.query(border, predicate='intersects')])
                    lines += [('cycle_furt', border.intersection(crossing)), ('cycle_solid', border.difference(crossing).intersection(road.buffer(-0.5)))]
            tally['strip'] += 1
    print('red asphalt outside of lanes', dict(tally), flush=True)
    return result, [(style, part) for style, line in lines for part in shapely.get_parts(line) if part.geom_type == 'LineString' and part.length > 0.8], told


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
