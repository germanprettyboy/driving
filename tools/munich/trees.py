"""Single trees with their height, one by one as they stand. Writes <cache>/trees.npy: x, y, height in metres, and the width of the crown where it was measured.

    python3 trees.py                    # Munich: the tree survey of Bavaria, six regions, 2.7 GB
    CITY=heidelberg python3 trees.py    # the height model of Baden-Württemberg, 1.7 GB: every top that is not a house, with the ground that its crown covers
"""
import glob
import os
import pickle
import re
import sqlite3
import zipfile
from multiprocessing import Pool

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage

import ground
from area import BOTTOM, CACHE, CITY, LEFT, PACK, RIGHT, TOP
from survey import from_grid, get, squares, to_grid

REGIONS = {'munich': (124023, 124024, 124028, 124029, 125046, 126034)}
URL = 'https://geodaten.bayern.de/odd/m/8/baeume3d/data/%d_baeume.gpkg'
MARGIN = 100
# A point in a GeoPackage: eight bytes about the file, five about the kind of shape, then two numbers.
POINT = np.dtype([('head', 'S13'), ('x', '<f8'), ('y', '<f8')])


def read(file):
    base = sqlite3.connect(f'file:{file}?mode=ro', uri=True)
    found = []
    for (table,) in base.execute('select table_name from gpkg_contents').fetchall():
        columns = [row[1] for row in base.execute(f'pragma table_info("{table}")')]
        place = next(name for name in columns if name in ('geom', 'geometry', 'shape'))
        rows = [row for row in base.execute(f'select "{place}", baumhoehe from "{table}"') if row[0] and len(row[0]) == POINT.itemsize]
        points = np.frombuffer(b''.join(row[0] for row in rows), dtype=POINT)
        x, y = from_grid(np.column_stack((points['x'], points['y']))).T
        height = np.array([row[1] or 0 for row in rows])
        near = (x > LEFT - MARGIN) & (x < RIGHT + MARGIN) & (y > TOP - MARGIN) & (y < BOTTOM + MARGIN)
        found.append(np.column_stack((x, y, height))[near].astype(np.float32))
    return np.concatenate(found)


HEIGHTS = 'https://opengeodata.lgl-bw.de/data/ndom1/ndom1_32_%d_%d_2_bw.zip'
# Metres around a sheet of 2 km that are looked at as well, so that no crown is cut.
AROUND = 16


def sheet(place):
    """Heights above the ground of 2 x 2 km, one number per metre, from north to south."""
    file = os.path.join(CACHE, 'heights', 'ndom1_32_%d_%d_2_bw.zip' % place)
    found = np.zeros((2000, 2000), dtype=np.float32)
    if not os.path.exists(file):
        return found
    with zipfile.ZipFile(file) as pack:
        for name in pack.namelist():
            if name.endswith('.tif'):
                e, n = (int(v) for v in re.search(r'_32_(\d+)_(\d+)_1_', name).groups())
                with pack.open(name) as stream:
                    picture = Image.open(stream)
                    # Sheets at the border of the country are smaller, so their own corner counts.
                    x, y = picture.tag_v2[33922][3:5] if 33922 in picture.tag_v2 else (e * 1000, (n + 1) * 1000)
                    part = np.asarray(picture, dtype=np.float32)
                left, top = round(x) - place[0] * 1000, (place[1] + 2) * 1000 - round(y)
                found[top:top + part.shape[0], left:left + part.shape[1]] = np.where((part > 0) & (part < 70), part, 0)
    return found


def tops(place):
    """Every tree of a sheet: a top with the slope that belongs to it."""
    e, n = place
    size = 2000 + 2 * AROUND
    height = np.zeros((size, size), dtype=np.float32)
    height[AROUND:-AROUND, AROUND:-AROUND] = sheet(place)
    for dx, dy, here, there in ((-1, 0, (slice(AROUND, -AROUND), slice(0, AROUND)), (slice(None), slice(-AROUND, None))), (1, 0, (slice(AROUND, -AROUND), slice(-AROUND, None)), (slice(None), slice(0, AROUND))),
                                (0, 1, (slice(0, AROUND), slice(AROUND, -AROUND)), (slice(-AROUND, None), slice(None))), (0, -1, (slice(-AROUND, None), slice(AROUND, -AROUND)), (slice(0, AROUND), slice(None)))):
        height[here] = sheet((e + 2 * dx, n + 2 * dy))[there]
    left, top = e * 1000 - AROUND, (n + 2) * 1000 + AROUND
    area = shapely.Polygon(from_grid([(left, top), (left + size, top), (left + size, top - size), (left, top - size)]))

    def drawn(tree, shapes):
        image = Image.new('L', (size, size), 0)
        pen = ImageDraw.Draw(image)
        for k in tree.query(area, predicate='intersects'):
            for part in shapely.get_parts(shapes[k]):
                c = to_grid(shapely.get_coordinates(part.exterior))
                pen.polygon([(x - left, top - y) for x, y in c], fill=1, outline=1)
        return np.asarray(image, dtype=bool)
    # Houses are no trees.
    height[drawn(*KNOWN['walls'])] = 0
    wood = drawn(*KNOWN['woods'])
    smooth = ndimage.gaussian_filter(height, 0.9)
    peak = np.zeros(smooth.shape, dtype=bool)
    # The higher a tree, the further away the next one. In a forest every bump would be a tree of its own, so there only the highest around count.
    for low, high, reach, among in ((2.5, 7, 1, 2), (7, 13, 2, 3), (13, 20, 3, 4), (20, 70, 4, 5)):
        for far, where in ((reach, ~wood), (among, wood)):
            g = np.hypot(*np.mgrid[-far:far + 1, -far:far + 1]) <= far + 0.3
            peak |= (smooth == ndimage.maximum_filter(smooth, footprint=g)) & (smooth >= low) & (smooth < high) & where
    marks, count = ndimage.label(peak)
    if count == 0:
        return np.zeros((0, 4), dtype=np.float32)
    marks[smooth < 1.2] = -1
    flood = ndimage.watershed_ift(np.clip((70 - smooth) * 900, 0, 65535).astype(np.uint16), marks.astype(np.int32))
    best = ndimage.maximum(height, flood, np.arange(1, count + 1))
    inside = (flood > 0) & (height > 0.42 * np.append(0, best)[np.maximum(flood, 0)])
    covered = np.bincount(flood[inside], minlength=count + 1)[1:]
    rows, columns = np.array(ndimage.center_of_mass(peak, marks, np.arange(1, count + 1))).T
    own = (rows >= AROUND) & (rows < size - AROUND) & (columns >= AROUND) & (columns < size - AROUND) & (covered >= 3)
    points = from_grid(np.column_stack((left + columns + 0.5, top - rows - 0.5)))
    return np.column_stack((points, best, 2 * np.sqrt(covered / np.pi)))[own].astype(np.float32)


def from_heights():
    with open(os.path.join(CACHE, 'houses.pickle'), 'rb') as file:
        walls = shapely.buffer(pickle.load(file)['walls'], 0.7, join_style='mitre')
    with open(os.path.join(CACHE, 'land.pickle'), 'rb') as file:
        woods = np.array([part for kind, _, shape in pickle.load(file) if kind == 'forest' for part in shapely.get_parts(shape)], dtype=object)
    for name, shapes in (('walls', walls), ('woods', woods)):
        KNOWN[name] = shapely.STRtree(shapes), shapes
    with Pool(4) as pool:
        trees = np.concatenate(pool.map(tops, squares(2, 1, 0), chunksize=2))
    trees = trees[(trees[:, 0] > LEFT) & (trees[:, 0] < RIGHT) & (trees[:, 1] > TOP) & (trees[:, 1] < BOTTOM)]
    # Masts, cranes and trucks are grey, trees are not.
    packs = np.floor(trees[:, :2] / PACK).astype(int)
    keep = np.ones(len(trees), dtype=bool)
    for place in np.unique(packs, axis=0):
        mine = np.flatnonzero((packs == place).all(axis=1))
        owners, colours = ground.sample((tuple(int(v) for v in place), trees[mine, :2], mine))
        colours = colours.astype(np.float32)
        keep[owners] = (ground.green_of(colours) > 4) | (ground.light_of(colours) < 72)
    return trees[keep]


# Outlines of houses and forests, each with its tree of boxes.
KNOWN = {}

if __name__ == '__main__':
    if CITY == 'heidelberg':
        folder = os.path.join(CACHE, 'heights')
        os.makedirs(folder, exist_ok=True)
        for place in squares(2, 1, 0):
            file = os.path.join(folder, 'ndom1_32_%d_%d_2_bw.zip' % place)
            if not os.path.exists(file) and (data := get(HEIGHTS % place)):
                with open(file, 'wb') as out:
                    out.write(data)
        trees = from_heights()
    else:
        folder = os.path.join(CACHE, 'trees')
        os.makedirs(folder, exist_ok=True)
        for region in REGIONS.get(CITY, ()):
            file = os.path.join(folder, f'{region}_baeume.gpkg')
            if not os.path.exists(file):
                with open(file, 'wb') as out:
                    out.write(get(URL % region))
        trees = np.concatenate([read(file) for file in sorted(glob.glob(os.path.join(folder, '*.gpkg')))])
    np.save(os.path.join(CACHE, 'trees.npy'), trees)
    print(len(trees), 'trees, highest', trees[:, 2].max(), 'm')
