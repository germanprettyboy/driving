"""Matches every bus of a working day to the streets it drives on and writes public/<city>/buses.json.

Sources: the timetable of local transport (gtfs/g.db, see gtfs.py; GTFS.de, data of DELFI e.V., CC BY 4.0), the streets of network.pickle, and the routes of the lines as they were mapped in OpenStreetMap
(ODbL). The timetable knows stops and minutes. Between two stops a bus takes the best way over the real streets, preferably those that its line is mapped on, and it stops on the right-hand side. Which bus of
a garage makes which trip is not public: a bus that ends where another one of its line starts a little later goes on as that one. Lines keep their numbers. Names of stops stay out of the game.

Streets have the numbers of one run of network.py: whenever that runs again, this has to run again as well."""
import json
import math
import os
import pickle
import sys
from collections import Counter, defaultdict
from multiprocessing import Pool

import duckdb
import numpy as np
import shapely
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from shapely import STRtree

from area import BOTTOM, CACHE, CITY, EAST, LAT, LEFT, LON, NORTH, OUT, PIXELS, RIGHT, TOP
from timetable import DAY, SOURCE, WEEKDAY

# Metres between a stop in the timetable and a street, how many places are tried for each stop, and how much worse than the best one they may be.
NEAR, MOST, WORSE = 60, 6, 90
# How far the search for a way goes: so many times as far as the stops are apart, and some metres more. If that finds nothing, it goes so far.
REACH, MORE, FAR = 2.0, 900, 16000
# What a metre costs on each kind of street, if it is not 1. Buses have streets of their own among the service ones.
PRICE = {'unclassified': 1.15, 'residential': 1.35, 'living_street': 2.2, 'service': 3.0, 'pedestrian': 4.0, 'parking_aisle': 7.0, 'driveway': 8.0, 'track': 9.0}
# The same where some line is mapped, and where the line itself is.
SOME, OWN = 0.8, 0.45
# Metres that a stop on the wrong side of a street costs, a turn, and a sharp one.
WRONG, TURN, SHARP = 45, 14, 220
# How long a bus may wait before it goes on as another trip, in s, and how far away that may begin, in m.
LAYOVER, AWAY = 1800, 350


def seconds(text):
    h, m, s = text.split(':')
    return int(h) * 3600 + int(m) * 60 + int(s)


def trips():
    """Every trip of the day: (line, [(stop, x, y, arrival, departure)]), in seconds after midnight. Where it leaves the area and comes back, it counts as two."""
    base = duckdb.connect(os.path.join(SOURCE, 'g.db'), read_only=True)
    rows = base.execute(f"""
        with act as (select service_id from calendar where start_date <= '{DAY}' and end_date >= '{DAY}' and {WEEKDAY} = '1'
                     except select service_id from calendar_dates where date = '{DAY}' and exception_type = '2'
                     union select service_id from calendar_dates where date = '{DAY}' and exception_type = '1')
        select r.route_short_name, t.trip_id, t.seq, t.stop_id, n.lat, n.lon, t.arrival_time, t.departure_time
        from times t join trips using (trip_id) join act using (service_id) join routes r using (route_id) join near n using (stop_id)
        where r.route_type in ('3', '700', '701', '702', '704', '705', '715', '800') and t.city = '{CITY}' order by t.trip_id, t.seq""").fetchall()
    found, last = [], None
    for name, trip, seq, stop, lat, lon, arrival, departure in rows:
        x, y = (lon - LON) * EAST, (LAT - lat) * NORTH
        if not (LEFT + 30 < x < RIGHT - 30 and TOP + 30 < y < BOTTOM - 30):
            continue
        if last != (trip, seq - 1):
            found.append((name.split(' ')[-1], []))
        found[-1][1].append((stop, x, y, seconds(arrival), seconds(departure)))
        last = (trip, seq)
    # The same trip may be in the timetable of two companies.
    seen, kept = set(), []
    for name, stops in found:
        key = (name, tuple(stop[1:4] for stop in stops))
        if len(stops) > 1 and key not in seen:
            seen.add(key)
            kept.append((name, stops))
    return kept


def mapped(edges, base):
    """Which lines are mapped on each street: {street: {line, ...}}."""
    lines = defaultdict(set)
    for _, tags, members in base['relations']:
        if tags.get('type') == 'route' and tags.get('route') in ('bus', 'trolleybus') and tags.get('ref'):
            for what, ref, role in members:
                if what == 'w' and not role.startswith(('platform', 'stop')):
                    lines[ref].add(tags['ref'].split(' ')[-1])
    ways = [(coords, lines[number]) for number, _, coords, tags in base['lines'] if number in lines and 'highway' in tags and tags['highway'] != 'platform' and len(coords) > 1]
    shapes = shapely.linestrings(np.concatenate([coords for coords, _ in ways]), indices=np.repeat(np.arange(len(ways)), [len(coords) for coords, _ in ways]))
    own = np.array([edge['line'] for edge in edges], dtype=object)
    middle = shapely.line_interpolate_point(own, 0.5, normalized=True)
    a, b = STRtree(shapes).query(middle, predicate='dwithin', distance=5)

    def heading(line, s):
        p, q = shapely.get_coordinates(shapely.line_interpolate_point(line, np.maximum(s - 1.5, 0))), shapely.get_coordinates(shapely.line_interpolate_point(line, s + 1.5))
        way = q - p
        return way / np.maximum(np.hypot(*way.T), 1e-6)[:, None]
    along = (heading(own[a], shapely.length(own[a]) / 2) * heading(shapes[b], shapely.line_locate_point(shapes[b], middle[a]))).sum(1)
    found = defaultdict(set)
    for street, way, fits in zip(a.tolist(), b.tolist(), (np.abs(along) > 0.94).tolist()):
        if fits:
            found[street] |= ways[way][1]
    return found


class Streets:
    """Streets as a graph of states: 2 * street is driving along its line, 2 * street + 1 against it."""

    def __init__(self, edges, lines):
        self.edges, self.lines = edges, lines
        self.length = np.repeat(shapely.length([edge['line'] for edge in edges]), 2)
        self.price = np.array([(1.0 if edge['bus'] else PRICE.get(edge['kind'], 1.0)) if not lines.get(k) else SOME for k, edge in enumerate(edges) for _ in (0, 1)])
        self.half = np.array([edge['half'] for edge in edges])
        # Tracks through the fields only where a line is mapped.
        self.open = np.array([not (way and edge['oneway']) and (k in lines or PRICE.get(edge['kind'], 1) < 9) for k, edge in enumerate(edges) for way in (0, 1)])
        start, end = defaultdict(list), defaultdict(list)
        heads, tails = np.zeros((len(self.length), 2)), np.zeros((len(self.length), 2))
        for k, edge in enumerate(edges):
            c = shapely.get_coordinates(edge['line'])
            for way in (0, 1):
                if not self.open[2 * k + way]:
                    continue
                p = c if way == 0 else c[::-1]
                start[edge['b' if way else 'a']].append(2 * k + way)
                end[edge['a' if way else 'b']].append(2 * k + way)
                for ends, points in ((heads, p), (tails, p[::-1])):
                    far = next((q for q in points[1:] if math.dist(points[0], q) > 5), points[-1])
                    d = math.dist(points[0], far) or 1
                    ends[2 * k + way] = (far - points[0]) / d
        a, b = [], []
        for node, come in end.items():
            for one in come:
                for other in start.get(node, ()):
                    # Nobody turns around on the spot.
                    if other >> 1 != one >> 1:
                        a.append(one)
                        b.append(other)
        self.a, self.b = np.array(a), np.array(b)
        turn = np.arccos(np.clip(-(tails[self.a] * heads[self.b]).sum(1), -1, 1))
        self.turn = np.where(turn > 2.4, SHARP, np.where(turn > 0.7, TURN, 0.0))
        self.tree_of = np.array([k for k, edge in enumerate(edges) if edge['level'] >= 0 and self.open[2 * k]])
        self.tree = STRtree([edges[k]['line'] for k in self.tree_of])
        self.costs = {}

    def cost(self, name):
        """What a metre costs for a line."""
        if name not in self.costs:
            price = self.price.copy()
            own = [k for k, lines in self.lines.items() if name in lines]
            price[np.array(own, dtype=int) * 2] = price[np.array(own, dtype=int) * 2 + 1] = OWN
            self.costs[name] = price, bool(own)
        return self.costs[name][0]

    def places(self, x, y):
        """Where a bus may stop for a place in the timetable: (state, metres from its start, cost)."""
        point = shapely.Point(x, y)
        found = []
        for k in self.tree_of[self.tree.query(point, predicate='dwithin', distance=NEAR)].tolist():
            edge = self.edges[k]
            line = edge['line']
            s = line.project(point)
            p, q = line.interpolate(max(s - 1, 0)), line.interpolate(min(s + 1, line.length))
            side = (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)
            away = max(line.distance(point) - self.half[k], 0) * 2.5 + (20 if self.price[2 * k] > 2 else 0)
            for way in (0, 1):
                if self.open[2 * k + way]:
                    # Seen by the driver the stop is on the right.
                    right = (side > 0) == (way == 0)
                    found.append((2 * k + way, s if way == 0 else line.length - s, away + (0 if right else WRONG)))
        found.sort(key=lambda place: place[2])
        return [place for place in found[:MOST] if place[2] <= found[0][2] + WORSE]


def ways_between(net, wanted, price):
    """The best ways for one line. `wanted` tells how many metres lie between two states: {state: {state: metres}}. Result: {(state, state): (cost of all streets behind the first one, [states])}."""
    size = len(net.length)
    graph = csr_matrix((net.length[net.b] * price[net.b] + net.turn + 0.01, (net.a, net.b)), shape=(size, size))
    found = {}
    left = {a: (max(to.values()) * REACH + MORE, set(to) - {a}) for a, to in wanted.items()}
    while left:
        sources = sorted(left, key=lambda a: left[a][0])
        again = {}
        for k in range(0, len(sources), 16):
            part = sources[k:k + 16]
            limit = left[part[-1]][0]
            cost, before = dijkstra(graph, indices=part, return_predecessors=True, limit=limit)
            for row, a in enumerate(part):
                for b in left[a][1]:
                    if np.isfinite(cost[row, b]):
                        way, state = [b], before[row, b]
                        while state != a:
                            way.append(int(state))
                            state = before[row, state]
                        found[a, b] = float(cost[row, b]), [a, *reversed(way)]
                    elif limit < FAR:
                        again.setdefault(a, (FAR, set()))[1].add(b)
        left = again
    return found


def between(net, ways, price, one, other):
    """Cost, metres and states from one place to another, None if there is no way."""
    (a, s, _), (b, t, _) = one, other
    if a == b and t >= s:
        return (t - s) * price[a], t - s, [a]
    if (a, b) not in ways:
        return None
    cost, states = ways[a, b]
    rest = net.length[a] - s
    return cost + rest * price[a] - (net.length[b] - t) * price[b], rest + sum(net.length[state] for state in states[1:-1]) + t, states


def match(net, ways, price, options):
    """The best place for each stop of a trip, or None."""
    chain, costs = [], [place[2] for place in options[0]]
    for before, after in zip(options, options[1:]):
        best = [(math.inf, -1)] * len(after)
        for j, other in enumerate(after):
            for i, one in enumerate(before):
                way = between(net, ways, price, one, other) if costs[i] < math.inf else None
                if way and way[1] > 15:
                    best[j] = min(best[j], (costs[i] + way[0] + other[2], i))
        costs = [cost for cost, _ in best]
        if min(costs) == math.inf:
            return None
        chain.append([i for _, i in best])
    k = costs.index(min(costs))
    result = [k]
    for came in reversed(chain):
        result.append(came[result[-1]])
    return [places[k] for places, k in zip(options, result[::-1])]


def followed(kept, patterns):
    """Which trip goes on as which: {trip: trip}. First those that keep their number, then those that go on as another line."""
    order = sorted(range(len(kept)), key=lambda k: kept[k][1][0][4])
    arrivals = sorted(range(len(kept)), key=lambda k: kept[k][1][-1][3])
    follows, taken = {}, set()
    for same in (True, False):
        waiting, pointer = defaultdict(list), 0
        for k in order:
            if k in taken:
                continue
            stops = kept[k][1]
            begin = stops[0][4]
            while pointer < len(arrivals) and kept[arrivals[pointer]][1][-1][3] <= begin - 60:
                other = arrivals[pointer]
                pointer += 1
                if other not in follows:
                    end = kept[other][1][-1]
                    key = patterns[kept[other][0]]['line'] if same else ''
                    waiting[key, int(end[1] // AWAY), int(end[2] // AWAY)].append(other)
            key = patterns[kept[k][0]]['line'] if same else ''
            column, row = int(stops[0][1] // AWAY), int(stops[0][2] // AWAY)
            best = None
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    list_ = waiting[key, column + dx, row + dy]
                    # Whoever has waited too long is on the way home.
                    while list_ and begin - kept[list_[0]][1][-1][3] > LAYOVER:
                        list_.pop(0)
                    for other in list_:
                        end = kept[other][1][-1]
                        if math.dist(end[1:3], stops[0][1:3]) <= AWAY and (best is None or end[3] < best[0]):
                            best = end[3], other, list_
            if best:
                best[2].remove(best[1])
                follows[best[1]] = k
                taken.add(k)
    return order, follows


def prepare(*own):
    global NET, SPOTS
    NET, SPOTS = own


def line(job):
    """All patterns of a line with the streets between their stops: (name, [(key, pattern or None)])."""
    name, keys = job
    net, price = NET, NET.cost(name)
    wanted = defaultdict(dict)
    for _, stops in keys:
        stops = [stop for stop in stops if SPOTS[stop[0]]]
        for one, other in zip(stops, stops[1:]):
            away = math.dist(one[1:3], other[1:3])
            for a, *_ in SPOTS[one[0]]:
                for b, *_ in SPOTS[other[0]]:
                    wanted[a][b] = max(wanted[a].get(b, 0), away)
    ways = ways_between(net, wanted, price)
    found = []
    for key, stops in keys:
        use = [k for k, stop in enumerate(stops) if SPOTS[stop[0]]]
        chain = match(net, ways, price, [SPOTS[stops[k][0]] for k in use]) if len(use) > 1 else None
        if chain is None:
            found.append((key, None))
            continue
        legs = [between(net, ways, price, one, other)[1:] for one, other in zip(chain, chain[1:])]
        straight = sum(math.dist(stops[a][1:3], stops[b][1:3]) for a, b in zip(use, use[1:]))
        found.append((key, dict(line=name, use=use, chain=chain, legs=legs, straight=straight, length=sum(leg[0] for leg in legs))))
    return name, found


def main():
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        edges = pickle.load(file)['edges']
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        base = pickle.load(file)
    day = trips()
    lines = mapped(edges, base)
    del base
    net = Streets(edges, lines)
    print(len(day), 'trips,', len(lines), 'streets with mapped lines,', len(net.a), 'turns', flush=True)

    shapes = {}
    for name, stops in day:
        shapes.setdefault((name, tuple(stop[0] for stop in stops)), stops)
    spots = {}
    for stops in shapes.values():
        for stop, x, y, *_ in stops:
            if stop not in spots:
                spots[stop] = net.places(x, y)
    print(len(shapes), 'patterns,', len(spots), 'stops,', sum(not places for places in spots.values()), 'of them far from any street', flush=True)

    of_line = defaultdict(list)
    for key, stops in shapes.items():
        of_line[key[0]].append((key, stops))
    patterns, number, lost = [], {}, Counter()
    # The longest ones first, so that no worker is left alone with one.
    jobs = sorted(of_line.items(), key=lambda item: -sum(len(stops) for _, stops in item[1]))
    with Pool(4, prepare, (net, spots)) as pool:
        for name, found in pool.imap_unordered(line, jobs):
            for key, pattern in found:
                if pattern is None:
                    lost[name] += 1
                    if '-v' in sys.argv:
                        print('no way', name, [tuple(round(v) for v in stop[1:3]) for stop in shapes[key]])
                    continue
                if '-v' in sys.argv and pattern['length'] > pattern['straight'] * 2 + 800:
                    print('odd way', name, len(key[1]), round(pattern['length']), 'm instead of', round(pattern['straight']), [tuple(round(v) for v in shapes[key][k][1:3]) for k in (0, -1)])
                number[key] = pattern
    # In an order that does not depend on who was faster.
    for key in sorted(number):
        patterns.append(number[key])
        number[key] = len(patterns) - 1
    print('patterns without a way', dict(lost), 'detour', np.percentile([p['length'] / max(p['straight'], 1) for p in patterns], (10, 50, 90, 99)).round(2), flush=True)

    kept = [(number[key], [stops[k] for k in patterns[number[key]]['use']]) for name, stops in day if (key := (name, tuple(stop[0] for stop in stops))) in number]
    order, follows = followed(kept, patterns)
    # From the last stop to where the next trip begins.
    pairs = {(kept[a][0], kept[b][0]) for a, b in follows.items()}
    wanted = defaultdict(dict)
    for a, b in pairs:
        wanted[patterns[a]['chain'][-1][0]][patterns[b]['chain'][0][0]] = AWAY
    ways = ways_between(net, wanted, net.price)
    joins = {}
    for a, b in sorted(pairs):
        way = between(net, ways, net.price, patterns[a]['chain'][-1], patterns[b]['chain'][0])
        if way and way[1] < 2500:
            joins[a, b] = way[1:]
    follows = {a: b for a, b in follows.items() if (kept[a][0], kept[b][0]) in joins}
    print(len(kept), 'trips of', len(kept) - len(follows), 'buses,', len(joins), 'ways to the next trip', flush=True)
    write(net, patterns, kept, order, follows, joins)


def write(net, patterns, kept, order, follows, joins):
    """What the game needs: streets by their numbers, px and seconds."""
    used = sorted({state >> 1 for pattern in patterns for _, states in pattern['legs'] for state in states} | {state >> 1 for _, states in joins.values() for state in states})
    index = {street: k + 1 for k, street in enumerate(used)}
    legs, known = [], {}

    def leg(one, other, states):
        key = (states[0], round(one[1] * PIXELS), round(other[1] * PIXELS), tuple(states))
        if key not in known:
            known[key] = len(legs)
            path = [index[state >> 1] * (-1 if state & 1 else 1) for state in states]
            legs.append([key[1], key[2], *path])
        return known[key]
    written, same = [], {}
    place = {}
    for k, pattern in enumerate(patterns):
        chain = pattern['chain']
        list_ = tuple(leg(one, other, states) for one, other, (_, states) in zip(chain, chain[1:], pattern['legs']))
        place[k] = same.setdefault((pattern['line'], list_), len(same))
        if place[k] == len(written):
            written.append(dict(line=pattern['line'], legs=list(list_)))
    links = {}
    for (a, b), (_, states) in joins.items():
        links[place[a], place[b]] = leg(patterns[a]['chain'][-1], patterns[b]['chain'][0], states)
    profiles, list_ = {}, []
    number = {k: n for n, k in enumerate(order)}
    for k in order:
        pattern, stops = kept[k]
        times = [stop[4] for stop in stops[:-1]] + [stops[-1][3]]
        # Minutes from stop to stop, in halves: nobody publishes more.
        steps = tuple(round((b - a) / 30) for a, b in zip(times, times[1:]))
        list_ += [place[pattern], profiles.setdefault(steps, len(profiles)), stops[0][4], number[follows[k]] if k in follows else -1]
    data = dict(about='Made by tools/munich/buses.py from GTFS.de, data of DELFI e.V., and OpenStreetMap. See README.md.',
                streets=np.diff(used, prepend=0).tolist(), lengths=[round(net.length[2 * street] * PIXELS) for street in used],
                legs=legs, patterns=written, links=[[a, b, k] for (a, b), k in sorted(links.items())], profiles=[list(steps) for steps in profiles], trips=list_)
    os.makedirs(OUT, exist_ok=True)
    text = json.dumps(data, separators=(',', ':'))
    with open(os.path.join(OUT, 'buses.json'), 'w') as file:
        file.write(text)
    print('written', len(text), 'bytes:', len(used), 'streets with', round(sum(net.length[2 * street] for street in used) / 1000), 'km,', len(legs), 'legs,', len(written), 'patterns,', len(profiles), 'profiles')


if __name__ == '__main__':
    main()
