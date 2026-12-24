"""Downloads the official 3D buildings (LoD2) square by square and keeps their ground plans and roof faces. Writes <cache>/lod2/<e>_<n>.pickle.

Every building: function and kind of roof as the survey numbers them, height, storeys, rings of the ground plan, and the faces of the roof with their heights
above the ground of the house. Coordinates in metres of the game."""
import io
import os
import pickle
import re
import sys
import time
import zipfile
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

import numpy as np

import survey
from area import CACHE, CITY

FOLDER = os.path.join(CACHE, 'lod2')
MEMBER = re.compile(rb'<(?:\w+:)?cityObjectMember>')
PART = re.compile(rb'<(?:bldg:)?(Building|BuildingPart) ')
SURFACE = re.compile(rb'<(?:bldg:)?(RoofSurface|GroundSurface)\b(.*?)</(?:bldg:)?\1>', re.S)
RING = re.compile(rb'<gml:(exterior|interior)>\s*<gml:LinearRing[^>]*>(.*?)</gml:LinearRing>', re.S)
PLACE = re.compile(rb'<gml:posList[^>]*>([^<]*)<')
FUNCTION = re.compile(rb'<(?:bldg:)?function[^>]*>([^<]*)<')
ROOF = re.compile(rb'<(?:bldg:)?roofType[^>]*>([^<]*)<')
HEIGHT = re.compile(rb'<(?:bldg:)?measuredHeight[^>]*>([^<]*)<')
STOREYS = re.compile(rb'<(?:bldg:)?storeysAboveGround[^>]*>([^<]*)<')


def first(pattern, text, default=b'0'):
    found = pattern.search(text)
    return found.group(1) if found else default


def rings_of(text):
    """Polygons as lists of rings, the outline first."""
    polygons = []
    for kind, ring in RING.findall(text):
        found = PLACE.findall(ring)
        numbers = np.array(b' '.join(found).split(), dtype=float)
        if len(numbers) < 12 or len(numbers) % 3:
            continue
        points = numbers.reshape(-1, 3)[:-1]
        if kind == b'exterior' or not polygons:
            polygons.append([points])
        else:
            polygons[-1].append(points)
    return polygons


def read(data):
    """Buildings of one file."""
    found = []
    starts = [match.start() for match in MEMBER.finditer(data)] + [len(data)]
    for low, high in zip(starts, starts[1:]):
        text = data[low:high]
        parts = [match.start() for match in PART.finditer(text)] + [len(text)]
        whole = text[parts[0]:parts[1]] if len(parts) > 1 else text
        name = first(FUNCTION, whole).decode()
        for a, b in zip(parts, parts[1:]):
            piece = text[a:b]
            grounds, faces = [], []
            for kind, body in SURFACE.findall(piece):
                (grounds if kind == b'GroundSurface' else faces).extend(rings_of(body))
            if not faces:
                continue
            floor = min((ring[0][:, 2].min() for ring in grounds), default=None)
            height = float(first(HEIGHT, piece) or 0)
            if floor is None:
                floor = max(ring[0][:, 2].max() for ring in faces) - height
            found.append(dict(function=(first(FUNCTION, piece, name.encode()) or b'').decode(), roof=int(first(ROOF, piece) or 0), height=height, storeys=int(float(first(STOREYS, piece) or 0)),
                              grounds=grounds, faces=faces, floor=float(floor)))
    # All corners at once, which is much faster than one ring after the other.
    rings = [ring for house in found for polygons in (house['grounds'], house['faces']) for polygon in polygons for ring in polygon]
    if rings:
        flat = np.concatenate(rings)
        flat[:, :2] = survey.from_grid(flat[:, :2])
        at = 0
        for ring in rings:
            ring[:] = flat[at:at + len(ring)]
            at += len(ring)
    for house in found:
        house['grounds'] = [[ring[:, :2].astype(np.float32) for ring in polygon] for polygon in house['grounds']]
        house['faces'] = [[np.column_stack((ring[:, :2], ring[:, 2] - house['floor'])).astype(np.float32) for ring in polygon] for polygon in house['faces']]
    return found


def keep(place, file):
    with open(file, 'rb') as source:
        data = source.read()
    os.remove(file)
    if CITY == 'heidelberg':
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            found = [house for name in archive.namelist() if name.lower().endswith(('.gml', '.xml')) for house in read(archive.read(name))]
    else:
        found = read(data)
    with open(os.path.join(FOLDER, '%d_%d.pickle' % place), 'wb') as out:
        pickle.dump(found, out, protocol=5)
    return place, len(found), len(data)


def address(place):
    if CITY == 'heidelberg':
        return 'https://opengeodata.lgl-bw.de/data/lod2/LoD2_32_%d_%d_2_bw.zip' % place
    return 'https://download%d.bayernwolke.de/a/lod2/citygml/%d_%d.gml' % (1 + sum(place) // 2 % 2, *place)


def main():
    os.makedirs(FOLDER, exist_ok=True)
    places = survey.squares(2, 1, 0) if CITY == 'heidelberg' else survey.squares(2)
    places = [place for place in places if not os.path.exists(os.path.join(FOLDER, '%d_%d.pickle' % place))]
    started = time.time()
    count = houses = size = 0

    def load(place):
        data = survey.get(address(place))
        if data is None:
            return place, None
        file = os.path.join(FOLDER, '%d_%d.part' % place)
        with open(file, 'wb') as out:
            out.write(data)
        return place, file

    with ThreadPoolExecutor(int(os.environ.get('LINES', 10))) as lines, ProcessPoolExecutor(2) as pool:
        jobs = []
        for place, file in lines.map(load, places):
            if file is None:
                print('nothing at', place, flush=True)
                continue
            jobs.append(pool.submit(keep, place, file))
            for job in [job for job in jobs if job.done()]:
                jobs.remove(job)
                place, number, length = job.result()
                count, houses, size = count + 1, houses + number, size + length
                print(count, place, number, round(size / 1e9, 2), 'GB', round(time.time() - started), 's', flush=True)
        for job in jobs:
            place, number, length = job.result()
            count, houses, size = count + 1, houses + number, size + length
    print('squares', count, 'buildings', houses, 'GB', round(size / 1e9, 1), 'seconds', round(time.time() - started))


if __name__ == '__main__':
    main()
