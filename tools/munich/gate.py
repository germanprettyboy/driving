"""Whether the markings that junctions.py worked out may go into the packs: `python3 gate.py [junctions.pickle]` checks the rules that never bend and places that were judged by eye, and ends with an error if one fails."""
import os
import pickle
import sys

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
from shapely import STRtree

import comb
from area import CACHE, CITY

# How many ends of loose lines may lie in the open.
OPEN = 0.10
# Red paint that the photos show, as (x, y, square metres of it within 14 m at least), and red things that are none: cars, vans, roofs, awnings, a container, a crane.
PAINT = {
    'munich': [(1768, 1325, 60), (-1120, -1670, 40), (-3134, -1753, 40), (46, 1043, 25), (-129, -3674, 30), (-813, -1540, 40), (1100, -3270, 60), (-8965, -12399, 30)],
    'heidelberg': [(-1274, 341, 40), (-1939, -1575, 40), (-2405, 826, 40)],
}
NONE = {
    'munich': [(16148, 5070), (15837, -15507), (14079, -4541), (12810, -4392), (9290, 7956), (9016, -13022), (7330, 5623), (5676, 8848), (2911, -1045), (2896, 2622), (2182, 7100), (1356, -7338), (-38, 3485), (-49, 3064), (-282, -665),
               (-701, -1639), (-980, -2252), (-1479, -6452), (-2241, 6405), (-2593, -3059), (-3792, 2706), (-4760, -2160), (-7785, -12356), (8043, 7787), (-497, -15610)],
    'heidelberg': [(-11972, 9947), (-2228, -1867), (-11536, -9487), (-2179, -2088), (-590, 5529), (-1610, -1985), (412, -72), (-9412, -3952), (-2235, 3769), (-11308, 9938), (-7021, -6110), (-2343, -522), (-3446, 8152), (-4395, 1292),
                   (-6162, 1209), (-3331, 8551), (6656, 2587), (4254, 6457), (-1215, 9772), (-10818, -6322), (-9779, 1027), (-4618, 257), (-9474, 2386), (-5701, 6641), (7221, -2681)],
}
FAILED = []


def check(name, bad, of, limit=0):
    fine = len(bad) <= limit * of if isinstance(limit, float) else len(bad) <= limit
    print('ok    ' if fine else 'FAILED', name, len(bad), 'of', of, *[f'({x:.0f}, {y:.0f})' for x, y in [shapely.get_coordinates(one)[0] for one in bad[:: max(len(bad) // 8, 1)]][:8]], flush=True)
    if not fine:
        FAILED.append(name)


def main():
    with open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(CACHE, 'junctions.pickle'), 'rb') as file:
        found = pickle.load(file)
    rows = [(style, level, shapely.LineString(np.asarray(points, float))) for style, level, points in found['rows'] if len(points) > 1]
    free = [(style, shapely.LineString(np.asarray(points, float))) for style, points in found['free'] if len(points) > 1]
    red = STRtree(found['red'])

    # 1. Broken lines consist of whole strokes.
    broken = [(style, line) for style, _, line in rows if style in comb.PATTERNS]
    uneven = []
    for style, line in broken:
        dash, gap = comb.PATTERNS[style]
        rest = line.length % (dash + gap)
        if 0.2 < rest < 0.75 * dash:
            uneven.append(line)
    check('broken lines that end with a piece of a stroke', uneven, len(broken), 0.01)

    # 2. One line where drivers wait, never two of them close behind each other.
    stops = [line for style, _, line in rows if style == 'stop']
    tree, twice = STRtree(stops), []
    for k, line in enumerate(stops):
        way = np.subtract(line.coords[-1], line.coords[0]) / max(line.length, 1e-6)
        for other in tree.query(line, predicate='dwithin', distance=3.0):
            to = np.subtract(stops[other].coords[-1], stops[other].coords[0]) / max(stops[other].length, 1e-6)
            if other > k and abs(way @ to) > 0.95 and line.project(stops[other].interpolate(0.5, normalized=True)) not in (0.0, line.length):
                twice.append(line)
    check('lines where drivers wait that lie one behind the other', twice, len(stops), 0.01)

    # 3. What the photo shows never doubles what the rules paint.
    along = [line for style, level, line in rows if level == 0 and style not in ('stop', 'yield', 'bar')]
    tree, doubles = STRtree(along), []
    loose = [(style, line) for style, line in free if style != 'furt' and style != 'bar' and line.length > 3]
    for style, line in loose:
        band = line.buffer(0.45, cap_style='flat')
        if sum(along[k].intersection(band).length for k in tree.query(band, predicate='intersects')) > 0.6 * line.length:
            doubles.append(line)
    check('loose lines beside a line of the rules', doubles, len(loose), 0.005)

    # 4. No ends in the open, but for the few that are so in reality.
    away, ends = found.get('open', (1, 1))
    print('ok    ' if away <= OPEN * ends else 'FAILED', 'ends of loose lines in the open', away, 'of', ends)
    if away > OPEN * ends:
        FAILED.append('open ends')

    # 5. Where people wait, nothing red.
    check('lines where drivers wait on red strips', [line for line in stops if sum(line.intersection(found['red'][k]).length for k in red.query(line, predicate='intersects')) > 1.2], len(stops), 0.005)

    # 6. Red paint is where it is, and nowhere else.
    def area(x, y, reach):
        round_ = shapely.Point(x, y).buffer(reach)
        return sum(found['red'][k].intersection(round_).area for k in red.query(round_, predicate='intersects'))

    check('red strips that are missing', [shapely.Point(x, y) for x, y, least in PAINT[CITY] if area(x, y, 14) < least], len(PAINT[CITY]))
    check('red cars and roofs taken for paint', [shapely.Point(x, y) for x, y in NONE[CITY] if area(x, y, 6) > 1], len(NONE[CITY]))
    if FAILED:
        sys.exit('not into the packs: ' + ', '.join(FAILED))
    print('may go into the packs')


if __name__ == '__main__':
    main()
