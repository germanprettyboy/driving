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
from scipy import ndimage
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from shapely import STRtree

import across
import cycle
import loose
import marking
import rows
import rulebook
import sharp
import streets
import survey
from area import CACHE, CITY
from origin import Origin

# Broken lines go on with their next whole stroke behind a crossing: strokes and gaps, metres.
PERIODS = {'centre': (3, 6), 'lane': (3, 6), 'motorway_lane': (6, 12), 'rural_lane': (4, 8), 'rural_centre': (4, 8), 'cycle_line': (1, 1), 'block_line': (3, 3), 'motorway_block': (6, 6), 'warn': (3, 1.5),
           'rural_warn': (4, 2), 'junction_line': (3, 3), 'guide': (1.5, 1.5)}
# Half the depth of the ground that belongs to stripes on which people cross.
STRIPES = 2.35
# Zebra crossings: stripes and gaps of this width, so many stripes in a row that nobody can mistake them, or fewer where the map knows that people cross within some metres. Tried on 30 places judged by eye.
STRIPE, ENOUGH_BARS, FEWER, NEARBY, SPARSE = 0.5, 4, 3, 6.0, 0.35
# How much brighter than the gaps beside it a stripe is at least, how much of the light of asphalt in the sun and how much green make a place where nobody can tell.
BRIGHTER, HIDDEN, LEAVES = 1.05, 0.6, 0.08
# How far stripes of one crossing may be turned against each other (sine), and from which slope on they stand like stairs, as people cross askew.
TURNED, STAIRS = 0.24, 0.25
# What the lines of a crossing explain: strokes that lie in it or so close beside it.
CLOSE = 0.7
# Broken lines across a street are believed so close to where people cross or streets meet. So many strokes side by side are bars in any case, fewer if they lean along the street by this (cosine).
FARTHEST, BARS, ASKEW = 14.0, 5, 0.34
SLANTED = 0.42, 0.93
# Red paint on a lane: places every so many metres, how much of the width has to be red, holes that signs and cars leave, and pieces too short to be painted.
STEP, SHARE, HOLE, LEAST, FULL = 0.5, 0.4, 4.0, 2.0, 0.6
# Whatever is red and shorter than this may be a car.
CAR = 7.0
# The usual colour of streets on the photos, and what tells red paint from bricks and earth once these are grey: more red than green and hardly more green than blue. Tried on 24 places judged by eye.
ASPHALT = {'heidelberg': [(159, 156, 152)], 'munich': [(188, 187, 172), (133, 132, 128)]}
PAINT = 0.17, 0.036
# A tenth of a red car shines redder than this, and fresh paint does too. But what is larger than two cars in a row is paint, if it is about as red everywhere and not as red as a roof. Tried on 80 places judged by eye.
GLOSS = 0.54
WIDER, SAME, ROOF = 36.0, 0.26, 0.58
SHINES, UNSURE, PAINTED = 0, 1, 2
# Ground that lies in a lane for bicycles with so much of its area is no bricks, but red often ends with the mouth of a side street, so that there every place counts on its own. Shade makes everything bluer, and grey a
# little greener at the same rate: a place is red by its red without that share of its blue.
WITHIN, TINT, REDDISH = 0.6, 0.6, 0.15
# A strip goes on at its ends while places are at least so red, which bricks seldom are, for so many metres at most and over holes no longer than this.
RED, FURTHER, MISSED = 0.18, 25.0, 1.5
# Where the map knows nothing for bicycles, a red strip has to be so long, so red, and as even as paint: cars in a row have windows.
ALONE, PLAIN, EVEN = 12.0, 0.18, 0.3
# Longer strips than this are lanes along a street that the map does not know.
CROSSING = 40.0
# Narrower and broader than this no strip for bicycles is painted.
THIN, BROAD = 1.0, 3.4
# Red asphalt of at least this length that lies in lanes with less than this part of its area is a strip that crosses them. It ends at a crossing, a kerb or another way for bicycles if there is one so many metres ahead.
LONG, IN_LANES, AHEAD = 8.0, 0.5, 6.0
# The ground on which people cross is no deeper than that.
DEEP = 10.0
# The middle of the thick line where drivers wait lies so far in front of a crossing.
FRONT = 1.1
# Drivers do not wait so far in front of a junction if this is so close behind the last one.
BEHIND, NEAR_LAST = 18.0, 16.0
# Borders of red ground turn at corners sharper than this, and are painted from this length on.
BENDS, SIDE = 0.9, 4.0
# A crossing that nobody sees moves by so many metres at most to a broken line of at least this length.
PULLS = 5.5, 4.0
# So far from each other lines where drivers wait may lie and still belong to the same junction.
TOGETHER = 60.0
# From this share of its length on a whole lane is red, and the mouth of a street. There the paint may lie so far beside the lane of the map, and so many of the places across have to be red.
WHOLE, MOUTH = 0.55, 0.35
BESIDE, ENOUGH = 1.2, 3
# A strip that covers so much of the mouth beside the lane stands for the lane there.
INSTEAD = 0.4
# A line lies along the border of red asphalt if it keeps so close to it for so many metres.
BORDER, LINED = 0.7, 3.0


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


def reddish(points, least=REDDISH):
    """Which places in metres are red on any photo, in the sun or in the shade."""
    result = np.zeros(len(points), dtype=bool)
    for source, plain in enumerate(ASPHALT[CITY]):
        seen = np.nan_to_num(colours(points, source)) / plain * np.mean(plain)
        light = np.maximum(seen.mean(axis=1), 1)
        result |= (seen[:, 0] - seen[:, 1] - TINT * (seen[:, 1] - seen[:, 2])) / light >= least
    return result


def showing(shape):
    """Whether the photos show red in most of some ground."""
    (x0, y0, x1, y1) = shape.bounds if not shape.is_empty else (0, 0, 0, 0)
    x, y = np.meshgrid(np.arange(x0 + 0.2, x1, 0.4), np.arange(y0 + 0.2, y1, 0.4))
    points = np.column_stack((x.ravel(), y.ravel()))
    points = points[shapely.contains_xy(shape, points[:, 0], points[:, 1])] if len(points) else points
    return len(points) > 3 and reddish(points, RED).mean() > 0.5


def hues(shape):
    """
    What the photos make of a piece of ground: [(how much more red than green, how much more green than blue there is, how much more red in its reddest tenth, how uneven it is)], in parts of its brightness.
    """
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
            seen = seen / plain * np.mean(plain)
            each = seen.mean(axis=1)
            dark, usual, bright = np.percentile(each, (10, 50, 90))
            found.append(((red - green) / light, (green - blue) / light, float(np.percentile((seen[:, 0] - seen[:, 1]) / np.maximum(each, 1), 90)), (bright - dark) / usual))
    return found


def sort_of(shape):
    """What red ground is: PAINTED asphalt; perhaps bricks or earth, which are rather brown, with more green than blue, or paint in the shade, which is rather blue; or a red CAR, which shines."""
    seen = hues(shape)
    if any(more >= PAINT[0] and brown <= PAINT[1] and gloss <= GLOSS for more, brown, gloss, _ in seen):
        return PAINTED
    if shape.area >= WIDER and any(PAINT[0] <= more <= ROOF and brown <= PAINT[1] and gloss - more <= SAME for more, brown, gloss, _ in seen):
        return PAINTED
    return UNSURE if any(gloss <= GLOSS for _, _, gloss, _ in seen) else SHINES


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

    def grown(self):
        """The same strip, but as long as the photo shows red straight on at its ends: (ground, borders)."""
        sides = [shapely.get_coordinates(line) for line in (self.low, self.high)]
        for _ in range(2):
            ends = np.array([side[-1] for side in sides])
            way = sum(side[-1] - shapely.get_coordinates(shapely.LineString(side).interpolate(-2.0))[0] for side in sides)
            way = way / max(np.hypot(*way), 1e-6)
            ahead = np.arange(0.5, FURTHER + 0.1, 0.5)
            across_ = ends[0] + (ends[1] - ends[0]) * np.array((0.15, 0.32, 0.5, 0.68, 0.85))[:, None]
            red = np.flatnonzero(reddish((across_[None] + way * ahead[:, None, None]).reshape(-1, 2), RED).reshape(len(ahead), -1).mean(axis=1) >= FULL)
            last = 0.0
            for k in red:
                if ahead[k] - last > MISSED + 0.5:
                    break
                last = ahead[k]
            sides = [np.vstack((side, side[-1] + way * last))[::-1] if last else side[::-1] for side in sides]
        borders = [shapely.LineString(side) for side in sides]
        return shapely.Polygon(np.vstack((sides[0], sides[1][::-1]))), borders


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


def box_of(shape):
    """Red ground that is no strip, such as places where bicycles wait in front of the cars: a box if it fills one, else without its thin ends, which are cars or bricks beside it."""
    parts = [part for part in shapely.get_parts(shape.buffer(-0.7, quad_segs=2).buffer(0.7, quad_segs=2)) if part.area > 3]
    boxes = [(part, shapely.minimum_rotated_rectangle(part)) for part in parts]
    return [box if part.area > 0.68 * box.area else part.simplify(0.3) for part, box in boxes]


def above(network):
    """What hides the streets below it and has bright lines of its own: bridges for trains, trams and people, gantries with signs, and the ground below power lines with the way in which these run."""
    decks = [path['line'].buffer(2.2, cap_style='flat') for path in network['paths'] if path['level'] > 0]
    decks += [track['line'].buffer(2.6, cap_style='flat') for track in network['rails'] + network['trams'] if track['level'] > 0]
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        lines = pickle.load(file)['lines']
    wires = []
    for _, _, coords, tags in lines:
        if len(coords) < 2 or tags.get('location') == 'underground' or tags.get('tunnel') == 'yes':
            continue
        if tags.get('man_made') == 'gantry':
            decks.append(shapely.LineString(coords).buffer(2.0))
        elif tags.get('power') in ('line', 'minor_line'):
            wires.append((shapely.LineString(coords), 16.0 if tags['power'] == 'line' else 4.0))
    return STRtree(decks), wires


def sensible(network, free):
    """
    Loose strokes that make sense where they lie. The rules know broken lines across a street only where people or bicycles cross and over junctions. Everywhere else the photo shows something above the street,
    light between leaves, or one bar of an area that nobody may drive on: there are many of these side by side, and they never reach from kerb to kerb.
    """
    lines = [shapely.LineString(np.asarray(points, float)) for _, points in free]
    middles = shapely.line_interpolate_point(lines, 0.5, normalized=True)
    ends = np.array([(line.coords[0], line.coords[-1]) for line in lines])
    ways = ends[:, 1] - ends[:, 0]
    long = np.maximum(np.hypot(*ways.T), 1e-6)
    ways /= long[:, None]
    gone, tally = np.zeros(len(free), dtype=bool), Counter()
    decks, wires = above(network)
    for k, number in zip(*decks.query(middles, predicate='intersects')):
        gone[k] = True
    tally['on something above the street'] = int(gone.sum())
    if wires:
        tree = STRtree(middles)
        for line, reach in wires:
            near = tree.query(line, predicate='dwithin', distance=reach)
            if len(near):
                at = shapely.line_locate_point(line, middles[near])
                along = shapely.get_coordinates(shapely.line_interpolate_point(line, at + 1)) - shapely.get_coordinates(shapely.line_interpolate_point(line, np.maximum(at - 1, 0)))
                along /= np.maximum(np.hypot(*along.T), 1e-6)[:, None]
                gone[near[np.abs(along[:, 0] * ways[near, 1] - along[:, 1] * ways[near, 0]) < 0.12]] = True
        tally['wires'] = int(gone.sum()) - tally['on something above the street']

    edges = [edge for edge in network['edges'] if edge['level'] == 0 and edge['rank'] >= 1 and not edge['tunnel']]
    roads = STRtree([edge['axis'] for edge in edges])
    near = roads.nearest(middles)
    away = shapely.distance(middles, roads.geometries[near])
    half, rank = np.array([edge['half'] for edge in edges])[near], np.array([edge['rank'] for edge in edges])[near]
    crossings = STRtree([edge['line'].interpolate(crossing[0]) for edge in edges for crossing in edge['crossings']])
    arms, widest = Counter(), {}
    for edge in edges:
        for end, at in (('a', 0), ('b', -1)):
            arms[edge[end]] += 1
            widest[edge[end]] = max(widest.get(edge[end], (0,))[0], edge['half']), edge['line'].coords[at]
    knots = STRtree([shapely.Point(widest[node][1]).buffer(widest[node][0] + FARTHEST) for node, count in arms.items() if count > 2])
    crossed = np.zeros(len(free), dtype=bool)
    crossed[crossings.query(middles, predicate='dwithin', distance=FARTHEST)[0]] = True
    met = crossed.copy()
    met[knots.query(middles, predicate='intersects')[0]] = True
    met &= rank < 7

    # Bars side by side: they lie askew to the street, lines for people who cross do not.
    styles = np.array([style for style, _ in free])
    at = shapely.line_locate_point(roads.geometries[near], middles)
    along = shapely.get_coordinates(shapely.line_interpolate_point(roads.geometries[near], at + 1)) - shapely.get_coordinates(shapely.line_interpolate_point(roads.geometries[near], np.maximum(at - 1, 0)))
    along /= np.maximum(np.hypot(*along.T), 1e-6)[:, None]
    askew = np.abs((along * ways).sum(axis=1))
    whole = np.flatnonzero(~gone & np.isin(styles, ('furt', 'bar')) & ((long < 1.3 * half) | (styles == 'bar')))
    bars = np.zeros(len(free), dtype=bool)
    if len(whole):
        parts = np.column_stack((ends[whole].reshape(-1, 4), np.full(len(whole), 0.2), np.full(len(whole), 0.1)))
        for group in marking.hatched(parts):
            on = np.median((away - half)[whole[group]]) < 1
            if len(group) >= BARS or np.median(askew[whole[group]]) > ASKEW and on:
                bars[whole[group]] = True
    # Far apart on fast roads, so that only their slant tells: a line for people who cross lies across the street, one for bicycles across or along it.
    slanted = np.flatnonzero(~gone & (styles == 'furt') & ~bars & (askew > SLANTED[0]) & (askew < SLANTED[1]) & (away < half + 1))
    a, b = cKDTree(ends.mean(axis=1)).query_pairs(6.5, output_type='ndarray').T
    alike = np.isin(styles[a], ('furt', 'bar')) & np.isin(styles[b], ('furt', 'bar')) & ~gone[a] & ~gone[b] & (np.abs((ways[a] * ways[b]).sum(axis=1)) > 0.985)
    group = np.zeros(len(free), dtype=bool)
    group[a[alike]] = group[b[alike]] = True
    bars[slanted[group[slanted] & (long[slanted] < 1.6 * half[slanted])]] = True
    lonely = np.zeros(len(free), dtype=bool)
    lonely[slanted] = True
    result = []
    for k, (style, points) in enumerate(free):
        if gone[k]:
            continue
        if style == 'furt' and bars[k]:
            tally['bars'] += 1
            style = 'bar'
        elif style == 'bar' and not bars[k] and not (SLANTED[0] < askew[k] < SLANTED[1] and away[k] < half[k] + 1):
            # The bars of areas that nobody may drive on lean along the street. Three straight across it are the edges of a parked car.
            tally['parked cars and the like'] += 1
            continue
        elif style == 'furt' and (lonely[k] or not crossed[k] and (away[k] > half[k] + 1 or not met[k]) or long[k] > 2 * half[k] + 4):
            tally['nobody crosses there'] += 1
            continue
        result.append((style, points))
    print('loose strokes', dict(Counter(styles.tolist())), 'of these', dict(tally), flush=True)
    return result


def paired(network, free, lines):
    """
    Broken lines across a street without those that have no other one beside them: people cross between two. A single one may only go on with the edge of a street over the mouth of another. Two lines closer than
    a metre are the borders of a thick one, which the rules paint. `lines` are painted anyway.
    """
    own = [k for k, (style, _) in enumerate(free) if style == 'furt']
    all_ = [shapely.LineString(np.asarray(free[k][1], float)) for k in own] + [line for style, line in lines if style in ('furt', 'cycle_furt')]
    ends = np.array([(line.coords[0], line.coords[-1]) for line in all_])
    ways = ends[:, 1] - ends[:, 0]
    long = np.maximum(np.hypot(*ways.T), 1e-6)
    ways, middles = ways / long[:, None], ends.mean(axis=1)
    tree = STRtree(all_)
    edges = [edge for edge in network['edges'] if edge['level'] == 0 and edge['rank'] >= 1 and not edge['tunnel']]
    roads = STRtree([edge['axis'] for edge in edges])
    lost, tally = set(), Counter()
    for k, number in enumerate(own):
        partner = twin = False
        for other in tree.query(all_[k], predicate='dwithin', distance=9):
            if other == k or abs(ways[k] @ ways[other]) < 0.985:
                continue
            gap = middles[other] - middles[k]
            aside, ahead = abs(gap[0] * ways[k, 1] - gap[1] * ways[k, 0]), abs(gap @ ways[k])
            if ahead < (long[k] + long[other]) / 2 - 0.4 * min(long[k], long[other]):
                partner |= aside > 1.1
                twin |= 0.25 < aside < 0.95
        if partner and not twin:
            continue
        middle = shapely.Point(middles[k])
        if not twin:
            for m in roads.query(middle, predicate='dwithin', distance=14):
                axis = roads.geometries[m]
                at = axis.project(middle)
                if 1 < at < axis.length - 1 and abs(axis.distance(middle) - edges[m]['half']) < 1.3:
                    a, b = np.array(axis.interpolate(at - 1).coords[0]), np.array(axis.interpolate(at + 1).coords[0])
                    if abs((b - a) @ ways[k]) > 0.97 * math.dist(a, b):
                        break
            else:
                tally['alone'] += 1
                lost.add(number)
            continue
        tally['borders of thick lines'] += 1
        lost.add(number)
    print('broken lines across streets', len(own), 'of these', dict(tally), flush=True)
    return [item for k, item in enumerate(free) if k not in lost]


def slope(x, y):
    """The line through points that few of them can spoil: how much y grows with x, and y where x is 0."""
    i, j = np.triu_indices(len(x), 1)
    lean = float(np.median((y[j] - y[i]) / (x[j] - x[i])))
    return lean, float(np.median(y - lean * x))


def stripes_at(centre, side, forward, read, low, high):
    """
    Finds the stripes of a zebra crossing on the photos. `read` are the places of some of them, in metres beside its middle, `low` and `high` where the kerbs are.
    Returns how far along the street its middle lies, its slope, the places where stripes can be, and for each of them 1 where one is seen, 0 where there is none and nothing where shade or leaves hide the street.
    """
    # Which stripe is which, and how far apart they are, which painters do not take as exactly as the rules do.
    count = np.concatenate(([0], np.cumsum(np.maximum(np.round(np.diff(read)), 1))))
    pitch, phase = np.polyfit(count, read, 1) if count[-1] >= 3 else (1.0, float(np.mean(read - count)))
    if not 0.88 < pitch < 1.12:
        pitch, phase = 1.0, float(np.mean(read - count))
    beside, along = np.arange(low - 3.5, high + 3.55, 0.1), np.arange(-9.0, 9.05, 0.1)
    spots = centre + beside[:, None, None] * side + along[None, :, None] * forward
    pictures = []
    for source, plain in enumerate(ASPHALT[CITY]):
        seen = colours(spots.reshape(-1, 2), source).reshape(len(beside), len(along), 3) / plain
        if np.isfinite(seen).mean() > 0.9:
            seen = np.nan_to_num(seen)
            light, leaves = (ndimage.uniform_filter(one, (3, 5), mode='nearest') for one in (seen.mean(axis=2), 2 * seen[..., 1] - seen[..., 0] - seen[..., 2]))
            pictures.append((light, leaves))

    def row(picture, places):
        return ndimage.map_coordinates(picture, np.broadcast_arrays((places[:, None] - beside[0]) / 0.1, np.arange(len(along))[None]), order=1, mode='nearest')

    def contrast(light, places):
        gaps = (row(light, places - STRIPE) + row(light, places + STRIPE)) / 2
        return row(light, places) / np.maximum(gaps, 0.02) - 1, gaps

    best = None
    for light, leaves in pictures:
        for off in np.arange(-0.3, 0.31, 0.05):
            value = float(np.clip(ndimage.uniform_filter1d(contrast(light, count * pitch + phase + off)[0], 25, axis=1), -0.2, 0.6).max(axis=1).mean())
            if best is None or value > best[0]:
                best = value, off, light, leaves
    if best is None:
        return 0.0, 0.0, count * pitch + phase, np.ones(len(read))
    value, off, light, leaves = best
    phase += off
    read = count * pitch + phase
    # Where each stripe that was read begins and ends.
    lengths = []
    for place, line in zip(read, contrast(light, read)[0]):
        middle = np.where(np.abs(along) < 3, ndimage.uniform_filter1d(line, 25), -1)
        k = int(middle.argmax())
        if middle[k] < BRIGHTER - 1:
            continue
        on = line > 0.4 * middle[k]
        # A lid or worn paint does not end a stripe, two metres without paint do.
        on = ndimage.binary_closing(np.pad(on, 20), np.ones(17))[20:-20]
        label, _ = ndimage.label(on)
        if label[k]:
            inside = np.flatnonzero(label == label[k])
            lengths.append((place, along[inside[0]], along[inside[-1]]))
    lengths = np.array([one for one in lengths if 2.2 < one[2] - one[1] < 7.5]).reshape(-1, 3)
    shift = float(np.median(lengths[:, 1:].mean(axis=1))) if len(lengths) else 0.0
    lean = 0.0
    if len(lengths) >= 3:
        # Both ends of the stripes of a crossing like stairs move on from stripe to stripe. Where leaves hide some of them, only one does.
        (from_, _), (to, _), (middle, first) = (slope(lengths[:, 0], ends) for ends in (lengths[:, 1], lengths[:, 2], lengths[:, 1:].mean(axis=1)))
        if min(abs(from_), abs(to)) >= STAIRS and abs(from_ - to) < 0.3 and np.median(np.abs(lengths[:, 1:].mean(axis=1) - first - middle * lengths[:, 0])) < 0.3:
            shift, lean = first, middle
    places = np.arange(math.ceil((low - 2 - phase) / pitch), math.floor((high + 2 - phase) / pitch) + 1) * pitch + phase
    there = np.full(len(places), np.nan)
    window = np.abs(along - shift - lean * places[:, None]) < 1.3
    beyond, sure = (places < low + STRIPE / 2 - 0.1) | (places > high - STRIPE / 2 + 0.1), np.abs(places[:, None] - read).min(axis=1) < 0.1
    for light, leaves in pictures:
        line, gaps = contrast(light, places)
        value, usual, green = ((what * window).sum(axis=1) / window.sum(axis=1) for what in (line, gaps, row(leaves, places)))
        # Stripes of a crossing are all about as white, and beyond the kerb only what nobody can miss is one.
        least = np.maximum(np.where(beyond, 2, 1) * (BRIGHTER - 1), np.where(beyond, 0.6, 0.35) * np.median(value[sure]) if sure.any() else 0)
        there = np.fmax(there, np.where(value > least, 1.0, np.where(~beyond & ((usual < HIDDEN) | (green > LEAVES * usual)), np.nan, 0.0)))
    # What lies beyond the kerb belongs to the crossing only where stripe follows upon stripe.
    inside = np.flatnonzero(~beyond)
    if len(inside):
        for k in range(inside[0] - 1, -1, -1):
            there[k] = there[k] if there[k + 1] == 1 else 0
        for k in range(inside[-1] + 1, len(there)):
            there[k] = there[k] if there[k - 1] == 1 else 0
    return shift, lean, places, there


def rows_of(there):
    """First and last place of each row of stripes: there may be an island between two of them. A single place without a stripe is a car or a lid."""
    there = there.copy()
    for k in range(1, len(there) - 1):
        if there[k] == 0 and there[k - 1] == 1 and there[k + 1] == 1:
            there[k] = 1
    result, start = [], None
    for k in range(len(there) + 1):
        if k < len(there) and there[k] != 0:
            start = k if start is None else start
        elif start is not None:
            if (there[start:k] == 1).sum() >= 2:
                result.append((start, k - 1))
            start = None
    return result


def zebras(network, marks):
    """
    Stripes that were read one by one, some of them crooked, some not at all. The rules leave no choice how they lie: along the street, side by side, all the same, half a metre wide and half a metre apart, from one kerb
    to the other. The photo tells where the first and the last one lie, as far as nothing hides them. Returns `marks` without those strokes and with these crossings, and {(street, metres): line across the street from
    the first stripe to the last, or the stripes themselves if they stand like stairs, with the style of these lines}.
    """
    edges, free = network['edges'], marks['free']
    bars = [k for k, (style, points) in enumerate(free) if style == 'bar' and 1.7 < math.dist(points[0], points[-1]) < 7.5]
    ends = np.array([(free[k][1][0], free[k][1][-1]) for k in bars], dtype=float).reshape(-1, 2, 2)
    way, middle = ends[:, 1] - ends[:, 0], ends.mean(axis=1)
    long = np.hypot(*way.T)
    unit = way / long[:, None]
    near = cKDTree(middle)
    a, b = near.query_pairs(2.6, output_type='ndarray').T
    d = middle[b] - middle[a]
    turn = np.abs(unit[a][:, 0] * unit[b][:, 1] - unit[a][:, 1] * unit[b][:, 0])
    apart, along = np.abs(d[:, 0] * unit[a][:, 1] - d[:, 1] * unit[a][:, 0]), np.abs((d * unit[a]).sum(axis=1))
    good = (turn < TURNED) & (along < 1.4) & (apart > 0.55) & (apart < 2.4)
    groups, label = connected_components(csr_matrix((np.ones(good.sum()), (a[good], b[good])), shape=(len(bars), len(bars))), directed=False)
    tree, found = STRtree([edge['line'] for edge in edges]), []
    for k in np.flatnonzero(np.bincount(label, minlength=groups) >= FEWER):
        ids = np.flatnonzero(label == k)
        turns = unit[ids] * np.where((unit[ids] @ unit[ids[np.argmax(long[ids])]]) < 0, -1, 1)[:, None]
        forward = (turns * long[ids, None]).sum(axis=0)
        forward /= np.hypot(*forward)
        side, centre = np.array((-forward[1], forward[0])), middle[ids].mean(axis=0)
        off = np.sort((middle[ids] - centre) @ side)
        off = off[np.concatenate(([True], np.diff(off) > 0.4))]
        gaps = np.diff(off)
        if len(off) < FEWER or np.mean(np.abs(gaps - np.clip(np.round(gaps), 1, 2)) < 0.22) < 0.6:
            continue
        best = None
        for index in tree.query(shapely.Point(centre), predicate='dwithin', distance=12):
            edge = edges[index]
            if edge['level'] != 0 or edge['rank'] < 1 or edge['tunnel']:
                continue
            s = edge['line'].project(shapely.Point(centre))
            (x, y), angle = streets.spot(edge['line'], s, edge['off'])
            if math.dist((x, y), centre) < edge['half'] and abs(math.sin(angle - math.atan2(forward[1], forward[0]))) < ASKEW and (best is None or edge['rank'] > edges[best[0]]['rank']):
                best = int(index), float(s)
        if best is None:
            continue
        index, s = best
        # The rules know no zebra crossing at traffic lights.
        known = [(abs(at - s), float(at)) for at, sort, _, _, signals in edges[index]['crossings'] if abs(at - s) < NEARBY and sort not in ('traffic_signals', 'island') and signals != 'yes']
        if not known:
            # Bars that lean this way and that belong to an area that nobody may drive on.
            others = np.setdiff1d(near.query_ball_point(centre, 7.0), ids).astype(int)
            if len(off) < ENOUGH_BARS or (np.abs(unit[others] @ side) > TURNED).sum() >= ENOUGH_BARS:
                continue
            # Nor one across two lanes that lead the same way: there the bars are the broad lines beside a lane that ends.
            if max(edges[index]['fore'], edges[index]['back']) > 1:
                continue
        found.append((len(off), index, min(known)[1] if known else s, not known, centre, forward, side, ids))
    crossings, more, stripes, gone, tally = dict(marks['crossings']), list(marks['zebras']), {}, set(), Counter()
    for _, index, s, is_new, centre, forward, side, ids in sorted(found, key=lambda one: -one[0]):
        key = index, round(s, 1)
        if key in stripes:
            # The other half, beyond an island. Whatever lies in front of the crossing is something else.
            if stripes[key][1].distance(shapely.Point(centre)) < 1.5:
                gone.update(ids.tolist())
            continue
        if is_new and any(other == index and abs(at - s) < NEARBY for other, at in stripes):
            continue
        edge = edges[index]
        away, ahead = (middle - centre) @ side, (middle - centre) @ forward
        # All stripes read on this line say where the rest of them lie.
        own = np.flatnonzero((np.abs(ahead) < 2.5) & (np.abs(away) < 2 * edge['half']) & (np.abs(unit @ side) < TURNED))
        street = edge['axis'].buffer(edge['half']).union(shapely.multipoints(middle[ids]).buffer(STRIPE / 2))
        reach = [part for part in shapely.get_parts(shapely.LineString([centre - side * 25, centre + side * 25]).intersection(street)) if part.geom_type == 'LineString' and not part.is_empty]
        kerbs = (shapely.get_coordinates(min(reach, key=shapely.Point(centre).distance)) - centre) @ side if reach else away[ids]
        # Both halves of a crossing with an island were painted on their own, so their stripes do not always go together.
        order = np.sort(away[ids])
        gaps = np.diff(order)
        cuts = np.flatnonzero((gaps > 0.6) & ((np.abs(gaps - np.round(gaps)) > 0.28) | (gaps > 2.6)))
        borders = np.concatenate(([-99.0], (order[cuts] + order[cuts + 1]) / 2, [99.0]))
        shapes, style, told = [], 'zebra', Counter()
        for start, stop in zip(borders[:-1], borders[1:]):
            read = order[(order > start) & (order < stop)]
            if len(read) < 2:
                continue
            shift, lean, places, there = stripes_at(centre, side, forward, read, min(max(kerbs.min(), start), read[0] - STRIPE / 2), max(min(kerbs.max(), stop), read[-1] + STRIPE / 2))
            there[(places < start + STRIPE / 2) | (places > stop - STRIPE / 2)] = 0
            within = there[(places > max(kerbs.min(), start)) & (places < min(kerbs.max(), stop))]
            told.update(seen=int((within == 1).sum()), none=int((within == 0).sum()), hidden=int(np.isnan(within).sum()))
            for low, high in rows_of(there):
                if lean:
                    style = 'bar'
                shapes.append((shift, lean, (places[low] + places[high]) / 2, high - low))
        if not shapes:
            tally['not to be seen'] += 1
            continue
        # One that the map does not know has to be seen almost from kerb to kerb.
        if is_new and (told['seen'] < ENOUGH_BARS or told['seen'] <= told['hidden'] or told['none'] > SPARSE * (told['seen'] + told['none'])):
            tally['something else'] += 1
            continue
        tally['in several rows'] += len(shapes) > 1
        tally['like stairs'] += style == 'bar'
        lines = []
        for shift, lean, middle_, more_ in shapes:
            def spot(o, f=0.0):
                return centre + side * o + forward * (shift + lean * o + f)
            if style == 'bar':
                lines += [[spot(o, -2), spot(o, 2)] for o in middle_ + np.arange(more_ + 1) - more_ / 2]
            else:
                lines.append([spot(middle_ - more_ / 2 - STRIPE / 2), spot(middle_ + more_ / 2 + STRIPE / 2)])
        stripes[key] = style, shapely.MultiLineString(lines)
        gone.update(own.tolist())
        if is_new:
            more.append((index, s))
        else:
            crossings[key] = 'striped'
    lost = {bars[k] for k in gone}
    print(len(stripes), 'zebra crossings made whole from', len(lost), 'single stripes,', len(more) - len(marks['zebras']), 'of them unknown to the map,', dict(tally), flush=True)
    return {**marks, 'free': [one for k, one in enumerate(free) if k not in lost], 'crossings': crossings, 'zebras': more}, stripes


def pulled(broken, loose_):
    """How far two broken lines of a crossing, which only the map knows, have to move so that one of them lies on a line that was seen, or nothing."""
    best = None
    for line in broken:
        a, b = np.asarray(line, float)
        way = (b - a) / max(math.dist(a, b), 1e-6)
        right = np.array((way[1], -way[0]))
        for other in loose_:
            c, d = np.array(other.coords[0]), np.array(other.coords[-1])
            if abs((d - c) @ way) < 0.985 * math.dist(c, d):
                continue
            aside, ahead = ((c + d) / 2 - (a + b) / 2) @ right, ((c + d) / 2 - (a + b) / 2) @ way
            if abs(aside) < PULLS[0] and abs(ahead) < (math.dist(a, b) + math.dist(c, d)) / 2 - 1 and (best is None or abs(aside) < abs(best[0])):
                best = aside, right * aside
    return best and best[1]


def waits_before(net, index, end, lined):
    """Whether drivers have waited already on every way to an end of a street: in front of a crossing that belongs to the same junction, or at the first one of several lights that belong together."""
    edges, arms = net['edges'], net['arms']
    group, lights = edges[index]['group'][end], edges[index]['control'][end] == 1
    if lights and group >= 0 and edges[index]['group'][1 - end] == group:
        return True
    ways, known, told = [(index, end, edges[index]['line'].length)], {(index, end)}, 0
    while ways:
        number, at, far = ways.pop()
        node = edges[number]['a' if at else 'b']
        into = [(other, k) for other, k in arms[node] if other != number and edges[other]['rank'] >= 1 and edges[other]['level'] == edges[number]['level'] and (edges[other]['fore'] if k else edges[other]['back']) and (k or not edges[other]['oneway'])]
        if not into or far > TOGETHER:
            return False
        for other, k in into:
            if (other, k) in known:
                continue
            if lights and edges[other]['control'][k] == 6:
                # They come out of the middle of a junction and drive on.
                return True
            known.add((other, k))
            same = lights and edges[other]['control'][k] == 1 and edges[other]['group'][k] == group and group >= 0
            if same or (other, k) in lined and far + lined[other, k] < TOGETHER:
                told += 1
            else:
                ways.append((other, k, far + edges[other]['line'].length))
    return told > 0


def joins(net, index, end):
    """Whether a street leads into another one of the same direction at a small angle, as a ramp does."""
    edges, edge = net['edges'], net['edges'][index]
    ahead = edge['heads'][end] + math.pi
    return any(other != index and edges[other]['rank'] >= 5 and (edges[other]['fore'] if at == 0 else edges[other]['back']) and abs(math.remainder(edges[other]['heads'][at] - ahead, math.tau)) < 0.6 and
               (edges[other]['speed'] >= 60 or not edges[other]['town']) for other, at in net['arms'][edge['b' if end else 'a']])


def waiting(net, zones, stops, lined):
    """
    The thick lines at all ends of streets where drivers wait and where the photos showed none: [(style, line)]. They lie in front of the crossing, if there is one, and nobody waits twice in the same junction.
    Adds to `stops` how far from the end that is. `lined` tells for ends of streets how far away a line was found that lies in front of a crossing.
    """
    edges = net['edges']
    tree, lines, count = STRtree(zones), [], Counter()
    for index, edge in enumerate(edges):
        for end in (0, 1):
            if edge['level'] < 0 or (index, end) in stops or edge['control'][end] not in (1, 2, 4) or end == 0 and edge['oneway'] or streets.waiting(edge, end) is None:
                continue
            if edge['control'][end] == 2 and edge['link'] and joins(net, index, end):
                count['ramps that join'] += 1
                continue
            if (index, end) in lined or waits_before(net, index, end, lined):
                count['waited before'] += 1
                continue
            length, there = edge['line'].length, []
            for k in tree.query(edge['line'], predicate='intersects') if edge['level'] == 0 else ():
                for part in shapely.get_parts(edge['line'].intersection(zones[k])):
                    if part.geom_type == 'LineString':
                        ends = sorted(edge['line'].project(shapely.Point(c)) for c in (part.coords[0], part.coords[-1]))
                        there.append((length - ends[1], length - ends[0]) if end else tuple(ends))
            at = edge['stop'][end]
            if at > edge['clear'][end] + BEHIND and length - at < NEAR_LAST:
                # Lights for people who cross right behind the last junction have nothing to do with the next one.
                at = edge['clear'][end] + 4.5
                count['moved from the last junction'] += 1
            for low, high in sorted(there):
                if low - FRONT < at < high + FRONT:
                    at = high + FRONT
            if at > length - 0.3:
                # Too short to wait in it. They do so in the street before.
                count['no room'] += 1
                continue
            before, edge['stop'][end] = edge['stop'][end], at
            stops[index, end] = at
            lines.append(('yield' if edge['control'][end] == 2 else 'stop', shapely.LineString(streets.waiting(edge, end)), edge['level']))
            count['moved' if abs(at - before) > 0.1 else 'where the rules want it'] += 1
    print('more lines where drivers wait', dict(count), flush=True)
    return lines


def junctions(network, marks):
    marks, stripes = zebras(network, rulebook.lanes_for_bicycles(network, marks))
    edges, net = network['edges'], rows.net(network)
    found = across.read(net, marks['crossings'])
    verdicts, zones, lines, waits, stops, lined = dict(marks['crossings']), [], [], [], {}, {}
    tally = Counter()
    # The ground of stripes, on which nothing else is painted.
    striped = [(shape.buffer(STRIPES, cap_style='flat').union(shape.buffer(0.8, cap_style='square')) if style == 'zebra' else shape.buffer(0.6, cap_style='square')).convex_hull for style, shape in stripes.values()]
    striped_tree = STRtree(striped)
    loose_ = [shapely.LineString(np.asarray(points, float)) for style, points in marks['free'] if style == 'furt' and len(points) > 1 and math.dist(points[0], points[-1]) > PULLS[1]]
    loose_tree = STRtree(loose_)
    for (index, s), (what, broken, thick) in found.items():
        if broken and what is None:
            by = pulled(broken, [loose_[k] for k in loose_tree.query(shapely.MultiLineString([np.asarray(line, float) for line in broken]), predicate='dwithin', distance=PULLS[0])])
            if by is not None:
                tally['moved to a line that somebody saw'] += 1
                away = float(np.hypot(*by)) * (1 if by @ np.subtract(*shapely.get_coordinates([edges[index]['line'].interpolate(min(s + 1, edges[index]['line'].length)), edges[index]['line'].interpolate(max(s - 1, 0))])) > 0 else -1)
                broken, thick = [np.asarray(line) + by for line in broken], [(way, np.asarray(line) + by, at + away) for way, line, at in thick]
        if broken and len(striped_tree.query(shapely.MultiLineString([np.asarray(line, float) for line in broken]), predicate='intersects')):
            # Stripes or broken lines, but never both.
            tally['striped instead'] += 1
            verdicts[index, s] = 'seen'
            continue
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
            lined[index, end] = max(rest, lined.get((index, end), 0.0))
            # Drivers wait there in front of the junction, in front of the first crossing if there are two.
            if edge['control'][end] in (1, 2, 4) and 0.3 < rest < 32 and rest > stops.get((index, end), 0) and not (stops.get((index, end), 99) + 9 < rest):
                stops[index, end] = rest
    lines += [('stop', line) for line in waits]
    print('crossings between broken lines', dict(tally), len(zones), 'to paint,', len(waits), 'thick lines,', len(stops), 'ends of streets where drivers wait at them', flush=True)

    # The ground of zebra crossings, as wide as their street.
    for k, edge in enumerate(edges):
        if edge['level'] == 0 and edge['rank'] >= 1:
            for s, sort, paint, *_ in edge['crossings']:
                if (k, round(float(s), 1)) not in stripes and (verdicts.get((k, round(float(s), 1))) == 'striped' or 'zebra' in paint or sort == 'zebra'):
                    zones.append(streets.ribbon(edge['line'], edge['off'] - edge['half'], edge['off'] + edge['half'], max(s - STRIPES, 0), min(s + STRIPES, edge['line'].length)))
    zones += striped
    for index, s in marks['zebras']:
        if (index, round(s, 1)) in stripes:
            continue
        edge = edges[index]
        zones.append(streets.ribbon(edge['line'], edge['off'] - edge['half'], edge['off'] + edge['half'], max(s - STRIPES, 0), min(s + STRIPES, edge['line'].length)))
    zones = [zone for zone in zones if not zone.is_empty and zone.area > 1]
    zone_tree = STRtree(zones)
    for (index, end), away in stops.items():
        edges[index]['stop'][end] = away
    ahead = waiting(net, zones, stops, lined)

    with Pool(int(os.environ.get('WORKERS', 4))) as pool:
        sorts = np.array(pool.map(sort_of, marks['red'], chunksize=16), dtype=int)
    real = [shape for shape, sort in zip(marks['red'], sorts) if sort == PAINTED]
    print('red ground', len(marks['red']), 'pieces,', len(real), 'of them paint,', int((sorts == UNSURE).sum()), 'perhaps', flush=True)
    # Strips that cross the lanes of streets take no part in these.
    lanes = []
    for index, edge in enumerate(edges):
        if edge['level'] == 0 and edge['rank'] >= 2 and not edge['tunnel'] and not (6 in edge['control'] and edge['line'].length < 28):
            for side, lane in ((side, lane_of(edge, side)) for side in (0, 1)):
                if lane is not None:
                    place = course(marks['lines'].get(index, ({}, []))[0], lane[0], lane[1])
                    lanes.append(strip(edge, Both(place, -0.3 if side else 0.3), Both(place, (abs(lane[2] - lane[1]) + 0.3) * (1 if side else -1)), 0, edge['line'].length))
    lanes_tree = STRtree(lanes)
    apart = set()
    for k, shape in enumerate(marks['red']):
        if sorts[k] == PAINTED and cycle.direction(shape)[1] >= LONG:
            near = lanes_tree.query(shape, predicate='intersects')
            if not len(near) or shapely.union_all([lanes[n] for n in near]).intersection(shape).area < IN_LANES * shape.area:
                apart.add(k)
    print(len(apart), 'red strips cross the lanes of streets', flush=True)
    whole = [marks['red'][k] for k in sorted(apart)]
    real = [shape for k, shape in enumerate(marks['red']) if sorts[k] == PAINTED and k not in apart]
    red, sorts = cycle.Paint([shape for k, shape in enumerate(marks['red']) if k not in apart]), np.array([sort for k, sort in enumerate(sorts) if k not in apart], dtype=int)
    if red.tree is not None:
        shapely.prepare(red.shapes)
    mouths, crossed, painted, gone, own = [], [], [], [], []
    for index, edge in enumerate(edges):
        if edge['level'] != 0 or edge['rank'] < 2 or edge['tunnel'] or 6 in edge['control'] and edge['line'].length < 28:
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
            aside = []
            # Red from the line to the other border.
            s = np.arange(STEP / 2, length, STEP)
            if red.tree is not None and len(s):
                points, right, _ = streets.frame(edge['line'], s)
                here = place(s) if callable(place) else np.full(len(s), float(place))
                within = wide * np.array((0.15, 0.32, 0.5, 0.68, 0.85))
                across_ = here[:, None] + sign * np.concatenate((within, -np.array((0.4, 0.8, BESIDE)), wide + np.array((0.4, 0.8, BESIDE))))[None]
                all_ = (points[:, None] + right[:, None] * across_[..., None]).reshape(-1, 2)
                hit = np.zeros(len(all_), dtype=bool)
                which, pieces = red.tree.query(shapely.points(all_), predicate='intersects')
                ground = strip(edge, Both(place, -sign * 0.3), Both(place, sign * (wide + 0.3)), 0, length)
                perhaps = {k for k in set(pieces.tolist()) if sorts[k] == UNSURE and red.shapes[k].intersection(ground).area > WITHIN * red.shapes[k].area}
                hit[which[sorts[pieces] == PAINTED]] = True
                sure = hit.reshape(len(s), -1).sum(axis=1) >= ENOUGH
                ask = np.setdiff1d(which[[k in perhaps for k in pieces.tolist()]], np.flatnonzero(hit)).astype(int)
                hit[ask] = reddish(all_[ask])
                hit = hit.reshape(len(s), -1)
                near, hit = hit.sum(axis=1) >= ENOUGH, hit[:, :len(within)]
                share = hit.mean(axis=1) >= SHARE
                parts = [(0.0, length)] if share.mean() >= WHOLE else [(a, min(b, length)) for a, b in runs(share, STEP)]
                # Red that lies half beside the lane is something else, which the map does not know well.
                parts = [(a, b) for a, b in parts if hit[(s >= a) & (s <= b)].mean() > FULL]
                for low, high in opens:
                    inside = (s >= low) & (s <= high)
                    if inside.any() and share[inside].mean() < MOUTH <= near[inside].mean():
                        # Paint beside the lane may become a strip of its own, but only if the photo is sure of it.
                        (aside if sure[inside].mean() >= MOUTH else parts).append((low, high))
                    elif inside.any() and share[inside].mean() >= MOUTH:
                        parts.append((low, high))
                shapes = [strip(edge, Both(place, sign * 0.1), Both(place, sign * wide), a, b) for a, b in parts]
                for shape in shapes:
                    # Red ends where people cross on foot, unless the photo shows it there.
                    holes = [zones[k] for k in zone_tree.query(shape, predicate='intersects')] if not shape.is_empty else []
                    holes = [hole for hole in holes if not showing(shape.intersection(hole))]
                    rest = shape.difference(shapely.union_all(holes)) if holes else shape
                    painted += [part for part in shapely.get_parts(rest) if part.geom_type == 'Polygon' and part.area > 1.5]
                if parts:
                    gone += [strip(edge, Both(place, -sign * 0.9), Both(place, sign * (wide + 0.9)), max(a - 2, 0.0), min(b + 2, length)) for a, b in parts]
            for low, high in opens:
                if high - low < 1.5:
                    continue
                mouths.append(strip(edge, Both(place, -sign * 0.5), Both(place, sign * 0.5), low, high))
                own.append((strip(edge, Both(place, -sign * BESIDE), Both(place, sign * (wide + BESIDE)), low, high), INSTEAD * wide * (high - low), len(crossed),
                            strip(edge, Both(place, sign * 0.1), Both(place, sign * wide), low, high) if (low, high) in aside else None))
                for by in (0.0, sign * wide):
                    line = streets.beside(edge['line'], Both(place, by), low, high)
                    if line is not None:
                        crossed.append(('cycle_furt', line))
    mouth_tree = STRtree(mouths)
    print(len(mouths), 'mouths of streets that lanes for bicycles cross,', len(painted), 'red pieces of lanes', flush=True)

    shapes, more, told = coloured(network, whole, real, painted, gone, STRtree([line for style, line in lines if style == 'furt']), zones, lanes, loose_)
    # Where somebody painted the strip beside the lane of the map, the strip is right. If the photo shows red there but no strip, the lane is red.
    strips, left, late = STRtree(told), set(), []
    for (area, least, first, lane), last in zip(own, [*(first for _, _, first, _ in own[1:]), len(crossed)]):
        if sum(told[k].intersection(area).area for k in strips.query(area, predicate='intersects')) > least:
            left.update(range(first, last))
        elif lane is not None and not lane.is_empty:
            # Nobody paints a strip through the ground on which people cross.
            rest = shapely.get_parts(lane.difference(shapely.union_all([zones[k] for k in zone_tree.query(lane, predicate='intersects')])))
            late += [(part, area) for part in rest if part.geom_type == 'Polygon' and part.area > least]
    if late:
        cover = shapely.union_all([area for _, area in late])
        shapes = [part for shape in shapes for part in (shapely.get_parts(shape.difference(cover)) if shape.intersects(cover) else [shape]) if part.geom_type == 'Polygon' and part.area > 1] + [lane for lane, _ in late]
        print(len(late), 'lanes are red because of the paint beside them', flush=True)
    print(len(left), 'lines of', len(crossed), 'across mouths give way to strips beside them', flush=True)
    crossed = [line for k, line in enumerate(crossed) if k not in left] + more
    print('red', round(sum(shape.area for shape in marks['red'])), 'm2 before,', round(sum(shape.area for shape in shapes)), 'now', flush=True)

    # Lines along the streets, as the rules want them.
    marks = rulebook.borders(network, marks)
    kept, others = rulebook.along_streets(network, marks, [*zones, *told], mouths)
    # Nobody waits on a strip for bicycles that leads across the junction.
    paths = STRtree(told)
    dropped = [level == 0 and any(paths.geometries[k].intersection(line).length > 1.0 for k in paths.query(line, predicate='intersects')) for _, line, level in ahead]
    print(sum(dropped), 'lines where drivers wait would lie on strips for bicycles', flush=True)
    kept += [(style, level, shapely.get_coordinates(line).astype(np.float32)) for (style, line, level), on in zip(ahead, dropped) if not on]
    sides, more_ = rulebook.at_edges(network)
    kept += sides
    # Where fast roads part or meet.
    parting, borders_ = rulebook.wedges(network), {level: [shapely.LineString(points) for _, at, points in sides if at == level] for level in (0, 1)}
    border_trees = {level: STRtree(some) for level, some in borders_.items()}
    for level, both, bars, _ in parting:
        for style, points in both:
            line = shapely.simplify(shapely.LineString(points), 0.03)
            others_ = [borders_[level][k] for k in border_trees[level].query(line, predicate='dwithin', distance=loose.TWICE)]
            kept += [(style, level, shapely.get_coordinates(part).astype(np.float32)) for part in loose.left_of(style, line, others_, 1.0)]
        kept += [('bar', level, bar.astype(np.float32)) for bar in bars]
    wedges = [(level, ground.buffer(0)) for level, _, _, ground in parting]
    # Whatever else was seen along the streets has to fit in with them.
    seen = []
    for style, level, points in [*others, *more_]:
        line = shapely.LineString(points)
        holes = [zones[k] for k in zone_tree.query(line, predicate='intersects')] if level == 0 else []
        parts = [(name, shapely.get_coordinates(part).astype(np.float32)) for name, part in (cut(style, line, shapely.union_all(holes)) if holes else [(style, line)])]
        if level == 0:
            seen += parts
        else:
            kept += [(name, level, points) for name, points in parts]

    # Single strokes that the crossings and the lanes explain.
    mouth_tree = STRtree([*mouths, *told])
    free, taken = [], shapely.STRtree([zone.buffer(CLOSE) for zone in zones] + [ground for level, ground in wedges if level == 0])
    lost = Counter()
    for style, points in sensible(network, marks['free']):
        line = shapely.LineString(np.asarray(points, float))
        middle = line.interpolate(0.5, normalized=True)
        if any(taken.geometries[k].intersection(line).length > 0.6 * line.length for k in taken.query(middle, predicate='intersects')) or len(mouth_tree.query(middle, predicate='dwithin', distance=0.4)) and style != 'bar':
            lost[style] += 1
            continue
        holes = [zones[k] for k in zone_tree.query(line, predicate='intersects')] if style != 'furt' else [striped[k] for k in striped_tree.query(line, predicate='intersects')]
        free += [(name, shapely.get_coordinates(part).astype(np.float32)) for name, part in (cut(style, line, shapely.union_all(holes)) if holes else [(style, line)])]
    print('single strokes that crossings explain', dict(lost), flush=True)
    free = beside_red(free, marks['red'])
    free = paired(network, free, lines + crossed)
    for style, line in crossed:
        holes = [zones[k] for k in zone_tree.query(line, predicate='intersects')]
        lines += [(style, part) for part in (shapely.get_parts(line.difference(shapely.union_all(holes))) if holes else [line]) if part.geom_type == 'LineString' and part.length > 0.8]
    ends_at = [*zones, *told, *(ground for level, ground in wedges if level == 0)]
    kept = loose.onward(network, kept, [(style, shapely.get_coordinates(line)) for style, line in lines], ends_at)
    fixed = [shapely.LineString(points) for style, level, points in kept if level == 0 and style != 'bar'] + [line for _, line in lines]
    told_by = Origin()
    free = loose.clean(network, loose.whole(network, free) + seen, fixed, ends_at, told_by.shares)
    free += [(style, shapely.get_coordinates(line).astype(np.float32)) for style, line in lines]

    origin = dict(rows=told_by.of([(style, points) for style, _, points in kept]), free=told_by.of(free))
    print('lines by origin', {name: dict(Counter(list_)) for name, list_ in origin.items()}, flush=True)
    return dict(rows=kept, free=free, origin=origin, crossings=verdicts, red=shapes, zones=zones, stops=stops, zebras=marks['zebras'], stripes=stripes, lines=marks['lines'], wedges=wedges, open=list(loose.OPEN))


def beside_red(free, red):
    """Red asphalt means that ways cross, and there the lines along its borders are broken."""
    bands = [shape.buffer(BORDER, quad_segs=2).difference(shape.buffer(-BORDER, quad_segs=2)) for shape in red if shape.area > 6]
    tree, result, count, long = STRtree(bands), [], 0, 0.0
    for style, points in free:
        line = shapely.LineString(np.asarray(points, float))
        near = tree.query(line, predicate='intersects') if style == 'edge' and line.length > LINED else []
        band = shapely.union_all([bands[k] for k in near]) if len(near) else None
        if band is None or line.intersection(band).length < LINED:
            result.append((style, points))
            continue
        count += 1
        for name, some in (('cycle_furt', line.intersection(band)), (style, line.difference(band))):
            for part in shapely.get_parts(some):
                if part.geom_type == 'LineString' and part.length > 0.8:
                    result.append((name, shapely.get_coordinates(part).astype(np.float32)))
                    long += part.length * (name != style)
    print(count, 'lines beside red asphalt are broken there,', round(long), 'm', flush=True)
    return result


def between(sides, holes, seen):
    """A strip as far as nobody crosses it on foot: [(ground, borders)]. `seen` is the red ground of the photo: what was only made longer beyond such a place is left out."""
    count = max(round(max(side.length for side in sides) / 0.25), 4) + 1
    low, high = (shapely.get_coordinates(shapely.line_interpolate_point(side, np.linspace(0, 1, count), normalized=True)) for side in sides)
    middle, free = (low + high) / 2, np.ones(count, dtype=bool)
    for hole in holes:
        there = shapely.contains_xy(hole, middle[:, 0], middle[:, 1])
        ends = np.flatnonzero(np.diff(np.concatenate(([0], there.astype(int), [0]))))
        for a, b in zip(ends[::2], ends[1::2]):
            # Strips beside a crossing lie in its ground all along.
            free[a:b] &= (b - a) * 0.25 > DEEP
    ends, result = np.flatnonzero(np.diff(np.concatenate(([0], free.astype(int), [0])))), []
    for a, b in zip(ends[::2], ends[1::2]):
        if (b - a) * 0.25 < 2 or shapely.dwithin(seen, shapely.points(middle[a:b]), 0.6).mean() < 0.4:
            continue
        borders = [shapely.simplify(shapely.LineString(side[a:b]), 0.03) for side in (low, high)]
        result.append((shapely.Polygon(np.vstack((shapely.get_coordinates(borders[0]), shapely.get_coordinates(borders[1])[::-1]))), borders))
    return result


def reaching(sides, road, others):
    """A strip that goes on up to what lies ahead of it: a crossing, a kerb, another way for bicycles. `sides` are its borders. Returns (ground, borders, how many of its ends lie in the open)."""
    sides, open_ = [shapely.get_coordinates(line) for line in sides], 0
    for _ in range(2):
        end = (sides[0][-1] + sides[1][-1]) / 2
        way = sum(side[-1] - shapely.get_coordinates(shapely.LineString(side).interpolate(-2.0))[0] for side in sides)
        way = way / max(np.hypot(*way), 1e-6)
        ray, here = shapely.LineString((end, end + way * AHEAD)), shapely.Point(end)
        hits = [here.distance(part) for part in (ray.difference(road), *(ray.intersection(other) for other in others if other.intersects(ray))) if not part.is_empty]
        if hits:
            sides = [np.vstack((side, side[-1] + way * min(hits))) if min(hits) > 0.05 else side for side in sides]
        open_ += not hits
        sides = [side[::-1] for side in sides]
    return shapely.Polygon(np.vstack((sides[0], sides[1][::-1]))), [shapely.LineString(side) for side in sides], open_


def leads_along(sides, road):
    """Whether a strip runs along the border of a street instead of across it."""
    outside = []
    for line, away in zip(sides, (-1.0, 1.0)):
        points, right, _ = streets.frame(line, np.arange(0.5, line.length, 1.0))
        points = points + right * away
        outside.append((~shapely.contains_xy(road, points[:, 0], points[:, 1])).mean())
    return max(outside) > FULL


def outline(piece, road, across_):
    """The long borders of red ground of any shape, as far as they lie on the street and no line of a crossing runs there."""
    ring = shapely.get_coordinates(piece.simplify(0.4).exterior)[:-1]
    way = np.roll(ring, -1, axis=0) - ring
    turn = [abs(math.remainder(math.atan2(*b[::-1]) - math.atan2(*a[::-1]), math.tau)) for a, b in zip(np.roll(way, 1, axis=0), way)]
    first = int(np.argmax(turn))
    ring, turn = np.roll(ring, -first, axis=0), turn[first:] + turn[:first]
    chains, chain = [], [ring[0]]
    for point, angle in zip(ring[1:], turn[1:]):
        chain.append(point)
        if angle > BENDS:
            chains.append(chain)
            chain = [point]
    chains.append(chain + [ring[0]])
    # Streets that end at the red ground belong to it.
    inside, result = road.union(piece).buffer(1.5).buffer(-2.0), []
    for chain in chains:
        side = shapely.LineString(chain)
        if side.length >= SIDE and not any(across_.geometries[k].intersection(side.buffer(1.0)).length > 0.4 * side.length for k in across_.query(side, predicate='dwithin', distance=1.0)):
            result += [part for part in shapely.get_parts(side.intersection(inside)) if part.geom_type == 'LineString' and part.length >= 1.5]
    return result


def coloured(network, whole, raw, painted, gone, across_, zones, lanes, seen):
    """
    `whole` are strips that cross the lanes of streets, `raw` is what else is red, `zones` the ground on which people cross and `lanes` that of lanes for bicycles: there a strip may end.
    `across_` is a tree of the lines for people who cross.
    Red asphalt: that of lanes with straight edges, and the rest where bicycles may be, as strips if it has the shape of one. The rules want broken lines on both sides of those that lead over a street, and a line
    beside those that run along one: ([shapes], [(style, line)], [ground on which those lines say everything]).
    """
    edges = [edge for edge in network['edges'] if edge['level'] == 0 and edge['rank'] >= 1]
    ground = [edge['axis'].buffer(edge['half'], quad_segs=3) for edge in edges]
    street_tree, lane_tree = STRtree(ground), STRtree(gone) if gone else None
    ways = [path['line'] for path in network['paths'] if path['kind'] == 'cycleway' or path['shared'] or path['sub'] == 'cycle_crossing'] + [line for _, line in cycle.facilities()]
    way_tree = STRtree(ways)
    # Any path that leads through red paint from one end to the other makes it a crossing, even if the map does not tell that bicycles use it.
    foot_tree = STRtree([path['line'] for path in network['paths'] if path['sub'] != 'steps'])
    leads = lambda part: any(foot_tree.geometries[k].intersection(part).length > 0.7 * cycle.direction(part)[1] for k in foot_tree.query(part, predicate='intersects'))
    arms = Counter(edge[end] for edge in edges for end in ('a', 'b'))
    knots = STRtree([shapely.Point(edge['line'].coords[0 if end == 'a' else -1]).buffer(edge['half'] + 6) for edge in edges for end in ('a', 'b') if arms[edge[end]] > 2])
    result, lines, told, tally, grown = list(painted), [], [], Counter(), []
    # A strip also ends at a broken line that the photo shows across it.
    others, zone_tree, open_ends = [*zones, *lanes, *seen], STRtree(zones), 0
    other_tree = STRtree(others)
    for k, shape in enumerate([*whole, *raw]):
        near = lane_tree.query(shape, predicate='intersects') if lane_tree and k >= len(whole) else []
        rest = shape.difference(shapely.union_all([gone[k] for k in near])) if len(near) else shape
        for part in shapely.get_parts(rest):
            if part.geom_type != 'Polygon' or part.area < 3 or len(near) and part.buffer(-0.4).is_empty:
                continue
            under = street_tree.query(part, predicate='intersects')
            road = shapely.union_all([ground[k] for k in under]) if len(under) else shapely.Polygon()
            on = part.intersection(road).area / part.area
            beside = way_tree.query(part, predicate='dwithin', distance=1.5)
            # Beside the streets only along a path for bicycles, and on them no red cars.
            led = len(beside) > 0 or leads(part)
            if (on < 0.5 or cycle.direction(part)[1] < CAR) and not led:
                continue
            strip_ = straightened(part, [*(ways[k] for k in beside), *(edges[k]['line'] for k in under)])
            if strip_ is not None and not led and not len(way_tree.query(part, predicate='dwithin', distance=4)) and not any(edges[k]['bikes'][side][0] for k in under for side in (0, 1)):
                if strip_.low.length < ALONE or not any(more >= PLAIN and gloss <= GLOSS and uneven <= EVEN for more, _, gloss, uneven in hues(strip_.shape)):
                    tally['no way for bicycles'] += 1
                    continue
            if strip_ is None:
                tally['no strip'] += 1
                for box in box_of(part):
                    result.append(box)
                    # Broad crossings have broken lines on both sides as well, unless they were read already.
                    corners = shapely.get_coordinates(box)
                    if box.intersection(road).area < (0.6 if len(corners) == 5 else 0.3) * box.area:
                        continue
                    if len(corners) != 5:
                        if box.area > 8:
                            told.append(box)
                            near_ = shapely.union_all([ground[n] for n in street_tree.query(box, predicate='dwithin', distance=4)])
                            lines += [('cycle_furt', side) for side in outline(box, near_, across_)]
                        continue
                    sides = sorted((shapely.LineString(corners[k:k + 2]) for k in range(4)), key=lambda side: -side.length)[:2]
                    if sides[0].length < 4 or sides[0].length < 1.25 * box.area / sides[0].length:
                        continue
                    told.append(box)
                    lines += [('cycle_furt', side) for side in sides if not any(across_.geometries[k].intersection(side.buffer(1.0)).length > 0.4 * side.length for k in across_.query(side, predicate='dwithin', distance=1.0))]
                continue
            shape_, borders = strip_.shape, (strip_.low, strip_.high)
            crosses = strip_.low.length < CROSSING or not leads_along(borders, road)
            if crosses:
                # Another strip may have grown over this one already.
                if told and shapely.union_all([other for other in told if other.intersects(shape_)]).intersection(shape_).area > 0.6 * shape_.area:
                    tally['told already'] += 1
                    continue
                longer, sides = strip_.grown()
                if longer.is_valid and not any(other.intersection(longer).area > 0.5 for other in [*told, *painted] if other.intersects(longer)):
                    grown.append(sides[0].length - strip_.low.length)
                    shape_, borders = longer, sides
                around = shape_.buffer(AHEAD + 1)
                wider = shapely.union_all([ground[n] for n in street_tree.query(around, predicate='intersects')])
                longer, sides, open_ = reaching(borders, wider, [others[n] for n in other_tree.query(around, predicate='intersects') if others[n].intersection(shape_).area < 0.3 * others[n].area or others[n].area == 0])
                open_ends += open_
                if longer.is_valid:
                    shape_, borders = longer, sides
                for piece, sides in between(borders, [zones[n] for n in zone_tree.query(shape_, predicate='intersects')], part):
                    result.append(piece)
                    told.append(piece)
                    lines += [('cycle_furt', side) for side in sides]
            else:
                result.append(shape_)
                told.append(shape_)
                # A lane that the map does not know. Its lines are only broken where another street leads off, and the kerb needs none beside it.
                for border in borders:
                    crossing = shapely.union_all([knots.geometries[k] for k in knots.query(border, predicate='intersects')])
                    lines += [('cycle_furt', border.intersection(crossing)), ('cycle_solid', border.difference(crossing).intersection(road.buffer(-0.5)))]
            tally['strip'] += 1
    print('red asphalt outside of lanes', dict(tally), 'of these', sum(more > 0 for more in grown), 'longer than the map lets them be, by', round(sum(grown)), 'm,', open_ends, 'ends in the open', flush=True)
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
