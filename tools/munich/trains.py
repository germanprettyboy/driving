"""Matches every train of a working day to the tracks it runs on and writes public/<city>/trains.json: suburban, regional and long-distance trains, and the underground where it runs in the open.

Sources: https://download.gtfs.de/germany/rv_free/latest.zip and .../fv_free/latest.zip (GTFS.de, data of DELFI e.V., CC BY 4.0) for trains, gtfs/g.db (gtfs.py) for the underground, and the rails of
OpenStreetMap. The timetable knows stations and minutes. Between two stations a train takes the best way over the real switches: on the right-hand one of two tracks as everywhere in Germany, on main lines, and
long-distance trains beside the tracks of suburban ones where there are both. Which platform a train takes in a large station, and which vehicles run on a line, is not public: both are likely, not known.
Goods trains are in no public timetable. Names of stations stay out of the game."""
import csv
import io
import json
import math
import os
import pickle
import urllib.request
import zipfile
from collections import Counter, defaultdict

import duckdb
import numpy as np
import shapely
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from shapely import STRtree

import gates
import tracks as rails
from area import BOTTOM, CACHE, CITY, EAST, LAT, LEFT, LON, NORTH, OUT, RIGHT, ROOT, TOP
from timetable import DAY, SOURCE, WEEKDAY

FEEDS = {name: f'https://download.gtfs.de/germany/{name}_free/latest.zip' for name in ('rv', 'fv')}
# Metres between a station in the timetable and its tracks, and what a metre in between costs.
NEAR, AWAY = 420, 1.5
# What it costs to run on the left-hand track, for each metre and at all.
WRONG, CHANGE = 1.6, 300
# How much longer rails are than the straight way to a station beyond the map.
DETOUR = 1.12
# Seconds that a train stands before it starts its first trip and after it has ended its last one, and how long it waits at most for its next one: with longer breaks it leaves the platform for a siding.
EARLY, LATE, LAYOVER = 240, 420, {'S': 2400, 'R': 4500, 'F': 5400, 'U': 1500}
# A train that stands for so long may leave the way it came, which costs as much as so many metres.
TURN_TIME, TURN = 120, 2500
BOX = shapely.box(LEFT, TOP, RIGHT, BOTTOM)


def seconds(text):
    h, m, s = text.split(':')
    return int(h) * 3600 + int(m) * 60 + int(s)


def place(lat, lon):
    return (float(lon) - LON) * EAST, (LAT - float(lat)) * NORTH


def kind_of(route, name):
    """S for suburban, R for regional, F for long-distance trains, U for the underground."""
    if route == '1':
        return 'U'
    word = name.split(' ')[0].rstrip('0123456789')
    return 'S' if word == 'S' else 'F' if word in ('ICE', 'IC', 'EC', 'ECE', 'RJ', 'RJX', 'NJ', 'EN', 'TGV', 'FLX', 'D', 'WB', 'ES') else 'R'


def from_feed(name):
    """Trips of the model day in one of the feeds: (kind, line, [(stop, x, y, arrival, departure)])."""
    file = os.path.join(SOURCE, f'{name}.zip')
    if not os.path.exists(file):
        os.makedirs(SOURCE, exist_ok=True)
        urllib.request.urlretrieve(FEEDS[name], file + '.part')
        os.replace(file + '.part', file)
    with zipfile.ZipFile(file) as packed:
        def rows(table):
            if table + '.txt' in packed.namelist():
                with packed.open(table + '.txt') as source:
                    yield from csv.DictReader(io.TextIOWrapper(source, 'utf-8-sig'))
        active = {row['service_id'] for row in rows('calendar') if row['start_date'] <= DAY <= row['end_date'] and row[WEEKDAY] == '1'}
        for row in rows('calendar_dates'):
            if row['date'] == DAY:
                (active.add if row['exception_type'] == '1' else active.discard)(row['service_id'])
        routes = {row['route_id']: (row['route_type'], row['route_short_name'].strip()) for row in rows('routes')}
        stops = {row['stop_id']: place(row['stop_lat'], row['stop_lon']) for row in rows('stops')}
        trips = {row['trip_id']: routes[row['route_id']] for row in rows('trips') if row['service_id'] in active}
        found = defaultdict(list)
        for row in rows('stop_times'):
            if row['trip_id'] in trips:
                found[row['trip_id']].append((int(row['stop_sequence']), row['stop_id'], *stops[row['stop_id']], seconds(row['arrival_time']), seconds(row['departure_time'])))
    # Buses in place of trains have numbers of their own.
    return [(kind_of(*trips[trip]), trips[trip][1], [stop[1:] for stop in sorted(list_)]) for trip, list_ in sorted(found.items()) if trips[trip][0] in ('2', '100', '101', '102', '103', '106', '109')]


def underground():
    base = duckdb.connect(os.path.join(SOURCE, 'g.db'), read_only=True)
    rows = base.execute(f"""
        with act as (select service_id from calendar where start_date <= '{DAY}' and end_date >= '{DAY}' and {WEEKDAY} = '1'
                     except select service_id from calendar_dates where date = '{DAY}' and exception_type = '2'
                     union select service_id from calendar_dates where date = '{DAY}' and exception_type = '1')
        select r.route_short_name, t.trip_id, t.stop_id, n.lat, n.lon, t.arrival_time, t.departure_time
        from times t join trips using (trip_id) join act using (service_id) join routes r using (route_id) join near n using (stop_id)
        where r.route_type in ('1', '400', '401', '402') and t.city = '{CITY}' order by t.trip_id, t.seq""").fetchall()
    found = {}
    for name, trip, stop, lat, lon, arrival, departure in rows:
        found.setdefault(trip, ('U', name.split(' ')[-1], []))[2].append((stop, *place(lat, lon), seconds(arrival), seconds(departure)))
    return list(found.values())


def part_of(stops):
    """The part of a trip that has to do with the area: with the last station before it and the first one behind it. None if there is none."""
    inside = [LEFT < x < RIGHT and TOP < y < BOTTOM for _, x, y, *_ in stops]
    if any(inside):
        first, last = inside.index(True), len(inside) - 1 - inside[::-1].index(True)
        return stops[max(first - 1, 0):last + 2]
    for a, b in zip(stops, stops[1:]):
        if shapely.LineString((a[1:3], b[1:3])).intersects(BOX):
            return [a, b]
    return None


class Net:
    """Rails as a graph of tracks with a direction: state 2 * track runs along its line, 2 * track + 1 against it."""

    def __init__(self, items, crossings):
        self.tracks = rails.build(dict(trams=items))
        names = {}
        for track in self.tracks:
            names[track['refs'][0]], names[track['refs'][-1]] = track['a'], track['b']
        on = rails.ways_on(self.tracks, {names[ref] for ref in crossings if ref in names})
        self.length = np.repeat([track['line'].length for track in self.tracks], 2)
        # A piece of track belongs to the way it was cut from.
        own = {}
        for item in items:
            for a, b in zip(item['refs'], item['refs'][1:]):
                own[a, b] = own[b, a] = item
        self.items = [next((own[pair] for pair in zip(track['refs'], track['refs'][1:]) if pair in own), items[0]) for track in self.tracks]
        self.on = {2 * a + i: [(2 * b + k, turn) for (b, k), turn in list_] for (a, i), list_ in on.items()}
        self.arcs = [(2 * a + i, 2 * b + k, turn) for (a, i), list_ in on.items() for (b, k), turn in list_]
        heading = self.headings()
        self.wrong = np.array([heading[k] != 0 and heading[k] != (1 if way == 0 else -1) for k in range(len(self.tracks)) for way in (0, 1)])
        self.price = np.array([(1.0 + 0.3 * (1 - min(item['speed'] or 60, 160) / 160)) * {'yard': 3.0, 'spur': 3.0, 'siding': 1.4}.get(item['service'], 1.0) for item in self.items for _ in (0, 1)])
        self.weigh(np.ones(len(self.length)))

    def headings(self):
        """In which direction trains use each track: 1 along its line, -1 against it, 0 both ways. As it was mapped, or on the right-hand one of two tracks of a line, whose numbers tell which two belong together
        where four or six lie side by side. In a few places trains keep to the left, there only the map knows."""
        lines, count = [track['line'] for track in self.tracks], len(self.tracks)
        found = [1 if item['turned'] else {'forward': 1, 'backward': -1}.get(item['prefers'], 1 if item['oneway'] else 0) for item in self.items]
        main = [bool(item['ref']) and not item['service'] for item in self.items]
        near = [[] for _ in lines]
        for a, b, _ in self.arcs:
            if main[a // 2] and main[b // 2] and self.items[a // 2]['ref'] == self.items[b // 2]['ref']:
                same = 1 if a % 2 == b % 2 else -1
                near[a // 2].append((b // 2, same))
                near[b // 2].append((a // 2, same))

        def spread():
            # A track goes on as before and behind, where these agree.
            for _ in range(12):
                told = [{found[other] * same for other, same in list_ if found[other]} for list_ in near]
                for index, says in enumerate(told):
                    if not found[index] and len(says) == 1:
                        found[index] = says.pop()
        spread()
        tree = STRtree(lines)
        for index in range(count):
            line, ref = lines[index], self.items[index]['ref']
            if found[index] or not main[index]:
                continue
            vote, places = 0, max(int(line.length / 12), 1)
            for k in range(places):
                s = line.length * (k + 0.5) / places
                a, b = line.interpolate(max(s - 1, 0)), line.interpolate(min(s + 1, line.length))
                d = math.dist(a.coords[0], b.coords[0]) or 1
                fx, fy, x, y = (b.x - a.x) / d, (b.y - a.y) / d, (a.x + b.x) / 2, (a.y + b.y) / 2
                for side in (1, -1):
                    probe = shapely.LineString([(x - fy * side * 2.2, y + fx * side * 2.2), (x - fy * side * 7, y + fx * side * 7)])
                    if any(i != index and main[i] and self.items[i]['ref'] == ref for i in tree.query(probe, predicate='intersects')):
                        vote -= side
            found[index] = (vote > 0) - (vote < 0)
        spread()
        return found

    def weigh(self, factor):
        """Sets what a metre of every track costs, and forgets all ways."""
        self.cost = self.price * factor * np.where(self.wrong, 1 + WRONG, 1)
        a, b, turn = (np.array(column) for column in zip(*self.arcs))
        changes = self.wrong[b.astype(int)] & ~self.wrong[a.astype(int)]
        weight = self.cost[b.astype(int)] * self.length[b.astype(int)] + turn * 30 + CHANGE * changes + 0.01
        # Between two tracks there may be two ways, the cheaper one counts.
        order = np.argsort(-weight)
        best = {(int(a[k]), int(b[k])): weight[k] for k in order}
        keys = np.array(list(best))
        self.graph = csr_matrix((np.array(list(best.values())), (keys[:, 0], keys[:, 1])), shape=(len(self.length),) * 2)
        self.known = {}

    def prepare(self, states):
        """Looks up the ways from many tracks at once."""
        states = sorted(set(states) - set(self.known))
        for low in range(0, len(states), 64):
            part = states[low:low + 64]
            far, before = dijkstra(self.graph, indices=part, return_predecessors=True)
            for k, state in enumerate(part):
                self.known[state] = far[k].astype(np.float32), before[k].astype(np.int32)

    def way(self, a, b):
        """What it costs to get from one place (state, metres from where it begins) to another; None if there is no way."""
        if a[0] == b[0] and b[1] >= a[1]:
            return float((b[1] - a[1]) * self.cost[a[0]])
        self.prepare([a[0]])
        far, before = self.known[a[0]]
        if not np.isfinite(far[b[0]]) or a[0] == b[0]:
            return None
        cost = (self.length[a[0]] - a[1]) * self.cost[a[0]] + far[b[0]] - (self.length[b[0]] - b[1]) * self.cost[b[0]]
        return float(cost)

    def path(self, a, b):
        if a[0] == b[0] and b[1] >= a[1]:
            return [a[0]]
        states, before = [b[0]], self.known[a[0]][1]
        while states[-1] != a[0]:
            states.append(int(before[states[-1]]))
        return states[::-1]

    def far(self, a, b, path):
        """Metres between two places along a way."""
        return b[1] - a[1] if len(path) == 1 else float(self.length[a[0]] - a[1] + self.length[path[1:-1]].sum() + b[1])


def spots_of(net, base):
    """Where trains stop: every stop that was mapped on the rails, for both directions, as (state, metres, x, y)."""
    tags = {ref: tags for ref, _, _, tags in base['points'] if tags.get('railway') in ('stop', 'halt') or tags.get('public_transport') == 'stop_position' and tags.get('train') == 'yes'}
    found = []
    for index, track in enumerate(net.tracks):
        for ref in track['refs']:
            if ref in tags:
                x, y = net.where[ref]
                s = track['line'].project(shapely.Point(x, y))
                found += [(2 * index, s, x, y), (2 * index + 1, net.length[2 * index] - s, x, y)]
    return list(dict.fromkeys(found))


def exits_of(net):
    """Main tracks that end at the edge of the map: (state, metres, x, y, whether it leads out)."""
    count = Counter()
    for track in net.tracks:
        count[track['a']] += 1
        count[track['b']] += 1
    found = []
    inner = BOX.buffer(-150)
    for index, track in enumerate(net.tracks):
        if net.items[index]['service'] or net.items[index].get('tunnel'):
            continue
        for way, node, end in ((0, track['b'], -1), (1, track['a'], 0)):
            x, y = track['line'].coords[end]
            if count[node] == 1 and not inner.contains(shapely.Point(x, y)):
                found += [(2 * index + way, float(net.length[2 * index]), x, y, True), (2 * index + 1 - way, 0.0, x, y, False)]
    return found


def match(net, stops, spots, tree, exits, lines, begin=None, fixed={}, taken=None):
    """The way of a trip as one leg from each station to the next, the cheapest combination of all: (place where it starts, place where it ends, tracks). A place is (state, metres). `begin` holds the places where the
    train may already stand, `fixed` those of the train that it is coupled to, and `taken` tells what it costs to stop at a place at that time of the day."""
    options = []
    for k, (_, x, y, *_) in enumerate(stops):
        if k in fixed:
            near = [(fixed[k], 0.0)]
        elif k == 0 and begin:
            near = list(begin.items())
        elif LEFT < x < RIGHT and TOP < y < BOTTOM:
            near = [(spots[i][:2], math.dist((x, y), spots[i][2:]) * AWAY) for i in tree.query(shapely.Point(x, y), predicate='dwithin', distance=NEAR)]
            if not near:
                point = shapely.Point(x, y)
                for i in lines.query(point, predicate='dwithin', distance=120):
                    line = net.tracks[i]['line']
                    s = line.project(point)
                    near += [((2 * int(i), s), line.distance(point) * AWAY + 60), ((2 * int(i) + 1, line.length - s), line.distance(point) * AWAY + 60)]
            if taken:
                near = [(spot, cost + taken(spot, k)) for spot, cost in near]
        else:
            # Only the first and the last station may lie beyond the map.
            near = [(spot[:2], math.dist((x, y), spot[2:4]) * DETOUR) for spot in exits if spot[4] == (k > 0)]
        if not near:
            return None
        least = min(cost for _, cost in near)
        options.append([(spot, cost) for spot, cost in near if cost < least + 14000])
    costs, chain = {spot: (cost, spot) for spot, cost in options[0]}, []
    for k, list_ in enumerate(options[1:], 1):
        net.prepare([state for state, _ in costs])
        after, came = {}, {}
        for spot, away in list_:
            for before, (cost, _) in costs.items():
                way = net.way(before, spot)
                if way is not None and cost + way + away < after.get(spot, math.inf):
                    after[spot], came[spot] = cost + way + away, before
        if not after:
            return None
        chain.append((costs, came))
        costs = {spot: (cost, spot) for spot, cost in after.items()}
        if stops[k][4] - stops[k][3] >= TURN_TIME:
            # The driver may walk to the other end, as in stations where the tracks end.
            for (state, s), cost in after.items():
                other = state ^ 1, float(net.length[state] - s)
                if cost + TURN < costs.get(other, (math.inf,))[0]:
                    costs[other] = cost + TURN, (state, s)
    spot = min(after, key=after.get)
    legs = []
    for costs, came in reversed(chain):
        before = came[spot]
        legs.append((before, spot, net.path(before, spot)))
        spot = costs[before][1]
    return legs[::-1]


class Yard:
    """Which pieces of track are taken at stations, and when."""

    def __init__(self, net):
        self.net, self.taken, self.stands, self.where = net, defaultdict(list), {}, {}

    def corner(self, spot):
        if spot not in self.where:
            line, s = self.net.tracks[spot[0] // 2]['line'], spot[1]
            point = line.interpolate(s if spot[0] % 2 == 0 else line.length - s)
            self.where[spot] = point.x, point.y
        return self.where[spot]

    def stand(self, spot, half):
        """The pieces of track under a train that stands there: [(track, from, to)] in metres along each track's own line. Where its end would lie beyond the end of the rails it stands further on."""
        key = spot, round(half)
        if key not in self.stands:
            net, parts = self.net, []
            for state, s in (spot, reversed_(net, spot)):
                # From the middle ahead, and then from the middle back.
                rest, seen = half, set()
                while True:
                    whole = float(net.length[state])
                    end = min(s + rest, whole)
                    parts.append((state // 2, s, end) if state % 2 == 0 else (state // 2, whole - end, whole - s))
                    rest -= end - s
                    seen.add(state // 2)
                    on = [(turn, other) for other, turn in net.on[state] if other // 2 not in seen]
                    if rest <= 0.5 or not on:
                        break
                    state, s = min(on)[1], 0.0
            self.stands[key] = parts
        return self.stands[key]

    def clash(self, spot, half, begin, end, but=None):
        """Whether another train is in the way there at that time."""
        for track, low, high in self.stand(spot, half):
            for item in self.taken[track]:
                if item[0] is not but and item[1] < high + 4 and item[2] > low - 4 and item[0][0] < end and item[0][1] > begin:
                    return True
        return False

    def take(self, spot, half, begin, end):
        """Notes a train; its time may still be changed."""
        time = [begin, end]
        for track, low, high in self.stand(spot, half):
            self.taken[track].append((time, low, high))
        return time


def reversed_(net, spot):
    return spot[0] ^ 1, float(net.length[spot[0]] - spot[1])


def pace_of(kind):
    return {'S': 38.9, 'R': 44.0, 'F': 60.0, 'U': 22.2}[kind]


def least(metres, kind, ends):
    """Seconds that a train needs for a way at least, with a stop at so many of its ends."""
    top, pull = pace_of(kind), 0.75
    if ends == 0:
        return metres / top
    ramp = top * top / (2 * pull)
    if metres > ramp * ends:
        return metres / top + ends * top / (2 * pull)
    return ends * math.sqrt(2 * metres / ends / pull)


def times_of(net, kind, stops, legs):
    """Arrival and departure at every station, from the first departure on. Minutes of the timetable are whole ones, so that a train that cannot keep to them is up to one late; trains from and to places beyond the
    map pass its edge at the time that fits the rest of their way."""
    inside = [LEFT < stop[1] < RIGHT and TOP < stop[2] < BOTTOM for stop in stops]
    far = [net.far(a, b, path) for a, b, path in legs]
    whole = []
    for k, (a, b, path) in enumerate(legs):
        beyond = 0
        for end, spot in ((k, a), (k + 1, b)):
            if not inside[end]:
                p = net.tracks[spot[0] // 2]['line'].coords[-1 if (spot[0] % 2 == 0) == (spot[1] > 0) else 0]
                beyond += math.dist(p, stops[end][1:3]) * DETOUR
        whole.append(far[k] + beyond)
    dwell = 25 if kind in 'SU' else 45
    times = []
    leaves = stops[0][4]
    if not inside[0]:
        # The way to the edge of the map comes first.
        share = (whole[0] - far[0]) / max(whole[0], 1)
        if not inside[1]:
            share = share * math.dist(net.tracks[legs[0][0][0] // 2]['line'].coords[0 if legs[0][0][0] % 2 == 0 else -1], stops[0][1:3]) * DETOUR / max(whole[0] - far[0], 1)
        arrival = min(stops[1][3], stops[1][4] - dwell) if len(stops) > 2 else stops[1][3]
        leaves += (arrival - leaves) * share
    times.append((leaves, leaves))
    for k in range(1, len(stops)):
        last = k == len(stops) - 1
        due = stops[k][3] if last else min(stops[k][3], stops[k][4] - dwell)
        ends = int(inside[k - 1]) + int(inside[k])
        needed = least(far[k - 1], kind, ends)
        if not inside[k]:
            # Its own share of the way to the next station beyond.
            due = times[-1][1] + (stops[k][3] - times[-1][1]) * far[k - 1] / max(whole[k - 1] - (0 if inside[k - 1] else whole[k - 1] - far[k - 1] - math.dist(net.tracks[legs[k - 1][1][0] // 2]['line'].coords[-1 if legs[k - 1][1][0] % 2 == 0 else 0], stops[k][1:3]) * DETOUR), 1)
        arrival = max(due, times[-1][1] + needed)
        times.append((arrival, arrival if last else max(stops[k][4], arrival + min(dwell, 20))))
    return times


def extended(net, states, metres, back):
    """More track behind the first or ahead of the last of some states, as straight on as possible. Returns the states and how much track there is."""
    found, have = [], 0.0
    state = states[0] ^ 1 if back else states[-1]
    while have < metres:
        on = [(turn, other) for other, turn in net.on[state] if other not in found]
        if not on:
            break
        state = min(on)[1]
        found.append(state)
        have += float(net.length[state])
    return ([other ^ 1 for other in reversed(found)] if back else found), have


def runs_of(net, legs, inside, halves, shifts):
    """The way of a trip as one piece of track for each direction in which it runs, long enough for the whole train at both ends: [(states, middle of the train at each station from the start of the piece)].
    `halves` is half the length of all that stands there coupled, `shifts` how far ahead of its middle this train is."""
    runs, at = [], []
    for k, (a, b, path) in enumerate(legs):
        if k == 0 or legs[k - 1][1] != a:
            runs.append([list(path), [a[1], a[1] + net.far(a, b, path)], [k, k + 1]])
            continue
        run = runs[-1]
        assert run[0][-1] == path[0]
        run[0] += path[1:]
        run[1].append(run[1][-1] + net.far(a, b, path))
        run[2].append(k + 1)
    for states, places, numbers in runs:
        whole = float(net.length[states].sum())
        for back in (True, False):
            number = numbers[0] if back else numbers[-1]
            if not inside[number]:
                continue
            half = halves[number]
            room = places[0] if back else whole - places[-1]
            if room < half:
                more, have = extended(net, states, half - room, back)
                if back:
                    states[:0] = more
                    places[:] = [place + have for place in places]
                else:
                    states += more
                whole += have
                # Where the rails end the train stops earlier.
                short = half + 2 - (places[0] if back else whole - places[-1])
                if short > 0:
                    places[0 if back else -1] += short if back else -short
        at.append((tuple(states), tuple(place + shifts[number] for place, number in zip(places, numbers))))
    return at


def coupled(trips):
    """Which trips run together as one train for a while, because they leave and arrive at the same time at the same platforms, until one part turns off: {trip: {its station: [(other trip, station there)]}}, and
    the order of each group: {trip: rank}, the front one first."""
    legs, pairs = defaultdict(list), defaultdict(list)
    for n, (kind, _, stops) in enumerate(trips):
        for k, (a, b) in enumerate(zip(stops, stops[1:])):
            for m, j in legs[kind, a[4], b[3]]:
                other = trips[m][2]
                if m != n and all(math.dist(p[1:3], q[1:3]) < (60 if LEFT < p[1] < RIGHT and TOP < p[2] < BOTTOM else 500) for p, q in ((a, other[j]), (b, other[j + 1]))):
                    pairs[m, n].append((j, k))
            legs[kind, a[4], b[3]].append((n, k))
    mates, rank = defaultdict(lambda: defaultdict(set)), {}
    for (m, n), found in pairs.items():
        if len(found) < min(2, len(trips[m][2]) - 1, len(trips[n][2]) - 1):
            continue
        for j, k in found:
            for step in (0, 1):
                mates[m][j + step].add((n, k + step))
                mates[n][k + step].add((m, j + step))
    for n, places in mates.items():
        stops, first, last = trips[n][2], min(places), max(places)
        # The front part leaves first where they part, and was there first where they met.
        rank[n] = stops[last][4] if last < len(stops) - 1 else math.inf, stops[first][3] if first else 0, n
    return mates, rank


def chosen(rule, kind, line, number, second):
    """The vehicle of a train: which ones run on a line is known in general, not for every single train."""
    mix = next(rule['lines'][name] for name in ('U' if kind == 'U' else line, line.rstrip('0123456789 ab'), '*') if name in rule['lines'])
    hour = second / 3600 % 24
    if isinstance(mix, list):
        mix = mix[0 if 6 <= hour < 9.5 or 15 <= hour < 19 else 1 if 5 <= hour < 21 else 2]
    roll = (number * 0.6180339887 + sum(map(ord, line)) * 0.137) % 1 * sum(mix.values())
    for name, share in mix.items():
        roll -= share
        if roll < 0:
            break
    return name


def planned(net, kinds, mine, spots, exits, tree, lines, rule):
    """Every trip with its way, its times, its vehicle and the trip that follows: [dict]."""
    yard, ways, used = Yard(net), {}, np.zeros(len(net.length), dtype=bool)
    result, waiting, lost, moved, full, count = [], [], Counter(), 0, 0, 0
    lengths = {name: sum(sum(rule['units'][unit]['parts']) for unit in units) for name, units in rule['trains'].items()}
    single = {name: min((other for other, list_ in rule['trains'].items() if set(list_) == set(units)), key=lambda other: len(rule['trains'][other])) for name, units in rule['trains'].items() if len(set(units)) == 1}
    # Where suburban trains have tracks of their own, all others run beside them.
    for kind in kinds:
        if kind == 'S':
            for _, name, stops in (trip for trip in mine if trip[0] == 'S'):
                key = name, tuple(stop[0] for stop in stops)
                if key not in ways:
                    ways[key] = match(net, stops, spots, tree, exits, lines)
                    for _, _, path in ways[key] or ():
                        used[path] = True
    prices = {'S': np.ones(len(used)), 'U': np.ones(len(used)), 'R': np.where(used, 1.35, 1.0), 'F': np.where(used, 1.35, 1.0)}
    for group in (('S',), ('R', 'F'), ('U',)):
        if not set(group) & set(kinds):
            continue
        net.weigh(prices[group[0]])
        waiting, ways = [], {}
        trips = sorted((trip for trip in mine if trip[0] in group), key=lambda trip: (trip[2][0][4], trip[1]))
        mates, rank = coupled(trips)
        done, together = {}, {}
        for n, (kind, name, stops) in enumerate(trips):
            inside = [LEFT < stop[1] < RIGHT and TOP < stop[2] < BOTTOM for stop in stops]
            start = stops[0][4]
            waiting = [trip for trip in waiting if start - trip['ends'] < LAYOVER[trip['kind']]]
            count += 1
            before, begin, vehicle, mine_ = None, None, chosen(rule, kind, name, count, start), mates.get(n, {})
            if mine_:
                # Parts of a train are of the same kind, and each is as short as can be.
                vehicle = together.get(n) or single.get(vehicle, 'regional-4' if kind == 'R' else 'express')
                pending = [n]
                while pending:
                    other = pending.pop()
                    if other not in together:
                        together[other] = vehicle
                        pending += [m for list_ in mates[other].values() for m, _ in list_]
            if inside[0] and 0 not in mine_:
                fits = [trip for trip in waiting if start - trip['ends'] >= 100 and trip['kind'] == kind and math.dist(yard.corner(trip['last']), stops[0][1:3]) < NEAR]
                fits = [trip for trip in fits if trip['line'] == name] or ([trip for trip in fits if start - trip['ends'] < 1500] if kind == 'S' else [])
                # The one that waits longest, if nobody else needs its platform until then.
                before = next((trip for trip in sorted(fits, key=lambda trip: trip['ends']) if not (mine_ and trip['vehicle'] != vehicle) and not yard.clash(trip['last'], lengths[trip['vehicle']] / 2, trip['ends'], start + 40, trip['item'])), None)
            if before:
                begin, vehicle = {reversed_(net, before['last']): 0.0, before['last']: 4000.0}, before['vehicle']
            fixed = {k: done[m][0][j] for k, list_ in mine_.items() for m, j in list_ if m in done}
            key = kind, name, tuple(stop[0] for stop in stops), None if before is None else before['last']
            if key not in ways or fixed:
                ways[key] = match(net, stops, spots, tree, exits, lines, begin=begin, fixed=fixed)
            legs = ways[key]
            if legs is None and before:
                before, begin, vehicle = None, None, chosen(rule, kind, name, count, start)
                legs = match(net, stops, spots, tree, exits, lines, fixed=fixed)
            if legs is None:
                lost[kind, name] += 1
                continue
            own, length = before['item'] if before else None, lengths[vehicle]
            # How long the train is with all that is coupled to it at each station, and how far ahead of the middle this part is.
            halves, shifts = [length / 2] * len(stops), [0.0] * len(stops)
            for k, list_ in mine_.items():
                row = sorted([rank[n]] + [rank[m] for m, _ in list_])
                halves[k] = len(row) * length / 2
                shifts[k] = halves[k] - length * (row.index(rank[n]) + 0.5)

            def span(k):
                """From when to when a train is at a station."""
                return stops[k][3] - (EARLY if k == 0 else 50), stops[k][4] + (LATE if k == len(stops) - 1 else 50)

            def blocked(spot, k):
                return inside[k] and k not in fixed and yard.clash(spot, halves[k], *span(k), own)
            places = [legs[0][0]] + [leg[1] for leg in legs]
            if any(blocked(place, k) for k, place in enumerate(places)):
                other = match(net, stops, spots, tree, exits, lines, begin=begin, fixed=fixed, taken=lambda spot, k: 9000 * blocked(spot, k))
                if other:
                    legs, moved = other, moved + 1
                    places = [legs[0][0]] + [leg[1] for leg in legs]
                full += sum(blocked(place, k) for k, place in enumerate(places))
            times = times_of(net, kind, stops, legs)
            for k, list_ in mine_.items():
                for m, j in list_:
                    if m in done and (m, j + 1) in mine_.get(k + 1, ()):
                        times[k] = times[k][0], done[m][1][j][1]
                        times[k + 1] = done[m][1][j + 1][0], max(times[k + 1][1], done[m][1][j + 1][0])
            done[n] = places, times
            trip = dict(kind=kind, line=name, vehicle=vehicle, start=times[0][1], ends=times[-1][0], times=[(a - times[0][1], b - times[0][1]) for a, b in times], last=places[-1], next=-1, inside=inside, legs=legs,
                        runs=runs_of(net, legs, inside, halves, shifts))
            items = [yard.take(place, halves[k], *span(k)) if inside[k] and k not in fixed else None for k, place in enumerate(places)]
            trip['item'] = items[-1]
            if before:
                before['next'] = trip
                before['item'][1] = max(before['item'][1], start + 40)
                waiting.remove(before)
            if inside[-1] and len(stops) - 1 not in mine_:
                waiting.append(trip)
            result.append(trip)
        print(group, 'trips in coupled trains', len(mates), Counter(trips[n][1] for n in mates).most_common(12), flush=True)
    print('trips', Counter(trip['kind'] for trip in result), 'without a way', dict(lost), 'to another platform', moved, 'no free platform', full, 'that go on', sum(trip['next'] != -1 for trip in result), flush=True)
    return result


def chained(net, plans):
    """Tracks that are always used together become one. Returns their lines with levels, and for each state (chain, way, metres before it in the chain along its own direction)."""
    used, partners = set(), defaultdict(set)
    for plan in plans:
        for states, _ in plan['runs']:
            used.update(state // 2 for state in states)
            for a, b in zip(states, states[1:]):
                partners[a].add(b)
                partners[b ^ 1].add(a ^ 1)
    level = [max(min(item['level'], 1), -1) for item in net.items]

    def on(state):
        """The only state that ever comes after one, if that one never comes after another."""
        if len(partners[state]) != 1:
            return None
        other = next(iter(partners[state]))
        return other if partners[other ^ 1] == {state ^ 1} and level[other // 2] == level[state // 2] and other // 2 != state // 2 else None
    chains, place = [], {}
    for track in sorted(used):
        if 2 * track in place:
            continue
        # Back to its beginning, and from there to its end.
        state, seen = 2 * track + 1, {track}
        while (other := on(state)) is not None and other // 2 not in seen:
            state = other
            seen.add(state // 2)
        row = [state ^ 1]
        while (other := on(row[-1])) is not None and other // 2 not in {s // 2 for s in row}:
            row.append(other)
        whole = float(net.length[row].sum())
        at, corners = 0.0, []
        for state in row:
            c = shapely.get_coordinates(net.tracks[state // 2]['line'])
            corners += (c if state % 2 == 0 else c[::-1])[1 if corners else 0:].tolist()
            place[state] = len(chains), 1, at
            place[state ^ 1] = len(chains), -1, whole - at - float(net.length[state])
            at += float(net.length[state])
        chains.append((level[row[0] // 2], shapely.LineString(corners)))
    return chains, place


def main():
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        network = pickle.load(file)
    above = network['rails']
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        base = pickle.load(file)
    with open(os.path.join(ROOT, 'data', 'trains.json')) as file:
        rule = json.load(file)
    rule['lines'] = rule[CITY]
    tags = {number: tags for number, _, _, tags in base['lines'] if 'railway' in tags}
    box = shapely.box(LEFT - 300, TOP - 300, RIGHT + 300, BOTTOM + 300)
    known, below = {item['id'] for item in above}, []
    for number, refs, coords, tag in base['lines']:
        if number not in known and tag.get('railway') in ('rail', 'light_rail', 'subway') and (tag.get('tunnel') not in (None, 'no') or tag.get('layer', '0').startswith('-')) and shapely.LineString(coords).intersects(box):
            speed = tag.get('maxspeed', '')
            below.append(dict(line=shapely.LineString(coords), level=-1, refs=refs, id=number, service=tag.get('service', ''), speed=float(speed) if speed.isdigit() else 80.0, tunnel=True, oneway=tag.get('oneway') == 'yes',
                              turned=False))
    for item in above + below:
        item['ref'], item['prefers'] = tags[item['id']].get('ref'), tags[item['id']].get('railway:preferred_direction')
    crossings = {ref for ref, _, _, tag in base['points'] if tag.get('railway') == 'railway_crossing'}
    trips = [trip for name in FEEDS for trip in from_feed(name)]
    if CITY == 'munich':
        trips += underground()
    day = [(kind, name, part) for kind, name, stops in trips for part in (part_of(stops),) if part and len(part) > 1]
    print('trips', Counter(kind for kind, *_ in day), 'lines', Counter(name for kind, name, _ in day if kind != 'U').most_common(80), flush=True)

    patterns, profiles, rows, tracks, order = {}, {}, [], [], []
    for kinds, types in ((('S', 'R', 'F'), ('rail', 'light_rail')), (('U',), ('subway',))):
        items = [item for item in above + below if tags[item['id']]['railway'] in types and item['line'].length > 0.001]
        mine = [trip for trip in day if trip[0] in kinds]
        if not mine or not items:
            continue
        net = Net(items, crossings)
        net.where = {ref: c for item in items for ref, c in zip(item['refs'], shapely.get_coordinates(item['line']).tolist())}
        spots, exits = spots_of(net, base), exits_of(net)
        print(len(net.tracks), 'tracks', len(spots) // 2, 'stops on rails', len(exits) // 2, 'exits', flush=True)
        tree, lines = STRtree(shapely.points([spot[2:] for spot in spots])), STRtree([track['line'] for track in net.tracks])
        plans = planned(net, kinds, mine, spots, exits, tree, lines, rule)
        order += [(net, plans)]
        chains, place = chained(net, plans)
        first = len(tracks)
        tracks += chains
        for plan in plans:
            runs = []
            for states, places in plan['runs']:
                path, before = [], place[states[0]][2]
                for state in states:
                    chain, way, _ = place[state]
                    number = (first + chain + 1) * way
                    if not path or path[-1] != number:
                        path.append(number)
                runs.append((tuple(path), tuple(round((before + at) * 20) for at in places)))
            pattern = plan['line'], tuple(runs), int(plan['inside'][0]), int(plan['inside'][-1])
            profile = tuple(round(v) for pair in plan['times'] for v in pair)
            plan['row'] = [patterns.setdefault(pattern, len(patterns)), profiles.setdefault(profile, len(profiles)), round(plan['start']), plan['vehicle']]
            rows.append(plan)
    rows.sort(key=lambda plan: plan['row'][2])
    number = {id(plan): k for k, plan in enumerate(rows)}
    vehicles = sorted({plan['vehicle'] for plan in rows})
    found = []
    for level, line in tracks:
        c = np.round((shapely.get_coordinates(shapely.simplify(line, 0.05)) - (LEFT, TOP)) * 20).astype(int)
        c = c[np.concatenate(([True], (np.diff(c, axis=0) != 0).any(axis=1)))]
        found.append([level, *c[0].tolist(), *np.diff(c, axis=0).ravel().tolist()])
    data = dict(kinds=vehicles, tracks=found, ways=[dict(line=line, runs=[dict(path=list(path), stops=list(places)) for path, places in runs], ends=[a, b]) for line, runs, a, b in patterns], profiles=[list(p) for p in profiles],
                trips=[v for plan in rows for v in (*plan['row'][:3], vehicles.index(plan['vehicle']), -1 if plan['next'] == -1 else number[id(plan['next'])])], gates=gates.find(base, network))
    file = os.path.join(OUT, 'trains.json')
    with open(file, 'w') as out:
        json.dump(data, out, separators=(',', ':'))
    print(len(rows), 'trips', len(patterns), 'ways', len(profiles), 'profiles', len(tracks), 'tracks', round(sum(line.length for _, line in tracks) / 1000), 'km', sum(len(t) // 2 for t in found), 'corners', os.path.getsize(file), 'bytes', Counter(plan['vehicle'] for plan in rows), flush=True)
    with open(os.path.join(CACHE, 'train-ways.pickle'), 'wb') as file:
        pickle.dump(order, file)


if __name__ == '__main__':
    main()
