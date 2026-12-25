"""Things at the very place where somebody mapped them, with more than the tables of Overture tell: what a machine sells, whether a stop has a roof and how that lies."""
import math
from collections import defaultdict

import numpy as np
import shapely
from shapely import STRtree

import ground

SOLD = {'parking_tickets': 'parking_meter', 'newspapers': 'newspaper_boxes', 'excrement_bags': 'dog_waste', 'cigarettes': 'cigarettes', 'public_transport_tickets': 'tickets', 'parcel_pickup': 'parcel_locker',
        'parcel_pickup;parcel_mail_in': 'parcel_locker'}
OTHERS = (('amenity', 'parcel_locker', 'parcel_locker'), ('advertising', 'column', 'column'), ('advertising', 'billboard', 'billboard'), ('advertising', 'board', 'billboard'), ('advertising', 'poster_box', 'billboard'),
          ('amenity', 'grit_bin', 'grit_bin'), ('emergency', 'defibrillator', 'defibrillator'), ('leisure', 'picnic_table', 'picnic_table'), ('memorial', 'statue', 'statue'), ('artwork_type', 'statue', 'statue'))

TALL = {'mast': 'cell_tower antenna_mast', 'antenna': 'antenna_mast cell_tower', 'tower': 'cell_tower', 'communications_tower': 'cell_tower', 'satellite_dish': 'satellite_large', 'chimney': 'chimney_round'}

# Metres from one row of a solar park to the next.
PITCH = 7.2


def parks(pack, G):
    """Rows of solar panels in fields, in the direction that the photo shows."""
    for index in pack.near(G['solar_parks_tree']):
        shape = G['solar_parks'][index]
        if shape.area / shape.length < 3.2:
            ring = shapely.get_coordinates(shapely.minimum_rotated_rectangle(shape))
            a, b, c, d = ring[:4]
            if math.dist(a, b) > math.dist(b, c):
                a, b, c, d = b, c, d, a
            pack.stroke('panels', shapely.LineString([(a + b) / 2, (c + d) / 2]))
            continue
        pack.add(2.5, 'meadow', shape.intersection(pack.region))
        inner = shape.buffer(-4)
        if inner.is_empty:
            continue
        # They face south unless the photo says otherwise.
        angle = (pack.look.direction(inner) if pack.look else None) or 0
        for line in ground.rows(inner, angle, PITCH):
            pack.stroke('panels', line)


def load(base, G):
    found = defaultdict(list)
    stops, tall = [], []
    for _, x, y, tags in base['points']:
        if tags.get('indoor') == 'yes' or tags.get('location') in ('indoor', 'underground') or tags.get('support') in ('wall', 'wall_mounted') or tags.get('level', '0') not in ('0', '0;1', ''):
            continue
        if tags.get('amenity') == 'vending_machine':
            found[SOLD.get(tags.get('vending', ''), 'vending')].append((x, y))
        elif tags.get('man_made') in TALL and tags.get('tower:type', 'communication') == 'communication':
            tall.append((x, y, TALL[tags['man_made']]))
        elif tags.get('highway') == 'bus_stop':
            stops.append((x, y, *(tags.get(key) for key in ('shelter', 'bench', 'bin'))))
        else:
            for key, value, name in OTHERS:
                if tags.get(key) == value:
                    found[name].append((x, y))
                    break
    # Masts, dishes and chimneys, on roofs and on the ground.
    at = shapely.points([one[:2] for one in tall])
    upon = set(G['house_tree'].query(at, predicate='within')[0].tolist())
    G['tall'] = [one for k, one in enumerate(tall) if k in upon]
    G['tall_tree'] = STRtree(at[sorted(upon)])
    found['mobile_phone_tower'] = [one[:2] for k, one in enumerate(tall) if k not in upon and 'cell_tower' in one[2]]
    G['points'].pop('vending_machine', None)
    for name, places in found.items():
        G['points'][name] = np.array(places)
    G['stops'] = stops
    G['stops_tree'] = STRtree(shapely.points([stop[:2] for stop in stops]))
    # Roofs of stops as they lie: middle, direction, length, width.
    roofs = []
    for _, shape, tags in base['areas']:
        if tags.get('amenity') != 'shelter' and 'shelter_type' not in tags or tags.get('building') in ('roof', 'yes') and shape.area > 60:
            continue
        ring = shapely.get_coordinates(shapely.minimum_rotated_rectangle(shape))
        if len(ring) < 4:
            continue
        a, b, c = ring[:3]
        if math.dist(a, b) < math.dist(b, c):
            a, b, c = b, c, a
        middle = shape.centroid
        roofs.append((middle.x, middle.y, math.atan2(b[1] - a[1], b[0] - a[0]), math.dist(a, b), min(math.dist(b, c), math.dist(a, b)), tags.get('shelter_type') == 'public_transport'))
    G['shelters'] = np.array(roofs).reshape(-1, 6)
    G['shelters_tree'] = STRtree(shapely.points(G['shelters'][:, :2]))
    # Solar panels: on roofs they are laid out by `rooftops`, those in fields stand in long rows.
    shining = [(shape, tags) for _, shape, tags in base['areas'] if 'solar' in (tags.get('generator:source'), tags.get('plant:source')) and shape.area > 3]
    G['solar'] = [shape for shape, tags in shining if tags.get('power') == 'generator']
    G['solar_tree'] = STRtree(G['solar'])
    parks = [shape for shape, _ in shining if shape.area > 120 and len(G['house_tree'].query(shape.buffer(-1), predicate='intersects')) == 0]
    rows = [shape for shape in parks if shape.area / max(shape.length, 1) < 3.2]
    row_tree = STRtree(rows)
    G['solar_parks'] = rows + [shape for shape in parks if shape.area / max(shape.length, 1) >= 3.2 and shape.area > 400 and len(row_tree.query(shape, predicate='intersects')) == 0]
    G['solar_parks_tree'] = STRtree(G['solar_parks'])
    print('solar panels on', len(G['solar']), 'places, parks', len(G['solar_parks']), 'stops', len(stops), 'roofs of stops', len(roofs), {name: len(places) for name, places in found.items()}, flush=True)
