"""Official aerial photos of a city, turned to the axes of the game, 0.4 m to a pixel. Writes <cache>/photo/<column>_<row>.jpg, one per pack with 50 m around it.

They only serve to measure colours: of roofs, squares, fields and water. No photo gets into the game."""
import io
import os
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

import survey
from area import BOTTOM, CACHE, CITY, LEFT, PACK, RIGHT, TOP

SCALE, MARGIN = 0.4, 50
FOLDER = os.path.join(CACHE, 'photo')
SERVER, LAYER = {
    'munich': ('https://geoservices.bayern.de/od/wms/dop/v1/dop20', 'by_dop20c'),
    'heidelberg': ('https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C', 'IMAGES_DOP_20_RGB'),
}[CITY]
SIZE = round((PACK + 2 * MARGIN) / SCALE)


def fetch(place):
    column, row = place
    file = os.path.join(FOLDER, f'{column}_{row}.jpg')
    if os.path.exists(file):
        return place, 0
    x, y = column * PACK - MARGIN, row * PACK - MARGIN
    side = PACK + 2 * MARGIN
    corners = survey.to_grid([(x, y), (x, y + side), (x + side, y + side), (x + side, y)])
    (left, low), (right, high) = np.floor(corners.min(axis=0)) - 2, np.ceil(corners.max(axis=0)) + 2
    width, height = round((right - left) / SCALE), round((high - low) / SCALE)
    query = urllib.parse.urlencode(dict(SERVICE='WMS', VERSION='1.1.1', REQUEST='GetMap', LAYERS=LAYER, STYLES='', SRS='EPSG:25832', BBOX=f'{left},{low},{right},{high}', WIDTH=width, HEIGHT=height,
                                        FORMAT='image/jpeg'))
    for attempt in range(6):
        try:
            with urllib.request.urlopen(f'{SERVER}?{query}', timeout=240) as answer:
                data = answer.read()
            picture = Image.open(io.BytesIO(data)).convert('RGB')
            break
        except Exception as error:
            print(place, attempt, error, file=sys.stderr, flush=True)
            time.sleep(4 + 8 * attempt)
    else:
        return place, None
    quad = [value for e, n in corners for value in ((e - left) / SCALE, (high - n) / SCALE)]
    picture.transform((SIZE, SIZE), Image.Transform.QUAD, quad, Image.Resampling.BILINEAR).save(file + '.part', 'JPEG', quality=90)
    os.rename(file + '.part', file)
    return place, len(data)


_open = {}


def of_pack(column, row):
    """The photo of a pack as numbers, and where its corner is in metres."""
    if (column, row) not in _open:
        _open.clear()
        with Image.open(os.path.join(FOLDER, f'{column}_{row}.jpg')) as picture:
            _open[column, row] = np.asarray(picture)
    return _open[column, row], column * PACK - MARGIN, row * PACK - MARGIN


if __name__ == '__main__':
    os.makedirs(FOLDER, exist_ok=True)
    places = [(x // PACK, y // PACK) for y in range(TOP, BOTTOM, PACK) for x in range(LEFT, RIGHT, PACK)]
    places.sort(key=lambda place: (place[0] + 0.5) ** 2 + (place[1] + 0.5) ** 2)
    started, size, missing = time.time(), 0, []
    with ThreadPoolExecutor(int(os.environ.get('LINES', 4))) as pool:
        for k, (place, length) in enumerate(pool.map(fetch, places), 1):
            if length is None:
                missing.append(place)
            size += length or 0
            if k % 10 == 0:
                print(k, 'of', len(places), round(size / 1e9, 2), 'GB', round(time.time() - started), 's', flush=True)
    print('done, missing', missing, flush=True)
