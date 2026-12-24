"""What the surveys of Bavaria and Baden-Württemberg publish as open data, for our two cities: coordinates of their grid and downloads.

Bavaria: Bayerische Vermessungsverwaltung, www.geodaten.bayern.de, CC BY 4.0.
Baden-Württemberg: LGL, www.lgl-bw.de, Datenlizenz Deutschland - Namensnennung - Version 2.0."""
import math
import os
import time
import urllib.request

import numpy as np

from area import BOTTOM, CITY, EAST, LAT, LEFT, LON, NORTH, RIGHT, TOP

# UTM zone 32 on the ellipsoid GRS80, after Krüger.
_A, _F, _K = 6378137.0, 1 / 298.257222101, 0.9996
_N = _F / (2 - _F)
_R = _A / (1 + _N) * (1 + _N ** 2 / 4 + _N ** 4 / 64)
_ALPHA = (_N / 2 - 2 * _N ** 2 / 3 + 5 * _N ** 3 / 16, 13 * _N ** 2 / 48 - 3 * _N ** 3 / 5, 61 * _N ** 3 / 240)
_BETA = (_N / 2 - 2 * _N ** 2 / 3 + 37 * _N ** 3 / 96, _N ** 2 / 48 + _N ** 3 / 15, 17 * _N ** 3 / 480)
_DELTA = (2 * _N - 2 * _N ** 2 / 3 - 2 * _N ** 3, 7 * _N ** 2 / 3 - 8 * _N ** 3 / 5, 56 * _N ** 3 / 15)
_C = 2 * math.sqrt(_N) / (1 + _N)


def to_grid(points):
    """Metres of the game to metres of the survey (east, north)."""
    points = np.asarray(points, dtype=float)
    lat, lon = np.radians(LAT - points[:, 1] / NORTH), np.radians(LON + points[:, 0] / EAST - 9)
    s = np.sin(lat)
    t = np.sinh(np.arctanh(s) - _C * np.arctanh(_C * s))
    xi, eta = np.arctan2(t, np.cos(lon)), np.arctanh(np.sin(lon) / np.sqrt(1 + t * t))
    e, n = eta.copy(), xi.copy()
    for j, a in enumerate(_ALPHA, 1):
        e += a * np.cos(2 * j * xi) * np.sinh(2 * j * eta)
        n += a * np.sin(2 * j * xi) * np.cosh(2 * j * eta)
    return np.column_stack((500000 + _K * _R * e, _K * _R * n))


def from_grid(points):
    """Metres of the survey (east, north) to metres of the game."""
    points = np.asarray(points, dtype=float)
    xi, eta = points[:, 1] / (_K * _R), (points[:, 0] - 500000) / (_K * _R)
    x, e = xi.copy(), eta.copy()
    for j, b in enumerate(_BETA, 1):
        x -= b * np.sin(2 * j * xi) * np.cosh(2 * j * eta)
        e -= b * np.cos(2 * j * xi) * np.sinh(2 * j * eta)
    chi = np.arcsin(np.sin(x) / np.cosh(e))
    lat = chi + sum(d * np.sin(2 * j * chi) for j, d in enumerate(_DELTA, 1))
    lon = 9 + np.degrees(np.arctan2(np.sinh(e), np.cos(x)))
    return np.column_stack(((lon - LON) * EAST, (LAT - np.degrees(lat)) * NORTH))


def squares(size, east=0, north=0, margin=60):
    """South-west corners in km of the survey's squares that touch the city. `east` and `north` shift their grid."""
    ring = [(LEFT - margin, TOP - margin), (RIGHT + margin, TOP - margin), (RIGHT + margin, BOTTOM + margin), (LEFT - margin, BOTTOM + margin)]
    corners = to_grid(ring) / 1000
    import shapely
    area = shapely.Polygon(corners)
    low, high = np.floor(corners.min(axis=0)).astype(int) - size, np.ceil(corners.max(axis=0)).astype(int) + size
    return [(e, n) for n in range(low[1], high[1]) if n % size == north % size for e in range(low[0], high[0]) if e % size == east % size
            and area.intersects(shapely.box(e, n, e + size, n + size))]


def get(url, tries=6):
    """The bytes behind an address, or None where the server has nothing there."""
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=120) as answer:
                data = answer.read()
                length = answer.headers.get('Content-Length')
            if length is None or int(length) == len(data):
                return data
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
        except Exception:
            pass
        time.sleep(3 + attempt * 6)
    raise SystemExit(f'no answer from {url}')


CREDIT = {'munich': 'Bayerische Vermessungsverwaltung', 'heidelberg': 'LGL Baden-Württemberg'}[CITY]
