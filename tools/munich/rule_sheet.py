"""Photo beside what junctions.py paints: `python3 rule_sheet.py <out.png> <width m> <px per m> <columns> <x>:<y>[:words] … [random:<seed>:<count>:<style>]`.

White: painted by the rules. Light blue: a loose line that the photo told of. Red: red asphalt, holes in it stay open. A place without a photo is hatched and says so, it is no black photo.
JUNCTIONS=<file> looks at another result than that of the cache, SRC=1 at the other photo of Munich."""
import os
import pickle
import random
import sys

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
import shapely.ops
from PIL import Image, ImageDraw
from shapely import STRtree

import comb
import sharp
import survey
from area import CACHE

PATTERNS = dict(comb.PATTERNS, furt=(0.5, 0.2), cycle_furt=(0.5, 0.2), centre=(3, 6), rural_centre=(4, 8), **{'yield': (0.5, 0.25)})
WIDTHS = dict(stop=0.5, bar=0.5, furt=0.12, cycle_furt=0.25, cycle_solid=0.25, motorway_edge=0.3, motorway_block=0.3, block_line=0.3, **{'yield': 0.5})
GRASS, STREET, SMALL, RED, TRACK, RULE, PHOTO, NOTHING = (70, 92, 60), (88, 88, 90), (104, 104, 104), (170, 80, 70), (40, 40, 45), (255, 255, 255), (150, 225, 255), (90, 60, 110)
# The drawing is made so many times larger and then reduced.
FINER = 2


def fill(picture, shape, colour, place):
    """Fills a shape and leaves its holes as they were."""
    mask = Image.new('1', picture.size)
    draw = ImageDraw.Draw(mask)
    for part in shapely.get_parts(shape):
        if part.geom_type == 'Polygon' and not part.is_empty:
            draw.polygon(place(part.exterior.coords), fill=1)
            for hole in part.interiors:
                draw.polygon(place(hole.coords), fill=0)
    picture.paste(colour, mask=mask)


def photo(cx, cy, wide, scale, source):
    """The photo around a place, hatched where there is none, and the share of it that is missing."""
    n = round(wide * scale)
    x, y = np.meshgrid(cx - wide / 2 + (np.arange(n) + 0.5) / scale, cy - wide / 2 + (np.arange(n) + 0.5) / scale)
    points = np.column_stack((x.ravel(), y.ravel()))
    result, there = np.zeros((n * n, 3), np.uint8), np.zeros(n * n, dtype=bool)
    cells = np.floor(survey.to_grid(points) / sharp.CELL).astype(int)
    for cell in {tuple(one) for one in cells.tolist()}:
        picture = sharp.colours(cell, source)
        if picture is None:
            continue
        mine = np.flatnonzero((cells == cell).all(axis=1))
        column, row = np.clip(np.round(sharp.pixels(points[mine], cell)).astype(int), 0, len(picture) - 1).T
        result[mine] = picture[row, column, :3]
        there[mine] = ~sharp.blank(picture)[row, column]
    slanted = (np.add.outer(np.arange(n), np.arange(n)) // 6 % 2 == 0).ravel()
    result[~there & slanted], result[~there & ~slanted] = NOTHING, (60, 40, 75)
    return Image.fromarray(result.reshape(n, n, 3)), 1 - there.mean()


def main():
    out, wide, scale, columns = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4])
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        network = pickle.load(file)
    with open(os.environ.get('JUNCTIONS', os.path.join(CACHE, 'junctions.pickle')), 'rb') as file:
        found = pickle.load(file)
    edges = [edge for edge in network['edges'] if edge['level'] == 0]
    axes, tracks, red = STRtree([edge['axis'] for edge in edges]), STRtree([track['line'] for track in network['trams']]), STRtree(found['red'])
    lines = [(style, shapely.LineString(np.asarray(points, float)), PHOTO) for style, points in found['free'] if len(points) > 1]
    first = len(lines)
    lines += [(style, shapely.LineString(np.asarray(points, float)), RULE) for style, _, points in found['rows'] if len(points) > 1]
    tree, places = STRtree([line for _, line, _ in lines]), []
    for word in sys.argv[5:]:
        if word.startswith('random'):
            _, seed, count, kind = word.split(':')
            for k in random.Random(int(seed)).sample([k for k in range(first, len(lines)) if kind in lines[k][0]], int(count)):
                middle = lines[k][1].interpolate(0.5, normalized=True)
                places.append((middle.x, middle.y, lines[k][0]))
        else:
            x, y, *words = word.split(':')
            places.append((float(x), float(y), ' '.join(words)))
    pictures = []
    for cx, cy, words in places:
        left, missing = photo(cx, cy, wide, scale, int(os.environ.get('SRC', 0)))
        n = left.size[0]
        right, box = Image.new('RGB', (n * FINER, n * FINER), GRASS), shapely.box(cx - wide / 2 - 2, cy - wide / 2 - 2, cx + wide / 2 + 2, cy + wide / 2 + 2)
        place = lambda c: [((x - cx + wide / 2) * scale * FINER, (y - cy + wide / 2) * scale * FINER) for x, y, *_ in c]
        for k in sorted(axes.query(box, predicate='dwithin', distance=15), key=lambda k: edges[k]['rank']):
            fill(right, edges[k]['axis'].buffer(edges[k]['half'], cap_style='flat', quad_segs=4), STREET if edges[k]['rank'] > 1 else SMALL, place)
        for k in red.query(box, predicate='intersects'):
            fill(right, red.geometries[k], RED, place)
        draw = ImageDraw.Draw(right)
        for k in tracks.query(box, predicate='intersects'):
            draw.line(place(tracks.geometries[k].coords), fill=TRACK, width=2)
        for k in np.sort(tree.query(box, predicate='intersects')):
            style, line, colour = lines[k]
            thick = max(round((4 if style == 'zebra' else WIDTHS.get(style, 0.12)) * scale * FINER), 2)
            dash, gap = (0.5, 0.5) if style == 'zebra' else PATTERNS.get(style, (line.length, 1))
            for begin in np.arange(0, max(line.length - 0.02, 0.01), dash + gap):
                draw.line(place(shapely.ops.substring(line, begin, min(begin + dash, line.length)).coords), fill=colour, width=thick)
        both = Image.new('RGB', (n * 2 + 3, n + 13), (20, 20, 20))
        both.paste(left, (0, 13))
        both.paste(right.resize((n, n), Image.LANCZOS), (n + 3, 13))
        ImageDraw.Draw(both).text((3, 1), f'{cx:.0f}:{cy:.0f} {words}' + (f'  {100 * missing:.0f} % without a photo' if missing > 0.005 else ''), fill=(255, 255, 255))
        pictures.append(both)
    a, b = pictures[0].size
    sheet = Image.new('RGB', (columns * (a + 6), -(-len(pictures) // columns) * (b + 6)), (255, 0, 255))
    for k, one in enumerate(pictures):
        sheet.paste(one, (k % columns * (a + 6), k // columns * (b + 6)))
    sheet.save(out)
    print(sheet.size)


if __name__ == '__main__':
    main()
