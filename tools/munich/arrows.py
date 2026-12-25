"""What is painted on the lanes: arrows and the lines where one stops, read from the official aerial photos at their full sharpness (sharp.py).

network.py calls this: `search` reads the photos, `settle` moves lanes to where their lines and arrows are, `place` decides what is painted.
No photo gets into the game, only which arrow lies where.

Two readers look at every street. A stencil of every kind of arrow is pushed over it: where light and dark fit, an arrow lies. A small neural network (reader.py) knows worn and half hidden ones as well. All
arrows of a lane show the same and lanes side by side have theirs in rows, so that they confirm each other. Where a tree, a car or a deep shadow hides the asphalt, the guidelines for markings say what lies
there: the first tip 5 m in front of the line, then a row every 20 m."""
import json
import math
import os
import pickle
import subprocess
from collections import defaultdict
from multiprocessing import Pool

# Every process works on its own, more threads than cores only wait for each other.
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
from numpy.lib.stride_tricks import sliding_window_view
from scipy import ndimage

import fast
import kerb
import reader
import sharp
import survey
from area import CACHE
from sharp import AROUND, CELL, FINE


def matters(edge):
    """Streets where arrows are to be expected."""
    return edge['level'] >= 0 and not edge['tunnel'] and (max(edge['fore'], edge['back']) > 1 or any(edge['turns']) or edge['rank'] >= 3 and 1 in edge['control'])


def strip(line, s, steps, source=0):
    """The light of a photo at distances `s` along a line and `steps` to its right. Not a number where there is no photo."""
    return beside(*kerb.frame(line, s), steps, lambda cell: (sharp.light_of(cell, source),))[0]


def beside(points, normals, steps, maps):
    """What photos show `steps` metres to the right of points: one table for each of the pictures that `maps` has of a square."""
    centre = survey.to_grid(points)
    across = survey.to_grid(points + normals) - centre
    if fast.HERE and (result := fast.blend(centre, across, steps, CELL, AROUND, FINE, maps)) is not None:
        return result
    place = centre[:, None] + across[:, None] * steps[None, :, None]
    result = []
    owner = np.floor(place / CELL).astype(np.int32)
    keys = owner[..., 0] * 100000 + owner[..., 1]
    for key in np.unique(keys):
        cell = (int(key // 100000), int(key % 100000))
        pictures = maps(cell)
        if pictures is None or pictures[0] is None:
            continue
        mine = keys == key
        at = (place[mine] - np.array(cell) * CELL + AROUND) * FINE - 0.5
        whole = at.astype(np.int32)
        part = (at - whole).astype(np.float32)
        x, y, fx, fy = whole[:, 0], whole[:, 1], part[:, 0], part[:, 1]
        for k, picture in enumerate(pictures):
            if len(result) <= k:
                result.append(np.full(place.shape[:2], np.nan, dtype=np.float32))
            result[k][mine] = (picture[y, x] * (1 - fx) + picture[y, x + 1] * fx) * (1 - fy) + (picture[y + 1, x] * (1 - fx) + picture[y + 1, x + 1] * fx) * fy
    return result or [np.full(place.shape[:2], np.nan, dtype=np.float32)]


# Metres from sample to sample along and across a street, and how far a stencil reaches to both sides.
ALONG, ACROSS, HALF = 0.2, 0.1, 1.15
# Left, straight and right are 1, 2 and 4, the end of a lane 8 and 16.
KINDS = {2: 'straight', 1: 'left', 4: 'right', 3: 'straight_left', 6: 'straight_right', 5: 'left_right', 8: 'merge_left', 16: 'merge_right'}
# Pieces of broken lines look much like arrows and are to be told apart: their lengths in metres.
DASHES = (3, 4, 5, 6.5)
MASKS = np.array([*KINDS, *(0 for _ in DASHES)])
LENGTHS = (5, 7.5)
# Metres to the right per metre forward: not every arrow lies quite as straight as its lane.
LEANS = (-0.08, -0.04, 0, 0.04, 0.08)
# Arrows that are seldom painted need to fit better than others.
SELDOM = np.array([{2: 0, 0: 0, 5: 0.03, 8: 0.06, 16: 0.06}.get(mask, 0.015) for mask in MASKS])
# How well a stencil has to fit, and how much brighter than the asphalt the paint has to be, in 256 steps.
FIT, PAINT = 0.62, 9
STENCILS = {}


def stencils():
    """What an arrow looks like on the photo, foot first, for both lengths: the shapes that the game paints, blurred as much as the photo is. Every column is one kind and one lean."""
    code = f"import {{ arrow }} from '../../src/markings/symbols.ts'; const all = {{}}; for (const kind of {json.dumps(list(KINDS.values()))}) for (const length of {json.dumps(LENGTHS)}) " \
        "all[`${kind} ${length}`] = arrow(kind, length)[0].map((p) => [p.x / 20, p.y / 20]); console.log(JSON.stringify(all));"
    shapes = json.loads(subprocess.run(['node', '--input-type=module', '-e', code], capture_output=True, text=True, check=True, cwd=os.path.dirname(os.path.abspath(__file__))).stdout)
    fine = 0.05
    for length in LENGTHS:
        rows, columns = round((length + 1) / ALONG), round(2 * HALF / ACROSS)
        forward, right = np.meshgrid(np.arange(rows * round(ALONG / fine)) * fine + fine / 2 - 0.5, np.arange(columns * round(ACROSS / fine)) * fine + fine / 2 - HALF, indexing='ij')
        found = []
        for outline in (*(shapely.Polygon(shapes[f'{name} {length:g}']).buffer(0.02) for name in KINDS.values()), *(shapely.box(-0.07, 0, 0.07, dash * length / 5) for dash in DASHES)):
            for lean in LEANS:
                ink = shapely.contains_xy(outline, (right - lean * (forward - length / 2)).ravel(), forward.ravel()).reshape(right.shape).astype(float)
                ink = ndimage.gaussian_filter(ink, 0.15 / fine)
                ink = ink.reshape(rows, round(ALONG / fine), columns, round(ACROSS / fine)).mean(axis=(1, 3))
                found.append((ink - ink.mean()).ravel())
        STENCILS[length] = (rows, columns, np.array(found, dtype=np.float32).T)


def shafts(z):
    """Where a narrow bright line of three metres lies that ends at both ends, for that is what the lower part of every arrow looks like: rows and columns of the middles."""
    along = ndimage.uniform_filter1d(z, round(2.6 / ALONG), axis=0)
    core = ndimage.uniform_filter1d(along, 3, axis=1)
    beside = np.maximum(ndimage.shift(core, (0, 5), order=0, mode='nearest'), ndimage.shift(core, (0, -5), order=0, mode='nearest'))
    ridge = core - beside
    top = (ridge > 0.45 * PAINT) & (ridge >= ndimage.maximum_filter1d(ridge, 3, axis=1) - 1)
    return np.nonzero(ndimage.binary_dilation(top, np.ones((1, 3))))


def found(z, length):
    """Arrows of one length on a stretch of road, rows along and columns across: [(row of the foot, column, kind, fit, how much better than the next kind, light of the paint)]."""
    rows, columns, ink = STENCILS[length]
    if len(z) < rows or z.shape[1] < columns:
        return []
    row, column = shafts(z)
    # The stencil begins half a metre in front of the foot, and the middle of the shaft is 1.5 m behind that.
    start, side = row - round((0.5 + 1.5 * length / 5) / ALONG), column - columns // 2
    inside = (start >= 0) & (start <= len(z) - rows) & (side >= 0) & (side <= z.shape[1] - columns)
    places = np.unique(np.stack((start[inside], side[inside]), axis=1), axis=0)
    if len(places) == 0:
        return []
    size = np.linalg.norm(ink, axis=0)
    windows = sliding_window_view(z, (rows, columns))
    fit, bright = np.empty((len(places), len(MASKS))), np.empty((len(places), len(MASKS)))
    for low in range(0, len(places), 4096):
        flat = windows[places[low:low + 4096, 0], places[low:low + 4096, 1]].reshape(-1, rows * columns)
        dot = flat @ ink
        spread = np.sqrt(np.maximum(np.einsum('ij,ij->i', flat, flat) - flat.shape[1] * flat.mean(axis=1) ** 2, 1e-3))
        paint = dot / size ** 2
        value = np.where(paint > PAINT, dot / size / spread[:, None], 0).reshape(len(flat), len(MASKS), len(LEANS))
        best = value.argmax(axis=2)[..., None]
        fit[low:low + 4096] = np.take_along_axis(value, best, axis=2)[..., 0] - SELDOM
        bright[low:low + 4096] = np.take_along_axis(paint.reshape(value.shape), best, axis=2)[..., 0]
    top = fit.max(axis=1)
    result = []
    left = top >= FIT
    while left.any():
        k = int(np.where(left, top, 0).argmax())
        kind = int(fit[k].argmax())
        order = np.sort(fit[k])
        result.append((int(places[k, 0]), int(places[k, 1]), int(MASKS[kind]), float(top[k]), float(order[-1] - order[-2]), float(bright[k, kind])))
        left &= (np.abs(places[:, 0] - places[k, 0]) > 4 / ALONG) | (np.abs(places[:, 1] - places[k, 1]) > 1.2 / ACROSS)
    return result


def at_best(z, row, column, mask, length):
    """Where a stencil fits best around a place that the network named: (row of the foot, column of the middle, fit, light of the paint), or None at the edge."""
    rows, columns, ink = STENCILS[length]
    start, side = round(row - rows / 2), round(column - columns / 2)
    starts = np.arange(max(start - 6, 0), min(start + 7, len(z) - rows + 1))
    sides = np.arange(max(side - 5, 0), min(side + 6, z.shape[1] - columns + 1))
    if not len(starts) or not len(sides):
        return None
    kind = int(np.flatnonzero(MASKS == mask)[0]) * len(LEANS)
    own = ink[:, kind:kind + len(LEANS)]
    flat = sliding_window_view(z, (rows, columns))[starts[0]:starts[-1] + 1, sides[0]:sides[-1] + 1].reshape(-1, rows * columns)
    dot, size = flat @ own, np.linalg.norm(own, axis=0)
    spread = np.sqrt(np.maximum(np.einsum('ij,ij->i', flat, flat) - flat.shape[1] * flat.mean(axis=1) ** 2, 1e-3))
    value = dot / size / spread[:, None]
    k, lean = np.unravel_index(value.argmax(), value.shape)
    return int(starts[k // len(sides)]) + round(0.5 / ALONG), int(sides[k % len(sides)]) + columns / 2, float(value[k, lean]), float(dot[k, lean] / size[lean] ** 2)


def read(z, lengths):
    """What both readers find on a stretch of road, seen in driving direction: [(foot, metres from its left border, length, kind, how sure on the scale of the stencils, how much better than the next
    kind, light of the paint)]."""
    marks = [[row * ALONG + 0.5, (column + STENCILS[size][1] / 2) * ACROSS, size, mask, fit, better, bright] for size in lengths for row, column, mask, fit, better, bright in found(z, size)]
    # Of two lengths at the same place the better one counts.
    marks.sort(key=lambda mark: -mark[4])
    marks = [mark for k, mark in enumerate(marks) if not any(abs(mark[0] + mark[2] / 2 - other[0] - other[2] / 2) < 4 and abs(mark[1] - other[1]) < 1.2 for other in marks[:k])]
    confirmed, more = set(), []
    for row, column, mask, share, better in reader.found(z):
        # 0.8 of the network are worth as much as the least fit of a stencil, 0.99 as much as one that counts by itself.
        sure = min(0.62 + (math.log(share / max(1 - share, 1e-4)) - 1.386) * 0.0687, 0.92)
        near = [k for k, mark in enumerate(marks) if abs(mark[0] + mark[2] / 2 - row * ALONG) < 3 and abs(mark[1] - column * ACROSS) < 1]
        if near:
            mark = marks[near[0]]
            confirmed.add(near[0])
            if mark[3] == mask:
                mark[4], mark[5] = min(max(mark[4], sure) + 0.04, 0.99), max(mark[5], 0.06 * min(better / 0.6, 1))
                continue
            if mark[4] - (0.1 if mark[3] == 0 else 0) >= sure:
                mark[5] = min(mark[5], 0.02)
                continue
        places = [(place, size) for size in lengths for place in (at_best(z, row, column, mask, size),) if place]
        if places:
            (foot, middle, fit, bright), size = max(places, key=lambda item: item[0][2])
        else:
            size, middle, fit, bright = lengths[0], column, 0.0, 0.0
            foot = row - size / 2 / ALONG
        if fit < 0.35:
            sure -= 0.05
        made = [foot * ALONG, middle * ACROSS, size, mask, sure, 0.06 * min(better / 0.6, 1), bright]
        if near:
            marks[near[0]] = made
        elif sure >= 0.55:
            more.append(made)
    for k, mark in enumerate(marks):
        if k not in confirmed and mark[3] and mark[4] < 0.92:
            # The network has seen many pieces of broken lines and kerbs that look like arrows to a stencil.
            mark[4] -= 0.06
    return [mark for mark in marks if mark[4] >= FIT - 0.06] + more


# How wide lanes are, and how far from their presumed place they are looked for, in metres.
WIDTHS = np.arange(2.5, 4.26, 0.05)
SEARCH = np.arange(-3.4, 3.41, 0.1)
# How much better the best place has to be than any other one that lies beside it.
SURE = 2.5
# Where lanes.py has followed the lines of a road over a long way, the lanes move by so many metres at most, less on fast roads, unless its arrows prove that wrong: one that is well seen or two that
# are not.
LITTLE, LESS, PROOF = 0.5, 0.2, 5


def settled(edge, marks, steps, profile):
    """Where the lanes of a street really are: (offset of the line between the directions, width of a lane, how sure that is). Lines run between lanes and arrows lie in the middle of them."""
    fore, back, lane, mid = edge['fore'], edge['back'], edge['lane'], edge['mid']
    smooth = ndimage.gaussian_filter1d(profile, 0.8)
    at = lambda t: np.interp(t, steps, smooth, left=0, right=0)
    mids, widths = (mid + SEARCH)[:, None], WIDTHS[None, :]
    value = np.zeros((len(SEARCH), len(WIDTHS)))
    inner = [np.minimum(at(mids + k * widths), 22 if k == 0 else 15) for k in range(1 - back, fore)]
    if inner:
        value += 1.6 * sum(inner) / len(inner) ** 0.5
    value -= 0.6 * np.mean([at(mids + (k + 0.5) * widths) for k in range(-back, fore)], axis=0)
    value += 0.4 * (np.minimum(at(mids - back * widths), 10) + np.minimum(at(mids + fore * widths), 10))
    lying = np.zeros_like(value)
    seen = 0
    for way, _, aside, _, mask, fit, _, _ in marks:
        if mask == 0 or fit < 0.72:
            continue
        place = (aside - mids) * (1 if way == 0 else -1) / widths - 0.5
        off = np.abs(place - np.clip(np.round(place), 0, (fore if way == 0 else back) - 1)) * widths
        lying += min(24 * (fit - 0.6), 8) * (1 - np.minimum((off / 0.45) ** 2, 1.5))
        seen += 1
    value += lying
    # The asphalt ends at the kerbs.
    over = np.maximum(edge['off'] - edge['half'] - (mids - back * widths), 0) + np.maximum(mids + fore * widths - edge['off'] - edge['half'], 0)
    value -= 14 * over + 5 * np.abs(widths - np.clip(lane, 2.9, 3.6)) + 0.6 * np.abs(SEARCH)[:, None]
    if edge['read']:
        # The mean light of a line does not tell an edge line from a broken one, lanes.py does.
        moved = np.maximum(np.abs(mids - back * widths - mid + back * lane), np.abs(mids + fore * widths - mid - fore * lane))
        far = moved > (LESS if edge['rank'] >= 7 else LITTLE)
        value[far & (lying < (0 if far.all() else lying[~far].max()) + PROOF)] -= 1000
    i, j = np.unravel_index(value.argmax(), value.shape)
    here = value[np.abs(SEARCH).argmin(), np.abs(WIDTHS - lane).argmin()]
    others = np.abs(SEARCH - SEARCH[i]) > 0.8
    return float(mids[i, 0]), float(widths[0, j]), float(value[i, j]), float(value[i, j] - value[others].max()), float(value[i, j] - here), seen


def bars(light, hidden, steps, places):
    """Bright bars across lanes, seen from their end backwards: for every lane (rows from its end, light) of the strongest ones. `places` are the borders of the lanes."""
    result = []
    rows = min(len(light), round(48 / ALONG))
    z = light[-rows:] - ndimage.median_filter(light[-rows:], (31, 1), mode='nearest')
    z = np.where(hidden[-rows:], np.nan, z)
    for low, high in places:
        part = z[:, (steps > low + 0.4) & (steps < high - 0.4)]
        good = np.isfinite(part).mean(axis=1) > 0.6 if part.shape[1] > 6 else np.zeros(rows, dtype=bool)
        value = np.zeros(rows)
        if good.any():
            # Bright from one side to the other, which neither arrows nor broken lines are.
            value[good] = np.nanpercentile(part[good], 25, axis=1)
        value = ndimage.uniform_filter1d(value, 3)
        tops = np.flatnonzero((value > 9) & (value == ndimage.maximum_filter1d(value, 9)))
        result.append(sorted(((round(float((rows - k - 0.5) * ALONG), 2), round(float(value[k]), 1)) for k in tops), key=lambda item: -item[1])[:4])
    return result


def worth(fit):
    """How much speaks for an arrow, as the logarithm of the odds: 0.62 is as much as four to one."""
    return (fit - 0.62) / 0.0687 + 1.386


def agreed(readings, length, low):
    """One list of arrows out of what several photos show: [(arrows, what is hidden)]. What two photos show is surer than what one shows, and what is missing on a photo that shows the place, is less sure."""
    middle = lambda mark: mark[1] + mark[3] / 2 if mark[0] == 0 else length - mark[1] - mark[3] / 2
    if len(readings) == 1:
        return readings[0][0]
    result, used = [], set()
    first, second = readings
    pairs = sorted((abs(middle(a) - middle(b)) + 2 * abs(a[2] - b[2]), i, k) for i, a in enumerate(first[0]) for k, b in enumerate(second[0]) if a[0] == b[0] and abs(middle(a) - middle(b)) < 1.5 and abs(a[2] - b[2]) < 0.6)
    partner = {}
    for _, i, k in pairs:
        if i not in partner and k not in used:
            partner[i] = k
            used.add(k)
    for i, a in enumerate(first[0]):
        if i in partner:
            b = second[0][partner[i]]
            better, other = (a, b) if a[5] >= b[5] else (b, a)
            if a[4] == b[4]:
                fit = min(max(0.62 + (0.7 * (worth(a[5]) + worth(b[5])) - 1.386) * 0.0687, better[5] + 0.02), 0.99)
                result.append((*better[:5], fit, max(a[6], b[6]) + 0.02, better[7]))
            elif better[4] and other[4]:
                result.append((*better[:6], min(better[6], 0.02 + better[5] - other[5]), better[7]))
            else:
                # An arrow on one, a piece of a broken line on the other.
                result.append((*better[:5], better[5] - 0.05, *better[6:]))
    for (marks, _), (_, hidden), own in ((first, second, partner), (second, first, used)):
        for i, mark in enumerate(marks):
            if i in own:
                continue
            row, column = int(middle(mark) / ALONG), int((mark[2] - low) / ACROSS)
            part = hidden[max(row - 10, 0):row + 11, max(column - 5, 0):column + 6]
            open_ = part.size and part.mean() < 0.3
            result.append((*mark[:5], mark[5] - (0.05 if open_ and mark[4] and mark[5] < 0.92 else 0), *mark[6:]))
    return result


def look(job):
    """(number, line, numbers of the street, lengths) -> what is painted there."""
    number, line, edge, lengths = job
    length = line.length
    s = np.arange(ALONG / 2, length, ALONG)
    low = edge['off'] - edge['half'] - 0.6
    steps = np.arange(low, edge['off'] + edge['half'] + 0.6, ACROSS) + ACROSS / 2
    if len(s) < 12 or len(steps) < 24:
        return number, None
    readings, photos = [], []
    for source in range(len(sharp.SOURCES)):
        light = strip(line, s, steps, source)
        if np.isnan(light).mean() > 0.1:
            continue
        light = np.nan_to_num(light, nan=0.0)
        usual = np.median(light[light > 60]) if (light > 60).any() else 0
        # Trees, their shadows and cars hide what is painted.
        hidden = ndimage.uniform_filter((light < 0.68 * usual).astype(np.float32), (9, 9)) > 0.25
        # Wheel tracks, joints and lines go on for longer than an arrow.
        z = np.clip(light - ndimage.median_filter(light, (61, 1), mode='nearest'), -30, 70).astype(np.float32)
        marks = []
        for way in (0, 1):
            if not edge['back' if way else 'fore']:
                continue
            view = z if way == 0 else z[::-1, ::-1]
            for foot, aside, size, mask, fit, better, bright in read(view, lengths):
                marks.append((way, foot, low + (aside if way == 0 else z.shape[1] * ACROSS - aside), size, mask, fit, better, bright))
        readings.append((marks, hidden))
        photos.append((light * (170 / max(usual, 60)), ~hidden))
    if not readings:
        return number, None
    marks = agreed(readings, length, low)
    # The same paint may look like an arrow to both directions.
    centre = [foot + size / 2 if way == 0 else length - foot - size / 2 for way, foot, _, size, *_ in marks]
    marks = [mark for k, mark in enumerate(marks) if not any(abs(centre[k] - centre[n]) < 4 and abs(mark[2] - other[2]) < 1.2 and (other[5], -n) > (mark[5], -k) for n, other in enumerate(marks))]
    # All photos together: where one is hidden, the other counts.
    count = sum(clear.astype(np.float32) for _, clear in photos)
    hidden = count == 0
    light = np.where(hidden, sum(light for light, _ in photos) / len(photos), sum(light * clear for light, clear in photos) / np.maximum(count, 1)).astype(np.float32)
    # What is brighter than what lies beside it within a good metre: lines.
    crisp = np.clip(light - ndimage.median_filter(light, (1, 17), mode='nearest'), -25, 45)
    crisp[hidden] = 0
    open_ = (~hidden).mean(axis=0)
    # The edge of a shadow is no line, and what is seen on a few metres counts little.
    profile = crisp.mean(axis=0) / np.maximum(open_, 0.35)
    mid, width, value, better, gain, arrows = settled(edge, marks, steps, profile)
    if edge['unsure'] and arrows:
        # Three lanes, and nobody wrote down which way the one in the middle goes. An arrow on it does.
        turned = dict(edge, fore=edge['back'], back=edge['fore'], mid=edge['mid'] + (edge['back'] - edge['fore']) * edge['lane'])
        other = settled(turned, marks, steps, profile)
        if other[2] > value + 3:
            edge, (mid, width, value, better, gain, arrows) = turned, other
    middle = np.abs(steps - edge['off']) < edge['half'] - 0.5
    if better < SURE or gain < 1.5 or not arrows and open_[middle].mean() < 0.3:
        mid, width = edge['mid'], edge['lane']
    views = []
    for way, lanes in ((0, edge['fore']), (1, edge['back'])):
        borders = [(mid + k * width, mid + (k + 1) * width) if way == 0 else (mid - (k + 1) * width, mid - k * width) for k in range(lanes)]
        turned = (light, hidden) if way == 0 else (light[::-1], hidden[::-1])
        # What can be seen of every lane, metre by metre as one drives.
        dark = [np.add.reduceat(turned[1][:, (steps > a + 0.5) & (steps < b - 0.5)].mean(axis=1), np.arange(0, len(s), 5)) / 5 for a, b in borders]
        views.append((np.array(dark, dtype=np.float16), bars(*turned, steps, borders) if lanes else []))
    return number, (marks, dict(mid=mid, lane=width, fore=edge['fore'], back=edge['back'], sure=better >= SURE, arrows=arrows), views)


FIELDS = ('fore', 'back', 'lane', 'mid', 'off', 'half', 'unsure', 'read', 'rank')


def search(edges, chosen):
    """Reads the photos of many streets: {number: (arrows, lanes, what can be seen of both directions)}."""
    if not STENCILS:
        stencils()
    jobs = [(number, edges[number]['line'], {name: edges[number].get(name) for name in FIELDS}, LENGTHS if edges[number]['rank'] >= 7 or edges[number]['speed'] > 60 else LENGTHS[:1]) for number in chosen]
    # What lies side by side needs the same photos.
    where = [shapely.get_coordinates(job[1])[0] for job in jobs]
    jobs = [jobs[k] for k in sorted(range(len(jobs)), key=lambda k: (where[k][0] // CELL, where[k][1] // CELL))]
    with Pool(4) as pool:
        return {number: seen for number, seen in pool.imap_unordered(look, jobs, chunksize=24) if seen is not None}


def on_the_ground(edges, seen):
    """Arrows as places, whatever street they were found on: rows of x, y, the way they point, their kind, how well they fit, and the level."""
    result = []
    for number, (marks, _, _) in seen.items():
        line, level = edges[number]['line'], edges[number]['level']
        for way, foot, aside, size, mask, fit, _, _ in marks:
            if mask and fit >= 0.72:
                s = foot + size / 2 if way == 0 else line.length - foot - size / 2
                points, normals = kerb.frame(line, np.array([min(max(s, 0), line.length)]))
                (x, y), (nx, ny), sign = points[0] + normals[0] * aside, normals[0], 1 if way == 0 else -1
                result.append((x, y, sign * ny, -sign * nx, mask, fit, level))
    return np.array(result, dtype=float).reshape(-1, 7)


def settle(edges, seen):
    """Moves the lanes of streets to where they are painted. What lies beside them, bicycles and parked cars, makes room or gets more of it. Returns the streets whose asphalt turned out to be wider."""
    moved, wider = [], []
    for number, (_, lanes, _) in seen.items():
        edge = edges[number]
        if edge['unsure'] and lanes['arrows']:
            edge['unsure'] = False
        if lanes['fore'] == edge['fore'] and lanes['mid'] == edge['mid'] and lanes['lane'] == edge['lane']:
            continue
        moved.append(max(abs((lanes['mid'] + k * lanes['lane']) - (edge['mid'] + k * edge['lane'])) for k in (-lanes['back'], lanes['fore'])))
        edge.update({name: lanes[name] for name in ('mid', 'lane', 'fore', 'back')})
        if len(edge['turns'][0]) not in (0, edge['fore']) or len(edge['turns'][1]) not in (0, edge['back']):
            edge['turns'] = ([], [])
        low, high = edge['off'] - edge['half'], edge['off'] + edge['half']
        beside = [edge['mid'] - edge['back'] * edge['lane'] - low, high - edge['mid'] - edge['fore'] * edge['lane']]
        for side in (0, 1):
            spare = beside[side] - edge['bikes'][side][0] - edge['bays'][side]
            if side == 1 and edge['shoulder']:
                edge['shoulder'] = min(edge['shoulder'], max(spare - 0.25, 0))
                spare -= edge['shoulder']
            if spare < 0 and edge['bays'][side]:
                # Parked cars stand on the pavement with two wheels before they stand in a lane.
                give = min(-spare, max(edge['bays'][side] - 1.2, 0))
                edge['bays'][side] -= give
                spare += give
            if spare < 0:
                # The lanes were seen, the end of the asphalt was not.
                low, high = (low + spare, high) if side == 0 else (low, high - spare)
                spare = 0
                wider.append(number)
            edge['strip'][side] = spare
        edge['off'], edge['half'], edge['width'] = (low + high) / 2, (high - low) / 2, high - low
    moved = np.array(moved)
    print('lanes read from the photo on', len(seen), 'streets, moved on', len(moved), 'by', np.percentile(moved, [50, 75, 90]).round(2), 'and wider on', len(set(wider)), flush=True)
    return sorted(set(wider))


# How arrows stand in front of a line where one stops: metres from the middle of the line to the first tip, and from foot to foot. In the photos of Munich the first is 5.3 (half of all lie between
# 5.1 and 5.5), the second 20.0 (19.8 to 20.2), just as the guidelines for markings want it.
FIRST, EVERY = 5.25, 20.0
# Arrows that fit so well count by themselves, others only where one is to be expected.
CLEAR = 0.84
LEFT, AHEAD, RIGHT = 1, 2, 4
# Which way the arrows of a lane point, from left to right.
SPAN = {1: (0, 0), 2: (1, 1), 4: (2, 2), 3: (0, 1), 6: (1, 2), 5: (0, 2)}


def follows(edges, nodes):
    """Where traffic goes on without having to stop and without losing a lane: (street, way) -> (street, way), with `way` 0 along the line."""
    result = {}
    for list_ in nodes.values():
        for index, end in list_:
            edge = edges[index]
            lanes = edge['fore'] if end else edge['back']
            if not lanes or edge['control'][end] not in (0, 3, 5):
                continue
            best = None
            for other, at in list_:
                arm = edges[other]
                room = arm['back'] if at else arm['fore']
                turn = abs(math.remainder(arm['heads'][at] - edge['heads'][end] - math.pi, math.tau))
                if (other, at) != (index, end) and room >= lanes and turn < 0.5 and abs(arm['rank'] - edge['rank']) <= 1 and arm['level'] >= 0 and (best is None or turn < best[0]):
                    best = turn, (other, at)
            if best:
                result[index, 1 - end] = best[1]
    return result


def ordered(votes):
    """The most likely arrows of several lanes side by side: whoever wants to turn left stands on the left of those who go straight on. `votes` holds for every lane how much speaks for each kind."""
    kinds = [*SPAN, 8, 16, 0]
    total, way = {kind: votes[0].get(kind, 0) for kind in kinds}, []
    for lane in votes[1:]:
        step, source = {}, {}
        for kind in kinds:
            options = {old: value - (0.8 if old in SPAN and kind in SPAN and SPAN[old][1] > SPAN[kind][0] else 0) for old, value in total.items()}
            source[kind] = max(options, key=options.get)
            step[kind] = options[source[kind]] + lane.get(kind, 0)
        way.append(source)
        total = step
    last = max(total, key=total.get)
    result = [last]
    for source in reversed(way):
        last = source[last]
        result.append(last)
    return result[::-1]


def waits_at(edge, end, bars, tips):
    """How far from the end of a street its drivers stop: where a bar lies across the lanes, best where it lies in front of the arrows as it should. None if nothing was seen."""
    ours = edge['stop'][end]
    fits = lambda at: max((1 - min(abs(math.remainder(tip - at - FIRST, EVERY)) / 1.2, 1) for tip in tips if tip > at + 3), default=0)
    best = (0.75, None)
    for at in {at for lane in bars for at, _ in lane}:
        near = [max((value, place) for place, value in lane if abs(place - at) < 0.9) for lane in bars if any(abs(place - at) < 0.9 for place, _ in lane)]
        score = sum(min(value, 45) for value, _ in near) / 45 / len(bars) + 0.9 * fits(at) - abs(at - ours) / 14
        if score > best[0]:
            best = score, sum(value * place for value, place in near) / sum(value for value, _ in near)
    if best[1] is None and tips:
        # Cars hide the line, but the arrows say where it is.
        at = ours + math.remainder(min(tips) - FIRST - ours, EVERY)
        return at if at > 1 and abs(at - ours) < 6 else None
    return best[1]


def place(edges, seen):
    """Decides which arrows lie on the lanes and where one stops. Seen ones lie where they are. Where trees, cars or shadows hide the road, the rules for markings fill the gap, and where the asphalt is
    to be seen and bare, it stays so, whatever the signs above it say."""
    nodes = defaultdict(list)
    for index, edge in enumerate(edges):
        edge['arrows'] = []
        nodes[edge['a']].append((index, 0))
        nodes[edge['b']].append((index, 1))
    down = follows(edges, nodes)
    # What leads to the same stop belongs together, whatever a side street or a driveway cuts it into.
    groups = defaultdict(list)
    for index, edge in enumerate(edges):
        for way, lanes in ((0, edge['fore']), (1, edge['back'])):
            if not lanes or not (index in seen or any(edge['turns'][way])):
                continue
            at, away, names = (index, way), 0.0, list(range(lanes))
            while at in down and away < 160:
                on = down[at]
                own, their = edges[at[0]], edges[on[0]]
                spot = lambda edge, way, n: (edge['mid'] if way == 0 else -edge['mid']) + (n + 0.5) * edge['lane']
                count = their['fore'] if on[1] == 0 else their['back']
                names = [None if n is None else min(range(count), key=lambda m: abs(spot(their, on[1], m) - spot(own, at[1], n))) for n in names]
                away += their['line'].length
                at = on
                if own is their:
                    break
            groups[at].append(((index, way), away, names))
    tally = defaultdict(int)
    for (last, way), members in groups.items():
        decide(edges, seen, nodes, last, way, members, tally)
    print('arrows', dict(tally), flush=True)


def decide(edges, seen, nodes, last, way, members, tally):
    """The arrows of all lanes that lead to the same stop. `members` are the streets on the way there with their distance and the lane at the stop that each of theirs becomes."""
    edge, end = edges[last], 1 - way
    count = edge['fore'] if way == 0 else edge['back']
    control = edge['control'][end]
    rows = []
    for (index, on), away, names in members:
        if index not in seen:
            continue
        own, length = edges[index], edges[index]['line'].length
        mid = own['mid'] if on == 0 else -own['mid']
        for its, foot, aside, size, mask, fit, better, _ in seen[index][0]:
            at = ((aside if on == 0 else -aside) - mid) / own['lane'] - 0.5
            lane = round(at)
            if its == on and mask and 0 <= lane < len(names) and abs(at - lane) * own['lane'] < 0.6:
                rows.append(dict(index=index, way=on, foot=foot, lane=lane, name=names[lane], size=size, mask=mask, fit=fit, better=better, tip=away + length - foot - size))
    sure = [row for row in rows if row['fit'] >= CLEAR]
    bars = seen[last][2][way][1] if last in seen else []
    stop = None
    if control in (1, 4) and any(bars):
        stop = waits_at(edge, end, bars, [row['tip'] for row in sure if row['tip'] < 60])
    if stop is not None:
        tally['lines read'] += 1
        edge['stop'][end] = min(max(stop, 0.5), edge['line'].length * 0.9)
    line = edge['stop'][end] if control in (1, 2, 4) else edge['clear'][end]
    # What fits less well counts beside others, or where the rules want an arrow.
    kept = list(sure)
    for row in rows:
        if row['fit'] < CLEAR:
            beside = any(abs(other['tip'] - row['tip']) < 1.3 and other['name'] != row['name'] for other in sure)
            behind = any(other['name'] == row['name'] and abs(other['tip'] - row['tip']) > 5 and abs(math.remainder(other['tip'] - row['tip'], EVERY)) < 0.9 for other in sure)
            regular = stop is not None and 3 < row['tip'] - line < 50 and abs(math.remainder(row['tip'] - line - FIRST, EVERY)) < 0.8
            if row['fit'] >= {0: 9, 1: 0.7, 2: 0.66, 3: 0.62}[beside + behind + regular]:
                kept.append(row)
    tags = edge['turns'][way]
    # What the map knows of motorways hangs above them, and a lane for all directions needs no arrow.
    told = [0 if mask == 7 else 8 if mask & 8 else 16 if mask & 16 else mask for mask in tags] if tags and edge['rank'] < 9 else [0] * count
    if not kept and control != 1:
        # Without lights two of three such streets have no arrows, even if the map knows which lane leads where.
        return
    votes = [defaultdict(float) for _ in range(count)]
    for lane, mask in enumerate(told):
        if mask:
            votes[lane][mask] += 0.25
    for row in kept:
        if row['name'] is not None:
            votes[row['name']][row['mask']] += ((row['fit'] - 0.5) / 0.4) ** 2 * (0.4 + 0.6 * min(row['better'] / 0.06, 1))

    def hidden(index, on, lane, foot, size):
        """How much of a place is hidden, from 0 to 1."""
        if index not in seen or index == last and way != on:
            return 1.0
        dark = seen[index][2][on][0][lane][max(int(foot), 0):math.ceil(foot + size)]
        return float(np.nan_to_num(dark.astype(float), nan=1.0).mean()) if len(dark) else 1.0

    found = [{row['name'] for row in kept}.__contains__(lane) for lane in range(count)]
    # Where the rules want arrows: in front of the line, and so far back as others were seen, at least two rows.
    size = 7.5 if any(row['size'] > 5 for row in kept) else 5.0
    far = max((row['tip'] - line for row in kept), default=0)
    regular = [line + FIRST + EVERY * k for k in range(8) if k < 2 or FIRST + EVERY * k < far + 3]
    if kept:
        # They keep to the rows that were seen.
        off = float(np.median([math.remainder(row['tip'] - regular[0], EVERY) for row in kept]))
        regular = [tip + off for tip in regular if tip + off > line + 1]
    places = [[] for _ in range(count)]
    for tip in regular:
        for (index, on), away, names in members:
            length = edges[index]['line'].length
            foot = away + length - tip - size
            if 0 <= foot and foot + size <= length:
                for lane, name in enumerate(names):
                    if name is not None:
                        places[name].append((index, on, lane, foot, hidden(index, on, lane, foot, size)))
    bare = [bool(options) and any(dark < 0.3 for *_, dark in options) for options in places]
    if not kept:
        # Nothing was seen. Where something should be to be seen, there is nothing.
        spare = exits(edges, nodes, last, end, votes)
        if sum(bare) * 2 >= count or not any(mask not in (0, AHEAD) for mask in told) and not (count > 1 and spare):
            tally['bare'] += 1
            return
        tally['by the rules alone'] += 1
    else:
        exits(edges, nodes, last, end, votes)
    masks = ordered(votes)
    painted = [mask if mask and (found[lane] or not bare[lane]) else 0 for lane, mask in enumerate(masks)]
    taken = []
    for row in kept:
        name = row['name']
        mask = row['mask'] if name is None or row['fit'] >= 0.9 and row['better'] >= 0.05 else masks[name] or row['mask']
        tally['seen'] += 1
        tally['corrected by others'] += mask != row['mask']
        if name is not None and told[name]:
            tally['as the map says' if mask == told[name] else 'not as the map says'] += 1
        edges[row['index']]['arrows'].append((row['way'], row['foot'], row['lane'], mask, row['size']))
        taken.append((row['name'], row['tip']))
    for name, options in enumerate(places):
        for index, on, lane, foot, dark in options:
            tip = next(away for (member, side), away, _ in members if (member, side) == (index, on)) + edges[index]['line'].length - foot - size
            if painted[name] and dark >= 0.3 and not any(other == name and abs(tip - there) < 9 for other, there in taken):
                tally['hidden, by the rules'] += 1
                edges[index]['arrows'].append((on, foot, lane, painted[name], size))
                taken.append((name, tip))
    # Whoever drives there goes by the arrows, and on a lane without one straight on.
    drive = [mask or (tags[lane] if tags else 0) or AHEAD for lane, mask in enumerate(painted)]
    for (index, on), _, names in members:
        if all(name is not None for name in names):
            edges[index]['turns'] = tuple([drive[name] for name in names] if side == on else list(old) for side, old in enumerate(edges[index]['turns']))


def exits(edges, nodes, last, end, votes):
    """Speaks for the arrows of lanes of which nobody knows any: by the streets that lead away from the junction. Returns how many lanes are there only for those who turn."""
    edge = edges[last]
    list_ = nodes[edge['b'] if end else edge['a']]
    turns = {}
    for other, at in list_:
        arm = edges[other]
        if (other, at) == (last, end) or arm['rank'] < 1 or not (arm['back'] if at else arm['fore']):
            continue
        turn = math.remainder(arm['heads'][at] - edge['heads'][end] - math.pi, math.tau)
        kind = AHEAD if abs(turn) < 0.6 else LEFT if turn < 0 else RIGHT
        if abs(turn) < 2.6:
            turns[kind] = max(turns.get(kind, 0), arm['back'] if at else arm['fore'])
    count = len(votes)
    known = [max(lane, key=lane.get) if lane else 0 for lane in votes]
    # Lanes that find no lane beyond the junction are there for those who turn.
    spare = max(count - turns.get(AHEAD, 0), 0)
    for lane in range(count):
        if known[lane]:
            continue
        left = LEFT in turns and not any(mask & LEFT for mask in known) and lane == 0
        right = RIGHT in turns and not any(mask & RIGHT for mask in known) and lane == count - 1
        mask = AHEAD if AHEAD in turns else 0
        if left:
            mask = LEFT if spare or not mask else mask | LEFT if edge['oneway'] and count > 1 else mask
        elif right:
            mask = RIGHT if spare > (LEFT in turns) or not mask else mask | RIGHT
        votes[lane][mask or AHEAD] += 0.12
    return spare


def main():
    """Looks for the arrows of a finished network and writes <cache>/arrows.pickle: the next run of network.py lays the lanes below them."""
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        edges = pickle.load(file)['edges']
    found = on_the_ground(edges, search(edges, [index for index, edge in enumerate(edges) if matters(edge) and edge['line'].length > 3]))
    with open(os.path.join(CACHE, 'arrows.pickle'), 'wb') as file:
        pickle.dump(found, file)
    print(len(found), 'arrows')


if __name__ == '__main__':
    main()
