"""What stands out from roofs, found in the heights that a laser measured from an aircraft: dormers, chimneys, stair heads, machines.

A face of the 3D model is a plane. Heights that lie well above it belong to something that the model does not know: how wide it is, how far it reaches down the roof, how high it is and whether it has a
ridge of its own can be read from them. Munich has twenty measured points per square metre (laser.py), Heidelberg one height per square metre (measured.py), so there small things stay unseen."""
import numpy as np
from scipy import ndimage

import laser
import measured
from area import CITY
from survey import to_grid

# Metres that something has to stand out.
LEAST = 0.42
# Roofs that fall less than this per metre have boxes instead of dormers.
STEEP = 0.3
# What is this much higher is a neighbour or a tree.
MOST = 7.0
# How much wider than it is something looks, because every cell shows its highest point.
WIDER = 0.25 if CITY == 'munich' else 0.7

MODEL = {}


def load():
    """Returns whether there are such heights."""
    if CITY == 'munich':
        west, north, _, _ = laser.corner()
        MODEL.update(heights=laser.opened('fine', laser.FINE), left=west * 1000, top=north * 1000, cell=1000 / laser.FINE)
    else:
        if not measured.together() or 'laser' not in measured.MODEL:
            return False
        MODEL.update(heights=measured.MODEL['laser'], ground=measured.MODEL['ground'], left=measured.MODEL['left'], top=measured.MODEL['top'], cell=1.0)
    return True


def floor_at(x, y):
    """Height above the sea of the ground around a place, where the model tells it that way."""
    if 'ground' not in MODEL:
        return 0.0
    (a, b, c), (d, e, f) = way(x, y)
    column, row = int(x * a + y * b + c), int(x * d + y * e + f)
    part = np.asarray(MODEL['ground'][max(row - 8, 0):row + 9, max(column - 8, 0):column + 9])
    return float(np.median(part[part > 0])) / 100 if (part > 0).any() else 0.0


def way(x, y):
    """Turns metres of the game around a place into cells of the heights: factors for x, for y, and what to add."""
    (e0, n0), (e1, n1), (e2, n2) = to_grid([(x, y), (x + 100, y), (x, y + 100)])
    c = MODEL['cell']
    ax, ay, bx, by = (e1 - e0) / 100, (n1 - n0) / 100, (e2 - e0) / 100, (n2 - n0) / 100
    return (ax / c, bx / c, (e0 - ax * x - bx * y - MODEL['left']) / c), (-ay / c, -by / c, (MODEL['top'] - n0 + ay * x + by * y) / c)


def heights_at(x, y):
    """Measured heights in metres at some places next to each other, NaN where no roof was hit."""
    (a, b, c), (d, e, f) = way(float(x.flat[0]), float(y.flat[0]))
    column, row = x * a + y * b + c, x * d + y * e + f
    low, high = np.array((row.min(), column.min())), np.array((row.max(), column.max()))
    r0, c0 = np.maximum(np.floor(low).astype(int) - 2, 0)
    part = np.asarray(MODEL['heights'][r0:int(high[0]) + 3, c0:int(high[1]) + 3], dtype=np.float32) / 100
    if part.size == 0:
        return np.full(x.shape, np.nan, dtype=np.float32)
    part[part == 0] = np.nan
    if MODEL['cell'] < 1:
        # Small gaps between the points take over what is next to them.
        gaps = np.isnan(part)
        if gaps.any() and not gaps.all():
            near = ndimage.distance_transform_edt(gaps, return_distances=False, return_indices=True)
            closed = ndimage.binary_closing(~gaps, np.ones((3, 3))) & gaps
            part[closed] = part[near[0][closed], near[1][closed]]
        r, c = (np.clip(values.astype(int), 0, size - 1) for values, size in ((row - r0, part.shape[0]), (column - c0, part.shape[1])))
        return part[r, c]
    # One height per metre stands for the middle of its cell.
    r, c = row - r0 - 0.5, column - c0 - 0.5
    i, k = np.clip(r.astype(int), 0, part.shape[0] - 2), np.clip(c.astype(int), 0, part.shape[1] - 2)
    s, t = r - i, c - k
    return (part[i, k] * (1 - t) + part[i, k + 1] * t) * (1 - s) + (part[i + 1, k] * (1 - t) + part[i + 1, k + 1] * t) * s


def above(face, step):
    """How far the measured heights lie above a face, in rows along its eaves like its photo. The plane is moved and tilted a little to where most of the roof was measured; None if it does not fit."""
    rows, columns = face.inside.shape
    v, u = np.mgrid[:rows, :columns].astype(np.float32) * step + step / 2
    total, hits = np.zeros((rows, columns), dtype=np.float32), np.zeros((rows, columns), dtype=np.float32)
    x, y = face.at(u, v)
    floor = floor_at(float(x.mean()), float(y.mean()))
    # Four looks per cell, because the raster of the heights lies across.
    for du, dv in ((-0.25, -0.25), (0.25, -0.25), (-0.25, 0.25), (0.25, 0.25)):
        x, y = face.at(u + du * step, v + dv * step)
        found = heights_at(x, y) - floor - face.height(x, y)
        known = np.isfinite(found)
        total[known] += found[known]
        hits += known
    away = np.where(hits > 0, total / np.maximum(hits, 1), np.nan)
    good = face.inside & np.isfinite(away)
    if good.sum() < 12 or good.sum() < 0.4 * face.inside.sum():
        return None
    values = away[good]
    bins = np.bincount(np.clip(((values + 4) / 0.1).astype(int), 0, 119), minlength=120).astype(float)
    usual = (ndimage.uniform_filter1d(bins, 3).argmax() + 0.5) * 0.1 - 4
    a = np.column_stack((u[good], v[good], np.ones(good.sum())))
    plane = np.array((0, 0, usual))
    for width in (0.4, 0.3, 0.25):
        close = np.abs(values - a @ plane) < width
        if close.sum() < max(10, 0.2 * len(values)):
            return None
        plane = np.linalg.lstsq(a[close], values[close], rcond=None)[0]
        # A few heights in a corner tell nothing about the slope.
        if abs(plane[0]) > 0.12 or abs(plane[1]) > 0.2:
            plane = np.array((0, 0, np.median(values[close])))
    return away - (u * plane[0] + v * plane[1] + plane[2])


def patches(face, up, step, least=LEAST):
    """Connected parts that stand out, as (rows, columns, cells)."""
    high = face.inside & (up > least) & (up < MOST)
    names, count = ndimage.label(high)
    for name, (rows, columns) in enumerate(ndimage.find_objects(names), 1):
        yield rows, columns, names[rows, columns] == name


def apart(up, cells, step):
    """Dormers that stand side by side look like one: cuts a patch where its height dips between two of them. Returns its pieces as ranges of columns."""
    wide = cells.shape[1]
    if wide * step < 2.6:
        return [(0, wide)]
    tall = ndimage.gaussian_filter1d(np.where(cells, up, 0).max(axis=0), 0.35 / step, mode='nearest')
    ends = [0]
    for k in range(2, wide - 2):
        if tall[k] == tall[max(k - 2, 0):k + 3].min() and k - ends[-1] >= 2:
            left, right = tall[ends[-1]:k].max(), tall[k + 1:].max()
            if tall[k] < 0.72 * min(left, right):
                ends.append(k)
    return list(zip(ends, [*ends[1:], wide]))


def blurred(face, up, step):
    """`on_slope` where only one height per metre is known. A small dormer is a soft bump there, so its size is read where the bump is half as high, less what a cell adds."""
    rows, columns = up.shape
    z = np.where(face.inside & np.isfinite(up), up, -1)
    reach = max(int(0.75 / step), 1)
    peaks = (z >= ndimage.maximum_filter(z, 2 * reach + 1)) & (z > LEAST) & (z < MOST)
    order = sorted(zip(*np.nonzero(peaks)), key=lambda at: -z[at])
    taken = np.zeros(z.shape, dtype=bool)
    small = []
    for r, c in order:
        top = z[r, c]
        if taken[r, c]:
            continue
        near = np.zeros(z.shape, dtype=bool)
        far = int(2.6 / step)
        box_ = slice(max(r - far, 0), r + far + 1), slice(max(c - far, 0), c + far + 1)
        names, _ = ndimage.label(z[box_] > 0.5 * top)
        near[box_] = names == names[r - box_[0].start, c - box_[1].start]
        near &= ~taken
        taken |= ndimage.binary_dilation(near, np.ones((3, 3)))
        rs, cs = np.nonzero(near)
        across, along = np.nonzero(near[r])[0], np.nonzero(near[:, c])[0]
        wide, deep = len(across) * step, len(along) * step
        u, v = (across.mean() + 0.5) * step, (along.mean() + 0.5) * step
        # The wall of a higher neighbour runs along the whole side.
        side = min(u, columns * step - u) < 1.0
        if side and deep > 1.8 * wide or wide > 5 or near.sum() * step * step < 0.8:
            continue
        where = (slice(rs.min(), rs.max() + 1), slice(cs.min(), cs.max() + 1), near[rs.min():rs.max() + 1, cs.min():cs.max() + 1])
        front = (along.max() + 1) * step
        # What reaches down to the eaves, or is wide and low, has windows. Chimneys are narrow and stand close to the ridge.
        low = front > rows * step - 1.6
        if not STEEP < face.fall < 3 or not low and (wide < 1.9 and deep < 2.2 or top > 0.8 * wide):
            if wide < 2.4:
                small.append((u, v, wide, deep, top, front, where))
            continue
        halves = [face.light[r0:r1, c0:c1] for r0, r1, c0, c1 in ((max(r - 2, 0), r + 3, max(c - 4, 0), c), (max(r - 2, 0), r + 3, c + 1, c + 5))]
        sides = face.fall if all(half.size for half in halves) and abs(halves[0].mean() - halves[1].mean()) > 0.09 * face.usual else 0.0
        yield 'dormer', u, min(front + (0.25 if low else -0.2), rows * step - 0.25), max(wide - 0.6, 1.3), float(np.clip(top * 1.1, 0.9, 2.4)), 0.3 * face.fall if not sides else 0.0, min(sides, 1.1), where
    for u, v, wide, deep, top, front, where in small:
        # Small things in a row are windows. Chimneys stand where the stoves are.
        if v > 0.25 * rows * step and sum(abs(v - other[1]) < 0.8 for other in small) > 2 and STEEP < face.fall < 3:
            yield 'dormer', u, min(front - 0.2, rows * step - 0.25), max(wide - 0.6, 1.3), float(np.clip(top * 1.1, 0.9, 2.0)), 0.3 * face.fall, 0.0, where
        else:
            yield 'chimney', u, v, max(wide - 1, 0.4), max(deep - 1, 0.4), top + 0.3, where


def on_slope(face, up, step):
    """Yields what stands on a pitched face: ('dormer', middle along the eaves, front, width, height of its front, slope of its roof towards the eaves and to both sides, cells) and
    ('chimney', u, v, width, depth, height, cells)."""
    if MODEL['cell'] >= 1:
        yield from blurred(face, up, step)
        return
    for rows, columns, cells in patches(face, up, step):
        for first, last in apart(up[rows, columns], cells, step):
            part = cells[:, first:last]
            if not part.any():
                continue
            rs, cs = np.nonzero(part)
            r0, c0 = rows.start + rs.min(), columns.start + first + cs.min()
            part = part[rs.min():rs.max() + 1, cs.min():cs.max() + 1]
            here = np.where(part, up[r0:r0 + part.shape[0], c0:c0 + part.shape[1]], np.nan)
            wide, deep = part.shape[1] * step - WIDER, part.shape[0] * step - WIDER
            top = float(np.nanpercentile(here, 90))
            u, v = (c0 + part.shape[1] / 2) * step, (r0 + part.shape[0] / 2) * step
            where = (slice(r0, r0 + part.shape[0]), slice(c0, c0 + part.shape[1]), part)
            size = part.sum() * step * step
            # A dormer gets lower towards the ridge until the roof swallows it, a chimney is as high on all sides.
            short = deep < 0.4 * top / max(face.fall, 0.3) and v < 2.5
            if max(wide, deep) < 1.25 or wide < 0.9 or short:
                if top > 0.6 or size > 0.6:
                    yield 'chimney', u, v, max(wide, 0.3), max(deep, 0.3), top, where
                continue
            if part.mean() < 0.45 or not STEEP < face.fall < 3:
                continue
            # The front is where most columns end, the height is measured from the roof below up to the dormer's own roof.
            ends = part.shape[0] - np.argmax(part[::-1], axis=0)
            front = float(np.median(ends)) * step - WIDER / 2 + r0 * step
            v_ = (np.arange(part.shape[0]) + 0.5) * step + r0 * step
            z = here - v_[:, None] * face.fall
            inner = slice(part.shape[1] // 4, part.shape[1] - part.shape[1] // 4)
            line = np.nanmedian(z[:, inner], axis=1) if np.isfinite(z[:, inner]).any() else np.full(len(v_), np.nan)
            known = np.isfinite(line) & (v_ < front)
            if known.sum() < 2:
                continue
            falls = float(np.clip(-np.polyfit(v_[known], line[known], 1)[0], 0, 0.75 * face.fall)) if known.sum() > 2 else 0.0
            middle = float(np.median(line[known] + falls * v_[known]))
            height = middle - falls * front + front * face.fall
            # Whether it falls to both sides.
            aside = np.abs((np.arange(part.shape[1]) + 0.5) * step - part.shape[1] * step / 2)
            level = z + falls * v_[:, None]
            half = level[(v_ < front) & (v_ > front - max(0.6 * deep, 1.0))]
            half = np.nanmedian(half, axis=0) if len(half) else np.full(len(aside), np.nan)
            edge = np.isfinite(half) & (aside < wide / 2 + 0.05)
            sides = float(np.clip(-np.polyfit(aside[edge], half[edge], 1)[0], 0, 1.4)) if edge.sum() > 2 else 0.0
            if not 0.5 < height < 4.5:
                continue
            yield 'dormer', u, front, wide, height, falls, sides, where


def on_flat(face, up, step, plant=lambda *place: False):
    """Yields what stands on a flat face, low things before those on top of them: ('thing', u, v, width, depth, height, height of what it stands on, how much of its box it fills, cells).
    `plant` may fill a large place full of machines on its own and says whether it did."""
    # The low wall around a roof is none.
    border = ndimage.distance_transform_edt(np.pad(face.inside, 1))[1:-1, 1:-1] * step
    clear = np.where((border < 1.3) & (up < 1.4), 0, up)
    todo = [(rows, columns, cells, 0.0) for rows, columns, cells in patches(face, clear, step, 0.35)]
    while todo:
        rows, columns, cells, foot = todo.pop(0)
        size = cells.sum() * step * step
        # Slivers along the edge are the wall of a higher neighbour.
        if size < 0.5 or border[rows, columns][cells].max() < 1.1:
            continue
        here = np.where(cells, up[rows, columns], 0)
        low, top = (float(value) for value in np.percentile(here[cells], (20, 75)))
        whole = cells.mean() > 0.7 and low > foot + 0.6 * (top - foot)
        u, v = (columns.start + columns.stop) / 2 * step, (rows.start + rows.stop) / 2 * step
        wide, deep = max(cells.shape[1] * step - WIDER, 0.4), max(cells.shape[0] * step - WIDER, 0.4)
        if size > 45 and not whole and min(wide, deep) > 4 and top < foot + 3.4 and plant(u, v, wide, deep):
            continue
        if size > 9 and (not whole or np.percentile(here[cells], 97) > low + 0.9):
            # Several things in one: those that stand out from the lower part of it on their own.
            for step_up in (0.5, 1.0, 1.8):
                names, count = ndimage.label(here > max(low, foot + 0.35) + step_up)
                parts = [(slice(rows.start + r.start, rows.start + r.stop), slice(columns.start + c.start, columns.start + c.stop), names[r, c] == name, max(low, foot) if whole else foot)
                         for name, (r, c) in enumerate(ndimage.find_objects(names), 1)]
                if parts and (whole or sum(part[2].sum() for part in parts) * step * step < 0.75 * size):
                    todo += parts
                    break
            if not whole:
                continue
            top = low + 0.1
        yield 'thing', u, v, wide, deep, top, foot, float(cells.mean()), (rows, columns, cells)
