"""Where our piece of the world lies and how it is cut up. Lengths in metres, x to the east, y to the south."""
import math
import os

import numpy as np

CITY = os.environ.get('CITY', 'munich')
# Middle in degrees, then left, top, right and bottom edge in metres from there.
AREAS = {
    'munich': (48.1372, 11.5755, -18000, -16000, 16000, 14000),
    # From the gardens in the west along the river into the hills, from the vineyards in the north to the edge of the valley in the south.
    'heidelberg': (49.4122, 8.7100, -12000, -10000, 8000, 10000),
}
LAT, LON, LEFT, TOP, RIGHT, BOTTOM = AREAS[CITY]
EAST = 111320 * math.cos(math.radians(LAT))
NORTH = 111180
PACK, TILE = 2000, 500
PIXELS = 20


def cache(city):
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache' if city == 'munich' else f'cache-{city}')


CACHE = cache(CITY)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
# `PACKS=/some/folder` bakes elsewhere, to try something out.
OUT = os.environ.get('PACKS') or os.path.join(ROOT, 'public', CITY)


def flat(points):
    """Degrees to metres."""
    return np.column_stack(((points[:, 0] - LON) * EAST, (LAT - points[:, 1]) * NORTH))


def bounds():
    margin = 400
    return (LON + (LEFT - margin) / EAST, LAT - (BOTTOM + margin) / NORTH, LON + (RIGHT + margin) / EAST, LAT - (TOP - margin) / NORTH)
