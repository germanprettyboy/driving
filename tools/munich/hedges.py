"""Hedges and bushes, read from the heights that a laser measured from an aircraft: narrow strips of plants become hedges with their real course, width and height, everything else that is
lower than a tree becomes bushes that cover the same ground. The photo tells plants from cars, sheds and walls.

Munich has one height every 50 cm (laser.py), Heidelberg one per metre (measured.py)."""
import math

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy import ndimage

import laser
import measured
from area import CITY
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
# So far from their walls houses still make cells high.
WALLS = 0.9 if CITY == 'munich' else 1.7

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


def find(high, plant, hidden):
    """Lines of hedges as (line, width, height) and bushes as (x, y, radius, height), all in cells apart from the heights. `high` are heights in metres, `plant` tells how sure a cell is green, from
    0 to 1, `hidden` is where nothing may grow or something else is known to stand."""
    mask = (high > LOW) & (high < HIGH) & ~hidden & (ndimage.uniform_filter(plant, 3) > 0.4)
    # Gaps of one cell belong to it, single cells do not.
    mask = ndimage.binary_closing(mask, np.ones((3, 3))) & ~hidden
    names, count = ndimage.label(mask, np.ones((3, 3)))
    if count == 0:
        return [], []
    size = ndimage.sum_labels(mask, names, np.arange(1, count + 1)) * CELL * CELL
    mask = np.concatenate(([False], size > 0.8))[names]
    deep = ndimage.distance_transform_edt(np.pad(mask, 1))[1:-1, 1:-1]
    # The middle of whatever is narrow. What is wider is no hedge.
    bones = thinned(mask) & (deep * 2 * CELL < WIDE + WIDER)
    lines = []
    for line in pruned(traced(bones), 1.6 / CELL):
        line = shapely.simplify(line, 0.6 / CELL)
        corners = shapely.get_coordinates(line)
        if line.length < LONG / CELL:
            continue
        along = shapely.get_coordinates(shapely.line_interpolate_point(line, np.arange(0.5, line.length))).astype(int)
        wide = 2 * float(np.median(deep[along[:, 1], along[:, 0]])) * CELL - WIDER
        # A hedge is much longer than it is wide, and somebody planted it in straight rows.
        if line.length * CELL < 2.2 * max(wide, 0.6) or line.length * CELL / (len(corners) - 1) < STRAIGHT:
            continue
        lines.append((line, max(wide, 0.5), float(np.percentile(high[along[:, 1], along[:, 0]], 60))))
    rest = mask
    if lines:
        near = Image.new('1', mask.shape[::-1])
        pen = ImageDraw.Draw(near)
        for line, wide, _ in lines:
            pen.line([tuple(p) for p in line.coords], fill=1, width=max(round((wide + WIDER + 0.9) / CELL), 1))
        rest = mask & ~np.array(near)
    inner = ndimage.distance_transform_edt(np.pad(rest, 1))[1:-1, 1:-1] - WIDER / 2 / CELL
    return lines, covered(np.maximum(inner, 0), high, 0.45 / CELL)
