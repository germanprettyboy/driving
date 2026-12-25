"""Loose strokes in the light of the rules.

marking.py reads the lines that the rules want for a street of the map. What else lies there, beside a bus stop, along a lane that begins, around a corner, are loose strokes, found one by one. But nobody paints
one by one: a short stroke belongs to a broken line, and all its strokes and gaps are of the same length. So strokes that follow each other are taken for one line, the photo is read once more along it, now in the
rhythm of the patterns that the rules know (comb.py), and the line is painted as a whole. Short strokes that belong to nothing are no paint at all: a line without gaps is longer than that.

`whole` does this for all loose strokes, `clean` takes out what is painted twice or cut down to a crumb. junctions.py calls both."""
import math
import os
from collections import Counter
from multiprocessing import Pool

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
import shapely.ops
from scipy.spatial import cKDTree
from shapely import STRtree

import comb

# Strokes follow each other if the next one begins within so many metres, straight ahead, with so much room to the side and turned by so much (radians).
NEXT, ASIDE, TURN = 6.5, 0.18, 0.2
# Beyond what was found, a broken line may go on for so many metres.
FURTHER = 9.0
# What speaks against each pattern: short strokes and gaps are the rule where lanes begin, end or are crossed.
COSTS = {'guide': 0.0, 'junction_line': 1.5, 'warn': 2.0, 'cycle_line': 1.5, 'lane': 2.0, 'rural_warn': 3.0}
SOLID, BARE = 1.0, 2.0
# How much brighter than the gaps beside it a stroke is that nobody found before, at least and compared with the others.
STANDS, OTHERS = 0.6, 0.45
# Lines without gaps are at least that long, unless they touch others, and broken ones have so many strokes.
SHORTEST, STROKES = 4.0, 2
# How bright a line without gaps has to be on big streets, and in small ones, where the rules want none and gutters and kerbs shine, and how much more right at the border of the asphalt. Tried on 84 places judged by eye.
BIG, SMALL, BORDER = 1.4, 2.2, 0.4
# How far apart two lines are that cannot both be there, and for how many metres, or how much of the shorter one, they have to run beside each other. Lines that cross each other do not.
TWICE, BESIDE, MOSTLY = 0.9, 3.0, 0.6
# An end of a line touches something if it lies that close to it, or if that lies so far straight ahead: a line without gaps goes on up to there.
TOUCHES, AHEAD = 1.2, 9.0
# In towns nothing is painted so close to a kerb, along most of a line. Rails shine: what runs so close beside the middle of a tram track is no paint.
KERB, RAILS = 0.7, 0.95
# Lines with both ends in the open have to be that long, those with one of them, and those without gaps, which are mostly gutters if they end in the middle of a street.
FLOATS, HANGS, EDGES = 45.0, 16.0, 45.0
# The cosine of the angle up to which a line runs along a street.
ALIKE = 0.93
# The one up to which a bar lies across it, how close the bars of a hatched area follow each other, and how many are too few for one.
ACROSS, NEXT, FEW = 0.35, 4.0, 3
# Two lines at least so long and so far apart across a street are a crossing.
CROSSING, APART = 5.0, (1.5, 6.0)
# Lines that end in the middle of a street go on beside its axis up to the next junction, at most so far, in steps of so many metres.
ON, PACE = 150.0, 1.0
# How far away the next marking of the same street is at most.
COMPANY = 6.0
# Small streets are those up to this rank.
LITTLE = 3
# A loose line that would lie on bare asphalt for more than this share of its length is not led on.
BARELY = 0.35
# Lines of the rules are led on over so many metres, and those shorter than a crumb left out if nothing is near.
REACH, CRUMB = 40.0, 10.0
# What one line does changes what the next one can end at, so all of them are looked at so many times at most.
TURNS = 12
# How many ends of loose lines lie in the open, and how many there are, for gate.py.
OPEN = [0, 0]
# Cosine of the angle up to which a bar runs along a street.
SAME_WAY = 0.97
WITHOUT_GAPS = ('centre_solid', 'lane_solid', 'edge', 'motorway_edge', 'motorway_left', 'rural_edge', 'cycle_solid')
ALONG = ('centre', 'lane', 'motorway_lane', 'rural_lane', 'rural_centre', 'warn', 'rural_warn', 'junction_line', 'motorway_block', 'block_line', 'cycle_line', 'guide')


def outwards(line, end):
    """Where a line points at its end, away from itself."""
    length = line.length
    a, b = (max(length - 3, 0), length) if end else (min(3, length), 0)
    p, q = line.interpolate(a), line.interpolate(b)
    far = math.dist(p.coords[0], q.coords[0]) or 1.0
    return (q.x - p.x) / far, (q.y - p.y) / far


def chains(lines):
    """Strokes that follow each other, in their order: [[(number, whether it runs against the chain)]]."""
    if not lines:
        return []
    ends = np.array([(line.coords[0], line.coords[-1]) for line in lines]).reshape(-1, 2)
    heads = np.array([outwards(line, end) for line in lines for end in (0, 1)])
    i, j = cKDTree(ends).query_pairs(NEXT, output_type='ndarray').T
    other = i // 2 != j // 2
    i, j = i[other], j[other]
    way = ends[j] - ends[i]
    gap = np.hypot(*way.T)
    aside = [np.abs(way[:, 0] * heads[k][:, 1] - way[:, 1] * heads[k][:, 0]) for k in (i, j)]
    fits = (-(heads[i] * heads[j]).sum(axis=1) > math.cos(TURN)) & ((way * heads[i]).sum(axis=1) > -0.3) & ((way * heads[j]).sum(axis=1) < 0.3)
    fits &= (aside[0] < ASIDE + 0.06 * gap) & (aside[1] < ASIDE + 0.06 * gap)
    i, j, cost = i[fits], j[fits], (gap + 4 * (aside[0] + aside[1]))[fits]
    partner = {}
    for k in np.argsort(cost):
        a, b = int(i[k]), int(j[k])
        if a not in partner and b not in partner:
            partner[a], partner[b] = b, a
    result, seen = [], set()
    # Chains without an end are rings: they begin anywhere.
    for start in [k for k in range(2 * len(lines)) if k not in partner] + list(range(0, 2 * len(lines), 2)):
        if start // 2 in seen:
            continue
        chain, at = [], start
        while at is not None and at // 2 not in seen:
            seen.add(at // 2)
            chain.append((at // 2, at % 2 == 1))
            at = partner.get(at ^ 1)
        result.append(chain)
    return result


def coordinates(lines, chain):
    parts = [shapely.get_coordinates(lines[number])[::-1] if turned else shapely.get_coordinates(lines[number]) for number, turned in chain]
    return np.concatenate(parts)


def job(lines, chain, least=BIG):
    """What `spelled` has to know about a chain."""
    points, found, at = coordinates(lines, chain), [], 0
    along = np.concatenate(([0.0], np.cumsum(np.hypot(*np.diff(points, axis=0).T))))
    for number, _ in chain:
        count = len(lines[number].coords)
        found.append((float(along[at]), float(along[at + count - 1])))
        at += count
    return points, found, least


def beyond_ends(points, more):
    """The line and what lies straight ahead of both of its ends."""
    line = shapely.LineString(points)
    (ax, ay), (bx, by) = outwards(line, 0), outwards(line, 1)
    return shapely.LineString(np.concatenate(([points[0] + np.array((ax, ay)) * more], points, [points[-1] + np.array((bx, by)) * more])))


def lit(light, low, high):
    """How bright a line is between two places."""
    part = light[max(round(low / comb.ALONG), 0):max(round(high / comb.ALONG), 1)]
    return float(part.mean()) if len(part) else math.nan


def believed(light, begins, dash, gap, found):
    """The strokes of a broken line from the first to the last one that somebody found before, and those beyond them that stand out from their gaps just as well: kerbs shine without gaps."""
    stands = []
    for begin in begins:
        sides = [lit(light, begin - 0.8 * gap, begin - 0.2 * gap), lit(light, begin + dash + 0.2 * gap, begin + dash + 0.8 * gap)]
        sides = [side for side in sides if side == side] or [0.0]
        stands.append(lit(light, begin + 0.15 * dash, begin + 0.85 * dash) - max(sides))
    own = [k for k, begin in enumerate(begins) if any(min(high, begin + dash) - max(low, begin) > 0.4 * min(dash, high - low) for low, high in found)]
    if len(own) < STROKES:
        return []
    usual = float(np.median([stands[k] for k in own]))
    if usual < STANDS:
        return []
    least = max(STANDS, OTHERS * usual)
    first, last = own[0], own[-1]
    while first > 0 and stands[first - 1] > least:
        first -= 1
    while last + 1 < len(begins) and stands[last + 1] > least:
        last += 1
    return begins[first:last + 1]


def spelled(job):
    """One line as the photo shows it, in the patterns of the rules: [(style, points)]. A `job` is a line, from where to where on it strokes were found, and how bright it has to be if it has no gaps."""
    points, found, least = job
    line = shapely.simplify(beyond_ends(points, FURTHER), 0.12)
    steps = np.arange(-9, 10) * 0.1
    s, both, _, good = comb.view(line, steps)
    middle = len(steps) // 2
    # Within a few centimetres of where the strokes were found, wherever they shine brightest.
    shine = np.array([np.clip(both[:, middle + k], 0, 6)[good[:, middle]].mean() if good[:, middle].any() else 0.0 for k in (-2, -1, 0, 1, 2)])
    column = middle - 2 + int(shine.argmax())
    light = both[:, column - 1:column + 2].max(axis=1) * 0.5 + both[:, column] * 0.5
    model = comb.Paint(COSTS, SOLID, BARE)
    states, _ = comb.told(comb.speaking(light, good[:, column]), model)
    found = [(low + FURTHER, high + FURTHER) for low, high in found]
    parts, k, count = [], 0, len(s)
    while k < count:
        name, m = model.names[states[k]], k
        while m + 1 < count and model.names[states[m + 1]] == name:
            m += 1
        low, high = float(s[k]) - comb.ALONG / 2, float(s[m]) + comb.ALONG / 2
        if name == 'solid':
            # Nobody has seen more of it than what was found.
            low, high = max(low, found[0][0]), min(high, found[-1][1])
            if high - low >= SHORTEST and lit(both[:, column], low, high) >= least:
                parts.append(('edge', low, high))
        elif name is not None:
            dash, gap = comb.PATTERNS[name]
            on = model.paint[states[k:m + 1]]
            starts = np.flatnonzero(on & np.concatenate(([True], ~on[:-1])))
            begins = [low + a * comb.ALONG for a in starts]
            if begins and starts[0] == 0:
                begins[0] -= (states[k] - next(first for first in sorted(model.first, reverse=True) if first <= states[k])) * comb.ALONG
            begins = believed(light, begins, dash, gap, found)
            if len(begins) >= STROKES:
                parts.append((name, begins[0], begins[-1] + dash))
        k = m + 1
    aside, drawn = (column - middle) * 0.1, []
    for name, low, high in parts:
        part = shapely.ops.substring(line, max(low, 0.0), min(high, line.length)) if high - low > 0.8 else None
        if part is not None and part.geom_type == 'LineString':
            moved = shapely.offset_curve(part, aside) if abs(aside) > 0.05 else part
            drawn.append((name, shapely.get_coordinates(moved if moved.geom_type == 'LineString' and not moved.is_empty else part)))
    return drawn


def dotted(drawn, rest, roads):
    """Two lines side by side across a street are a crossing at traffic lights. The gaps in them are as small as a dot of the photo, so that they look like lines without gaps there."""
    lines = [(n, k, shapely.LineString(points)) for n, parts in enumerate(drawn) for k, (name, points) in enumerate(parts) if name == 'edge' and len(points) > 1]
    lines = [item for item in lines if item[2].length >= CROSSING]
    if not lines:
        return drawn
    shapes = [line for *_, line in lines]
    others = shapes + [line for style, points in rest if style == 'furt' and (line := shapely.LineString(np.asarray(points, float))).length >= CROSSING]
    tree, axes = STRtree(others), roads.geometries

    def way(line):
        (ax, ay), (bx, by) = line.coords[0], line.coords[-1]
        return np.array((bx - ax, by - ay)) / max(np.hypot(bx - ax, by - ay), 1e-6)

    changed = [list(parts) for parts in drawn]
    for n, k, line in lines:
        own, middle = way(line), line.interpolate(0.5, normalized=True)
        road = axes[roads.nearest(middle)]
        s = road.project(middle)
        if abs(own @ way(shapely.LineString([road.interpolate(max(s - 2, 0)), road.interpolate(s + 2)]))) > 0.8 or road.distance(middle) > 12:
            continue
        for other in tree.query(line, predicate='dwithin', distance=APART[1]):
            partner = others[other]
            if partner is not line and abs(own @ way(partner)) > 0.985 and APART[0] <= partner.distance(middle) <= APART[1]:
                changed[n][k] = ('furt', changed[n][k][1])
                break
    print('lines without gaps that are crossings', sum(a[0] != b[0] for one, two in zip(drawn, changed) for a, b in zip(one, two)), flush=True)
    return changed


def whole(network, free):
    """The loose strokes along streets, and those that follow each other as lines in the patterns of the rules."""
    lines, rest = [], []
    for style, points in free:
        line = shapely.LineString(np.asarray(points, float))
        if style == 'edge':
            lines += [line] if line.length > 0.2 else []
        else:
            rest.append((style, points))
    edges = [edge for edge in network['edges'] if edge['level'] == 0 and edge['rank'] >= 1 and not edge['tunnel']]
    roads, found = STRtree([edge['axis'] for edge in edges]), chains(lines)
    middles = shapely.line_interpolate_point([lines[chain[len(chain) // 2][0]] for chain in found], 0.5, normalized=True)
    near = roads.nearest(middles)
    away = np.abs(shapely.distance(middles, roads.geometries[near]) - np.array([edges[k]['half'] for k in near]))
    least = np.where(np.array([edges[k]['rank'] for k in near]) <= 2, SMALL, BIG) + BORDER * (away < 0.5)
    jobs = [job(lines, chain, float(one)) for chain, one in zip(found, least)]
    with Pool(int(os.environ.get('WORKERS', 4))) as pool:
        drawn = pool.map(spelled, jobs, chunksize=16)
    drawn = dotted(drawn, rest, roads)
    count, long = Counter(name for parts in drawn for name, _ in parts), Counter()
    for parts in drawn:
        for name, points in parts:
            long[name] += float(np.hypot(*np.diff(points, axis=0).T).sum())
    print(len(lines), 'loose strokes along streets,', round(sum(line.length for line in lines) / 1000, 1), 'km, in', len(found), 'lines,', sum(not parts for parts in drawn), 'of them no paint; as the rules spell them',
          {name: (count[name], round(long[name] / 1000, 1)) for name, _ in count.most_common()}, flush=True)
    return rest + [(name, np.asarray(points, dtype=np.float32)) for parts in drawn for name, points in parts]


def left_of(style, line, others, shortest=4.0):
    """What is left of a line without the parts beside which another one runs: [line]. Broken ones keep whole strokes, those without gaps have to be at least so long."""
    band = line.buffer(TWICE, cap_style='flat')
    others = [other for other in others if other.intersection(band).length > min(BESIDE, MOSTLY * line.length)]
    if not others:
        return [line]
    dash, gap = comb.PATTERNS.get(style, (0.5, 0.0))
    begins = np.arange(0, line.length - 0.4 * dash, dash + gap)
    free = ~shapely.dwithin(shapely.union_all(others), shapely.line_interpolate_point(line, begins + dash / 2), TWICE)
    ends = np.flatnonzero(np.diff(np.concatenate(([0], free.astype(int), [0]))))
    least = STROKES if style in comb.PATTERNS else shortest / 0.5
    return [part for a, b in zip(ends[::2], ends[1::2]) if b - a >= least and (part := shapely.ops.substring(line, begins[a], min(begins[b - 1] + dash, line.length))).geom_type == 'LineString']


def depths(roads, half, points):
    """How far inside of the asphalt places lie, metres from its border."""
    result = np.full(len(points), -9.0)
    which, near = roads.query(points, predicate='dwithin', distance=float(half.max()))
    np.maximum.at(result, which, half[near] - shapely.distance(points[which], roads.geometries[near]))
    return result


def lies_along(bar, roads, half):
    """Whether a thick bar runs the same way as a street on which it lies, where the lines of the rules are, and across none."""
    middle, way, found = bar.interpolate(0.5, normalized=True), np.subtract(bar.coords[-1], bar.coords[0]), False
    for k in roads.query(middle, predicate='dwithin', distance=12):
        axis = roads.geometries[k]
        if axis.distance(middle) <= half[k] + 1.0:
            s = axis.project(middle)
            c, d = (np.array(axis.interpolate(min(max(s + by, 0), axis.length)).coords[0]) for by in (-2, 2))
            same = abs(way @ (d - c)) / max(np.hypot(*way) * math.dist(c, d), 1e-6)
            if same < ACROSS:
                return False
            found |= same > SAME_WAY
    return found


def leans(bar, roads, half):
    """Whether a bar lies on no street that it crosses at a right angle, more or less."""
    middle, way = bar.interpolate(0.5, normalized=True), np.subtract(bar.coords[-1], bar.coords[0])
    for k in roads.query(middle, predicate='dwithin', distance=12):
        axis = roads.geometries[k]
        if axis.distance(middle) <= half[k] + 0.5:
            s = axis.project(middle)
            c, d = (np.array(axis.interpolate(min(max(s + by, 0), axis.length)).coords[0]) for by in (-2, 2))
            if abs(way @ (d - c)) < ACROSS * np.hypot(*way) * math.dist(c, d):
                return False
    return True


def askew(line, roads, half):
    """Whether a straight line runs neither along nor across any of the streets on which it lies."""
    a, b = np.array(line.coords[0]), np.array(line.coords[-1])
    if math.dist(a, b) < 0.97 * line.length:
        return False
    middle, turns = shapely.Point((a + b) / 2), []
    for k in roads.query(middle, predicate='dwithin', distance=12):
        axis = roads.geometries[k]
        if axis.distance(middle) > half[k] + 0.5:
            continue
        s = axis.project(middle)
        c, d = (np.array(axis.interpolate(min(max(s + by, 0), axis.length)).coords[0]) for by in (-2, 2))
        turns.append(abs((b - a) @ (d - c)) / max(math.dist(a, b) * math.dist(c, d), 1e-6))
    return bool(turns) and max(turns) < ALIKE


class Course:
    """How streets run, to lead lines along them."""

    def __init__(self, edges):
        self.edges, self.roads = edges, STRtree([edge['axis'] for edge in edges])
        self.half = np.array([edge['half'] for edge in edges])

    def under(self, point, way):
        """The street on which a place lies and that runs the same way as a line there: (street, how far along it, 1 or -1 for with it or against it, its own direction)."""
        best = None
        for k in self.roads.query(shapely.Point(point), predicate='dwithin', distance=float(self.half.max())):
            axis = self.edges[k]['axis']
            away = axis.distance(shapely.Point(point))
            if away > self.half[k] + 0.3 or best and away >= best[0]:
                continue
            s = axis.project(shapely.Point(point))
            a, b = (np.array(axis.interpolate(min(max(s + by, 0), axis.length)).coords[0]) for by in (-1, 1))
            along = (b - a) / max(np.hypot(*(b - a)), 1e-6)
            if abs(along @ way) > SAME_WAY:
                best = away, k, s, 1 if along @ way > 0 else -1, along
        return best and best[1:]

    def ahead(self, k, s, sign):
        """How far it is to the next junction, or to where drivers wait in front of it: [metres], negative if it begins behind that place."""
        edge, end = self.edges[k], 1 if sign > 0 else 0
        rest = edge['axis'].length - s if end else s
        return [rest - away for away in {float(edge['clear'][end]), float(edge['stop'][end])} if away > 0.05]

    def at_junction(self, point, way, room):
        """Whether a line ends where a junction begins, on any of the streets that run its way there."""
        place = shapely.Point(point)
        for k in self.roads.query(place, predicate='dwithin', distance=float(self.half.max())):
            axis = self.edges[k]['axis']
            if axis.distance(place) > self.half[k] + 0.3:
                continue
            s = axis.project(place)
            a, b = (np.array(axis.interpolate(min(max(s + by, 0), axis.length)).coords[0]) for by in (-1, 1))
            along = (b - a) / max(np.hypot(*(b - a)), 1e-6) @ way
            if abs(along) > ALIKE and any(-TOUCHES <= rest <= room for rest in self.ahead(k, s, 1 if along > 0 else -1)):
                return True
        return False

    def lead(self, point, way, stops):
        """The way of a line beside the axis up to the next junction or until `stops` says that it touches something: points, or None if it gets nowhere."""
        path, point, way = [np.array(point)], np.array(point), np.array(way)
        for _ in range(int(ON / PACE)):
            found = self.under(point, way)
            if not found:
                return None
            k, s, sign, along = found
            rests = self.ahead(k, s, sign)
            if any(-TOUCHES <= rest <= PACE for rest in rests):
                return path
            if rests and max(rests) < 0:
                return None
            way = along * sign
            point = point + way * PACE
            path.append(point)
            if stops(point, len(path) * PACE):
                return path
        return None


def anchored(kept, fixed, course, grounds, ground_tree=None, leading=True):
    """
    Which ends of the loose lines `kept` touch something: another line, a border of the asphalt, a crossing, a red strip or a hatched area, or lie where a junction begins. The two ends of each line follow each
    other. A broken line touches what lies so close ahead that no further stroke has room. For the others it tells on which way they get to something, None if on none.
    """
    ground_tree, roads, half = STRtree(grounds) if ground_tree is None else ground_tree, course.roads, course.half
    all_ = [*fixed, *(line for _, line in kept)]
    tree, first = STRtree(all_), len(fixed)
    ends = np.array([shapely.Point(line.coords[at]) for _, line in kept for at in (0, -1)], dtype=object)
    met = depths(roads, half, ends) < TOUCHES
    met[ground_tree.query(ends, predicate='dwithin', distance=TOUCHES)[0]] = True
    # Between the strokes of a broken line and what follows lies one gap.
    spare = np.repeat([comb.PATTERNS[style][1] if style in comb.PATTERNS else 0.0 for style, _ in kept], 2)
    which, other = tree.query(ends, predicate='dwithin', distance=TOUCHES + spare)
    met[which[other != first + which // 2]] = True
    # A line without gaps goes on as a broken one after the gap of that.
    begins = [(shapely.Point(line.coords[at]), comb.PATTERNS[style][1]) for style, line in kept if style in comb.PATTERNS for at in (0, -1)]
    if begins:
        follow = STRtree([place for place, _ in begins])
        for n in np.flatnonzero(~met):
            place, way = ends[n], np.array(outwards(kept[n // 2][1], n % 2))
            for k in follow.query(place, predicate='dwithin', distance=TOUCHES + max(gap for _, gap in begins)):
                to = np.subtract(begins[k][0].coords[0], place.coords[0])
                if 0.05 < np.hypot(*to) <= TOUCHES + begins[k][1] and to @ way > 0.9 * np.hypot(*to):
                    met[n] = True
                    break
    led, steps = [None] * len(ends), np.arange(0.5, AHEAD + 0.1, 0.25)
    for n in np.flatnonzero(~met):
        style, line = kept[n // 2]
        room, way = sum(comb.PATTERNS.get(style, (0, TOUCHES))), np.array(outwards(line, n % 2))
        if course.at_junction(ends[n].coords[0], way, room):
            met[n] = True
            continue
        path = shapely.LineString(ends[n].coords[0] + way * steps[:, None])
        hits = [ends[n].distance(part) for k in tree.query(path, predicate='intersects') if k != first + n // 2 and not (part := path.intersection(all_[k])).is_empty]
        hits += [ends[n].distance(path.intersection(grounds[k])) for k in ground_tree.query(path, predicate='intersects')]
        out = np.flatnonzero(depths(roads, half, shapely.points(shapely.get_coordinates(path))) < 0.4)
        hits += [steps[out[0]]] if len(out) else []
        if hits:
            met[n] = min(hits) < room
            led[n] = None if met[n] else [np.array(ends[n].coords[0]), np.array(ends[n].coords[0]) + way * min(hits)]
        elif leading:
            def stops(point, far):
                place = shapely.Point(point)
                return far > 2 and (any(k != first + n // 2 for k in tree.query(place, predicate='dwithin', distance=TOUCHES)) or len(ground_tree.query(place, predicate='dwithin', distance=TOUCHES)) > 0)

            led[n] = course.lead(ends[n].coords[0], way, stops)
            if led[n] is not None and len(led[n]) * PACE < room:
                met[n], led[n] = True, None
    return met, led


def onward(network, rows, free, grounds):
    """Lines of the rules, [(style, level, points)], that end in the open although the next line, border or junction is near: they go on up to there. None is left out but crumbs between two holes."""
    edges = [edge for edge in network['edges'] if edge['level'] == 0 and edge['rank'] >= 1 and not edge['tunnel']]
    course, ground_tree, tally = Course(edges), STRtree(grounds), Counter()
    mine = [k for k, (style, level, points) in enumerate(rows) if level == 0 and len(points) > 1 and (style in ALONG or style in WITHOUT_GAPS)]
    others = set(range(len(rows))) - set(mine)
    fixed = [shapely.LineString(np.asarray(rows[k][2], float)) for k in others if len(rows[k][2]) > 1 and rows[k][0] != 'bar'] + [shapely.LineString(np.asarray(points, float)) for style, points in free if style == 'furt' and len(points) > 1]
    lines = [(rows[k][0], shapely.LineString(np.asarray(rows[k][2], float))) for k in mine]
    for turn in range(3):
        met, led = anchored(lines, fixed, course, grounds, ground_tree)
        result, changed = [], 0
        for k, (style, line) in enumerate(lines):
            ways = [None if way is None or (long := shapely.LineString(way)).length > REACH else long for way in led[2 * k:2 * k + 2]]
            if not met[2 * k:2 * k + 2].any() and ways == [None, None] and line.length < CRUMB:
                tally['crumbs'] += 1
                changed += 1
                continue
            line, more = longer(style, line, ways)
            tally['led on'] += more
            changed += more
            result.append((style, line))
        lines = result
        if not changed:
            break
    print('lines of the rules', len(mine), dict(tally), flush=True)
    return [rows[k] for k in sorted(others)] + [(style, 0, shapely.get_coordinates(line).astype(np.float32)) for style, line in lines]


def longer(style, line, ways):
    """A line with more at its beginning and its end, `ways` as lines that lead away from it or None, and how often it got longer. Broken ones grow by whole strokes, so that the rhythm stays."""
    c, more = shapely.get_coordinates(line), 0
    for end, long in enumerate(ways):
        if long is None or long.length < 0.1:
            continue
        if style in comb.PATTERNS:
            by = long.length // sum(comb.PATTERNS[style]) * sum(comb.PATTERNS[style])
            if by < 0.1:
                continue
            long = shapely.ops.substring(long, 0, by)
        way = shapely.get_coordinates(long)
        c, more = np.concatenate((c, way[1:])) if end else np.concatenate((way[:0:-1], c)), more + 1
    return shapely.LineString(c), more


def forlorn(lines, fixed, roads, little):
    """The numbers of lines without gaps in small streets of towns that have no other marking at all: no broken line beside them, nothing painted at their ends. Nobody paints that, it is a gutter or a kerb."""
    others = STRtree([*fixed, *[line for style, line in lines if style in comb.PATTERNS]])
    result = set()
    for k, (style, line) in enumerate(lines):
        if style not in WITHOUT_GAPS or not little[roads.nearest(line.interpolate(0.5, normalized=True))]:
            continue
        near = others.geometries[others.query(line, predicate='dwithin', distance=COMPANY)]
        places = shapely.line_interpolate_point(line, np.arange(0.5, max(line.length, 0.6), 2.0))
        ends = shapely.points([line.coords[0], line.coords[-1]])
        if len(near):
            near = shapely.union_all(near)
            if (shapely.distance(near, places) < COMPANY).mean() >= 0.5 or shapely.distance(near, ends).min() <= TOUCHES + 1:
                continue
        result.add(k)
    return result


def clean(network, free, fixed, grounds, shares):
    """
    Loose lines without those that are painted twice, cut down to a crumb or that begin and end nowhere. `fixed` are all lines that the rules paint and `grounds` whatever a line may end at. Lines without gaps are
    led on to what lies straight ahead of them. `shares` tells for [(style, points)] how much of each is seen, bare and hidden: a line is not led on over bare asphalt.
    Returns the lines and tells how many of their ends are still in the open.
    """
    edges = [edge for edge in network['edges'] if edge['level'] == 0 and edge['rank'] >= 1 and not edge['tunnel']]
    roads, half = STRtree([edge['axis'] for edge in edges]), np.array([edge['half'] for edge in edges])
    tally, rest, lines = Counter(), [], []
    for style, points in free:
        line = shapely.LineString(np.asarray(points, float))
        if style in ALONG or style in WITHOUT_GAPS:
            if line.length > 1:
                lines.append((style, line))
        else:
            rest.append((style, points))
    # Gutters, and tram rails in the sun.
    tracks, usual = STRtree([track['line'] for track in network['trams'] if track['level'] == 0]), len(lines)
    town = np.array([edge['town'] or edge['rank'] <= 3 for edge in edges])
    kept = []
    for style, line in lines:
        points = shapely.line_interpolate_point(line, np.arange(0.5, max(line.length, 0.6), 1.0))
        if len(tracks.geometries) and (near := tracks.query(line, predicate='dwithin', distance=RAILS)).size and shapely.dwithin(shapely.union_all(tracks.geometries[near]), points, RAILS).mean() > MOSTLY:
            tally['tram rails'] += 1
        elif town[roads.nearest(points[len(points) // 2])] and (depths(roads, half, points) < KERB).mean() > MOSTLY:
            tally['gutters'] += 1
        elif askew(line, roads, half):
            tally['askew'] += 1
        else:
            kept.append((style, line))
    lines = kept
    tree = STRtree(fixed)
    parts = [(style, part) for style, line in lines for part in left_of(style, line, [fixed[k] for k in tree.query(line, predicate='dwithin', distance=TWICE)])]
    tally['beside a line of the rules'] = len(lines) - len(parts)
    # The longer one of two loose lines goes first.
    parts.sort(key=lambda part: -part[1].length)
    own, kept = STRtree([line for _, line in parts]), []
    for k, (style, line) in enumerate(parts):
        kept += [(style, part) for part in left_of(style, line, [parts[n][1] for n in own.query(line, predicate='dwithin', distance=TWICE) if n < k])]
    tally['beside each other'] = len(parts) - len(kept)
    shapely.prepare(grounds)
    ground_tree, course = STRtree(grounds), Course(edges)
    begun, held = kept, set()
    for attempt in range(TURNS):
        kept, gone, tally['led on'], tally['begin and end nowhere'] = [(n, *one) for n, one in enumerate(begun)], Counter(), 0, 0
        for turn in range(TURNS):
            met, led = anchored([(style, line) for _, style, line in kept], fixed, course, grounds, ground_tree)
            result, changed = [], False
            for k, (n, style, line) in enumerate(kept):
                ways = [None if way is None or n in held else shapely.LineString(way) for way in led[2 * k:2 * k + 2]]
                lost = sum(not met[2 * k + end] and ways[end] is None for end in (0, 1))
                if lost == 2 and line.length < FLOATS or lost and line.length < (HANGS if style in comb.PATTERNS else EDGES):
                    tally['begin and end nowhere'] += 1
                    gone[style] += line.length
                    changed = True
                    continue
                line, more = longer(style, line, ways)
                tally['led on'] += more
                changed |= more > 0
                result.append((n, style, line))
            kept = result
            if not changed:
                break
        # What was there before counts as seen; of what was added, enough has to be seen or hidden.
        long = [(n, style, part, line.length) for n, style, line in kept if line.length > begun[n][1].length + 3 for part in shapely.get_parts(line.difference(begun[n][1].buffer(0.3))) if part.length > 1]
        bare = Counter()
        for (n, _, part, whole_), (_, much, _) in zip(long, shares([(style, shapely.get_coordinates(part)) for _, style, part, _ in long])):
            bare[n] += much * part.length / whole_
        fresh = {n for n, much in bare.items() if much > BARELY} - held
        if not fresh:
            break
        held |= fresh
    tally['not led on over bare asphalt'] = len(held)
    kept = [(style, line) for _, style, line in kept]
    lonely = forlorn(kept, fixed, roads, np.array([edge['town'] and edge['rank'] <= LITTLE for edge in edges]))
    for k in lonely:
        gone[kept[k][0]] += kept[k][1].length
    tally['alone in a street'] = len(lonely)
    kept = [one for k, one in enumerate(kept) if k not in lonely]
    met, _ = anchored(kept, fixed, course, grounds, ground_tree, leading=False)
    print('metres of loose lines left out', {name: round(float(value)) for name, value in gone.most_common()}, flush=True)
    # Thick bars lie across a lane, where drivers wait, or side by side in a hatched area.
    bars = [k for k, (style, _) in enumerate(rest) if style == 'bar']
    if bars:
        shapes = [shapely.LineString(np.asarray(rest[k][1], float)) for k in bars]
        beside = Counter(STRtree(shapes).query(shapes, predicate='dwithin', distance=NEXT)[0].tolist())
        alone = {k for n, (k, bar) in enumerate(zip(bars, shapes)) if beside[n] <= FEW and leans(bar, roads, half) or lies_along(bar, roads, half)}
        tally['bars askew and alone'] = len(alone)
        rest = [item for k, item in enumerate(rest) if k not in alone]
    print('loose lines', usual, 'left', len(kept), dict(tally), 'ends in the open', int((~met).sum()), 'of', len(met), flush=True)
    OPEN[:] = [int((~met).sum()), len(met)]
    return rest + [(style, shapely.get_coordinates(line).astype(np.float32)) for style, line in kept]
