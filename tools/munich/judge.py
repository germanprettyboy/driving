"""A second small neural network. It looks at every white stroke that strokes.py found on the photos, turned so that the stroke runs through the middle of a window of 8 x 3.6 m, and says how likely it is paint:
kerbs, rails, seams in the asphalt, gaps between shadows and the edges of cars are narrow and bright as well.

It learned from strokes about which the streets leave no doubt: those of long regular lines just where the marking rules want them, and those where nobody paints anything. Four layers of filters and two of sums,
the numbers are in line-net.npz."""
import os

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np


FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'line-net.npz')
# Samples of a window along and across a stroke, in pixels of 0.2 m, and how far apart windows are on long strokes.
ROWS, COLUMNS, ALONG, ACROSS, EVERY = 40, 24, 1.0, 0.75, 25.0
STRIDES = ((2, 1), (2, 2), (1, 1), (2, 2))
_net = {}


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
    u = (np.arange(ROWS) - (ROWS - 1) / 2) * ALONG
    v = (np.arange(COLUMNS) - (COLUMNS - 1) / 2) * ACROSS
    x = middle[:, 0, None, None] + way[:, 0, None, None] * u[None, :, None] - way[:, 1, None, None] * v[None, None, :]
    y = middle[:, 1, None, None] + way[:, 1, None, None] * u[None, :, None] + way[:, 0, None, None] * v[None, None, :]
    high, wide = picture.shape[:2]
    x, y = np.clip(x, 0, wide - 1.001), np.clip(y, 0, high - 1.001)
    i, j = x.astype(np.int32), y.astype(np.int32)
    s, t = (x - i)[..., None].astype(np.float32), (y - j)[..., None].astype(np.float32)
    flat = picture.reshape(-1, 3)
    k = j * wide + i
    return (flat[k] * (1 - s) + flat[k + 1] * s) * (1 - t) + (flat[k + wide] * (1 - s) + flat[k + wide + 1] * s) * t


def seen(pieces):
    """What the network gets to see: how much brighter than usual each colour is, and how light it is there."""
    base = np.median(pieces.reshape(len(pieces), -1), axis=1)[:, None, None, None]
    return np.concatenate(((pieces - base) / 40, np.broadcast_to(base / 100 - 1.5, (*pieces.shape[:3], 1))), axis=-1).astype(np.float32)


def filtered(x, weights, bias, stride):
    """One layer of filters without padding over many windows at once."""
    high, wide, channels, count = weights.shape
    rows, columns = (x.shape[1] - high) // stride[0] + 1, (x.shape[2] - wide) // stride[1] + 1
    parts = np.stack([x[:, r:r + rows * stride[0]:stride[0], c:c + columns * stride[1]:stride[1]][:, :rows, :columns] for r in range(high) for c in range(wide)], axis=3)
    flat = parts.reshape(-1, high * wide * channels)
    return np.maximum(flat @ weights.reshape(-1, count) + bias, 0).reshape(len(x), rows, columns, count)


def shares(picture, strokes):
    """How likely each stroke of a photo (in pixels) is paint, from 0 to 1."""
    if not len(strokes):
        return np.zeros(0, dtype=np.float32)
    if not _net:
        with np.load(FILE) as data:
            _net.update({name: data[name].astype(np.float32) for name in data.files})
    middle, way, own = places(np.asarray(strokes, dtype=np.float64))
    picture = picture.astype(np.float32)
    value = np.empty(len(middle), dtype=np.float32)
    for low in range(0, len(middle), 256):
        x = seen(windows(picture, middle[low:low + 256], way[low:low + 256]))
        for k, stride in enumerate(STRIDES):
            x = filtered(x, _net[f'w{k}'], _net[f'b{k}'], stride)
        x = np.maximum(x.reshape(len(x), -1) @ _net['w4'] + _net['b4'], 0)
        value[low:low + 256] = (x @ _net['w5'] + _net['b5'])[:, 0]
    # Long strokes are judged at several places.
    total = np.bincount(own, value, len(strokes)) / np.bincount(own, minlength=len(strokes))
    return (1 / (1 + np.exp(-np.clip(total, -20, 20)))).astype(np.float32)
