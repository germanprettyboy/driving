"""Reads an extract of OpenStreetMap with all tags and sorts it into lines, areas, points and relations. Writes <cache>/osm.pickle.

The extract is <cache>/city.osm.pbf, see planet.py. Names stay out: whatever carries one loses it here, except numbers of lines and roads."""
import math
import os
import pickle
import sys
import time
from collections import Counter, defaultdict

import numpy as np
import osmium
import shapely

from area import BOTTOM, CACHE, EAST, LAT, LEFT, LON, NORTH, RIGHT, TOP

EDGE = 400
# Keys that say what something is. Everything without one of them is left out.
LINES = ('highway', 'railway', 'barrier', 'waterway', 'aeroway', 'man_made', 'power', 'natural', 'leisure', 'aerialway', 'historic', 'attraction', 'kerb', 'road_marking')
AREAS = ('building', 'building:part', 'landuse', 'natural', 'leisure', 'amenity', 'area:highway', 'highway', 'place', 'man_made', 'railway', 'public_transport', 'aeroway', 'water', 'waterway',
         'tourism', 'historic', 'power', 'shop', 'parking', 'attraction', 'golf', 'landcover', 'barrier', 'military', 'playground', 'sport', 'roller_coaster', 'indoor')
POINTS = ('highway', 'railway', 'public_transport', 'natural', 'barrier', 'amenity', 'man_made', 'power', 'emergency', 'tourism', 'historic', 'leisure', 'traffic_sign', 'traffic_calming', 'crossing',
          'advertising', 'playground', 'attraction', 'shop', 'aeroway', 'entrance', 'noexit', 'direction', 'garden:type', 'landuse')
# Nobody needs to know who works or lives somewhere, and no names of streets or shops go into the game.
DROP = ('name', 'addr:', 'contact:', 'phone', 'website', 'opening_hours', 'operator', 'brand', 'note', 'fixme', 'FIXME', 'source', 'wikidata', 'wikipedia', 'description', 'email', 'url', 'image', 'old_name', 'alt_name',
        'short_name', 'official_name', 'loc_name', 'int_name', 'network', 'ref:', 'created_by', 'mapillary', 'survey', 'check_date', 'inscription', 'artist', 'cuisine', 'diet:', 'payment:', 'currency:', 'start_date', 'tmc:', 'TMC:', 'openGeoDB', 'gtfs', 'wikimedia')


def tags_of(thing):
    return {tag.k: tag.v for tag in thing.tags if not tag.k.startswith(DROP)}


def main():
    started = time.time()
    lines, areas, points, relations = [], [], [], []
    left, right, top, bottom = LEFT - EDGE, RIGHT + EDGE, TOP - EDGE, BOTTOM + EDGE
    wkb = osmium.geom.WKBFactory()
    skipped = Counter()
    file = os.path.join(CACHE, 'city.osm.pbf')
    everything = osmium.FileProcessor(file).with_locations().with_areas()
    for thing in everything:
        if thing.is_node():
            if not thing.tags:
                continue
            x, y = (thing.lon - LON) * EAST, (LAT - thing.lat) * NORTH
            if not (left < x < right and top < y < bottom) or not any(key in thing.tags for key in POINTS):
                continue
            points.append((thing.id, x, y, tags_of(thing)))
        elif thing.is_way():
            if not thing.tags or not any(key in thing.tags for key in LINES):
                continue
            tags = tags_of(thing)
            try:
                nodes = [(node.ref, node.lon, node.lat) for node in thing.nodes if node.location.valid()]
            except osmium.InvalidLocationError:
                skipped['way'] += 1
                continue
            if len(nodes) < 2:
                continue
            # A closed one is an area unless it is a street or a fence.
            closed = thing.is_closed() and len(nodes) > 3
            if closed and tags.get('area') != 'no' and not any(key in tags for key in ('highway', 'barrier', 'railway', 'waterway', 'power', 'aerialway')) or tags.get('area') == 'yes':
                continue
            coords = np.array([node[1:] for node in nodes])
            coords = np.column_stack(((coords[:, 0] - LON) * EAST, (LAT - coords[:, 1]) * NORTH))
            if coords[:, 0].max() < left or coords[:, 0].min() > right or coords[:, 1].max() < top or coords[:, 1].min() > bottom:
                continue
            lines.append((thing.id, [node[0] for node in nodes], coords, tags))
        elif thing.is_relation():
            kind = thing.tags.get('type')
            if kind in ('route', 'restriction', 'bridge', 'building', 'public_transport', 'tunnel'):
                relations.append((thing.id, tags_of(thing), [(member.type, member.ref, member.role) for member in thing.members]))
        elif thing.is_area():
            if not any(key in thing.tags for key in AREAS):
                continue
            tags = tags_of(thing)
            if thing.from_way() and tags.get('area') != 'yes':
                # Closed lines that are no areas: roundabouts, fences, race tracks.
                keys = [key for key in AREAS if key in tags]
                if all(key in ('highway', 'barrier', 'railway', 'waterway', 'sport', 'attraction') for key in keys) and not (tags.get('railway') == 'platform' or tags.get('waterway') in ('riverbank', 'dock', 'weir') and False):
                    continue
            try:
                shape = shapely.from_wkb(bytes.fromhex(wkb.create_multipolygon(thing)))
            except RuntimeError:
                skipped['area'] += 1
                continue
            shape = shapely.transform(shape, lambda c: np.column_stack(((c[:, 0] - LON) * EAST, (LAT - c[:, 1]) * NORTH)))
            x0, y0, x1, y1 = shape.bounds
            if x1 < left or x0 > right or y1 < top or y0 > bottom:
                continue
            if shape.geom_type == 'MultiPolygon' and len(shape.geoms) == 1:
                shape = shape.geoms[0]
            areas.append((thing.orig_id() * (1 if thing.from_way() else -1), shape, tags))
    with open(os.path.join(CACHE, 'osm.pickle'), 'wb') as out:
        pickle.dump(dict(lines=lines, areas=areas, points=points, relations=relations), out, protocol=5)
    print('lines', len(lines), 'areas', len(areas), 'points', len(points), 'relations', len(relations), 'left out', dict(skipped), round(time.time() - started), 's')


if __name__ == '__main__':
    main()
