"""The lines between lanes and between the two directions, from one end of a road to the other. Map and rules say that they are there, the photo says where they lie and which rhythm they have.

People draw a road in many pieces, paint does not stop where one ends. So pieces that go on as each other are read together (comb.py): first the course of the line, which runs along with the road and hardly ever
bends by itself, then its pattern and the beginning of every stroke. Where a tree hides it or where it is worn off, the rhythm goes on. Between lanes that go the same way it ends only where drivers wait: there is
one wherever the map counts more than one lane. A line in the middle also ends where the photo shows bare asphalt for so long that nobody can believe in it any more."""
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
# What it costs to believe that a line is worn off or missing for a while, between lanes that go the same way and in the middle. The first ones are painted there all the same.
GAP, BREAK = 25.0, 9.0
# How much has to speak for a line before it is painted, and that much if the rules do not ask for it.
ENOUGH, PLENTY = 6.0, 16.0
# Lines become solid in the last metres in front of a stop line.
STOPPING = 25.0
# Lines that are twice as wide as others.
BROAD = ('block_line', 'motorway_block')


def goes(edge):
    """Streets with lines between lanes that rows can read."""
    return edge['level'] >= 0 and not edge['tunnel'] and edge['rank'] >= 2 and edge['fore'] + edge['back'] > 1 and edge['line'].length > 3 and not (6 in edge['control'] and edge['line'].length < 28)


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


def limits(edge):
    """From where to where lines go along a street: up to the junctions, or to where drivers wait."""
    length = edge['line'].length
    found = []
    for end in (0, 1):
        control = edge['control'][end]
        if control in (1, 2, 4) and not (end == 0 and edge['oneway']):
            found.append(edge['stop'][end])
        else:
            found.append(0 if control == 3 or edge['kind'] == 'motorway' or edge['clear'][end] < 1 else edge['clear'][end] + 0.8)
    return found[0], length - found[1]


class Piece:
    """One street of a chain, and what the rules want on one of the borders between its lanes."""

    def __init__(self, number, turned, edge, border, rules):
        self.number, self.turned, self.edge = number, turned, edge
        count = edge['fore'] + edge['back']
        own = count - border if turned else border
        place = edge['mid'] + (own - edge['back']) * edge['lane']
        self.rules = [k for k, (_, what, offset, _) in enumerate(rules) if what in ('lane', 'mid') and abs(offset - place) < 0.3]
        self.wanted = bool(self.rules)
        if not self.wanted:
            return
        name, self.what, _, self.sure = rules[self.rules[0]]
        self.offset = float(np.mean([rules[k][2] for k in self.rules]))
        self.names = comb.expected(edge)
        self.solid = name if name in ('centre_solid', 'lane_solid') else 'centre_solid' if self.what == 'mid' else 'lane_solid'
        self.length = edge['line'].length
        # As the chain sees it.
        self.aside = -self.offset if turned else self.offset
        low, high = limits(edge)
        self.low, self.high = (self.length - high, self.length - low) if turned else (low, high)
        self.coordinates = shapely.get_coordinates(edge['line'])[::-1 if turned else 1]
        # Where drivers wait at the end of the chain or at its beginning.
        ends = [edge['control'][k] in (1, 4) and not (k == 0 and edge['oneway']) for k in (0, 1)]
        self.waits = ends[::-1] if turned else ends


class Row:
    """One line along a whole chain."""

    def __init__(self, pieces):
        self.pieces = pieces
        points = np.concatenate([pieces[0].coordinates, *(piece.coordinates[1:] for piece in pieces[1:])])
        keep = np.concatenate(([True], np.hypot(*np.diff(points, axis=0).T) > 1e-6))
        self.line = shapely.LineString(points[keep])
        self.starts = np.concatenate(([0.0], np.cumsum([piece.length for piece in pieces])))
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
        middle = all(piece.what == 'mid' for piece in self.pieces)
        for aside in (FARTHER,) if middle and all(len(piece.rules) == 1 for piece in self.pieces) else (ASIDE, FARTHER):
            if self.look(middle, aside):
                return True
        return False if middle and self.seen > 0.6 and self.within.sum() * ALONG > 12 else None

    def look(self, middle, aside):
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
        broken, solid = comb.lines(both, least, names, at)
        course = comb.lying(broken[:, 6:-6], solid[:, 6:-6], away, length / count)
        bonus = np.zeros(len(s))
        for piece, start in zip(pieces, self.starts):
            for end, wait in enumerate(piece.waits):
                if wait:
                    edge = start + (piece.high if end else piece.low)
                    bonus[(np.abs(s - edge) < STOPPING) & within] += 0.12
        sure = all(piece.sure for piece in pieces)
        self.model = comb.Paint(names, 3 if middle else 5, BREAK if middle else GAP)
        self.middle, self.usual = middle, min(names, key=names.get)
        self.at = at
        for turn in (0, 1):
            self.away = course
            open_, self.speaks = self.along(both, good, steps, course)
            self.states, self.total = comb.told(self.speaks, self.model, bonus)
            if turn == 0:
                course = self.exact(both, good, steps, course)
        self.seen = float(open_[within].mean()) if within.any() else 0.0
        self.best = float(np.maximum(broken, solid)[:, 6:-6].max())
        return self.total > (ENOUGH if sure else PLENTY)

    def along(self, both, good, steps, course):
        """Every sample at its place across the road: whether it is open to view, and how much speaks for paint."""
        column = np.clip((np.interp(self.s, self.at, course) - steps[0]) / 0.1, 0, len(steps) - 1.001)
        k, part, rows = column.astype(int), column % 1, np.arange(len(self.s))
        return good[rows, k], comb.speaking(both[rows, k] * (1 - part) + both[rows, k + 1] * part, good[rows, k])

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
        return result if self.middle else self.filled(result)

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
                    spans.append((a, b, 'seen' if name else None, s, offsets, 0.0))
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


def read(edges, chain):
    """All lines of a chain of streets: (strokes to paint, what became of each line that the rules want, notes for whoever checks this). Where nobody can see a line, its list is empty and the rules paint it."""
    count = edges[chain[0][0]]['fore'] + edges[chain[0][0]]['back']
    rules = {k: streets.wanted(edges[k]) for k, _ in chain}
    strokes, known, notes = [], defaultdict(dict), []
    for border in range(1, count):
        pieces = [Piece(k, turned, edges[k], border, rules[k]) for k, turned in chain]
        run = []
        for piece in [*pieces, None]:
            if piece is not None and piece.wanted and (not run or run[-1].sure == piece.sure):
                run.append(piece)
                continue
            if run and sum(part.length for part in run) > 10:
                row = Row(run)
                there = row.read()
                notes.append(([part.number for part in run], border, there, row))
                if there:
                    strokes += row.strokes()
                    for number, lines in row.known().items():
                        known[number].update(lines)
                else:
                    for part in run:
                        known[part.number].update({k: [(0.0, part.length, None, None, None, 0.0)] if there is False else [] for k in part.rules})
            run = [piece] if piece is not None and piece.wanted else []
    return strokes, known, notes
