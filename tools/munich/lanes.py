"""Where the lanes of wide and fast roads really lie, read from their white lines. People draw roads within a metre or two; the lines on the photos are exact.

strokes.py found the strokes. Here every road is cut into windows of two periods of a lane line. For each window and each distance from the mapped line one number says which share of the window has paint
there: nearly all of it for a solid line, a third for a broken one. A second one says how much speaks for a broken line by its rhythm (comb.py): old paint that no eye can see still has one, while arrows, which also
fill a third of a window, have none. Arrows lie in the middle of lanes (arrows.py). The lanes go where solid lines lie at their edges and broken ones between them, as the rules want it (RMS), and where that changes least from window to window. So a crash
barrier is not taken for the line at the edge, nor that line for the one between two lanes, even where one of them is worn off, yellow or hidden."""
import math
import os
import pickle
import time
from collections import defaultdict
from multiprocessing import Pool

import numpy as np
import shapely
from scipy import ndimage
from shapely import STRtree, ops

import comb
import ground
import kerb
import photo
from area import CACHE, PACK

# Metres from window to window, half the length of one, and from offset to offset.
STEP, HALF, FINE = 18.0, 18.0, 0.1
# Along a road paint is looked at every so many metres.
ALONG = 0.5
WIDTHS = np.arange(2.75, 4.01, 0.05)
# A ramp with a single lane has more room.
RAMP = np.arange(3.5, 5.61, 0.05)
# So far outside of its ends a road is thought to go on straight.
MORE = 20.0
# What it costs per window when the lanes swing by a metre from the mapped line, or change their width by one.
SWING, GROW = 0.8, 5.0
# What it costs when a line lies a metre beside its place.
BESIDE_IT = 1.2
# And what it costs when the line at the edge of a road lies a metre farther out.
WIDER = 0.45

# How good the paint has to fit, and how much better than anywhere else, before anybody is moved. A road between two that were seen goes along with them.
FITS, BETTER = 0.3, 0.09
NEXT = 250.0

W = {}


def matters(edge):
    lanes = edge['fore'] + edge['back']
    return edge['rank'] >= (3 if max(edge['fore'], edge['back']) > 1 else 5) and edge['level'] >= 0 and not edge['tunnel'] and not edge['round'] and (edge['rank'] >= 7 or not edge['town'] or lanes > 1)


def search_of(edge):
    """How far the lines are looked for beside the place where they should be: in towns the kerbs already tell a lot."""
    return 2.6 if edge['town'] and edge['rank'] < 8 else 3.6


def extended(line):
    c = shapely.get_coordinates(line)
    first, last = c[0] - c[min(1, len(c) - 1)], c[-1] - c[max(len(c) - 2, 0)]
    first, last = first / max(np.hypot(*first), 1e-6), last / max(np.hypot(*last), 1e-6)
    return shapely.LineString(np.vstack((c[0] + first * MORE, c, c[-1] + last * MORE)))


def solid(cover):
    return np.clip((cover - 0.45) / 0.35, 0, 1)


def broken(cover):
    """1 for the share that strokes of a broken line have, less for a line without gaps."""
    return np.interp(cover, (0, 0.1, 0.26, 0.68, 0.9, 1), (0, 0, 1, 1, -0.5, -0.8))


def paint(edge, near):
    """The share of each window that has paint, by distance from the line: windows x offsets, and where the windows are."""
    line = extended(edge['line'])
    length = edge['line'].length
    reach = (edge['fore'] + edge['back']) * 2.0 + search_of(edge) + 2.2 + abs(edge['shift'])
    count = max(round(length / STEP), 1)
    at = (np.arange(count) + 0.5) * length / count
    offsets = np.arange(-reach, reach + FINE / 2, FINE)
    cells = np.zeros((math.ceil((length + 2 * MORE) / ALONG), len(offsets)), dtype=np.float32)
    points = near[:, :4].reshape(-1, 2).astype(float)
    s = shapely.line_locate_point(line, shapely.points(points))
    foot, normal = kerb.frame(line, s)
    o = ((points - foot) * normal).sum(axis=1).reshape(-1, 2)
    s = s.reshape(-1, 2)
    turned = s[:, 0] > s[:, 1]
    s[turned], o[turned] = s[turned][:, ::-1], o[turned][:, ::-1]
    way = s[:, 1] - s[:, 0]
    use = (way > 0.5) & (np.abs(o[:, 1] - o[:, 0]) < 0.12 * way + 0.14) & (np.abs(o).max(axis=1) < reach)
    for (s0, s1), (o0, o1), value in zip(s[use], o[use], near[use, 4]):
        rows = np.arange(max(int(s0 / ALONG), 0), min(int(s1 / ALONG) + 1, len(cells)))
        columns = np.rint((o0 + (o1 - o0) * np.clip(((rows + 0.5) * ALONG - s0) / max(s1 - s0, 1e-6), 0, 1) + reach) / FINE).astype(int)
        np.maximum.at(cells, (rows, np.clip(columns, 0, len(offsets) - 1)), min(float(value) / 0.1, 1.0))
    cells = ndimage.maximum_filter1d(cells, 5, axis=1)
    total = np.concatenate((np.zeros((1, len(offsets)), dtype=np.float32), np.cumsum(cells, axis=0)))
    low = np.maximum(((at + MORE - HALF) / ALONG).astype(int), 0)
    high = np.minimum(((at + MORE + HALF) / ALONG).astype(int), len(cells))
    return at, offsets, (total[high] - total[low]) / (high - low)[:, None]


# So long a piece of road is looked at in one go, with what lies before and behind it.
PIECE, AROUND = 1500.0, 80.0
# Metres per metre that lines may run askew to the road as the map has it.
ASKEW = (-0.036, -0.024, -0.012, 0.0, 0.012, 0.024, 0.036)


def rhythm(run, marks):
    """How much speaks for a broken line at the windows of all roads of a run, found by its rhythm, from 0 to 1. `marks` has (places along the road, offsets) for each of them."""
    edges = W['edges']
    parts = [shapely.get_coordinates(edges[number]['line'])[::-1 if turned else 1] for number, turned in run]
    points = np.concatenate([parts[0], *(part[1:] for part in parts[1:])])
    line = shapely.LineString(points[np.concatenate(([True], np.hypot(*np.diff(points, axis=0).T) > 1e-6))])
    lengths = [edges[number]['line'].length for number, _ in run]
    starts = np.concatenate(([0.0], np.cumsum(lengths)))
    at = np.concatenate([start + (length - own[::-1] if turned else own) for start, length, (_, turned), (own, _) in zip(starts, lengths, run, marks)])
    half = max(round(max(np.abs(offsets).max() for _, offsets in marks) / FINE), 10)
    steps = np.arange(-half, half + 1) * FINE
    names = comb.expected(edges[run[0][0]])
    found = np.zeros((len(at), len(steps)), dtype=np.float32)
    for low in np.arange(0, line.length, PIECE):
        mine = (at >= low) & (at < low + PIECE)
        if mine.any():
            first = max(low - AROUND, 0)
            _, both, least, _ = comb.view(ops.substring(line, first, min(low + PIECE + AROUND, line.length)), steps)
            found[mine] = comb.lines(both, least, names, at[mine] - first, slopes=ASKEW)[0]
    found = np.clip((found - 3.0) / 3.0, 0, 1)
    result, first = [], 0
    for (_, turned), (own, offsets) in zip(run, marks):
        rows = found[first:first + len(own)]
        first += len(own)
        columns = np.clip(np.rint((-offsets if turned else offsets) / FINE).astype(int) + half, 0, 2 * half)
        result.append((rows[::-1] if turned else rows)[:, columns])
    return result


def open_to_view(edge, at):
    """The share of each window where the photo shows the road."""
    half = (edge['fore'] + edge['back']) * edge['lane'] / 2
    s = np.clip(at[:, None] + np.linspace(-HALF, HALF, 7)[None], 0, edge['line'].length).ravel()
    points, normals = kerb.frame(edge['line'], s)
    across = edge['shift'] + np.linspace(-half, half, 5)
    place = (points[:, None] + normals[:, None] * across[None, :, None]).reshape(-1, 2)
    return np.nan_to_num(W['photo'].at(place), nan=0.0).reshape(len(at), -1).mean(axis=1)


def denied(number, edge, at, offsets):
    """Where another road lies already, by window and offset."""
    result = np.zeros((len(at), len(offsets)), dtype=np.float32)
    bands = W['bands'].get(number)
    if bands is not None:
        points, normals = kerb.frame(edge['line'], at)
        some = np.arange(offsets[0], offsets[-1] + 0.4, 0.4)
        place = points[:, None] + normals[:, None] * some[None, :, None]
        inside = shapely.contains_xy(bands, place[..., 0], place[..., 1]).astype(np.float32)
        for row, own in zip(result, inside):
            row[:] = np.interp(offsets, some, own)
    return result


# So many metres beside the middle of a lane an arrow says neither yes nor no.
BESIDE_MIDDLE = 0.5


def pointing(edge, at):
    """The arrows painted on a road: [(window, offset, whether it points along the line, how sure it is)]."""
    arrows = W['arrows']
    if arrows is None or not len(arrows):
        return []
    near = arrows[W['arrow_tree'].query(edge['line'], predicate='dwithin', distance=(edge['fore'] + edge['back']) * 2.0 + search_of(edge) + abs(edge['shift']))]
    s = shapely.line_locate_point(edge['line'], shapely.points(near[:, :2]))
    foot, normal = kerb.frame(edge['line'], s)
    offset, along = ((near[:, :2] - foot) * normal).sum(axis=1), near[:, 2] * normal[:, 1] - near[:, 3] * normal[:, 0]
    good = (s > 0.3) & (s < edge['line'].length - 0.3) & (np.abs(along) > 0.95) & ((near[:, 6] > 0) == (edge['level'] > 0))
    return [(int(np.abs(at - s[k]).argmin()), offset[k], along[k] > 0, min((near[k, 5] - 0.7) / 0.12, 1.0)) for k in np.flatnonzero(good)]


def wishes(edge, offsets, cover, seen, beat, count=None, no=None, arrows=()):
    """How well the paint of every window fits, for each shift of the lanes and each width: windows x shifts x widths, at best 1 for a window that is wholly open to view, and 1 more if arrows lie in the middle of
    its lanes. `beat` is what `rhythm` found."""
    count, back = count or edge['fore'] + edge['back'], edge['back']
    search = search_of(edge)
    shifts = np.arange(-round(search / FINE), round(search / FINE) + 1) * FINE
    ramp = count == 1 and edge['link'] and edge['rank'] == 8
    widths = RAMP if ramp else WIDTHS
    sides = edge['rank'] >= 7 or not edge['town']
    fast = edge['oneway'] and edge['rank'] >= 7 and count > 2
    left = edge['shift'] + shifts[:, None] - count * widths[None] / 2
    at = lambda place: np.clip(np.rint((place - offsets[0]) / FINE).astype(int), 0, len(offsets) - 1)
    # A line whose strokes are easy to see also has their rhythm. By themselves strokes may just as well be arrows. Lanes of the same road are not all equally wide, so a line may lie a little beside its place.
    # Strokes of a warning line stand so close that they cover as much as a worn line without gaps, but only they have a rhythm.
    whole = solid(cover) * (1 - ndimage.maximum_filter1d(beat, 5, axis=1))
    whole, part = spread(whole, BESIDE_IT * FINE, 1), spread(np.maximum(beat, 0.4 * broken(cover) * (1 - whole)), BESIDE_IT * FINE, 1)
    either = np.maximum(whole, part)
    score, most = np.zeros((len(cover), len(shifts), len(widths)), dtype=np.float32), 0.0
    if edge['rank'] >= 8 or not back:
        score += (1.0 if sides else 0.4) * whole[:, at(left)]
        # The lane that turns off a fast road is often narrower than the others.
        last = whole[:, at(left + count * widths)]
        score += np.maximum.reduce([last, 0.95 * whole[:, at(left + count * widths - 0.4)], 0.9 * whole[:, at(left + count * widths - 0.8)]]) if fast else (1.0 if sides else 0.4) * last
        most += 2 if sides else 0
    else:
        # With both directions on one road the outer lanes may be wider, or a hatched area lies between them. In towns hardly any street has lines at its edges, but where it has some they help.
        cost = np.arange(len(offsets)) * WIDER * FINE
        before, behind = np.maximum.accumulate(whole + cost, axis=1) - cost, np.flip(np.maximum.accumulate(np.flip(whole, axis=1) + cost, axis=1) - cost, axis=1)
        score += (1.0 if sides else 0.4) * (before[:, at(left)] + behind[:, at(left + count * widths)])
        most += 2 if sides else 0
    for k in range(1, count):
        middle = back and k == back
        score += (1.5 * either if middle else part)[:, at(left + k * widths)]
        most += 1.5 if middle else 1.0
    # Nothing is painted along the middle of a lane.
    inner = ndimage.maximum_filter1d(np.maximum(np.clip((cover - 0.3) / 0.4, 0, 1), beat), 9, axis=1)
    for k in range(count):
        middle = at(left + (k + 0.5) * widths)
        score -= 0.5 * inner[:, middle]
        if no is not None:
            score -= no[:, middle]
    score /= max(most, 1)
    score -= (0.04 * np.abs(shifts)[:, None] + (0.12 if ramp else 0.3) * np.abs(widths - edge['lane'])[None])[None]
    score *= seen[:, None, None]
    votes = defaultdict(list)
    for window, offset, along, sure in arrows:
        lanes = count - back if along else back
        if lanes:
            place = (offset - left - back * widths[None]) * (1 if along else -1) / widths[None] - 0.5
            votes[window].append(sure * (1 - np.minimum((np.abs(place - np.clip(np.round(place), 0, lanes - 1)) * widths[None] / BESIDE_MIDDLE) ** 2, 2)))
    for window, own in votes.items():
        score[window] += np.mean(own, axis=0)
    return shifts, widths, score


def spread(value, cost, axis):
    """For every place the best value anywhere, less what it costs to get here."""
    ramp = np.arange(value.shape[axis]) * cost
    ramp = ramp[:, None] if axis == 0 else ramp[None]
    up = np.maximum.accumulate(value + ramp, axis=axis) - ramp
    down = np.flip(np.maximum.accumulate(np.flip(value - ramp, axis=axis), axis=axis), axis=axis) + ramp
    return np.maximum(up, down)


def best_course(score):
    """The course through all windows that fits best: index of the shift and of the width by window."""
    a, b = SWING * FINE, GROW * 0.05
    value = [score[0]]
    for row in score[1:]:
        value.append(spread(spread(value[-1], a, 0), b, 1) + row)
    i, j = np.unravel_index(value[-1].argmax(), value[-1].shape)
    result = [(i, j)]
    for row in value[-2::-1]:
        cost = a * np.abs(np.arange(row.shape[0]) - i)[:, None] + b * np.abs(np.arange(row.shape[1]) - j)[None]
        i, j = np.unravel_index((row - cost).argmax(), row.shape)
        result.append((i, j))
    return np.array(result[::-1])


def strokes_of(edge):
    """The strokes on and beside a road, on its own level."""
    reach = (edge['fore'] + edge['back']) * 2.0 + search_of(edge) + 2.2 + abs(edge['shift'])
    near = W['strokes'][W['tree'].query(extended(edge['line']), predicate='dwithin', distance=reach)]
    if W['decks'] is not None and len(near):
        on = np.zeros(len(near), dtype=bool)
        on[W['decks'].query(shapely.points((near[:, :2] + near[:, 2:4]).astype(float) / 2), predicate='intersects')[0]] = True
        near = near[on == (edge['level'] > 0)]
    return near


def parted(number, near):
    """Without the strokes that belong to another road."""
    bands = W['bands'].get(number)
    if bands is None or not len(near):
        return near
    middle = (near[:, :2] + near[:, 2:4]).astype(float) / 2
    return near[~shapely.contains_xy(bands, middle[:, 0], middle[:, 1])]


def follow(run):
    """[(number, whether it runs the other way)] -> [(number, places along it, shift of the lanes there, their width, how good that fits, how much better than elsewhere, share that is open to view)]."""
    scores, marks = [], []
    painted = [paint(W['edges'][number], parted(number, strokes_of(W['edges'][number]))) for number, _ in run]
    beats = rhythm(run, [(at, offsets) for at, offsets, _ in painted])
    for (number, turned), (at, offsets, cover), beat in zip(run, painted, beats):
        edge = W['edges'][number]
        seen = open_to_view(edge, at)
        shifts, widths, score = wishes(edge, offsets, cover, seen, beat, no=denied(number, edge, at, offsets) if number in W['bands'] else None, arrows=pointing(edge, at))
        scores.append(score[::-1, ::-1] if turned else score)
        marks.append((number, turned, at, seen))
    whole = np.concatenate(scores)
    course = best_course(whole)
    result, first = [], 0
    for (number, turned, at, seen), score in zip(marks, scores):
        mine = course[first:first + len(at)]
        first += len(at)
        total = max(float(seen.sum()), 0.3)
        k = np.arange(len(at))
        fit = float(score[k, mine[:, 0], mine[:, 1]].sum()) / total
        # The same course, but farther to one side.
        others = -1.0
        for away in range(8, len(shifts), 2):
            for side in (-away, away):
                beside = mine[:, 0] + side
                if (beside >= 0).all() and (beside < len(shifts)).all():
                    others = max(others, float(score[k, beside].sum(axis=0).max()) / total)
        x, w = shifts[mine[:, 0]], widths[mine[:, 1]]
        result.append((number, at, -x[::-1] if turned else x, float(w.mean()), fit, fit - others, float(seen.mean())))
    return result


def heading(line, end):
    """The way from one end into a line."""
    reach = min(12.0, line.length)
    (x, y), (u, v) = shapely.get_coordinates(shapely.line_interpolate_point(line, [0.0, reach] if end == 0 else [line.length, line.length - reach]))
    return math.atan2(v - y, u - x)


def runs(edges, chosen):
    """Roads that go on as each other with the same lanes, in order: [[(number, whether it runs the other way), ...], ...]."""
    arms = defaultdict(list)
    for k in chosen:
        edge = edges[k]
        arms[edge['a']].append((k, 0))
        arms[edge['b']].append((k, 1))
    alike = lambda one, other, same: (one['kind'], one['link'], one['oneway'], one['level'], one['town']) == (other['kind'], other['link'], other['oneway'], other['level'], other['town']) and (one['fore'], one['back']) == (
        (other['fore'], other['back']) if same else (other['back'], other['fore']))
    on = {}
    for list_ in arms.values():
        for k, end in list_:
            best = None
            for other, at in list_:
                if other == k or not alike(edges[k], edges[other], at != end) or edges[k]['oneway'] and at == end:
                    continue
                turn = abs(math.remainder(heading(edges[k]['line'], end) - heading(edges[other]['line'], at), math.tau))
                if turn > 2.75 and (best is None or turn > best[0]):
                    best = (turn, other, at)
            if best:
                on[k, end] = best[1:]
    on = {key: value for key, value in on.items() if on.get(value) == key}
    result, seen = [], set()
    for k in chosen:
        if k in seen:
            continue
        # Back to the beginning, then forward.
        at, end, around = k, 0, {k}
        while (at, end) in on and on[at, end][0] not in around:
            at, end = on[at, end]
            end = 1 - end
            around.add(at)
        run, end = [], 1 - end
        while at not in seen:
            seen.add(at)
            run.append((at, end == 0))
            if (at, end) not in on:
                break
            at, end = on[at, end]
            end = 1 - end
        result.append(run)
    return result


def band(edge, at, x, wide):
    """The ground below the lanes of a road."""
    s = np.concatenate(([0.0], at, [edge['line'].length]))
    points, normals = kerb.frame(edge['line'], s)
    middle = edge['shift'] + np.concatenate((x[:1], x, x[-1:]))
    half = (edge['fore'] + edge['back']) * wide / 2
    ring = np.concatenate((points + normals * (middle - half)[:, None], (points + normals * (middle + half)[:, None])[::-1]))
    return shapely.Polygon(ring).buffer(0)


def clashes(edges, result):
    """Roads side by side that took each other's lines: (the one that is less sure) -> the ground of the other one. Two carriageways have at least a strip between them."""
    which = [k for k, item in result.items() if edges[k]['oneway'] and edges[k]['line'].length > 40 and item[3] > 0]
    bands = np.array([band(edges[k], *result[k][:3]) for k in which], dtype=object)
    wide = shapely.buffer(bands, 0.35, quad_segs=2)
    found = defaultdict(list)
    for i, j in zip(*STRtree(wide).query(wide, predicate='intersects')):
        one, other = edges[which[i]], edges[which[j]]
        if i >= j or one['level'] != other['level'] or {one['a'], one['b']} & {other['a'], other['b']}:
            continue
        both = wide[i].intersection(wide[j])
        if both.area < 12:
            continue
        ways = []
        for edge in (one, other):
            s = edge['line'].project(both.centroid)
            (a, b), (c, d) = shapely.get_coordinates(shapely.line_interpolate_point(edge['line'], [max(s - 2, 0), min(s + 2, edge['line'].length)]))
            ways.append(math.atan2(d - b, c - a))
        if abs(math.sin(ways[0] - ways[1])) > 0.12:
            continue
        less, more = (i, j) if result[which[i]][4] < result[which[j]][4] else (j, i)
        found[which[less]].append(bands[more].buffer(0.45, quad_segs=2))
    return {k: shapely.union_all(shapes) for k, shapes in found.items()}


def ready(edges, found, photo):
    import marking
    parts = np.concatenate([part for part, _, _ in found.values()])
    # A line without gaps is a single stroke that may be longer than the road that it lies on.
    parts = marking.short(parts[parts[:, 4] > 0.06])
    decks = [edge['line'].buffer((edge['fore'] + edge['back']) * edge['lane'] / 2 + edge['shoulder'] + 2, cap_style='flat') for edge in edges if edge['level'] > 0]
    W.update(edges=edges, bands={}, strokes=parts, tree=STRtree(shapely.linestrings(parts[:, :4].reshape(-1, 2, 2).astype(float))), photo=photo, decks=STRtree(decks) if decks else None, arrows=None)
    file = os.path.join(CACHE, 'arrows.pickle')
    if os.path.exists(file):
        with open(file, 'rb') as source:
            W['arrows'] = pickle.load(source)
        W['arrow_tree'] = STRtree(shapely.points(W['arrows'][:, :2]))
    else:
        print('nobody has looked for arrows yet: arrows.py', flush=True)


def moved(edges, places, found):
    """Lays the roads where their lanes were seen, bend by bend. A place where roads meet goes along with them on average. What is left of the way from the line to the middle of the lanes becomes their `nudge`."""
    pull, total = np.zeros((len(places), 2)), np.zeros(len(places))
    for k, (at, x, weight) in found.items():
        line = edges[k]['line']
        _, normals = kerb.frame(line, np.array([0.0, line.length]))
        for key, normal, away in zip((edges[k]['a'], edges[k]['b']), normals, (x[0], x[-1])):
            pull[key] += normal * away * weight
            total[key] += weight
    pull /= np.maximum(total, 1e-9)[:, None]
    for k, edge in enumerate(edges):
        first, last = pull[edge['a']], pull[edge['b']]
        if k not in found and not first.any() and not last.any():
            continue
        line, length = edge['line'], edge['line'].length
        c = shapely.get_coordinates(line)
        s = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))))
        share = (s / max(s[-1], 1e-9))[:, None]
        if k not in found:
            edge['line'] = shapely.LineString(c + first * (1 - share) + last * share)
            continue
        at, x, _ = found[k]
        _, normals = kerb.frame(line, np.array([0.0, length]))
        # How far the lanes lie beside the place where the ends go.
        ends = x[0] - float(first @ normals[0]), x[-1] - float(last @ normals[1])
        # Bends of the paint that the mapped line does not have.
        more = np.arange(6.0, length - 5.9, 12.0)
        s = np.union1d(np.round(s, 3), np.round(more, 3))
        s = s[np.concatenate(([True], np.diff(s) > 0.05))]
        s[-1] = length
        share = s / length
        points, normals = kerb.frame(line, s)
        soft = np.interp(s, at, x) - ends[0] * (1 - share) - ends[1] * share
        points = points + normals * soft[:, None]
        points[0], points[-1] = c[0] + first, c[-1] + last
        edge['line'] = shapely.simplify(shapely.LineString(points), 0.03)
        edge['nudge'] = (ends[0] + ends[1]) / 2
    for key in np.flatnonzero(total):
        places[key] = (places[key][0] + float(pull[key][0]), places[key][1] + float(pull[key][1]))


# Beyond the lanes of a motorway: samples in metres to the right of its last line, and along the way.
BESIDE = np.arange(-3.0, 6.01, 0.2)


def colours(job):
    """((column, row), [(number, points, normals)]) -> [(number, samples, their colours by distance from the last line, summed up)]."""
    (column, row), roads = job
    if not os.path.exists(os.path.join(photo.FOLDER, f'{column}_{row}.jpg')):
        return []
    pixels, left, top = photo.of_pack(column, row)
    found = []
    for number, points, normals in roads:
        place = np.clip(((points[:, None] + normals[:, None] * BESIDE[None, :, None] - (left, top)) / photo.SCALE).astype(int), 0, pixels.shape[0] - 1)
        found.append((number, len(points), np.median(pixels[place[..., 1], place[..., 0]], axis=0) * len(points)))
    return found


def shoulders(edges, chosen, shift_of):
    """How far the asphalt of motorways goes on beyond the line at their right edge: up to where it gets green or changes its light. (number) -> metres."""
    jobs = defaultdict(list)
    for number in chosen:
        edge = edges[number]
        length = edge['line'].length
        points, normals = kerb.frame(edge['line'], np.arange(min(3, length * 0.1), length, 0.8))
        points = points + normals * (shift_of(edge) + edge.get('nudge', 0) + (edge['fore'] + edge['back']) * edge['lane'] / 2)
        packs = np.floor(points / PACK).astype(int)
        for place in np.unique(packs, axis=0):
            mine = (packs == place).all(axis=1)
            jobs[tuple(int(v) for v in place)].append((number, points[mine], normals[mine]))
    total = {}
    with Pool(int(os.environ.get('WORKERS', 4))) as pool:
        for found in pool.imap_unordered(colours, sorted(jobs.items(), key=lambda job: -len(job[1])), chunksize=1):
            for number, count, colour in found:
                old = total.get(number, (0, 0))
                total[number] = old[0] + count, old[1] + colour
    result = {}
    lanes, beyond = (BESIDE < -0.8), (BESIDE > 0.5)
    for number, (count, colour) in total.items():
        light, green = ground.light_of(colour / count), ground.green_of(colour / count)
        ends = np.flatnonzero(beyond & ((green > np.median(green[lanes]) + 11) | (np.abs(light - np.median(light[lanes])) > 34)))
        if len(ends):
            result[number] = float(BESIDE[ends[0]])
    return result


def measure(edges, places, shift_of):
    """Moves fast and wide roads to where their paint is and gives their lanes the width that they have. Returns what was found: number -> (places along it, shift there, width, fit, how much better than elsewhere,
    open to view, whether it counts)."""
    file = os.path.join(CACHE, 'strokes.pickle')
    if not os.path.exists(file):
        print('nobody has looked for strokes yet, so the roads stay where the map has them: run this again after strokes.py', flush=True)
        return {}
    import marking
    started = time.time()
    with open(file, 'rb') as source:
        found = pickle.load(source)
    chosen = [k for k, edge in enumerate(edges) if matters(edge) and edge['line'].length > 2]
    for edge in edges:
        edge['shift'] = shift_of(edge)
    ready(edges, found, marking.Photo(found))
    del found
    rows = runs(edges, chosen)
    result = {}
    again = rows
    for _ in range(3):
        with Pool(int(os.environ.get('WORKERS', 4))) as pool:
            for found in pool.imap_unordered(follow, sorted(again, key=len, reverse=True), chunksize=4):
                for number, *rest in found:
                    result[number] = rest
        more = {k: shape for k, shape in clashes(edges, result).items() if k not in W['bands']}
        W['bands'].update(more)
        again = [run for run in rows if any(k in more for k, _ in run)]
        if not again:
            break
    counts = {}
    for run in rows:
        length = np.array([edges[k]['line'].length for k, _ in run])
        middle = np.cumsum(length) - length / 2
        sure = np.array([result[k][3] > FITS and result[k][4] > BETTER for k, _ in run])
        for n, (k, _) in enumerate(run):
            # Between two that were seen, or right behind one, a road goes along.
            near = np.abs(middle[sure] - middle[n]).min() - length[n] / 2 if sure.any() else math.inf
            if sure[n] or near < NEXT and result[k][3] > -0.1:
                counts[k] = 1.0 if sure[n] else 0.3
    for k, weight in counts.items():
        at, x, wide, fit, better, seen = result[k]
        edges[k]['lane'], edges[k]['read'] = wide, True
    moved(edges, places, {k: (result[k][0], result[k][1], weight * min(edges[k]['line'].length, 200) * max(result[k][5], 0.1)) for k, weight in counts.items()})
    for k in counts:
        # Where the map says beside which lane its line lies, that place depends on how wide the lanes are.
        edges[k]['nudge'] += edges[k]['shift'] - shift_of(edges[k])
    for edge in edges:
        del edge['shift']
    room = len(W['bands'])
    W.clear()
    for k, wide in shoulders(edges, [k for k in counts if edges[k]['kind'] == 'motorway'], shift_of).items():
        edges[k]['shoulder'] = min(max(wide - 0.3, 0.45), 3.6)
    km = lambda numbers: round(sum(edges[k]['line'].length for k in numbers) / 1000)
    far, length = np.array([np.abs(result[k][1]).mean() for k in counts]), np.array([edges[k]['line'].length for k in counts])
    order = np.argsort(far)
    share = np.cumsum(length[order]) / length.sum()
    print('lanes seen on', km(k for k, weight in counts.items() if weight == 1), 'km and next to that on', km(k for k, weight in counts.items() if weight < 1), 'of', km(chosen), 'km in', len(rows), 'runs,', room, 'made room for the other direction, moved by',
          [round(float(far[order][np.searchsorted(share, q)]), 1) for q in (0.5, 0.9, 0.99)], 'm,', round(time.time() - started), 's', flush=True)
    return {k: (*result[k], counts.get(k, 0)) for k in chosen}
