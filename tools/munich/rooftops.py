"""What stands on roofs: dormers, chimneys, stair heads and machines where a laser measured them (bumps.py), solar panels and windows where the aerial photo shows them. Roofs that nobody measured, or
that were changed since, get all of it from the photo.

It says where and how large, never what a photo shows: the pictures of all things are those of the game."""
import math

import numpy as np
import shapely
from scipy import ndimage

import bumps
import ground
import photo
from area import PACK
from houses import FELT, HALL, HOME, OFFICE, SEAM, TILES
from plan import SIZE, every as kinds

STEP = 0.4
FLAT = 0.12
PANELS = [(name, *SIZE[name]) for name in ('solar_5x3', 'solar_5x2', 'solar_3x3', 'solar_3x2', 'solar_2x3', 'solar_2x2', 'solar_5x1', 'solar_3x1', 'solar_2x1')]
# What may stand on a flat roof, by how it looks from above.
BRIGHT = 'ac_unit ac_unit_double ac_3x1 ac_4x1 ac_2x2 ac_3x2 ac_4x2 ac_1x3 ac_1x2 duct duct_short duct_long duct_short_v duct_long_v vent_turbine skylight_dome skylight_pyramid skylight_long skylight_gable_medium skylight_gable_wide'
# By their height, where it is known.
LOW = 'skylight_dome skylight_pyramid skylight_long skylight_gable_small skylight_gable_medium skylight_gable_wide skylight_gable_xl vent_turbine duct_short duct_short_v duct_long duct_long_v'
HIGH = 'ac_unit ac_unit_double ac_3x1 ac_4x1 ac_2x2 ac_3x2 ac_4x2 ac_1x3 ac_1x2 duct duct_short duct_long duct_short_v duct_long_v vent_turbine'
CHIMNEYS = {colour: [(SIZE[f'chimney_{colour}_{count}'][0], f'chimney_{colour}_{count}') for count in (1, 3, 4)] for colour in ('brick', 'white', 'grey')}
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


def blue(face, rest):
    """Cells of a face that are bluer than the `rest` of the same roof, as panels are, which mirror the sky."""
    if not face.flat and face.gy <= -0.7 * face.fall:
        return np.zeros_like(face.inside)
    found = face.inside & (face.warm < min(rest - 10, -6)) & (face.light > 86) & (face.light < 205)
    return ndimage.binary_opening(ndimage.binary_closing(found), np.ones((3, 4)))


def slated(faces, masks, large):
    """Faces that slates or zinc cover, which are as blue as panels: whole sides of a block, and whole sides of a house that meet at a corner."""
    whole = [f for f, face in faces if not face.flat and masks[f].sum() > 0.6 * max(face.inside.sum(), 1)]
    ways = {f: face.angle for f, face in faces}
    return {f for f in whole if large or any(abs(math.sin(ways[f] - ways[g])) > 0.6 for g in whole)}


def panels(face, solar, mapped, put):
    """Lays solar panels where the map has some, and onto the cells that look like them. Returns the cells that they cover."""
    solar = solar.copy()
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


def nearest(names, wide, deep, roll):
    """The thing whose size is closest to what was measured."""
    return min((abs(SIZE[name][0] - wide) + abs(SIZE[name][1] - deep) + (2 if SIZE[name][0] > wide + 1 or SIZE[name][1] > deep + 1 else 0) + roll.random() * 0.4, name) for name in kinds(names))[1]


def colour_of(face, where):
    """Colour of the sunny half of some cells."""
    rows, columns, cells = where
    light, colour = face.light[rows, columns][cells], face.colour[rows, columns][cells]
    return np.median(colour[light >= np.median(light)], axis=0)


def standing(face, up, solar, put, plant, box, roll):
    """What a laser measured on a flat roof: real boxes for stair heads and the like, machines and skylights of the right size for the rest."""
    for _, u, v, wide, deep, height, foot, fill, where in bumps.on_flat(face, up, STEP, plant):
        rows, columns, cells = where
        if solar[rows, columns][cells].mean() > 0.4 or face.plant[rows, columns][cells].mean() > 14:
            continue
        rises = height - foot
        if rises > 1.7 and wide * deep > 4 and min(wide, deep) > 1.5 and fill > 0.55:
            box(u, v, wide, deep, height, colour_of(face, where))
        elif max(wide, deep) < 0.7:
            put('vent_pipe', u, v, 0)
        elif max(wide, deep) < 16:
            # Skylights are low and brighter than the roof, or as blue as the sky.
            bright = face.light[rows, columns][cells].mean() > face.usual + 6 or face.warm[rows, columns][cells].mean() < face.usual_warm - 8
            names = LOW if rises < 0.95 and bright else HIGH
            columns_, rows_ = max(round(wide / 7), 1), max(round(deep / 7), 1)
            name = nearest(names, wide / columns_, deep / rows_, roll)
            for i in range(columns_):
                for k in range(rows_):
                    put(name, u + (i - (columns_ - 1) / 2) * wide / columns_, v + (k - (rows_ - 1) / 2) * deep / rows_, 0)


def raised(face, up, solar, put, dormer, roll):
    """Dormers and chimneys that a laser measured on a pitched roof, and windows where the photo shows a small patch that does not stand out."""
    for what, u, v, *more in bumps.on_slope(face, up, STEP):
        where = more[-1]
        if solar[where[0], where[1]][where[2]].mean() > 0.5:
            continue
        if what == 'chimney':
            wide, deep, *_ = more
            colour = colour_of(face, where)
            sort = 'brick' if colour[0] - colour[2] > 24 else 'white' if ground.light_of(colour) > 150 else 'grey'
            put(min((abs(size - max(wide, deep)), name) for size, name in CHIMNEYS[sort])[1], u, v, 0 if wide >= deep else math.pi / 2)
        else:
            dormer(u, v, *more[:-1], colour_of(face, where))
    limit = max(17, 0.15 * face.usual)
    # Shadows of chimneys and dormers are no windows.
    near = ndimage.binary_dilation(np.nan_to_num(up) > 0.3, np.ones((3, 3)), iterations=3)
    busy = face.inside & ~solar & ~near & ((np.abs(face.light - face.usual) > limit) | (face.warm < face.usual_warm - 26)) & (face.plant < 12)
    found = 0
    for u, v, w, h, fill, _ in blobs(ndimage.binary_opening(busy, np.ones((2, 2))), 0.6):
        if fill > 0.6 and w <= 1.7 and h <= 2.1 and found < face.shape.area / 14 and v > 0.6:
            put('roof_window', u, v, 0)
            found += 1


def windows(face, solar, put, dormer, roll):
    """Dormers, windows and chimneys on a pitched roof, as far as the photo tells."""
    limit = max(17, 0.15 * face.usual)
    busy = face.inside & ~solar & ((np.abs(face.light - face.usual) > limit) | (np.abs(face.warm - face.usual_warm) > 26)) & (face.plant < 12)
    busy = ndimage.binary_opening(busy, np.ones((2, 2)))
    found = 0
    for u, v, w, h, fill, (rows, columns, cells) in blobs(busy, 0.6):
        if fill < 0.45 or found > face.shape.area / 11:
            continue
        # Uphill is at the top.
        if 1.6 <= w <= 5.4 and 1.6 <= h <= 5 and 0.35 < face.fall < 2.2:
            wide = min(w * 0.86, 3.4)
            if dormer(u, v + h * 0.48, wide, min(1.9, 0.62 * wide + 0.9, h * face.fall * 0.95 + 0.6), 0, 0.84, colour_of(face, (rows, columns, cells))):
                found += 1
        elif w <= 1.6 and h <= 2:
            if v < 2.6 and roll.random() < 0.8:
                put(roll.choice(kinds('chimney_brick chimney_white chimney_grey')[:9]), u, v, 0)
            else:
                put('roof_window', u, v, 0)
            found += 1


def survey(pack, G, room, scenery, roll):
    """Puts everything onto the roofs of a pack and returns the dormers and boxes, which are small roofs themselves: (height, middle, faces as lists of corners with their heights, stuff, colour)."""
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
        masks, ups = {}, {f: bumps.above(face, STEP) if G['bumps'] else None for f, face in found}
        for f, face in found:
            # A roof has one colour, so a side that is much bluer than another one is covered with something.
            rest = max([face.usual_warm] + [other.usual_warm for g, other in found if other.flat == face.flat and data['stuff'][g] == data['stuff'][f] and not face.flat])
            masks[f] = blue(face, rest)
            if ups[f] is not None and face.fall >= bumps.STEEP:
                # Panels lie on the tiles, what rises above them is a dormer covered with metal.
                masks[f] &= ~ndimage.binary_dilation(np.nan_to_num(ups[f]) > 0.45)
        for f in slated(found, masks, kind != HALL and G['house_area'][index] > 400):
            masks[f][:] = False
        for f, face in found:

            def put(name, u, v, turn):
                x, y = face.at(u, v)
                room.put(name, float(x), float(y), face.angle + turn, 0, 0, True, 0, 0)

            def dormer(u, front, wide, height, falls, sides, colour):
                made = small_roof(face, u, front, wide, height, falls, sides)
                if made is None:
                    return False
                dormers.append((top_ + 0.1, *made, int(data['stuff'][f]), colour))
                return True

            def box(u, v, wide, deep, height, colour):
                x, y = face.at(u, v)
                corners = [face.at(u + a * wide / 2, v + b * deep / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                level = float(face.height(x, y)) + height
                dormers.append((level, (float(x), float(y)), [[(float(cx), float(cy), level) for cx, cy in corners]], SEAM if colour[2] > colour[0] + 6 else FELT, colour))
            solar = panels(face, masks[f], [shape for shape in solar_here if shape.intersects(face.shape)], put)

            def plant(u, v, w, h):
                corners = [face.at(u + a * w / 2, v + b * h / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                return scenery.on_roof('roof_home' if kind == HOME else 'roof', shapely.Polygon(corners).intersection(face.shape.buffer(-0.6)), face.angle, 0, min(1 + int(w * h / 260), 4))
            # Tiles need a slope, so a flat roof with tiles is one that the model does not know: rather nothing than machines on it.
            if face.flat and data['stuff'][f] == TILES:
                continue
            up = ups[f]
            if up is not None:
                if face.fall < bumps.STEEP:
                    standing(face, up, solar, put, plant, box, roll)
                else:
                    raised(face, up, solar, put, dormer, roll)
            elif face.flat:
                machines(face, solar, put, plant, roll)
            elif kind != HALL:
                windows(face, solar, put, dormer, roll)
    for k in pack.near(G['tall_tree']):
        x, y, words = G['tall'][k]
        if pack.x <= x < pack.x + PACK and pack.y <= y < pack.y + PACK:
            room.put(roll.choice(kinds(words)), x, y, 0, 0, 0, True, 0, 0)
    return dormers


def small_roof(face, u, front, wide, height, falls, sides):
    """The roof of a dormer: its middle and one face that leans on the roof behind it, or two with a ridge between them where it falls to both sides. `height` is that of its front above the roof."""
    front = min(front, face.down - 0.05)
    half = wide / 2
    ridge = sides > 0.32
    # How much more than the dormer the roof falls per metre, that is where they meet.
    gain = max(face.fall - falls, 0.12)
    eave = max(height - sides * half, 0.35) if ridge else height
    back, back_eave = height / gain, eave / gain
    x, y = face.at(u, front)
    foot = float(face.height(x, y))
    inside = face.shape.buffer(0.3)
    # Roofs end at their ridge, whatever stands on them.
    for short in (1, 0.8, 0.6, 0.45):
        reach = [(u - half, front - 0.4), (u + half, front - 0.4), (u - half, front - back_eave * short), (u + half, front - back_eave * short), (u, front - back * short)]
        if all(shapely.contains_xy(inside, *face.at(*place)) for place in reach):
            break
    else:
        return None
    back, back_eave = back * short, back_eave * short

    def corner(du, dv, up):
        cx, cy = face.at(u + du, front + dv)
        return float(cx), float(cy), foot + up
    if ridge:
        faces = [[corner(0, 0.15, height), corner(0, -back, height + falls * back), corner(side * half, -back_eave, eave + falls * back_eave), corner(side * half, 0.15, eave)] for side in (-1, 1)]
    else:
        faces = [[corner(-half, 0.15, height), corner(half, 0.15, height), corner(half, -back, height + falls * back), corner(-half, -back, height + falls * back)]]
    return (float(x), float(y)), faces
