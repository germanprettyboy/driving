"""White paint on the streets, read from the official aerial photos at 0.2 m to a pixel: first every stroke as a straight piece with its two ends, then the lines that strokes form, solid or broken.

A stroke is a narrow place that is brighter than what lies on both sides of it. Light falls off to one side only at a kerb or at the edge of a shadow, so these do not count. Every photo of a city (sharp.py) is
read by itself. Then the strokes of all of them become one list, and a small neural network (judge.py) looks at each place on every photo and says how likely it is paint. What looks like a stroke but
belongs to no line, a bicycle, a scratch, the frame of a windscreen, is left out later: paint on streets is regular.

`python3 strokes.py` reads what has not been read yet, `python3 strokes.py judge` only repeats the second half, `python3 strokes.py colour` only reads the coloured surfaces again."""
import math
import os
import pickle
import sys
import time
from multiprocessing import Pool

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely import STRtree

import cycle
import judge
import sharp
from area import CACHE
from sharp import AROUND, CELL, FINE
# Directions that are tried, and over how many pixels to both sides the light is averaged along a stroke.
WAYS, REACH = 16, 3
# How much brighter than its surroundings paint has to be: a share of their light, and at least so many of 256 steps. Worn paint is hardly brighter; judge.py tells it from everything else.
SHARE, LEAST = 0.03, 4.0
# So many pixels a line may be from straight.
BENT = 0.55


def shift(a, dx, dy):
    """A picture moved by whole pixels."""
    return np.roll(a, (dy, dx), axis=(0, 1)) if dx or dy else a


def ridges(picture):
    """For every pixel how much brighter it is than both sides of the best direction through it, that direction, and the light beside it."""
    # The weakest colour: white stands out from red and green paint as well.
    light = ndimage.gaussian_filter(picture.min(axis=-1).astype(np.float32), 0.5)
    best = np.zeros(light.shape, dtype=np.float32)
    way = np.zeros(light.shape, dtype=np.int8)
    floor = np.full(light.shape, 255, dtype=np.float32)
    for k in range(WAYS):
        angle = math.pi * k / WAYS
        c, s = math.cos(angle), math.sin(angle)
        along = sum(shift(light, round(c * j), round(s * j)) for j in range(-REACH, REACH + 1)) / (2 * REACH + 1)
        value = None
        # Narrow lines and those of a quarter to half a metre.
        for far in (2.3, 3.2):
            dx, dy = round(-s * far), round(c * far)
            beside = np.maximum(shift(along, dx, dy), shift(along, -dx, -dy))
            rise = along - beside
            if value is None:
                value, ground = rise, beside
            else:
                more = rise > value + 2
                value, ground = np.where(more, rise, value), np.where(more, beside, ground)
        better = value > best
        best[better], way[better], floor[better] = value[better], k, ground[better]
    return best, way, floor


def thin(best, way):
    """Only the crest of every ridge."""
    result = np.zeros(best.shape, dtype=bool)
    for k in range(WAYS):
        angle = math.pi * k / WAYS
        dx, dy = round(-math.sin(angle) * 1.2), round(math.cos(angle) * 1.2)
        result |= (way == k) & (best >= shift(best, dx, dy)) & (best > shift(best, -dx, -dy))
    return result


def fitted(own, count, x, y, weight, floor):
    """Straight lines through groups of pixels: middle, direction, how far they reach to both sides, how far pixels are from them, how much brighter than the light beside, and how many pixels."""
    n = np.bincount(own, minlength=count)
    total = np.maximum(np.bincount(own, weight, count), 1e-6)
    mx, my = np.bincount(own, weight * x, count) / total, np.bincount(own, weight * y, count) / total
    dx, dy = x - mx[own], y - my[own]
    xx, xy, yy = (np.bincount(own, weight * a * b, count) / total for a, b in ((dx, dx), (dx, dy), (dy, dy)))
    angle = 0.5 * np.arctan2(2 * xy, xx - yy)
    c, s = np.cos(angle), np.sin(angle)
    t, off = dx * c[own] + dy * s[own], dy * c[own] - dx * s[own]
    low, high = np.full(count, 1e9), np.full(count, -1e9)
    np.minimum.at(low, own, t)
    np.maximum.at(high, own, t)
    bent = np.sqrt(np.bincount(own, weight * off * off, count) / total)
    return mx, my, c, s, low, high, bent, total / np.maximum(np.bincount(own, floor, count), 1), n, t


def pieces(picture, allowed):
    """Straight strokes of a square: x0, y0, x1, y1 in pixels, how much brighter than what lies beside, as a share of its light, and how far they are from straight."""
    best, way, floor = ridges(picture)
    good = thin(best, way) & (best > np.maximum(SHARE * floor, LEAST)) & allowed
    good[:6], good[-6:], good[:, :6], good[:, -6:] = False, False, False, False
    found = []
    eight = np.ones((3, 3), dtype=bool)
    for k in range(0, WAYS, 2):
        # Two neighbouring directions and one more to both sides, so that no stroke falls between two groups.
        near = (way - k + WAYS // 2) % WAYS - WAYS // 2
        labels, count = ndimage.label(good & (near >= -1) & (near <= 2), eight)
        if not count:
            continue
        y, x = np.nonzero(labels)
        own, weight, ground = labels[y, x] - 1, best[y, x], floor[y, x]
        *_, low, high, bent, _, _, t = fitted(own, count, x, y, weight, ground)
        # Bends become pieces of five metres.
        parts = np.where((bent > BENT) & (high - low > 32), np.ceil((high - low) / 25), 1).astype(int)
        if (parts > 1).any():
            first = np.concatenate(([0], np.cumsum(parts)))
            own = first[own] + np.minimum((t - low[own]) / np.maximum(high - low, 1e-6)[own] * parts[own], parts[own] - 1).astype(int)
            count = first[-1]
        mx, my, c, s, low, high, bent, share, n, _ = fitted(own, count, x, y, weight, ground)
        use = (high - low >= 1.5) & (n >= 3)
        found.append(np.stack((mx + c * low, my + s * low, mx + c * high, my + s * high, share, bent), axis=1)[use])
    found = np.concatenate(found) if found else np.zeros((0, 6))
    if len(found) < 2:
        return found
    # What two groups found, counts once: the longer one.
    length = np.hypot(found[:, 2] - found[:, 0], found[:, 3] - found[:, 1])
    order = np.argsort(-length)
    found, length = found[order], length[order]
    middle, angle = (found[:, :2] + found[:, 2:4]) / 2, np.arctan2(found[:, 3] - found[:, 1], found[:, 2] - found[:, 0])
    keep = np.ones(len(found), dtype=bool)
    tree = cKDTree(middle)
    for k in range(len(found)):
        if not keep[k]:
            continue
        for other in tree.query_ball_point(middle[k], max(length[k] / 2, 1.5) + 1.5):
            if other > k and keep[other]:
                turn = abs(math.remainder(angle[other] - angle[k], math.pi))
                d = middle[other] - middle[k]
                c, s = math.cos(angle[k]), math.sin(angle[k])
                if turn < 0.45 and abs(d[1] * c - d[0] * s) < 1.6 and abs(d[0] * c + d[1] * s) < length[k] / 2 + 1:
                    keep[other] = False
    return found[keep]


def of_square(picture, cell, allowed):
    """Strokes of a square in metres of the game: x0, y0, x1, y1, share, bent (in m). Those of the margin belong to the neighbours."""
    found = pieces(picture, allowed)
    if not len(found):
        return np.zeros((0, 6), dtype=np.float32)
    middle = (found[:, :2] + found[:, 2:4]) / 2
    own = ((middle >= AROUND * FINE) & (middle < (AROUND + CELL) * FINE)).all(axis=1)
    found = found[own]
    ends = sharp.metres(found[:, :4].reshape(-1, 2), cell).reshape(-1, 4)
    return np.column_stack((ends, found[:, 4], found[:, 5] / FINE)).astype(np.float32)


def linked(strokes):
    """Which strokes go on as which: for both ends of each stroke the number of the next one, or -1."""
    count = len(strokes)
    ends = strokes[:, :4].reshape(count, 2, 2).astype(float)
    length = np.hypot(*(ends[:, 1] - ends[:, 0]).T)
    out = (ends[:, 1] - ends[:, 0]) / np.maximum(length, 1e-6)[:, None]
    # Seen from each end, outwards.
    place = np.concatenate((ends[:, 0], ends[:, 1]))
    ahead = np.concatenate((-out, out))
    own = np.concatenate((np.arange(count), np.arange(count)))
    tree = cKDTree(place)
    pairs = tree.query_pairs(13.2, output_type='ndarray')
    a, b = pairs[:, 0], pairs[:, 1]
    use = own[a] != own[b]
    a, b = a[use], b[use]
    way = place[b] - place[a]
    gap = np.hypot(*way.T)
    straight = way / np.maximum(gap, 1e-6)[:, None]
    # Both strokes lead towards each other, or overlap by a hand's breadth.
    la, lb = length[own[a]], length[own[b]]
    fa, fb = (straight * ahead[a]).sum(1), -(straight * ahead[b]).sum(1)
    away_a, away_b = np.abs(way[:, 0] * ahead[a][:, 1] - way[:, 1] * ahead[a][:, 0]), np.abs(way[:, 0] * ahead[b][:, 1] - way[:, 1] * ahead[b][:, 0])
    turn = -(ahead[a] * ahead[b]).sum(1)
    near = gap < 0.7
    # A gap is at most twice as long as the strokes beside it.
    most = 2.3 * np.minimum(np.maximum(np.minimum(la, lb), 0.4), 6.2) + 0.6
    fits = (turn > np.where(near, 0.86, 0.95)) & (near & (np.maximum(away_a, away_b) < 0.35) | (gap <= most) & (fa > 0) & (fb > 0) & (np.maximum(away_a, away_b) < 0.18 + 0.075 * gap))
    a, b = a[fits], b[fits]
    score = gap[fits] + 14 * (away_a + away_b)[fits] + 2 * np.abs(np.log(np.maximum(la, 0.3) / np.maximum(lb, 0.3)))[fits]
    # Whoever fits best on both sides goes together.
    result = np.full(2 * count, -1)
    for k in np.argsort(score):
        if result[a[k]] < 0 and result[b[k]] < 0:
            result[a[k]], result[b[k]] = b[k], a[k]
    return result


def chains(strokes):
    """Strokes in the order in which they form lines: [[(number, whether it runs backwards), ...], ...]."""
    count = len(strokes)
    on = linked(strokes)
    seen = np.zeros(count, dtype=bool)
    result = []

    def follow(at):
        """All strokes beyond an end."""
        found = []
        while on[at] >= 0:
            enter = on[at]
            number = enter % count
            if seen[number]:
                break
            seen[number] = True
            # Entered at its first end it runs forwards.
            found.append((number, enter >= count))
            at = number + count if enter < count else number
        return found
    for k in range(count):
        if seen[k]:
            continue
        seen[k] = True
        after = follow(k + count)
        before = follow(k)
        result.append([(number, not back) for number, back in reversed(before)] + [(k, False)] + after)
    return result


def open_road(picture, road):
    """Which square metres of a square show bare asphalt or paint: neither trees nor their shadows, neither houses nor cars. 200 x 200, from south to north."""
    red, yellow, green, light = cycle.tint(picture)
    lit = light[road & (light > 90)]
    usual = float(np.median(lit)) if len(lit) > 400 else 175.0
    good = road & (light > 0.7 * usual) & (np.abs(red) < 0.13) & (np.abs(yellow) < 0.17) & (green < 0.06) | road & (red > cycle.RED) & (yellow < cycle.BRICK) & (light > 0.5 * usual)
    good &= ~sharp.blank(picture)
    inner = good[AROUND * FINE:-AROUND * FINE, AROUND * FINE:-AROUND * FINE]
    return np.packbits(inner.reshape(CELL, FINE, CELL, FINE).mean(axis=(1, 3)) > 0.6)


def masks(cell, roads, zones, houses):
    """Pixels of carriageways and of what lies beside a known track, both without houses."""
    road, near = cycle.mask_of(roads, cell), cycle.mask_of(zones, cell)
    if len(houses):
        built = ndimage.binary_dilation(cycle.mask_of(houses, cell), iterations=2)
        road, near = road & ~built, near & ~built
    return road, near


def coloured(job):
    """(square, its coloured surfaces)."""
    cell, *shapes = job
    picture = sharp.colours(cell, 0)
    return cell, cycle.surfaces(picture, cell, *masks(cell, *shapes)) if picture is not None else []


def read(job):
    """What one photo of a square shows: (square, strokes, open square metres, coloured surfaces)."""
    cell, roads, zones, houses, source = job
    picture = sharp.colours(cell, source)
    if picture is None:
        return cell, None, None, []
    road, near = masks(cell, roads, zones, houses)
    # What counts as red or green is known for the first photo of each city.
    return cell, of_square(picture, cell, road | near), open_road(picture, road | near), cycle.surfaces(picture, cell, road, near) if source == 0 else []


# Strokes shorter than this (in pixels) are taken as they are.
WHOLE = 21


def split(picture, strokes):
    """Strokes of a photo, in pixels, without the gaps in them: between two strokes of a broken line there is often a seam or a shimmer that holds them together, but it is much weaker than paint."""
    way = strokes[:, 2:4] - strokes[:, :2]
    length = np.hypot(*way.T)
    long_ = np.flatnonzero(length > WHOLE)
    if not len(long_):
        return strokes
    light = ndimage.gaussian_filter(np.asarray(picture).min(axis=-1).astype(np.float32), 0.5)
    count = np.floor(length[long_]).astype(int) + 1
    own = np.repeat(np.arange(len(long_)), count)
    first = np.concatenate(([0], np.cumsum(count)))
    t = np.arange(len(own)) - first[own]
    unit = way[long_] / length[long_, None]
    x, y = strokes[long_[own], 0] + unit[own, 0] * t, strokes[long_[own], 1] + unit[own, 1] * t

    def at(off):
        return ndimage.map_coordinates(light, (y + unit[own, 0] * off, x - unit[own, 1] * off), order=1, mode='nearest')
    paint = np.maximum.reduce([(at(off - 0.5) + at(off + 0.5)) / 2 for off in (-0.5, 0, 0.5)])
    beside = np.maximum((at(-2.5) + at(-3.3)) / 2, (at(2.5) + at(3.3)) / 2)
    share = (paint - beside) / np.maximum(beside, 20)
    result = [strokes[length <= WHOLE]]
    for k, number in enumerate(long_):
        profile = ndimage.uniform_filter1d(share[first[k]:first[k + 1]], 3, mode='nearest')
        # Worn paint counts where all paint around is worn.
        here, around = (ndimage.percentile_filter(profile, 80, size=min(size, len(profile)), mode='nearest') for size in (61, 141))
        dark = profile < np.maximum(0.4 * here, 0.27 * around)
        # Neither hair cracks nor crumbs.
        dark = ndimage.binary_opening(dark, np.ones(6, dtype=bool))
        edges = np.flatnonzero(np.diff(np.concatenate(([True], dark, [True])).astype(np.int8)))
        runs = [(low, high) for low, high in edges.reshape(-1, 2) if high - low >= 5]
        if not runs or not dark.any():
            result.append(strokes[number][None])
            continue
        for low, high in runs:
            piece = strokes[number].copy()
            piece[:2], piece[2:4] = strokes[number, :2] + unit[k] * low, strokes[number, :2] + unit[k] * min(high, length[number])
            result.append(piece[None])
    return np.concatenate(result)


def union(first, second):
    """Strokes of two photos, in pixels, as one list: x0, y0, x1, y1, bent, and the contrast on each photo, 0 where it was not seen."""
    both = np.concatenate((first, second)).astype(float)
    source = np.repeat((0, 1), (len(first), len(second)))
    way = both[:, 2:4] - both[:, :2]
    length = np.maximum(np.hypot(*way.T), 1e-6)
    way /= length[:, None]
    middle = (both[:, :2] + both[:, 2:4]) / 2
    lines = shapely.linestrings(both[:, :4].reshape(-1, 2, 2))
    a, b = STRtree(lines).query(lines, predicate='dwithin', distance=1.5)
    # The longer one of two takes in the other.
    use = (source[a] != source[b]) & ((length[a] > length[b]) | (length[a] == length[b]) & (a < b))
    a, b = a[use], b[use]
    d = middle[b] - middle[a]
    along, across = (d * way[a]).sum(1), d[:, 1] * way[a][:, 0] - d[:, 0] * way[a][:, 1]
    use = (np.abs((way[a] * way[b]).sum(1)) > 0.97) & (np.abs(across) < 1.6) & (np.abs(along) < length[a] / 2 + 0.2 * length[b])
    a, b = a[use], b[use]
    seen = np.zeros((len(both), 2))
    seen[np.arange(len(both)), source] = both[:, 4]
    gone = np.zeros(len(both), dtype=bool)
    order = np.argsort(-length[a], kind='stable')
    share, covered = np.zeros(len(both)), np.zeros(len(both))
    for i, k in zip(a[order], b[order]):
        if not gone[i] and not gone[k]:
            gone[k] = True
            share[i] += both[k, 4] * length[k]
            covered[i] += length[k]
    more = covered > 0
    seen[more, 1 - source[more]] = share[more] / covered[more] * np.minimum(covered[more] / length[more], 1)
    keep = ~gone
    return np.column_stack((both[keep, :4], both[keep, 5], seen[keep]))


def judged(job):
    """All strokes of a square, of all photos: x0, y0, x1, y1 in metres of the game, how much speaks for paint, bent, and the square metres that are open to view on at least one photo."""
    cell, readings = job
    parts, pictures = [], []
    for k, (strokes, _) in enumerate(readings):
        pictures.append(sharp.colours(cell, k) if strokes is not None else None)
        parts.append(split(pictures[k], np.column_stack((sharp.pixels(strokes[:, :4].reshape(-1, 2), cell).reshape(-1, 4), strokes[:, 4:6])).astype(float)) if strokes is not None and len(strokes) else np.zeros((0, 6)))
    all_ = union(*parts) if len(parts) > 1 else np.column_stack((parts[0][:, :4], parts[0][:, 5], parts[0][:, 4]))
    sources = [k for k, (strokes, _) in enumerate(readings) if strokes is not None]
    views = [np.unpackbits(readings[k][1]).reshape(CELL, CELL).astype(bool) for k in sources]
    open_ = np.packbits(np.logical_or.reduce(views))
    if not len(all_):
        return cell, np.zeros((0, 6), dtype=np.float32), open_
    spots = (all_[:, None, :2] + (all_[:, None, 2:4] - all_[:, None, :2]) * np.array((0.1, 0.3, 0.5, 0.7, 0.9))[None, :, None]) / FINE - AROUND
    column, row = np.clip(spots.astype(int), 0, CELL - 1).transpose(2, 0, 1)
    clear = np.stack([view[row, column].mean(axis=1) for view in views], axis=1)
    contrast = all_[:, 5:][:, sources]
    odds = np.full(contrast.shape, np.nan)
    for again in (False, True):
        for n, k in enumerate(sources):
            # First where a stroke was seen, then on the other photo, unless it is out of the question already.
            here = (contrast[:, n] == 0) & (np.nan_to_num(odds, nan=-9).max(axis=1) > -2) if again else contrast[:, n] > 0
            if here.any():
                odds[here, n] = judge.odds(pictures[k], all_[here, :4])
    value = judge.value(contrast, odds, clear)
    good = value >= 0.03
    ends = sharp.metres(all_[good, :4].reshape(-1, 2), cell).reshape(-1, 4)
    return cell, np.column_stack((ends, value[good], all_[good, 4])).astype(np.float32), open_


def load(name):
    file = os.path.join(CACHE, name)
    if not os.path.exists(file):
        return {}
    with open(file, 'rb') as source:
        return pickle.load(source)


def save(name, data):
    file = os.path.join(CACHE, name)
    with open(file + '.part', 'wb') as out:
        pickle.dump(data, out)
    os.rename(file + '.part', file)


def colour():
    """Reads the coloured surfaces again and puts them in place of the old ones."""
    started = time.time()
    network, houses, result = load('network.pickle'), load('houses.pickle')['walls'], load('strokes.pickle')
    name = f'seen-{sharp.SOURCES[0][0]}.pickle'
    found = load(name)
    # Only where people are known to cycle, or where something was seen before.
    jobs = (job for job in cycle.jobs_of(network, houses, set(found)) if len(job[2]) or found[job[0]][2])
    with Pool(int(os.environ.get('WORKERS', 4))) as pool:
        for cell, shapes in pool.imap_unordered(coloured, jobs, chunksize=4):
            found[cell] = (*found[cell][:2], shapes)
            if cell in result:
                result[cell] = (*result[cell][:2], shapes)
    save(name, found)
    save('strokes.pickle', result)
    print({what: round(sum(shape.area for _, _, shapes in result.values() for each, shape in shapes if each == what)) for what in ('red', 'green')}, 'm2', round(time.time() - started), 's', flush=True)


def main():
    if 'colour' in sys.argv:
        colour()
        return
    readings = []
    network = houses = None
    for source, (folder, *_) in enumerate(sharp.SOURCES):
        name = f'seen-{folder}.pickle'
        found = load(name)
        missing = sharp.there(source) - set(found)
        if missing and 'judge' not in sys.argv:
            if network is None:
                network, houses = load('network.pickle'), load('houses.pickle')['walls']
            started = time.time()
            jobs = ((*job, source) for job in cycle.jobs_of(network, houses, missing))
            with Pool(int(os.environ.get('WORKERS', 4))) as pool:
                for k, (cell, *seen) in enumerate(pool.imap_unordered(read, jobs, chunksize=4), 1):
                    if seen[0] is not None:
                        found[cell] = tuple(seen)
                    if k % 500 == 0:
                        print(folder, k, 'of', len(missing), 'squares', sum(len(item[0]) for item in found.values()), 'strokes', round(time.time() - started), 's', flush=True)
            save(name, found)
        readings.append(found)
    del network, houses
    started, result = time.time(), {}
    cells = sorted(set().union(*readings))
    jobs = ((cell, [found[cell][:2] if cell in found else (None, None) for found in readings]) for cell in cells)
    with Pool(int(os.environ.get('WORKERS', 4))) as pool:
        for k, (cell, strokes, open_) in enumerate(pool.imap_unordered(judged, jobs, chunksize=4), 1):
            result[cell] = strokes, open_, readings[0][cell][2] if cell in readings[0] else []
            if k % 500 == 0:
                print('judged', k, 'of', len(cells), 'squares', sum(len(item[0]) for item in result.values()), 'strokes', round(time.time() - started), 's', flush=True)
    save('strokes.pickle', result)
    area = lambda name: round(sum(shape.area for _, _, shapes in result.values() for what, shape in shapes if what == name))
    print(len(result), 'squares', sum(len(found[cell][0]) for found in readings for cell in found), 'strokes seen,', sum(len(item[0]) for item in result.values()), 'kept, red', area('red'), 'm2, green', area('green'), 'm2',
          round(time.time() - started), 's', flush=True)


if __name__ == '__main__':
    main()
