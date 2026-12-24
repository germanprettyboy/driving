"""Hedges and bushes, read from the heights that a laser measured from an aircraft: narrow strips of plants become hedges with their real course, width and height, everything else that is
lower than a tree becomes bushes that cover the same ground. The photo tells plants from cars, sheds and walls.

Munich has one height every 50 cm (laser.py), Heidelberg one per metre (measured.py)."""
import math

import contourpy
import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage

import ground
import laser
import measured
import photo
from area import CITY, PACK
from survey import to_grid

CELL = 0.5
# What is lower is grass and flowers, what is higher is a tree.
LOW, HIGH = 0.55, 4.6
# So much wider than they are plants look, because a cell counts as soon as one twig reaches into it.
WIDER = 0.45 if CITY == 'munich' else 1.0
# Hedges are at most this wide and at least this long, in metres.
WIDE, LONG = 2.6, 3.0 if CITY == 'munich' else 4.0
# Metres between two bends of one.
STRAIGHT = 2.4
# Bushes that are wider, as radius, become several.
BUSH = 2.2
# Shrubs that are wide in all directions, at least this far from their edge in metres, are a thicket if they cover so many square metres.
THICK, THICKET = 2.8, 120
# What is thinner than this many metres is a fence or a wall. One height per metre cannot tell.
FENCES = CITY == 'munich'
THIN = 0.6 if FENCES else 0.0
# So far from their walls houses still make cells high.
WALLS = 0.9 if CITY == 'munich' else 1.7

# Metres around a pack that are looked at as well, so that no hedge ends at its edge.
AROUND = 12
# How hedges are drawn: half their width in px, how far their shadow falls in px, and their colour. Beside them the widths and heights in metres up to which each step counts.
HALVES, WIDTHS = (6, 9, 13, 19, 25), (0.75, 1.1, 1.6, 2.2, 99)
SHADOWS, HEIGHTS = (8, 14, 22, 32), (1.3, 2.1, 3.1, 99)
TONES = ('dark', 'green', 'light', 'red')
# How bright hedges are on the photos of a city: a quarter of them is darker than the first number, a fifth brighter than the second.
DARK, LIGHT = (88, 114) if CITY == 'heidelberg' else (68, 88)
STYLES = [f'hedge/{half}/{shadow}/{tone}' for half in HALVES for shadow in SHADOWS for tone in TONES]
# There are pictures of bushes up to this width in metres. What is wider looks like a small tree.
SMALL = 3.0
# What `bake.plant` calls a bush.
KIND = 4

MODEL = {}


def load():
    """Returns whether there are such heights."""
    if not measured.together():
        return False
    if CITY == 'munich':
        west, north, _, _ = laser.corner()
        MODEL.update(plants=laser.opened('plants', laser.PLANTS), left=west * 1000, top=north * 1000, cell=1000 / laser.PLANTS)
    else:
        MODEL.update(plants=measured.MODEL['laser'], ground=measured.MODEL['ground'], left=measured.MODEL['left'], top=measured.MODEL['top'], cell=1.0)
    return True


def heights(x, y, size):
    """Heights above the ground in metres over a square of the game, one every CELL. Zero where nothing stands."""
    (e0, n0), (e1, n1), (e2, n2) = to_grid([(x, y), (x + size, y), (x, y + size)])
    count = round(size / CELL)
    t = (np.arange(count) + 0.5) / count
    result = np.zeros((count, count), dtype=np.float32)
    cell, plants = MODEL['cell'], MODEL['plants']
    top, left = MODEL['top'], MODEL['left']
    # In strips, because the rows of the game lie across those of the survey.
    for a in range(0, count, 200):
        v = t[a:a + 200, None]
        column = ((e0 + t[None] * (e1 - e0) + v * (e2 - e0) - left) / cell).astype(np.int64)
        row = ((top - n0 - t[None] * (n1 - n0) - v * (n2 - n0)) / cell).astype(np.int64)
        good = (row >= 0) & (column >= 0) & (row < plants.shape[0]) & (column < plants.shape[1])
        if not good.any():
            continue
        r0, c0, r1, c1 = row[good].min(), column[good].min(), row[good].max() + 1, column[good].max() + 1
        if CITY == 'munich':
            part = np.asarray(plants[r0:r1, c0:c1], dtype=np.float32) / 10
        else:
            floor = np.asarray(MODEL['ground'][r0:r1, c0:c1], dtype=np.float32)
            part = np.where(floor > 0, np.maximum(np.asarray(plants[r0:r1, c0:c1], dtype=np.float32) - floor, 0), 0) / 100
        result[a:a + 200][good] = part[row[good] - r0, column[good] - c0]
    return result


def painted(shapes, x, y, count):
    """Which cells some shapes cover."""
    image = Image.new('1', (count, count))
    pen = ImageDraw.Draw(image)
    for part in shapely.get_parts(shapely.get_parts(np.asarray(list(shapes), dtype=object))):
        if part.geom_type != 'Polygon' or part.is_empty:
            continue
        pen.polygon([tuple(p) for p in (shapely.get_coordinates(part.exterior) - (x, y)) / CELL], fill=1)
        for hole in part.interiors:
            pen.polygon([tuple(p) for p in (shapely.get_coordinates(hole) - (x, y)) / CELL], fill=0)
    return np.array(image)


def crowned(trees, x, y, count, more=0.4):
    """Which cells lie below the crowns of known trees: rows of x, y and width of the crown."""
    image = Image.new('1', (count, count))
    pen = ImageDraw.Draw(image)
    for tx, ty, wide in trees:
        r = wide / 2 + more
        pen.ellipse([(tx - r - x) / CELL, (ty - r - y) / CELL, (tx + r - x) / CELL, (ty + r - y) / CELL], fill=1)
    return np.array(image)


def thinned(mask):
    """Makes everything one cell wide without tearing it apart, as Zhang and Suen do."""
    wide = mask.shape[1] + 2
    cells = np.pad(mask, 1).ravel()
    # Clockwise from the top.
    ways = np.array((-wide, -wide + 1, 1, wide + 1, wide, wide - 1, -1, -wide - 1))
    changed = True
    while changed:
        changed = False
        for turn in (0, 1):
            at = np.flatnonzero(cells)
            p = cells[at[:, None] + ways]
            count = p.sum(axis=1)
            steps = (~p & np.roll(p, -1, axis=1)).sum(axis=1)
            top, right, below, left = p[:, 0], p[:, 2], p[:, 4], p[:, 6]
            free = (~(top & right & below) & ~(right & below & left)) if turn == 0 else (~(top & right & left) & ~(top & below & left))
            gone = (count >= 2) & (count <= 6) & (steps == 1) & free
            if gone.any():
                cells[at[gone]] = False
                changed = True
    return cells.reshape(mask.shape[0] + 2, wide)[1:-1, 1:-1]


def traced(bones):
    """Lines through the cells that `thinned` left, in cells, from one branching to the next."""
    rows, columns = np.nonzero(bones)
    if len(rows) == 0:
        return []
    names = np.full(np.array(bones.shape) + 2, -1)
    names[rows + 1, columns + 1] = np.arange(len(rows))

    def pairs(dr, dc):
        other = names[rows + 1 + dr, columns + 1 + dc]
        k = np.flatnonzero(other >= 0)
        return k, other[k]
    found = [pairs(0, 1), pairs(1, 0)]
    for dc in (1, -1):
        k, other = pairs(1, dc)
        # Diagonal neighbours only count where no other cell connects them.
        alone = (names[rows[k] + 1, columns[k] + 1 + dc] < 0) & (names[rows[k] + 2, columns[k] + 1] < 0)
        found.append((k[alone], other[alone]))
    a, b = (np.concatenate(part) for part in zip(*found))
    if len(a) == 0:
        return []
    places = np.column_stack((columns, rows)) + 0.5
    lines = shapely.linestrings(np.stack((places[a], places[b]), axis=1))
    return [line for line in shapely.get_parts(shapely.line_merge(shapely.multilinestrings(lines)))]


def pruned(lines, short):
    """Without the little branches that rough edges leave behind."""
    for _ in range(2):
        ends = {}
        for line in lines:
            for p in (line.coords[0], line.coords[-1]):
                ends[p] = ends.get(p, 0) + 1
        kept = [line for line in lines if line.length >= short or min(ends[line.coords[0]], ends[line.coords[-1]]) > 1]
        if len(kept) == len(lines):
            break
        lines = [line for line in shapely.get_parts(shapely.line_merge(shapely.multilinestrings(kept)))] if kept else []
    return lines


def covered(deep, high, least):
    """Discs that together cover a mask, the widest first: rows of column, row, radius and height, in cells. `deep` tells how far each cell is from the edge."""
    peaks = np.argwhere((deep >= ndimage.maximum_filter(deep, 3)) & (deep >= least))
    order = np.argsort(-deep[peaks[:, 0], peaks[:, 1]], kind='stable')
    taken = np.zeros(deep.shape, dtype=bool)
    most = BUSH / CELL
    found = []
    for r, c in peaks[order]:
        if taken[r, c]:
            continue
        radius = min(float(deep[r, c]) + 0.3, most)
        found.append((c + 0.5, r + 0.5, radius, float(high[r, c])))
        reach = int(math.ceil(radius * 1.55))
        rows, columns = slice(max(r - reach, 0), r + reach + 1), slice(max(c - reach, 0), c + reach + 1)
        v, u = np.ogrid[rows.start - r:min(rows.stop, deep.shape[0]) - r, columns.start - c:min(columns.stop, deep.shape[1]) - c]
        taken[rows, columns] |= u * u + v * v < (radius * 1.5) ** 2
    return found


def lines_of(mask, high, wide, least, straight, whole=None):
    """The middle lines of everything that is narrower than `wide`, as (line, width, height). Widths and lengths are metres, lines are in cells. `whole` tells how far each cell is from the edge
    if nothing is hidden: a hedge that the street of the map cuts is no fence."""
    deep = ndimage.distance_transform_edt(np.pad(mask, 1))[1:-1, 1:-1]
    bones = thinned(mask) & (deep * 2 * CELL < wide + WIDER)
    found = []
    for line in pruned(traced(bones), 1.6 / CELL):
        line = shapely.simplify(line, 0.6 / CELL)
        long_ = line.length * CELL
        if long_ < least or long_ / (len(line.coords) - 1) < straight:
            continue
        along = shapely.get_coordinates(shapely.line_interpolate_point(line, np.arange(0.5, line.length))).astype(int)
        width = 2 * float(np.median(deep[along[:, 1], along[:, 0]])) * CELL - WIDER
        if whole is not None and width <= THIN < 2 * float(np.median(whole[along[:, 1], along[:, 0]])) * CELL - WIDER:
            width = THIN + 0.05
        if long_ > 2.2 * max(width, 0.6):
            found.append((line, max(width, 0.1), float(np.percentile(high[along[:, 1], along[:, 0]], 60))))
    return found


def without_crumbs(mask, least):
    """Only the parts of a mask that cover so many square metres."""
    names, count = ndimage.label(mask, np.ones((3, 3)))
    if count == 0:
        return mask
    size = np.bincount(names.ravel(), minlength=count + 1) * CELL * CELL
    size[0] = 0
    return (size > least)[names]


def beside(shape, lines, more):
    """Which cells lines with their widths cover, and `more` metres beside them."""
    image = Image.new('1', shape[::-1])
    pen = ImageDraw.Draw(image)
    for line, wide, *_ in lines:
        pen.line([tuple(p) for p in line.coords], fill=1, width=max(round((wide + WIDER + 2 * more) / CELL), 1))
    return np.array(image)


def find(high, plant, hidden):
    """Everything low that grows or stands in rows: hedges and fences as (line, width, height), bushes as (x, y, radius, height), all in cells apart from widths and heights, and which cells are
    a thicket. `high` are heights in metres, `plant` is 1 where a cell is green, `hidden` is where nothing may grow or something else is known to stand."""
    low = (high > LOW) & (high < HIGH)
    green = ndimage.uniform_filter(plant.astype(np.float32), 3) > 0.4
    # Gaps of one cell belong to it, single cells do not.
    whole = ndimage.binary_closing(low & green, np.ones((3, 3)))
    low &= ~hidden
    mask = without_crumbs(whole & ~hidden, 0.8)
    deep = ndimage.distance_transform_edt(np.pad(mask, 1))[1:-1, 1:-1]
    # What is wide in all directions is no garden any more: the game fills it with shrubs.
    core = deep * CELL > THICK
    thick = without_crumbs(mask & (ndimage.distance_transform_edt(~core) * CELL < THICK + 0.3), THICKET) if core.any() else core
    mask &= ~thick
    rows = lines_of(mask, high, WIDE, LONG, STRAIGHT, ndimage.distance_transform_edt(np.pad(whole, 1))[1:-1, 1:-1])
    hedges = [row for row in rows if row[1] > THIN]
    fences = [row for row in rows if row[1] <= THIN and row[2] < 2.3]
    rest = mask & ~beside(mask.shape, rows, 0.45)
    inner = ndimage.distance_transform_edt(np.pad(rest, 1))[1:-1, 1:-1] - WIDER / 2 / CELL
    bushes = covered(np.maximum(inner, 0), high, 0.45 / CELL)
    if FENCES:
        # Fences and walls also stand where nothing grows, but there only long straight ones are told apart from cars, tables and swings.
        bare = without_crumbs(low & (high < 2.6) & ~beside(mask.shape, rows, 0.6) & ~mask & ~thick, 1.2)
        fences += lines_of(bare, high, THIN, 5.0, 4.0)
    return hedges, fences, bushes, thick


def grow(pack, G, grey, shut, lots):
    """Hedges, fences, bushes and thickets of a pack, as the game draws them. `shut` are shapes where nothing grows, `lots` those where cars stand, of which dark ones look like plants.
    Leaves in `pack.hedges` where hedges and fences stand, as lines with their widths."""
    x, y = pack.x - AROUND, pack.y - AROUND
    high = heights(x, y, PACK + 2 * AROUND)
    count = len(high)
    pixels, left, top = photo.of_pack(pack.x // PACK, pack.y // PACK)
    middles = (np.arange(count) + 0.5) * CELL
    rows, columns = ((middles + y - top) / photo.SCALE).astype(int), ((middles + x - left) / photo.SCALE).astype(int)
    grey = np.asarray(grey, dtype=np.float32)
    lot = painted(lots, x, y, count)
    plant = np.zeros(high.shape, dtype=bool)
    for a in range(0, count, 200):
        c = pixels[rows[a:a + 200]][:, columns] / grey
        light = np.maximum(ground.light_of(c), 1)
        green = ground.green_of(c) / light
        plant[a:a + 200] = (green > np.where(lot[a:a + 200], 0.14, 0.07)) | (light < 62) & (green > -0.03) & ~lot[a:a + 200]
    found, fences, bushes, thick = find(high, plant, painted(shut, x, y, count))

    def colour(line):
        k = shapely.get_coordinates(shapely.line_interpolate_point(line, np.arange(0.5, line.length))).astype(int)
        return np.median(pixels[rows[k[:, 1]], columns[k[:, 0]]] / grey, axis=0)

    def placed(line):
        return shapely.transform(line, lambda c: c * CELL + (x, y))
    pack.hedges = []
    for line, wide, tall in found:
        half, shadow = HALVES[np.searchsorted(WIDTHS, wide)], SHADOWS[np.searchsorted(HEIGHTS, tall)]
        shape = placed(line)
        pack.hedges.append((shape, 2 * half / 20))
        pack.stroke(f'hedge/{half}/{shadow}/{TONES[tone_of(colour(line))]}', shape)
    mapped = shapely.union_all([line for line, _ in pack.mapped]).buffer(1.6) if pack.mapped else None
    if mapped is not None:
        shapely.prepare(mapped)
    for line, _, _ in fences:
        shape = placed(line)
        # Where the map has a wall or a fence, it knows which.
        if mapped is None or not mapped.intersects(shape) or shapely.length(shapely.intersection(shape, mapped)) < 0.4 * shape.length:
            pack.hedges.append((shape, 0.2))
            pack.stroke('fence', shape)
    # Hedges of the map that the laser did not see because something else is close, a house or a street.
    seen = shapely.union_all([shape.buffer(2) for shape, _ in pack.hedges]) if pack.hedges else None
    for line, style in pack.mapped:
        if style == 'hedge':
            for part in shapely.get_parts(line.difference(seen) if seen is not None else line):
                if part.length > 2:
                    pack.stroke('hedge', part)
                    pack.hedges.append((part, 0.8))
    for column, row, radius, tall in bushes:
        px, py = x + column * CELL, y + row * CELL
        if not (pack.x <= px < pack.x + PACK and pack.y <= py < pack.y + PACK):
            continue
        wide = 2 * radius * CELL
        kind = KIND
        if wide > SMALL:
            kind = (0, 0, 2, 3)[tone_of(pixels[rows[int(row)], columns[int(column)]] / grey)]
        pack.trees.append((px, py, tall, wide, kind))
    pack.scrub = outline(thick, x, y) if thick.any() else shapely.Polygon()


def tone_of(colour):
    """Which of the TONES comes closest to a colour of the photo."""
    light = float(ground.light_of(colour))
    if colour[0] > colour[1] * 1.07:
        return 3
    return 0 if light < DARK else 1 if light < LIGHT else 2


def outline(mask, x, y):
    """Polygons around the cells of a mask, with their corners rounded."""
    filled = contourpy.contour_generator(z=ndimage.gaussian_filter(mask.astype(np.float32), 1.5), fill_type='OuterOffset', corner_mask=False).filled(0.5, 9)
    shapes = []
    for points, offsets in zip(*filled):
        rings = [points[a:b] * CELL + (x + CELL / 2, y + CELL / 2) for a, b in zip(offsets, offsets[1:]) if b - a > 3]
        if rings:
            shape = shapely.Polygon(rings[0], [ring for ring in rings[1:] if shapely.Polygon(ring).area > 12])
            if shape.area > 30:
                shapes.append(shape.simplify(0.4))
    return shapely.union_all(shapely.make_valid(np.array(shapes, dtype=object)), grid_size=0.02) if shapes else shapely.Polygon()
