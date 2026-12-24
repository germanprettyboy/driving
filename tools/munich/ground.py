"""What the ground looks like, measured on the aerial photos: the colour of every field, lawn, square and river, and which part of a yard is paved."""
import math
import os
import time
from multiprocessing import Pool

import contourpy
import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage

import photo
from area import BOTTOM, CACHE, LEFT, PACK, RIGHT, TOP

# Metres per cell in which yards are looked at.
CELL = 0.8


def light_of(colour):
    return colour @ np.array((0.299, 0.587, 0.114))


def green_of(colour):
    """More than about 10 for plants, about 0 for stone and asphalt."""
    return 2 * colour[..., 1] - colour[..., 0] - colour[..., 2]


def sample(job):
    """Colours at places of one pack: ((column, row), points, whose points they are)."""
    (column, row), points, owners = job
    if not os.path.exists(os.path.join(photo.FOLDER, f'{column}_{row}.jpg')):
        return owners[:0], np.zeros((0, 3), dtype=np.uint8)
    pixels, left, top = photo.of_pack(column, row)
    at = np.clip(((points - (left, top)) / photo.SCALE).astype(int), 0, pixels.shape[0] - 1)
    return owners, pixels[at[:, 1], at[:, 0]]


def measure(shapes, name, most=160):
    """Median colour of every area, without its darkest third, which lies in the shade. Not a number where there is no photo. Kept in <cache>/<name>.npy."""
    file = os.path.join(CACHE, f'tones-{name}.npy')
    if os.path.exists(file):
        found = np.load(file)
        if len(found) == len(shapes):
            return found
    started = time.time()
    random = np.random.default_rng(5)
    points, owners = [], []
    for index, shape in enumerate(shapes):
        count = int(min(max(shape.area / 3, 8), most))
        x0, y0, x1, y1 = shape.bounds
        x0, y0, x1, y1 = max(x0, LEFT), max(y0, TOP), min(x1, RIGHT), min(y1, BOTTOM)
        if x1 - x0 < 0.5 or y1 - y0 < 0.5:
            continue
        tried = random.uniform((x0, y0), (x1, y1), (count * 4, 2))
        good = tried[shapely.contains_xy(shape, tried)][:count]
        points.append(good)
        owners.append(np.full(len(good), index))
    points, owners = np.concatenate(points), np.concatenate(owners)
    packs = np.floor(points / PACK).astype(int)
    names, member = np.unique(packs, axis=0, return_inverse=True)
    order = np.argsort(member.ravel(), kind='stable')
    limits = np.searchsorted(member.ravel()[order], np.arange(len(names) + 1))
    jobs = [(tuple(int(v) for v in place), points[order[a:b]], owners[order[a:b]]) for place, a, b in zip(names, limits, limits[1:])]
    with Pool(4) as pool:
        found = pool.map(sample, jobs, chunksize=2)
    owners, colours = np.concatenate([item[0] for item in found]), np.concatenate([item[1] for item in found]).astype(np.float32)
    light = light_of(colours)
    order = np.lexsort((light, owners))
    owners, colours = owners[order], colours[order]
    result = np.full((len(shapes), 3), np.nan, dtype=np.float32)
    first = np.flatnonzero(np.diff(owners, prepend=-1))
    for a, b in zip(first, np.append(first[1:], len(owners))):
        if b - a >= 4:
            result[owners[a]] = np.median(colours[a + (b - a) // 3:b], axis=0)
    np.save(file, result)
    print('measured', name, len(shapes), round(time.time() - started), 's', flush=True)
    return result


def at(points):
    """The colour of the photo at places, not a number where there is none."""
    packs = np.floor(points / PACK).astype(int)
    names, member = np.unique(packs, axis=0, return_inverse=True)
    order = np.argsort(member.ravel(), kind='stable')
    limits = np.searchsorted(member.ravel()[order], np.arange(len(names) + 1))
    jobs = [(tuple(int(v) for v in place), points[order[a:b]], order[a:b]) for place, a, b in zip(names, limits, limits[1:])]
    result = np.full((len(points), 3), np.nan, dtype=np.float32)
    with Pool(4) as pool:
        for places, colours in pool.imap_unordered(sample, jobs, chunksize=2):
            if len(places):
                result[places] = colours
    return result


class Look:
    """The photo of a pack in cells of 0.8 m."""

    def __init__(self, column, row):
        pixels, self.x, self.y = photo.of_pack(column, row)
        step = round(CELL / photo.SCALE)
        size = pixels.shape[0] // step * step
        blocks = pixels[:size, :size].reshape(size // step, step, size // step, step, 3)
        self.colour = blocks.mean(axis=(1, 3), dtype=np.float32)
        self.size = size // step
        self.light = light_of(self.colour)
        self.green = green_of(self.colour)
        self.slopes = None

    def mask(self, shapes):
        image = Image.new('L', (self.size, self.size), 0)
        pen = ImageDraw.Draw(image)
        for shape in shapes:
            for part in shapely.get_parts(shape):
                if part.geom_type != 'Polygon' or part.is_empty:
                    continue
                pen.polygon([tuple(p) for p in (shapely.get_coordinates(part.exterior) - (self.x, self.y)) / CELL], fill=1)
                for hole in part.interiors:
                    pen.polygon([tuple(p) for p in (shapely.get_coordinates(hole) - (self.x, self.y)) / CELL], fill=0)
        return np.asarray(image, dtype=bool)

    def at(self, points):
        """Colours at places."""
        k = np.clip(((np.asarray(points) - (self.x, self.y)) / CELL).astype(int), 0, self.size - 1)
        return self.colour[k[:, 1], k[:, 0]]

    def direction(self, shape):
        """In which direction the lines within a shape run, such as those that a plough leaves, or None without clear ones."""
        inside = self.mask([shape])
        if inside.sum() < 500:
            return None
        if self.slopes is None:
            self.slopes = np.gradient(ndimage.gaussian_filter(self.light, 0.7))
        a, b = self.slopes[1][inside], self.slopes[0][inside]
        xx, yy, xy = (a * a).sum(), (b * b).sum(), (a * b).sum()
        return 0.5 * math.atan2(2 * xy, xx - yy) + math.pi / 2 if math.hypot(xx - yy, 2 * xy) > 0.16 * (xx + yy) else None

    def outline(self, share, least):
        """Areas where a value is above one half, as polygons without crumbs."""
        filled = contourpy.contour_generator(z=share, fill_type='OuterOffset', corner_mask=False).filled(0.5, 9.0)
        parts = []
        for points, offsets in zip(*filled):
            rings = [points[a:b] * CELL + (self.x + CELL / 2, self.y + CELL / 2) for a, b in zip(offsets, offsets[1:]) if b - a > 3]
            if not rings:
                continue
            shape = shapely.Polygon(rings[0], [ring for ring in rings[1:] if _area(ring) > least])
            if shape.area > least:
                parts.append(shape)
        if not parts:
            return shapely.Polygon()
        shapes = shapely.simplify(np.array(parts, dtype=object), 0.45)
        return shapely.union_all(shapely.make_valid(shapes), grid_size=0.02)


def _area(ring):
    x, y = ring[:, 0], ring[:, 1]
    return abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) / 2


def yards(look, where, hidden):
    """Paved ground within `where`, light and dark, and bare soil. `hidden` are the houses and everything else that tells nothing about the ground."""
    known = look.mask([where]) & ~look.mask(hidden)
    if not known.any():
        return {}
    light, green, colour = look.light, look.green, look.colour
    warm = colour[..., 0] - colour[..., 2]
    plant = (green > 9) & (light < 190)
    soil = ~plant & (warm > 30) & (light > 70)
    stone = ~plant & ~soil
    weight = ndimage.gaussian_filter(known.astype(np.float32), 1.3)
    share = lambda what: np.where(weight > 0.02, ndimage.gaussian_filter((what & known).astype(np.float32), 1.3) / np.maximum(weight, 0.02), 0)
    paved = share(stone)
    # A yard has one look: whether it is light or dark is seen in patches of some metres.
    tone = ndimage.gaussian_filter(np.where(stone & known, light, 0), 5) / np.maximum(ndimage.gaussian_filter((stone & known).astype(np.float32), 5), 0.02)
    result = {}
    for name, value, least in (('light', np.where(tone > 142, paved, 0), 22), ('dark', np.where(tone <= 142, paved, 0), 22), ('soil', share(soil), 30)):
        shape = look.outline(value, least)
        if not shape.is_empty:
            result[name] = shape.intersection(where)
    return result



# How many metres apart tractors leave their tracks in a field, and the wheels of a tractor.
TRACKS, WHEELS = 18, 1.9


def joined(marks, smooth, inside, least=330, step=16):
    """Neighbouring patches as one where no edge runs between them, and crumbs as a part of what lies beside them."""
    # How much the colour changes from one side of an edge to the other, whatever it does far away from there.
    edge = np.sqrt(sum(gy ** 2 + gx ** 2 for gy, gx in (np.gradient(smooth[..., k]) for k in range(3)))) * 2.2 * 2.5
    pairs, height = [], []
    for a, b, h in ((marks[:, :-1], marks[:, 1:], np.maximum(edge[:, :-1], edge[:, 1:])), (marks[:-1], marks[1:], np.maximum(edge[:-1], edge[1:]))):
        found = (a != b) & (a > 0) & (b > 0)
        pairs.append(np.column_stack((np.minimum(a, b)[found], np.maximum(a, b)[found])))
        height.append(h[found])
    pairs, height = np.concatenate(pairs), np.concatenate(height)
    root = np.arange(marks.max() + 1)

    def top(k):
        while root[k] != k:
            root[k] = root[root[k]]
            k = root[k]
        return k
    if len(pairs):
        names, owner = np.unique(pairs, axis=0, return_inverse=True)
        mean = np.bincount(owner.ravel(), height) / np.bincount(owner.ravel())
        for (a, b), high in zip(names, mean):
            if high < step:
                root[top(a)] = top(b)
    marks = np.array([top(k) for k in range(len(root))])[marks]
    size = np.bincount(marks.ravel())
    small = (size < least)[marks]
    if (inside & ~small).any():
        rows, columns = ndimage.distance_transform_edt(small | ~inside, return_distances=False, return_indices=True)
        marks = np.where(inside, marks[rows, columns], 0)
        return marks
    return np.where(small | ~inside, 0, marks)


def crops(look, where, grey):
    """Fields within `where` as they were on the day of the photo: (surface, shape, colour) and the tracks of the tractors in them. `grey` is the grey of the streets."""
    known = look.mask([where])
    if known.sum() < 400:
        return [], []
    step = 2
    size = look.size // step * step
    fewer = lambda values: values[:size, :size].reshape(size // step, step, size // step, step, -1).mean(axis=(1, 3), dtype=np.float32)
    inside = fewer(known.astype(np.float32)[..., None])[..., 0] > 0.6
    colour = fewer(look.colour) / (grey / light_of(grey)).astype(np.float32)
    weight = np.maximum(ndimage.gaussian_filter(inside.astype(np.float32), 2.2), 0.02)
    smooth = np.stack([ndimage.gaussian_filter(np.where(inside, colour[..., k], 0), 2.2) / weight for k in range(3)], axis=-1)
    light = light_of(smooth)

    def crop_of(colour):
        # What grows is greener than red, stubble and ripe corn are yellow and bright, soil is brown.
        return np.where(colour[..., 1] - colour[..., 0] > 5, 0, np.where((colour[..., 0] - colour[..., 2] > 32) & (light_of(colour) > 118), 1, 2))
    label = crop_of(smooth) * 4 + np.clip((light - 70) / 27, 0, 3).astype(int)
    votes = np.stack([np.where(inside, ndimage.gaussian_filter((label == k).astype(np.float32) * inside, 3.4), 0) for k in range(12)], axis=-1)
    label = np.where(inside, votes.argmax(axis=-1), -1)
    marks = np.zeros(label.shape, dtype=np.int32)
    for k in np.unique(label[label >= 0]):
        part, count = ndimage.label(label == k)
        marks = np.where(part > 0, part + marks.max(), marks)
    marks = joined(marks, smooth, inside)
    names = ('meadow', 'wheat', 'field')
    fields, tracks = [], []
    boxes = ndimage.find_objects(marks)
    for mark in np.unique(marks[marks > 0]):
        box_ = boxes[mark - 1]
        part = np.pad(marks[box_] == mark, 2)
        share = ndimage.gaussian_filter(part.astype(np.float32), 0.8)
        left, top = look.x + (box_[1].start - 2 + 0.5) * CELL * step, look.y + (box_[0].start - 2 + 0.5) * CELL * step
        shape = _polygons(share, 0.45, left, top, CELL * step, 90)
        if shape.is_empty:
            continue
        shape = shape.simplify(1.3).buffer(0.9, join_style='mitre').intersection(where)
        mine = np.median(colour[box_][marks[box_] == mark], axis=0)
        k = int(crop_of(mine))
        fields.append((names[k], shape, mine * grey / light_of(grey)))
        if k == 0 or shape.area < 2500:
            continue
        angle = look.direction(shape.buffer(-4))
        if angle is None:
            c = shapely.get_coordinates(shapely.minimum_rotated_rectangle(shape))
            sides = np.diff(c[:3], axis=0)
            dx, dy = sides[np.hypot(*sides.T).argmax()]
            angle = np.arctan2(dy, dx)
        tracks += [line for side in (-WHEELS / 2, WHEELS / 2) for line in rows(shape.buffer(-3), angle, TRACKS, side)]
    return fields, tracks


def _polygons(share, level, left, top, cell, least):
    filled = contourpy.contour_generator(z=share, fill_type='OuterOffset', corner_mask=False).filled(level, 9.0)
    parts = []
    for points, offsets in zip(*filled):
        rings = [points[a:b] * cell + (left, top) for a, b in zip(offsets, offsets[1:]) if b - a > 3]
        if rings and _area(rings[0]) > least:
            parts.append(shapely.Polygon(rings[0], [ring for ring in rings[1:] if _area(ring) > least]))
    return shapely.union_all(shapely.make_valid(np.array(parts, dtype=object))) if parts else shapely.Polygon()


def rows(shape, angle, apart, shift=0):
    """Parallel lines through a shape."""
    if shape.is_empty:
        return []
    (dx, dy), (x, y) = (np.cos(angle), np.sin(angle)), shapely.get_coordinates(shape.centroid)[0]
    c = shapely.get_coordinates(shape) - (x, y)
    along, across = c @ (dx, dy), c @ (-dy, dx)
    lines = [shapely.LineString([(x + dx * s - dy * t, y + dy * s + dx * t) for s in (along.min() - 1, along.max() + 1)]) for t in np.arange(across.min() + apart / 2, across.max(), apart) + shift]
    return [part for part in shapely.get_parts(shapely.intersection(np.array(lines, dtype=object), shape)) if part.geom_type == 'LineString' and part.length > 12] if lines else []
