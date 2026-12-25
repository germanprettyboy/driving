"""A small neural network that reads arrows on lanes: four layers of filters and two of sums, 82,000 numbers in arrow-net.npz.

It learned from 5,000 arrows that stencils had found beyond doubt on the photos of Munich, 1,400 fainter ones that the map knows as well, all made fainter, half hidden and shaded on purpose, and from bare
road. It never saw a quarter of the squares. There it
finds 70 % more single arrows than the stencils do, and agrees with the map just as often; both together, with the rules around them, paint a fifth more arrows. It only tells what lies where, the photos
themselves go nowhere."""
import os

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'arrow-net.npz')
# What the answers mean: nothing, then the same masks as in arrows.py.
CLASSES = np.array([0, 1, 2, 4, 3, 6, 5, 8, 16])
# Samples of a window along and across the road, and how far apart two windows are.
ROWS, COLUMNS, STEP = 48, 36, 4
STRIDES = ((2, 1), (2, 2), (1, 2), (1, 1))
_net = {}


def layers():
    if not _net:
        with np.load(FILE) as data:
            _net.update({name: data[name].astype(np.float32) for name in data.files})
    return _net


def filtered(x, weights, bias, stride):
    """One layer of filters without padding: x is rows, columns, channels."""
    high, wide, channels, count = weights.shape
    windows = sliding_window_view(x, (high, wide), axis=(0, 1))[::stride[0], ::stride[1]]
    rows, columns = windows.shape[:2]
    flat = windows.reshape(rows * columns, channels * high * wide)
    return np.maximum(flat @ weights.transpose(2, 0, 1, 3).reshape(-1, count) + bias, 0).reshape(rows, columns, count)


def read(z):
    """What lies on a stretch of road, seen in driving direction. `z` holds how much brighter than usual each sample is. Returns the shares of all classes for windows whose middles lie at multiples of
    STEP, along and across."""
    net = layers()
    x = np.pad(np.clip(z, -30, 70) / 25, ((ROWS // 2, ROWS // 2), (COLUMNS // 2, COLUMNS // 2)))[..., None].astype(np.float32)
    for k, stride in enumerate(STRIDES):
        x = filtered(x, net[f'w{k}'], net[f'b{k}'], stride)
    # The last layers of the training see 6 x 5 places at once.
    windows = sliding_window_view(x, (6, 5), axis=(0, 1))
    rows, columns = windows.shape[:2]
    result = np.empty((rows, columns, len(CLASSES)), dtype=np.float32)
    first, second = net['w4'], net['w5']
    for low in range(0, rows, 64):
        part = windows[low:low + 64].transpose(0, 1, 3, 4, 2).reshape(-1, len(first))
        hidden = np.maximum(part @ first + net['b4'], 0)
        value = hidden @ second + net['b5']
        value -= value.max(axis=1, keepdims=True)
        share = np.exp(value)
        result[low:low + 64] = (share / share.sum(axis=1, keepdims=True)).reshape(-1, columns, len(CLASSES))
    return result


def found(z, least=0.5):
    """Arrows on a stretch of road: [(row of the middle, column of the middle, mask, share, how much more than the next kind)]."""
    if len(z) < 12 or z.shape[1] < 12:
        return []
    share = read(z)
    arrow = share[..., 1:]
    top = arrow.max(axis=-1)
    result = []
    left = top >= least
    rows, columns = np.mgrid[:top.shape[0], :top.shape[1]] * STEP
    while left.any():
        r, c = np.unravel_index(np.where(left, top, 0).argmax(), top.shape)
        order = np.sort(arrow[r, c])
        # Windows beside the best one know better where the middle is.
        near = (np.abs(rows - r * STEP) <= STEP) & (np.abs(columns - c * STEP) <= STEP)
        weight = np.where(near, arrow[..., arrow[r, c].argmax()], 0)
        result.append((float((weight * rows).sum() / weight.sum()), float((weight * columns).sum() / weight.sum()), int(CLASSES[arrow[r, c].argmax() + 1]), float(top[r, c]), float(order[-1] - order[-2])))
        left &= (np.abs(rows - r * STEP) > 20) | (np.abs(columns - c * STEP) > 12)
    return result
