"""The slowest loops of reading photos, in C (fast.c): four to twenty times as fast as NumPy, which has to run over all places once per step of the sum.

The code is compiled on first use and kept in the cache. Without a compiler `HERE` is false and those who ask do the same with NumPy."""
import ctypes
import hashlib
import os
import subprocess

import numpy as np

from area import CACHE

_SOURCE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fast.c')
# Without the last one the compiler would melt a product and a sum into one step, and the results would differ from those of NumPy in the last digit.
_FLAGS = ['-O3', '-march=native', '-std=c11', '-fPIC', '-shared', '-ffp-contract=off']
_NUMBER, _REAL = ctypes.c_int64, ctypes.c_double


def _load():
    with open(_SOURCE, 'rb') as source:
        name = hashlib.sha256(source.read() + ' '.join(_FLAGS).encode()).hexdigest()[:12]
    file = os.path.join(CACHE, f'fast-{name}.so')
    if not os.path.exists(file):
        # Several processes may come here at once, each one makes its own and the last one stays.
        own = f'{file}.{os.getpid()}'
        try:
            subprocess.run([os.environ.get('CC', 'cc'), *_FLAGS, _SOURCE, '-o', own, '-lm'], check=True, capture_output=True)
        except (OSError, subprocess.CalledProcessError):
            return None
        os.rename(own, file)
    try:
        library = ctypes.CDLL(file)
    except OSError:
        return None
    doubles, longs = (np.ctypeslib.ndpointer(kind, flags='C') for kind in (np.float64, np.int64))
    floats = np.ctypeslib.ndpointer(np.float32, flags='C')
    pointers = ctypes.POINTER(ctypes.c_void_p)
    library.squares.argtypes = [doubles, doubles, _NUMBER, doubles, _NUMBER, _REAL, longs, _NUMBER]
    library.squares.restype = _NUMBER
    library.blend.argtypes = [doubles, doubles, _NUMBER, doubles, _NUMBER, _REAL, longs, _NUMBER, pointers, _NUMBER, _NUMBER, _REAL, _REAL, pointers]
    library.blend.restype = None
    library.light.argtypes = [np.ctypeslib.ndpointer(np.uint8, flags='C'), _NUMBER, _NUMBER, floats, floats]
    library.light.restype = _NUMBER
    return library


_library = _load()
HERE = _library is not None


def blend(centre, across, steps, size, around, fine, maps):
    """What pictures show at `centre + across * step`: one table for each of the pictures that `maps` has of a square of `size` metres, not a number where it has none.
    Pictures reach `around` metres beyond their square and have `fine` pixels per metre. None if the places lie on too many squares at once."""
    centre, across, steps = (np.ascontiguousarray(value, dtype=np.float64) for value in (centre, across, steps))
    shape = len(centre), len(steps)
    cells = np.empty((256, 2), dtype=np.int64)
    count = _library.squares(centre, across, shape[0], steps, shape[1], size, cells, len(cells))
    if count < 0:
        return None
    found = [maps((int(x), int(y))) for x, y in cells[:count]]
    found = [None if pictures is None or pictures[0] is None else [np.ascontiguousarray(picture, dtype=np.float32) for picture in pictures] for pictures in found]
    kinds = max((len(pictures) for pictures in found if pictures), default=0)
    if not kinds:
        return [np.full(shape, np.nan, dtype=np.float32)]
    result = [np.full(shape, np.nan, dtype=np.float32) for _ in range(kinds)]
    width = next(pictures[0].shape[1] for pictures in found if pictures)
    where = (ctypes.c_void_p * (count * kinds))(*(None if pictures is None else pictures[k].ctypes.data for pictures in found for k in range(kinds)))
    into = (ctypes.c_void_p * kinds)(*(table.ctypes.data for table in result))
    _library.blend(centre, across, shape[0], steps, shape[1], size, cells, count, where, kinds, width, around, fine, into)
    return result


def light(photo):
    """The light of a photo and how yellow it is, rows turned round, and whether some of it is white."""
    height, width, _ = photo.shape
    light_, yellow = (np.empty((height, width), dtype=np.float32) for _ in range(2))
    white = _library.light(np.ascontiguousarray(photo), height, width, light_, yellow)
    return light_, yellow, white > 0
