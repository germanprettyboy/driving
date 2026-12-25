"""Hatched areas between the two directions of a road, in front of lanes that turn off and around islands. Nobody may drive there, so the lanes lie to both sides of them.

strokes.py has seen their slanted bars. Every bar reaches from the line at one side of the area to the one at the other side, so its ends tell where the area lies and how wide it is. network.py cuts a road
where such an area begins and ends; `gap` is how many metres it takes there."""
import math

import numpy as np
import shapely
from scipy import ndimage
from shapely import STRtree

import kerb
import marking

# Bars are looked for within so many metres of a road, lean by so many degrees, and stand no farther apart. An island may lie between two groups.
REACH, LEAN, NEXT, ISLAND = 6.5, (17, 73), 6.5, 15.0
# An area has so many bars at least and is so many metres long and wide.
BARS, LENGTH, WIDE = 4, 7.0, (0.9, 4.4)
# Its middle lies no farther from where the directions should meet.
ASIDE = 2.8
# One whose width changes by more than this along a road becomes two of different width.
TAPER = 1.1


def matters(edge):
    return edge['fore'] and edge['back'] and edge['rank'] >= 3 and edge['level'] >= 0 and not edge['tunnel'] and not edge['round'] and edge['line'].length > 8


def areas(edge, near):
    """[(from, to, offset of its left border, of its right one)] along a road, from the strokes around it."""
    if len(near) < BARS:
        return []
    # The stripes of a crossing lean as well where it is not at right angles.
    striped = marking.striped(near)
    if striped:
        near = np.delete(near, np.unique(np.concatenate(striped)), axis=0)
    ends = near[:, :4].astype(float).reshape(-1, 2, 2)
    s = shapely.line_locate_point(edge['line'], shapely.points(ends))
    foot, normal = kerb.frame(edge['line'], s.ravel())
    o = ((ends.reshape(-1, 2) - foot) * normal).sum(axis=1).reshape(-1, 2)
    lean = np.degrees(np.arctan2(np.abs(o[:, 1] - o[:, 0]), np.abs(s[:, 1] - s[:, 0])))
    middle = edge.get('nudge', 0) + (edge['back'] - edge['fore']) * edge['lane'] / 2
    good = (lean > LEAN[0]) & (lean < LEAN[1]) & (np.abs(o.mean(axis=1) - middle) < ASIDE + 1.2) & (np.abs(o[:, 1] - o[:, 0]) < WIDE[1] + 0.6)
    near, s, o = near[good], s[good], o[good]
    groups = marking.hatched(near)
    if not groups:
        return []
    bars = np.unique(np.concatenate(groups))
    order = bars[np.argsort(s[bars].mean(axis=1))]
    at = s[order].mean(axis=1)
    found = []
    for run in np.split(order, np.flatnonzero(np.diff(at) > ISLAND) + 1):
        place = s[run].mean(axis=1)
        # Bars that stand alone between others far away are something else.
        if len(run) < BARS or np.median(np.diff(place)) > NEXT:
            continue
        first, last = float(s[run].min()), float(s[run].max())
        side = o[run].argsort(axis=1)
        left, right = o[run][np.arange(len(run)), side[:, 0]], o[run][np.arange(len(run)), side[:, 1]]
        wide = float(np.median(right - left))
        if last - first < LENGTH or not WIDE[0] <= wide <= WIDE[1] or abs((np.median(left) + np.median(right)) / 2 - middle) > ASIDE:
            continue
        found.append((first, last, place, left, right))
    result = []
    for first, last, place, left, right in found:
        soft = ndimage.median_filter(right - left, min(5, len(place) // 2 * 2 - 1), mode='nearest')
        parts = [np.arange(len(place))]
        if len(place) >= 2 * BARS and abs(np.median(soft[:len(soft) // 2]) - np.median(soft[len(soft) // 2:])) > TAPER:
            half = (soft.min() + soft.max()) / 2
            k = max(range(BARS, len(place) - BARS + 1), key=lambda n: abs((soft[:n] > half).mean() - (soft[n:] > half).mean()))
            parts = [np.arange(k), np.arange(k, len(place))]
        borders = [first, *((place[a[-1]] + place[b[0]]) / 2 for a, b in zip(parts, parts[1:])), last]
        for part, low, high in zip(parts, borders, borders[1:]):
            result.append((low, high, float(np.median(left[part])), float(np.median(right[part]))))
    return result


def find(edges, found):
    """All of them: number of the road -> its areas."""
    parts = np.concatenate([part for part, _, _ in found.values()])
    long = np.hypot(parts[:, 2] - parts[:, 0], parts[:, 3] - parts[:, 1])
    parts = parts[(parts[:, 4] > 0.09) & (long > 1.2) & (long < marking.LONG)]
    tree = STRtree(shapely.linestrings(parts[:, :4].reshape(-1, 2, 2).astype(float)))
    chosen = [k for k, edge in enumerate(edges) if matters(edge)]
    lines = np.array([edges[k]['line'] for k in chosen], dtype=object)
    result = {}
    index, hits = tree.query(lines, predicate='dwithin', distance=REACH)
    first = np.searchsorted(index, np.arange(len(chosen) + 1))
    for n, k in enumerate(chosen):
        mine = areas(edges[k], parts[hits[first[n]:first[n + 1]]])
        if mine:
            result[k] = mine
    return result


def cuts(length, own):
    """Where a road is cut for its areas, its ends among them, and the area of each piece: ([distances], [area or None])."""
    at, what = [0.0], []
    for low, high, left, right in own:
        low, high = (0.0 if low < 8 else low - 0.5), (length if high > length - 8 else high + 0.5)
        if low - at[-1] > 0.5:
            at.append(low)
            what.append(None)
        else:
            low = at[-1]
        if high - low < 4:
            continue
        at.append(high)
        what.append((left, right))
    if length - at[-1] > 0.5:
        at.append(length)
        what.append(None)
    else:
        at[-1] = length
    return at, what


def total(areas_):
    return sum(high - low for own in areas_.values() for low, high, _, _ in own), math.fsum(len(own) for own in areas_.values())
