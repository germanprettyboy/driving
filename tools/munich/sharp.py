"""Official aerial photos at their full sharpness, 0.2 m to a pixel, in squares of 200 m that lie on the pixels of the survey, so that nothing blurs them.

Of Munich there are two, and they lie on each other within 5 cm: that of the state, taken in summer, and that of the city, taken while the trees are bare. What a crown, its shade or a car hides on one is
often plain on the other, and what both show is hardly a mistake. Heidelberg has one.

Bavaria: Bayerische Vermessungsverwaltung, www.geodaten.bayern.de, CC BY 4.0. City of Munich: Landeshauptstadt München, GeodatenService, Datenlizenz Deutschland - Namensnennung - Version 2.0.
Baden-Württemberg: LGL, www.lgl-bw.de, Datenlizenz Deutschland - Namensnennung - Version 2.0. The photos serve to measure, none gets into the game.

`python3 sharp.py` fetches them for all streets and cycle tracks that network.py knows, for which its first half is enough."""
import io
import os
import pickle
import sys
import time
import urllib.parse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
from PIL import Image
from scipy import ndimage

import fast
import photo
import survey
from area import CACHE, CITY

# Metres of a square, metres around it, pixels per metre.
CELL, AROUND, FINE = 200, 4, 5
SIZE = (CELL + 2 * AROUND) * FINE
# Folder, server, layer, and how many squares side by side are asked for at once: the city's server takes as long for one as for sixteen.
SOURCES = [('photo20', photo.SERVER, photo.LAYER, 1)] + ([('photo20-city', 'https://geoportal.muenchen.de/geoserver/gsm/luftbild/ows', 'luftbild', 4)] if CITY == 'munich' else [])


def path(cell, source=0):
    return os.path.join(CACHE, SOURCES[source][0], '%d_%d.jpg' % cell)


def there(source=0):
    """All squares of which there is a photo."""
    folder = os.path.join(CACHE, SOURCES[source][0])
    return {tuple(int(v) for v in name[:-4].split('_')) for name in os.listdir(folder) if name.endswith('.jpg')} if os.path.exists(folder) else set()


def fetch(source, block, cells):
    """Gets squares that lie in the same block. Returns how many bytes came and which squares are missing."""
    _, server, layer, side = SOURCES[source]
    left, low = (at * side * CELL - AROUND for at in block)
    wide = side * CELL + 2 * AROUND
    size = wide * FINE
    data = survey.get(server + '?' + urllib.parse.urlencode(dict(SERVICE='WMS', VERSION='1.1.1', REQUEST='GetMap', LAYERS=layer, STYLES='', SRS='EPSG:25832', BBOX=f'{left},{low},{left + wide},{low + wide}',
                                                                 WIDTH=size, HEIGHT=size, FORMAT='image/jpeg')))
    try:
        picture = Image.open(io.BytesIO(data))
        assert picture.size == (size, size)
    except Exception:
        return 0, cells
    for cell in cells:
        file = path(cell, source)
        if side == 1:
            with open(file + '.part', 'wb') as out:
                out.write(data)
        else:
            x, y = (cell[0] - block[0] * side) * CELL * FINE, size - SIZE - (cell[1] - block[1] * side) * CELL * FINE
            part = picture.convert('RGB').crop((x, y, x + SIZE, y + SIZE))
            # Beyond the city there is nothing but white.
            if np.asarray(part).std() < 3:
                open(file + '.none', 'w').close()
                continue
            part.save(file + '.part', format='JPEG', quality=90)
        os.rename(file + '.part', file)
    return len(data), []


def fetch_all(cells):
    """Gets the photos of many squares, those that are there already left out."""
    for source, (folder, _, _, side) in enumerate(SOURCES):
        os.makedirs(os.path.join(CACHE, folder), exist_ok=True)
        old = {name.split('.')[0] for name in os.listdir(os.path.join(CACHE, folder)) if not name.endswith('.part')}
        blocks = defaultdict(list)
        for cell in cells:
            if '%d_%d' % cell not in old:
                blocks[cell[0] // side, cell[1] // side].append(cell)
        started, size, missing = time.time(), 0, 0
        with ThreadPoolExecutor(int(os.environ.get('LINES', 4))) as pool:
            for k, (length, lost) in enumerate(pool.map(lambda job: fetch(source, *job), sorted(blocks.items())), 1):
                size += length
                missing += len(lost)
                if k % 100 == 0:
                    print(folder, k, 'of', len(blocks), round(size / 1e9, 2), 'GB', round(time.time() - started), 's', file=sys.stderr, flush=True)
        print(folder, sum(map(len, blocks.values())), 'squares,', missing, 'missing', flush=True)


_open = {}


def colours(cell, source=0):
    """The photo of a square, rows from south to north, or nothing."""
    key = source, cell
    if key not in _open:
        while len(_open) > 24:
            _open.pop(next(iter(_open)))
        _open[key] = None
        if os.path.exists(path(cell, source)):
            with Image.open(path(cell, source)) as picture:
                _open[key] = np.asarray(picture.convert('RGB'))[::-1]
    return _open[key]


_light = {}


def light_of(cell, source=0):
    """The light of a square, rows from south to north, or nothing where there is no photo."""
    key = source, cell
    if key not in _light:
        while len(_light) > 60:
            _light.pop(next(iter(_light)))
        _light[key] = None
        if os.path.exists(path(cell, source)):
            with Image.open(path(cell, source)) as picture:
                _light[key] = np.ascontiguousarray(np.asarray(picture.convert('L'), dtype=np.float32)[::-1])
    return _light[key]


_both = {}


def blank(picture):
    """Where a photo shows nothing at all: beyond the border of a state it is white."""
    white = (picture[..., 0] >= 253) & (picture[..., 1] >= 253) & (picture[..., 2] >= 253)
    # Whatever is as large as that holds one of these places. Most photos have none, and looking closer takes ten times as long as reading them.
    if not white[::5, ::5].any():
        return np.zeros(white.shape, dtype=bool)
    return ndimage.maximum_filter(ndimage.minimum_filter(white, 11), 11)


def light_and_yellow(cell, source=0):
    """The light of a square and how yellow it is, or nothing where there is no photo."""
    key = source, cell
    if key not in _both:
        while len(_both) > 40:
            _both.pop(next(iter(_both)))
        _both[key] = None
        if os.path.exists(path(cell, source)):
            with Image.open(path(cell, source)) as picture:
                photo_ = np.asarray(picture.convert('RGB'))
            if fast.HERE:
                light, yellow, white = fast.light(photo_)
                if white:
                    light[blank(photo_[::-1])] = np.nan
            else:
                colour = photo_[::-1].astype(np.float32)
                light = colour @ np.array((0.299, 0.587, 0.114), dtype=np.float32)
                light[blank(colour)] = np.nan
                yellow = (colour[..., 0] + colour[..., 1]) / 2 - colour[..., 2]
            _both[key] = light, yellow
    return _both[key]


def pixels(points, cell):
    """Places in metres of the game as columns and rows of a square."""
    return (survey.to_grid(points) - np.array(cell) * CELL + AROUND) * FINE - 0.5


def metres(points, cell):
    """Columns and rows of a square as places in metres of the game."""
    return survey.from_grid((np.asarray(points) + 0.5) / FINE + np.array(cell) * CELL - AROUND)


def main():
    import kerb
    import cycle
    file = next(file for name in ('network.pickle', 'streets.pickle') for file in (os.path.join(CACHE, name),) if os.path.exists(file))
    with open(file, 'rb') as source:
        network = pickle.load(source)
    lines = [edge['line'] for edge in network['edges'] if edge['level'] >= 0 and not edge['tunnel'] and edge['rank'] >= 1] + [line for _, line, level in cycle.known_lines(network) if level >= 0]
    cells = set()
    for line in lines:
        points, _ = kerb.frame(line, np.append(np.arange(0, line.length, 15), line.length))
        cells.update(map(tuple, np.floor(survey.to_grid(points) / CELL).astype(int).tolist()))
    fetch_all(sorted(cells))


if __name__ == '__main__':
    main()
