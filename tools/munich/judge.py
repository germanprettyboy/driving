"""A second small neural network. It looks at every white stroke that strokes.py found on the photos, turned so that the stroke runs through the middle of a window of 8 x 3.6 m, and says how likely it is paint:
kerbs, rails, seams in the asphalt, gaps between shadows and the edges of cars are narrow and bright as well.

It learned from 89,675 strokes about which the streets leave no doubt: those of long regular lines just where the marking rules want them, zebra crossings, stop lines and hatched areas, and those where nobody
paints anything. Four layers of filters and two of sums, 29,961 numbers in line-net.npz. On squares of 200 m that it never saw it keeps 97 % of the lines in Heidelberg and 91 % in Munich, 96 % of the stop lines and
99 % of zebra crossings and hatched areas, and lets 1 to 7 % of all other strokes pass; kerbs are the hardest, every fourth looks like paint. Contrast alone keeps 85 to 91 % of the lines and lets half of the rest pass."""
import os

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
from numpy.lib.stride_tricks import as_strided
from PIL import Image

FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'line-net.npz')
# Samples of a window along and across a stroke, in pixels of 0.2 m, and how far apart windows are on long strokes.
ROWS, COLUMNS, ALONG, ACROSS, EVERY = 40, 24, 1.0, 0.75, 25.0
STRIDES = ((2, 1), (2, 2), (1, 1), (2, 2))
_net, _double = {}, {}


def places(strokes):
    """Where windows lie on strokes given in pixels (x0, y0, x1, y1): middles, directions, and the number of the stroke of each."""
    way = strokes[:, 2:4] - strokes[:, :2]
    length = np.hypot(*way.T)
    count = np.maximum(np.round(length / EVERY), 1).astype(int)
    own = np.repeat(np.arange(len(strokes)), count)
    first = np.concatenate(([0], np.cumsum(count)[:-1]))
    share = (np.arange(len(own)) - first[own] + 0.5) / count[own]
    return strokes[own, :2] + way[own] * share[:, None], way[own] / np.maximum(length[own], 1e-6)[:, None], own


def windows(picture, middle, way):
    """Pieces of a photo around places, turned along their direction: number x ROWS x COLUMNS x 3."""
    # On a photo of twice the size the nearest pixel is near enough.
    high, wide = picture.shape[:2]
    if (high, wide) not in _double or _double[high, wide][0] is not picture:
        _double.clear()
        _double[high, wide] = picture, np.asarray(Image.fromarray(np.asarray(picture, dtype=np.uint8)).resize((2 * wide, 2 * high), Image.Resampling.BILINEAR)).reshape(-1, 3)
    u = ((np.arange(ROWS) - (ROWS - 1) / 2) * ALONG)[None, :, None]
    v = ((np.arange(COLUMNS) - (COLUMNS - 1) / 2) * ACROSS)[None, None, :]
    c, s = (way[:, k, None, None].astype(np.float32) for k in (0, 1))
    x = middle[:, 0, None, None].astype(np.float32) + c * u.astype(np.float32) - s * v.astype(np.float32)
    y = middle[:, 1, None, None].astype(np.float32) + s * u.astype(np.float32) + c * v.astype(np.float32)
    i, j = np.clip((2 * x + 1).astype(np.int32), 0, 2 * wide - 1), np.clip((2 * y + 1).astype(np.int32), 0, 2 * high - 1)
    return _double[high, wide][1][j * (2 * wide) + i].astype(np.float32)


def seen(pieces):
    """What the network gets to see: how much brighter than usual each colour is, and how light it is there."""
    base = np.median(pieces.reshape(len(pieces), -1), axis=1)[:, None, None, None]
    return np.concatenate(((pieces - base) / 40, np.broadcast_to(base / 100 - 1.5, (*pieces.shape[:3], 1))), axis=-1).astype(np.float32)


def filtered(x, weights, bias, stride):
    """One layer of filters without padding over many windows at once."""
    high, wide, channels, count = weights.shape
    rows, columns = (x.shape[1] - high) // stride[0] + 1, (x.shape[2] - wide) // stride[1] + 1
    x = np.ascontiguousarray(x)
    window, down, right, one = x.strides
    parts = as_strided(x, (len(x), rows, columns, high, wide * channels), (window, down * stride[0], right * stride[1], down, one), writeable=False)
    found = parts.reshape(-1, high * wide * channels) @ weights.reshape(-1, count) + bias
    return np.maximum(found, 0, out=found).reshape(len(x), rows, columns, count)


def odds(picture, strokes):
    """How much speaks for paint at each stroke of a photo (in pixels), as the logarithm of the odds."""
    if not len(strokes):
        return np.zeros(0, dtype=np.float32)
    if not _net:
        with np.load(FILE) as data:
            _net.update({name: data[name].astype(np.float32) for name in data.files})
    middle, way, own = places(np.asarray(strokes, dtype=np.float64))
    result = np.empty(len(middle), dtype=np.float32)
    for low in range(0, len(middle), 128):
        x = seen(windows(picture, middle[low:low + 128], way[low:low + 128]))
        for k, stride in enumerate(STRIDES):
            x = filtered(x, _net[f'w{k}'], _net[f'b{k}'], stride)
        x = np.maximum(x.reshape(len(x), -1) @ _net['w4'] + _net['b4'], 0)
        result[low:low + 128] = (x @ _net['w5'] + _net['b5'])[:, 0]
    # Long strokes are judged at several places.
    return (np.bincount(own, result, len(strokes)) / np.bincount(own, minlength=len(strokes))).astype(np.float32)


# Two photos show the same kerbs and seams, so together they do not count twice.
SHARED = 0.65


def value(contrast, odds_, clear):
    """What contrast and network say together about strokes, on the scale of the contrast of paint, where 0.1 is worn and 0.3 fresh. `contrast`, `odds_` (not a number where nobody looked) and `clear`, the
    share of a stroke that is open to view, have one column for each photo."""
    weight = np.where(np.isnan(odds_), 0, np.maximum(clear, 0.3))
    voice = (weight * np.nan_to_num(odds_)).sum(axis=1) / np.maximum(weight.sum(axis=1), 1e-6)
    if weight.shape[1] > 1:
        voice *= 1 + (2 * SHARED - 1) * np.sort(weight, axis=1)[:, -2]
    return 0.13 * np.sqrt(np.maximum(contrast.max(axis=1), 1e-4) / 0.13) * np.exp(0.7 * np.clip(voice, -3, 3))
