"""What stands on roofs, found on the aerial photos: solar panels where dark blue lies on a roof, machines and skylights where something stands out from a flat one, dormers, windows and chimneys on tiles.

It says where and how large, never what a photo shows: the pictures of all things are those of the game."""
import math

import numpy as np
import shapely
from scipy import ndimage

import ground
import photo
from area import PACK
from houses import HALL, HOME, OFFICE
from plan import SIZE, every as kinds

STEP = 0.4
FLAT = 0.12
PANELS = [(name, *SIZE[name]) for name in ('solar_5x3', 'solar_5x2', 'solar_3x3', 'solar_3x2', 'solar_2x3', 'solar_2x2', 'solar_5x1', 'solar_3x1', 'solar_2x1')]
# What may stand on a flat roof, by how it looks from above.
BRIGHT = 'ac_unit ac_unit_double ac_3x1 ac_4x1 ac_2x2 ac_3x2 ac_4x2 ac_1x3 ac_1x2 duct duct_short duct_long duct_short_v duct_long_v vent_turbine skylight_dome skylight_pyramid skylight_long skylight_gable_medium skylight_gable_wide'
DARK = 'ac_unit ac_unit_double ac_3x1 ac_4x1 ac_2x2 ac_3x2 ac_4x2 ac_1x3 ac_1x2 duct duct_short duct_long duct_short_v duct_long_v stair_head vent_pipe vent_turbine skylight_long skylight_gable_wide skylight_gable_xl'


class Face:
    """A piece of a roof with the photo of it in rows along its eaves or its longest edge."""

    def __init__(self, outer, holes, tilt, pixels, left, top, neutral):
        self.points = outer
        self.shape = shapely.Polygon(outer[:, :2], [hole[:, :2] for hole in holes if len(hole) > 2])
        self.flat = tilt < FLAT
        centre = outer.mean(axis=0)
        (gx, gy), *_ = np.linalg.lstsq(outer[:, :2] - centre[:2], outer[:, 2] - centre[2], rcond=None)
        self.gx, self.gy, self.h = gx, gy, centre[2] - gx * centre[0] - gy * centre[1]
        self.fall = math.hypot(gx, gy)
        if self.flat or self.fall < 0.02:
            steps = np.diff(outer[:, :2], axis=0, append=outer[:1, :2])
            longest = steps[np.argmax(np.hypot(steps[:, 0], steps[:, 1]))]
            self.angle = math.atan2(longest[1], longest[0])
        else:
            # Downhill is the second axis.
            self.angle = math.atan2(-gy, -gx) - math.pi / 2
        self.ux, self.uy = math.cos(self.angle), math.sin(self.angle)
        u, v = self.turned(outer[:, 0], outer[:, 1])
        self.u0, self.v0 = u.min(), v.min()
        self.across, self.down = u.max() - self.u0, v.max() - self.v0
        gv, gu = np.mgrid[STEP / 2:self.down:STEP, STEP / 2:self.across:STEP]
        x, y = self.at(gu, gv)
        inner = self.shape.buffer(-0.45)
        self.inside = shapely.contains_xy(inner, x, y) if not inner.is_empty else np.zeros(gu.shape, dtype=bool)
        k = np.clip(np.stack(((x - left) / photo.SCALE, (y - top) / photo.SCALE), axis=-1).astype(int), 0, pixels.shape[0] - 1)
        colour = pixels[k[..., 1], k[..., 0]] / neutral
        self.colour = colour
        self.light = ground.light_of(colour)
        self.warm = colour[..., 0] - colour[..., 2]
        self.plant = colour[..., 1] - colour[..., 0]
        if self.inside.any():
            self.usual, self.usual_warm = np.median(self.light[self.inside]), np.median(self.warm[self.inside])

    def turned(self, x, y):
        return x * self.ux + y * self.uy, -x * self.uy + y * self.ux

    def at(self, u, v):
        u, v = u + self.u0, v + self.v0
        return u * self.ux - v * self.uy, u * self.uy + v * self.ux

    def height(self, x, y):
        return self.h + x * self.gx + y * self.gy


def blobs(mask, least=0.3):
    """Patches of a mask as (u, v, width, depth, how much of their box they fill, their cells), all in metres."""
    names, count = ndimage.label(mask)
    for name, (rows, columns) in enumerate(ndimage.find_objects(names), 1):
        cells = names[rows, columns] == name
        w, h = (columns.stop - columns.start) * STEP, (rows.stop - rows.start) * STEP
        if w * h < least:
            continue
        yield (columns.start + columns.stop) / 2 * STEP, (rows.start + rows.stop) / 2 * STEP, w, h, cells.mean(), (rows, columns, cells)


def panels(face, rest, mapped, put):
    """Lays solar panels where the map has some, and where a roof is bluer than the `rest` of the same roof. Returns the cells that they cover."""
    solar = np.zeros_like(face.inside)
    # Panels mirror the sky. So do slates and zinc, but those cover all sides of a house, also the one that never sees the sun.
    if face.flat or face.gy > -0.7 * face.fall:
        solar = face.inside & (face.warm < min(rest - 10, -6)) & (face.light > 86) & (face.light < 205)
        solar = ndimage.binary_opening(ndimage.binary_closing(solar), np.ones((3, 4)))
    for shape in mapped:
        gv, gu = np.mgrid[STEP / 2:face.down:STEP, STEP / 2:face.across:STEP]
        solar |= face.inside & shapely.contains_xy(shape, *face.at(gu, gv))
    taken = np.zeros_like(solar)
    for u, v, w, h, fill, (rows, columns, cells) in blobs(solar, 4):
        if fill < 0.5 or min(w, h) < 1.6:
            continue
        # Row by row, always the largest that fits onto what is dark.
        free = np.pad(cells, 1)[1:-1, 1:-1].copy()
        for name, long_, deep in PANELS:
            a, b = round(long_ / STEP), round(deep / STEP)
            if a > free.shape[1] + 1 or b > free.shape[0] + 1:
                continue
            for r in range(0, max(free.shape[0] - b, 0) + 1, max(b // 2, 1)):
                c = 0
                while c <= max(free.shape[1] - a, 0):
                    part = free[r:r + b, c:c + a]
                    if part.size and part.mean() > 0.78:
                        put(name, (columns.start + c + a / 2) * STEP, (rows.start + r + b / 2) * STEP, 0)
                        part[:] = False
                        c += a
                    else:
                        c += 2
        taken[rows, columns] |= cells
    return taken


def machines(face, solar, put, plant, roll):
    """One thing of the right size for everything that stands out from a flat roof, and a whole `plant` where much of it does."""
    limit = max(18, 0.13 * face.usual)
    away = face.light - face.usual
    busy = face.inside & ~solar & (np.abs(away) > limit) & (face.plant < 12)
    busy = ndimage.binary_opening(ndimage.binary_closing(busy), np.ones((2, 2)))
    found = 0
    for u, v, w, h, fill, (rows, columns, cells) in blobs(busy, 0.6):
        if fill < 0.35:
            continue
        if w * h > 60 and min(w, h) > 5 and (w * h > 110 or roll.random() < 0.4) and plant(u, v, w, h):
            continue
        if max(w, h) > 16 or w * h > 110 or found > face.shape.area / 14:
            continue
        # Part of a patch is the shadow of the thing.
        bright = away[rows, columns][cells].mean() > 0
        wide, deep = max(w * 0.85, 0.7), max(h * 0.85, 0.7)
        fitting = kinds(BRIGHT if bright else DARK)
        columns_, rows_ = max(round(wide / 7), 1), max(round(deep / 7), 1)
        wide, deep = wide / columns_, deep / rows_
        misses = sorted((abs(SIZE[name][0] - wide) + abs(SIZE[name][1] - deep) + (2 if SIZE[name][0] > wide + 1 or SIZE[name][1] > deep + 1 else 0) + roll.random() * 0.5, name) for name in fitting)
        for i in range(columns_):
            for k in range(rows_):
                put(misses[0][1], u + (i - (columns_ - 1) / 2) * wide, v + (k - (rows_ - 1) / 2) * deep, 0)
        found += 1


def windows(face, solar, put, dormer, roll):
    """Dormers, windows and chimneys on a pitched roof."""
    limit = max(17, 0.15 * face.usual)
    busy = face.inside & ~solar & ((np.abs(face.light - face.usual) > limit) | (np.abs(face.warm - face.usual_warm) > 26)) & (face.plant < 12)
    busy = ndimage.binary_opening(busy, np.ones((2, 2)))
    found = 0
    for u, v, w, h, fill, (rows, columns, cells) in blobs(busy, 0.6):
        if fill < 0.45 or found > face.shape.area / 11:
            continue
        # Uphill is at the top.
        if 1.6 <= w <= 5.4 and 1.6 <= h <= 5 and 0.35 < face.fall < 2.2:
            colour = np.median(face.colour[rows, columns][cells & (face.light[rows, columns] >= np.median(face.light[rows, columns][cells]))], axis=0)
            if dormer(u, v + h * 0.12, min(w * 0.86, 3.4), h, colour):
                found += 1
        elif w <= 1.6 and h <= 2:
            if v < 2.6 and roll.random() < 0.8:
                put(roll.choice(kinds('chimney_brick chimney_white chimney_grey')[:9]), u, v, 0)
            else:
                put('roof_window', u, v, 0)
            found += 1


def survey(pack, G, room, scenery, roll):
    """Puts everything onto the roofs of a pack and returns the dormers, which are small roofs themselves: (height, its corners as triangles and quads, stuff, colour)."""
    pixels, left, top = photo.of_pack(pack.x // PACK, pack.y // PACK)
    grey = np.median(G['street_colours'], axis=0)
    neutral = (grey / ground.light_of(grey)).astype(np.float32)
    data = G['house_data']
    first, faces, rings, points = data['first'], data['faces'], data['rings'], data['points']
    dormers = []
    for index in pack.houses:
        kind, top_, *_ = G['house'][index]
        c = G['houses'][index].centroid
        if kind not in (HOME, OFFICE, HALL) or G['house_area'][index] < 55 or not (pack.x <= c.x < pack.x + PACK and pack.y <= c.y < pack.y + PACK):
            continue
        found = []
        for f in range(first[index], first[index + 1]):
            own = [points[rings[r]:rings[r + 1]].astype(np.float64) for r in range(faces[f], faces[f + 1])]
            if data['area'][f] >= 16 and len(own[0]) >= 3 and (face := Face(own[0], own[1:], data['tilt'][f], pixels, left, top, neutral)).inside.any():
                found.append((f, face))
        solar_here = [G['solar'][k] for k in G['solar_tree'].query(G['houses'][index], predicate='intersects')]
        for f, face in found:

            def put(name, u, v, turn):
                x, y = face.at(u, v)
                room.put(name, float(x), float(y), face.angle + turn, 0, 0, True, 0, 0)

            def dormer(u, v, wide, deep, colour):
                made = gable(face, u, v, wide, deep)
                if made is None:
                    return False
                dormers.append((top_ + 0.1, *made, int(data['stuff'][f]), colour))
                return True
            # A roof has one colour, so a side that is much bluer than another one is covered with something.
            rest = max([face.usual_warm] + [other.usual_warm for g, other in found if other.flat == face.flat and data['stuff'][g] == data['stuff'][f] and not face.flat])
            solar = panels(face, rest, [shape for shape in solar_here if shape.intersects(face.shape)], put)

            def plant(u, v, w, h):
                corners = [face.at(u + a * w / 2, v + b * h / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                return scenery.on_roof('roof_home' if kind == HOME else 'roof', shapely.Polygon(corners).intersection(face.shape.buffer(-0.6)), face.angle, 0, min(1 + int(w * h / 260), 4))
            if face.flat:
                machines(face, solar, put, plant, roll)
            elif kind != HALL:
                windows(face, solar, put, dormer, roll)
    for k in pack.near(G['tall_tree']):
        x, y, words = G['tall'][k]
        if pack.x <= x < pack.x + PACK and pack.y <= y < pack.y + PACK:
            room.put(roll.choice(kinds(words)), x, y, 0, 0, 0, True, 0, 0)
    return dormers


def gable(face, u, v, wide, deep):
    """A dormer with a ridge that runs back into the roof: its middle and the two faces of its roof."""
    # Front in the lower part of what stands out, level ridge from there to the roof behind it.
    front = v + deep * 0.36
    high = min(1.9, 0.62 * wide + 0.9, deep * face.fall * 0.95 + 0.6)
    back = high / face.fall
    if front - back < 0.5 or front > face.down - 0.3:
        return None
    low = max(high - 0.42 * wide, 0.35)

    def corner(du, dv, up):
        x, y = face.at(u + du, front + dv)
        return x, y, up
    x, y = face.at(u, front)
    foot = face.height(x, y)
    half = wide / 2
    ridge, eave = foot + high, foot + low
    pair = [[corner(0, 0.2, ridge), corner(0, -back, ridge), corner(side * half, -low / face.fall, eave), corner(side * half, 0.2, eave)] for side in (-1, 1)]
    if not all(shapely.contains_xy(face.shape, *corner[:2]) for quad in pair for corner in quad[1:]):
        return None
    return (x, y), pair
