"""The rules have the last word. What marking.py and junctions.py read from the photos has holes: a tree hides a line, a lorry stands on it, paint wore off, or nobody was sure. The rules for markings in Germany (RMS,
ERA, StVO) know no such holes. So every line that they want is painted here once more, from one junction to the next: without holes, with whole strokes in one even rhythm, solid in front of stop lines. The photo only
says how far from its place in the rules a line lies, which of the allowed patterns it has, and where a stroke begins. It may move a line, but it cannot take one away.

Lanes for bicycles are as wide as the rules want them. The photo may change that by a hand's breadth, no more.

Only small streets have a choice: a line in the middle that no rule asks for is painted along a whole street or not at all."""
import math
import os
from collections import Counter
from multiprocessing import Pool

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
import shapely.ops
from scipy import ndimage
from shapely import STRtree

import rows
import streets
from area import CITY
from comb import PATTERNS

# Lines go by these names if they have gaps; two of them are the same line under another name.
SAME = {'centre': 'lane', 'rural_centre': 'rural_lane'}
SOLIDS = ('lane_solid', 'centre_solid', 'cycle_solid', 'motorway_edge', 'motorway_left', 'rural_edge', 'edge')
# A stroke of the photo belongs to a line if it lies so close to it.
CLOSE = 0.4
# Shorter than this no pattern is believed, nor a line without gaps between broken ones.
PATTERN, WITHOUT = 40.0, 12.0
# How far a line has no gaps in front of a stop line, on big streets and on small ones, and how far at least.
BIG, SMALL, LEAST = 28.0, 18.0, 10.0
# In small streets a line in the middle is painted along the whole way if so much of it was seen.
MOST = 0.5
# Less than this is nothing.
NONE = 0.1
# In front of a junction small streets may have only a short one.
SHORT = 8.0
# A lane for bicycles may be so much narrower and wider than the rules want it. Where the photo says even less or more, it has seen another line: a gutter, a track, the edge of parked cars.
NARROWER, WIDER, BELIEVED = 0.2, 0.3, (0.45, 0.6)
# Where a road divides or two become one, nobody drives on the wedge between them: how far it is looked for, how wide its lines begin to be apart, how long it is at least and at most, and its bars: where the wedge is
# that wide, one every so many metres.
WEDGE, TIP, SHORTEST, LONGEST, ROOM, BARS = 170.0, 0.25, 6.0, 90.0, 0.8, 3.5
# Its bars lean along the road by so many metres for every metre across, and it is never wider than that.
LEANS, WIDEST = 1.3, 8.0
# Strokes of a broken line that are drawn at once, in metres. Longer ones would be cut at the border of a tile and lose their rhythm.
ONCE = 100.0


# No line runs over pieces of street this short between two junctions where nobody waits.
BETWEEN = 10.0


def wanted(edge):
    """Streets with lines that go along them."""
    return edge['rank'] >= 2 and edge['line'].length > 3 and not (6 in edge['control'] and edge['line'].length < 28) and bool(streets.wanted(edge))


class Line:
    """One line along streets that go on as each other."""

    def __init__(self, run, lines):
        """`lines` is what marking.py knows about the lines of every street."""
        self.row = row = rows.Row(run)
        self.what, self.run = row.what, run
        at, away, self.bare = [], [], 0.0
        for piece, start in zip(row.pieces, row.starts):
            spans = lines.get(piece.number, ({}, []))[0].get(piece.rules[0], [])
            self.bare += sum(high - low for low, high, style, *_ in spans if style is None)
            spans = [span for span in spans if span[3] is not None]
            if spans:
                s, offsets = np.asarray(spans[0][3], float), np.asarray(spans[0][4], float)
                if piece.turned:
                    s, offsets = piece.length - s[::-1], -offsets[::-1]
                at.append(start + s)
                away.append(offsets - np.interp(start + s, *row.rule))
        row.at, row.away = (np.concatenate(at), np.concatenate(away)) if at else (np.array([0.0]), np.array([0.0]))
        order = np.argsort(row.at, kind='stable')
        row.at, row.away = row.at[order], row.away[order]

    def legs(self):
        """From where to where it runs without a junction in between: [(from, to, whether drivers wait at its beginning, at its end)] along the chain."""
        result = []
        for piece, start in zip(self.row.pieces, self.row.starts):
            low, high = start + piece.low, start + piece.high
            if high - low < 0.5:
                continue
            if result and low - result[-1][1] < 0.05 and not piece.waits[0] and not result[-1][3]:
                result[-1][1], result[-1][3] = high, piece.waits[1]
            else:
                result.append([low, high, *piece.waits])
        return result

    def path(self, low, high):
        """The painted line between two places of the chain, and the way along the chain at each of its points."""
        row = self.row
        c = shapely.get_coordinates(row.line)
        own = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))))
        s = np.unique(np.concatenate(([low, high], own[(own > low + 0.3) & (own < high - 0.3)], np.arange(low + 4, high - 2, 4.0))))
        points, right = rows.kerb.frame(row.line, s)
        return shapely.LineString(points + right * row.offset(s)[:, None]), s

    def piece_at(self, s):
        return self.row.pieces[int(np.clip(np.searchsorted(self.row.starts, s, side='right') - 1, 0, len(self.row.pieces) - 1))]


def merged(parts, least):
    """[(name, from, to)] in a row, without those that are too short for their name to be believed: `least` tells that for each name."""
    parts = [list(part) for part in parts]
    while len(parts) > 1:
        k = min(range(len(parts)), key=lambda k: (parts[k][2] - parts[k][1]) / least(parts[k][0]))
        if parts[k][2] - parts[k][1] >= least(parts[k][0]):
            break
        # It becomes what the longer one of its neighbours is.
        near = max((n for n in (k - 1, k + 1) if 0 <= n < len(parts)), key=lambda n: parts[n][2] - parts[n][1])
        parts[k][0] = parts[near][0]
        joined = [parts[0]]
        for part in parts[1:]:
            if part[0] == joined[-1][0]:
                joined[-1][2] = part[2]
            else:
                joined.append(part)
        parts = joined
    return [tuple(part) for part in parts]


def sections(long, seen, usual, solid):
    """What a line is made of: [(name, from, to)], where the name is that of a pattern, or 'solid'. `seen` are strokes of the photo as (from, to, name), `solid` tells how far the rules want no gaps at both of its ends."""
    count = max(math.ceil(long), 1)
    names = [usual, *sorted({name for *_, name in seen} - {usual})]
    votes = np.zeros((len(names), count))
    for low, high, name in seen:
        votes[names.index(name), int(max(low, 0)):max(math.ceil(high), 1)] = 1
    votes = ndimage.uniform_filter1d(votes, min(31, count // 2 * 2 + 1), axis=1, mode='nearest')
    votes[0] += 0.02
    best = votes.argmax(axis=0)
    ends = [0, *(np.flatnonzero(np.diff(best)) + 1), count]
    parts = [(names[best[a]], float(a), min(float(b), long)) for a, b in zip(ends, ends[1:])]
    parts = merged(parts, lambda name: WITHOUT if name == 'solid' else PATTERN)
    for side, reach in enumerate(solid):
        reach = min(reach, long)
        if reach <= 0:
            continue
        name, low, high = parts[0 if side == 0 else -1]
        if name == 'solid' and high - low >= LEAST:
            continue
        a, b = (0.0, reach) if side == 0 else (long - reach, long)
        rest = [(name, low if side else max(low, b), min(high, a) if side else high) for name, low, high in parts]
        rest = [part for part in rest if part[2] - part[1] > 0.01]
        parts = [('solid', a, b), *rest] if side == 0 else [*rest, ('solid', a, b)]
    # What is left between two lines without gaps has to have room for strokes.
    return merged(parts, lambda name: 1.0 if name == 'solid' else 2 * PATTERNS[name][0] + PATTERNS[name][1])


def beats(low, high, name, seen, before):
    """Where the strokes of a broken line begin between two places. They keep the rhythm of the photo, or that of the part `before` them, which ends there with a stroke."""
    dash, gap = PATTERNS[name]
    period = dash + gap
    ours = [(begin, end - begin) for begin, end, other in seen if other == name and end > low and begin < high]
    if ours:
        turns = np.array([begin for begin, _ in ours]) * math.tau / period
        first = math.atan2(*(np.array([much for _, much in ours]) @ np.column_stack((np.sin(turns), np.cos(turns))))) * period / math.tau
    elif before is not None:
        first = before + gap
    else:
        fits = max(math.floor((high - low + gap) / period), 1)
        first = low + max((high - low - (fits * period - gap)) / 2, 0)
    first += math.ceil((low - 0.3 - first) / period) * period
    if before is not None and first - before < 0.7 * gap:
        first += period
    begins = np.arange(first, high - dash + 0.3, period)
    if not len(begins) and high - low >= 0.6 * dash:
        begins = np.array([max((low + high - dash) / 2, low)])
    return begins


def compose(long, seen, usual, solid):
    """A whole line: [(name, [beginnings of its strokes] or (from, to))]. Where it changes between broken and unbroken, this happens in the rhythm of the strokes."""
    result, before = [], None
    parts = sections(long, seen, usual, solid)
    for k, (name, low, high) in enumerate(parts):
        if name == 'solid':
            result.append(('solid', [low, high]))
            before = high
            continue
        dash, gap = PATTERNS[name]
        begins = beats(low, high, name, seen, before if result and result[-1][0] != 'solid' else None)
        if result and result[-1][0] == 'solid' and len(begins):
            # The line in front of the strokes ends a gap before the first of them.
            result[-1][1][1] = max(begins[0] - gap, result[-1][1][0] + 1)
        result.append((name, begins))
        if len(begins):
            before = float(begins[-1]) + dash
            if k + 1 < len(parts) and parts[k + 1][0] == 'solid':
                parts[k + 1] = ('solid', min(before + gap, parts[k + 1][2] - 1), parts[k + 1][2])
    return result


def drawn(line, name, low, high):
    return name, shapely.simplify(shapely.ops.substring(line, low, high), 0.025)


def paint(line, holes, solid_name, parts, beside=0.0):
    """[(style, line, middle of it)] of a composed line, without the ground on which nothing may be painted. `holes` are places along it as (from, to)."""
    result = []
    if beside:
        line = shapely.offset_curve(line, beside)
        if line.geom_type != 'LineString' or line.is_empty:
            return []
    for name, what in parts:
        if name == 'solid':
            free = [tuple(what)]
            for a, b in holes:
                free = [(low, high) for x, y in free for low, high in ((x, min(y, a)), (max(x, b), y)) if high - low > 0.5]
            for low, high in free:
                count = max(math.ceil((high - low) / ONCE), 1)
                cuts = np.linspace(low, high, count + 1)
                result += [(*drawn(line, solid_name, a, b), (a + b) / 2) for a, b in zip(cuts, cuts[1:])]
            continue
        dash, gap = PATTERNS[name]
        begins = [begin for begin in what if not any(min(begin + dash, b) - max(begin, a) > 0.2 for a, b in holes)]
        k = 0
        while k < len(begins):
            n = k
            while n + 1 < len(begins) and begins[n + 1] - begins[n] < dash + gap + 0.01 and begins[n + 1] + dash - begins[k] <= ONCE:
                n += 1
            result.append((*drawn(line, name, begins[k], begins[n] + dash), (begins[k] + begins[n] + dash) / 2))
            k = n + 1
    return result


def seen_at(path, tree, styles, allowed, close):
    """The strokes of the photo that belong to a line: [(from, to, name)] along it."""
    result = []
    for k in tree.query(path, predicate='dwithin', distance=close):
        stroke = tree.geometries[k]
        name = SAME.get(styles[k], styles[k])
        name = 'solid' if name in SOLIDS else name
        if name not in allowed or name == 'solid' and stroke.length < 8:
            continue
        ends = shapely.line_locate_point(path, shapely.points([stroke.coords[0], stroke.coords[-1]]))
        low, high = sorted(map(float, ends))
        if high - low < 0.7 * stroke.length or shapely.distance(path, stroke.interpolate(0.5, normalized=True)) > close:
            continue
        result.append((low, high, name))
    return result


def along(path, shapes, least=0.3):
    """Where a line leads through some ground: [(from, to)] along it."""
    result = []
    for shape in shapes:
        for part in shapely.get_parts(path.intersection(shape)):
            if part.geom_type == 'LineString' and part.length > least:
                ends = shapely.line_locate_point(path, shapely.points([part.coords[0], part.coords[-1]]))
                result.append((float(ends.min()), float(ends.max())))
    return result


def chosen(line, seen):
    """Which legs of a line in the middle of a small street are painted: those of which most was seen, and short ones in front of junctions. `seen` holds (from, to, metres of paint) for each leg."""
    result = []
    for low, high, metres, strokes in seen:
        if metres >= MOST * (high - low):
            result.append((low, high))
            continue
        # One that begins or ends at a junction, as far as it was seen.
        for begin, end in ((strokes[0][0], strokes[0][1]), (strokes[-1][0], strokes[-1][1])) if strokes else ():
            if end - begin >= SHORT and (begin < 6 or high - low - end < 6):
                result.append((low, low + end) if begin < 6 else (low + begin, high))
                break
    return result


def runs_of(pieces):
    """The streets of a chain that have a line, as long as it is the same one."""
    run = []
    for piece in [*pieces, None]:
        if piece is not None and piece.wanted and (not run or run[-1].sure == piece.sure and run[-1].what == piece.what):
            run.append(piece)
            continue
        if run:
            yield run
        run = [piece] if piece is not None and piece.wanted else []


def lanes_for_bicycles(network, marks):
    """Gives lanes for bicycles the width that the rules want, all along: what marking.py knows about their lines, corrected."""
    net, lines, count, long = rows.net(network), dict(marks['lines']), Counter(), 0.0
    for chain in rows.chains(network['edges'], [k for k, edge in enumerate(network['edges']) if wanted(edge)]):
        rules = {k: streets.wanted(network['edges'][k]) for k, _ in chain}
        for *border, pieces in rows.ruled(net, chain, rules):
            if border[0] != 'cycle':
                continue
            for run in runs_of(pieces):
                middles, more = [], []
                at = 0.0
                for piece in run:
                    sign = 1 if piece.offset > piece.edge['mid'] else -1
                    spans = [span for span in lines.get(piece.number, ({}, []))[0].get(piece.rules[0], []) if span[2] and span[3] is not None]
                    if spans:
                        s, offsets = np.asarray(spans[0][3], float), np.asarray(spans[0][4], float)
                        rule = piece.course(s) if callable(piece.course) else piece.course
                        wider = float(np.median(sign * (rule - offsets)))
                        if -BELIEVED[0] <= wider <= BELIEVED[1]:
                            middles.append(at + piece.length / 2)
                            more.append(min(max(wider, -NARROWER), WIDER))
                        else:
                            count['of another line'] += 1
                    at += piece.length
                    long += piece.length
                    count['lanes'] += 1
                at = 0.0
                for piece in run:
                    sign = 1 if piece.offset > piece.edge['mid'] else -1
                    s = np.linspace(0, piece.length, max(round(piece.length / 8), 1) + 1)
                    along_ = at + (piece.length - s if piece.turned else s)
                    offsets = (piece.course(s) if callable(piece.course) else np.full(len(s), float(piece.course))) - sign * (np.interp(along_, middles, more) if middles else 0.0)
                    known, beyond = lines.get(piece.number, ({}, []))
                    lines[piece.number] = {**known, piece.rules[0]: [(0.0, piece.length, 'seen', s, offsets, 0.0)]}, beyond
                    at += piece.length
    print('lanes for bicycles', dict(count), round(long / 1000, 1), 'km', flush=True)
    return {**marks, 'lines': lines}


def of_chain(chain):
    """Everything that is painted along streets that go on as each other, but for their borders: [(style, level, points)]."""
    edges = NET['edges']
    rules = {k: streets.wanted(edges[k]) for k, _ in chain}
    result, tally, told = [], Counter(), set()
    for *border, pieces in rows.ruled(NET, chain, rules):
        if border[0] == 'edge':
            continue
        for run in runs_of(pieces):
            result += of_run(run, tally, told)
    return result, tally, told


def of_run(run, tally, told):
    line, result = Line(run, LINES), []
    what, first = line.what, run[0]
    allowed = {'solid', *(name for piece in run for name in piece.names)}
    legs, total = [], 0.0
    for low, high, *waits in line.legs():
        path, stations = line.path(low, high)
        if path.length < 1:
            continue
        seen = seen_at(path, *SEEN, allowed, 1.2 if what == 'cycle' else CLOSE)
        for k in SEEN[0].query(path, predicate='dwithin', distance=1.3 if what == 'cycle' else 0.6):
            if shapely.distance(path, SEEN[0].geometries[k].interpolate(0.5, normalized=True)) < (1.3 if what == 'cycle' else 0.6):
                told.add(int(k))
        if path.length < BETWEEN and not any(waits) and sum(b - a for a, b, _ in seen) < 0.5 * path.length:
            # A few metres between two parts of the same junction.
            tally['inside junctions'] += path.length
            continue
        legs.append((low, high, waits, path, stations, seen))
        total += sum(b - a for a, b, _ in seen)
    if not legs:
        return result
    long = sum(leg[3].length for leg in legs)
    edge = max((piece.edge for piece in run), key=lambda edge: edge['rank'])
    if what == 'mid' and first.sure and total < NONE * long and (edge['rank'] <= 3 or edge['rank'] == 4 and edge['town']) or what == 'lane' and edge['round'] and total < MOST * long:
        # Not even a tenth was seen from one end to the other: a street that has none. The rules want one only on big roads, and none in roundabouts.
        tally['ways without'] += long
        return result
    if what == 'mid' and not first.sure:
        parts = chosen(line, [(low, high, sum(b - a for a, b, _ in seen), sorted(seen)) for low, high, *_, seen in legs])
        tally['small streets without'] += long - sum(high - low for low, high in parts)
        again = []
        for low, high in parts:
            path, stations = line.path(low, high)
            again.append((low, high, [waits for a, b, waits, *_ in legs if a <= low + 0.1 and high <= b + 0.1][0], path, stations, seen_at(path, *SEEN, allowed, CLOSE)))
        legs = again
    for low, high, waits, path, stations, seen in legs:
        big = max(piece.edge['rank'] for piece in run) >= 5
        double = max(len(piece.rules) for piece in run) > 1
        usual = SAME.get(first.name, first.name)
        if what == 'cycle':
            much = Counter()
            for a, b, name in seen:
                much[name] += b - a
            usual = 'cycle_solid' if usual == 'cycle_solid' else 'cycle_line'
            if sum(much.values()) > 0.25 * path.length:
                usual = 'cycle_solid' if much['solid'] > sum(much.values()) / 2 else 'cycle_line'
            seen = []
        broken = usual in PATTERNS
        solid = [min(BIG if big else SMALL, path.length / 2 if waits[0] and waits[1] else path.length) * wait for wait in waits] if what != 'cycle' else (0, 0)
        if double or not broken:
            parts = [('solid', [0.0, path.length])]
        else:
            parts = compose(path.length, seen, usual, solid)
        holes = along(path, [SHAPES['zones'].geometries[k] for k in SHAPES['zones'].query(path, predicate='intersects')])
        if what == 'cycle':
            holes += along(path, [SHAPES['mouths'].geometries[k] for k in SHAPES['mouths'].query(path, predicate='intersects')])
        elif what == 'mid':
            holes += along(path, [shapely.buffer(SHAPES['tracks'].geometries[k], 0.75, cap_style='flat') for k in SHAPES['tracks'].query(path, predicate='dwithin', distance=0.7)], 6.0)
        piece = line.piece_at((low + high) / 2)
        for beside in (-0.12, 0.12) if double else (0.0,):
            for style, part, middle in paint(path, holes, piece.solid, parts, beside):
                if part.length > 0.4:
                    at = float(np.interp(middle / path.length, np.linspace(0, 1, len(stations)), stations))
                    result.append((style, line.piece_at(at).edge['level'], shapely.get_coordinates(part).astype(np.float32)))
        tally[what] += path.length
        tally[what + ' that nobody saw'] += max(path.length - sum(b - a for a, b, _ in seen_at(path, *SEEN, allowed, 1.2 if what == 'cycle' else CLOSE)), 0)
    return result


NET, LINES, SEEN, SHAPES = {}, {}, (), {}


def along_streets(network, marks, zones, mouths):
    """All lines between lanes, in the middle and beside lanes for bicycles: [(style, level, points)], and what is left of those that marking.py has read along the streets."""
    global NET, LINES, SEEN, SHAPES
    NET, LINES = rows.net(network), marks['lines']
    strokes = [(style, level, shapely.LineString(np.asarray(points, float))) for style, level, points in marks['rows'] if len(points) > 1]
    SEEN = STRtree([line for *_, line in strokes]), [style for style, *_ in strokes]
    SHAPES = dict(zones=STRtree(zones), mouths=STRtree(mouths), tracks=NET['tracks'])
    streets_ = [k for k, edge in enumerate(network['edges']) if wanted(edge)]
    chains = rows.chains(network['edges'], streets_)
    result, tally, told = [], Counter(), set()
    with Pool(int(os.environ.get('WORKERS', 4))) as pool:
        for painted, count, known in pool.imap(of_chain, chains, chunksize=32):
            result += painted
            tally.update(count)
            told |= known
    # Broken lines at the borders of roads, across the mouths of others.
    left = [(style, level, shapely.get_coordinates(line)) for k, (style, level, line) in enumerate(strokes) if k not in told and style in PATTERNS]
    print(len(chains), 'ways, km of lines', {name: round(float(value) / 1000, 1) for name, value in tally.most_common()}, len(left), 'broken lines at borders', flush=True)
    return result, left


def borders(network, marks):
    """Lines at the edges of roads, where the rules want them, without holes other than those where other streets lead off: what marking.py knows about them, completed."""
    net, lines, more = rows.net(network), dict(marks['lines']), 0.0
    edges = network['edges']
    for chain in rows.chains(edges, [k for k, edge in enumerate(edges) if wanted(edge) and rows.goes(edge)]):
        rules = {k: streets.wanted(edges[k]) for k, _ in chain}
        for *border, pieces in rows.ruled(net, chain, rules):
            if border[0] != 'edge':
                continue
            for run in runs_of(pieces):
                if not run[0].sure:
                    continue
                open_ = [(low - 8, high + 8) for low, high, _ in rows.mouths(net, chain, run, border[1])]
                at = 0.0
                for piece in run:
                    known, beyond = lines.get(piece.number, ({}, []))
                    spans = []
                    for span in known.get(piece.rules[0], []):
                        low, high, style, places, *rest = span
                        if style is not None:
                            spans.append(span)
                            continue
                        if places is None:
                            # Nothing was seen from one end to the other, so the rules say where it lies.
                            s = np.linspace(0, piece.length, max(round(piece.length / 8), 1) + 1)
                            places, rest = s, [np.asarray(piece.course(s) if callable(piece.course) else np.full(len(s), float(piece.course))), 0.0]
                        free = [(at + piece.length - high, at + piece.length - low) if piece.turned else (at + low, at + high)]
                        for a, b in open_:
                            free = [(x, y) for u, v in free for x, y in ((u, min(v, a)), (max(u, b), v)) if y - x > 0.1]
                        cuts = [(at + piece.length - y, at + piece.length - x) if piece.turned else (x - at, y - at) for x, y in free if y - x > 3]
                        more += sum(y - x for x, y in cuts)
                        last = low
                        for x, y in sorted(cuts):
                            spans += [(last, x, None, places, *rest)] if x - last > 0.1 else []
                            spans.append((x, y, 'course', places, *rest))
                            last = y
                        spans += [(last, high, None, places, *rest)] if high - last > 0.1 else []
                    lines[piece.number] = {**known, **{k: sorted(spans, key=lambda span: span[0]) for k in piece.rules}}, beyond
                    at += piece.length
    print('lines at the edges of roads, km more than the photos show', round(more / 1000, 1), flush=True)
    return {**marks, 'lines': lines}


def beside_roads(numbers):
    """The lines at the edges of some streets, and what else was seen along them, as marking.py found it: two lists of (style, level, points)."""
    edges, zones, all_ = NET['edges'], SHAPES['zones'], SHAPES['all']
    result, more = [], []
    for index in numbers:
        edge = edges[index]
        known, beyond = LINES.get(index, ({}, []))
        line, level = edge['line'], edge['level']
        if edge['rank'] < 1 or line.length < 1.5 or not known and not beyond:
            continue
        near = zones.query(edge['axis'], predicate='dwithin', distance=edge['half']) if level == 0 else []
        free = shapely.union_all([zones.geometries[k] for k in near]) if len(near) else None
        seen = [(style, low, high, *rest) for spans in known.values() for low, high, style, *rest in spans if style not in (None, 'seen', 'course')] + list(beyond)
        for style, low, high, places, offsets, begin in seen:
            drawn_ = streets.beside(line, streets.Course(places, offsets), max(begin, 0.0), high)
            for part in shapely.get_parts(drawn_ if free is None or drawn_ is None else drawn_.difference(free)):
                if part is not None and part.geom_type == 'LineString' and part.length > 0.4:
                    more.append((style, level, shapely.get_coordinates(shapely.simplify(part, 0.03)).astype(np.float32)))
        sides = [(name, spans) for number, (name, what, _, _) in enumerate(streets.wanted(edge)) if what in ('left', 'right') and (spans := [span for span in known.get(number, []) if span[2] == 'course'])]
        if not sides or 6 in edge['control'] and line.length < 28:
            continue
        rank, half = edge['rank'], edge['half']
        others = [int(k) for k in all_.query(line, predicate='dwithin', distance=half + abs(edge['off']) + 9) if k != index and edges[k]['level'] == level and edges[k]['rank'] >= 1]
        open_ = [shapely.buffer(edges[k]['axis'], edges[k]['half'] - 0.2, cap_style='flat') for k in others if edges[k]['rank'] >= rank and not streets.goes_on(edge, edges[k]) and not (rank == 9 and edges[k]['rank'] == 9)]
        # Where a slip road leaves or joins, the line on its side is open.
        open_ += [shapely.buffer(edges[k]['axis'], edges[k]['half'] + 0.3, cap_style='flat') for k in others if rank == 9 and edges[k]['rank'] == 8 or rank in (5, 6, 7) and edges[k]['link'] and not edge['link']]
        hole = shapely.union_all([*open_, *([free] if free is not None else [])]) if open_ or free is not None else None
        for name, spans in sides:
            for low, high, _, places, offsets, *_ in spans:
                drawn_ = streets.beside(line, streets.Course(places, offsets), low, high)
                if drawn_ is not None:
                    result += [(name, level, shapely.get_coordinates(shapely.simplify(part, 0.03)).astype(np.float32)) for part in shapely.get_parts(drawn_ if hole is None else drawn_.difference(hole)) if part.geom_type == 'LineString' and part.length > 0.4]
    return result, more


def at_edges(network):
    """Runs `beside_roads` for all streets, after `along_streets`."""
    SHAPES['all'] = STRtree([edge['line'] for edge in network['edges']])
    numbers = [k for k in LINES if k < len(network['edges'])]
    result, more = [], []
    with Pool(int(os.environ.get('WORKERS', 4))) as pool:
        for lines, others in pool.imap(beside_roads, [numbers[k:k + 200] for k in range(0, len(numbers), 200)]):
            result += lines
            more += others
    print(len(result), 'lines at the edges of roads,', len(more), 'that no rule asks for', flush=True)
    return result, more


def border_at(index, what):
    """The line at one edge of a street: (its name, its distance to the right of the street as a function of the way)."""
    edge = NET['edges'][index]
    for number, (name, kind, offset, _) in enumerate(streets.wanted(edge)):
        if kind == what:
            spans = [span for span in LINES.get(index, ({}, []))[0].get(number, []) if span[3] is not None]
            return name, (lambda s: np.interp(s, spans[0][3], spans[0][4])) if spans else (lambda s: np.full(len(s), float(offset)))
    offset = edge['mid'] + edge['fore'] * edge['lane'] if what == 'right' else edge['mid'] - edge['back'] * edge['lane']
    return 'edge', lambda s: np.full(len(s), float(offset))


def outwards(index, end, what):
    """The line at one edge of a road, from a junction outwards, metre by metre, with how much asphalt lies beyond it: (name, points, metres of asphalt)."""
    points, more, long, name = [], [], 0.0, None
    known = set()
    while index not in known and long < WEDGE:
        known.add(index)
        edge = NET['edges'][index]
        s = np.arange(0, edge['line'].length + 0.01, 1.0)
        s = edge['line'].length - s if end else s
        own, course = border_at(index, what)
        name = name or own
        offsets = course(s)
        foot, right, _ = streets.frame(edge['line'], s)
        points.append(foot + right * offsets[:, None])
        more.append(edge['off'] + edge['half'] - offsets if what == 'right' else offsets - edge['off'] + edge['half'])
        long += edge['line'].length
        on = NET['next'].get((index, 1 - end))
        if on is None or not NET['edges'][on[0]]['oneway'] or NET['edges'][on[0]]['level'] != edge['level']:
            break
        index, end = on[0], end
    return name, np.concatenate(points), np.concatenate(more)


def asphalt(points):
    """Which places are grey on the photos, as asphalt and paint are: 1 or 0, not a number where nobody can see."""
    import junctions
    result = np.full(len(points), np.nan)
    for source, plain in enumerate(junctions.ASPHALT[CITY]):
        c = junctions.colours(points, source) / plain
        light = np.maximum(c.mean(axis=1), 0.05)
        red, blue = (c[:, 0] - c[:, 1]) / light, (c[:, 1] - c[:, 2]) / light
        grey = np.where(np.isfinite(c[:, 0]), (np.abs(red) < 0.055) & (blue < 0.075) & (blue > -0.2) & (light > 0.35), np.nan)
        # Leaves and shade hide it on one photo and not on the other.
        result = np.fmax(result, grey)
    return result


def wedges(network):
    """The ground between two roads of one direction where they part or meet: [(level, [(style, points)], [bars], ground)]. Fast roads have two lines there and slanted bars between them."""
    edges, arms = NET['edges'], NET['arms']
    result, tally = [], Counter()
    for node, list_ in arms.items():
        for end in (0, 1):
            own = [k for k, at in list_ if at == end and edges[k]['oneway'] and edges[k]['rank'] >= 5 and edges[k]['level'] >= 0 and not edges[k]['round'] and edges[k]['control'][end] in (0, 2, 3)]
            if len(own) != 2 or edges[own[0]]['level'] != edges[own[1]]['level'] or not any(edges[k]['rank'] >= 7 or edges[k]['link'] for k in own) or any(edges[k]['town'] and edges[k]['rank'] < 7 for k in own):
                continue
            turn = abs(math.remainder(edges[own[0]]['heads'][end] - edges[own[1]]['heads'][end], math.tau))
            if turn > 0.7:
                continue
            tally['places'] += 1
            # Which one lies on the left for those who drive there.
            there = [shapely.get_coordinates(edges[k]['line'].interpolate(min(30, edges[k]['line'].length) if end == 0 else max(edges[k]['line'].length - 30, 0)))[0] for k in own]
            ahead = np.array([math.cos(edges[own[0]]['heads'][end]), math.sin(edges[own[0]]['heads'][end])]) * (1 if end == 0 else -1)
            away = there[1] - there[0]
            left, right = own if ahead[0] * away[1] - ahead[1] * away[0] > 0 else own[::-1]
            (name, a, spare), (other, b, room) = outwards(left, end, 'right'), outwards(right, end, 'left')
            if len(a) < 10 or len(b) < 10:
                continue
            line = shapely.LineString(b)
            at = shapely.line_locate_point(line, shapely.points(a))
            near = shapely.get_coordinates(shapely.line_interpolate_point(line, at))
            way = np.gradient(a, axis=0) * (1 if end == 0 else -1)
            way /= np.maximum(np.hypot(*way.T), 1e-6)[:, None]
            gap = (near - a)[:, 1] * way[:, 0] - (near - a)[:, 0] * way[:, 1]
            free = spare + np.interp(at, np.arange(len(room)) * (line.length / max(len(room) - 1, 1)), room)
            wide = np.flatnonzero(gap > TIP)
            # From where on they never meet again.
            closed = np.flatnonzero(gap[:int(WEDGE)] <= TIP)
            tip = int(closed[-1]) + 1 if len(closed) else 0
            if not len(wide) or tip >= len(gap) - 4 or tip == 0 and gap[0] > 1.2:
                tally['never close' if tip == 0 else 'never apart'] += 1
                continue
            # It ends where the photo shows no asphalt any more, or where that of both roads ends if nobody can see it.
            last = min(tip + int(LONGEST), len(gap) - 1)
            across = np.array((0.2, 0.35, 0.5, 0.65, 0.8))[None, :, None]
            some = asphalt((a[tip:last + 1, None] * (1 - across) + near[tip:last + 1, None] * across).reshape(-1, 2)).reshape(-1, 5)
            share = ndimage.uniform_filter1d(np.where(np.isfinite(some), some, (gap[tip:last + 1] <= free[tip:last + 1])[:, None]).mean(axis=1), 3, mode='nearest')
            beyond = np.flatnonzero((share < 0.5) & (gap[tip:last + 1] > ROOM) | (gap[tip:last + 1] > WIDEST))
            stop = tip + int(beyond[0]) if len(beyond) else last
            if stop - tip < SHORTEST:
                tally['short'] += 1
                continue
            low, high = a[tip:stop + 1], near[tip:stop + 1]
            bars, middle = [], (low + high) / 2
            for k in range(int(np.argmax(gap[tip:stop + 1] >= ROOM)), len(low), 1):
                if gap[tip + k] < ROOM or bars and k - bars[-1][0] < BARS:
                    continue
                far = k + LEANS * gap[tip + k] / 2
                if far > len(low) - 1:
                    break
                foot = [np.array([np.interp(far, np.arange(len(side)), side[:, axis]) for axis in (0, 1)]) for side in (low, high)]
                bars.append((k, np.array([foot[0], middle[k], foot[1]])))
            level = edges[left]['level']
            result.append((level, [(name, low), (other, high)], [bar for _, bar in bars], shapely.Polygon(np.vstack((low, high[::-1])))))
            tally['wedges'] += 1
            tally['bars'] += len(bars)
    print('where fast roads part or meet', dict(tally), flush=True)
    return result
