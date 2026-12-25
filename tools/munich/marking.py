"""What is painted on the streets, line by line. strokes.py saw where white strokes lie on the photos; here they become lines with a pattern: solid, or broken with strokes and gaps of a certain length.

Every street says which lines the rules want on it (streets.paint_lines). Those between lanes and between the directions are read from end to end by their rhythm (rows.py): map and rules say that they run
through, the photo says where. Of the others, at the edges, only what is really there gets painted where the photo shows the street, just where it lies. Where a tree, a shadow or a car hides it, the line goes on as
before and after, and where nothing was seen at all, as the rules want it. Lines that no rule asks for, beside tram tracks, parked cars or hatched areas, are taken from the photo.

`python3 marking.py` reads <cache>/network.pickle and <cache>/strokes.pickle and writes <cache>/markings.pickle for bake.py."""
import math
import os
import pickle
import time
from collections import Counter, defaultdict

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from shapely import STRtree

import area
import arrows
import comb
import cycle
import kerb
import rows
import streets
import strokes
import survey
import workers
from area import CACHE
from comb import PATTERNS

CELL = arrows.CELL
# A stroke looks a little longer on the photo than it is.
LONGER = 0.45
# So far outside of its ends a street is thought to go on straight, to see lines that cross from one street into the next.
MORE = 16.0


class Photo:
    """Which places the photos show."""

    def __init__(self, found):
        self.open = {cell: np.unpackbits(bits).reshape(CELL, CELL).astype(bool) for cell, (_, bits, _) in found.items()}

    def at(self, points):
        """1 where bare asphalt is to be seen, 0 where something hides it, not a number where there is no photo."""
        place = survey.to_grid(points)
        cells = np.floor(place / CELL).astype(int)
        within = np.minimum((place - cells * CELL).astype(int), CELL - 1)
        result = np.full(len(points), np.nan)
        for cell in {tuple(c) for c in cells.tolist()}:
            seen = self.open.get(cell)
            if seen is not None:
                mine = (cells == cell).all(axis=1)
                result[mine] = seen[within[mine, 1], within[mine, 0]]
        return result


def extended(line):
    """A line that goes on straight at both ends."""
    c = shapely.get_coordinates(line)
    first, last = c[0] - c[min(1, len(c) - 1)], c[-1] - c[max(len(c) - 2, 0)]
    first, last = first / max(np.hypot(*first), 1e-6), last / max(np.hypot(*last), 1e-6)
    return shapely.LineString(np.vstack((c[0] + first * MORE, c, c[-1] + last * MORE)))


def beside(line, points):
    """Points in the frame of a line: metres along it and to its right."""
    s = shapely.line_locate_point(line, shapely.points(points))
    foot, normal = kerb.frame(line, s)
    return s, ((points - foot) * normal).sum(axis=1)


TOWN = ('lane', 'warn', 'junction_line', 'cycle_line', 'guide')
# Names of lines without gaps.
SOLID = ('centre_solid', 'lane_solid', 'edge', 'motorway_edge', 'motorway_left', 'rural_edge', 'cycle_solid')
# From sample to sample along a line, in metres.
FINE = 0.2


def rhythm(starts, ends, names, seen=None):
    """The pattern that explains best where paint lies along a line: (name or `solid`, how much of the line it explains, where its first stroke begins). `seen` tells which samples from the first start on
    were to be seen."""
    low, high = starts[0], ends[-1]
    s = np.arange(low, high, FINE) + FINE / 2
    k = np.searchsorted(starts, s, side='right') - 1
    paint = s < ends[np.maximum(k, 0)]
    use = np.ones(len(s), dtype=bool) if seen is None else seen[:len(s)] | paint
    total = max(use.sum(), 1)
    best = ('solid', float(paint[use].sum()) / total - 0.02, low)
    for name in names:
        stroke, gap = PATTERNS[name]
        if high - low < 1.3 * stroke + gap:
            continue
        for stretch in (0.97, 0.985, 1, 1.015, 1.03):
            period = (stroke + gap) * stretch
            phases = np.arange(0, period, 0.25)
            there = (s[None, :] - low - phases[:, None]) % period < stroke * stretch
            fits = ((there == paint) & use).sum(axis=1) / total - 0.3 * abs(stretch - 1)
            n = int(fits.argmax())
            if fits[n] > best[1]:
                first = low + phases[n]
                best = (name, float(fits[n]), first - period if first - period > low - stroke / 2 else first)
    return best


class Line:
    """Strokes that belong together, in the frame of a street: metres along it, metres to its right."""

    def __init__(self, parts, share, names=TOWN, seen=None):
        self.parts = parts  # Rows of start, end along the street, and the offsets there, in order.
        # Strokes that touch are one.
        begins = np.concatenate(([True], parts[1:, 0] - np.maximum.accumulate(parts[:-1, 1]) > 0.5))
        first = np.flatnonzero(begins)
        low, high = parts[first, 0], np.maximum.reduceat(parts[:, 1], first)
        starts, ends = low + LONGER / 2, np.maximum(high - LONGER / 2, low + LONGER / 2 + 0.1)
        self.runs, self.starts, self.ends = len(first), starts, ends
        self.low, self.high = float(starts[0]), float(ends[-1])
        lengths = ends - starts
        self.span = self.high - self.low
        self.paint = float(lengths.sum())
        self.covered = self.paint / max(self.span, 0.1)
        weight = parts[:, 1] - parts[:, 0] + 0.01
        self.share = float((share * weight).sum() / weight.sum())
        self.offset = float((parts[:, 2:].mean(axis=1) * weight).sum() / weight.sum())
        name, fit, self.first = rhythm(starts, ends, names, None if seen is None else seen(self))
        self.fit = fit
        strokes_ = self.runs if name == 'solid' else self.span / sum(PATTERNS[name])
        good = self.span > 3.2 and fit > 0.72 if name == 'solid' else fit > 0.8 and (strokes_ > 1.6 and fit > 0.9 or strokes_ > 2.3)
        self.style = name if good else None

    def course(self):
        """The offset along the way as places and offsets, without the trembling of single strokes."""
        s, o = self.parts[:, :2].ravel(), self.parts[:, 2:].ravel()
        if len(s) == 2 or self.span < 6:
            slope, base = np.polyfit(s, o, 1) if self.span > 2 else (0, o.mean())
            return np.array([self.low, self.high]), np.array([base + slope * self.low, base + slope * self.high])
        knots = np.linspace(self.low, self.high, max(round(self.span / 14), 1) + 1)
        # Least squares over hats, with some stiffness.
        k = np.clip(np.searchsorted(knots, s, side='right') - 1, 0, len(knots) - 2)
        t = (s - knots[k]) / (knots[k + 1] - knots[k])
        a = np.zeros((len(s), len(knots)))
        a[np.arange(len(s)), k], a[np.arange(len(s)), k + 1] = 1 - t, t
        rows = [a]
        if len(knots) > 2:
            rows.append(0.8 * (np.eye(len(knots) - 2, len(knots)) - 2 * np.eye(len(knots) - 2, len(knots), 1) + np.eye(len(knots) - 2, len(knots), 2)))
        whole = np.vstack(rows)
        value = np.linalg.lstsq(whole, np.concatenate((o, np.zeros(len(whole) - len(o)))), rcond=None)[0]
        return knots, value


def lines_of(edge, near, photo):
    """The lines that lie along a street. `near` are the strokes around it (x0, y0, x1, y1, share, bent). Returns lines, which strokes they use, and which ones are parts of arrows."""
    line = extended(edge['line'])
    length = edge['line'].length
    s, o = beside(line, near[:, :4].reshape(-1, 2).astype(float))
    s, o = s.reshape(-1, 2) - MORE, o.reshape(-1, 2)
    turned = s[:, 0] > s[:, 1]
    s[turned], o[turned] = s[turned][:, ::-1], o[turned][:, ::-1]
    real = np.hypot(near[:, 2] - near[:, 0], near[:, 3] - near[:, 1])
    way = s[:, 1] - s[:, 0]
    low, high = edge['off'] - edge['half'] - 0.2, edge['off'] + edge['half'] + 0.2
    middle, aside = s.mean(axis=1), o.mean(axis=1)
    arrow = np.zeros(len(near), dtype=bool)
    for way_, foot, lane, _, size in edge['arrows']:
        at, off = (foot + size / 2, edge['mid'] + (lane + 0.5) * edge['lane']) if way_ == 0 else (length - foot - size / 2, edge['mid'] - (lane + 0.5) * edge['lane'])
        arrow |= (np.abs(middle - at) < size / 2 + 0.3) & (np.abs(aside - off) < 0.8) & (real < size + 1)
    use = np.flatnonzero(~arrow & (way > 0.85 * real) & (np.abs(o[:, 1] - o[:, 0]) < 0.1 * way + 0.14) & (s[:, 1] > -6) & (s[:, 0] < length + 6) & (o.min(axis=1) > low) & (o.max(axis=1) < high))
    arrow = np.flatnonzero(arrow)
    if not len(use):
        return [], [], arrow
    frame = np.column_stack((s[use, 0], o[use, 0], s[use, 1], o[use, 1]))
    names = (*comb.expected(edge), 'cycle_line', *(('guide',) if edge['town'] else ()))

    def seen(item):
        places = np.clip(np.arange(item.low, item.high, FINE) + FINE / 2, 0, length)
        points, normals = kerb.frame(edge['line'], places)
        return photo.at(points + normals * item.offset) == 1
    found, used = [], []
    for chain in strokes.chains(frame):
        ids = np.array([number for number, _ in chain])
        parts = frame[ids][:, [0, 2, 1, 3]]
        order = np.argsort(parts[:, 0])
        parts, ids = parts[order], ids[order]
        if len(parts) > 1:
            parts[1:, 0] = np.maximum(parts[1:, 0], np.maximum.accumulate(parts[:, 1])[:-1])
            parts[:, 1] = np.maximum(parts[:, 1], parts[:, 0] + 0.01)
        found.append(Line(parts, near[use[ids], 4], names, seen))
        # What lies beyond the ends of this street belongs to the next one as well.
        at = parts[:, :2].mean(axis=1)
        used.append(use[ids[(at > 0) & (at < length)]])
    return found, used, arrow


# How far a line may lie from where the rules want it, and still be meant.
NEAR = 0.75
# Holes in a line that is to be seen are gaps in the paint only if they are longer than this.
HOLE = 13.0
# So far from the edge of the asphalt a bright line may be a kerb.
KERB = 0.55
# A line without gaps that begins and ends on open asphalt within so many metres is a seam, unless it shines like fresh paint.
CRUMB, FRESH = 12.0, 0.3
# Kerbs and crash barriers run so close beside a line at the edge.
BESIDE = 1.25
# Lines without gaps that no rule asks for have to shine that much. In small streets they are kerbs and gutters as a rule.
SHINES, GLARES = 0.25, 0.8


def reach(edge):
    """From where to where lines go where nobody sees them: up to the junctions, or to where drivers wait."""
    length = edge['line'].length
    limits = []
    for end in (0, 1):
        control = edge['control'][end]
        if control in (1, 2, 4) and not (end == 0 and edge['oneway']):
            limits.append(edge['stop'][end])
        else:
            limits.append(0 if control == 3 or edge['kind'] == 'motorway' or edge['clear'][end] < 1 else edge['clear'][end] + 0.8)
    return limits[0], length - limits[1]


def joined(lines, photo, edge, name, offset):
    """What the photo says about one line that the rules want: [(start, end, style, places, offsets, start of the first stroke)] with style None where the asphalt is bare. What is missing in between was
    not to be seen."""
    line, length = edge['line'], edge['line'].length
    result = []
    lines = sorted(lines, key=lambda item: item.low)
    own = {'solid': name if name in SOLID else 'edge'}
    for item in lines:
        style = own.get(item.style, item.style) or name
        gap = PATTERNS[item.style][1] if item.style in PATTERNS else 0.5
        low, high = max(item.low - gap, 0 if item.low - gap > 1 else -0.01), min(item.high + gap, length)
        if result and low < result[-1][1]:
            low = min(max(result[-1][1], item.low - 0.5), item.high - 0.5)
        if high - max(low, 0) < 0.5:
            continue
        places, offsets = item.course()
        result.append([max(low, 0), high, style, places, offsets, max(item.first, 0) if item.style in PATTERNS else max(item.low, 0), item.share])
    # What lies between them, before the first and behind the last.
    whole = []
    at = 0.0
    first, last = reach(edge)
    for k in range(len(result) + 1):
        until = result[k][0] if k < len(result) else length
        before, after = result[k - 1] if k else None, result[k] if k < len(result) else None
        if until - at > 0.5:
            s = np.arange(at + 0.5, until, 1.0)
            aside = np.full(len(s), offset) if not result else np.interp(s, *map(np.concatenate, zip(*((item[3], item[4]) for item in result))))
            points, normals = kerb.frame(line, s)
            seen = photo.at(points + normals * aside[:, None])
            share = float(np.nan_to_num(seen, nan=0.0).mean())
            if share > 0.6 and until - at > HOLE:
                whole.append([at, until, None, None, None, 0.0, 0.0])
            elif before and after and before[2] == after[2] and until - at < 60:
                # It goes on behind a tree as it began.
                before[1] = until
                before[3], before[4] = np.concatenate((before[3], after[3][:1])), np.concatenate((before[4], after[4][:1]))
            elif (before or after) and until - at < (22 if share > 0.6 else 45):
                source = before or after
                if source is before:
                    before[1] = max(before[1], min(until, last))
                else:
                    until = min(after[0], max(at, first))
                    period = sum(PATTERNS[after[2]]) if after[2] in PATTERNS else 1
                    after[5] -= math.floor(max(after[5] - until, 0) / period) * period if after[2] in PATTERNS else after[5] - until
                    after[0] = until
        if after:
            whole.append(after)
            at = after[1]
    kept = []
    for k, item in enumerate(whole):
        if item[2] in SOLID and item[1] - item[0] < CRUMB and item[6] < FRESH and 0 < k < len(whole) - 1 and whole[k - 1][2] is None and whole[k + 1][2] is None:
            item = [*item[:2], None, None, None, 0.0, 0.0]
        if kept and item[2] is None and kept[-1][2] is None:
            kept[-1][1] = item[1]
        else:
            kept.append(item)
    return [item[:6] for item in kept]


def on_rows(edge, rowed, near):
    """Which strokes lie on the lines that were read from end to end."""
    s, o = beside(edge['line'], near[:, :4].reshape(-1, 2).astype(float))
    s, o = s.reshape(-1, 2), o.reshape(-1, 2)
    on = np.zeros(len(near), dtype=bool)
    for spans in rowed.values():
        seen = [span for span in spans if span[2]]
        if seen:
            low, high = min(span[0] for span in seen), max(span[1] for span in seen)
            on |= (np.abs(o - np.interp(s, seen[0][3], seen[0][4])) < 0.4).all(axis=1) & (s.max(axis=1) > low - 1) & (s.min(axis=1) < high + 1)
    return on


def street(edge, near, photo, rowed):
    """The paint of one street: what is known about each line that the rules want, lines beyond them, and which strokes are explained by that. `rowed` holds the lines that were read from end to end already."""
    if edge['line'].length < 6:
        return {}, [], []
    lines, used, arrow = lines_of(edge, near, photo)
    good = [k for k, item in enumerate(lines) if item.style or item.paint > 3]
    rules = streets.wanted(edge)
    known, taken = {}, set()
    groups = defaultdict(list)
    for k, (name, what, offset, sure) in enumerate(rules):
        # The two lines in the middle of wide streets are one on the photo. Where the rules know no line at the edge, a kerb must not pass for one.
        if k not in rowed and (sure or what not in ('left', 'right')):
            groups[what, 0 if what == 'mid' else k].append(k)
    others = [(span[0], span[1], span[3], span[4]) for spans in rowed.values() for span in spans if span[2]]
    places = [(what, members, float(np.mean([rules[k][2] for k in members]))) for (what, _), members in groups.items()]
    claims = defaultdict(list)
    for k in good:
        item = lines[k]
        if not places:
            break
        far = [abs(item.offset - offset) for _, _, offset in places]
        n = int(np.argmin(far))
        # Broken lines in the middle of a street are meant even where the map is a metre off.
        free = 1.2 if places[n][0] == 'mid' and (len(places) == 1 or item.style in PATTERNS) else NEAR
        if far[n] < min(free, 0.36 * edge['lane'] + 0.2):
            claims[n].append(k)
    solid = [k for k in good if lines[k].style == 'solid']

    def outer(k, others):
        """Whether a line without gaps runs close beside another one, on the side of the kerb."""
        item = lines[k]
        return item.style == 'solid' and any(m != k and lines[m].style in ('solid', None) and 0.45 < abs(item.offset - lines[m].offset) < BESIDE and abs(item.offset - edge['off']) > abs(lines[m].offset - edge['off'])
                                             and (item.offset - edge['off']) * (lines[m].offset - edge['off']) > 0 and min(item.high, lines[m].high) - max(item.low, lines[m].low) > 0.4 * item.span for m in others)
    for n, (what, members, offset) in enumerate(places):
        # Of lines side by side the longer one is meant, or the one that is not the kerb.
        chosen = []
        for k in sorted(claims[n], key=lambda k: -lines[k].paint * (1.5 if lines[k].style else 1) * (0.4 if outer(k, [m for m in solid if lines[m].share > 0.7 * lines[k].share]) else 1)):
            if all(min(lines[k].high, lines[m].high) - max(lines[k].low, lines[m].low) < 1.5 for m in chosen):
                chosen.append(k)
        sure = rules[members[0]][3]
        seen = sum(lines[k].paint for k in chosen)
        if not sure and seen < max(6, 0.12 * edge['line'].length):
            continue
        found = joined([lines[k] for k in chosen], photo, edge, rules[members[0]][0], offset)
        for k in members:
            aside = rules[k][2] - offset
            known[k] = [(low, high, style, at, None if off is None else off + aside, first) for low, high, style, at, off, first in found]
        taken.update(chosen)
    extra, kerbs = [], []
    low, high = edge['off'] - edge['half'] + KERB, edge['off'] + edge['half'] - KERB
    for k in good:
        item = lines[k]
        if k in taken or item.style is None or not low < item.offset < high or item.high < 0 or item.low > edge['line'].length:
            continue
        total = item.paint
        if item.style == 'solid' and (item.span < 8 or item.share < (SHINES if edge['rank'] > 2 else GLARES)) or item.style != 'solid' and (item.runs < 3 or item.share < 0.08) or total < 4:
            continue
        if item.style == 'solid' and edge['rank'] >= 7 and abs(item.offset - edge['mid'] - (edge['fore'] - edge['back']) * edge['lane'] / 2) < (edge['fore'] + edge['back']) * edge['lane'] / 2 - 0.5:
            # A seam: on fast roads nobody paints a line into a lane.
            continue
        # A line right beside another one is its shadow, or the kerb.
        middle = (item.low + item.high) / 2
        if any(abs(item.offset - lines[m].offset) < 0.5 and min(item.high, lines[m].high) - max(item.low, lines[m].low) > 0.5 * item.span for m in taken) or outer(k, taken) \
                or any(begin < middle < end and abs(item.offset - np.interp(middle, places_, offsets_)) < 0.6 for begin, end, places_, offsets_ in others):
            kerbs.append(k)
            continue
        extra.append(({'solid': 'edge'}.get(item.style, item.style), max(item.low, 0), min(item.high, edge['line'].length), *item.course(), max(item.first, 0) if item.style in PATTERNS else max(item.low, 0)))
        taken.add(k)
    return known, extra, [arrow, *(used[k] for k in [*taken, *kerbs])]


def walked(chain, parts):
    """The ends of strokes that go on as each other, in order, as points and as metres along the way."""
    points, s = [], [0.0]
    for number, back in chain:
        x0, y0, x1, y1 = parts[number, :4].astype(float)
        points += [(x1, y1), (x0, y0)] if back else [(x0, y0), (x1, y1)]
    points = np.array(points)
    s = np.concatenate(([0.0], np.cumsum(np.hypot(*np.diff(points, axis=0).T))))
    return points, s


def smooth(points):
    """A line through the ends of strokes: straight if they allow it, otherwise in a soft bend."""
    middle = points.mean(axis=0)
    _, _, axes = np.linalg.svd(points - middle, full_matrices=False)
    t, off = (points - middle) @ axes[0], (points - middle) @ axes[1]
    if t[0] > t[-1]:
        t, axes = -t, -axes
        off = (points - middle) @ axes[1]
    low, high = t.min(), t.max()
    for degree in (1, 2, 3):
        if len(points) <= degree + 1 and degree > 1:
            break
        course = np.polyfit(t, off, degree)
        if np.abs(np.polyval(course, t) - off).max() < 0.22 or degree == 3:
            at = np.array([low, high]) if degree == 1 else np.linspace(low, high, max(int((high - low) / 2), 3))
            return middle + at[:, None] * axes[0] + np.polyval(course, at)[:, None] * axes[1]
    return points[[0, -1]]


def heading(points):
    return math.atan2(points[-1, 1] - points[0, 1], points[-1, 0] - points[0, 0])


class Street:
    """The streets around a place, to ask which way they run and where their asphalt ends."""

    def __init__(self, edges):
        self.edges = edges
        self.axes = [edge['axis'] for edge in edges]
        self.tree = STRtree(self.axes)
        self.ground = shapely.union_all([axis.buffer(edge['half'], quad_segs=3) for axis, edge in zip(self.axes, edges)], grid_size=0.01)
        self.rim = self.ground.boundary

    def across(self, points):
        """How much a line runs across the most important street that it lies on, from 0 to 1."""
        middle = shapely.Point(points.mean(axis=0))
        on = [k for k in self.tree.query(middle, predicate='dwithin', distance=12) if self.axes[k].distance(middle) < self.edges[k]['half'] + 0.5]
        if not on:
            return None
        k = max(on, key=lambda k: (self.edges[k]['rank'], self.edges[k]['line'].length))
        at = self.axes[k].project(middle)
        a, b = self.axes[k].interpolate(max(at - 1, 0)), self.axes[k].interpolate(at + 1)
        return abs(math.sin(math.atan2(b.y - a.y, b.x - a.x) - heading(points)))


class Tracks:
    """Where people cycle beside the streets, and which way."""

    def __init__(self, network):
        known = [(line, 2.1 if kind == 'beside' else 1.6) for kind, line, level in cycle.known_lines(network) if level == 0]
        self.lines, self.half = [line for line, _ in known], [half for _, half in known]
        self.tree = STRtree(self.lines) if self.lines else None

    def along(self, points):
        """Whether a line lies on such a track and runs along it."""
        if not self.lines:
            return False
        middle = shapely.Point(points.mean(axis=0))
        for k in self.tree.query(middle, predicate='dwithin', distance=4):
            if self.lines[k].distance(middle) < self.half[k]:
                at = self.lines[k].project(middle)
                a, b = self.lines[k].interpolate(max(at - 1, 0)), self.lines[k].interpolate(at + 1)
                if abs(math.sin(math.atan2(b.y - a.y, b.x - a.x) - heading(points))) < 0.2:
                    return True
        return False


def hatched(parts):
    """Groups of at least three strokes side by side, as on areas that nobody may drive on: numbers of the strokes."""
    ends = parts[:, :4].astype(float).reshape(-1, 2, 2)
    way = ends[:, 1] - ends[:, 0]
    length = np.hypot(*way.T)
    use = np.flatnonzero((length > 1.5) & (length < 11) & (parts[:, 4] > 0.09) & (parts[:, 5] < 0.16))
    if len(use) < 3:
        return []
    middle, unit = ends[use].mean(axis=1), way[use] / length[use, None]
    pairs = cKDTree(middle).query_pairs(4.6, output_type='ndarray')
    if not len(pairs):
        return []
    a, b = pairs.T
    d = middle[b] - middle[a]
    turn = np.abs(unit[a][:, 0] * unit[b][:, 1] - unit[a][:, 1] * unit[b][:, 0])
    apart = np.abs(d[:, 0] * unit[a][:, 1] - d[:, 1] * unit[a][:, 0])
    along = np.abs((d * unit[a]).sum(axis=1))
    shorter, longer = np.minimum(length[use][a], length[use][b]), np.maximum(length[use][a], length[use][b])
    good = (turn < 0.16) & (apart > 1.0) & (apart < 3.6) & (along < 0.75 * longer) & (shorter > 0.45 * longer)
    count = len(use)
    graph = csr_matrix((np.ones(good.sum()), (a[good], b[good])), shape=(count, count))
    groups, label = connected_components(graph, directed=False)
    size = np.bincount(label, minlength=groups)
    return [use[label == k] for k in np.flatnonzero(size >= 3)]


def striped(parts):
    """Zebra crossings: at least four strokes of the same length side by side, about a metre from one to the next. Numbers of the strokes of each."""
    ends = parts[:, :4].astype(float).reshape(-1, 2, 2)
    way = ends[:, 1] - ends[:, 0]
    length = np.hypot(*way.T)
    use = np.flatnonzero((length > 1.7) & (length < 6.5) & (parts[:, 4] > 0.09))
    if len(use) < 4:
        return []
    middle, unit = ends[use].mean(axis=1), way[use] / length[use, None]
    pairs = cKDTree(middle).query_pairs(1.8, output_type='ndarray')
    if not len(pairs):
        return []
    a, b = pairs.T
    d = middle[b] - middle[a]
    turn = np.abs(unit[a][:, 0] * unit[b][:, 1] - unit[a][:, 1] * unit[b][:, 0])
    apart = np.abs(d[:, 0] * unit[a][:, 1] - d[:, 1] * unit[a][:, 0])
    along = np.abs((d * unit[a]).sum(axis=1))
    # Two photos may both show the same stripe.
    good = (turn < 0.14) & ((apart < 0.3) | (apart > 0.7) & (apart < 1.45)) & (along < 0.8) & (np.abs(length[use][a] - length[use][b]) < 0.4 * length[use][a])
    count = len(use)
    groups, label = connected_components(csr_matrix((np.ones(good.sum()), (a[good], b[good])), shape=(count, count)), directed=False)
    found = []
    for k in np.flatnonzero(np.bincount(label, minlength=groups) >= 4):
        ids = np.flatnonzero(label == k)
        forward = unit[ids[np.argmax(length[use][ids])]]
        off = np.sort((middle[ids] - middle[ids[0]]) @ np.array((-forward[1], forward[0])))
        off = off[np.concatenate(([True], np.diff(off) > 0.4))]
        gaps = np.diff(off)
        if len(off) >= 4 and 0.8 < np.median(gaps) < 1.3 and np.mean(np.abs(gaps - np.median(gaps)) < 0.25) >= 0.6:
            found.append(use[ids])
    return found


# No bar of a hatched area is longer.
LONG = 11.0


def loose(parts, ground, stops, tracks):
    """Lines that belong to no street: where people and bicycles cross, broken lines that lead over a junction, on tracks for bicycles, hatched areas. [(style, points)]"""
    result = []
    if len(parts) < 2:
        return result
    left = np.ones(len(parts), dtype=bool)
    lines = []
    for chain in strokes.chains(parts):
        ids = np.array([number for number, _ in chain])
        points, s = walked(chain, parts)
        item = Line(np.column_stack((s[::2], s[1::2], np.zeros(len(ids)), np.zeros(len(ids)))), parts[ids, 4])
        # Whatever is covered for the most part is a line of short strokes, as beside a crossing.
        item.whole = item.covered > 0.66
        if item.span < 3 or item.share < 0.09 or not item.whole and (item.runs < 3 or item.covered < 0.2):
            continue
        lines.append((item, smooth(points), ids, s))
    middles = [shapely.LineString(points) for _, points, _, _ in lines]
    tree = STRtree(middles) if middles else None
    for k, (item, points, ids, s) in enumerate(lines):
        if item.whole and item.span > LONG:
            left[ids] = False
        where = ground.across(points)
        if where is None:
            # Beyond the streets only what shines like paint, and runs along a track.
            if item.share > FRESH and item.span > (6 if item.whole else 9) and tracks.along(points):
                way = shapely.LineString(points)
                scale = way.length / max(s[-1], 0.1)
                for a, b in [(0, s[-1])] if item.whole else zip(item.starts, item.ends):
                    if b - a > 0.6:
                        result.append(('edge', shapely.get_coordinates(shapely.line_interpolate_point(way, np.array([a, b]) * scale)) if not item.whole or len(points) == 2 else points))
                left[ids] = False
            continue
        # The edge of the pavement is bright as well.
        rim = np.mean(shapely.distance(shapely.points(np.linspace(points[0], points[-1], 6)), ground.rim) < KERB) > 0.6
        turn = heading(points)
        partner = any(other != k and abs(math.sin(heading(lines[other][1]) - turn)) < 0.14 and 1.1 < shapely.distance(shapely.Point(points.mean(axis=0)), middles[other]) for other in tree.query(middles[k], predicate='dwithin', distance=5.5))
        bar = any(shapely.LineString(stop).distance(shapely.Point(points.mean(axis=0))) < 1.3 and abs(math.sin(heading(stop) - turn)) < 0.25 for stop in stops)
        if bar:
            left[ids] = False
            continue
        if item.whole:
            across = where > 0.55
            if rim and not (across and partner) or item.span < (3.2 if partner and across else 5 if across else 6) or item.share < (SHINES if not across else 0.09 if partner else 0.12):
                continue
            result.append(('furt' if across else 'edge', points))
        elif not rim or item.share > 0.15:
            # Broken lines that lead over a junction bend, so each stroke lies where it was seen.
            way = shapely.LineString(points)
            scale = way.length / max(s[-1], 0.1)
            for a, b in zip(item.starts, item.ends):
                if b - a > 0.6:
                    result.append(('edge', shapely.get_coordinates(shapely.line_interpolate_point(way, np.array([a, b]) * scale))))
        else:
            continue
        left[ids] = False
    rest = np.flatnonzero(left)
    for group in hatched(parts[rest]):
        for number in rest[group]:
            ends = parts[number, :4].astype(float).reshape(2, 2)
            result.append(('bar', ends))
    return result


def apart(free, lines):
    """Loose lines without those that run close beside a line that is painted already: they are that line, seen a little aside, or its shadow."""
    tree, result = STRtree(lines), []
    for style, points in free:
        if style == 'edge':
            line = shapely.LineString(points)
            places, close = shapely.line_interpolate_point(line, np.linspace(0.1, 0.9, 5), normalized=True), np.zeros(5, dtype=bool)
            for k in tree.query(line, predicate='dwithin', distance=0.8):
                close |= shapely.distance(lines[k], places) < 0.8
            if close.mean() > 0.6:
                continue
        result.append((style, points))
    return result


def crosswise(free, edges):
    """Loose lines without thick strokes that lie along a street: they are the shafts of arrows that nobody recognised. Three side by side are the stripes of a crossing."""
    bars = [k for k, (style, _) in enumerate(free) if style == 'bar']
    if not bars:
        return free
    ends = np.array([(free[k][1][0], free[k][1][-1]) for k in bars], dtype=float)
    ways = ends[:, 1] - ends[:, 0]
    ways /= np.maximum(np.hypot(*ways.T), 1e-6)[:, None]
    middles = ends.mean(axis=1)
    roads = [edge['line'] for edge in edges if edge['level'] >= 0 and edge['rank'] >= 1]
    own, road = STRtree(roads).query_nearest(shapely.points(middles), max_distance=12, all_matches=False)
    lines = np.array(roads, dtype=object)[road]
    at = shapely.line_locate_point(lines, shapely.points(middles[own]))
    along = shapely.get_coordinates(shapely.line_interpolate_point(lines, at + 1)) - shapely.get_coordinates(shapely.line_interpolate_point(lines, np.maximum(at - 1, 0)))
    along /= np.maximum(np.hypot(*along.T), 1e-6)[:, None]
    lost = np.zeros(len(bars), dtype=bool)
    lost[own] = np.abs((along * ways[own]).sum(axis=1)) > math.cos(math.radians(20))
    a, b = cKDTree(middles).query_pairs(3.2, output_type='ndarray').reshape(-1, 2).T
    gap = middles[b] - middles[a]
    beside, ahead = np.abs(gap[:, 0] * ways[a, 1] - gap[:, 1] * ways[a, 0]), np.abs((gap * ways[a]).sum(axis=1))
    same = (np.abs((ways[a] * ways[b]).sum(axis=1)) > 0.95) & (beside > 0.6) & (beside < 2.4) & (ahead < 2)
    _, group = connected_components(csr_matrix((np.ones(same.sum()), (a[same], b[same])), shape=(len(bars), len(bars))), directed=False)
    lost &= np.bincount(group)[group] < 3
    gone = {bars[k] for k in np.flatnonzero(lost)}
    return [line for k, line in enumerate(free) if k not in gone]


W = {}
# What the lines are read from, and by which programs.
INPUTS = [os.path.join(CACHE, name) for name in ('network.pickle', 'strokes.pickle', 'arrows.pickle')] + [os.path.join(os.path.dirname(os.path.abspath(__file__)), name) for name in ('marking.py', 'rows.py', 'comb.py', 'cycle.py')]


def short(parts, most=9.0):
    """Long strokes as several ones that go on as each other."""
    length = np.hypot(parts[:, 2] - parts[:, 0], parts[:, 3] - parts[:, 1])
    count = np.maximum(np.ceil(length / most), 1).astype(int)
    own = np.repeat(np.arange(len(parts)), count)
    k = np.arange(len(own)) - np.concatenate(([0], np.cumsum(count)[:-1]))[own]
    way = parts[own, 2:4] - parts[own, :2]
    result = parts[own].copy()
    result[:, :2] = parts[own, :2] + way * (k / count[own])[:, None]
    result[:, 2:4] = parts[own, :2] + way * ((k + 1) / count[own])[:, None]
    return result


def ready(network, found):
    """Puts everything that the processes share into W."""
    edges = network['edges']
    whole = [k for k, edge in enumerate(edges) if edge['level'] >= 0 and not edge['tunnel'] and edge['rank'] >= 1]
    W['edges'], W['which'], W['net'] = edges, np.array(whole), rows.net(network)
    W['tree'] = STRtree([edges[k]['axis'] for k in whole])
    W['middle'] = shapely.get_coordinates(shapely.line_interpolate_point([edges[k]['line'] for k in whole], 0.5, normalized=True))
    all_ = short(np.concatenate([part for part, _, _ in found.values()]))
    # Rails shine as well.
    tracks = [track['line'] for track in network['trams'] + network['rails'] if track['level'] == 0]
    if tracks:
        ends = shapely.points(all_[:, :4].reshape(-1, 2).astype(float))
        close = np.zeros(len(ends), dtype=bool)
        close[STRtree(tracks).query(ends, predicate='dwithin', distance=1.15)[0]] = True
        all_ = all_[~(close.reshape(-1, 2).all(axis=1) & (all_[:, 4] < 0.2))]
    # Arrows are painted as such, their shafts are no lines.
    place = os.path.join(CACHE, 'arrows.pickle')
    if os.path.exists(place):
        with open(place, 'rb') as file:
            painted = pickle.load(file)
        ends = all_[:, :4].reshape(-1, 2, 2).astype(float)
        middle, way = ends.mean(axis=1), ends[:, 1] - ends[:, 0]
        way /= np.maximum(np.hypot(*way.T), 1e-6)[:, None]
        shaft = np.zeros(len(all_), dtype=bool)
        for (x, y, dx, dy, *_), near in zip(painted, cKDTree(middle).query_ball_point(painted[:, :2], 3.3)):
            near = np.array(near, dtype=int)
            shaft[near[(np.abs((middle[near] - (x, y)) @ (-dy, dx)) < 0.75) & (np.abs(way[near] @ (-dy, dx)) < 0.25)]] = True
        all_ = all_[~shaft]
        print(len(painted), 'arrows,', int(shaft.sum()), 'strokes are parts of them', flush=True)
    W['strokes'] = all_
    W['points'] = (all_[:, :2] + all_[:, 2:4]).astype(float) / 2
    W['stroke_tree'] = cKDTree(W['points'])
    W['net']['strokes'] = W['stroke_tree'], all_
    W['photo'] = Photo(found)
    W['tracks'] = Tracks(network)
    decks = [edges[k]['axis'].buffer(edges[k]['half'] + 0.5, cap_style='flat') for k in whole if edges[k]['level'] > 0]
    W['decks'] = STRtree(decks) if decks else None


def pack(place):
    """All paint of the streets whose middle lies in a square of 2 km."""
    column, row = place
    middle, which, edges = W['middle'], W['which'], W['edges']
    corner = np.array((column, row)) * area.PACK
    mine = which[((middle >= corner) & (middle < corner + area.PACK)).all(axis=1)]
    near = np.array(W['stroke_tree'].query_ball_point(corner + area.PACK / 2, area.PACK * 0.75), dtype=int)
    points = W['points'][near]
    near = near[((points > corner - 60) & (points < corner + area.PACK + 60)).all(axis=1)]
    if not len(near):
        return place, {}, [], []
    parts, points = W['strokes'][near], W['points'][near]
    level = np.zeros(len(near), dtype=bool)
    if W['decks'] is not None:
        level[W['decks'].query(shapely.points(points), predicate='intersects')[0]] = True
    tree = STRtree(shapely.points(points))
    left = np.ones(len(near), dtype=bool)
    zebras = []
    for ids in striped(parts):
        if level[ids].any():
            continue
        (x, y), stripe = points[ids].mean(axis=0), parts[ids[np.argmax(np.hypot(parts[ids, 2] - parts[ids, 0], parts[ids, 3] - parts[ids, 1]))], :4]
        turn, best = math.atan2(stripe[3] - stripe[1], stripe[2] - stripe[0]), None
        for k in W['tree'].query(shapely.Point(x, y), predicate='dwithin', distance=12):
            index, edge = which[k], edges[which[k]]
            s = edge['line'].project(shapely.Point(x, y))
            (ox, oy), angle = streets.spot(edge['line'], s, edge['off'])
            if edge['level'] == 0 and math.dist((ox, oy), (x, y)) < edge['half'] and abs(math.sin(angle - turn)) < 0.45 and (best is None or edge['rank'] > edges[best[0]]['rank']):
                best = (int(index), float(s))
        if best is None:
            continue
        left[ids] = False
        if corner[0] <= x < corner[0] + area.PACK and corner[1] <= y < corner[1] + area.PACK:
            zebras.append((*best, float(x), float(y)))
    lines = {}
    for index in sorted(mine, key=lambda k: (-edges[k]['rank'], k)):
        edge = edges[index]
        own = tree.query(edge['line'], predicate='dwithin', distance=abs(edge['off']) + edge['half'] + 0.4)
        own = own[left[own] & (level[own] == (edge['level'] > 0))]
        rowed = W['rows'].get(int(index), {})
        if rowed and len(own):
            explained = on_rows(edge, rowed, parts[own])
            left[own[explained]] = False
            own = own[~explained]
        known, extra, used = street(edge, parts[own], W['photo'], rowed)
        for ids in used:
            left[own[ids]] = False
        if known or extra:
            lines[int(index)] = (known, extra)
    square = shapely.box(*(corner - 80), *(corner + area.PACK + 80))
    around = [edges[which[k]] for k in W['tree'].query(square, predicate='intersects')]
    around = [edge for edge in around if edge['level'] == 0]
    if not around:
        return place, lines, [], zebras
    rest = np.flatnonzero(left & ~level & ((points >= corner) & (points < corner + area.PACK)).all(axis=1))
    stops = [np.array(stop) for edge in around for end in (0, 1) if (stop := streets.waiting(edge, end)) is not None]
    return place, lines, loose(parts[rest], Street(around), stops, W['tracks']), zebras


def row(chain):
    """The lines along a chain of streets: what to paint, what became of the lines that the rules want, and how long each of them is: (what it is, metres, whether it was found)."""
    painted, known, notes = rows.read(W['net'], chain)
    return [(style, level, points.astype(np.float32)) for style, level, points in painted], dict(known), [('between lanes' if isinstance(what, int) else what, sum(W['edges'][k]['line'].length for k in numbers), there) for numbers, what, there, _ in notes]


def in_rows():
    """All lines that the rules want, read from end to end: (what to paint, street -> number of the rule -> what became of it)."""
    edges = W['edges']
    chains = rows.chains(edges, [int(k) for k in W['which'] if rows.goes(edges[k])])
    # Those that need the same photos one after the other.
    where = lambda chain: tuple(np.floor(shapely.get_coordinates(edges[chain[0][0]]['line'])[0] / 400).astype(int).tolist())
    painted, known, tally = [], {}, Counter()
    for more, lines, notes in workers.spread('rows', row, sorted(chains, key=where), INPUTS):
        painted += more
        known.update(lines)
        for what, length, there in notes:
            tally[what, {True: 'found', False: 'bare asphalt', None: 'hidden'}[there]] += length / 1000
    print('lines from end to end, km', {name: round(value, 1) for name, value in sorted(tally.items())}, 'in', len(chains), 'chains', flush=True)
    return painted, known


def verdicts(edges, which, free, zebras, photo):
    """
    For every place where people cross on foot, if the photo tells: whether it has stripes, whether its lines were seen, so that they are drawn already, or whether the asphalt is bare. (street, metres) -> what.
    And the zebra crossings that the map does not know: (street, metres).
    """
    painted = [shapely.LineString(points) for style, points in free if style == 'furt']
    tree = STRtree(painted) if painted else None
    result, news = {}, []
    stripes = cKDTree([(x, y) for *_, x, y in zebras]) if zebras else None
    taken = np.zeros(len(zebras), dtype=bool)
    for index in which:
        edge = edges[index]
        for s, *_ in edge['crossings']:
            (x, y), angle = streets.spot(edge['line'], s, edge['off'])
            close = stripes.query_ball_point((x, y), max(edge['half'], 5.0)) if stripes else []
            if close:
                taken[close] = True
                result[int(index), round(float(s), 1)] = 'striped'
                continue
            across = shapely.LineString([(x - math.sin(angle) * side * (edge['half'] - 0.5), y + math.cos(angle) * side * (edge['half'] - 0.5)) for side in (-1, 1)])
            seen = cycle.beside_line(across, painted, tree, 3.6) if tree else []
            if any(share > 0.4 for _, _, share in seen):
                result[int(index), round(float(s), 1)] = 'seen'
                continue
            points = shapely.get_coordinates(shapely.line_interpolate_point(across, np.linspace(0, across.length, 7)))
            forward = np.array((math.cos(angle), math.sin(angle)))
            if np.nan_to_num(photo.at(np.concatenate((points + 1.9 * forward, points - 1.9 * forward))), nan=0.0).mean() > 0.75:
                result[int(index), round(float(s), 1)] = 'bare'
    for k in np.flatnonzero(~taken):
        index, s, x, y = zebras[k]
        # Some are found in pieces.
        if not any(math.dist((x, y), other) < 6 for _, _, other in news):
            news.append((index, s, (x, y)))
    return result, [(index, s) for index, s, _ in news]


def main():
    started = time.time()
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        network = pickle.load(file)
    with open(os.path.join(CACHE, 'strokes.pickle'), 'rb') as file:
        found = pickle.load(file)
    ready(network, found)
    edges, photo = W['edges'], W['photo']
    print('ready', len(W['strokes']), 'strokes', round(time.time() - started), 's', flush=True)
    painted, W['rows'] = in_rows()
    print('read from end to end', round(time.time() - started), 's', flush=True)
    places = sorted({tuple(place) for place in np.floor(W['points'] / area.PACK).astype(int).tolist()})
    lines, free, zebras = {}, [], []
    for _, more, loose_, stripes in workers.spread('lines', pack, places, INPUTS, len(places)):
        lines.update(more)
        free += loose_
        zebras += stripes
    for index, known in W['rows'].items():
        others, extra = lines.get(index, ({}, []))
        lines[index] = ({**others, **known}, extra)
    read_ = [shapely.LineString(points.astype(float)) for _, _, points in painted]
    for index, known in W['rows'].items():
        for spans in known.values():
            read_ += [line for low, high, style, places_, offsets, _ in spans if style == 'course' and (line := streets.beside(edges[index]['line'], streets.Course(places_, offsets), low, high)) is not None]
    count = len(free)
    free = apart(free, read_)
    print('lines', round(time.time() - started), 's,', count - len(free), 'of', count, 'loose ones belonged to others', flush=True)
    ground = [edges[k]['axis'].buffer(edges[k]['half'], quad_segs=3) for k in W['which'] if edges[k]['level'] == 0 and edges[k]['rank'] >= 2]
    coloured = {name: [shape for _, _, shapes in found.values() for what, shape in shapes if what == name] for name in ('red', 'green')}
    red = cycle.tidy(coloured['red'], 3, 2.3)
    paint = cycle.Paint(red)
    more, hidden, tally = cycle.crossings(network, free, photo, paint, ground)
    free += [('furt', shapely.get_coordinates(line)) for line in more]
    hidden += cycle.lanes(network, photo, paint)
    steps, news = verdicts(edges, W['which'], free, zebras, photo)
    free = crosswise(free, edges)
    tracks, gone = cycle.tracks(network)
    result = dict(lines=lines, rows=painted, free=[(style, points.astype(np.float32)) for style, points in free], crossings=steps, zebras=news, red=red + hidden, green=cycle.tidy(coloured['green'], 14, 2.3), tracks=tracks, gone=gone)
    with open(os.path.join(CACHE, 'markings.pickle'), 'wb') as file:
        pickle.dump(result, file)
    report(edges, result, tally)
    print(round(time.time() - started), 's', flush=True)


def report(edges, result, tally):
    length, extra = Counter(), Counter()
    for index, (known, more) in result['lines'].items():
        for spans in known.values():
            for low, high, style, *_ in spans:
                length[style or 'bare'] += high - low
        for style, low, high, *_ in more:
            extra[style] += high - low
    between = Counter()
    for style, _, points in result['rows']:
        between[style] += float(np.hypot(*np.diff(points, axis=0).T).sum())
    print('km between lanes', {name: round(value / 1000, 1) for name, value in between.most_common()})
    print('km of lines seen', {name: round(value / 1000, 1) for name, value in length.most_common()}, 'and beyond the rules', {name: round(value / 1000, 1) for name, value in extra.most_common()})
    print('loose lines', Counter(style for style, _ in result['free']), 'crossings on foot', Counter(result['crossings'].values()), 'zebras that the map does not know', len(result['zebras']), 'by bicycle', dict(tally))
    print('red', round(sum(shape.area for shape in result['red'])), 'm2 in', len(result['red']), 'green', round(sum(shape.area for shape in result['green'])), 'm2, tracks of the city', round(sum(line.length for line, _ in result['tracks']) / 1000), 'km for', len(result['gone']), 'paths')


if __name__ == '__main__':
    main()
