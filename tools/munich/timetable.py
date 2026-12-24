"""Matches every tram of a working day to the rails it runs on and writes public/<city>/trams.json.

Source is the timetable of Germany's local transport, https://download.gtfs.de/germany/nv_free/latest.zip (GTFS.de, data of DELFI e.V., CC BY 4.0), unpacked into <cache>/../gtfs.
Lines keep their numbers. Names of stops stay out of the game."""
import heapq
import json
import math
import os
import pickle
import sys
from collections import Counter, defaultdict

import duckdb
import numpy as np
import shapely
from shapely import STRtree

import tracks as rails
from area import BOTTOM, CACHE, CITY, EAST, LAT, LEFT, LON, NORTH, OUT, RIGHT, TOP

# A Tuesday outside of holidays.
DAY, WEEKDAY = '20270112', 'tuesday'
SOURCE = os.path.join(os.path.dirname(CACHE), 'gtfs')
# Trams with a cab at one end only turn around in loops.
ONE_ENDED = CITY == 'munich'
# Metres between a stop in the timetable and a place on the rails, and between two stops.
NEAR, FAR = 130, 9000
PAUSE = 15


def trips():
    """Every trip of the day: (line, [(stop, x, y, arrival, departure)]), in seconds after midnight."""
    file = os.path.join(SOURCE, 'g.db')
    c = duckdb.connect(file, read_only=True)
    rows = c.execute(f"""
        with act as (select service_id from calendar where start_date <= '{DAY}' and end_date >= '{DAY}' and {WEEKDAY} = '1'
                     except select service_id from calendar_dates where date = '{DAY}' and exception_type = '2'
                     union select service_id from calendar_dates where date = '{DAY}' and exception_type = '1')
        select r.route_short_name, t.trip_id, t.seq, t.stop_id, n.lat, n.lon, t.arrival_time, t.departure_time
        from times t join trips using (trip_id) join act using (service_id) join routes r using (route_id) join near n using (stop_id)
        where r.route_type in ('0', '900') and t.city = '{CITY}' order by t.trip_id, t.seq""").fetchall()

    def seconds(text):
        h, m, s = text.split(':')
        return int(h) * 3600 + int(m) * 60 + int(s)
    found, last = [], None
    for name, trip, seq, stop, lat, lon, arrival, departure in rows:
        x, y = (lon - LON) * EAST, (LAT - lat) * NORTH
        if not (LEFT - 100 < x < RIGHT + 100 and TOP - 100 < y < BOTTOM + 100):
            continue
        # Where a trip leaves the area, what comes back is a trip of its own.
        if last != (trip, seq - 1):
            found.append((name.split(' ')[-1], []))
        found[-1][1].append((stop, x, y, seconds(arrival), seconds(departure)))
        last = (trip, seq)
    return [(name, stops) for name, stops in found if len(stops) > 1]


class Net:
    """The rails as a graph of tracks with a direction."""

    def __init__(self, tracks, crossings):
        self.tracks = tracks
        self.lengths = [track['line'].length for track in tracks]
        self.on = rails.ways_on(tracks, crossings)
        self.known = {}

    def against(self, state):
        heading = self.tracks[state[0]]['heading']
        return heading != 0 and heading != (1 if state[1] == 0 else -1)

    def reach(self, place):
        """Cheapest ways from a place (track, direction, distance from the start of the track in that direction) to every track: cost and length up to its start, and the state before."""
        if place in self.known:
            return self.known[place]
        track, way, s = place
        first = (track, way)
        best, before, length = {}, {}, {}
        queue = []
        rest = self.lengths[track] - s
        for other, turn in self.on[first]:
            heapq.heappush(queue, (rest + turn * 12 + (400 if self.against(other) else 0), rest, other, None))
        while queue:
            cost, far, state, came = heapq.heappop(queue)
            if state in best:
                continue
            best[state], length[state], before[state] = cost, far, came
            more = self.lengths[state[0]]
            if far + more > FAR:
                continue
            for other, turn in self.on[state]:
                if other not in best:
                    wrong = 2.0 * self.lengths[other[0]] + 60 if self.against(other) else 0
                    heapq.heappush(queue, (cost + more + turn * 12 + wrong, far + more, other, state))
        self.known[place] = best, length, before
        return self.known[place]

    def way(self, a, b):
        """Cost, length and the tracks from place to place; None if there is no way."""
        if a[:2] == b[:2] and b[2] >= a[2]:
            return b[2] - a[2], b[2] - a[2], [a[:2]]
        best, length, before = self.reach(a)
        state = b[:2]
        if state not in best:
            return None
        states = []
        while state is not None:
            states.append(state)
            state = before[state]
        return best[b[:2]] + b[2], length[b[:2]] + b[2], [a[:2], *reversed(states)]


def places(net, base):
    """Where trams stop: every stop that was mapped on the rails, for both directions of its track."""
    tags = {ref: tags for ref, _, _, tags in base['points'] if tags.get('railway') in ('tram_stop', 'stop') or tags.get('public_transport') == 'stop_position'}
    found = []
    for index, track in enumerate(net.tracks):
        for ref, (x, y) in track['corners']:
            if ref in tags:
                s = track['line'].project(shapely.Point(x, y))
                for way in (0, 1):
                    if not net.against((index, way)):
                        found.append(((index, way, s if way == 0 else net.lengths[index] - s), x, y))
    return found


def match(net, stops, tree, spots, lines):
    """The way of a trip along its stops: the shortest one that passes places close to all of them."""
    options = []
    for _, x, y, *_ in stops:
        point = shapely.Point(x, y)
        near = [(spots[k][0], math.dist((x, y), spots[k][1:])) for k in tree.query(point, predicate='dwithin', distance=NEAR)]
        if not near:
            for k in lines.query(point, predicate='dwithin', distance=60):
                line = net.tracks[k]['line']
                s = line.project(point)
                near += [((int(k), way, s if way == 0 else net.lengths[k] - s), line.distance(point) + 25) for way in (0, 1) if not net.against((k, way))]
        options.append(near)
    chain = []
    costs = {place: away for place, away in options[0]}
    for k in range(1, len(options)):
        after, came = {}, {}
        for place, away in options[k]:
            for before, cost in costs.items():
                way = net.way(before, place)
                if way and way[1] > 40 and cost + way[0] + away * 1.5 < after.get(place, math.inf):
                    after[place], came[place] = cost + way[0] + away * 1.5, before
        if not after:
            return None
        chain.append(came)
        costs = after
    place = min(costs, key=costs.get)
    way = [place]
    for came in reversed(chain):
        way.append(came[way[-1]])
    return way[::-1]


def joined(net, chain):
    """Tracks from the first to the last stop, and the distance of every stop from the start of the first one."""
    states, stops = [chain[0][:2]], [chain[0][2]]
    for a, b in zip(chain, chain[1:]):
        _, length, way = net.way(a, b)
        states += way[1:]
        stops.append(stops[-1] + length)
    return states, stops


def longer(net, states, need, back):
    """More track in front of a way, or behind it, straight on. Returns the states and how much was added."""
    added = []
    here = states[0] if back else states[-1]
    far = 0
    while far < need:
        options = [other for other, turn in sorted(net.on[(here[0], 1 - here[1])] if back else net.on[here], key=lambda item: item[1])]
        if back:
            options = [(other, 1 - way) for other, way in options]
        options = [state for state in options if not net.against(state)] or options
        options = [state for state in options if state not in added and state not in states]
        if not options:
            break
        here = options[0]
        added.append(here)
        far += net.lengths[here[0]]
    return (added[::-1] + states if back else states + added), far


def platform(net, place, tree, shapes):
    """Where the platform beside a stop begins and ends, measured from the stop along the way of the tram."""
    track, way, s = place
    line = net.tracks[track]['line']
    c = shapely.get_coordinates(line)
    if way:
        line = shapely.LineString(c[::-1])
    p, q = line.interpolate(max(s - 1, 0)), line.interpolate(min(s + 1, line.length))
    d = math.dist(p.coords[0], q.coords[0]) or 1
    fx, fy = (q.x - p.x) / d, (q.y - p.y) / d
    here = line.interpolate(s)
    best = None
    for k in tree.query(here, predicate='dwithin', distance=6):
        r = shapely.get_coordinates(shapes[k]) - (here.x, here.y)
        along, across = r[:, 0] * fx + r[:, 1] * fy, r[:, 1] * fx - r[:, 0] * fy
        close = np.abs(across) < 7
        if close.sum() < 2:
            continue
        low, high = along[close].min(), along[close].max()
        # On the right, where the doors are; long enough for a tram, not a whole square.
        score = (0 if np.median(across[close]) > 0 else 6) + abs(np.median(across[close]))
        if 12 < high - low < 130 and low < 12 and high > -12 and (best is None or score < best[0]):
            best = (score, float(low), float(high))
    return best[1:] if best else (-16.0, 16.0)


def smooth(stops, times):
    """Departures that a tram can keep to: the timetable, at least as much later as it takes to drive from stop to stop."""
    result = [times[0]]
    for k in range(1, len(stops)):
        result.append(max(times[k], result[-1] + (stops[k] - stops[k - 1]) / 11.5 + 9 + PAUSE))
    return [round(v - times[0]) for v in result]


def kinds():
    """Which vehicles run on which line, from data/trams.json."""
    with open(os.path.join(os.path.dirname(OUT), '..', 'data', 'trams.json')) as file:
        return json.load(file)[CITY]


def main():
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        network = pickle.load(file)
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        base = pickle.load(file)
    trams = network['trams']
    tracks = rails.build(dict(trams=trams))
    where = {ref: c for tram in trams for ref, c in zip(tram['refs'], shapely.get_coordinates(tram['line']))}
    names = {}
    for track in tracks:
        track['corners'] = [(ref, where[ref]) for ref in track['refs']]
        names[track['refs'][0]], names[track['refs'][-1]] = track['a'], track['b']
    crossings = {names[ref] for ref, _, _, tags in base['points'] if tags.get('railway') == 'railway_crossing' and ref in names}
    net = Net(tracks, crossings)
    spots = places(net, base)
    tree = STRtree(shapely.points([(x, y) for _, x, y in spots]))
    lines = STRtree([track['line'] for track in tracks])
    from bake import parts
    shapes = [shape for shape, _ in parts()['platforms']]
    shape_tree = STRtree(shapes)
    print('crossings', len(crossings), 'stops on rails', len(spots))

    day = trips()
    ways, patterns, kept, lost = {}, [], [], Counter()
    for name, stops in day:
        key = (name, tuple(stop[0] for stop in stops))
        if key not in ways:
            chain = match(net, stops, tree, spots, lines)
            if chain is None:
                ways[key] = None
            else:
                states, at = joined(net, chain)
                straight = sum(math.dist(a[1:3], b[1:3]) for a, b in zip(stops, stops[1:]))
                if at[-1] - at[0] > straight * 1.9 + 600:
                    print('odd way', name, len(stops), round(at[-1] - at[0]), 'm instead of', round(straight))
                ways[key] = len(patterns)
                patterns.append(dict(line=name, states=states, at=at, chain=chain, first=stops[0], last=stops[-1]))
        if ways[key] is None:
            lost[name] += 1
            continue
        kept.append((ways[key], stops))
    print('trips', len(kept), 'without a way', dict(lost), 'patterns', len(patterns))

    # Those that end where another one of the same line begins go on as that one.
    order = sorted(range(len(kept)), key=lambda k: kept[k][1][0][4])
    waiting = defaultdict(list)
    follows, taken = {}, set()
    arrivals = sorted(range(len(kept)), key=lambda k: kept[k][1][-1][3])
    joins = {}

    def join(a, b):
        if (a, b) not in joins:
            way = net.way(patterns[a]['chain'][-1], patterns[b]['chain'][0])
            joins[a, b] = way if way and way[1] < 1800 else None
        return joins[a, b]

    pointer = 0
    for k in order:
        pattern, stops = kept[k]
        while pointer < len(arrivals) and kept[arrivals[pointer]][1][-1][3] <= stops[0][4] - 90:
            other = arrivals[pointer]
            waiting[patterns[kept[other][0]]['line'], ].append(other)
            pointer += 1
        for other in waiting[patterns[pattern]['line'], ]:
            end = kept[other][1][-1]
            if other in taken or math.dist(end[1:3], stops[0][1:3]) > 420 or stops[0][4] - end[3] > 2400:
                continue
            if ONE_ENDED and not join(kept[other][0], pattern):
                continue
            follows[other] = k
            taken.add(other)
            break
    print('go on after their last stop', len(follows))
    rule = kinds()
    kind_of = {}
    share = Counter()
    heads = set(range(len(kept))) - set(follows.values())
    for k in sorted(heads, key=lambda k: kept[k][1][0][4]):
        name = patterns[kept[k][0]]['line']
        mix = rule['lines'].get(name, rule['lines']['*'])
        # The kinds take turns so that their shares come out right.
        kind = min(mix, key=lambda kind: (share[name, kind] + 1) / mix[kind])
        while k is not None:
            kind_of[k] = kind
            share[name, kind] += 1
            k = follows.get(k)
    print('vehicles', len(heads), Counter(kind_of.values()))

    # What the game needs, with whole decimetres and seconds.
    longest = max(sum(part['length'] for part in kind['parts']) for kind in rule['kinds'].values()) + 12
    written = []
    for pattern in patterns:
        states, more = longer(net, pattern['states'], longest, True)
        ends = [platform(net, place, shape_tree, shapes) for place in pattern['chain']]
        at = [s + more for s in pattern['at']]
        # Trams that leave the area drive on until the rails end.
        states, _ = longer(net, states, 60, False)
        written.append(dict(line=pattern['line'], path=[(track + 1) * (1 if way == 0 else -1) for track, way in states],
                            stops=[v for s, (low, high) in zip(at, ends) for v in (round((s + low) * 10), round((s + high) * 10))]))
    profiles, list_ = {}, []
    number = {k: n for n, k in enumerate(order)}
    names_ = sorted(rule['kinds'])
    for k in order:
        pattern, stops = kept[k]
        profile = tuple(smooth(patterns[pattern]['at'], [stop[4] for stop in stops[:-1]] + [stops[-1][3]]))
        index = profiles.setdefault(profile, len(profiles))
        list_ += [pattern, index, stops[0][4], names_.index(kind_of[k]), number[follows[k]] if k in follows else -1]
    links = [dict(a=a, b=b, path=[(track + 1) * (1 if way == 0 else -1) for track, way in way_[2]]) for (a, b), way_ in joins.items() if way_]
    data = dict(about='Made by tools/munich/timetable.py from GTFS.de, data of DELFI e.V., and OpenStreetMap. See README.md.', kinds=names_, lengths=[round(length * 10) for length in net.lengths],
                patterns=written, links=links, profiles=[list(profile) for profile in profiles], trips=list_)
    os.makedirs(OUT, exist_ok=True)
    text = json.dumps(data, separators=(',', ':'))
    with open(os.path.join(OUT, 'trams.json'), 'w') as file:
        file.write(text)
    used = {track for pattern in written for track in pattern['path']}
    print('written', len(text), 'bytes,', len(profiles), 'profiles,', len(links), 'links,', len({abs(v) for v in used}), 'of', len(tracks), 'tracks in use')
    show(net, patterns)


def show(net, patterns):
    if '-v' not in sys.argv:
        return
    for pattern in patterns:
        print(pattern['line'], len(pattern['at']), 'stops', round(pattern['at'][-1] - pattern['at'][0]), 'm', 'against', sum(net.against(state) for state in pattern['states']))


if __name__ == '__main__':
    main()
