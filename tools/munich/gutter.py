"""Where the asphalt of a street ends. The road falls to the gutter, and behind it a kerb of about ten centimetres leads up to the pavement. One cross section of the terrain model, which has
one height per square metre, does not show that, but the median of many cross sections along a street does. network.py makes the streets as wide as they are between their kerbs and cuts
them where the width changes.

How good that is: in a square of 1 km in Munich the kerbs lie where the raw laser points, twenty per square metre, show the step, half of them within 0.2 m and three of four within 0.4 m."""
import math
from multiprocessing import Pool

import numpy as np
import shapely

import kerb
import measured
from area import CITY, PACK
from survey import to_grid

# Cross sections every metre, heights along them every 20 cm, as far as a wide road reaches.
ALONG = 1.0
ACROSS = 0.2
FAR = 15.0
T = np.arange(-FAR, FAR + ACROSS / 2, ACROSS)
MIDDLE = len(T) // 2
# The median of so many cross sections counts, and then the mean of three of these blocks.
BLOCK = 5
# The gutter is where the ground begins to rise: its slope over the next metre exceeds that of the road before it by so much.
OUTSIDE, INSIDE = round(1.0 / ACROSS), round(1.6 / ACROSS)
RISE = 0.035
# The terrain models are smoothed, so the gutter seems to lie in front of the kerb: by so much compared with raw laser points (Munich) and with aerial photos (Heidelberg).
BEHIND = 0.55 if CITY == 'munich' else 0.3
# No street space ends where its border was drawn to the centimetre.
VAGUE = 0.4
# A street is cut where a kerb jumps by at least so much, if both pieces have at least so many blocks.
JUMP, SHORTEST = 0.8, 3


def ground_at(points):
    """Height of the terrain at places of the game in metres, not a number where nobody measured."""
    measured.together()
    model = measured.MODEL
    p = to_grid(points.reshape(-1, 2))
    x, y = p[:, 0] - model['left'] - 0.5, model['top'] - p[:, 1] - 0.5
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    deep, wide = model['ground'].shape
    i0, i1, j0, j1 = max(i.min(), 0), min(i.max() + 2, wide), max(j.min(), 0), min(j.max() + 2, deep)
    if i1 - i0 < 2 or j1 - j0 < 2:
        return np.full(points.shape[:-1], np.nan, dtype=np.float32)
    part = np.asarray(model['ground'][j0:j1, i0:i1], dtype=np.float32) / 100
    part[part == 0] = np.nan
    a, b = (x - i).astype(np.float32), (y - j).astype(np.float32)
    i, j = np.clip(i - i0, 0, i1 - i0 - 2), np.clip(j - j0, 0, j1 - j0 - 2)
    z = (part[j, i] * (1 - a) + part[j, i + 1] * a) * (1 - b) + (part[j + 1, i] * (1 - a) + part[j + 1, i + 1] * a) * b
    return z.reshape(points.shape[:-1])


def sections(line, low, high):
    """Cross sections of the terrain above the middle of a street, those of one block taken together, and where along the street they lie."""
    count = max(int((high - low) / ALONG), 1)
    s = low + (np.arange(count) + 0.5) * (high - low) / count
    p, right = kerb.frame(line, s)
    z = ground_at(p[:, None] + right[:, None] * T[None, :, None])
    known = np.isfinite(z[:, MIDDLE])
    if known.mean() < 0.5:
        return None, None
    s, z = s[known], z[known]
    z = np.where(np.isfinite(z), z - np.median(z[:, MIDDLE - 6:MIDDLE + 7], axis=1)[:, None], 0)
    blocks = max(len(s) // BLOCK, 1)
    cuts = np.linspace(0, len(s), blocks + 1).round().astype(int)
    rows = np.array([np.median(z[a:b], axis=0) for a, b in zip(cuts, cuts[1:])])
    if blocks > 1:
        padded = np.concatenate((rows[:1], rows, rows[-1:]))
        rows = (padded[:-2] + padded[1:-1] + padded[2:]) / 3
    return rows, np.array([s[a:b].mean() for a, b in zip(cuts, cuts[1:])])


def gutters(z, start):
    """The first place of every cross section where the ground begins to rise, at least `start` metres from the middle, not a number where there is none. `z` is read from the middle outwards."""
    count = z.shape[1]
    here = slice(INSIDE, count - OUTSIDE)
    more = np.full(z.shape, -1.0)
    more[:, here] = (z[:, INSIDE + OUTSIDE:] - z[:, here]) / (OUTSIDE * ACROSS) - (z[:, here] - z[:, :count - INSIDE - OUTSIDE]) / (INSIDE * ACROSS)
    around = np.lib.stride_tricks.sliding_window_view(np.pad(more, ((0, 0), (3, 3)), constant_values=-1), 7, axis=1).max(axis=2)
    good = (more >= RISE) & (more >= around) & (np.arange(count) * ACROSS >= start)
    at = np.clip(good.argmax(axis=1), 1, count - 2)
    rows = np.arange(len(z))
    a, b, c = more[rows, at - 1], more[rows, at], more[rows, at + 1]
    bend = np.minimum(a - 2 * b + c, -1e-9)
    return np.where(good.any(axis=1), (at + np.clip(0.5 * (a - c) / bend, -0.5, 0.5)) * ACROSS, np.nan)


def kerbs_of(rows, start):
    """Offsets of the kerbs to the left and to the right of the line for every cross section."""
    return np.column_stack((-gutters(rows[:, MIDDLE::-1], start[0]) - BEHIND, gutters(rows[:, MIDDLE:], start[1]) + BEHIND))


def look(jobs):
    """[(number, line, low, high, start, places, borders)] -> [(number, places along the street, offsets of both kerbs)]"""
    found = []
    for number, line, low, high, start, places, borders in jobs:
        rows, s = sections(line, low, high)
        if rows is None:
            continue
        kerbs = kerbs_of(rows, start)
        points, right = kerb.frame(line, s)
        for side, sign in ((0, -1), (1, 1)):
            far = np.abs(kerbs[:, side])
            known = np.isfinite(borders[:, side])
            if known.any():
                # What rises beyond the fence is a garden.
                kerbs[far > np.interp(s, places[known], borders[known, side]) + VAGUE, side] = np.nan
            for k in np.flatnonzero(np.isfinite(kerbs[:, side])):
                # Where another street comes before the kerb, there is none between the two.
                ray = shapely.LineString((points[k], points[k] + right[k] * kerbs[k, side]))
                others = _others['tree'].query(ray, predicate='intersects')
                if (_others['numbers'][others] != number).any():
                    kerbs[k, side] = np.nan
        found.append((number, s, kerbs))
    return found


_others = {}


def ends_of(edges):
    """How far from both of its ends a street is not itself yet, because others cross it there."""
    arms = {}
    for index, edge in enumerate(edges):
        if edge['rank'] >= 1:
            c = shapely.get_coordinates(edge['line'])
            for end, key in ((0, edge['a']), (1, edge['b'])):
                way = c if end == 0 else c[::-1]
                far = way[min(np.searchsorted(np.cumsum(np.hypot(*np.diff(way, axis=0).T)), 8) + 1, len(way) - 1)]
                arms.setdefault(key, []).append((index, end, math.atan2(far[1] - way[0][1], far[0] - way[0][0])))
    result = np.full((len(edges), 2), 0.5)
    for list_ in arms.values():
        for index, end, heading in list_ if len(list_) > 1 else ():
            for other, at, way in list_:
                turn = abs(math.remainder(way - heading, math.tau))
                # Neither the one that goes on counts nor one that splits off at a small angle.
                if (other, at) == (index, end) or not 0.6 < turn < 2.5:
                    continue
                arm = edges[other]
                wide = (arm['fore'] + arm['back']) * arm['lane'] / 2 + 3.5
                result[index, end] = max(result[index, end], min(wide / max(math.sin(turn), 0.35), 18))
    return result


def measure(edges, chosen, shift_of):
    """The kerbs of the `chosen` streets, a dict from their numbers to (places along the street, how far to the right of the line each border of the street space lies there): where along
    them somebody looked and how far to the right of the line the left and the right kerb lie there, not a number where there is none."""
    ends = ends_of(edges)
    streets = [index for index, edge in enumerate(edges) if edge['rank'] >= 1 and edge['level'] == 0]
    _others.update(numbers=np.array(streets), tree=shapely.STRtree([edges[index]['line'] for index in streets]))
    jobs = {}
    for number, (places, borders) in chosen.items():
        edge = edges[number]
        line = edge['line']
        low, high = ends[number][0], line.length - ends[number][1]
        if high - low < 4:
            continue
        # The gutter is no closer than the lanes need.
        half = (edge['fore'] + edge['back']) * min(edge['lane'], 2.4) / 2
        middle = shift_of(edge) + edge.get('nudge', 0)
        start = max(half - middle - 0.8, 1.2), max(half + middle - 0.8, 1.2)
        c = line.interpolate(0.5, normalized=True)
        jobs.setdefault((math.floor(c.x / PACK), math.floor(c.y / PACK)), []).append((number, line, low, high, start, places, borders))
    result = {}
    with Pool(4) as pool:
        for found in pool.imap_unordered(look, sorted(jobs.values(), key=len, reverse=True), chunksize=1):
            for number, *rest in found:
                result[number] = rest
    _others.clear()
    return result


def spread(values):
    """How far some numbers lie from their median, all together, and how many of them there are. Far ones count no more than a metre."""
    good = values[np.isfinite(values)]
    return (float(np.minimum(np.abs(good - np.median(good)), 1.0).sum()), len(good)) if len(good) else (0.0, 0)


def breaks(kerbs, first, last):
    """Before which blocks a street is cut, between `first` and `last`, so that its kerbs are straight in between."""
    best = None
    whole = sum(spread(kerbs[:, side])[0] for side in (0, 1))
    for k in range(max(first, SHORTEST), min(last, len(kerbs) - SHORTEST) + 1):
        parts = kerbs[:k], kerbs[k:]
        away, counts = zip(*(spread(part[:, side]) for part in parts for side in (0, 1)))
        # Both kerbs together have to become clearly straighter.
        if whole - sum(away) < 1.2 * JUMP * SHORTEST / 2 or best is not None and sum(away) >= best[0]:
            continue
        for side in (0, 1):
            if min(counts[side], counts[2 + side]) >= 2 and abs(np.nanmedian(parts[0][:, side]) - np.nanmedian(parts[1][:, side])) >= JUMP:
                best = sum(away), k
                break
    if best is None:
        return []
    k = best[1]
    return breaks(kerbs[:k], first, last) + [k] + [k + more for more in breaks(kerbs[k:], first - k, last - k)]
