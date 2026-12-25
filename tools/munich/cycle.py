"""Where people cycle, as it is on the ground: coloured asphalt with its true outline, tracks beside the street, lanes, and the broken lines where they cross.

Sources: the map; for Munich also the tracks that the city maintains (opendata.muenchen.de, "Radverkehrsanlagen im Straßenunterhalt", Datenlizenz Deutschland - Namensnennung - Version 2.0), whose lines lie
within half a metre of the real ones; and the official aerial photos at 0.2 m to a pixel. Red paint is far more colourful than anything else on a street, so its outline can be cut out of the photo, wherever it
lies on a street or beside a known track: roofs, awnings and cars are red as well."""
import math
import os
import zipfile
from collections import Counter

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import contourpy
import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely import STRtree

import survey
from area import CACHE, CITY
from sharp import AROUND, CELL, FINE, SIZE

SOURCE = 'https://opendata.muenchen.de/dataset/7ad3bc6c-4c1a-4a63-9cb2-0d613f5b69fa/resource/edcb7ad4-7ceb-42a5-b1ef-4762929d154d/download/shape_radwege_t2_opendata.zip'
# What the city calls its tracks, and what they are here: a track of its own colour, one for both directions, a way for everybody, a crossing, a lane on the street.
KINDS = {'Getrennter Rad- und Gehweg': 'track', 'Radweg': 'track', 'Getrennter Rad- und Gehweg (Zweirichtungsradweg)': 'wide', 'Radweg (Zweirichtungsradweg)': 'wide', 'Gemeinsamer Geh- und Radweg': 'shared',
         'Gemeinsamer Geh- und Radweg (Zweirichtungsradweg)': 'shared', 'Übergang': 'crossing', 'Radfahr-/Schutzstreifen': 'lane', 'Fahrradstraße': 'street', 'Anschlussabschnitt': 'link'}


def facilities():
    """The tracks of the city: (kind, line). Empty where a city publishes nothing."""
    if CITY != 'munich':
        return []
    import pyogrio
    folder = os.path.join(CACHE, 'city', 'radwege')
    if not os.path.exists(folder):
        with open(folder + '.zip', 'wb') as out:
            out.write(survey.get(SOURCE))
        with zipfile.ZipFile(folder + '.zip') as packed:
            packed.extractall(folder)
    meta, _, shapes, fields = pyogrio.raw.read(folder)
    lines = shapely.from_wkb(shapes)
    kinds = [KINDS.get(name) for name in fields[list(meta['fields']).index('d_RADWEGAR')]]
    points = survey.from_grid(shapely.get_coordinates(lines))
    lines = shapely.linestrings(points, indices=np.repeat(np.arange(len(lines)), shapely.get_num_coordinates(lines)))
    return [(kind, line) for kind, line in zip(kinds, lines) if kind and line.length > 0.5]


# Pixels that are red like the paint of cycle tracks: how much more red than grey, and not as yellow as bricks nor as bright as the paint of cars.
RED, BRICK, GAUDY = 0.2, 0.14, 1.05
# Beside such ones worn paint counts as well, and in the shade whatever is so much redder than the asphalt around it.
WORN, SHADED = 0.13, 0.085
# Green ones, which are hardly greener than grey, but evenly so.
GREEN = 0.055


def tint(picture):
    """How red, how yellow and how green every pixel is, and its light."""
    r, g, b = (picture[..., k].astype(np.float32) for k in range(3))
    light = (r + g + b) / 3
    whole = np.maximum(light, 25)
    return (r - (g + b) / 2) / whole, (g - b) / whole, (g - (r + b) / 2) / whole, light


def mask_of(shapes, cell):
    """Pixels of a square that lie in one of the shapes."""
    picture = Image.new('L', (SIZE, SIZE))
    draw = ImageDraw.Draw(picture)
    corner = np.array(cell) * CELL - AROUND
    for shape in shapes:
        for part in shapely.get_parts(shape):
            if part.geom_type == 'Polygon' and not part.is_empty:
                rings = [part.exterior, *part.interiors]
                for k, ring in enumerate(rings):
                    points = (survey.to_grid(shapely.get_coordinates(ring)) - corner) * FINE - 0.5
                    draw.polygon(points.ravel().tolist(), fill=0 if k else 255)
    return np.asarray(picture) > 0


def outlines(mask, cell):
    """Shapes around the pixels of a mask, in metres of the game."""
    soft = ndimage.gaussian_filter(mask.astype(np.float32), 0.8)
    shapes = []
    for ring, offsets in zip(*contourpy.contour_generator(z=soft, fill_type='OuterOffset').filled(0.5, 9)):
        parts = [ring[a:b] for a, b in zip(offsets, offsets[1:])]
        rings = [survey.from_grid((part + 0.5) / FINE + np.array(cell) * CELL - AROUND) for part in parts if len(part) > 3]
        if rings:
            shapes.append(shapely.Polygon(rings[0], rings[1:]))
    return shapes


def surfaces(picture, cell, road, near):
    """Coloured surfaces of a square: [(what, shape)]. `road` and `near` are the pixels of carriageways and of what lies beside a known track, both without houses."""
    red, yellow, green, light = tint(picture)
    allowed = road | near
    usual = np.median(light[road & (light > 90)]) if (road & (light > 90)).any() else 180
    dark = light < 0.62 * usual
    # In the shade everything is bluer: count from the asphalt around that lies in the shade as well, without the grain of single pixels.
    shade = (dark & road).astype(np.float32)
    share = ndimage.uniform_filter(shade, 61)
    base = np.where(share > 0.03, ndimage.uniform_filter(red * shade, 61) / np.maximum(share, 0.03), -0.2)
    soft = ndimage.uniform_filter(red, 5)
    found = []
    sure = ~dark & (red > RED) & (yellow < BRICK) & (red < GAUDY) & allowed
    # Where the shade ends the light is mixed.
    deep = ndimage.binary_erosion(dark, iterations=3)
    maybe = np.where(dark, deep & (soft - base > SHADED), (soft > WORN) & (ndimage.uniform_filter(yellow, 5) < BRICK) & (red < GAUDY)) & allowed
    for name, here, least in (('red', sure | maybe, 3.0), ('green', (green > GREEN) & (green < 0.16) & (yellow < 0.2) & (yellow > 0.02) & ~dark & near, 14.0)):
        if here.sum() < 40:
            continue
        if name == 'red':
            labels, count = ndimage.label(here)
            # Nobody paints single spots in the shade: red goes on there from where the sun shows it.
            good = np.bincount(labels.ravel(), weights=sure.ravel(), minlength=count + 1) >= 25
            good[0] = False
            groups, number = ndimage.label(ndimage.binary_dilation(here, iterations=7))
            started = np.zeros(number + 1, dtype=bool)
            started[np.unique(groups[good[labels]])] = True
            started[0] = False
            here &= started[groups]
        else:
            # Grass is rough and greener, the asphalt even.
            rough = np.sqrt(np.maximum(ndimage.uniform_filter(light ** 2, 7) - ndimage.uniform_filter(light, 7) ** 2, 0))
            here = ndimage.uniform_filter(here.astype(np.float32), 5) > 0.6
            here &= rough < 14
        # Bicycles and white signs leave holes, single pixels stand for nothing.
        here = ndimage.binary_closing(np.pad(here, 6), np.ones((5, 5)))[6:-6, 6:-6]
        here = ndimage.binary_opening(here, ndimage.generate_binary_structure(2, 1), iterations=2)
        labels, count = ndimage.label(here)
        if not count:
            continue
        # White signs cut a strip into pieces, which count together.
        groups, number = ndimage.label(ndimage.binary_dilation(here, iterations=6))
        together = np.bincount(groups.ravel(), weights=here.ravel(), minlength=number + 1) / FINE ** 2
        keep = np.zeros(count + 1, dtype=bool)
        for k, where in enumerate(ndimage.find_objects(labels), 1):
            own = labels[where] == k
            area = own.sum() / FINE ** 2
            if area < least and (name != 'red' or area < 1 or together[groups[where][own][0]] < 1.6 * least):
                continue
            rows, columns = np.nonzero(own)
            spread = np.sqrt(np.linalg.eigvalsh(np.cov(rows, columns))[::-1].clip(1e-3) * 12) / FINE if len(rows) > 3 else (0, 0)
            # Paint is even, a red car full of windows and reflections.
            lit = light[where][own & ~dark[where]]
            if name == 'red' and area < 14 and spread[0] < 7 and len(lit) >= 25 and lit.std() > 0.13 * lit.mean():
                continue
            # In the shade only what looks like a strip counts by itself.
            if name == 'red' and not sure[where][own].any() and (spread[0] < 4 or spread[0] < 2.2 * spread[1]):
                continue
            # Neither a red square nor a roof: paint for bicycles is a strip, however it bends.
            if name == 'red' and area > 30 and ndimage.distance_transform_edt(np.pad(own, 1)).max() > 3.6 * FINE:
                continue
            keep[k] = True
        here = keep[labels]
        if not here.any():
            continue
        full = ndimage.binary_fill_holes(here)
        holes, count = ndimage.label(full & ~here)
        if count:
            small = np.bincount(holes.ravel()) < 3.0 * FINE ** 2
            small[0] = False
            here |= small[holes]
        found += [(name, shape) for shape in outlines(here, cell)]
    return found


def carriageway(edge):
    """What the asphalt of a street covers, roughly: a strip with round ends."""
    return edge['axis'].buffer(edge['half'] + 0.15, quad_segs=3)


def known_lines(network):
    """All lines that cyclists follow: (kind, line, level)."""
    lines = [(kind, line, 0) for kind, line in facilities() if kind != 'street']
    for path in network['paths']:
        if path['kind'] == 'cycleway' or path['shared']:
            lines.append(('crossing' if path['sub'] == 'cycle_crossing' else 'track' if path['kind'] == 'cycleway' else 'beside', path['line'], path['level']))
    return lines


def jobs_of(network, houses, cells):
    """Everything that is needed to read the photos of some squares, one by one: (square, carriageways, zones beside known tracks, houses)."""
    edges = [edge for edge in network['edges'] if edge['level'] >= 0 and not edge['tunnel'] and edge['rank'] >= 1]
    # Beside a street there may be a red track that nobody wrote down.
    streets = [edge for edge in edges if edge['rank'] >= 2 and any(bike[0] or bike[2] for bike in edge['bikes'])]
    roads = np.array([carriageway(edge) for edge in edges], dtype=object)
    zones = np.array([line.buffer(2.6 if kind == 'beside' else 2.1, quad_segs=2) for kind, line, _ in known_lines(network)] + [edge['axis'].buffer(edge['half'] + 2.6, quad_segs=2) for edge in streets], dtype=object)
    trees = [STRtree(items) for items in (roads, zones, houses)]
    for cell in sorted(cells):
        corner = np.array(cell, dtype=float) * CELL
        square = shapely.Polygon(survey.from_grid(corner + np.array([(-AROUND, -AROUND), (CELL + AROUND, -AROUND), (CELL + AROUND, CELL + AROUND), (-AROUND, CELL + AROUND)])))
        yield cell, *([items[k] for k in tree.query(square, predicate='intersects')] for tree, items in zip(trees, (roads, zones, houses)))


# Half the width of a crossing for bicycles, for one direction and for both, and how wide tracks are.
HALF = {'track': 1.0, 'wide': 1.5}
WIDTH = {'track': 1.7, 'wide': 2.6, 'link': 1.7}
FLAT = dict(cap_style='flat', join_style='mitre', mitre_limit=2)


def strip(line, low, high):
    """The ground between two offsets to the right of a line."""
    middle, half = (low + high) / 2, (high - low) / 2
    moved = shapely.offset_curve(line, middle, quad_segs=2, join_style='mitre', mitre_limit=2) if abs(middle) > 0.02 else line
    return moved.buffer(half, **FLAT) if not moved.is_empty and half > 0.05 else shapely.Polygon()


def direction(shape):
    """Which way a shape runs, and how long and wide it is."""
    c = shapely.get_coordinates(shapely.minimum_rotated_rectangle(shape))
    a, b = c[1] - c[0], c[2] - c[1]
    long_, wide = np.hypot(*a), np.hypot(*b)
    if long_ < wide:
        a, long_, wide = b, wide, long_
    return a / max(long_, 1e-6), long_, wide


def spans(shapes, reach):
    """What lies between pieces of the same strip: white signs, a cyclist, a manhole."""
    tree = STRtree(shapes)
    found = []
    for i, j in zip(*tree.query(shapes, predicate='dwithin', distance=reach)):
        if i >= j:
            continue
        a, b = shapes[i], shapes[j]
        p, q = shapely.get_coordinates(shapely.shortest_line(a, b))
        gap = math.dist(p, q)
        middle = (np.array(p) + q) / 2
        near = shapely.Point(middle).buffer(gap / 2 + 1.4)
        ends = [a.intersection(near), b.intersection(near)]
        if min(end.area for end in ends) < 0.5:
            continue
        way = shapely.get_coordinates(ends[1].centroid)[0] - shapely.get_coordinates(ends[0].centroid)[0]
        way = way / max(np.hypot(*way), 1e-6)
        # Two lanes side by side stay two.
        if any(long_ > 1.8 * wide and abs(way[0] * run[1] - way[1] * run[0]) > 0.45 for run, long_, wide in map(direction, (a, b))):
            continue
        found.append(shapely.convex_hull(shapely.union_all(ends)))
    return found


def tidy(shapes, least, reach=0.0):
    """Shapes from several squares as one, without seams, dents of single pixels and corners that nobody painted. Pieces of a strip that lie closer than `reach` to each other become one."""
    whole = shapely.union_all([shape if shape.is_valid else shape.buffer(0) for shape in shapes], grid_size=0.01) if shapes else shapely.Polygon()
    if reach and not whole.is_empty:
        parts = [part for part in shapely.get_parts(whole) if part.geom_type == 'Polygon']
        whole = shapely.union_all([*parts, *spans(parts, reach)], grid_size=0.01)
    whole = whole.buffer(0.35, quad_segs=2).buffer(-0.7, quad_segs=2).buffer(0.37, quad_segs=2)
    return [shapely.simplify(part, 0.16) for part in shapely.get_parts(whole) if part.geom_type == 'Polygon' and part.area > least]


class Paint:
    """Where the photos show coloured asphalt."""

    def __init__(self, shapes):
        self.shapes = shapes
        self.tree = STRtree(shapes) if shapes else None

    def within(self, area):
        if self.tree is None:
            return shapely.Polygon()
        near = self.tree.query(area, predicate='intersects')
        return shapely.union_all([self.shapes[k] for k in near]).intersection(area) if len(near) else shapely.Polygon()


def beside_line(line, others, tree, reach):
    """Lines that run along another one: (its number, how far to the right it lies, how much of the line it covers)."""
    c = shapely.get_coordinates(line)
    way = c[-1] - c[0]
    way = way / max(np.hypot(*way), 1e-6)
    middle = line.interpolate(0.5, normalized=True)
    found = []
    for k in tree.query(line, predicate='dwithin', distance=reach):
        d = shapely.get_coordinates(others[k])
        run = d[-1] - d[0]
        run = run / max(np.hypot(*run), 1e-6)
        if abs(way[0] * run[1] - way[1] * run[0]) > 0.22:
            continue
        s = np.sort([line.project(shapely.Point(p)) for p in (d[0], d[-1])])
        near = others[k].interpolate(others[k].project(middle))
        foot = line.interpolate(line.project(near))
        right = np.array((-way[1], way[0]))
        found.append((int(k), float((near.x - foot.x) * right[0] + (near.y - foot.y) * right[1]), float(s[1] - s[0]) / line.length))
    return found


def crossings(network, free, photo, red, ground):
    """The broken lines on both sides of where bicycles cross a street, and red asphalt between them. What the photo shows is drawn already; this says what is missing where it shows nothing, and which
    ground is red there: ([lines], [shapes], how many crossings are known how)."""
    known = [(line, HALF['track']) for kind, line in facilities() if kind == 'crossing']
    tree = STRtree([line for line, _ in known]) if known else None
    for path in network['paths']:
        if path['level'] == 0 and (path['sub'] == 'cycle_crossing' or path['kind'] == 'cycleway' and path['sub'] != 'crosswalk'):
            middle = path['line'].interpolate(0.5, normalized=True)
            if tree is None or not len(tree.query(middle, predicate='dwithin', distance=3.5)):
                known.append((path['line'], HALF['track']))
    painted = [shapely.LineString(points) for style, points in free if style == 'furt']
    marks = STRtree(painted) if painted else None
    lines, shapes, tally = [], [], Counter()
    axes = STRtree(ground)
    for whole, half in known:
        near = axes.query(whole, predicate='intersects')
        if not len(near):
            continue
        for part in shapely.get_parts(whole.intersection(shapely.union_all([ground[k] for k in near]))):
            if part.geom_type != 'LineString' or part.length < 3.5:
                continue
            seen = beside_line(part, painted, marks, 2.6) if marks else []
            sides = {side: min((abs(off) for _, off, share in seen if off * side > 0.35 and share > 0.35), default=None) for side in (1, -1)}
            points = shapely.get_coordinates(shapely.line_interpolate_point(part, np.arange(0.5, part.length, 1.0)))
            open_ = np.nan_to_num(photo.at(points), nan=0.0)
            colour = red.within(strip(part, -half, half))
            if sides[1] is None and sides[-1] is None:
                if open_.mean() > 0.65:
                    tally['bare' if colour.area < 0.3 * 2 * half * part.length else 'red without lines'] += 1
                    continue
                tally['hidden'] += 1
                sides = {1: half, -1: half}
                lines += [shapely.offset_curve(part, side * half) for side in (1, -1)]
            elif None in sides.values():
                tally['one side seen'] += 1
                hidden = 1 if sides[1] is None else -1
                sides[hidden] = max(2 * half - sides[-hidden], 0.6)
                if open_.mean() < 0.8:
                    lines.append(shapely.offset_curve(part, hidden * sides[hidden]))
            else:
                tally['seen'] += 1
            # Red goes on under a tree or a lorry.
            space = strip(part, -sides[-1], sides[1])
            if colour.area > 0.35 * space.area * max(open_.mean(), 0.2) and open_.mean() < 0.9:
                shapes.append(space)
    return [line for line in lines if line.geom_type == 'LineString' and line.length > 1], shapes, tally


def lanes(network, photo, red):
    """Red asphalt on lanes for bicycles where the photo does not show all of it: whoever paints a lane paints it from one end to the other."""
    shapes = []
    for edge in network['edges']:
        if edge['level'] != 0 or edge['rank'] < 2 or edge['line'].length < 8:
            continue
        for side, (wide, _, _) in enumerate(edge['bikes']):
            if wide < 0.8:
                continue
            inner = edge['mid'] - edge['back'] * edge['lane'] - edge['strip'][0] if side == 0 else edge['mid'] + edge['fore'] * edge['lane'] + edge['strip'][1]
            low, high = (inner - wide, inner) if side == 0 else (inner, inner + wide)
            space = strip(edge['line'], low, high)
            if space.is_empty:
                continue
            colour = red.within(space)
            points = shapely.get_coordinates(shapely.line_interpolate_point(edge['line'], np.arange(1, edge['line'].length, 2.0)))
            open_ = float(np.nan_to_num(photo.at(points), nan=0.0).mean())
            if colour.area > 0.5 * space.area * max(open_, 0.15) and open_ < 0.95:
                shapes.append(space)
    return shapes


def tracks(network):
    """Tracks of the city in place of those that the map has beside them: ([(line, width)], numbers of the paths whose own track they replace)."""
    own = [(kind, line) for kind, line in facilities() if kind in WIDTH]
    if not own:
        return [], []
    lines = [line for _, line in own]
    tree = STRtree(lines)
    gone = []
    for index, path in enumerate(network['paths']):
        if path['level'] or path['sub'] in ('crosswalk', 'cycle_crossing') or not (path['kind'] == 'cycleway' or path['shared']) or path['line'].length < 3:
            continue
        points = shapely.line_interpolate_point(path['line'], (np.arange(max(int(path['line'].length / 4), 2)) + 0.5) / max(int(path['line'].length / 4), 2), normalized=True)
        if len(np.unique(tree.query(points, predicate='dwithin', distance=4.2 if path['kind'] == 'cycleway' else 3.4)[0])) > 0.6 * len(points):
            gone.append(index)
    return [(line, WIDTH[kind]) for kind, line in own], gone
