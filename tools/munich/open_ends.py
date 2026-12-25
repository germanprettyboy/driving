"""How many lines end in the open: `python3 open_ends.py [junctions.pickle]`, after junctions.py.

One definition for all runs and both cities, that of loose.anchored(): an end is anchored if it touches another line, a border of the asphalt, a crossing, a red strip or a hatched area, if it lies where a junction
begins, or if so little is missing up to there that no further stroke of a broken line has room. Lines that the rules paint and loose ones are counted alike, by origin and apart for big streets and those with trams.
What ends at the border of the area or where the photo ends is counted apart and is no fault."""
import os
import pickle
import sys
from collections import defaultdict

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
from shapely import STRtree

import loose
from area import BOTTOM, CACHE, LEFT, RIGHT, TOP

# Big streets are those of this rank and more, and tracks lie so close to a line that belongs to them.
BIG, TRAMS = 5, 12.0


def count(found, network):
    """{name: (open, all)} and the places of the open ones: [(x, y, style, origin, big, whether a loose line)]."""
    edges = [edge for edge in network['edges'] if edge['level'] == 0 and edge['rank'] >= 1 and not edge['tunnel']]
    course, rank = loose.Course(edges), np.array([edge['rank'] for edge in edges])
    tracks = STRtree([track['line'] for track in network['trams'] if track['level'] == 0])
    kinds = (*loose.ALONG, *loose.WITHOUT_GAPS)
    origin = found.get('origin') or dict(rows=['?'] * len(found['rows']), free=['?'] * len(found['free']))
    lines, fixed, told = [], [], []
    for (style, level, points), from_ in zip(found['rows'], origin['rows']):
        if len(points) > 1 and level == 0:
            line = shapely.LineString(np.asarray(points, float))
            if style in kinds and line.length > 0.5:
                lines.append((style, line))
                told.append((from_, False))
            elif style != 'bar':
                fixed.append(line)
        elif len(points) > 1:
            # Lines go on across a bridge.
            fixed.append(shapely.LineString(np.asarray(points, float)))
    for (style, points), from_ in zip(found['free'], origin['free']):
        if len(points) > 1:
            line = shapely.LineString(np.asarray(points, float))
            if style in kinds:
                lines.append((style, line))
                told.append((from_, True))
            elif style != 'bar':
                fixed.append(line)
    grounds = [*found['zones'], *found['red'], *[ground for level, ground in found['wedges'] if level == 0]]
    met, _ = loose.anchored(lines, fixed, course, grounds, leading=False)
    ends = np.array([line.coords[at] for _, line in lines for at in (0, -1)])
    points = shapely.points(ends)
    outside = (ends[:, 0] < LEFT + 5) | (ends[:, 0] > RIGHT - 5) | (ends[:, 1] < TOP + 5) | (ends[:, 1] > BOTTOM - 5)
    big = rank[course.roads.nearest(points)] >= BIG
    if len(tracks.geometries):
        big[tracks.query(points, predicate='dwithin', distance=TRAMS)[0]] = True
    result, places = defaultdict(lambda: [0, 0]), []
    for n in range(len(ends)):
        style, (from_, free) = lines[n // 2][0], told[n // 2]
        if outside[n]:
            result['at the border of the area'][1] += 1
            continue
        for name in ('all lines', 'loose lines' if free else 'lines of the rules', 'from ' + from_, *(['big streets and trams', 'loose lines on big streets'] if free else ['big streets and trams']) * bool(big[n])):
            result[name][0] += int(not met[n])
            result[name][1] += 1
        if not met[n]:
            places.append((*ends[n], style, from_, bool(big[n]), free))
    return dict(result), places


def main():
    with open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(CACHE, 'junctions.pickle'), 'rb') as file:
        found = pickle.load(file)
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        network = pickle.load(file)
    result, places = count(found, network)
    for name, (open_, all_) in result.items():
        print(f'{name:28s} {open_:6d} of {all_:6d}  {100 * open_ / max(all_, 1):5.2f} %')
    by = defaultdict(list)
    for x, y, style, from_, big, free in places:
        by[style, 'loose' if free else 'rules'].append(f'{x:.0f}:{y:.0f}')
    for key, list_ in sorted(by.items(), key=lambda item: -len(item[1])):
        print(*key, len(list_), *list_[::max(len(list_) // 6, 1)][:6])


if __name__ == '__main__':
    main()
