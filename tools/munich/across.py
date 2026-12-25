"""What is painted across a street: the broken lines between which people cross where there are lights, and the thick ones in front of them where drivers wait.

The map knows to a few metres where people cross. Around that place the photos are laid out along the street and freed of whatever runs along it. Then every place is summed up from kerb to kerb, at many slants:
a line across the street adds up, however faint its strokes are, while manholes, patches and cars do not. Two lines side by side make a crossing. Where trees or cars hide it, the rules paint it where the map
has it. No line along the street runs through a crossing, they end where drivers wait in front of it."""
import math
import os
import pickle
import time
from collections import Counter
from multiprocessing import Pool

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
from scipy import ndimage

import arrows
import sharp
import streets
from area import CACHE

# Places along the street and across it, metres, and the slants of a line across it, metres along per metre across.
AHEAD, ASIDE, SLANTS = np.arange(-120, 121) * 0.1, 0.2, np.linspace(-0.6, 0.6, 49)
# How far from where the map has it a crossing may be, how wide it is, and how wide by the rules.
AWAY, WIDE, USUAL = 5.5, (2.3, 9.0), 4.0
# The thick line lies so far in front of a crossing, from middle to middle, and usually there.
BEFORE, REST = (0.7, 4.5), 1.25
# How far two lines have to stand out from the noise together, the weaker one of them, and a thick one.
PAIR, LEAST, THICK = 10.5, 3.4, 5.0
# Nobody waits in front of a crossing that lies so close behind a junction.
NEAR = 15.0
W = {}


def patch(edge, s):
    """Places on a street around one of its places: a table of points along it, the way to the right, and how far to the right of the middle of the asphalt its columns lie."""
    (x, y), angle = streets.spot(edge['line'], s, edge['off'])
    forward = np.array((math.cos(angle), math.sin(angle)))
    columns = np.arange(-edge['half'] + 0.5, edge['half'] - 0.49, ASIDE)
    return np.array((x, y)) + AHEAD[:, None] * forward, np.tile((-forward[1], forward[0]), (len(AHEAD), 1)), columns


def sheared(value, columns):
    """The mean from kerb to kerb for every slant and every place, which counts in the middle of the columns."""
    middle, found = (columns[0] + columns[-1]) / 2, np.zeros((len(SLANTS), len(AHEAD)), dtype=np.float32)
    shift = (SLANTS[:, None] * (columns - middle)[None]) / 0.1
    low = np.floor(shift).astype(int)
    part = (shift - low).astype(np.float32)
    at = np.arange(len(AHEAD))
    for k in range(len(columns)):
        one = value[np.clip(at[None] + low[:, k, None], 0, len(AHEAD) - 1), k]
        other = value[np.clip(at[None] + low[:, k, None] + 1, 0, len(AHEAD) - 1), k]
        found += one * (1 - part[:, k, None]) + other * part[:, k, None]
    return found / len(columns)


def ridges(light, wide):
    """How much brighter every place is than what lies before and behind it, for lines so many samples wide."""
    core = ndimage.uniform_filter1d(light, wide, axis=0, mode='nearest')
    side = ndimage.uniform_filter1d(light, 3, axis=0, mode='nearest')
    away = 3 + wide // 2
    before, behind = np.concatenate((side[:1].repeat(away, 0), side[:-away])), np.concatenate((side[away:], side[-1:].repeat(away, 0)))
    return np.clip(core - np.maximum(before, behind), -0.08, 0.12)


def noise(found):
    """The same in units of its noise."""
    middle = np.median(found)
    return (found - middle) / max(1.4826 * np.median(np.abs(found - middle)), 1e-4)


class Place:
    """The surroundings of a crossing on the photos."""

    def __init__(self, edge, s):
        points, normals, self.columns = patch(edge, s)
        self.right, self.forward = normals[0], np.array((normals[0][1], -normals[0][0]))
        self.origin = points[len(AHEAD) // 2]
        thin, thick, open_ = [], [], []
        for source in range(len(sharp.SOURCES)):
            light = arrows.beside(points, normals, self.columns, lambda cell: sharp.light_and_yellow(cell, source))[0]
            there = np.isfinite(light)
            if there.mean() < 0.6:
                continue
            light = np.where(there, light, np.nanmedian(light))
            usual = ndimage.median_filter(light, size=(35, 1), mode='nearest')
            clear = np.clip((light - usual) / np.maximum(usual, 40), -0.25, 0.35)
            thin.append(ridges(clear, 3))
            thick.append(ridges(clear, 5))
            # Dark cars, trees and their shade hide what is painted, bright roofs of vans as well.
            open_.append((light > 0.62 * np.percentile(light, 70)) & (light < 1.5 * np.median(light)))
        self.good = bool(thin)
        if not self.good:
            return
        thin, thick = sum(thin) / len(thin), sum(thick) / len(thick)
        self.open = np.mean(open_, axis=0)
        self.lines = noise(sheared(thin, self.columns))
        # Those who drive along the line of the street keep to its right.
        middle = edge['mid'] - edge['off']
        self.halves = []
        for way, lanes in ((0, edge['fore']), (1, edge['back'])):
            own = self.columns > middle if way == 0 else self.columns < middle
            if not edge['back'] or not edge['fore']:
                own = np.ones(len(self.columns), dtype=bool)
            self.halves.append(noise(sheared(thick[:, own], self.columns[own])) if lanes and own.sum() > 8 else None)
            self.halves[-1] = (self.halves[-1], self.columns[own]) if self.halves[-1] is not None else None

    def pair(self, ways):
        """The two lines of a crossing with the thick ones in front of them, for drivers who come along the street or against it: (worth, both, least, slant, first, second, {way: thick line}), or nothing."""
        value, found = np.minimum(self.lines, 9), []
        for gap in range(round(WIDE[0] / 0.1), round(WIDE[1] / 0.1) + 1):
            both, least = value[:, :-gap] + value[:, gap:], np.minimum(value[:, :-gap], value[:, gap:])
            middle = (AHEAD[:-gap] + AHEAD[gap:]) / 2
            worth = both + 0.6 * np.minimum(least, 5) - 0.35 * np.maximum(np.abs(middle) - 1, 0) ** 1.4 - 0.9 * abs(gap * 0.1 - USUAL) ** 1.2 - 3.0 * np.abs(SLANTS)[:, None]
            worth[:, np.abs(middle) > AWAY] = -99
            for k in np.argpartition(worth.ravel(), -4)[-4:]:
                i, j = np.unravel_index(int(k), worth.shape)
                found.append((float(worth[i, j]), float(both[i, j]), float(least[i, j]), float(SLANTS[i]), float(AHEAD[j]), float(AHEAD[j + gap])))
        best = None
        # A thick line shines more than those behind it: together they tell which is which.
        for worth, both, least, slant, first, second in sorted(found, reverse=True)[:60]:
            stops = {way: stop for way in ways if (stop := self.stop(way, first if way == 0 else second, slant))}
            worth += sum(0.8 * min(max(stop[0] - THICK + 1, 0), 6) for stop in stops.values())
            if best is None or worth > best[0]:
                best = worth, both, least, slant, first, second, stops
        return best

    def stop(self, way, line, slant):
        """The thick line in front of a crossing whose near line is known: (how much speaks for it, slant, place in the middle of its columns, columns), or nothing."""
        if self.halves[way] is None:
            return None
        value, columns = self.halves[way]
        at = line + slant * ((columns[0] + columns[-1]) / 2 - (self.columns[0] + self.columns[-1]) / 2)
        ahead = (at - AHEAD) if way == 0 else (AHEAD - at)
        worth = value - 2.0 * np.abs(SLANTS - slant * 0.5)[:, None] - 0.8 * np.abs(ahead - REST)[None]
        worth[:, (ahead < BEFORE[0]) | (ahead > BEFORE[1])] = -99
        k = np.unravel_index(int(worth.argmax()), worth.shape)
        return float(value[k]), float(SLANTS[k[0]]), float(AHEAD[k[1]]), columns

    def across(self, slant, at, columns=None, beyond=0.3):
        """A line across the street as two points."""
        columns = self.columns if columns is None else columns
        middle, ends = (columns[0] + columns[-1]) / 2, np.array((columns[0] - beyond, columns[-1] + beyond))
        s = at + slant * (ends - middle)
        return self.origin + s[:, None] * self.forward + ends[:, None] * self.right


def wants(edge, crossing):
    """Whether the rules want two broken lines where people cross here."""
    _, sort, paint, _, signals = crossing
    if 'zebra' in paint or sort == 'zebra' or paint == 'no':
        return False
    return sort == 'traffic_signals' or signals == 'yes' or 'dashes' in paint or paint in ('lines', 'dots') or paint == 'yes' and sort not in ('uncontrolled', 'marked')


def before(net, index, s, way):
    """How far behind a place on a street the last junction lies for those who drive that way, as far as anybody cares."""
    edges, arms = net['edges'], net['arms']
    edge = edges[index]
    at, end = s if way == 0 else edge['line'].length - s, 0 if way == 0 else 1
    for _ in range(6):
        node = edges[index]['b' if end else 'a']
        others = [(other, k) for other, k in arms[node] if other != index and edges[other]['rank'] >= 1 and edges[other]['level'] == edge['level']]
        if at > NEAR or len(others) != 1:
            return at
        index, k = others[0]
        at, end = at + edges[index]['line'].length, 1 - k
    return at


def look(place):
    """What the photos show around one crossing: (number of its street, metres, what they say, lines, thick lines, how sure)."""
    index, s = place
    edge = W['net']['edges'][index]
    here = Place(edge, s)
    if not here.good:
        return index, s, None, [], [], 0.0
    ways = [way for way, lanes in ((0, edge['fore']), (1, edge['back'])) if lanes and before(W['net'], index, s, way) > NEAR]
    worth, both, least, slant, first, second, stops = here.pair(ways)
    if both > PAIR and least > LEAST or both > PAIR - 2 and least > LEAST - 1 and any(stop[0] > 1.6 * THICK for stop in stops.values()):
        what = 'seen'
    else:
        near = np.abs(AHEAD) < 4
        what = 'bare' if here.open[near].mean() > 0.72 else None
        slant, first, second, stops = 0.0, -USUAL / 2, USUAL / 2, {way: (0.0, 0.0, 0.0, here.halves[way][1]) for way in ways if here.halves[way] is not None}
    lines = [here.across(slant, at) for at in (first, second)]
    thick = []
    for way, (much, lean, at, columns) in stops.items():
        if much < THICK:
            near, middle = first if way == 0 else second, (columns[0] + columns[-1]) / 2 - (here.columns[0] + here.columns[-1]) / 2
            lean, at = slant, near + slant * middle + (-REST if way == 0 else REST)
        thick.append((way, here.across(lean, at, columns, 0.25), s + at))
    return index, s, what, lines, thick, worth


def prepare(net):
    W['net'] = net


def read(net, verdicts):
    """
    All places where the rules want two broken lines across a street, as painted: {(street, metres): (what the photos say, [lines], [(way, thick line, metres along the street)])}. `net` as rows.net() gives it,
    `verdicts` is what marking.py made of the same places: the asphalt is only bare if it was there, too, as crowns of trees are as bright as a street. Places that lie on the same crossing are told once, the
    others have no lines, and none are told for bare asphalt, except at traffic lights: there the rules want them in any case.
    """
    edges = net['edges']
    lights = {(index, round(float(s), 1)) for index, edge in enumerate(edges) for s, sort, _, _, signals in edge['crossings'] if sort == 'traffic_signals' or signals == 'yes'}
    places = [(index, float(crossing[0])) for index, edge in enumerate(edges) if edge['level'] == 0 and not edge['tunnel'] and edge['rank'] >= 1 for crossing in edge['crossings'] if wants(edge, crossing)]
    places.sort(key=lambda place: tuple(np.floor(shapely.get_coordinates(edges[place[0]]['line'])[0] / 400).tolist()))
    W['net'] = net
    with Pool(int(os.environ.get('WORKERS', 4))) as pool:
        found = pool.map(look, places, chunksize=24)
    found = [(index, s, None if what == 'bare' and verdicts.get((index, round(s, 1))) != 'bare' else what, *rest) for index, s, what, *rest in found]
    # What is seen best goes first, and what nobody can see gives way to it: next to a crossing on foot often lies one for bicycles.
    found.sort(key=lambda item: ({'seen': 0, None: 1, 'bare': 2}[item[2]], -item[5]))
    result, taken = {}, []
    for index, s, what, lines, thick, _ in found:
        key = index, round(s, 1)
        if not lines or what == 'bare' and key not in lights:
            result[key] = what, [], []
            continue
        middle, way = np.mean(lines, axis=(0, 1)), lines[0][1] - lines[0][0]
        half = math.dist(np.mean(lines[0], axis=0), np.mean(lines[1], axis=0)) / 2
        if any(math.dist(middle, at) < max(half, reach) + (1.0 if what == 'seen' else 8.0) and abs(way @ run) > 0.8 * np.hypot(*way) * np.hypot(*run) for at, run, reach in taken):
            result[key] = 'seen', [], []
            continue
        taken.append((middle, way, half))
        result[key] = None if what == 'bare' else what, lines, thick
    return result


def ground(lines, thick):
    """The ground that belongs to a crossing, up to where drivers wait: nothing is painted along the street there."""
    points = [np.asarray(line) for line in lines] + [np.asarray(line) for _, line, _ in thick]
    return shapely.convex_hull(shapely.MultiPoint(np.concatenate(points))).buffer(0.12, cap_style='flat', join_style='mitre')


def main():
    import rows
    started = time.time()
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        network = pickle.load(file)
    with open(os.path.join(CACHE, 'markings.pickle'), 'rb') as file:
        verdicts = pickle.load(file)['crossings']
    result = read(rows.net(network), verdicts)
    print(len(result), 'places where people cross between broken lines', Counter(what for what, _, _ in result.values()), sum(bool(lines) for _, lines, _ in result.values()), 'to paint', round(time.time() - started), 's')


if __name__ == '__main__':
    main()
