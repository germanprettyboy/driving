"""Boats that lie at jetties and banks, read from the aerial photos: whatever is no water in the water there, as long and as wide as a boat. Writes <cache>/boats.pickle with `boats`, rows of x, y, direction,
length, width in metres and radians, red, green, blue, and `jetties`, which come from the map.

`python3 boats.py` after osm.py. It fetches the photos of the banks that sharp.py has not fetched for the streets."""
import os
import pickle
from multiprocessing import Pool

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage

import sharp
import survey
from area import CACHE

# Where boats may lie: this far from a jetty or a landing, and this far from the bank of a river that ships use.
JETTY, BANK = 22, 16
# Metres that a boat is long and wide, times as long as wide, at most for a small and for a big one, and how much of the rectangle around it a boat fills.
LONG, WIDE, SLIM, FULL = (3.0, 112.0), (1.1, 12.5), (1.85, 4.3, 11.0), 0.63
# How many steps of colour it takes to tell something from water.
PLAIN = 34


def waters(base):
    """The water on the map, and the part of it where boats lie."""
    wet = [shape for _, shape, tags in base['areas'] if (tags.get('natural') == 'water' or tags.get('waterway') in ('riverbank', 'dock')) and tags.get('intermittent') != 'yes' and shape.area > 400]
    tree = shapely.STRtree(wet)
    landings = [shape for shape, _ in jetties(base)]
    landings += [shapely.Point(x, y).buffer(12) for _, x, y, tags in base['points'] if tags.get('leisure') in ('marina', 'slipway') or tags.get('amenity') in ('boat_rental', 'ferry_terminal')]
    landings += [shape for _, shape, tags in base['areas'] if tags.get('leisure') == 'marina' or tags.get('amenity') == 'boat_rental' or tags.get('sport') in ('rowing', 'canoe', 'sailing') and shape.area < 20000]
    near = [shape.buffer(JETTY) for shape in landings]
    ships = [shapely.LineString(line) for _, _, line, tags in base['lines'] if tags.get('waterway') in ('river', 'canal') and tags.get('CEMT')]
    used = {int(k) for k in tree.query(ships, predicate='intersects')[1]} if ships else set()
    near += [wet[k].boundary.buffer(BANK) for k in sorted(used)]
    # What spans the water or stands in it.
    built = [shape.buffer(3) for _, shape, tags in base['areas'] if tags.get('man_made') in ('bridge', 'breakwater', 'groyne', 'quay') or tags.get('waterway') in ('weir', 'dam') or 'building' in tags or tags.get('lock') == 'yes'
             or tags.get('water') == 'lock']
    built += [shapely.LineString(line).buffer(7) for _, _, line, tags in base['lines'] if tags.get('bridge', 'no') != 'no' and ('highway' in tags or 'railway' in tags) or tags.get('waterway') in ('weir', 'dam', 'lock_gate')]
    near, built = shapely.union_all(near) if near else shapely.Polygon(), shapely.STRtree(built)
    return tree, wet, near.difference(shapely.union_all(built.geometries[np.unique(built.query(near, predicate='intersects'))]))


def jetties(base):
    """Jetties of the map as they lie: [(shape, tags)]."""
    found = []
    for _, _, line, tags in base['lines']:
        if tags.get('man_made') == 'pier' and tags.get('tunnel') != 'yes':
            line = shapely.LineString(line)
            try:
                wide = float(tags.get('width', '').replace(',', '.').split()[0])
            except (ValueError, IndexError):
                wide = 1.0 if line.length < 16 else 1.6
            found.append((line.buffer(wide / 2, cap_style='flat'), tags))
    return found + [(shape, tags) for _, shape, tags in base['areas'] if tags.get('man_made') == 'pier']


def drawn(shapes, cell):
    """Shapes as pixels of a square."""
    image = Image.new('1', (sharp.SIZE, sharp.SIZE), 0)
    pen = ImageDraw.Draw(image)
    for shape in shapes:
        for part in shapely.get_parts(shape):
            if part.geom_type == 'Polygon' and not part.is_empty:
                pen.polygon([tuple(p) for p in sharp.pixels(shapely.get_coordinates(part.exterior), cell)], fill=1)
                for hole in part.interiors:
                    pen.polygon([tuple(p) for p in sharp.pixels(shapely.get_coordinates(hole), cell)], fill=0)
    return np.asarray(image)


def outline(cell):
    """The ground that a square covers, in metres of the game."""
    low = sharp.AROUND * sharp.FINE - 0.5
    high = low + sharp.CELL * sharp.FINE
    return shapely.Polygon(sharp.metres([(low, low), (high, low), (high, high), (low, high)], cell))


def look(cell):
    """The boats of a square."""
    picture = sharp.colours(cell)
    if picture is None:
        return []
    frame = outline(cell).buffer(sharp.AROUND)
    wet = [W['wet'][k] for k in W['tree'].query(frame, predicate='intersects')]
    water = drawn([shape.intersection(frame) for shape in wet], cell)
    zone = drawn([W['zone'].intersection(frame)], cell) & water
    if not zone.any():
        return []
    colour = np.stack([ndimage.uniform_filter(picture[..., k].astype(np.float32), 3) for k in range(3)], axis=-1)
    deep = ndimage.binary_erosion(water, iterations=8)
    usual = np.median(colour[deep if deep.sum() > 2000 else water], axis=0)
    away = np.abs(colour - usual).max(axis=-1)
    # Trees hang over the bank and weeds float in front of it, and both are green, though not as green as a painted deck.
    leaves = np.where(colour[..., 0] > 0.7 * colour[..., 1], colour[..., 1] - np.maximum(colour[..., 0], colour[..., 2]), 0)
    wood = drawn([shape.buffer(0.25) for shape in W['jetties'][W['jetty_tree'].query(frame, predicate='intersects')]], cell)
    green = leaves >= np.maximum(8, usual[1] - max(usual[0], usual[2]) + 4)
    rest = zone & ~wood & ~green
    found = []
    # Boats lie side by side and touch each other and the jetty. What is no boat as a whole may fall apart into boats: the brightest parts of it, or its middle parts.
    for steps, off in ((PLAIN, 0), (PLAIN, 1), (60, 0), (PLAIN, 2), (60, 1), (90, 0), (60, 2), (90, 1), (125, 0), (125, 1)):
        solid = ndimage.binary_opening(rest & (away > steps), iterations=1)
        names, _ = ndimage.label(ndimage.binary_erosion(solid, iterations=off) if off else solid)
        for k, part in enumerate(ndimage.find_objects(names), 1):
            boat = one(names[part] == k, part, off, cell, colour)
            if boat is None:
                continue
            rows, columns = part
            grown = slice(max(rows.start - off - 2, 0), rows.stop + off + 2), slice(max(columns.start - off - 2, 0), columns.stop + off + 2)
            rest[grown] &= ~ndimage.binary_dilation(names[grown] == k, iterations=off + 2)
            if boat:
                found.append(boat)
    return found


def one(mask, part, off, cell, colour):
    """The boat that some pixels show, nothing if they are none, or False if they are something else as a whole. `off` tells how many pixels were taken from their edge."""
    rows, columns = np.nonzero(mask)
    if len(rows) < 40:
        return None
    points = np.column_stack((columns + part[1].start, rows + part[0].start)).astype(float)
    ring = shapely.get_coordinates(shapely.minimum_rotated_rectangle(shapely.MultiPoint(points)))
    if len(ring) < 5:
        return None
    a, b, c = ring[:3]
    if np.hypot(*(b - a)) < np.hypot(*(c - b)):
        a, b, c = b, c, a
    long, wide = (float(np.hypot(*side)) + 1 for side in (b - a, c - b))
    full = len(rows) / (long * wide)
    long, wide = (long + 2 * off) / sharp.FINE, (wide + 2 * off) / sharp.FINE
    slim = SLIM[1] if long < 15 else SLIM[2]
    if not (LONG[0] < long < LONG[1] and WIDE[0] < wide < WIDE[1] and SLIM[0] < long / wide < slim) or full < FULL:
        return None
    middle = (a + c) / 2
    x, y = sharp.metres(middle[None], cell)[0]
    if not W['outlines'][cell].contains(shapely.Point(x, y)):
        return False
    shade = np.median(colour[part][mask], axis=0)
    if shade.max() < 165 and shade.max() - shade.min() < 60 and not len(W['jetty_tree'].query(shapely.Point(x, y), predicate='dwithin', distance=wide / 2 + 5)):
        # Out there it is a float or driftwood, at a jetty a boat under its tarpaulin.
        return False
    ahead = sharp.metres(np.array([a, b]), cell)
    # The bow is the slimmer end.
    along = ((points - middle) @ (b - a)) / np.hypot(*(b - a))
    across = np.abs((points - middle) @ np.array([-(b - a)[1], (b - a)[0]])) / np.hypot(*(b - a))
    ends = [across[along * sign > 0.3 * long * sharp.FINE].max(initial=0) for sign in (1, -1)]
    dx, dy = (ahead[1] - ahead[0]) * (1 if ends[0] <= ends[1] else -1)
    return x, y, float(np.arctan2(dy, dx)), long, wide, *shade


W = {}


def main():
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        base = pickle.load(file)
    W['tree'], W['wet'], W['zone'] = waters(base)
    W['jetties'] = np.array([shape for shape, _ in jetties(base)], dtype=object)
    W['jetty_tree'] = shapely.STRtree(W['jetties'])
    parts = [part for part in shapely.get_parts(W['zone']) if not part.is_empty]
    shapely.prepare(W['zone'])
    cells = set()
    for part in parts:
        ground = survey.to_grid(shapely.get_coordinates(part.envelope)) / sharp.CELL
        (a, b), (c, d) = np.floor(ground.min(axis=0)).astype(int), np.floor(ground.max(axis=0)).astype(int)
        cells |= {(i, j) for i in range(a, c + 1) for j in range(b, d + 1) if (i, j) not in cells and W['zone'].intersects(outline((i, j)))}
    cells = sorted(cells)
    W['outlines'] = {cell: outline(cell) for cell in cells}
    print(len(W['jetties']), 'jetties,', len(cells), 'squares with banks', flush=True)
    sharp.fetch_all(cells)
    with Pool(4) as pool:
        found = [boat for some in pool.map(look, cells, chunksize=4) for boat in some]
    boats = np.array(found, dtype=np.float64).reshape(-1, 8)
    with open(os.path.join(CACHE, 'boats.pickle'), 'wb') as out:
        pickle.dump(dict(boats=boats, jetties=list(W['jetties'])), out, protocol=5)
    print(len(boats), 'boats, metres long', np.percentile(boats[:, 3], (10, 50, 90)).round(1) if len(boats) else '', flush=True)


if __name__ == '__main__':
    main()
