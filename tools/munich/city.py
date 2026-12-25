"""What a city itself publishes about its streets: where one may park and how many cars fit there, building sites of one day, charging columns, containers for glass and packaging.

Munich: opendata.muenchen.de and geoportal.muenchen.de, Datenlizenz Deutschland - Namensnennung - Version 2.0. `python3 city.py` fetches the files into <cache>/city. They name streets
and offices; nothing of that is used."""
import datetime
import json
import math
import os
import time
from collections import Counter, defaultdict

import numpy as np
import shapely
from shapely import STRtree
from shapely.ops import substring

import survey
from area import CACHE, CITY

FOLDER = os.path.join(CACHE, 'city')
SERVER = 'https://geoportal.muenchen.de/geoserver/{0}/ows?service=WFS&version=1.0.0&request=GetFeature&typeName={0}:{1}&outputFormat=application/json'
LAYERS = {'munich': {'parking': ('mor_wfs', 'ruhver_parkseiten_line'), 'sites': ('mor_wfs', 'baustellen_opendata'), 'charging': ('mor_wfs', 'ruhver_els_saeule_point'), 'glass': ('gsm_wfs', 'awm_container')}}

# The day of the timetable, see timetable.py.
DAY = datetime.date(2027, 1, 12)
# Metres from one place that is looked at to the next one along a kerb.
STEP = 2.0
# So far from a kerb a line may still belong to it, and so far beyond it parked cars need a bay of their own.
FAR, BEYOND = 7.0, 1.2
# How deep cars stand, and up to how many metres of kerb each of them takes, if they stand across, slanted, along.
DEEP = {'perpendicular': 5.0, 'diagonal': 4.6, 'parallel': 2.0}
ALONG = (('perpendicular', 2.85), ('diagonal', 4.3), ('parallel', math.inf))
# No car stands closer to the next one.
ROOM = {'perpendicular': 2.25, 'diagonal': 2.6, 'parallel': 5.2}
# How many of the places are taken, compared with those that anybody may use.
TAKEN = {'E-Parken': 0.5, 'Behindertenparken': 0.45, 'Carsharing': 0.6, 'Taxi': 0.6, 'Absolutes Halteverbot': 0.1, 'Eingeschränktes Halteverbot': 0.3}


def fetch():
    os.makedirs(FOLDER, exist_ok=True)
    for name, (space, layer_) in LAYERS.get(CITY, {}).items():
        file = os.path.join(FOLDER, f'{name}.json')
        if not os.path.exists(file):
            data = survey.get(SERVER.format(space, layer_))
            with open(file, 'wb') as out:
                out.write(data)
            time.sleep(1)
        print(name, len(layer(name)), flush=True)


def layer(name):
    """All shapes of a layer in metres of the game, and what is known about each. Empty for a city that publishes no such thing."""
    file = os.path.join(FOLDER, f'{name}.json')
    if not os.path.exists(file):
        return []
    with open(file, 'rb') as source:
        found = json.load(source)['features']
    return [(shapely.transform(shapely.from_geojson(json.dumps(item['geometry'])), survey.from_grid), item['properties']) for item in found if item['geometry']]


def day(text):
    try:
        return datetime.datetime.strptime((text or '')[:10], '%d.%m.%Y').date()
    except ValueError:
        return None


def shifted(line, away, s0, s1):
    """A part of a line, so many metres to the right of it and with the same direction. None where nothing is left of it."""
    part = substring(line, s0, s1)
    moved = shapely.offset_curve(part, away, quad_segs=2, join_style='mitre', mitre_limit=2) if part.length > 0.5 and abs(away) > 0.01 else part
    return moved if moved.geom_type == 'LineString' and moved.length > 0.5 else None


def arranged(length, places, disabled):
    """How cars stand along so many metres of kerb, and how many really fit there."""
    if places == 1:
        how = 'perpendicular' if length < (3.9 if disabled else 3.2) else 'parallel'
    else:
        how = next(name for name, most in ALONG if length / max(places, 1) < most)
    return how, max(min(places, int(length / ROOM[how] + 0.35)), 1)


def parking(edges, drafts):
    """Finds the street and the side of each line that the city drew along its kerbs. Tells the streets who parks where (`parks`), where exactly (`stands`, for either side a list of from, to, places,
    how, how many of them are taken compared with others, whether they are for the disabled) and where their kerb is if nobody saw it. Returns the streets that this changed and the bays that lie
    beyond a kerb, each with the line of its outer kerb and on which side of this line cars stand."""
    found = [(shape, item) for shape, item in layer('parking') if shape.geom_type == 'LineString' and shape.length > 1.5]
    if not found:
        return set(), []
    lines = np.array([shape for shape, _ in found], dtype=object)
    places = np.array([int(item['angebot'] or 0) for _, item in found])
    long_ = shapely.length(lines)
    count = np.maximum(np.ceil(long_ / STEP).astype(int), 2)
    owner = np.repeat(np.arange(len(lines)), count)
    at = np.concatenate([(np.arange(n) + 0.5) / n * length for n, length in zip(count, long_)])
    points = shapely.line_interpolate_point(lines[owner], at)
    way = shapely.get_coordinates(shapely.line_interpolate_point(lines[owner], np.minimum(at + 0.7, long_[owner]))) - shapely.get_coordinates(shapely.line_interpolate_point(lines[owner], np.maximum(at - 0.7, 0)))
    way /= np.maximum(np.hypot(*way.T), 1e-6)[:, None]
    names = np.array(list(drafts))
    streets = np.array([drafts[k]['line'] for k in names], dtype=object)
    low, high = (np.array([drafts[k]['off'] + side * drafts[k]['half'] for k in names]) for side in (-1, 1))
    i, j = STRtree(streets).query(points, predicate='dwithin', distance=22)
    s = shapely.line_locate_point(streets[j], points[i])
    length = shapely.length(streets)[j]
    here = shapely.get_coordinates(shapely.line_interpolate_point(streets[j], s))
    ahead = shapely.get_coordinates(shapely.line_interpolate_point(streets[j], np.minimum(s + 0.7, length))) - shapely.get_coordinates(shapely.line_interpolate_point(streets[j], np.maximum(s - 0.7, 0)))
    ahead /= np.maximum(np.hypot(*ahead.T), 1e-6)[:, None]
    away = shapely.get_coordinates(points[i]) - here
    off = away[:, 1] * ahead[:, 0] - away[:, 0] * ahead[:, 1]
    side = off > (low[j] + high[j]) / 2
    out = np.where(side, off - high[j], low[j] - off)
    good = (np.abs((ahead * way[i]).sum(axis=1)) > 0.85) & (np.abs((away * ahead).sum(axis=1)) < 1.5) & (out > -2.5) & (out < FAR)
    # Every place belongs to the nearest kerb.
    order = np.lexsort((np.abs(out) + 0.5 * (out < -0.8), i))
    order = order[good[order]]
    order = order[np.unique(i[order], return_index=True)[1]]
    groups = defaultdict(list)
    for k in order:
        groups[owner[i[k]], j[k], bool(side[k])].append(k)
    stands = defaultdict(list)
    for (line, street, right), members in groups.items():
        members = np.array(members)
        share = len(members) / count[line]
        if len(members) < 2 or share < 0.2 and len(members) < 6:
            continue
        step = long_[line] / count[line]
        a, b = max(s[members].min() - step / 2, 0), min(s[members].max() + step / 2, streets[street].length)
        kind = found[line][1]['parkregel_gruppe'] or ''
        disabled = kind.startswith('Behinderten')
        taken = next((value for name, value in TAKEN.items() if kind.startswith(name)), 1.0)
        number = places[line] * share
        how, number = arranged(b - a, max(round(number), 1), disabled) if number >= 0.6 else ('parallel', 0)
        stands[street, right].append((a, b, number, how, taken, float(np.median(out[members])), disabled))
    changed, bays, told = set(), [], Counter()
    for (street, right), list_ in stands.items():
        name = int(names[street])
        edge, line = edges[name], streets[street]
        kerb_ = high[street] if right else low[street]
        cars = [one for one in list_ if one[2]]
        covered = shapely.union_all([shapely.LineString([(a, 0), (b, 0)]) for a, b, *_ in list_ if b - a > 0.1]).length / line.length
        beyond, close = [one for one in cars if one[5] > BEYOND], [one for one in cars if one[5] <= BEYOND]
        reach = sum(b - a for a, b, *_ in close)
        unknown = edge['kerbs'][right] != edge['kerbs'][right]
        if beyond and (unknown or sum(b - a for a, b, *_ in beyond) > 0.6 * line.length) and sum(b - a for a, b, *_ in cars) > 0.4 * line.length:
            # Nobody saw a kerb here, or only the edge of the lanes: it lies where the city says.
            move = float(np.average([one[5] for one in cars], weights=[one[1] - one[0] for one in cars]))
            kerbs = list(edge['kerbs'])
            kerbs[right] = kerb_ + move if right else kerb_ - move
            edge['kerbs'] = tuple(kerbs)
            edge['seen'] = max(edge['seen'], reach)
            close, beyond = cars, []
            reach = sum(b - a for a, b, *_ in close)
            told['kerbs moved'] += 1
        for a, b, n, how, taken, depth, disabled in beyond:
            deep, sign = max(depth, 1.9), 1 if right else -1
            outer = shifted(line, kerb_ + sign * deep, a, b)
            if outer is None:
                continue
            inner = max(deep - DEEP[how] - 0.4, 0) - 0.15
            other = shifted(line, kerb_ + sign * inner, a, b)
            shape = shapely.Polygon(np.concatenate((shapely.get_coordinates(outer), shapely.get_coordinates(other)[::-1]))) if other is not None else shapely.Polygon()
            shape = shape if shape.is_valid else shape.buffer(0)
            if shape.area > 5:
                bays.append(dict(shape=shape, line=outer, side=-sign, street=name, places=n, how=how, deep=min(deep - inner, DEEP[how] + 0.4), taken=taken, disabled=disabled))
        parks = list(edge['parks'])
        old = parks[right]
        if reach > min(0.3 * line.length, 25):
            how = max(DEEP, key=lambda name_: sum(b - a for a, b, _, how_, *_ in close if how_ == name_))
            parks[right] = (old[0] if old[0] in ('lane', 'street_side', 'half_on_kerb', 'shoulder') else 'lane', how)
            edge.setdefault('stands', [None, None])[right] = [(a, b, n, how_, taken, disabled) for a, b, n, how_, taken, _, disabled in close]
            told['cars at the kerb'] += 1
        elif covered > 0.3:
            parks[right] = ('no', 'parallel')
            told['nobody parks'] += 1
        else:
            continue
        if parks[right] != old or 'stands' in edge:
            changed.add(name)
        edge['parks'] = parks
    print('parking of the city:', len(found), 'lines with', int(places.sum()), 'places,', round(len(set(owner[i[order]])) / len(found), 3), 'found their street;', dict(told), len(bays), 'bays with', sum(bay['places'] for bay in bays),
          'places beyond a kerb', flush=True)
    return changed, bays


def load(G):
    """Places and areas for the bake: building sites of the day, where nobody may park because of them, charging columns, containers."""
    sites, closed = [], []
    for shape, item in layer('sites'):
        first, last = day(item['beginn_datum_kombiniert']), day(item['ende_datum_kombiniert'])
        # Most of them are only a dot at an address.
        if not first or not last or not first <= DAY <= last or shape.area < 20:
            continue
        shape = shape if shape.is_valid else shape.buffer(0)
        (closed if item['art'].startswith('Vor') else sites).append(shape)
    G['sites'], G['closed'] = sites, closed
    G['sites_tree'], G['closed_tree'] = STRtree(sites), STRtree(closed)
    more = {'charging_station': [(shape.x, shape.y) for shape, _ in layer('charging')]}
    G['glass'] = [(shape.x, shape.y, *(int(item[name] or 0) for name in ('glas_weiss', 'glas_braun', 'glas_gruen', 'lvp', 'altkleider'))) for shape, item in layer('glass')]
    G['glass_tree'] = STRtree(shapely.points(np.array([one[:2] for one in G['glass']]).reshape(-1, 2)))
    if G['glass'] and 'recycling' in G['points']:
        # The city knows its own containers better than the map does.
        near = STRtree(G['glass_tree'].geometries).query(shapely.points(G['points']['recycling']), predicate='dwithin', distance=30)[0]
        G['points']['recycling'] = np.delete(G['points']['recycling'], np.unique(near), axis=0)
    for name, places in more.items():
        known = G['points'].get(name, np.zeros((0, 2)))
        if places and len(known):
            near = set(STRtree(shapely.points(known)).query(shapely.points(places), predicate='dwithin', distance=9)[0].tolist())
            places = [place for k, place in enumerate(places) if k not in near]
        if places:
            G['points'][name] = np.concatenate((known, places))
    if sites:
        print('building sites', len(sites), 'closed to parked cars', len(closed), 'places with containers', len(G['glass']), {name: len(places) for name, places in more.items()}, flush=True)


if __name__ == '__main__':
    fetch()
