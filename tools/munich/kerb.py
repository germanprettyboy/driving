"""Parked cars as the aerial photo shows them. Along a kerb full of cars the light changes every few metres, along an empty one it does not."""
import math
import os
from multiprocessing import Pool

import numpy as np
import shapely

import photo
from area import PACK

# One slot in metres, and samples along it; the strip that is looked at is 2 m wide.
SLOT = 6.0
STEP = 0.4
ACROSS = (-0.8, -0.4, 0.0, 0.4, 0.8)
# From this value on a slot is taken, and a kerb with that many taken slots is one where people park. network.py prints how both separate streets that people described.
TAKEN = 0.105
BUSY = 0.35
# Cars along the kerb end before this distance from it, cars across it do not.
DEEP = 3.4


def frame(line, s):
    p = shapely.get_coordinates(shapely.line_interpolate_point(line, s))
    a = shapely.get_coordinates(shapely.line_interpolate_point(line, np.maximum(s - 0.5, 0)))
    b = shapely.get_coordinates(shapely.line_interpolate_point(line, np.minimum(s + 0.5, line.length)))
    d = b - a
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-6)[:, None]
    return p, np.column_stack((-d[:, 1], d[:, 0]))


class Eye:
    """The photo of a pack, ready to be asked about slots."""

    def __init__(self, column, row):
        self.pixels, self.left, self.top = photo.of_pack(column, row)

    def slots(self, line, offset, starts):
        """For slots of 6 m that begin at `starts`, along a line `offset` metres to the right: how restless the light is, and how much of the slot is not hidden below a tree."""
        count = round(SLOT / STEP)
        s = (np.asarray(starts)[:, None] + (np.arange(count) + 0.5) * STEP).ravel()
        points, right = frame(line, s)
        rows = []
        for away in ACROSS:
            k = np.clip(((points + right * (offset + away) - (self.left, self.top)) / photo.SCALE).astype(int), 0, self.pixels.shape[0] - 1)
            rows.append(self.pixels[k[:, 1], k[:, 0]])
        colour = np.array(rows, dtype=np.float32).reshape(len(ACROSS), len(starts), count, 3)
        light = colour @ np.array((0.299, 0.587, 0.114), dtype=np.float32)
        plant = 2 * colour[..., 1] - colour[..., 0] - colour[..., 2] > 16
        change = np.abs(light[:, :, 2:] - light[:, :, :-2]) / (np.median(light, axis=2)[:, :, None] + 14)
        # The edge of a shadow is one large step, a car makes many.
        change = np.sort(change, axis=2)[:, :, :-3].mean(axis=2)
        return np.sort(change, axis=0)[-3:].mean(axis=0), 1 - plant.mean(axis=(0, 2))


def look(job):
    """((column, row), [(number, line, [offsets])]) -> [(number, for every offset (values, share that is visible))]"""
    (column, row), lines = job
    if not os.path.exists(os.path.join(photo.FOLDER, f'{column}_{row}.jpg')):
        return []
    eye = Eye(column, row)
    found = []
    for number, line, offsets, low, high in lines:
        starts = np.arange(low, high - SLOT + 0.01, SLOT)
        if len(starts):
            found.append((number, [eye.slots(line, offset, starts) for offset in offsets]))
    return found


def measure(edges, chosen):
    """For the chosen streets and both of their sides: the share of slots that are taken, not a number where trees hide too much. Looks just inside of the asphalt and just beside it, and
    then so deep in the street that only cars that stand across it reach there."""
    jobs = {}
    for number in chosen:
        edge = edges[number]
        line = edge['line']
        c = line.interpolate(0.5, normalized=True)
        off, half = edge['off'], edge['half']
        margin = min(6, line.length * 0.2)
        jobs.setdefault((math.floor(c.x / PACK), math.floor(c.y / PACK)), []).append((number, line, (off - half + 1.0, off - half - 1.1, off + half - 1.0, off + half + 1.1, off - half + DEEP, off + half - DEEP), margin, line.length - margin))
    result = {}
    with Pool(4) as pool:
        for found in pool.imap_unordered(look, sorted(jobs.items()), chunksize=2):
            for number, sides in found:
                shares = []
                for values, seen in sides:
                    good = seen > 0.6
                    shares.append((float((values[good] > TAKEN).mean()) if good.sum() >= max(2, 0.3 * len(good)) else math.nan, float(np.median(values[good])) if good.any() else math.nan))
                result[number] = shares[:4], shares[4:]
    return result
