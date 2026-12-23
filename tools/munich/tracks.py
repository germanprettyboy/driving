"""Tram tracks between switches, with the direction in which they are used and where trams stop."""
import math

import numpy as np
import shapely
from shapely import STRtree
from shapely.ops import substring


def build(G):
    pieces = []
    degree = {}
    for tram in G['trams']:
        (a, b), (low, high) = tram['ends'], tram['span']
        names = [(low, a), *sorted((at, key) for key, at in tram['inner']), (high, b)]
        length = tram['whole'].length
        names = [(at, key or (round(tram['whole'].interpolate(at, normalized=True).x), round(tram['whole'].interpolate(at, normalized=True).y))) for at, key in names]
        for (s, p), (t, q) in zip(names, names[1:]):
            if (t - s) * length < 0.3:
                continue
            pieces.append([substring(tram['whole'], s, t, normalized=True), p, q, min(tram['level'], 1), tram['oneway']])
    for _, p, q, _, _ in pieces:
        degree[p] = degree.get(p, 0) + 1
        degree[q] = degree.get(q, 0) + 1
    ids = {}
    tracks = []
    lines = [piece[0] for piece in pieces]
    tree = STRtree(lines)
    stops = G['points'].get('stop_position', np.zeros((0, 2)))
    stop_tree = STRtree(shapely.points(stops))
    for line, p, q, level, oneway in pieces:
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
        found = []
        for i in stop_tree.query(line, predicate='dwithin', distance=0.7):
            found.append(line.project(shapely.Point(stops[i])))
        tracks.append(dict(line=shapely.simplify(line, 0.05), a=ids.setdefault(p, len(ids)), b=ids.setdefault(q, len(ids)), heading=heading, level=level, stops=sorted(found), middle=(c.x, c.y)))
    print('tram tracks', len(tracks), round(sum(track['line'].length for track in tracks) / 1000), 'km, stops', sum(len(track['stops']) for track in tracks),
          'headings', {h: sum(track['heading'] == h for track in tracks) for h in (-1, 0, 1)})
    return tracks
