"""The lines that the rules want along a road, from one of its ends to the other: between lanes, between the two directions, at both edges, beside lanes for bicycles. Map and rules say that they are there, the
photo says where they lie and which rhythm they have.

People draw a road in many pieces, paint does not stop where one ends. So pieces that go on as each other are read together (comb.py): first the course of the line, which runs along with the road and hardly ever
bends by itself, then its pattern and the beginning of every stroke. Where a tree hides it or where it is worn off, the rhythm goes on. Between lanes that go the same way it ends only where drivers wait: there is
one wherever the map counts more than one lane. A line in the middle also ends where the photo shows bare asphalt for so long that nobody can believe in it any more. One at the edge of a road is open where
other streets lead off, if the photo says so or if nobody can see it."""
import math
import os
from collections import defaultdict

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely

import comb
import kerb
import streets
from comb import ALONG, PATTERNS

# Metres from one place to the next where the course of a line is looked for, and to both sides of where the rules want it.
EVERY, ASIDE, FARTHER = 10.0, 0.7, 1.2
# What it costs to believe that a line is worn off or missing for a while: between lanes that go the same way, at the edge, and in the middle or beside bicycles. The first ones are painted there all the same.
GAP, OPEN, BREAK = 25.0, 14.0, 9.0
# A line at the edge that seems to be missing for no reason is painted all the same if the hole is shorter than this, on fast roads always.
WORN = 80.0
# How much less likely a line lies a metre further out than the rules want it, where kerbs and crash barriers shine as well.
OUTWARDS = 1.5
# How much has to speak for a line before it is painted, and that much if the rules do not ask for it.
ENOUGH, PLENTY = 6.0, 16.0
# Lines become solid in the last metres in front of a stop line.
STOPPING = 25.0
# Lines that are twice as wide as others.
BROAD = ('block_line', 'motorway_block')
# A line beside bicycles ends where the photo shows bare asphalt for so long.
ENDS = 30.0


def net(network):
    """What is needed to know which street goes on as which."""
    edges, arms = network['edges'], defaultdict(list)
    for index, edge in enumerate(edges):
        arms[edge['a']].append((index, 0))
        arms[edge['b']].append((index, 1))
    return dict(edges=edges, arms=arms, next=streets.neighbours(edges, arms), divided=streets.divided(edges, network['forks']))


def goes(edge):
    """Streets with lines that rows can read."""
    if edge['level'] < 0 or edge['tunnel'] or edge['rank'] < 2 or edge['line'].length <= 3 or 6 in edge['control'] and edge['line'].length < 28:
        return False
    return edge['fore'] + edge['back'] > 1 or any(what != 'mid' for _, what, _ in streets.paint_lines(edge))


def alike(edges, one, end, other, at):
    """Whether the lines of a street go on in another one: nobody waits between them, and both have the same lanes."""
    a, b = edges[one], edges[other]
    if a['oneway'] != b['oneway'] or a['control'][end] in (1, 2, 4, 6) or b['control'][at] in (1, 2, 4, 6):
        return False
    mine, theirs = (a['back'], a['fore']), (b['back'], b['fore']) if at != end else (b['fore'], b['back'])
    shift = abs(a['mid'] - (b['mid'] if at != end else -b['mid']))
    return mine == theirs and shift < 1.6 and (a['rank'] >= 8) == (b['rank'] >= 8)


def chains(edges, chosen):
    """Streets that go on as each other, in order: [[(number, whether it runs the other way), ...], ...]."""
    arms = defaultdict(list)
    for k in chosen:
        arms[edges[k]['a']].append((k, 0))
        arms[edges[k]['b']].append((k, 1))
    way = {(k, end): heading(edges[k]['line'], end) for k in chosen for end in (0, 1)}
    on = {}
    for list_ in arms.values():
        for k, end in list_:
            best = None
            for other, at in list_:
                if other == k or edges[k]['oneway'] and at == end or not alike(edges, k, end, other, at):
                    continue
                turn = abs(math.remainder(way[k, end] - way[other, at], math.tau))
                if turn > 2.75 and (best is None or turn > best[0]):
                    best = (turn, other, at)
            if best:
                on[k, end] = best[1:]
    on = {key: value for key, value in on.items() if on.get(value) == key}
    result, seen = [], set()
    for k in chosen:
        if k in seen:
            continue
        at, end, around = k, 0, {k}
        while (at, end) in on and on[at, end][0] not in around:
            at, end = on[at, end]
            end = 1 - end
            around.add(at)
        chain, end = [], 1 - end
        while at not in seen:
            seen.add(at)
            chain.append((at, end == 0))
            if (at, end) not in on:
                break
            at, end = on[at, end]
            end = 1 - end
        result.append(chain)
    return result


def heading(line, end):
    """The way from one end into a line."""
    reach = min(12.0, line.length)
    (x, y), (u, v) = shapely.get_coordinates(shapely.line_interpolate_point(line, [0.0, reach] if end == 0 else [line.length, line.length - reach]))
    return math.atan2(v - y, u - x)


def limits(edge, waiting=True):
    """From where to where lines go along a street: up to the junctions, or to where drivers wait."""
    length = edge['line'].length
    found = []
    for end in (0, 1):
        control = edge['control'][end]
        if waiting and control in (1, 2, 4) and not (end == 0 and edge['oneway']):
            found.append(edge['stop'][end])
        else:
            found.append(0 if control == 3 or edge['kind'] == 'motorway' or edge['clear'][end] < 1 else edge['clear'][end] + 0.8)
    return found[0], length - found[1]


class Piece:
    """One street of a chain, and a line that the rules want on it. `own` are their numbers in the list of all lines there, `course` is where they want it: a distance, or a function of the way along the street."""

    def __init__(self, number, turned, edge, own, rules, course=None):
        self.number, self.turned, self.edge, self.rules = number, turned, edge, own
        self.wanted = bool(own)
        if not own:
            return
        self.name, what, _, self.sure = rules[own[0]]
        self.what = 'edge' if what in ('left', 'right') else what
        self.offset = float(np.mean([rules[k][2] for k in own]))
        self.names = comb.expected(edge) if what in ('mid', 'lane') else {'cycle_line': 0, 'cycle_long': 1} if what == 'cycle' else {'junction_line': 1, 'guide': 1, **({'motorway_block': 1} if edge['rank'] >= 8 else {})}
        self.solid = {'mid': 'centre_solid', 'lane': 'lane_solid', 'cycle': 'cycle_solid'}.get(what, self.name)
        self.length = edge['line'].length
        # As the chain sees it.
        self.aside = -self.offset if turned else self.offset
        self.course = course
        low, high = limits(edge, what in ('mid', 'lane'))
        self.low, self.high = (self.length - high, self.length - low) if turned else (low, high)
        self.coordinates = shapely.get_coordinates(edge['line'])[::-1 if turned else 1]
        # Where drivers wait at the end of the chain or at its beginning.
        ends = [what in ('mid', 'lane') and edge['control'][k] in (1, 4) and not (k == 0 and edge['oneway']) for k in (0, 1)]
        self.waits = ends[::-1] if turned else ends

    def bend(self):
        """Where the rules want the line, as places and offsets along the street as the chain sees it."""
        s = np.linspace(0, self.length, max(round(self.length / 5), 1) + 1)
        offsets = self.course(s) if callable(self.course) else np.full(len(s), float(self.course))
        return (self.length - s[::-1], -offsets[::-1]) if self.turned else (s, offsets)


class Row:
    """One line along a whole chain."""

    def __init__(self, pieces, mouths=None):
        """`mouths` tells where other streets lead off on the side of the line."""
        self.pieces, self.mouths = pieces, mouths
        self.what = pieces[0].what if all(piece.what == pieces[0].what for piece in pieces) else 'lane'
        points = np.concatenate([pieces[0].coordinates, *(piece.coordinates[1:] for piece in pieces[1:])])
        keep = np.concatenate(([True], np.hypot(*np.diff(points, axis=0).T) > 1e-6))
        self.line = shapely.LineString(points[keep])
        self.starts = np.concatenate(([0.0], np.cumsum([piece.length for piece in pieces])))
        if pieces[0].course is not None:
            bends = [piece.bend() for piece in pieces]
            self.rule = np.concatenate([start + s for start, (s, _) in zip(self.starts, bends)]), np.concatenate([offsets for _, offsets in bends])
            return
        # Where the rules want the line, without steps from piece to piece.
        places, offsets = [0.0], [pieces[0].aside]
        for k, (one, other) in enumerate(zip(pieces, pieces[1:]), 1):
            node = self.starts[k]
            for at, offset in ((node - min(12.0, 0.45 * one.length), one.aside), (node, (one.aside + other.aside) / 2), (node + min(12.0, 0.45 * other.length), other.aside)):
                places.append(at)
                offsets.append(offset)
        places.append(self.starts[-1])
        offsets.append(pieces[-1].aside)
        self.rule = np.array(places), np.array(offsets)

    def read(self):
        """Looks at the photos. Returns whether there is a line at all: True, False, or None if nobody can see it and only the rules know."""
        for aside in (FARTHER,) if self.what in ('edge', 'cycle') or self.what == 'mid' and all(len(piece.rules) == 1 for piece in self.pieces) else (ASIDE, FARTHER):
            if self.look(aside):
                return True
        fast = min(piece.edge['rank'] for piece in self.pieces) >= 7
        return False if self.what != 'lane' and not (self.what == 'edge' and fast) and self.seen > 0.6 and self.within.sum() * ALONG > 12 else None

    def look(self, aside):
        """Looks for the line so far beside its place. Returns whether there is one."""
        pieces = self.pieces
        aside = min(aside, 0.36 * min(piece.edge['lane'] for piece in pieces) + 0.2)
        away = np.arange(-round(aside / 0.1), round(aside / 0.1) + 1) * 0.1
        steps = np.arange(-round(aside / 0.1) - 6, round(aside / 0.1) + 7) * 0.1
        s, both, least, good = comb.view(self.line, steps, lambda s: np.interp(s, *self.rule))
        within = np.zeros(len(s), dtype=bool)
        for piece, start in zip(pieces, self.starts):
            within |= (s >= start + piece.low) & (s <= start + piece.high)
        both, least, good = both * within[:, None], least * within[:, None], good & within[:, None]
        self.s, self.within = s, within
        names = {}
        for piece in pieces:
            for name, cost in piece.names.items():
                names[name] = min(names.get(name, 99), cost)
        length = self.line.length
        count = max(round(length / EVERY), 1)
        at = (np.arange(count) + 0.5) * length / count
        rim = self.what == 'edge'
        broken, solid = comb.lines(both, least, {} if rim else names, at)
        out = 0.0 if not rim else OUTWARDS * np.clip(away * np.sign(np.interp(at, *self.rule) - self.middle(at))[:, None], 0, None)
        course = comb.lying(broken[:, 6:-6], solid[:, 6:-6], away, length / count, out)
        bonus = np.zeros(len(s))
        for piece, start in zip(pieces, self.starts):
            for end, wait in enumerate(piece.waits):
                if wait:
                    edge = start + (piece.high if end else piece.low)
                    bonus[(np.abs(s - edge) < STOPPING) & within] += 0.12
        sure = all(piece.sure for piece in pieces)
        self.model = comb.Paint(names, {'mid': 3, 'lane': 5}.get(self.what, 0), {'lane': GAP, 'edge': OPEN}.get(self.what, BREAK))
        self.usual = min(names, key=names.get)
        self.at = at
        for turn in (0, 1):
            self.away = course
            open_, self.speaks = self.along(both, good, steps, course)
            self.states, self.total = comb.told(self.speaks, self.model, bonus)
            if turn == 0:
                course = self.exact(both, good, steps, course)
        self.open = open_
        self.seen = float(open_[within].mean()) if within.any() else 0.0
        self.best = float(np.maximum(broken, solid)[:, 6:-6].max())
        return self.total > (ENOUGH if sure else PLENTY)

    def middle(self, s):
        """The offset of the middle of the asphalt."""
        k = np.clip(np.searchsorted(self.starts, s, side='right') - 1, 0, len(self.pieces) - 1)
        return np.array([-piece.edge['off'] if piece.turned else piece.edge['off'] for piece in self.pieces])[k]

    def along(self, both, good, steps, course):
        """Every sample at its place across the road: whether it is open to view, and how much speaks for paint."""
        column = np.clip((np.interp(self.s, self.at, course) - steps[0]) / 0.1, 0, len(steps) - 1.001)
        k, part, rows = column.astype(int), column % 1, np.arange(len(self.s))
        self.light = both[rows, k] * (1 - part) + both[rows, k + 1] * part
        return good[rows, k], comb.speaking(self.light, good[rows, k])

    def exact(self, both, good, steps, course):
        """The course within a few centimetres: where the strokes that were found shine brightest."""
        on = self.model.paint[self.states]
        reach, near = round(20 / ALONG), np.arange(-3, 4)
        found, weight = course.copy(), np.full(len(course), 0.05)
        for k, (middle, away) in enumerate(zip((self.at / ALONG).astype(int), course)):
            low, high = max(middle - reach, 0), middle + reach
            rows = on[low:high] & good[low:high, len(steps) // 2]
            column = int(round((away - steps[0]) / 0.1))
            if rows.sum() < 16 or column < 4 or column > len(steps) - 5:
                continue
            light = both[low:high][rows][:, column + near].mean(axis=0)
            top = int(light.argmax())
            if light[top] < 0.6 or top in (0, len(near) - 1):
                continue
            a, b, c = light[top - 1:top + 2]
            found[k] = steps[column + near[top]] + 0.1 * float(np.clip(0.5 * (a - c) / min(a - 2 * b + c, -1e-6), -0.5, 0.5))
            weight[k] = light[top] * rows.sum() ** 0.5
        # Neighbours look at the same strokes for the most part, and a line hardly ever bends by itself.
        far = np.abs(self.at[:, None] - self.at[None])
        share = np.exp(-0.5 * (far / 12) ** 2) * weight[None]
        return (share * found[None]).sum(axis=1) / share.sum(axis=1)

    def offset(self, s):
        return np.interp(s, *self.rule) + np.interp(s, self.at, self.away)

    def points(self, low, high, beside=0.0):
        """The line between two places along the chain."""
        c = shapely.get_coordinates(self.line)
        own = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))))
        s = np.unique(np.concatenate(([low, high], own[(own > low + 0.3) & (own < high - 0.3)], np.arange(low + 5, high - 2.5, 5.0))))
        points, normals = kerb.frame(self.line, s)
        return shapely.get_coordinates(shapely.simplify(shapely.LineString(points + normals * (self.offset(s) + beside)[:, None]), 0.025))

    def parts(self):
        """[(pattern, from, to, beginnings of its strokes)] along the chain."""
        names, first = self.model.names, set(self.model.first)
        result = []
        k, count = 0, len(self.s)
        while k < count:
            name = names[self.states[k]]
            m = k
            while m + 1 < count and names[self.states[m + 1]] == name:
                m += 1
            begins = []
            if name in PATTERNS:
                dash = round(PATTERNS[name][0] / ALONG)
                cell = self.states[k:m + 1] - next(f for f in sorted(first, reverse=True) if f <= self.states[k])
                on = cell < dash
                starts = np.flatnonzero(on & np.concatenate(([True], ~on[:-1] | (np.diff(cell) < 0) & on[:-1] & on[1:])))
                # A stroke that was under way already at the beginning started before it.
                begins = self.clean([float(self.s[k + n]) - ALONG / 2 - (int(cell[n]) * ALONG if n == 0 else 0) for n in starts], *PATTERNS[name])
            result.append((name, float(self.s[k]) - ALONG / 2, float(self.s[m]) + ALONG / 2, begins))
            k = m + 1
        return {'lane': self.filled, 'edge': self.opened, 'cycle': self.ridden}.get(self.what, list)(result)

    def ridden(self, parts):
        """A line beside bicycles has one pattern along a street: the one that the map tells, unless the photo shows the other one. Its strokes are too short to be read one by one."""
        result = []
        for piece, start in zip(self.pieces, self.starts):
            low, high = start + piece.low, start + piece.high
            powers = []
            for at in np.arange(low, high - 19.9, 20.0):
                rows = slice(int(at / ALONG), int((at + 20) / ALONG))
                if self.open[rows].mean() > 0.7:
                    light = np.where(self.open[rows], np.clip(self.light[rows], -2, 8), 0)
                    light = light - light.mean()
                    waves = np.exp(-2j * math.pi * ALONG * np.arange(len(light)) / np.arange(1.8, 3.2, 0.05)[:, None])
                    powers.append((np.abs(waves @ light) ** 2).max() / (len(light) * max(light.var(), 1e-6)))
            beats = np.mean(np.array(powers) > 8) if powers else 0.0
            broken = beats > (0.15 if piece.name == 'cycle_line' else 0.5) or not powers and piece.name == 'cycle_line'
            at = low
            for name, a, b, _ in [*parts, (None, high, high, [])]:
                bare = name is None and b - a > ENDS and self.open[int(a / ALONG):int(b / ALONG)].mean() > 0.7
                if not bare and a < high or b < low:
                    continue
                a, b = min(max(a, at), high), min(b, high)
                if a - at > 0.5:
                    result.append(('cycle_line', at, a, list(np.arange(at + 0.01, a, 2.0))) if broken else ('solid', at, a, []))
                if b - a > 0.5:
                    result.append((None, a, b, []))
                at = max(at, b)
        return result

    def opened(self, parts):
        """A line at the edge of a road is open only where another street leads off."""
        fast = min(piece.edge['rank'] for piece in self.pieces) >= 7
        mouths = [(max(low - 8, 0), high + 8) for low, high, _ in self.mouths]
        # Nobody sees whether it is, but a street that everybody uses has no line across it.
        hidden = [(low, high) for low, high, rank in self.mouths if rank >= 1 and self.open[int(max(low, 0) / ALONG):int(high / ALONG) + 1].mean() < 0.5]
        result = []
        for name, low, high, begins in parts:
            if name in PATTERNS:
                result.append((name, low, high, begins))
                continue
            seen = self.open[int(max(low, 0) / ALONG):int(high / ALONG) + 1].mean()
            if name is None and not fast and seen > 0.6 and high - low - sum(max(min(b, high) - max(a, low), 0) for a, b in mouths) > WORN:
                result.append((None, low, high, []))
                continue
            at = low
            for a, b in sorted(mouths if name is None else hidden):
                a, b = max(a, at), min(b, high)
                if b - a > 0.5:
                    if a - at > 0.5:
                        result.append(('solid', at, a, []))
                    result.append((None, a, b, []))
                    at = b
            if high - at > 0.5:
                result.append(('solid', at, high, []))
        return result

    def filled(self, parts):
        """The same without holes: where nothing is left of the paint, the strokes go on as before, or as behind."""
        result = []
        for k, (name, low, high, begins) in enumerate(parts):
            if name is None:
                before, after = result[-1] if result else None, parts[k + 1] if k + 1 < len(parts) else None
                if before and before[0] in PATTERNS and before[3]:
                    period = sum(PATTERNS[before[0]])
                    result[-1] = (before[0], before[1], high, before[3] + list(np.arange(before[3][-1] + period, high, period)))
                    continue
                if after and after[0] in PATTERNS and after[3]:
                    name, begins = after[0], list(np.arange(after[3][0] - sum(PATTERNS[after[0]]), low - PATTERNS[after[0]][0], -sum(PATTERNS[after[0]]))[::-1])
                else:
                    name, begins = self.usual, list(np.arange(low + 0.01, high, sum(PATTERNS[self.usual])))
            result.append((name, low, high, begins))
        return result

    def clean(self, begins, dash, gap):
        """Where the painters began anew, two strokes would run into each other: the one that is seen better stays."""
        worth = lambda begin: float(self.speaks[max(int(begin / ALONG), 0):int((begin + dash) / ALONG)].sum())
        result = []
        for begin in begins:
            if result and begin - result[-1] < dash + 0.35 * gap:
                if worth(begin) > worth(result[-1]):
                    result[-1] = begin
                continue
            result.append(begin)
        return result

    def strokes(self):
        """What to paint: [(style, level, points)]."""
        result = []
        cuts = []
        for piece, start in zip(self.pieces, self.starts):
            cuts.append((start + piece.low, start + piece.high, piece))
        for name, low, high, begins in self.parts():
            if name is None:
                continue
            for one, other, piece in joined(cuts):
                a, b = max(low, one), min(high, other)
                if b - a < 0.4:
                    continue
                level = piece.edge['level']
                if name == 'solid':
                    if self.what == 'edge':
                        # Painted street by street, as other streets cut into it.
                        continue
                    pair = (-0.12, 0.12) if len(piece.rules) > 1 else (0.0,)
                    for beside in pair:
                        for part in pieces_of(a, b, 100.0):
                            result.append((piece.solid, level, self.points(*part, beside)))
                    continue
                dash, gap = PATTERNS[name]
                mine = [begin for begin in begins if begin + dash > a + 0.4 and begin < b - 0.4]
                k = 0
                while k < len(mine):
                    begin = mine[k]
                    if begin < a - 0.1 or begin + dash > b + 0.1:
                        # Only a part of this stroke belongs here.
                        result.append(('motorway_edge' if name in BROAD else 'lane_solid', level, self.points(max(begin, a), min(begin + dash, b))))
                        k += 1
                        continue
                    n = k
                    while n + 1 < len(mine) and mine[n + 1] + dash <= b + 0.1 and mine[n + 1] - begin < 100 and abs(mine[n + 1] - begin - (n + 1 - k) * (dash + gap)) < 0.4:
                        n += 1
                    end = begin + (n - k) * (dash + gap) + dash
                    result.append((name, level, self.points(max(begin, a), min(end, b))))
                    k = n + 1
        return result

    def known(self):
        """What the rules need not paint any more: number of the street -> number of the rule -> [(from, to, style, places, offsets, 0)], as the street sees it."""
        result = {}
        parts = self.parts()
        for piece, start in zip(self.pieces, self.starts):
            s = np.array([0.0, piece.length]) if piece.length < 8 else np.linspace(0, piece.length, max(round(piece.length / 8), 1) + 1)
            offsets = self.offset(start + s)
            if piece.turned:
                s, offsets = piece.length - s[::-1], -offsets[::-1]
            spans = []
            for name, low, high, _ in parts:
                a, b = max(low - start, piece.low), min(high - start, piece.high)
                if b - a > 0.3:
                    a, b = (piece.length - b, piece.length - a) if piece.turned else (a, b)
                    spans.append((a, b, 'course' if name == 'solid' and self.what == 'edge' else 'seen' if name else None, s, offsets, 0.0))
            result[piece.number] = {k: sorted(spans, key=lambda span: span[0]) for k in piece.rules}
        return result


def joined(cuts):
    """Pieces that touch each other on the same level, as one."""
    result = []
    for low, high, piece in cuts:
        if result and low - result[-1][1] < 0.05 and piece.edge['level'] == result[-1][2].edge['level'] and len(piece.rules) == len(result[-1][2].rules) and piece.solid == result[-1][2].solid \
                and (piece.edge['rank'] >= 8) == (result[-1][2].edge['rank'] >= 8):
            result[-1] = (result[-1][0], high, result[-1][2])
        else:
            result.append((low, high, piece))
    return result


def pieces_of(low, high, most):
    count = max(math.ceil((high - low) / most), 1)
    at = np.linspace(low, high, count + 1)
    return list(zip(at, at[1:]))


def mouths(net, chain, run, side):
    """Where other streets lead off on one side of a chain: [(from, to, rank)] along it. `side` is -1 on the left, 1 on the right."""
    edges, own = net['edges'], {number for number, _ in chain}
    result, start = [], 0.0
    for k, piece in enumerate(run):
        for last in (False, True) if k == len(run) - 1 else (False,):
            # The node at the beginning of a piece, and the one at the very end.
            here = piece.edge
            end = (0 if last else 1) if piece.turned else (1 if last else 0)
            forward = heading(here['line'], end) + (math.pi if last else 0)
            node, at = here['b' if end else 'a'], start + (piece.length if last else 0)
            for other, other_end in net['arms'][node]:
                arm = edges[other]
                if other in own or arm['level'] != here['level']:
                    continue
                turn = math.remainder(heading(arm['line'], other_end) - forward, math.tau)
                if (turn > 0) != (side > 0):
                    continue
                angle = min(abs(turn), math.pi - abs(turn))
                if angle > 0.35:
                    wide = (arm['half'] + 3.5) / math.sin(max(angle, 0.5))
                elif arm['link'] != here['link']:
                    # A slip road leaves the asphalt of the road only after a while.
                    wide = min((arm['half'] + 0.3) / math.sin(max(angle, 0.05)), arm['line'].length, 90.0)
                else:
                    continue
                ahead = abs(turn) < math.pi / 2
                low, high = (at - 4, at + wide) if ahead and angle <= 0.35 else (at - wide, at + 4) if angle <= 0.35 else (at - wide, at + wide)
                result.append((low, high, arm['rank']))
        start += piece.length
    # Where the road itself ends at a junction, its line may end a little before.
    for piece, at, inwards in ((run[0], 0.0, 1), (run[-1], start, -1)):
        end = 1 if piece.turned == (at == 0) else 0
        if len(net['arms'][piece.edge['b' if end else 'a']]) > 2:
            result.append((min(at, at + 12 * inwards), max(at, at + 12 * inwards), 0))
    return result


def ruled(net, chain, rules):
    """The lines that the rules want along a chain: [(border or side, pieces)]."""
    edges = net['edges']
    count = edges[chain[0][0]]['fore'] + edges[chain[0][0]]['back']
    result = []
    for border in range(1, count):
        pieces = []
        for k, turned in chain:
            edge = edges[k]
            place = edge['mid'] + ((count - border if turned else border) - edge['back']) * edge['lane']
            pieces.append(Piece(k, turned, edge, [n for n, (_, what, offset, _) in enumerate(rules[k]) if what in ('lane', 'mid') and abs(offset - place) < 0.3], rules[k]))
        result.append((border, pieces))
    for what in ('edge', 'cycle'):
        for side in (-1, 1):
            pieces = []
            for k, turned in chain:
                edge, mine = edges[k], -side if turned else side
                own = [n for n, (_, kind, offset, _) in enumerate(rules[k]) if (kind == ('left' if mine < 0 else 'right') if what == 'edge' else kind == 'cycle' and (offset - edge['mid']) * mine > 0)][:1]
                course = streets.matched(net, k, *rules[k][own[0]][:3]) if own else None
                pieces.append(Piece(k, turned, edge, own, rules[k], course))
            result.append((what, side, pieces))
    return result


def read(net, chain):
    """All lines of a chain of streets: (strokes to paint, what became of each line that the rules want, notes for whoever checks this). Where nobody can see a line, its list is empty and the rules paint it."""
    rules = {k: streets.wanted(net['edges'][k]) for k, _ in chain}
    strokes, known, notes = [], defaultdict(dict), []
    for *border, pieces in ruled(net, chain, rules):
        run = []
        for piece in [*pieces, None]:
            if piece is not None and piece.wanted and (not run or run[-1].sure == piece.sure):
                run.append(piece)
                continue
            if run and sum(part.length for part in run) > 10:
                row = Row(run, mouths(net, chain, run, border[1]) if border[0] == 'edge' else None)
                there = row.read()
                notes.append(([part.number for part in run], border[0], there, row))
                if there:
                    strokes += row.strokes()
                    for number, lines in row.known().items():
                        known[number].update(lines)
                else:
                    for part in run:
                        known[part.number].update({k: [(0.0, part.length, None, None, None, 0.0)] if there is False else [] for k in part.rules})
            run = [piece] if piece is not None and piece.wanted else []
    return strokes, known, notes
