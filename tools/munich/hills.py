"""Heights of the ground every 10 m, from the terrain models that laser.py and measured.py fetched. Cars climb and coast on them, and slopes that turn away from the light are darker.

The models have one height per square metre without houses, trees and bridges, but with every ramp, dam and noise barrier. Heights become whole steps of 10 cm. What is written is how much each one differs
from the plane through its neighbours, mostly nothing: a tile takes about a kilobyte."""
import warnings

import numpy as np
import shapely
from scipy import ndimage, sparse
from scipy.sparse.linalg import splu

import gutter
from area import PACK, TILE

# Metres between two heights, and what one step of a number means. src/city/hills.ts has the same.
CELL, STEP = 10, 0.1
# Nodes along the edge of a tile, with one more on each side for the slope at the edge.
NODES = TILE // CELL + 3
# Steps in the ground become slopes, over so many nodes.
EVEN = 0.6


def heights(x, y, wide, high, cell=CELL):
    """Heights of the ground in metres at the nodes of a grid: medians of what was measured around them. Places that nobody measured get those of the nearest one."""
    spread = np.array((-0.36, -0.18, 0, 0.18, 0.36)) * min(cell, 15)
    px, py = x + np.arange(wide) * cell, y + np.arange(high) * cell
    # In bands, because the model of a whole city does not fit into memory.
    bands = [gutter.ground_at(np.stack(np.broadcast_arrays(px[None, :, None, None] + spread[None, None, None, :], band[:, None, None, None] + spread[None, None, :, None]), axis=-1)).reshape(len(band), wide, -1)
             for band in np.array_split(py, max(round(high * cell / PACK), 1))]
    z = np.concatenate(bands)
    known = np.isfinite(z).sum(axis=-1) > 5
    if not known.any():
        return np.zeros((high, wide), dtype=np.float32)
    result = np.nanmedian(np.where(known[..., None], z, 0), axis=-1)
    if not known.all():
        j, i = ndimage.distance_transform_edt(~known, return_distances=False, return_indices=True)
        result = np.where(known, result, ndimage.gaussian_filter(result[j, i], 2))
    return ndimage.gaussian_filter(result, EVEN).astype(np.float32)


def of_pack(x, y):
    """Numbers for all tiles of a pack, (row, column) -> 2D array of steps."""
    count = PACK // CELL + 3
    steps = np.rint(heights(x - CELL, y - CELL, count, count) / STEP).astype(np.int64)
    each = TILE // CELL
    return {(row, column): steps[row * each:row * each + NODES, column * each:column * each + NODES] for row in range(PACK // TILE) for column in range(PACK // TILE)}


def packed(steps):
    """What each height differs from the plane through the ones above, to the left and between them."""
    padded = np.pad(steps, ((1, 0), (1, 0)))
    return (padded[1:, 1:] - padded[1:, :-1] - padded[:-1, 1:] + padded[:-1, :-1]).ravel()


# Metres between two heights of a street, and how many metres in front of a bridge its height is taken, where no slope of the dam mixes with it.
ALONG, BEFORE = 25, 6


def along(edges):
    """Heights along every street at even steps, from its beginning to its end, in metres: the ground on it, but on bridges and in tunnels a line from one end to the other. A list of arrays."""
    count = np.array([max(int(np.ceil(edge['line'].length / ALONG)), 1) + 1 for edge in edges])
    first = np.concatenate(([0], np.cumsum(count)))
    own = np.repeat(np.arange(len(edges)), count)
    length = np.array([edge['line'].length for edge in edges])
    s = (np.arange(first[-1]) - first[own]) / (count[own] - 1) * length[own]
    lines = np.array([edge['line'] for edge in edges], dtype=object)
    flat = np.array([edge['level'] == 0 and not edge['tunnel'] for edge in edges])
    ends = np.array([(edge['a'], edge['b']) for edge in edges])
    nodes, ends = np.unique(ends, return_inverse=True)
    ends = ends.reshape(-1, 2)
    # Ends of streets that go on over a bridge or below the ground.
    beside = np.zeros(len(nodes), dtype=bool)
    beside[ends[~flat].ravel()] = True
    at = s.copy()
    for side, where in ((0, first[:-1]), (1, first[1:] - 1)):
        near = flat & beside[ends[:, side]]
        back = np.minimum(BEFORE, length[near] / 2)
        at[where[near]] = back if side == 0 else length[near] - back
    z = np.full(len(s), np.nan)
    ask = np.flatnonzero(flat[own])
    points = shapely.get_coordinates(shapely.line_interpolate_point(lines[own[ask]], at[ask]))
    ahead = shapely.get_coordinates(shapely.line_interpolate_point(lines[own[ask]], np.minimum(at[ask] + 0.5, length[own[ask]])))
    behind = shapely.get_coordinates(shapely.line_interpolate_point(lines[own[ask]], np.maximum(at[ask] - 0.5, 0)))
    way = ahead - behind
    way /= np.maximum(np.hypot(*way.T), 1e-6)[:, None]
    across = np.stack([points + np.column_stack((-way[:, 1], way[:, 0])) * aside for aside in (-1.6, -0.8, 0, 0.8, 1.6)], axis=1)
    # Square by square, because the model of a whole city does not fit into memory.
    place = np.floor(points / PACK).astype(int)
    order = np.lexsort(place.T)
    cuts = np.flatnonzero(np.any(np.diff(place[order], axis=0) != 0, axis=1)) + 1
    for ids in np.split(order, cuts):
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', RuntimeWarning)
            z[ask[ids]] = np.nanmedian(gutter.ground_at(across[ids]), axis=1)
    # A street has one height where another one begins. What nobody measured, bridges and tunnels, lies evenly between what is known.
    total, times = np.zeros(len(nodes)), np.zeros(len(nodes))
    for side, where in ((0, first[:-1]), (1, first[1:] - 1)):
        known = np.isfinite(z[where])
        np.add.at(total, ends[known, side], z[where[known]])
        np.add.at(times, ends[known, side], 1)
    height = np.where(times > 0, total / np.maximum(times, 1), np.nan)
    open_ = np.flatnonzero(~np.isfinite(height))
    if len(open_):
        number = np.full(len(nodes), -1)
        number[open_] = np.arange(len(open_))
        weight = 1 / np.maximum(length, 1)
        a, b = number[ends[:, 0]], number[ends[:, 1]]
        diagonal, right = np.full(len(open_), 1e-9), np.zeros(len(open_))
        for one, other, end in ((a, b, ends[:, 1]), (b, a, ends[:, 0])):
            mine = one >= 0
            np.add.at(diagonal, one[mine], weight[mine])
            fixed = mine & (other < 0)
            np.add.at(right, one[fixed], (weight * height[end])[fixed])
        both = (a >= 0) & (b >= 0)
        matrix = sparse.coo_matrix((np.concatenate((diagonal, -weight[both], -weight[both])), (np.concatenate((np.arange(len(open_)), a[both], b[both])), np.concatenate((np.arange(len(open_)), b[both], a[both]))))).tocsc()
        height[open_] = splu(matrix).solve(right)
    result = []
    for k in range(len(edges)):
        own_ = z[first[k]:first[k + 1]].copy()
        own_[[0, -1]] = height[ends[k]]
        missing = ~np.isfinite(own_)
        if missing.any():
            own_[missing] = np.interp(np.flatnonzero(missing), np.flatnonzero(~missing), own_[~missing])
        result.append(own_)
    return result
