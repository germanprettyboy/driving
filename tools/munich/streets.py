"""Draws the streets of a pack: asphalt with its true borders, pavements, paint, crossings, and cars at the kerb. network.py says how wide everything is.

An edge runs along the line that was mapped. Offsets are metres to the right of it: the asphalt reaches from `off - half` to `off + half`, `mid` lies between the two directions."""
import math

import numpy as np
import shapely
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
        paints = paint_lines(edge)
        if rank < 1 or length < 1.5:
            continue
        inside = 6 in edge['control'] and length < 28
        real = [len(G['arms'][key]) > 2 for key in (edge['a'], edge['b'])]
        free = [control == 3 or edge['kind'] == 'motorway' or not real[end] for end, control in enumerate(edge['control'])]
        start = 0 if free[0] else edge['clear'][0] + 0.8
        waits = [real[end] and edge['control'][end] in (1, 2, 4) and not (end == 0 and edge['oneway']) for end in (0, 1)]
        end = length if free[1] else length - (edge['stop'][1] if waits[1] else edge['clear'][1] + 0.8)
        first = edge['stop'][0] if waits[0] else start
        if paints and not inside and end - start > 3:
            others = [k for k in tree.query(line, predicate='dwithin', distance=half + abs(off) + 9) if near[k] != index and edges[near[k]]['level'] == level]
            crossing = [edges[near[k]]['axis'].buffer(edges[near[k]]['half'] - 0.2, **FLAT) for k in others
                        if edges[near[k]]['rank'] >= rank and not goes_on(edge, edges[near[k]]) and not (rank == 9 and edges[near[k]]['rank'] == 9)]
            # Where a slip road leaves or joins, only the line on its side is open.
            slips = [k for k in others if rank == 9 and edges[near[k]]['rank'] == 8 or rank in (5, 6, 7) and edges[near[k]]['link'] and not edge['link']]
            hole = union(crossing) if crossing else None
            open_ = union([edges[near[k]]['axis'].buffer(edges[near[k]]['half'] + 0.3, **FLAT) for k in slips]) if slips else None
            for name, what, offset in paints:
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
                course = matched(G, index, name, what, offset)
                if what == 'cycle':
                    painted(pack, G, edge, offset, course, start, end)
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
            if waits[at_end]:
                bar(pack, G, edge, at_end, ARROWS, end - start)
        if rank == 9 and edge['turns'][0]:
            slots(pack, edge, 0, length, ARROWS, (30, 110, 190), long_=True)
        crossings(pack, edge)
    lanes_for_people(pack, G, noise)


def painted(pack, G, edge, offset, course, start, end):
    """Red paint on a lane for cyclists, from its line to the gutter."""
    sign = 1 if offset > edge['mid'] else -1
    gutter = edge['off'] + sign * (edge['half'] - 0.5)
    if sign * (gutter - offset) < 0.7 or not is_red(pack, G, edge['line'], (offset + gutter) / 2):
        return
    shape = ribbon(edge['line'], *((course, gutter) if sign > 0 else (gutter, course)), start, end)
    pack.add(23 if edge['level'] > 0 else 10.4, 'cycle', shape, edge['level'])


def spot(line, s, right, forward=0.0, backwards=False):
    """A place on a street as its driver sees it, with its direction."""
    points, normal, _ = frame(line, [s])
    (x, y), (nx, ny) = points[0], normal[0] / max(np.hypot(*normal[0]), 1e-9)
    fx, fy = ny, -nx
    if backwards:
        fx, fy, nx, ny = -fx, -fy, -nx, -ny
    return (x + nx * right + fx * forward, y + ny * right + fy * forward), math.atan2(fy, fx)


def bar(pack, G, edge, end, ARROWS, room):
    """The line where a driver waits, and the arrows in front of it."""
    control = edge['control'][end]
    if edge['rank'] >= 9 or edge['rank'] == 0 or edge['link'] and control == 2 and edge['line'].length < 15:
        return
    line, level = edge['line'], edge['level']
    s = line.length - edge['stop'][1] if end else edge['stop'][0]
    lanes = edge['fore'] if end else edge['back']
    mid = edge['mid'] if end else -edge['mid']
    inner = mid + (0.12 if edge['back'] else 0.1)
    outer = mid + lanes * edge['lane'] - 0.05
    if edge['town'] and edge['rank'] <= 2 and control == 2:
        return
    a, _ = spot(line, s, inner, backwards=not end)
    b, _ = spot(line, s, outer, backwards=not end)
    if math.dist(a, b) < 1.2:
        return
    pack.stroke('yield' if control == 2 else 'stop', shapely.LineString([a, b]), level)
    if control == 1:
        slots(pack, edge, 1 - end, s if end else line.length - s, ARROWS, (9, 27, 47) if edge['rank'] >= 5 else (9, 27), room=room)


def slots(pack, edge, way, s, ARROWS, places, room=1e9, long_=False):
    """Arrows on the lanes. `way` is 0 for those who drive along the line, 1 for the others; `s` is where they have to stop, as they count."""
    turns = edge['turns'][way]
    lanes = edge['fore'] if way == 0 else edge['back']
    if not turns:
        if lanes < 2 or edge['rank'] == 9:
            return
        turns = [6 if k == lanes - 1 else 1 if k == 0 and lanes > 2 else 3 if k == 0 else 2 for k in range(lanes)]
    elif all(mask == 2 for mask in turns):
        return
    mid = edge['mid'] if way == 0 else -edge['mid']
    length = edge['line'].length
    for k, mask in enumerate(turns):
        name = MASKS.get(mask)
        if name is None or mask == 2 and long_:
            continue
        for away in places:
            if away + 6 > min(s, room):
                break
            at = s - away
            (x, y), angle = spot(edge['line'], at if way == 0 else length - at, mid + (k + 0.5) * edge['lane'], backwards=way == 1)
            pack.symbols.append((ARROWS.index(name + ('_long' if long_ else '')), edge['level'], x, y, angle))


def crossings(pack, edge):
    """Collects where people cross, with the line of the path that was mapped for them."""
    for s, sort, paint, island, signals in edge['crossings']:
        point = edge['line'].interpolate(s)
        if not pack.region.contains(point):
            continue
        pack.steps.append((point, edge, s, sort, paint, island, signals))


def lanes_for_people(pack, G, noise):
    """Zebra stripes, the broken lines beside a crossing with lights, islands. Whatever has no paint stays without."""
    paths = [path for path in pack.crossings if path['level'] == 0]
    tree = STRtree([path['line'] for path in paths]) if paths else None
    seen = set()
    for point, edge, s, sort, paint, island, signals in pack.steps:
        key = (round(point.x, 1), round(point.y, 1))
        if key in seen or edge['rank'] == 0:
            continue
        seen.add(key)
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
        c, n = math.cos(across), math.sin(across)
        lean = max(abs(math.sin(across - angle)), 0.6)
        low, high = (edge['off'] - edge['half']) / lean, (edge['off'] + edge['half']) / lean
        if island and edge['back'] and edge['rank'] >= 2 and 2 * edge['half'] > 7:
            for side in (1, -1):
                (ix, iy), turn = spot(edge['line'], s, edge['mid'], side * 3.4)
                pack.islands.append(shapely.LineString([(ix - math.cos(turn) * 0.9, iy - math.sin(turn) * 0.9), (ix + math.cos(turn) * 0.9, iy + math.sin(turn) * 0.9)]).buffer(0.85, quad_segs=3))
        if painted is None:
            continue
        cut = shapely.LineString([(x + c * low, y + n * low), (x + c * high, y + n * high)]).intersection(pack.carriage)
        for part in shapely.get_parts(cut):
            if part.geom_type != 'LineString' or part.length < 2:
                continue
            if painted == 'zebra':
                pack.stroke('zebra', part, edge['level'])
                for way in ((1, -1) if edge['back'] else (1,)):
                    reach = (high if way > 0 else -low) + 0.7
                    fx, fy = way * math.cos(angle), way * math.sin(angle)
                    pack.stripes.append((x + c * way * reach - fx * 2.6, y + n * way * reach - fy * 2.6, math.atan2(fy, fx)))
            else:
                for side in (1, -1):
                    pack.stroke('furt', shapely.offset_curve(part, side * 1.9), edge['level'])
    # Bicycles cross on red where the cycle path does.
    red = []
    main = pack.main
    for path in paths:
        if path['sub'] != 'cycle_crossing' and path['kind'] != 'cycleway':
            continue
        for part in shapely.get_parts(path['line'].intersection(main)):
            if part.geom_type != 'LineString' or part.length < 4:
                continue
            c = part.centroid
            if noise(round(c.x / 60), round(c.y / 60)) < 0.55:
                red.append(part.buffer(1.0, **FLAT))
            for side in (1, -1):
                pack.stroke('furt', shapely.offset_curve(part, side * 1.1), path['level'])
    if red:
        pack.add(10.5, 'cycle', union(red).intersection(pack.carriage), 0)
    if pack.islands:
        pack.add(11, 'pavement', union(pack.islands), 0, True)


def parked(pack, G, noise):
    """Cars at the kerb: along, slanted or at right angles, as many as live there."""
    edges = G['edges']
    near = pack.near_edges
    places = []
    for index in near:
        edge = edges[index]
        if edge['level'] != 0 or edge['rank'] < 1 or not any(edge['bays']):
            continue
        line, length = edge['line'], edge['line'].length
        for side, (deep, (place, way)) in enumerate(zip(edge['bays'], edge['parks'])):
            if deep < 0.9:
                continue
            sign = 1 if side else -1
            step = {'parallel': 5.9, 'diagonal': 3.3, 'perpendicular': 2.55}[way]
            # Where there is little room, they stand on the pavement with two wheels.
            offset = edge['off'] + sign * edge['half'] - sign * (deep / 2 if way != 'parallel' else 0.35 if place == 'half_on_kerb' else min(max(deep - 1.0, 0.2), 1.0))
            s, last = edge['clear'][0] + 5.5, length - edge['clear'][1] - 5.5
            while s < last:
                if noise(s + index % 977, side + edge['half']) < edge['fill']:
                    (x, y), angle = spot(line, s, offset)
                    turn = 0 if way == 'parallel' else sign * (math.pi / 2 if way == 'perpendicular' else 0.9)
                    if way == 'parallel' and sign < 0 and not edge['oneway']:
                        turn = math.pi
                    elif way != 'parallel' and noise(x, y) < 0.25:
                        turn += math.pi
                    places.append((x, y, angle + turn, index))
                s += step
    # Parking areas beside a street are long and narrow.
    for lot in pack.strips:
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
        good[STRtree(stops).query(points, predicate='dwithin', distance=11)[0]] = False
    walls = pack.near(G['house_tree'])
    if len(walls):
        good[STRtree(G['houses'][walls]).query(points, predicate='dwithin', distance=0.8)[0]] = False
    tracks = [G['trams'][k]['line'] for k in pack.near(G['trams_tree'])]
    if tracks:
        good[STRtree(tracks).query(points, predicate='dwithin', distance=2.3)[0]] = False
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
        paved.append(whole.difference(union([G['houses'][index] for index in pack.houses if G['house'][index][0] != CANOPY])) if len(pack.houses) else whole)
    walks = union(paved).difference(streets) if paved else EMPTY
    # Slivers between the asphalt and a border that was drawn a little differently.
    walks = walks.buffer(-0.12).buffer(0.17, join_style='mitre')
    verge = space.difference(shapely.union_all([streets, walks], grid_size=0.01)) if not space.is_empty else EMPTY
    thin = verge.difference(verge.buffer(-0.45).buffer(0.6, join_style='mitre'))
    walks = union([walks, thin.intersection(union(rings))]) if rings else walks
    return walks.simplify(0.05), verge
