"""Where our piece of the world lies and how it is cut up. Lengths in metres, x to the east, y to the south."""
import math
import os

import numpy as np

LAT, LON = 48.1372, 11.5755
EAST = 111320 * math.cos(math.radians(LAT))
NORTH = 111180
LEFT, TOP, RIGHT, BOTTOM = -18000, -16000, 16000, 14000
PACK, TILE = 2000, 500
PIXELS = 20

CACHE = os.environ.get('MUNICH_CACHE', os.path.join(os.path.dirname(__file__), 'cache'))
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
OUT = os.path.join(ROOT, 'public/munich')


def flat(points):
    """Degrees to metres."""
    return np.column_stack(((points[:, 0] - LON) * EAST, (LAT - points[:, 1]) * NORTH))


def bounds():
    margin = 400
    return (LON + (LEFT - margin) / EAST, LAT - (BOTTOM + margin) / NORTH, LON + (RIGHT + margin) / EAST, LAT - (TOP - margin) / NORTH)
