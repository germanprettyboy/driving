"""Rows of vines where the aerial photo shows them: which way they run, how far they are apart and where they end."""
import math

import contourpy
import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage

import ground
import photo

# Metres between two rows at least and at most.
NARROW, WIDE = 1.35, 3.4
# Pixels of a window in which the direction is looked for, and from one window to the next.
WINDOW, STEP = 64, 20
# Rows count as the same planting where their waves differ by less than this, in rows per metre.
ALIKE = 0.055
SHORTEST = 6


def _mask(shape, size, left, top):
    image = Image.new('L', (size, size), 0)
    pen = ImageDraw.Draw(image)
    for part in shapely.get_parts(shape):
        if part.geom_type != 'Polygon' or part.is_empty:
            continue
        pen.polygon([tuple(p) for p in (shapely.get_coordinates(part.exterior) - (left, top)) / photo.SCALE], fill=1)
        for hole in part.interiors:
            pen.polygon([tuple(p) for p in (shapely.get_coordinates(hole) - (left, top)) / photo.SCALE], fill=0)
    return np.asarray(image, dtype=bool)


def waves(light, known):
    """In windows on a grid: the wave that the rows make there, as (rows, columns, waves in rows per metre, how clear they are)."""
    size = light.shape[0]
    share = ndimage.uniform_filter(known.astype(np.float32), WINDOW)
    rows, columns = np.mgrid[WINDOW // 2:size - WINDOW // 2:STEP, WINDOW // 2:size - WINDOW // 2:STEP]
    good = share[rows, columns] > 0.45
    rows, columns = rows[good], columns[good]
    if len(rows) == 0:
        return rows, columns, np.zeros((0, 2)), np.zeros(0)
    hann = np.hanning(WINDOW)[:, None] * np.hanning(WINDOW)
    fy, fx = np.meshgrid(np.fft.fftfreq(WINDOW, photo.SCALE), np.fft.rfftfreq(WINDOW, photo.SCALE), indexing='ij')
    ring = np.hypot(fx, fy)
    wanted, any_ = (ring > 1 / WIDE) & (ring < 1 / NARROW), (ring > 0.12) & (ring < 1.2)
    found, clear = np.zeros((len(rows), 2)), np.zeros(len(rows))
    for low in range(0, len(rows), 400):
        part = slice(low, low + 400)
        windows = np.stack([light[r - WINDOW // 2:r + WINDOW // 2, c - WINDOW // 2:c + WINDOW // 2] for r, c in zip(rows[part], columns[part])])
        power = np.abs(np.fft.rfft2(windows * hann)) ** 2
        flat = np.where(wanted, power, 0).reshape(len(windows), -1).argmax(axis=1)
        for k, at in enumerate(flat):
            i, j = divmod(int(at), fx.shape[1])
            near = [((i + di) % WINDOW, j + dj) for di in (-1, 0, 1) for dj in (-1, 0, 1) if 0 <= j + dj < fx.shape[1]]
            weight = np.array([power[k][p] for p in near])
            wave = np.array([(fx[p], fy[p]) for p in near])
            found[low + k] = (wave * weight[:, None]).sum(axis=0) / max(weight.sum(), 1e-9)
            clear[low + k] = weight.sum() / max(power[k][any_].sum(), 1e-9)
    return rows, columns, found, clear


def rows_in(column, row, where):
    """Lines along all rows of vines within `where`, for one pack."""
    pixels, left, top = photo.of_pack(column, row)
    size = pixels.shape[0]
    known = _mask(where, size, left, top)
    if known.sum() < 1500:
        return []
    light = ground.light_of(pixels.astype(np.float32))
    # What changes over more than 5 m is no row.
    light = light - ndimage.uniform_filter(light, 13)
    light = np.clip(light, -45, 45) * ndimage.binary_dilation(known, iterations=3)
    rows, columns, wave, clear = waves(light, known)
    strong = np.flatnonzero(clear > 0.24)
    place = {(int(rows[k]), int(columns[k])): k for k in strong}
    root = {k: k for k in strong}

    def top_of(k):
        while root[k] != k:
            root[k] = root[root[k]]
            k = root[k]
        return k
    for (r, c), k in place.items():
        for dr, dc in ((0, STEP), (STEP, 0), (STEP, STEP), (STEP, -STEP)):
            other = place.get((r + dr, c + dc))
            if other is not None and min(np.hypot(*(wave[k] - wave[other])), np.hypot(*(wave[k] + wave[other]))) < ALIKE:
                root[top_of(k)] = top_of(other)
    groups = {}
    for k in strong:
        groups.setdefault(top_of(k), []).append(k)
    result = []
    for members in groups.values():
        members = np.array(members)
        first = wave[members[clear[members].argmax()]]
        own = wave[members] * np.where(wave[members] @ first < 0, -1, 1)[:, None]
        k0 = np.average(own, axis=0, weights=clear[members])
        r0, r1 = max(rows[members].min() - WINDOW // 2, 0), min(rows[members].max() + WINDOW // 2, size)
        c0, c1 = max(columns[members].min() - WINDOW // 2, 0), min(columns[members].max() + WINDOW // 2, size)
        near = np.zeros((r1 - r0, c1 - c0), dtype=bool)
        for r, c in zip(rows[members] - r0, columns[members] - c0):
            near[max(r - 26, 0):r + 26, max(c - 26, 0):c + 26] = True
        near &= known[r0:r1, c0:c1]
        y, x = np.mgrid[r0:r1, c0:c1] * photo.SCALE
        # Turned back by the usual wave only its slow changes are left: how the rows bend, and how clear they are.
        turned = light[r0:r1, c0:c1] * np.exp(-2j * math.pi * (k0[0] * x + k0[1] * y))
        slow = ndimage.gaussian_filter(turned.real, 5.5) + 1j * ndimage.gaussian_filter(turned.imag, 5.5)
        high = np.abs(slow)
        if not near.any():
            continue
        limit = max(0.42 * np.percentile(high[near], 75), 1.6)
        angle = 2 * math.pi * (k0[0] * x + k0[1] * y) + np.angle(slow)
        # Vines are dark and so is their shade: rows lie where the wave is lowest.
        value = np.ma.masked_where(~(near & (high > limit)), np.sin(angle))
        for line in contourpy.contour_generator(z=value, corner_mask=False).lines(0.0):
            if len(line) < 4:
                continue
            middle = line[len(line) // 4:len(line) * 3 // 4 + 1]
            at = np.round(middle).astype(int)
            if np.median(np.cos(angle[at[:, 1], at[:, 0]])) > 0:
                continue
            made = shapely.LineString((line + (c0, r0) + 0.5) * photo.SCALE + (left, top)).simplify(0.32)
            if made.length > SHORTEST:
                result.append(made)
    return result
