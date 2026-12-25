"""Level crossings with gates or lights. The map says which crossings have them, but not where the posts stand. That follows from the rails, the street and the rules, checked on photos: gates stand
three metres from the middle of the nearest track, right beside the carriageway, on the side of those who come."""
import json
import math
import os
import pickle

import numpy as np
import shapely
from shapely import STRtree

from area import CACHE, LEFT, OUT, TOP

# Metres between a gate and the middle of a track, between its post and the carriageway, and how wide a street a single arm closes.
CLEAR, POST, ARM = 3.0, 0.5, 8.0
# Tracks whose crossings lie closer together along a street than this share their gates.
TOGETHER = 16.0
LIGHT, ENTRY, EXIT = 0, 1, 2


def direction(line, s):
    s = min(max(s, 0), line.length)
    (x, y), (u, v) = shapely.get_coordinates(shapely.line_interpolate_point(line, [max(s - 1.5, 0), min(s + 1.5, line.length)]))
    return math.atan2(v - y, u - x)


def crossings(base, network):
    """[(place, number of the street, its direction there, direction of the track, tags)]: where a street really meets a track that somebody closes."""
    edges = network['edges']
    tracks = [track['line'] for track in network['rails'] + network['trams'] if track['level'] == 0]
    streets, rails, paths = STRtree([edge['line'] for edge in edges]), STRtree(tracks), STRtree([path['line'] for path in network['paths']])
    result = []
    for _, x, y, tags in base['points']:
        if tags.get('railway') != 'level_crossing' or tags.get('crossing:barrier', 'no') == 'no' and tags.get('crossing:light') != 'yes':
            continue
        place = shapely.Point(x, y)
        near = [k for k in streets.query(place, predicate='dwithin', distance=3.5) if edges[k]['level'] == 0]
        track = rails.query_nearest(place, max_distance=3, all_matches=False)
        if not near or not len(track):
            continue
        number = min(near, key=lambda k: edges[k]['line'].distance(place))
        # Those of a path beside the street close nothing for cars.
        if edges[number]['line'].distance(place) > 1 and len(paths.query(place, predicate='dwithin', distance=0.3)):
            continue
        street, track = edges[number]['line'], tracks[track[0]]
        meets = street.intersection(track.intersection(place.buffer(12)))
        if not meets.is_empty:
            place = min((shapely.Point(c) for c in shapely.get_coordinates(meets)), key=place.distance)
        result.append((shapely.get_coordinates(place)[0], number, direction(street, street.project(place)), direction(track, track.project(place)), tags))
    return result


def grouped(found):
    """Neighbouring tracks on the same street belong together."""
    root = list(range(len(found)))

    def top(i):
        while root[i] != i:
            i = root[i]
        return i

    for i, (a, _, turn, _, _) in enumerate(found):
        for j in range(i):
            b, _, other, _, _ = found[j]
            way = b - a
            along, aside = way @ (math.cos(turn), math.sin(turn)), way @ (-math.sin(turn), math.cos(turn))
            if abs(along) < TOGETHER and abs(aside) < 2.5 and abs(math.sin(turn - other)) < 0.5:
                root[top(i)] = top(j)
    groups = {}
    for i in range(len(found)):
        groups.setdefault(top(i), []).append(found[i])
    return list(groups.values())


def gates(group, edges):
    """([places where the tracks cross], [(post x, y, direction of the arm, width that it closes, kind)])."""
    places = np.array([item[0] for item in group])
    number, turn = max(((item[1], item[2]) for item in group), key=lambda item: edges[item[0]]['half'])
    edge, middle = edges[number], places.mean(axis=0)
    # The line of the street may run a little beside the crossing that others found.
    line = edge['line']
    middle = shapely.get_coordinates(line.interpolate(line.project(shapely.Point(middle))))[0] if line.distance(shapely.Point(middle)) < 4 else middle
    ahead, right = np.array((math.cos(turn), math.sin(turn))), np.array((-math.sin(turn), math.cos(turn)))
    low, high, mid = edge['off'] - edge['half'] - POST, edge['off'] + edge['half'] + POST, edge['mid']
    kinds = {item[4].get('crossing:barrier', 'no') for item in group}
    kind = next((name for name in ('double_half', 'full', 'half', 'yes') if name in kinds), 'no')
    tracks = []
    for place, _, _, way, _ in group:
        turned = way - turn
        if math.sin(turned) < 0:
            turned += math.pi
        tracks.append(((place - middle) @ ahead, (place - middle) @ right, math.cos(turned), max(math.sin(turned), 0.35)))

    def where(side, a, b):
        """How far along the street a gate stands that closes it from one offset to the other: before the tracks (-1) or behind them (1)."""
        return side * max(side * (s + ((o - aside) * cos + side * CLEAR) / sin) for s, aside, cos, sin in tracks for o in (a, b))

    arms = []

    def arm(side, post, end, what):
        s = where(side, post, end)
        x, y = middle + ahead * s + right * post
        arms.append((x, y, turn + (math.pi / 2 if end > post else -math.pi / 2), abs(end - post), what))

    half = kind in ('half', 'double_half') or kind == 'yes' and edge['back']
    whole = high - low
    for side in (-1, 1):
        enters = edge['fore'] if side < 0 else edge['back']
        # Those who come keep to their right.
        mine, theirs = (high, low) if side < 0 else (low, high)
        both = edge['fore'] and edge['back']
        if kind == 'no':
            if enters:
                arm(side, mine, mid if both else theirs, LIGHT)
        elif half and both:
            arm(side, mine, mid, ENTRY)
            if kind == 'double_half':
                arm(side, theirs, mid, EXIT)
        elif enters or kind != 'half':
            what = ENTRY if enters else EXIT
            if whole <= ARM:
                arm(side, mine, theirs, what)
            else:
                arm(side, mine, (low + high) / 2, what)
                arm(side, theirs, (low + high) / 2, what)
    return places, [item for item in arms if math.hypot(item[0] - middle[0], item[1] - middle[1]) < 30]


def find(base, network):
    """All gates, ready for `trains.json`: [[x, y of every track that is crossed], [x, y, degrees, width, kind, ...]] in px."""
    result = []
    for group in grouped(crossings(base, network)):
        places, arms = gates(group, network['edges'])
        if arms:
            px = lambda x, y: (round((x - LEFT) * 20), round((y - TOP) * 20))
            result.append([[v for x, y in places for v in px(x, y)], [v for x, y, way, wide, what in arms for v in (*px(x, y), round(math.degrees(way)) % 360, round(wide * 20), what)]])
    return result


def main():
    """Puts them into an existing trains.json."""
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        network = pickle.load(file)
    with open(os.path.join(CACHE, 'osm.pickle'), 'rb') as file:
        base = pickle.load(file)
    name = os.path.join(OUT, 'trains.json')
    with open(name) as file:
        data = json.load(file)
    data['gates'] = find(base, network)
    with open(name, 'w') as file:
        json.dump(data, file, separators=(',', ':'))
    print(len(data['gates']), 'crossings', sum(len(arms) // 5 for _, arms in data['gates']), 'gates and lights')


if __name__ == '__main__':
    main()
