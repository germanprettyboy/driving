"""White lines found by their rhythm. Paint wears off: the strokes of an old line are hardly brighter than the asphalt, and by itself none of them can be told from a stain. But a broken line repeats itself every
6, 9, 12 or 18 m for as long as the road goes on. So the photo is laid along the road and added up in that rhythm: a line grows with every stroke, stains do not, and neither do arrows or white cars, because
no single stroke counts for more than three times the noise.

`view` lays the photos along a road, `lines` says how much speaks for a broken or a solid line at every distance from it (for lanes.py), `told` reads one line from end to end: which pattern it has where, and
where each stroke begins (for rows.py)."""
import math
import os

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
from scipy import ndimage

import arrows
import kerb
import sharp

# Metres from sample to sample along and across a road.
ALONG, ACROSS = 0.25, 0.1
# Names of patterns with the lengths of their strokes and gaps in metres, as the guidelines want them (RMS) and as the photos of both cities show them: lines between lanes in towns, on country roads and on
# motorways, warning lines in towns and on country roads, the broad lines beside lanes that turn off, on motorways and elsewhere, the narrow ones in front of junctions, lanes for bicycles that cars may use (four of
# five have the strokes of the guidelines, some have longer ones), and where people or bicycles cross.
PATTERNS = {'lane': (3, 6), 'rural_lane': (4, 8), 'motorway_lane': (6, 12), 'warn': (3, 1.5), 'rural_warn': (4, 2), 'motorway_block': (6, 6), 'block_line': (3, 3), 'junction_line': (3, 3), 'cycle_line': (1, 1),
            'cycle_long': (1.25, 1.25), 'guide': (1.5, 1.5)}
# What lines between lanes may be on each sort of road, and what speaks against it. Counted on the photos: patterns that are not here are rarer than one in a hundred.
TOWN = {'lane': 0, 'junction_line': 1, 'warn': 2, 'rural_warn': 3, 'rural_lane': 4}
COUNTRY = {'rural_lane': 0, 'rural_warn': 1, 'junction_line': 2, 'lane': 2, 'warn': 6}
TRUNK = {'rural_lane': 0, 'motorway_lane': 0, 'lane': 1, 'block_line': 1, 'motorway_block': 3, 'rural_warn': 4}
MOTORWAY = {'motorway_lane': 0, 'motorway_block': 2, 'block_line': 6}


def expected(edge):
    """The patterns that lines between the lanes of a street may have."""
    return MOTORWAY if edge['rank'] >= 8 else TRUNK if edge['rank'] == 7 else TOWN if edge['town'] else COUNTRY


# So many samples to both sides of a line lies the asphalt that it is compared with.
BESIDE = 5
# How much a single stroke may count, in units of its noise, and how many strokes in a row are added up.
LEAST, MOST = -1.5, 3.0
# Where every single stroke counts for no more than this, only what most of them have adds up.
EACH = 1.2
# How much paint in the gaps counts against a broken line: one without gaps is worn off here and there as well.
GAPS = 1.7
# Samples along a road hang together over about so many metres.
GRAIN = 0.55


def spread(value, good, rows=200):
    """The usual size of what is only noise, row by row."""
    count = max(round(len(value) / rows), 1)
    edges = np.linspace(0, len(value), count + 1).astype(int)
    sizes = []
    for low, high in zip(edges, edges[1:]):
        part = value[low:high][good[low:high]]
        sizes.append(1.48 * np.median(np.abs(part - np.median(part))) if len(part) > 200 else np.nan)
    sizes = np.array(sizes)
    if np.isnan(sizes).all():
        return np.full(len(value), 6.0)
    sizes = np.where(np.isnan(sizes), np.nanmedian(sizes), sizes)
    return np.maximum(np.interp(np.arange(len(value)), (edges[:-1] + edges[1:]) / 2, sizes), 1.5)


def view(line, steps, course=None):
    """The photos along a line: how much brighter every place is than what lies to both sides of it, in units of the noise, once compared with both sides and once with the brighter one, and which places are open
    to view. Rows run along the line, columns lie `steps` metres to its right, or beside a `course` of offsets."""
    count = max(round(line.length / ALONG), 1)
    s = (np.arange(count) + 0.5) * line.length / count
    points, normals = kerb.frame(line, s)
    if course is not None:
        points = points + normals * course(s)[:, None]
    both, least, weight = (np.zeros((count, len(steps)), dtype=np.float32) for _ in range(3))
    for source in range(len(sharp.SOURCES)):
        light, *yellow = arrows.beside(points, normals, steps, lambda cell: sharp.light_and_yellow(cell, source))
        there = np.isfinite(light)
        light = np.where(there, light, 0)
        lit = light > 60
        if there.mean() < 0.2 or lit.sum() < 200:
            continue
        # Yellow lines lie beside building sites and are gone a few weeks later.
        light -= np.clip(3 * (np.where(there, yellow[0], 0) - np.median(yellow[0][lit]) - 6), 0, 90) * lit
        light *= 170 / np.median(light[lit])
        core = ndimage.uniform_filter1d(light, 3, axis=1, mode='nearest')
        column = np.arange(len(steps))
        left, right = core[:, np.maximum(column - BESIDE, 0)], core[:, np.minimum(column + BESIDE, len(steps) - 1)]
        # Trees, their shade and dark cars hide the asphalt.
        good = there & (ndimage.uniform_filter((light < 115).astype(np.float32), (7, 9)) < 0.25)
        value = core - (left + right) / 2
        size = good / spread(value, good)[:, None] ** 2
        both += value * size
        least += (core - np.maximum(left, right)) * size
        weight += size
    size = np.sqrt(np.maximum(weight, 1e-9))
    return s, both / size, least / size, weight > 0


def strokes(value, dash, gap, against=1.0):
    """For every place where a stroke may begin how much brighter it is than half a gap on both sides. Where the gaps count more than once `against` it, only what has real gaps is left."""
    d, g = round(dash / ALONG), max(round(gap / ALONG / 2), 1)
    rows = len(value)
    total = np.concatenate((np.zeros((1, value.shape[1])), np.cumsum(value, axis=0, dtype=np.float64)))
    at = lambda k: total[np.clip(k, 0, rows)]
    k = np.arange(rows)
    return (at(k + d) - at(k)) / d - against * (at(k) - at(k - g) + at(k + d + g) - at(k + d)) / (2 * g)


def added(value, period, count, slope=0.0):
    """What comes back again and again: every place together with those that lie whole periods before and behind it, `count` in all. A line may run askew to the road, by `slope` metres per metre. The strokes of a
    line are all there, more or less. Of what only a few of them have, such as arrows, little is left."""
    step, (rows, columns) = round(period / ALONG), value.shape
    # The brightest place still counts a little more than those beside it.
    value, each = np.clip(value, LEAST, MOST) + 0.08 * np.clip(value - MOST, 0, 12), np.clip(value, -EACH, EACH)
    total, steady, number = np.zeros_like(value), np.zeros_like(value), np.zeros((rows, columns), dtype=np.float32)
    for k in range(-(count // 2), count // 2 + 1):
        low, high = max(-k * step, 0), min(rows - k * step, rows)
        aside = round(k * period * slope / ACROSS)
        left, right = max(-aside, 0), min(columns - aside, columns)
        if high > low and right > left:
            there = slice(low + k * step, high + k * step), slice(left + aside, right + aside)
            total[low:high, left:right] += value[there]
            steady[low:high, left:right] += each[there]
            number[low:high, left:right] += 1
    size = np.sqrt(np.maximum(number, 1))
    return total / size * np.clip((steady / size - 0.6) / 1.2, 0.1, 1)


def lines(both, least, names, at, reach=24.0, slopes=(0.0,)):
    """How much speaks for a line at the places `at` along a road, for every column: for a broken one of any of the patterns, and for a solid one. Beyond 4 it is hardly chance."""
    row = np.clip((np.asarray(at) / ALONG).astype(int), 0, len(both) - 1)
    broken = np.full((len(row), both.shape[1]), -9.0)
    # Right beside a stroke the asphalt looks darker than it is, and the gaps would shine as a line of their own.
    bright = np.maximum(both, 0)
    for name in names:
        dash, gap = PATTERNS[name]
        period = dash + gap
        noise = max(1.48 * float(np.median(np.abs(strokes(both, dash, gap)))), 0.05)
        shine = strokes(bright, dash, gap, GAPS).astype(np.float32) / noise
        half = round(period / ALONG / 2)
        for slope in slopes:
            # Painters are not that exact: after a dozen short strokes they are out of step.
            whole = added(shine, period, min(max(2 * round(reach / period) + 1, 5), 13), slope)
            for k, middle in enumerate(row):
                broken[k] = np.maximum(broken[k], whole[max(middle - half, 0):middle + half + 1].max(axis=0))
    block = round(2 / ALONG)
    solid = np.clip(ndimage.uniform_filter1d(least, block, axis=0) * np.sqrt(block * ALONG / GRAIN), LEAST, MOST)
    solid = ndimage.uniform_filter1d(solid, round(reach / ALONG), axis=0) * np.sqrt(reach / 2)
    return broken, solid[row]


def lying(broken, solid, away, every, against=0.0, stiff=5.0, pull=0.8):
    """The course of a line through all places where `lines` looked, `every` metres apart: the offset at each of them. It may leave the place that the rules want only for good reasons, and bends hardly. `against`
    is what else speaks against an offset."""
    value = np.maximum(np.clip(broken, 0, None), 0.6 * np.clip(solid, 0, None)) - pull * np.abs(away) - against
    cost = stiff * np.abs(away[:, None] - away[None]) * 10 / every
    best, back = [value[0]], []
    for row in value[1:]:
        way = best[-1][None] - cost
        back.append(way.argmax(axis=1))
        best.append(way.max(axis=1) + row)
    k = int(best[-1].argmax())
    course = [k]
    for row in back[::-1]:
        k = int(row[k])
        course.append(k)
    return away[course[::-1]]


# What it costs if a line changes its pattern, and if a stroke comes a sample too early or too late.
CHANGE, DRIFT = 10.0, 2.5
# No sample says more than this for or against paint, so that no single stroke can change a pattern.
SAID = 0.7


class Paint:
    """Everything that a line may be from sample to sample: some place within the rhythm of a pattern, inside of a line without gaps, or bare asphalt."""

    def __init__(self, costs, solid, bare):
        """What speaks against each pattern and against a solid line, and what it costs to come to bare asphalt."""
        self.names, self.first, self.paint, before, enter = [], [], [], [], []
        for name, cost in costs.items():
            dash, gap = (round(size / ALONG) for size in PATTERNS[name])
            first, cells = len(self.names), dash + gap
            self.first.append(first)
            self.names += [name] * cells
            self.paint += [k < dash for k in range(cells)]
            before += [first + (k - 1) % cells for k in range(cells)]
            # A pattern begins with a stroke or with the gap behind one.
            enter += [CHANGE + cost if k in (0, dash) else math.inf for k in range(cells)]
        for name, cost in (('solid', solid), (None, bare)):
            before.append(len(self.names))
            self.names.append(name)
            self.paint.append(name is not None)
            enter.append(CHANGE + cost if name else cost)
        self.before, self.enter, self.paint = np.array(before), np.array(enter), np.array(self.paint)
        self.twice = self.before[self.before]
        self.usual = np.array([cost for name, cost in costs.items() for _ in range(sum(round(size / ALONG) for size in PATTERNS[name]))] + [solid, bare])


def told(speaks, model, bonus=None):
    """The best explanation of a line. `speaks` says for each sample how much speaks for paint there, `bonus` how much for a solid line. Returns the state of every sample and how much speaks for all of it."""
    value = np.where(np.array([name is None for name in model.names]), 0.0, -model.usual)
    count = len(model.names)
    solid = count - 2
    came = np.empty((len(speaks), count), dtype=np.uint8)
    jump = np.empty(len(speaks), dtype=np.int32)
    before, twice, enter, paint = model.before, model.twice, model.enter, model.paint
    for k, light in enumerate(speaks):
        if k:
            straight = value[before]
            late, early = value - DRIFT, value[twice] - DRIFT
            top = int(value.argmax())
            jump[k] = top
            new = value[top] - enter
            options = np.stack((straight, late, early, new))
            came[k] = options.argmax(axis=0)
            value = options.max(axis=0)
        value = value + light * paint
        if bonus is not None:
            value[solid] += bonus[k]
    state = int(value.argmax())
    total = float(value[state])
    states = np.empty(len(speaks), dtype=np.int32)
    for k in range(len(speaks) - 1, -1, -1):
        states[k] = state
        if k:
            how = came[k, state]
            state = before[state] if how == 0 else state if how == 1 else twice[state] if how == 2 else jump[k]
    return states, total


def speaking(value, good):
    """How much speaks for paint at every sample along a line, from how bright it is there. Worn paint is only as bright as the brightest parts of the line around it."""
    soft = ndimage.uniform_filter1d(value, round(2 / ALONG), mode='nearest')
    size = min(round(60 / ALONG), 2 * (len(value) // 2) + 1)
    bright = np.clip(ndimage.percentile_filter(soft, 82, size=size, mode='nearest'), 1.0, 8.0)
    return np.where(good, np.clip((bright * value - bright ** 2 / 2) * ALONG / GRAIN, -SAID, SAID), 0.0)
