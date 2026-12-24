"""Puts the true curve through the points of the map. Mappers set one every 10 to 30 m, and between two points of a bend the road lies up to two metres further out than the straight
line. Every mapped point stays where it is, so everything that hangs on it still fits. Corners of streets stay corners."""
import math
from collections import defaultdict

import numpy as np

# A sharper turn at one point is a corner, a smaller one no turn at all.
CORNER = math.radians(50)
STRAIGHT = math.radians(0.6)
# How far a single bend between two straight pieces may swing out, how far the arc between two points of a long one, and how close the new points follow the curve, in metres.
SWING = 0.3
MOST = 2.6
CLOSE = 0.03
# Of two neighbours one may weigh so much more than the other.
RATIO = 2.5
# Points closer together say nothing about a direction.
SHORT = 0.8


def turned(a, b):
    """From one direction to another, positive to the right."""
    return (b - a + math.pi) % math.tau - math.pi


def onward(ways, kinds):
    """For both ends of every way up to two points of the way that goes on there most straight."""
    ends = {ref for refs, _ in ways for ref in (refs[0], refs[-1])}
    places = defaultdict(list)
    for w, (refs, _) in enumerate(ways):
        for k, ref in enumerate(refs):
            if ref in ends:
                places[ref].append((w, k))
    found = []
    for w, (refs, c) in enumerate(ways):
        both = []
        for end, inner in ((0, 1), (len(c) - 1, len(c) - 2)):
            p, q = c[end], c[inner]
            course = math.atan2(p[1] - q[1], p[0] - q[0])
            best, least = (), CORNER
            for v, k in places[refs[end]]:
                other = ways[v][1]
                for step in (-1, 1):
                    n = k + step
                    if not 0 <= n < len(other) or v == w and n == inner:
                        continue
                    g = other[n]
                    if math.dist(g, p) < SHORT:
                        continue
                    turn = abs(turned(course, math.atan2(g[1] - p[1], g[0] - p[0]))) + (0 if kinds[v] == kinds[w] else 0.12)
                    if turn < least:
                        best, least = (g, other[n + step]) if 0 <= n + step < len(other) else (g,), turn
            both.append(best)
        found.append(both)
    return found


def bow(p, q, a, b, out):
    """Points between two places on a curve that leaves the straight line between them by the angle `a` and comes back to it by the angle `b`."""
    x, y = q[0] - p[0], q[1] - p[1]
    long = math.hypot(x, y)
    count = math.ceil(math.sqrt(long * (abs(a) + abs(b)) / 8 / CLOSE))
    if count < 2:
        return
    course, reach = math.atan2(y, x), long / 3
    c = (p[0] + math.cos(course + a) * reach, p[1] + math.sin(course + a) * reach)
    d = (q[0] - math.cos(course + b) * reach, q[1] - math.sin(course + b) * reach)
    for k in range(1, count):
        t = k / count
        u = 1 - t
        w = (u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t)
        out.append((w[0] * p[0] + w[1] * c[0] + w[2] * d[0] + w[3] * q[0], w[0] * p[1] + w[1] * c[1] + w[2] * d[1] + w[3] * q[1]))


def curve(points, before, after):
    """The points between each pair of neighbours. `before` and `after` tell how the line goes on beyond its ends, nearest point first."""
    c = [*reversed(before), *points, *after]
    first, last = len(before), len(before) + len(points) - 1
    long = [math.dist(p, q) for p, q in zip(c, c[1:])]
    course = [math.atan2(q[1] - p[1], q[0] - p[0]) for p, q in zip(c, c[1:])]
    turn = [0.0] * len(c)
    for i in range(1, len(c) - 1):
        value = turned(course[i - 1], course[i])
        if STRAIGHT < abs(value) < CORNER and long[i - 1] > SHORT and long[i] > SHORT:
            turn[i] = value
    if not any(turn[first:last + 1]):
        return None
    # A piece belongs to a long bend if the road turns the same way at both of its ends.
    arc = [turn[k] * turn[k + 1] > 0 and min(abs(turn[k]), abs(turn[k + 1])) > 0.3 * max(abs(turn[k]), abs(turn[k + 1])) and long[k] * (abs(turn[k]) + abs(turn[k + 1])) / 16 < MOST for k in range(len(long))]
    reach, share = [(0.0, 0.0)] * len(c), [0.0] * len(c)
    for i in range(1, len(c) - 1):
        if not turn[i]:
            continue
        least = SWING / 0.148 / math.tan(abs(turn[i]) / 2)
        a, b = (long[k] if arc[k] else min(long[k] * (0.5 if turn[other] else 1), least) for k, other in ((i - 1, i - 1), (i, i + 1)))
        a, b = min(a, RATIO * b), min(b, RATIO * a)
        reach[i] = (a, b)
        # In a circle each side turns by half of the angle that it spans.
        share[i] = a / (a + b)
    result = []
    for k in range(first, last):
        p, q = c[k], c[k + 1]
        a, b = -turn[k] * (1 - share[k]), turn[k + 1] * share[k + 1]
        new = []
        if arc[k]:
            bow(p, q, a, b, new)
        elif long[k] > 0:
            x, y = (q[0] - p[0]) / long[k], (q[1] - p[1]) / long[k]
            if a:
                s = reach[k][1]
                bow(p, (p[0] + x * s, p[1] + y * s), a, 0, new)
                if s < long[k] - 0.05:
                    new.append((p[0] + x * s, p[1] + y * s))
            if b:
                s = reach[k + 1][0]
                if s < long[k] - (reach[k][1] if a else 0) - 0.05:
                    new.append((q[0] - x * s, q[1] - y * s))
                bow((q[0] - x * s, q[1] - y * s), q, 0, b, new)
        result.append(new)
    return result


def rounded(ways, kinds):
    """The same ways, each a list of nodes and their places, with more points where the road bends. New points get names that nobody else has."""
    ways = [(list(refs), [(float(x), float(y)) for x, y in c]) for refs, c in ways]
    result, added, swung = [], 0, []
    for w, ((refs, c), (before, after)) in enumerate(zip(ways, onward(ways, kinds))):
        new = curve(c, before, after) if len(c) > 1 else None
        if new is None:
            result.append((refs, np.array(c)))
            continue
        names, places = [refs[0]], [c[0]]
        for k, points in enumerate(new):
            names += [('curve', w, k, n) for n in range(len(points))] + [refs[k + 1]]
            places += points + [c[k + 1]]
            if points:
                p, q = c[k], c[k + 1]
                x, y = points[len(points) // 2]
                swung.append(abs((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / math.dist(p, q))
            added += len(points)
        result.append((names, np.array(places)))
    if swung:
        print('curves:', sum(len(c) for _, c in ways), 'points in', len(ways), 'ways,', added, 'more in', len(swung), 'pieces, which swing out by', np.percentile(swung, [50, 90, 99]).round(2), 'm', flush=True)
    return result
