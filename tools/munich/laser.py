"""Heights of all roofs of Munich, from the points that a laser measured from an aircraft, about twenty per square metre. Writes into the cache:

    above.npy    roofs above the ground, one number per metre, in cm: what measured.py compares the 3D model with
    ground.npy   the terrain, the same way
    fine.npy     the highest point of a roof every 40 cm: enough to see a dormer or a chimney, see bumps.py
    plants.npy   the highest point of everything else every 50 cm, in dm: trees, hedges and bushes, but parked cars and lamps as well, see hedges.py

For the first three only points count that the survey itself calls building or ground, so no tree hides a roof. About 110 GB pass by, of which 15 GB stay. Whoever stops it goes
on where it was.

    python3 laser.py              # all squares with houses, those with most houses first
    python3 laser.py 690,5334     # single squares, as km of the survey's grid

Source: Bayerische Vermessungsverwaltung, www.geodaten.bayern.de, Laserpunkte and DGM1, CC BY 4.0. Heidelberg's survey only publishes one height per metre, see measured.py."""
import io
import os
import pickle
import sys
import time
from multiprocessing import Pool

import numpy as np
from PIL import Image

from area import CACHE
from survey import get, squares, to_grid

POINTS = 'https://geodaten.bayern.de/odd_data/laser/%d_%d.laz'
TERRAIN = 'https://download1.bayernwolke.de/a/dgm/dgm1/%d_%d.tif'
FINE = 2500
PLANTS = 2000
# What the survey calls the points: roofs and walls, and whatever else stands on the ground.
BUILDING, OTHER = 6, 20
# Squares with fewer houses are not worth the way.
HOUSES = 10


def corner():
    """West and north edge in km of the survey's grid, and how many squares lie side by side."""
    places = np.array(squares(1))
    low, high = places.min(axis=0), places.max(axis=0)
    return int(low[0]), int(high[1]) + 1, int(high[0] - low[0]) + 1, int(high[1] - low[1]) + 1


def opened(name, cells, mode='r'):
    """One of the files as a picture of the whole city with `cells` per kilometre."""
    file = os.path.join(CACHE, name + '.npy')
    if not os.path.exists(file):
        _, _, wide, deep = corner()
        np.lib.format.open_memmap(file, mode='w+', dtype=np.uint8 if name == 'plants' else np.uint16, shape=(deep * cells, wide * cells)).flush()
    return np.load(file, mmap_mode=mode)


def fetch(place):
    """Measures one square."""
    # Only who fetches needs this library, not who reads the heights.
    import laspy
    e, n = place
    data, floor = get(POINTS % place), get(TERRAIN % place)
    if not data or not floor:
        return place, None
    with Image.open(io.BytesIO(floor)) as picture:
        below = np.asarray(picture, dtype=np.float32)
    good = below > -900
    below = np.where(good, below, np.median(below[good]) if good.any() else 0)
    fine = np.zeros(FINE * FINE, dtype=np.float32)
    plants = np.zeros(PLANTS * PLANTS, dtype=np.float32)
    total, count = np.zeros(1000 * 1000), np.zeros(1000 * 1000)

    def placed(points, mine):
        """East and south of the corner of the square, and up from the ground right below, halfway between two metres halfway."""
        x, y, z = (np.asarray(values)[mine] for values in (points.x, points.y, points.z))
        x, y = np.clip(x - e * 1000, 0, 999.99), np.clip((n + 1) * 1000 - y, 0, 999.99)
        across, down = np.clip(x - 0.5, 0, 998.999), np.clip(y - 0.5, 0, 998.999)
        c, r = across.astype(int), down.astype(int)
        a, b = across - c, down - r
        return x, y, z - ((below[r, c] * (1 - a) + below[r, c + 1] * a) * (1 - b) + (below[r + 1, c] * (1 - a) + below[r + 1, c + 1] * a) * b)
    with laspy.open(io.BytesIO(data)) as source:
        for points in source.chunk_iterator(3_000_000):
            what = np.asarray(points.classification)
            x, y, up = placed(points, what == OTHER)
            np.maximum.at(plants, (y * 2).astype(int) * PLANTS + (x * 2).astype(int), up.astype(np.float32))
            x, y, up = placed(points, what == BUILDING)
            np.maximum.at(fine, (y * 2.5).astype(int) * FINE + (x * 2.5).astype(int), up.astype(np.float32))
            cell = y.astype(int) * 1000 + x.astype(int)
            total += np.bincount(cell, up, 1000 * 1000)
            count += np.bincount(cell, minlength=1000 * 1000)
    west, north, _, _ = corner()
    row, column = north - 1 - n, e - west

    def write(name, values, cells, unit=100):
        whole = opened(name, cells, 'r+')
        whole[row * cells:(row + 1) * cells, column * cells:(column + 1) * cells] = np.clip(np.round(values * unit), 0, np.iinfo(whole.dtype).max).reshape(cells, cells)
        whole.flush()
    write('fine', fine, FINE)
    write('plants', plants, PLANTS, 10)
    # A cell that is hardly touched belongs to the edge of a roof.
    write('above', np.where(count >= 3, total / np.maximum(count, 1), 0), 1000)
    write('ground', below, 1000)
    with open(LISTED, 'a') as file:
        file.write(f'{e},{n}\n')
    return place, len(data)


LISTED = os.path.join(CACHE, 'laser.txt')


def main():
    done = set(open(LISTED).read().split()) if os.path.exists(LISTED) else set()
    if len(sys.argv) > 1:
        places = [tuple(int(v) for v in word.split(',')) for word in sys.argv[1:]]
    else:
        with open(os.path.join(CACHE, 'houses.pickle'), 'rb') as file:
            found = pickle.load(file)
        grid = np.floor(to_grid(np.column_stack((found['x'], found['y']))) / 1000).astype(int)
        places, houses = np.unique(grid, axis=0, return_counts=True)
        inside = set(squares(1))
        places = [tuple(int(v) for v in places[k]) for k in np.argsort(-houses) if houses[k] >= HOUSES]
        places = [place for place in places if place in inside]
    places = [place for place in places if '%d,%d' % place not in done]
    for name, cells in (('fine', FINE), ('plants', PLANTS), ('above', 1000), ('ground', 1000)):
        opened(name, cells)
    print(len(places), 'squares to fetch,', len(done), 'are there', flush=True)
    started, size, missing = time.time(), 0, []
    # Half of them wait for the network while the others work.
    with Pool(int(os.environ.get('LINES', 8))) as pool:
        for k, (place, length) in enumerate(pool.imap_unordered(fetch, places), 1):
            if length is None:
                missing.append(place)
            size += length or 0
            if k % 10 == 0 or k == len(places):
                print(k, 'of', len(places), round(size / 1e9, 1), 'GB', round(time.time() - started), 's, nothing for', missing, flush=True)


if __name__ == '__main__':
    main()
