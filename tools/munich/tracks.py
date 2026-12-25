"""Tram tracks between switches, with the direction in which they are used. The timetable (timetable.py) and the packs count them in the same order."""
import math
import os

import numpy as np
import shapely
from shapely import STRtree

import ground
from area import CACHE

# A tram turns by this much at a switch, not more; in radians.
SHARPEST = 0.75
# Longer pieces than this many metres are cut: a tile holds those whose middle lies in it.
LONGEST = 400


# What mappers call the bed of a track.
NOTED = {'grass': 'grass', 'ground': 'grass', 'earth': 'grass', 'ballast': 'gravel', 'gravel': 'gravel', 'asphalt': 'asphalt', 'concrete': 'asphalt', 'paving_stones': 'pavement', 'sett': 'setts', 'cobblestone': 'setts'}
# Metres between two places where the photo is asked, and how many places have to disagree before the bed changes.
STEP, FIRM = 4, 5


def beds(G):
    """What every tram line lies in, as a list of (from, to, surface) in metres: noted by mappers, or as the photo shows it.

    Grass is green, ballast is brown, asphalt and slabs are grey like the streets of the same photo. Neighbouring places and the track
    beside have a say, so that a bed does not change with every shadow."""
    from scipy.spatial import cKDTree
    trams, grey = G['trams'], np.median(G['street_colours'], axis=0)
    lines = np.array([tram['line'] for tram in trams], dtype=object)
    counts = np.maximum((shapely.length(lines) / STEP).astype(int), 1)
    owner = np.repeat(np.arange(len(lines)), counts)
    share = np.concatenate([(np.arange(n) + 0.5) / n for n in counts])
    middle = shapely.get_coordinates(shapely.line_interpolate_point(lines[owner], share, normalized=True))
    ahead = shapely.get_coordinates(shapely.line_interpolate_point(lines[owner], np.minimum(share + 0.5 / counts[owner], 1), normalized=True)) - middle
    ahead /= np.maximum(np.hypot(*ahead.T), 1e-6)[:, None]
    beside = np.column_stack((-ahead[:, 1], ahead[:, 0]))
    offsets = [(u, v) for u in (-1.6, -0.8, 0, 0.8, 1.6) for v in (-0.4, 0, 0.4)] + [(u, v) for u in (-1.2, 0, 1.2) for v in (-1.35, 1.35)]
    file = os.path.join(CACHE, 'tones-beds.npy')
    colours = np.load(file) if os.path.exists(file) else np.zeros(0)
    if len(colours) != len(middle):
        found = ground.at(np.concatenate([middle + ahead * u + beside * v for u, v in offsets])).reshape(len(offsets), -1, 3)
        colours = np.nanmedian(np.where(np.isfinite(found), found, np.nan), axis=0)
        np.save(file, colours)
    light = ground.light_of(colours)
    seen = np.isfinite(light) & (light > 0.42 * ground.light_of(grey))
    own = np.column_stack((ground.green_of(colours), colours[:, 0] - colours[:, 2])) / np.maximum(light, 1)[:, None] - np.array((ground.green_of(grey), grey[0] - grey[2])) / ground.light_of(grey)
    own = np.column_stack((own, light / ground.light_of(grey)))
    own[~seen] = 0
    tree = cKDTree(middle)
    total, weight = np.zeros_like(own), np.zeros(len(own))
    pairs = tree.query_pairs(9, output_type='ndarray')
    for a, b in ((pairs[:, 0], pairs[:, 1]), (pairs[:, 1], pairs[:, 0])):
        parallel = np.abs((ahead[a] * ahead[b]).sum(axis=1)) > 0.9
        w = np.where(seen[b] & parallel, 1.0, 0)
        np.add.at(total, a, own[b] * w[:, None])
        np.add.at(weight, a, w)
    total += own * (seen * 1.5)[:, None]
    weight += seen * 1.5
    green, brown, bright = (total / np.maximum(weight, 0.01)[:, None]).T
    # How badly each bed fits, for grass, gravel and the grey of streets.
    usual = G['usual']['grass']
    lawn = max(0.1, 0.5 * (ground.green_of(usual) / ground.light_of(usual) - ground.green_of(grey) / ground.light_of(grey)))
    stone = 0.12
    misfit = np.column_stack((np.clip((lawn - green) / 0.05, -1, 1), np.clip((stone - brown) / 0.035, -1, 1) + 2 * (green > lawn), np.maximum(np.clip((brown - stone) / 0.035, -1, 1), np.clip((green - lawn) / 0.05, -1, 1)))) * (weight > 0)[:, None]
    result, first = [], np.cumsum(counts) - counts
    for k, tram in enumerate(trams):
        noted = NOTED.get(tram['surface'])
        long = lines[k].length
        if noted:
            result.append([(0, long, noted)])
            continue
        costs = misfit[first[k]:first[k] + counts[k]].copy()
        if tram['speed'] >= 70:
            costs[:, 1] -= 1
        # The cheapest row of beds, where each change costs as well.
        best, back = costs[0], []
        for cost in costs[1:]:
            change = best.min() + FIRM
            back.append(np.where(best <= change, np.arange(3), best.argmin()))
            best = np.minimum(best, change) + cost
        state = int(best.argmin())
        states = [state]
        for previous in back[::-1]:
            state = int(previous[state])
            states.append(state)
        states = states[::-1]
        pieces, start = [], 0
        for n in range(1, counts[k] + 1):
            if n < counts[k] and states[n] == states[start]:
                continue
            name = ('grass', 'gravel', 'asphalt')[states[start]]
            if name == 'asphalt' and np.median(bright[first[k] + start:first[k] + n]) > 1.09:
                name = 'pavement'
            pieces.append((start / counts[k] * long, n / counts[k] * long, name))
            start = n
        result.append(pieces)
    sums = {}
    for pieces in result:
        for a, b, name in pieces:
            sums[name] = sums.get(name, 0) + (b - a) / 1000
    print('beds of trams in km', {name: round(value, 1) for name, value in sums.items()}, flush=True)
    return result


def shorter(c, low, high):
    """Where to cut a long piece between two corners, beginning with its first one."""
    far = [0.0]
    for k in range(low, high):
        far.append(far[-1] + math.dist(c[k], c[k + 1]))
    count = math.ceil(far[-1] / LONGEST)
    found = [low]
    for n in range(1, count):
        k = low + min(range(len(far)), key=lambda k: abs(far[k] - far[-1] * n / count))
        if found[-1] < k < high:
            found.append(k)
    return found


def cut(trams):
    """Every way in pieces from switch to switch: [line, first node, last node, level, one-way, the node of every corner]."""
    same = {}

    def name(ref):
        while ref in same:
            ref = same[ref]
        return ref
    for tram in trams:
        # The ends of a crumb count as one node.
        if tram['line'].length < 0.4 and name(tram['refs'][0]) != name(tram['refs'][-1]):
            same[name(tram['refs'][0])] = name(tram['refs'][-1])
    uses = {}
    for tram in trams:
        for k, ref in enumerate(tram['refs']):
            uses[name(ref)] = uses.get(name(ref), 0) + (1 if k in (0, len(tram['refs']) - 1) else 2)
    pieces = []
    for tram in trams:
        if tram['line'].length < 0.4:
            continue
        refs, c = [name(ref) for ref in tram['refs']], shapely.get_coordinates(tram['line'])
        if tram['turned']:
            refs, c = refs[::-1], c[::-1]
        cuts = [0] + [k for k in range(1, len(refs) - 1) if uses[refs[k]] > 2] + [len(refs) - 1]
        cuts = [k for low, high in zip(cuts, cuts[1:]) for k in shorter(c, low, high)] + cuts[-1:]
        for low, high in zip(cuts, cuts[1:]):
            line = shapely.LineString(c[low:high + 1])
            if line.length > 0.05:
                pieces.append((line, refs[low], refs[high], min(tram['level'], 1), tram['oneway'] or tram['turned'], refs[low:high + 1]))
    return pieces


def build(G):
    pieces = cut(G['trams'])
    ids, tracks = {}, []
    lines = [piece[0] for piece in pieces]
    tree = STRtree(lines)
    for line, p, q, level, oneway, refs in pieces:
        # People drive on the right, so the other track lies on the left. 1 runs along the line, -1 against it, 0 both ways.
        vote = 0
        count = max(int(line.length / 12), 1)
        for k in range(count):
            s = line.length * (k + 0.5) / count
            a, b = line.interpolate(max(s - 1, 0)), line.interpolate(min(s + 1, line.length))
            d = math.dist(a.coords[0], b.coords[0]) or 1
            fx, fy = (b.x - a.x) / d, (b.y - a.y) / d
            x, y = (a.x + b.x) / 2, (a.y + b.y) / 2
            for side in (1, -1):
                probe = shapely.LineString([(x - fy * side * 2.2, y + fx * side * 2.2), (x - fy * side * 6, y + fx * side * 6)])
                if any(lines[i] is not line for i in tree.query(probe, predicate='intersects')):
                    vote -= side
        heading = 1 if oneway else 0 if vote == 0 else 1 if vote > 0 else -1
        c = line.interpolate(0.5, normalized=True)
        tracks.append(dict(line=shapely.simplify(line, 0.03), a=ids.setdefault(p, len(ids)), b=ids.setdefault(q, len(ids)), heading=heading, level=level, refs=refs, middle=(c.x, c.y)))
    print('tram tracks', len(tracks), round(sum(track['line'].length for track in tracks) / 1000), 'km, headings', {h: sum(track['heading'] == h for track in tracks) for h in (-1, 0, 1)})
    return tracks


def tangent(c):
    """Direction in which a line begins, over its first two metres."""
    a = c[0]
    for b in c[1:]:
        if math.dist(a, b) > 2:
            break
    return math.atan2(b[1] - a[1], b[0] - a[0])


def ways_on(tracks, crossings=()):
    """`(track, 0 along its line or 1 against it)` -> [(the same, sharpness of the bend)]: where a tram may go from there. `crossings` are nodes where rails cross without a switch."""
    begins, ends, starts = {}, {}, {}
    for index, track in enumerate(tracks):
        c = shapely.get_coordinates(track['line'])
        for way, (points, first, last) in enumerate(((c, track['a'], track['b']), (c[::-1], track['b'], track['a']))):
            begins[index, way] = tangent(points)
            ends[index, way] = (tangent(points[::-1]) + math.pi, last)
            starts.setdefault(first, []).append((index, way))
    result = {}
    for state, (angle, node) in ends.items():
        found = []
        for other in starts.get(node, ()):
            if other[0] == state[0]:
                continue
            turn = abs((begins[other] - angle + math.pi) % math.tau - math.pi)
            if turn < SHARPEST:
                found.append((other, turn))
        if node in crossings and found:
            found = [min(found, key=lambda item: item[1])]
        result[state] = found
    return result
