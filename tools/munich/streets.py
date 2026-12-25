"""Draws the streets of a pack: asphalt with its true borders, pavements, paint, crossings, and cars at the kerb. network.py says how wide everything is.

An edge runs along the line that was mapped. Offsets are metres to the right of it: the asphalt reaches from `off - half` to `off + half`, `mid` lies between the two directions."""
import math

import numpy as np
import shapely
import shapely.ops
from shapely import STRtree

import ground
from houses import CANOPY

EMPTY = shapely.Polygon()
FLAT = dict(cap_style='flat', join_style='round', quad_segs=3)
ROUND = dict(cap_style='round', join_style='round', quad_segs=3)
MASKS = {1: 'left', 2: 'straight', 4: 'right', 3: 'straight_left', 6: 'straight_right', 5: 'left_right', 8: 'merge_left', 16: 'merge_right', 10: 'merge_left', 18: 'merge_right'}


def union(shapes, grid=0.005):
    """On a grid of 5 mm, which keeps nearly equal edges from confusing the sums."""
    shapes = [shape for shape in shapes if shape is not None and not shape.is_empty]
    if not shapes:
        return EMPTY
    try:
        return shapely.union_all(shapes, grid_size=grid)
    except shapely.errors.GEOSException:
        return shapely.union_all([shapely.make_valid(shape).buffer(0) for shape in shapes], grid_size=0.02)


def gather(shapes, grid=0.005):
    """The same four times as fast, for shapes that do not touch along nearly equal edges as the pieces of a street do: they are summed up freely, each heap on its own, and only the sum goes on the grid."""
    shapes = [shape for shape in shapes if shape is not None and not shape.is_empty]
    # A shape that remembers its grid makes every later step on it slow, so it is made to forget.
    return shapely.set_precision(shapely.set_precision(shapely.disjoint_subset_union_all(shapes), grid), 0, mode='pointwise') if shapes else EMPTY


def frame(line, s):
    """Points on a line and the direction to its right there; at a bend halfway between both sides and longer, so that a strip keeps its width."""
    c = shapely.get_coordinates(line)
    steps = np.hypot(*np.diff(c, axis=0).T)
    keep = np.append(True, steps > 1e-6)
    c = c[keep]
    steps = np.hypot(*np.diff(c, axis=0).T)
    along = np.concatenate(([0], np.cumsum(steps)))
    unit = np.diff(c, axis=0) / steps[:, None]
    right = np.column_stack((-unit[:, 1], unit[:, 0]))
    s = np.clip(np.asarray(s, dtype=float), 0, along[-1])
    k = np.clip(np.searchsorted(along, s, side='right') - 1, 0, len(right) - 1)
    points = c[k] + unit[k] * (s - along[k])[:, None]
    normal = right[k].copy()
    bend = (np.abs(s - along[k]) < 1e-6) & (k > 0)
    if bend.any():
        a, b = right[k[bend] - 1], right[k[bend]]
        both = a + b
        size = np.sum(both * both, axis=1) / 2
        normal[bend] = both / np.maximum(size, 0.5)[:, None]
    return points, normal, along


def stations(along, low, high, *more):
    s = along[(along > low + 0.01) & (along < high - 0.01)]
    return np.unique(np.concatenate(([low, high], s, [value for value in more if low < value < high])))


def beside(line, offset, low=0.0, high=None):
    """A line at a distance to the right; `offset` is a number or a function of the way along."""
    length = line.length
    high = length if high is None else min(high, length)
    low = max(low, 0)
    if high - low < 0.05:
        return None
    _, _, along = frame(line, [0])
    if callable(offset):
        more = [value for value in np.arange(low, high, 6.0)] if high - low < 400 else []
        s = stations(along, low, high, *offset.cuts, *more)
        away = offset(s)
    else:
        s = stations(along, low, high)
        away = np.full(len(s), offset)
    points, normal, _ = frame(line, s)
    return shapely.LineString(points + normal * away[:, None])


class Blend:
    """An offset that turns into that of the next street around the node where they meet."""

    def __init__(self, own, length, ends):
        """`ends`: for both ends the offset of the neighbour and how far the change reaches, or None."""
        self.own, self.length, self.ends = own, length, ends
        self.cuts = [reach if k == 0 else length - reach for k, end in enumerate(ends) if end for reach in (end[1],)]

    def __call__(self, s):
        s = np.asarray(s, dtype=float)
        value = np.full(s.shape, float(self.own))
        for k, end in enumerate(self.ends):
            if not end:
                continue
            other, reach = end
            away = s if k == 0 else self.length - s
            t = np.clip(1 - away / max(reach, 0.01), 0, 1)
            value += (other - self.own) / 2 * t
        return value


def neighbours(edges, arms):
    """For both ends of every edge the street that carries on there: (index, whether it runs the same way)."""
    result = {}
    for list_ in arms.values():
        if len(list_) < 2:
            continue
        best = {}
        for index, end in list_:
            edge = edges[index]
            found = None
            for other, at in list_:
                arm = edges[other]
                if other == index or arm['level'] != edge['level'] or abs(arm['rank'] - edge['rank']) > (1 if len(list_) > 2 else 3) or arm['oneway'] != edge['oneway'] and len(list_) > 2:
                    continue
                if arm['oneway'] and edge['oneway'] and at == end:
                    continue
                turn = abs(math.remainder(arm['heads'][at] - edge['heads'][end], math.tau))
                if turn < 2.7:
                    continue
                score = turn - 0.4 * abs(arm['rank'] - edge['rank']) - 0.3 * (arm['link'] != edge['link'])
                if found is None or score > found[0]:
                    found = (score, other, at)
            if found:
                best[index, end] = found[1:]
        for (index, end), (other, at) in best.items():
            if best.get((other, at)) == (index, end):
                result[index, end] = (other, at != end)
    return result


def reach_of(edge):
    """Half the way on which a street changes its width."""
    if edge['rank'] == 9:
        return 45
    if edge['kerbed'] and edge['town']:
        # A kerb does not take long to make room for parked cars or a bus.
        return 5 if edge['rank'] >= 4 else 2.5
    if edge['speed'] >= 70:
        return 25
    return 12 if edge['rank'] >= 4 else 5


def divided(edges, forks):
    """Where streets divide into two carriageways, from the outside: (street, end) -> for its left and its right border the street whose border goes on there, that border as a side (-1
    left, 1 right), and whether that one counts to the other direction."""
    result = {}
    for (index, end), ((leaving, _), (arriving, _)) in forks.items():
        # Traffic keeps to the right, so the outer border of each carriageway is its right one.
        ahead, behind = (leaving, arriving) if end == 1 else (arriving, leaving)
        result[index, end] = ((behind, 1, True), (ahead, 1, False))
        result[leaving, 0] = (None, (index, 1, False) if end == 1 else (index, -1, True))
        result[arriving, 1] = (None, (index, -1, True) if end == 1 else (index, 1, False))
    return result


def borders(G, index):
    """Both borders of the asphalt as offsets, blended with the neighbours'."""
    edge = G['edges'][index]
    low, high = edge['off'] - edge['half'], edge['off'] + edge['half']
    ends = [[None, None], [None, None]]
    length = edge['line'].length
    for end in (0, 1):
        for k, other in enumerate(G['divided'].get((index, end), ())):
            if other:
                arm = G['edges'][other[0]]
                value = (arm['off'] + other[1] * arm['half']) * (-1 if other[2] else 1)
                if abs(value - (low, high)[k]) > 0.08:
                    ends[k][end] = (value, min(max(reach_of(edge), 8), length * 0.48, arm['line'].length * 0.48))
        if (index, end) in G['divided']:
            continue
        found = G['next'].get((index, end))
        if not found:
            continue
        other, same = found
        arm = G['edges'][other]
        a, b = arm['off'] - arm['half'], arm['off'] + arm['half']
        if not same:
            a, b = -b, -a
        reach = min(reach_of(edge), length * 0.48, arm['line'].length * 0.9)
        if abs(a - low) > 0.08:
            ends[0][end] = (a, reach)
        if abs(b - high) > 0.08:
            ends[1][end] = (b, reach)
    return Blend(low, length, ends[0]), Blend(high, length, ends[1])


def ribbon(line, low, high, start=0.0, stop=None):
    """The strip between two offsets."""
    left, right = beside(line, low, start, stop), beside(line, high, start, stop)
    if left is None or right is None:
        return EMPTY
    ring = np.concatenate((shapely.get_coordinates(left), shapely.get_coordinates(right)[::-1]))
    shape = shapely.Polygon(ring)
    return shape if shape.is_valid else shapely.make_valid(shape, method='structure')


def asphalt(G, index):
    """What a street covers, with straight ends, a disc for each end that rounds it off, and the last cross section at both ends."""
    edge = G['edges'][index]
    line = edge['line']
    c = shapely.get_coordinates(edge['axis'])
    caps = [shapely.Point(at).buffer(edge['half'], quad_segs=4) for at in (c[0], c[-1])]
    low, high = borders(G, index)
    s = np.array((0.0, line.length))
    points, right, _ = frame(line, s)
    ends = [np.array((points[k] + right[k] * low(s)[k], points[k] + right[k] * high(s)[k])) for k in (0, 1)]
    if low.cuts or high.cuts:
        shape = ribbon(line, low, high)
        if not shape.is_empty and shape.area >= 0.5 * line.length * edge['half']:
            return shape, caps, ends
    return edge['axis'].buffer(edge['half'], **FLAT), caps, ends


def covered(G, near, looks=None):
    """The asphalt of streets. Where one goes on as another one both end at a straight joint, others are rounded off only as far as the rest reaches, so that a wide one does not bulge out
    behind a narrow one. `looks` tells the asphalts apart: a side street ends where another asphalt goes on."""
    made = {}

    def of(index):
        if index not in made:
            body, caps, ends = asphalt(G, index)
            made[index] = body, caps, ends, union([body, *caps])
        return made[index]
    edges = G['edges']
    look = {} if looks is None else dict(zip(near, looks))
    result = np.empty(len(near), dtype=object)
    for k, index in enumerate(near):
        body, caps, ends, _ = of(index)
        edge = edges[index]
        parts, cuts = [body], []
        for end, cap in enumerate(caps):
            arms = G['arms'][(edge['a'], edge['b'])[end]]
            others = [(other, at) for other, at in arms if (other, at) != (index, end)]
            on = G['next'].get((index, end))
            mine = rank_at(G, index, end)
            if on or (index, end) in G['divided']:
                # The wedge that a bend leaves open belongs to one of the two.
                if on and index < on[0]:
                    at = next(at for other, at in others if other == on[0] and G['next'].get((other, at), (None,))[0] == index)
                    parts.append(shapely.MultiPoint(np.concatenate((ends[end], of(on[0])[2][at]))).convex_hull)
            elif others:
                rest = [of(other)[3] for other, _ in others]
                parts.append(cap.intersection(union(rest) if len(rest) > 1 else rest[0]))
            else:
                parts.append(cap)
            if looks is not None:
                cuts += [of(other)[0] for other, at in others if other in look and look[other] != look[index] and (on is None or other != on[0]) and rank_at(G, other, at) > mine
                         and edges[other]['level'] == edge['level']]
        shape = union(parts)
        if cuts:
            rest = shape.difference(union(cuts).buffer(-0.1, join_style='mitre'))
            shape = shape if rest.is_empty else rest
        result[k] = shape
    return result


def rank_at(G, index, end):
    """Whose asphalt goes on through a junction: that of the street that carries on, of the more important one, of the wider one."""
    on = G['next'].get((index, end))
    both = (index, on[0]) if on else (index,)
    return on is not None or (index, end) in G['divided'], max(G['edges'][k]['rank'] for k in both), max(G['edges'][k]['half'] for k in both), -min(both)


def paint_lines(edge):
    """The painted lines of a street as (name, what it is, offset)."""
    lane, mid, fore, back = edge['lane'], edge['mid'], edge['fore'], edge['back']
    rank, half, off = edge['rank'], edge['half'], edge['off']
    town = edge['town']
    result = []
    if not edge['painted'] and rank < 7 or rank < 3 or rank == 3 and (town or half < 2.7) or edge['kind'] == 'motorway_link' and half < 1.5:
        return result
    left, right = mid - back * lane, mid + fore * lane
    if rank == 9:
        result += [('motorway_left', 'left', left - 0.08), ('motorway_edge', 'right', right + 0.15)]
        result += [('motorway_lane', 'lane', mid + k * lane) for k in range(1, fore)]
        return result
    fast = edge['speed'] >= 60 or not town
    if fast and (rank >= 5 or 2 * half > 5.8):
        result += [('rural_edge', 'left', max(left, off - half + 0.2)), ('rural_edge', 'right', min(right, off + half - 0.2))]
    inner = 'motorway_lane' if rank == 8 else 'lane' if town else 'rural_lane'
    result += [(inner, 'lane', mid + k * lane) for k in range(1, fore)]
    result += [(inner, 'lane', mid - k * lane) for k in range(1, back)]
    if back:
        if fore + back >= 4 or rank == 7:
            result += [('centre_solid', 'mid', mid - 0.12), ('centre_solid', 'mid', mid + 0.12)]
        elif 2 * half - sum(edge['bays']) > 5.4 or fore + back == 3:
            result.append(('centre' if town else 'rural_centre', 'mid', mid))
    for side, (wide, strict, _) in enumerate(edge['bikes']):
        if wide > 0.8:
            at = mid - back * lane - edge['strip'][0] if side == 0 else mid + fore * lane + edge['strip'][1]
            result.append(('cycle_solid' if strict else 'cycle_line', 'cycle', at))
    return result


def wanted(edge):
    """The lines that the rules want along a street: (name, what, offset, whether it is painted where nothing can be seen)."""
    lines = [(*line, True) for line in paint_lines(edge)]
    if not lines and edge['back'] and edge['rank'] in (2, 3, 4) and 2 * edge['half'] - sum(edge['bays']) > 5:
        # Small streets have a line in the middle only here and there.
        lines = [('centre' if edge['town'] else 'rural_centre', 'mid', edge['mid'], False)]
    if 3 <= edge['rank'] <= 7 and edge['fore'] and not any(what in ('left', 'right') for _, what, _, _ in lines) and edge['surface'] not in ('dirt', 'gravel', 'setts', 'cobble'):
        # Where a kerb is enough, or a narrow road has no room for more, only some have lines at their edges.
        outer = edge['off'] - edge['half'] + 0.2, edge['off'] + edge['half'] - 0.2
        for side, at in enumerate((max(edge['mid'] - edge['back'] * edge['lane'], outer[0]), min(edge['mid'] + edge['fore'] * edge['lane'], outer[1]))):
            if edge['bikes'][side][0] <= 0.8:
                lines.append(('edge', ('left', 'right')[side], at, False))
    return lines


def led(spans, course):
    """The way of a line that the rules want between the parts of it that were seen: it leaves them where they end and is back where the rules want it 15 m further."""
    seen = [(span[0], span[1], np.interp(span[:2], span[3], span[4])) for span in spans if span[2]]
    if not seen:
        return course
    rule = course if callable(course) else lambda s: np.full(np.shape(s), float(course))
    places, offsets = [], []
    for k, (low, high, (first, last)) in enumerate(seen):
        for at, there, other in ((low, first, seen[k - 1][1] if k else -math.inf), (high, last, seen[k + 1][0] if k + 1 < len(seen) else math.inf)):
            knots = [(at, there)]
            if abs(other - at) > 30:
                away = at + math.copysign(15, other - at)
                knots.append((away, float(rule(np.array([away]))[0])))
            places += [knot[0] for knot in knots]
            offsets += [knot[1] for knot in knots]
    order = np.argsort(places, kind='stable')
    return Course(np.array(places)[order], np.array(offsets)[order])


class Course:
    """Where a painted line was seen: offsets at places along the street."""

    def __init__(self, places, offsets):
        self.places, self.offsets, self.cuts = places, offsets, places[1:-1]

    def __call__(self, s):
        return np.interp(s, self.places, self.offsets)


def without(pieces, spans):
    """What is left of pieces (style, start, end) outside of the parts of a street where the photo shows what is painted."""
    for low, high, *_ in spans:
        pieces = [(style, a, b) for style, start, end in pieces for a, b in ((start, min(end, low)), (max(start, high), end)) if b - a > 0.4]
    return pieces


def matched(G, index, name, what, offset):
    """The offset of a painted line as a function of the way, led over to the same line of the neighbours."""
    edge = G['edges'][index]
    length = edge['line'].length
    ends = [None, None]
    for end in (0, 1):
        split = G['divided'].get((index, end))
        if split and what in ('left', 'right'):
            other = split[what == 'right']
            if other:
                arm = G['edges'][other[0]]
                sign = -1 if other[2] else 1
                options = [at * sign for _, kind, at in paint_lines(arm) if kind == ('right' if other[1] > 0 else 'left')]
                if options:
                    ends[end] = (options[0], min(max(reach_of(edge), 8), length * 0.48, arm['line'].length * 0.48))
            elif edge['oneway']:
                # The line in the middle divides into the two that lie between the carriageways.
                street, _, turned = split[1]
                middle = G['edges'][street]['mid'] * (-1 if turned else 1) + 0.12
                ends[end] = (2 * middle - offset, min(18, length * 0.48))
            continue
        found = G['next'].get((index, end))
        if not found:
            continue
        other, same = found
        arm = G['edges'][other]
        options = []
        for _, kind, at in paint_lines(arm):
            if not same:
                at, kind = -at, {'left': 'right', 'right': 'left'}.get(kind, kind)
            if kind == what:
                options.append(at)
        if not options:
            continue
        near = min(options, key=lambda at: abs(at - offset))
        if what in ('lane', 'cycle') and abs(near - offset) > 0.6 * edge['lane'] or abs(near - offset) < 0.05:
            continue
        ends[end] = (near, min(reach_of(edge), length * 0.48, arm['line'].length * 0.9))
    return Blend(offset, length, ends) if any(ends) else offset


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


def is_red(pack, G, line, beside=0.0):
    """Whether a cycle path or a lane for cyclists is red on the photo. Most are, or were once, but not all of them."""
    if pack.look is None or line.length < 4:
        return False
    s = np.linspace(1.5, line.length - 1.5, min(max(int(line.length / 3), 4), 40))
    points, right, _ = frame(line, s)
    points = points + right * beside
    points = points[shapely.contains_xy(pack.region, points)]
    if len(points) < 3:
        return False
    c = pack.look.at(points)
    c = c[ground.light_of(c) >= np.median(ground.light_of(c))]
    grey = np.median(G['street_colours'], axis=0)
    r, g, b = np.median(c, axis=0) / grey * ground.light_of(grey)
    return bool(r - g > 8 and r - b > 14)


def red_runs(pack, G, line, beside=0.0):
    """From where to where a cycle path is red on the photo, in metres along its line. Many are red only where cars cross them."""
    if pack.look is None or line.length < 12:
        return [(0.0, line.length)] if is_red(pack, G, line, beside) else []
    s = np.arange(0.5, line.length, 1.0)
    points, right, _ = frame(line, s)
    points = points + right * beside
    c = pack.look.at(points) / np.median(G['street_colours'], axis=0)
    light = c.mean(axis=1)
    seen = np.isfinite(light) & shapely.contains_xy(pack.region, points)
    if seen.sum() < 8:
        return []
    # Shade is blue and tells little.
    seen &= light > 0.6 * np.median(light[seen])
    red = seen & (c[:, 0] - c[:, 1] > 0.055 * light) & (c[:, 0] - c[:, 2] > 0.095 * light)
    around = np.ones(9)
    share = np.convolve(red, around, 'same') / np.maximum(np.convolve(seen, around, 'same'), 1)
    known = np.convolve(seen, around, 'same') >= 3
    if not known.any():
        return []
    there = np.interp(s, s[known], share[known]) > 0.5
    # Neither red nor grey for a few steps only: another colour begins where it stays.
    for shortest, value in ((8, False), (8, True)):
        edges = np.flatnonzero(np.diff(np.concatenate(([not value], there == value, [not value])).astype(int)))
        for start, stop in zip(edges[::2], edges[1::2]):
            if stop - start < shortest and (start > 0 or stop < len(there)):
                there[start:stop] = not value
    ends = np.flatnonzero(np.diff(np.concatenate(([False], there, [False])).astype(int)))
    return [(max(s[start] - 0.5, 0.0) if start else 0.0, s[stop - 1] + 0.5 if stop < len(s) else line.length) for start, stop in zip(ends[::2], ends[1::2])]


def red_parts(pack, G, line):
    """The parts of a cycle path that are red on the photo, the line itself if it is red all along."""
    runs = red_runs(pack, G, line)
    return [line] if runs == [(0.0, line.length)] else [shapely.ops.substring(line, *run) for run in runs]


def markings(pack, G, noise, ARROWS):
    edges = G['edges']
    near = pack.near_edges
    if len(near) == 0:
        return
    lines = [G['lines'][index] for index in near]
    tree = STRtree(lines)
    for index in near:
        edge = edges[index]
        line, length, level = edge['line'], edge['line'].length, edge['level']
        rank, half, off = edge['rank'], edge['half'], edge['off']
        paints = wanted(edge)
        known, beyond = G['seen'].get(int(index), ({}, []))
        if rank < 1 or length < 1.5:
            continue
        # Where people cross, nothing else is painted.
        free_ground = [G['free_ground'][k] for k in G['free_ground_tree'].query(edge['axis'], predicate='dwithin', distance=half)] if level == 0 else []
        free_ground = union(free_ground) if free_ground else None
        inside = 6 in edge['control'] and length < 28
        real = [len(G['arms'][key]) > 2 for key in (edge['a'], edge['b'])]
        free = [control == 3 or edge['kind'] == 'motorway' or not real[end] for end, control in enumerate(edge['control'])]
        start = 0 if free[0] else edge['clear'][0] + 0.8
        waits = [real[end] and edge['control'][end] in (1, 2, 4) and not (end == 0 and edge['oneway']) for end in (0, 1)]
        end = length if free[1] else length - (edge['stop'][1] if waits[1] else edge['clear'][1] + 0.8)
        first = edge['stop'][0] if waits[0] else start
        # What the photo shows, lies where it was seen.
        for low, high, style, places, offsets, begin in [span for spans in known.values() for span in spans if span[2] not in (None, 'seen', 'course')] + [(low, high, style, *rest) for style, low, high, *rest in beyond]:
            drawn = beside(line, Course(places, offsets), max(begin, 0.0), high)
            if drawn is not None:
                pack.stroke(style, shapely.simplify(drawn if free_ground is None else drawn.difference(free_ground), 0.03), level)
        if paints and not inside and end - start > 3:
            others = [k for k in tree.query(line, predicate='dwithin', distance=half + abs(off) + 9) if near[k] != index and edges[near[k]]['level'] == level]
            crossing = [edges[near[k]]['axis'].buffer(edges[near[k]]['half'] - 0.2, **FLAT) for k in others
                        if edges[near[k]]['rank'] >= rank and not goes_on(edge, edges[near[k]]) and not (rank == 9 and edges[near[k]]['rank'] == 9)]
            # Where a slip road leaves or joins, only the line on its side is open.
            slips = [k for k in others if rank == 9 and edges[near[k]]['rank'] == 8 or rank in (5, 6, 7) and edges[near[k]]['link'] and not edge['link']]
            hole = union([*crossing, *([free_ground] if free_ground is not None else [])]) if crossing or free_ground is not None else None
            open_ = union([edges[near[k]]['axis'].buffer(edges[near[k]]['half'] + 0.3, **FLAT) for k in slips]) if slips else None
            for number, (name, what, offset, sure) in enumerate(paints):
                if not sure and not any(span[2] == 'course' for span in known.get(number, [])):
                    continue
                pieces = [(name, start, end)]
                if what == 'mid' and name in ('centre', 'rural_centre') or what == 'lane' and rank < 8:
                    solid = 'centre_solid' if what == 'mid' else 'lane_solid'
                    ahead = offset > edge['mid'] - 0.01
                    long_ = min(28 if rank >= 5 else 18, (end - start) / 2)
                    pieces = []
                    a, b = start, end
                    if waits[1] and edge['control'][1] in (1, 4) and (what == 'mid' or ahead):
                        pieces.append((solid, end - long_, end))
                        b = end - long_
                    if waits[0] and edge['control'][0] in (1, 4) and (what == 'mid' or not ahead):
                        pieces.append((solid, first, first + long_))
                        a = first + long_
                    pieces.append((name, a, b))
                spans = known.get(number, [])
                course = matched(G, index, name, what, offset)
                on = [span for span in spans if span[2] in ('course', 'seen')]
                if on and what in ('left', 'right', 'cycle'):
                    course = Course(on[0][3], on[0][4])
                if what == 'cycle':
                    if level > 0:
                        painted(pack, G, edge, offset, course, start, end)
                    riders(pack, edge, offset, start, end, real, ARROWS.index('bicycle'))
                if on and what in ('left', 'right'):
                    # The photo says where it lies, but no line runs across the mouth of a big street.
                    pieces = [(name, low, high) for low, high, style, *_ in on if style == 'course']
                else:
                    pieces, course = without(pieces, spans), led(spans, course)
                for style, low, high in pieces:
                    drawn = beside(line, course, low, high)
                    if drawn is None:
                        continue
                    if hole is not None:
                        drawn = drawn.difference(hole)
                    if open_ is not None and what in ('right', 'left'):
                        drawn = drawn.difference(open_)
                    pack.stroke(style, shapely.simplify(drawn, 0.03), level)
        for at_end in (1, 0):
            if waits[at_end] and (int(index), at_end) not in G['waits']:
                bar(pack, edge, at_end, free_ground)
        for way, foot, lane, mask, size in edge['arrows']:
            mid = edge['mid'] if way == 0 else -edge['mid']
            (x, y), angle = spot(line, foot if way == 0 else length - foot, mid + (lane + 0.5) * edge['lane'], backwards=way == 1)
            pack.symbols.append((ARROWS.index(MASKS[mask] + ('_long' if size > 5 else '')), level, x, y, angle))
        crossings(pack, edge, int(index))
    # The lines between lanes run through from one end of a road to the other, over many streets of the map.
    for k in pack.near(G['rows_tree']):
        style, level, line = G['rows'][k]
        pack.stroke(style, line, level)
    lanes_for_people(pack, G)


def painted(pack, G, edge, offset, course, start, end):
    """Red paint on a lane for cyclists, from its line to the gutter."""
    sign = 1 if offset > edge['mid'] else -1
    gutter = edge['off'] + sign * (edge['half'] - 0.5)
    if sign * (gutter - offset) < 0.7 or not is_red(pack, G, edge['line'], (offset + gutter) / 2):
        return
    shape = ribbon(edge['line'], *((course, gutter) if sign > 0 else (gutter, course)), start, end)
    pack.add(23 if edge['level'] > 0 else 10.4, 'cycle', shape, edge['level'])


def riders(pack, edge, offset, start, end, real, sign):
    """The painted bicycle on a lane for cyclists: behind every junction, and again on long ways."""
    right = offset > edge['mid']
    middle = (offset + edge['off'] + (edge['half'] if right else -edge['half'])) / 2
    if not 0.55 < abs(middle - offset) < 1.6:
        return
    length = edge['line'].length
    # On the left they come from the other end.
    first, last, fresh = (start, end, real[0]) if right else (length - end, length - start, real[1])
    s = first + (4 if fresh else 35)
    while s < last - 3:
        (x, y), angle = spot(edge['line'], s if right else length - s, middle if right else -middle, backwards=not right)
        pack.symbols.append((sign, edge['level'], x, y, angle))
        s += 70


def spot(line, s, right, forward=0.0, backwards=False):
    """A place on a street as its driver sees it, with its direction."""
    points, normal, _ = frame(line, [s])
    (x, y), (nx, ny) = points[0], normal[0] / max(np.hypot(*normal[0]), 1e-9)
    fx, fy = ny, -nx
    if backwards:
        fx, fy, nx, ny = -fx, -fy, -nx, -ny
    return (x + nx * right + fx * forward, y + ny * right + fy * forward), math.atan2(fy, fx)


def waiting(edge, end):
    """Where drivers wait at an end of a street, as the two ends of the line painted there; nothing where no line belongs."""
    control = edge['control'][end]
    if control not in (1, 2, 4) or edge['rank'] >= 9 or edge['rank'] == 0 or edge['link'] and control == 2 and edge['line'].length < 15:
        return None
    if edge['town'] and edge['rank'] <= 2 and control == 2:
        return None
    lanes = edge['fore'] if end else edge['back']
    if not lanes:
        return None
    line = edge['line']
    s = line.length - edge['stop'][1] if end else edge['stop'][0]
    mid = edge['mid'] if end else -edge['mid']
    a, _ = spot(line, s, mid + (0.12 if edge['back'] else 0.1), backwards=not end)
    b, _ = spot(line, s, mid + lanes * edge['lane'] - 0.05, backwards=not end)
    return None if math.dist(a, b) < 1.2 else (a, b)


def bar(pack, edge, end, free_ground=None):
    """The line where a driver waits, unless one was seen in front of the crossing there."""
    ends = waiting(edge, end)
    if ends and (free_ground is None or free_ground.distance(shapely.LineString(ends)) > 1.5):
        pack.stroke('yield' if edge['control'][end] == 2 else 'stop', shapely.LineString(ends), edge['level'])


def crossings(pack, edge, index):
    """Collects where people cross, with the line of the path that was mapped for them."""
    for s, sort, paint, island, signals in edge['crossings']:
        point = edge['line'].interpolate(s)
        if not pack.region.contains(point):
            continue
        pack.steps.append((point, edge, s, sort, paint, island, signals, index))


def lanes_for_people(pack, G):
    """Zebra stripes, the broken lines beside a crossing with lights, islands. Whatever has no paint stays without."""
    paths = [path for path in pack.crossings if path['level'] == 0]
    tree = STRtree([path['line'] for path in paths]) if paths else None
    seen, striped = set(), []
    for point, edge, s, sort, paint, island, signals, index in pack.steps:
        key = (round(point.x, 1), round(point.y, 1))
        if key in seen or edge['rank'] == 0:
            continue
        seen.add(key)
        striped_by = G['stripes'].get((index, round(float(s), 1)))
        verdict = G['verdicts'].get((index, round(float(s), 1)))
        if striped_by is not None:
            # The photo tells where the stripes lie.
            s = edge['line'].project(striped_by[1].centroid)
        (x, y), angle = spot(edge['line'], s, 0)
        across = angle + math.pi / 2
        found = None
        if tree is not None:
            for k in tree.query(point, predicate='dwithin', distance=1.2):
                line = paths[k]['line']
                at = line.project(point)
                a, b = line.interpolate(max(at - 2, 0)), line.interpolate(min(at + 2, line.length))
                turn = math.atan2(b.y - a.y, b.x - a.x)
                if math.dist((a.x, a.y), (b.x, b.y)) > 1.5 and abs(math.sin(turn - angle)) > 0.6:
                    if math.cos(turn - across) < 0:
                        turn += math.pi
                    if found is None or paths[k]['sub'] == 'crosswalk':
                        found, across = paths[k], turn
        painted = 'zebra' if 'zebra' in paint or sort == 'zebra' or sort in ('uncontrolled', 'marked') and paint in ('', 'yes') and edge['speed'] <= 50 else \
            'furt' if sort == 'traffic_signals' and paint != 'no' or paint in ('dashes', 'lines', 'yes', 'dots') or 'dashes' in paint else None
        if verdict == 'striped':
            painted = 'zebra'
        elif verdict == 'bare' and 'zebra' not in paint and sort != 'zebra':
            painted = None
        c, n = math.cos(across), math.sin(across)
        lean = max(abs(math.sin(across - angle)), 0.6)
        low, high = (edge['off'] - edge['half']) / lean, (edge['off'] + edge['half']) / lean
        if island and edge['back'] and edge['rank'] >= 2 and 2 * edge['half'] > 7:
            for side in (1, -1):
                (ix, iy), turn = spot(edge['line'], s, edge['mid'], side * 3.4)
                pack.islands.append(shapely.LineString([(ix - math.cos(turn) * 0.9, iy - math.sin(turn) * 0.9), (ix + math.cos(turn) * 0.9, iy + math.sin(turn) * 0.9)]).buffer(0.85, quad_segs=3))
        if painted is None or painted == 'furt' and verdict:
            # The photo shows its lines, which are drawn like all others, or that there are none.
            continue
        reach = ((high if way > 0 else -low) + 0.7 for way in (1, -1))
        signs = [(x + c * way * far - way * math.cos(angle) * 2.6, y + n * way * far - way * math.sin(angle) * 2.6, angle if way > 0 else angle + math.pi) for way, far in zip((1, -1), reach) if way > 0 or edge['back']]
        if striped_by is not None:
            style, shape = striped_by
            for line in shape.geoms:
                pack.stroke(style, line, edge['level'])
            striped.append(shape)
            pack.stripes += signs
            continue
        for part in shapely.get_parts(shapely.LineString([(x + c * low, y + n * low), (x + c * high, y + n * high)]).intersection(pack.carriage)):
            if part.geom_type != 'LineString' or part.length < 2:
                continue
            if painted == 'zebra':
                # Two nodes of the map may mean the same stripes.
                if any(part.distance(other) < 3.5 and part.interpolate(0.5, normalized=True).distance(other) < 4 for other in striped):
                    continue
                striped.append(part)
                # Whole stripes only, as far from one kerb as from the other.
                spare = (part.length + 0.5) % 1.0
                pack.stroke('zebra', shapely.ops.substring(part, spare / 2, part.length - spare / 2), edge['level'])
                pack.stripes += signs
            else:
                for side in (1, -1):
                    pack.stroke('furt', shapely.offset_curve(part, side * 1.9), edge['level'])
    # Everything that belongs to no single street: where people and bicycles cross, broken lines that lead over a junction, hatched areas.
    for k in pack.near(G['loose_tree']):
        style, line = G['loose'][k]
        pack.stroke(style, line)
    for name, surface, order, tone in (('green', 'asphalt', 10.35, G['pale']), ('red', 'cycle', 10.4, 0)):
        shapes = [G[name][k] for k in pack.near(G[name + '_tree'])]
        if shapes:
            shape = union(shapes)
            pack.add(order, surface, shape.intersection(pack.carriage), tone=tone)
            pack.add(8.62, surface, shape.difference(pack.carriage), tone=tone)
    if pack.islands:
        pack.add(11, 'pavement', union(pack.islands), 0, True)


# Metres of kerb for each car if nobody counted them, and which way cars turn from the street to stand there.
EACH = {'parallel': 5.9, 'diagonal': 3.3, 'perpendicular': 2.55}
SLANT = {'parallel': 0.0, 'diagonal': 0.9, 'perpendicular': math.pi / 2}


def stand(pack, signs, line, kerb, inward, s, room, how, deep, on_kerb, onwards, disabled, marked):
    """A place for a car beside a kerb that lies `kerb` metres to the right of a line, with its paint. `inward` is 1 where the street lies to the right of the kerb, `room` how many metres of
    kerb belong to it. Returns x, y and the direction of the car."""
    # Where there is little room, they stand on the pavement with two wheels.
    away = deep / 2 if how != 'parallel' else 0.35 if on_kerb else min(max(deep - 1.0, 0.2), 1.0)
    (x, y), angle = spot(line, s, kerb + inward * away)
    turn = angle - inward * SLANT[how] if how != 'parallel' else angle if onwards else angle + math.pi
    if disabled:
        pack.symbols.append((signs.index('wheelchair'), 0, x - math.cos(turn) * 1.5, y - math.sin(turn) * 1.5, turn))
    if marked:
        lean = deep / 2 / math.tan(SLANT[how]) if how != 'parallel' else 0
        for side in (-0.5, 0.5):
            ends = [spot(line, s + side * room - way * lean, kerb + inward * (deep / 2 + way * (deep / 2 - 0.15)))[0] for way in (-1, 1)]
            pack.stroke('bay', shapely.LineString(ends))
    return x, y, turn


def parked(pack, G, noise):
    """Cars at the kerb: along, slanted or at right angles, as many as live there. Where the city counts its places, just there."""
    edges, signs = G['edges'], G['signs']
    near = pack.near_edges
    places, counted = [], []

    def one(line, kerb, inward, a, b, count, how, deep, chance, index, on_kerb=False, onwards=True, disabled=False, marked=False):
        room = (b - a) / count
        for k in range(count):
            s = a + (k + 0.5) * room
            x, y, turn = stand(pack, signs, line, kerb, inward, s, room, how, deep, on_kerb, onwards, disabled, marked)
            if noise(x * 1.7, y) < chance:
                places.append((x, y, turn + (math.pi if how != 'parallel' and noise(y, x) < 0.25 else 0), index))
    for index in near:
        edge = edges[index]
        if edge['level'] != 0 or edge['rank'] < 1 or not any(edge['bays']):
            continue
        line, length = edge['line'], edge['line'].length
        for side, (deep, (place, way)) in enumerate(zip(edge['bays'], edge['parks'])):
            if deep < 0.9:
                continue
            sign = 1 if side else -1
            known = (edge.get('stands') or (None, None))[side]
            kerb, rest = edge['off'] + sign * edge['half'], dict(on_kerb=place == 'half_on_kerb', onwards=side == 1 or edge['oneway'])
            if known is None:
                a, b = edge['clear'][0] + 3, length - edge['clear'][1] - 3
                if b - a > EACH[way]:
                    one(line, kerb, -sign, a, b, int((b - a) / EACH[way]), way, deep, edge['fill'], index, **rest)
                continue
            for a, b, count, how, share, disabled in known:
                if how != 'parallel' and deep < 3.6:
                    # Nobody found room for them to stand across.
                    how, count = 'parallel', max(int((b - a) / EACH['parallel']), 1)
                one(line, kerb, -sign, a, b, count, how, deep, edge['fill'] * share, index, disabled=disabled, marked=how != 'parallel' or disabled, **rest)
                counted.append(line.interpolate((a + b) / 2))
    for bay in pack.bays:
        street = edges[bay['street']]
        one(bay['line'], 0, bay['side'], 0, bay['line'].length, bay['places'], bay['how'], bay['deep'], street['fill'] * bay['taken'], -1,
            onwards=bay['side'] < 0 or street['oneway'], disabled=bay['disabled'], marked=bay['how'] != 'parallel' or bay['disabled'])
        counted.append(bay['line'].interpolate(0.5, normalized=True))
    counted = STRtree(counted)
    # Parking areas beside a street are long and narrow.
    for lot in pack.strips:
        if len(counted.query(lot, predicate='dwithin', distance=25)):
            continue
        rect = shapely.get_coordinates(shapely.minimum_rotated_rectangle(lot))
        if len(rect) < 5:
            continue
        a, b, c = rect[:3]
        if math.dist(a, b) < math.dist(b, c):
            a, b, c = b, c, rect[3]
        long_, deep = math.dist(a, b), math.dist(b, c)
        turn, inward = math.atan2(b[1] - a[1], b[0] - a[0]), math.atan2(c[1] - b[1], c[0] - b[0])
        fits = lot.area / max(long_ * deep, 0.1)
        if fits < 0.55 or deep < 1.5:
            continue
        across = deep > 3.6
        step = 2.55 if across else 5.9
        for k in range(int(long_ / step)):
            away = step * (k + 0.5) + (long_ % step) / 2
            x, y = a[0] + math.cos(turn) * away + math.cos(inward) * deep / 2, a[1] + math.sin(turn) * away + math.sin(inward) * deep / 2
            if noise(x, y) < 0.72 and lot.contains(shapely.Point(x, y)):
                places.append((x, y, inward if across else turn, -1))
    if not places:
        return
    points = shapely.points([place[:2] for place in places])
    good = np.ones(len(points), dtype=bool)
    # Nobody parks in front of a drive, on a crossing or at a stop.
    hits, others = STRtree(G['axes'][near]).query(points, predicate='dwithin', distance=9)
    for i, j in zip(hits, others):
        other = near[j]
        if other == places[i][3] or not good[i] or edges[other]['level'] != 0 or places[i][3] < 0 and edges[other]['rank'] == 0:
            continue
        gap = edges[other]['half'] - (max(edges[other]['bays']) if places[i][3] < 0 else 0) + (0.9 if edges[other]['rank'] > 0 else 1.4)
        if G['axes'][other].distance(points[i]) < gap:
            good[i] = False
    blocked = [path['line'] for path in pack.crossings] + [step[0] for step in pack.steps]
    if blocked:
        good[STRtree(blocked).query(points, predicate='dwithin', distance=3.8)[0]] = False
    stops = [shapely.Point(p) for name in ('bus_stop',) if name in G['points'] for p in G['points'][name][pack.near(G['point_trees'][name])]]
    if stops:
        # 15 m before and behind the sign, on its side of the street.
        for i, k in zip(*STRtree(stops).query(points, predicate='dwithin', distance=16)):
            x, y, turn, index = places[i]
            if index >= 0:
                line = edges[index]['line']
                s = line.project(points[i])
                p, q = line.interpolate(max(s - 1, 0)), line.interpolate(s + 1)
                turn = math.atan2(q.y - p.y, q.x - p.x)
            dx, dy = x - stops[k].x, y - stops[k].y
            if abs(dy * math.cos(turn) - dx * math.sin(turn)) < 4.5 or math.hypot(dx, dy) < 5:
                good[i] = False
    walls = pack.near(G['house_tree'])
    if len(walls):
        good[STRtree(G['houses'][walls]).query(points, predicate='dwithin', distance=0.8)[0]] = False
    tracks = [G['trams'][k]['line'] for k in pack.near(G['trams_tree'])]
    if tracks:
        good[STRtree(tracks).query(points, predicate='dwithin', distance=2.3)[0]] = False
    # Where the street is dug up or kept clear on this day.
    for name in ('sites', 'closed'):
        if len(G[name]):
            good[G[name + '_tree'].query(points, predicate='dwithin', distance=1.5)[0]] = False
    order = np.flatnonzero(good)
    pairs = STRtree(points[order]).query(points[order], predicate='dwithin', distance=2.2)
    for i, j in zip(*pairs):
        if i > j and good[order[j]]:
            good[order[i]] = False
    for k in np.flatnonzero(good):
        pack.cars.append(places[k][:3])


def pavements(pack, G):
    """What is left of the street space beside the asphalt: pavement where the map knows one, a verge elsewhere."""
    edges = G['edges']
    near = [index for index in pack.near_edges if edges[index]['level'] == 0 and 1 <= edges[index]['rank'] < 8]
    space = pack.space
    rings, bare, fallback, narrow, walked = [], [], [], [], []
    for index in near:
        edge = edges[index]
        line, low, high = edge['line'], edge['off'] - edge['half'], edge['off'] + edge['half']
        walk = [name == 'yes' or name == 'separate' and edge['town'] for name in edge['walks']]
        if not any(walk):
            continue
        known = edge['border'] is not None
        if known:
            left, right = edge['border']
            wide = [min(max(left + low, 0) + 1.2, 9), min(max(right - high, 0) + 1.2, 9)]
            rings.append(edge['axis'].buffer(edge['half'] + max(w for w, use in zip(wide, walk) if use), **ROUND))
            for side in (0, 1):
                if walk[side]:
                    walked.append(ribbon(line, low - wide[0], low) if side == 0 else ribbon(line, high, high + wide[1]))
                else:
                    bare.append(ribbon(line, low - 9, low, 0.5) if side == 0 else ribbon(line, high, high + 9, 0.5))
        elif edge['pave'] > 0.5:
            fallback.append(edge['axis'].buffer(edge['half'] + edge['pave'], **ROUND))
            for side in (0, 1):
                if not walk[side]:
                    narrow.append(ribbon(line, low - 4, low) if side == 0 else ribbon(line, high, high + 4))
    streets = pack.carriage
    paved = []
    if rings:
        whole = union(rings).intersection(space)
        if bare:
            # Beyond the grass beside one carriageway there may be the pavement of the other one.
            whole = whole.difference(union(bare).difference(union(walked)) if walked else union(bare))
        paved.append(whole)
    if fallback:
        whole = union(fallback)
        if narrow:
            whole = whole.difference(union(narrow))
        paved.append(whole.difference(gather([G['houses'][index] for index in pack.houses if G['house'][index][0] != CANOPY])) if len(pack.houses) else whole)
    walks = union(paved).difference(streets) if paved else EMPTY
    # Slivers between the asphalt and a border that was drawn a little differently.
    walks = walks.buffer(-0.12).buffer(0.17, join_style='mitre')
    verge = space.difference(gather([streets, walks], 0.01)) if not space.is_empty else EMPTY
    thin = verge.difference(verge.buffer(-0.45).buffer(0.6, join_style='mitre'))
    walks = union([walks, thin.intersection(union(rings))]) if rings else walks
    return walks.simplify(0.05), verge
