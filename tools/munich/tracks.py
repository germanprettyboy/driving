"""Tram tracks between switches, with the direction in which they are used. The timetable (timetable.py) and the packs count them in the same order."""
import math

import shapely
from shapely import STRtree

# A tram turns by this much at a switch, not more; in radians.
SHARPEST = 0.75
# Longer pieces than this many metres are cut: a tile holds those whose middle lies in it.
LONGEST = 400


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
