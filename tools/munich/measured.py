"""Roofs from measured heights, for houses whose 3D model is too simple: Baden-Württemberg's model gives many large buildings one flat or gabled roof.

Heidelberg's height models have one number per square metre: `dom1` the highest point that a laser hit, `dgm1` the ground, and `ndom1`, which is made from photos, whatever stands above it. The last
one is blurred, so only trees.py uses it. Munich's heights come from laser.py. Planes are found in them one after another, their borders become ridges and valleys
where planes meet and steps in line with the walls where they do not, and these lines cut the ground plan into faces. A model that fits what was measured stays as it is.

    CITY=heidelberg python3 measured.py    # fetches the three models, 5 GB; houses.py, trees.py and bumps.py use them where they are"""
import io
import math
import os
import re
import zipfile
from concurrent.futures import ThreadPoolExecutor
from multiprocessing import Pool

import numpy as np
import shapely
from PIL import Image
from pyarrow import csv
from scipy import ndimage
from shapely import STRtree

import laser
from area import CACHE, CITY
from survey import from_grid, get, squares, to_grid

# Metres that a plane may be off, and how many cells it must cover.
CLOSE = 0.3
LEAST = 6
# This close to a wall in metres heights count less, because they may be a mixture of roof and ground.
BESIDE = 0.6
MOST_PLANES, MOST_LINES = 34, 40
# Nothing on a roof is steeper, only blurred walls are.
STEEPEST = 2.1
# What is lower is a yard.
GROUND = 1.3
# Two levels that differ by less are one.
LEVEL = 0.45
# What it costs in metres when a neighbour belongs to another plane, and in cubic metres when a border is a metre longer.
APART = 0.13
LONGER = 0.9
SMALLEST = 3.0


def sheet(folder, name, place, low, high):
    """2 x 2 km of a height model, one number per metre, from north to south; 0 where nothing was measured. Some models are pictures, others lists of east, north and height."""
    file = os.path.join(CACHE, folder, name % place)
    found = np.zeros((2000, 2000), dtype=np.float32)
    if not os.path.exists(file):
        return found
    west, north, read = place[0] * 1000, (place[1] + 2) * 1000, 0
    with zipfile.ZipFile(file) as pack:
        for member in pack.namelist():
            if member.endswith('.tif'):
                e, n = (int(v) for v in re.search(r'_32_(\d+)_(\d+)_1_', member).groups())
                with pack.open(member) as stream:
                    picture = Image.open(stream)
                    # Sheets at the border of the country are smaller, so their own corner counts.
                    x, y = picture.tag_v2[33922][3:5] if 33922 in picture.tag_v2 else (e * 1000, (n + 1) * 1000)
                    part = np.asarray(picture, dtype=np.float32)
                left, top = round(x) - west, north - round(y)
                found[top:top + part.shape[0], left:left + part.shape[1]] = np.where((part > low) & (part < high), part, 0)
            elif member.endswith('.xyz'):
                table = csv.read_csv(io.BytesIO(pack.read(member)), read_options=csv.ReadOptions(autogenerate_column_names=True), parse_options=csv.ParseOptions(delimiter=' '))
                x, y, z = (np.asarray(column) for column in table.columns)
                good = (z > low) & (z < high)
                found[(north - y[good]).astype(int), (x[good] - west).astype(int)] = z[good]
            else:
                continue
            read += 1
    if not read:
        raise ValueError(f'No heights in {file}')
    return found


# Folder in the cache and address of the models.
ABOVE, BELOW, LASER = ('heights', 'ndom1/ndom1_32_%d_%d_2_bw.zip'), ('ground', 'dgm/dgm1_32_%d_%d_2_bw.zip'), ('laser', 'dom1/dom1_32_%d_%d_2_bw.zip')


def heights(place):
    return sheet(ABOVE[0], os.path.basename(ABOVE[1]), place, 0, 200)


def terrain(place):
    return sheet(BELOW[0], os.path.basename(BELOW[1]), place, 20, 600)


def highest(place):
    return sheet(LASER[0], os.path.basename(LASER[1]), place, 20, 650)


# The models of the whole city in centimetres, and where they begin: metres of the survey's grid.
FILES = {'above': heights, 'ground': terrain, 'laser': highest}


def together():
    """Lays the sheets side by side, so that nobody has to think of their borders. Returns whether there are any."""
    if CITY == 'munich':
        if not os.path.exists(laser.LISTED):
            return False
        west, north, _, _ = laser.corner()
        MODEL.update(above=laser.opened('above', 1000), ground=laser.opened('ground', 1000), left=west * 1000, top=north * 1000)
        return True
    if not all(os.path.isdir(os.path.join(CACHE, folder)) for folder, _ in (ABOVE, BELOW, LASER)):
        return False
    places = squares(2, 1, 0)
    e, n = ([int(v) for v in ends] for ends in (np.min(places, axis=0), np.max(places, axis=0)))
    e, n = (e[0], n[0]), (e[1], n[1])
    for name, read in FILES.items():
        file = os.path.join(CACHE, name + '.npy')
        if not os.path.exists(file):
            whole = np.lib.format.open_memmap(file + '.part.npy', mode='w+', dtype=np.uint16, shape=((n[1] + 2 - n[0]) * 1000, (e[1] + 2 - e[0]) * 1000))
            with Pool(4) as pool:
                for (east, north), part in zip(places, pool.imap(read, places)):
                    row, column = (n[1] - north) * 1000, (east - e[0]) * 1000
                    whole[row:row + 2000, column:column + 2000] = np.round(part * 100)
            whole.flush()
            os.replace(file + '.part.npy', file)
        MODEL[name] = np.load(file, mmap_mode='r')
    MODEL['left'], MODEL['top'] = e[0] * 1000, (n[1] + 2) * 1000
    return True


MODEL = {}


def window(shape, margin=3):
    """The heights around a shape of the game in metres, above the usual ground there, and the functions that lead to its cells and back."""
    x0, y0, x1, y1 = shape.bounds
    corners = to_grid([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])
    column, row = math.floor(corners[:, 0].min()) - margin - MODEL['left'], MODEL['top'] - math.ceil(corners[:, 1].max()) - margin
    wide, deep = math.ceil(np.ptp(corners[:, 0])) + 2 * margin + 1, math.ceil(np.ptp(corners[:, 1])) + 2 * margin + 1
    if row < 0 or column < 0 or row + deep > MODEL['above'].shape[0] or column + wide > MODEL['above'].shape[1]:
        return None
    above, ground = (np.asarray(MODEL[name][row:row + deep, column:column + wide], dtype=np.float32) / 100 for name in ('laser' if 'laser' in MODEL else 'above', 'ground'))
    known = ground > 0
    if not known.any():
        return None
    if 'laser' in MODEL:
        above = np.where(known, above - ground, 0)
    z = np.where(above < GROUND, 0, above + np.where(known, ground - np.median(ground[known]), 0))
    left, top = MODEL['left'] + column + 0.5, MODEL['top'] - row - 0.5

    def there(points):
        grid = to_grid(points)
        return np.column_stack((grid[:, 0] - left, top - grid[:, 1]))

    def back(points):
        points = np.asarray(points, dtype=float)
        return from_grid(np.column_stack((points[:, 0] + left, top - points[:, 1])))
    return z, there, back


def better(walls, faces, random):
    """New faces for a house, as rings with three numbers per point, or nothing where the model fits what was measured, or where trees hide the roof."""
    result = []
    for part in shapely.get_parts(walls):
        if part.geom_type != 'Polygon' or part.area < 40:
            return None
        found = window(part)
        if found is None:
            return None
        z, there, back = found
        shape = shapely.Polygon(there(shapely.get_coordinates(part.exterior)), [there(shapely.get_coordinates(ring)) for ring in part.interiors]).buffer(0)
        if shape.geom_type != 'Polygon':
            return None
        rows, columns = np.mgrid[:z.shape[0], :z.shape[1]]
        inside = shapely.contains_xy(shape, columns, rows)
        # Houses that were built after the flight, and those under trees or glass.
        if inside.sum() < 9 or (z[inside] == 0).mean() > 0.6:
            return None
        old = []
        for rings in faces:
            c = np.asarray(rings[0], dtype=float)
            at = there(c[:, :2])
            middle = at.mean(axis=0)
            (a, b), *_ = np.linalg.lstsq(at - middle, c[:, 2] - c[:, 2].mean(), rcond=None)
            outline = shapely.Polygon(at, [there(np.asarray(ring, dtype=float)[:, :2]) for ring in rings[1:]])
            old.append((outline if outline.is_valid else outline.buffer(0), (a, b, c[:, 2].mean() - a * middle[0] - b * middle[1])))
        before = off_by(shape, z, old, True)
        # Whoever drew many slopes has looked closely, and small ones are hard to see in one height per metre.
        drawn = sum(math.hypot(a, b) > 0.15 for _, (a, b, _) in old) >= 4
        if before is not None and before[0] < 0.35 and before[1] < 1.2:
            return None
        new = rebuild(shape, z, random, old)
        after = off_by(shape, z, new)
        if after is None or after[0] > 0.4 or before is not None and cost(after) > (0.38 if drawn and before[0] < 0.8 else 0.65) * cost(before):
            return None
        for outline, (a, b, c) in new:
            rings = []
            for ring in (outline.exterior, *outline.interiors):
                at = shapely.get_coordinates(ring)[:-1]
                rings.append(np.column_stack((back(at), np.maximum(at @ (a, b) + c, 0.5))).astype(np.float32))
            result.append(rings)
    return result


def axes(shape):
    """The main directions of the walls, as angles below 90 degrees, the longest first."""
    c = shapely.get_coordinates(shape.exterior)
    d = np.diff(c, axis=0)
    length = np.hypot(d[:, 0], d[:, 1])
    angle = np.degrees(np.arctan2(d[:, 1], d[:, 0])) % 90
    result = []
    rest = length.copy()
    for _ in range(3):
        away = np.abs((angle[:, None] - angle[None, :] + 45) % 90 - 45)
        weight = np.where(away < 7, rest[None, :], 0).sum(axis=1)
        best = int(weight.argmax())
        if weight[best] < max(0.16 * length.sum(), 5):
            break
        mine = (away[best] < 7) & (rest > 0)
        turn = ((angle[mine] - angle[best] + 45) % 90 - 45) @ rest[mine] / rest[mine].sum()
        result.append(math.radians((angle[best] + turn) % 90))
        rest[mine] = 0
    return result


def local_planes(z, inside):
    """The plane through the 5 x 5 cells around every cell, and how far they are off it."""
    w = inside.astype(np.float64)
    rows, columns = np.mgrid[:z.shape[0], :z.shape[1]].astype(np.float64)
    middle = z[inside].mean() if inside.any() else 0.0
    h = np.where(inside, z - middle, 0.0)
    kernel = np.ones(5)

    def total(values):
        return ndimage.convolve1d(ndimage.convolve1d(values, kernel, axis=0, mode='constant'), kernel, axis=1, mode='constant')
    n, sx, sy, sz = total(w), total(w * columns), total(w * rows), total(h)
    x, y = columns, rows
    # Sums around the cell itself, which keeps the numbers small.
    sxx, syy, sxy = total(w * columns ** 2) - 2 * x * sx + n * x * x, total(w * rows ** 2) - 2 * y * sy + n * y * y, total(w * rows * columns) - x * sy - y * sx + n * x * y
    sxz, syz, szz = total(h * columns) - x * sz, total(h * rows) - y * sz, total(h * h)
    sx, sy = sx - n * x, sy - n * y
    good = inside & (n >= 9)
    a = np.stack((np.stack((sxx, sxy, sx), -1), np.stack((sxy, syy, sy), -1), np.stack((sx, sy, n), -1)), -2)[good]
    b = np.stack((sxz, syz, sz), -1)[good]
    a[:, (0, 1), (0, 1)] += 1e-6
    found = np.linalg.solve(a, b[..., None])[..., 0]
    off = np.sqrt(np.maximum(szz[good] - (found * b).sum(axis=1), 0) / n[good])
    planes = np.column_stack((found[:, 0], found[:, 1], found[:, 2] + middle - found[:, 0] * x[good] - found[:, 1] * y[good]))
    where = np.full(z.shape, -1)
    where[good] = np.arange(len(planes))
    return planes, off, where


def fitted(x, y, z, directions):
    """The plane through some cells. Nearly flat ones are flat, and those that fall nearly square to a wall do so."""
    mx, my, mz = x.mean(), y.mean(), z.mean()
    a = np.column_stack((x - mx, y - my))
    (gx, gy), *_ = np.linalg.lstsq(a, z - mz, rcond=None)
    fall = math.hypot(gx, gy)
    if fall < 0.055 or np.median(z) == 0:
        return 0.0, 0.0, float(np.median(z))
    angle = math.atan2(gy, gx)
    for axis in directions:
        away = (angle - axis + math.pi / 4) % (math.pi / 2) - math.pi / 4
        if abs(away) < 0.16:
            ux, uy = math.cos(angle - away), math.sin(angle - away)
            along = a[:, 0] * ux + a[:, 1] * uy
            fall = float(along @ (z - mz) / max(along @ along, 1e-6))
            gx, gy = fall * ux, fall * uy
            break
    return float(gx), float(gy), float(mz - gx * mx - gy * my)


def planes_of(z, inside, directions, random):
    """Planes that cover connected parts of a roof, the largest first, and which cell belongs to which."""
    labels = np.full(z.shape, -1)
    candidates, off, where = local_planes(z, inside)
    if len(candidates) == 0:
        return [], labels
    rows, columns = np.nonzero(inside)
    heights_ = z[inside]
    free = np.ones(len(rows), dtype=bool)
    least = max(LEAST, 0.004 * len(rows))
    result = []
    failed = 0
    while len(result) < MOST_PLANES and failed < 3 and free.sum() >= least:
        x, y, h = columns[free], rows[free], heights_[free]
        mine = where[y, x]
        good = np.flatnonzero((mine >= 0) & (off[mine] < 0.4))
        if len(good) == 0:
            break
        # The smoothest places are the best guesses, some others are looked at as well.
        chosen = good[np.argsort(off[mine[good]] + random.random(len(good)) * 0.12)[:48]]
        if len(good) > 48:
            chosen = np.concatenate((chosen, random.choice(good, 24)))
        chosen = chosen[np.hypot(*candidates[mine[chosen], :2].T) < STEEPEST]
        if len(chosen) == 0:
            break
        a, b, c = candidates[mine[chosen]].T
        near = np.abs(np.outer(a, x) + np.outer(b, y) + c[:, None] - h[None, :]) < CLOSE
        best, best_plane, best_size = None, None, 0
        for k in np.argsort(-near.sum(axis=1))[:5]:
            if near[k].sum() <= best_size:
                break
            plane = candidates[mine[chosen[k]]]
            part = None
            for _ in range(3):
                hit = np.abs(plane[0] * x + plane[1] * y + plane[2] - h) < CLOSE
                mask = np.zeros(z.shape, dtype=bool)
                mask[y[hit], x[hit]] = True
                names, count = ndimage.label(mask)
                if count == 0:
                    break
                size = np.bincount(names.ravel())
                size[0] = 0
                part = names[y, x] == size.argmax()
                if part.sum() < 4:
                    break
                plane = fitted(x[part], y[part], h[part], directions)
            if part is not None and part.sum() > best_size:
                best, best_plane, best_size = part, plane, int(part.sum())
        if best is None or best_size < least:
            failed += 1
            continue
        labels[y[best], x[best]] = len(result)
        result.append(best_plane)
        free[np.flatnonzero(free)[best]] = False
    return result, labels


def thin(part):
    """Whether a patch is nowhere three cells wide."""
    return not ndimage.binary_erosion(np.pad(part, 1), np.ones((3, 3))).any()


def alike(planes, labels):
    """Two neighbours that lie so close to each other that they are one, or nothing."""
    p = np.array(planes)
    pairs = set()
    for a, b in ((labels[:, :-1], labels[:, 1:]), (labels[:-1], labels[1:])):
        found = (a != b) & (a >= 0) & (b >= 0)
        pairs |= set(zip(np.minimum(a, b)[found].tolist(), np.maximum(a, b)[found].tolist()))
    for i, k in sorted(pairs):
        if math.dist(p[i, :2], p[k, :2]) > 0.16:
            continue
        rows, columns = np.nonzero((labels == i) | (labels == k))
        away = np.abs(np.column_stack((columns, rows, np.ones(len(rows)))) @ (p[i] - p[k]))
        if np.percentile(away, 70) < LEVEL:
            return i, k
    return None


def settled(z, inside, edge, planes, labels, directions):
    """Every cell with the plane that suits it and its neighbours, without crumbs."""
    rows, columns = np.nonzero(inside)
    h = z[inside]
    planes = [np.array(plane) for plane in planes]
    weight = np.where(edge[inside], 0.35, 1.0)
    for turn in range(3):
        p = np.array(planes)
        cost = np.minimum(np.abs(np.outer(columns, p[:, 0]) + np.outer(rows, p[:, 1]) + p[:, 2] - h[:, None]), 1.4) * weight[:, None]
        mine = labels[inside]
        mine = np.where(mine < 0, cost.argmin(axis=1), mine)
        for sweep in range(8):
            field = np.zeros((len(planes), *z.shape))
            field[mine, rows, columns] = 1
            around = np.stack([ndimage.convolve(one, np.array(((0.7, 1, 0.7), (1, 0, 1), (0.7, 1, 0.7))), mode='constant') for one in field])
            total = cost - APART * around[:, rows, columns].T
            new = total.argmin(axis=1)
            # Half of the cells at a time, or neighbours would swap for ever.
            swap = (rows + columns + sweep) % 2 == 0
            changed = (new != mine) & swap
            mine = np.where(swap, new, mine)
            if sweep > 1 and not changed.any():
                break
        labels = np.full(z.shape, -1)
        labels[inside] = mine
        # Crumbs go to their neighbours, and planes are measured again with the cells that they really have.
        crumbs = np.zeros(z.shape, dtype=bool)
        for k in range(len(planes)):
            names, count = ndimage.label(labels == k)
            for name, box in enumerate(ndimage.find_objects(names), 1):
                part = names[box] == name
                if part.sum() < LEAST or thin(part):
                    crumbs[box] |= part
        if crumbs.any() and not crumbs[inside].all():
            _, (near_r, near_c) = ndimage.distance_transform_edt(crumbs | ~inside, return_indices=True)
            labels = np.where(crumbs, labels[near_r, near_c], labels)
        kept = [k for k in range(len(planes)) if (labels == k).sum() >= LEAST]
        if not kept:
            return [], labels
        planes_, names = [], np.full(z.shape, -1)
        for k in kept:
            part = labels == k
            inner = part & ~edge if (part & ~edge).sum() >= 5 else part
            r, c = np.nonzero(inner)
            hh = z[inner]
            off = np.abs(planes[k][0] * c + planes[k][1] * r + planes[k][2] - hh)
            good = off < max(0.5, np.percentile(off, 70))
            planes_.append(np.array(fitted(c[good], r[good], hh[good], directions)) if good.sum() >= 5 else planes[k])
            names[part] = len(planes_) - 1
        planes, labels = planes_, names
        while len(planes) > 1 and (pair := alike(planes, labels)):
            i, k = pair
            labels[labels == k] = i
            labels[labels > k] -= 1
            del planes[k]
            part = labels == i
            r, c = np.nonzero(part & ~edge if (part & ~edge).sum() >= 5 else part)
            planes[i] = np.array(fitted(c, r, z[r, c], directions))
    return planes, labels


def straight(points, directions, near=0.75):
    """Lines (nx, ny, d) along steps: as few as possible, preferably in line with the walls."""
    result = []
    rest = points
    while len(rest) >= 4 and len(result) < 5:
        best, best_count = None, 0
        for axis in directions:
            for angle in (axis, axis + math.pi / 2):
                nx, ny = -math.sin(angle), math.cos(angle)
                d = rest[:, 0] * nx + rest[:, 1] * ny
                order = np.sort(d)
                count = np.searchsorted(order, order + 2 * near, side='right') - np.arange(len(order))
                k = int(count.argmax())
                if count[k] > best_count:
                    inner = order[k:k + count[k]]
                    best, best_count = (nx, ny, float(np.median(inner))), int(count[k])
        if len(rest) >= 6:
            # Walls inside a roof may have a direction of their own.
            middle = rest.mean(axis=0)
            _, _, v = np.linalg.svd(rest - middle, full_matrices=False)
            nx, ny = -v[0, 1], v[0, 0]
            d = (rest - middle) @ (nx, ny)
            count = int((np.abs(d) < near).sum())
            if count > best_count * 1.35 + 2:
                best, best_count = (nx, ny, float(middle @ (nx, ny))), count
        if best is None or best_count < 4:
            break
        result.append((*best, best_count))
        rest = rest[np.abs(rest[:, 0] * best[0] + rest[:, 1] * best[1] - best[2]) > near * 1.25]
    return result


def at_wall(line, walls):
    """A step that nearly goes on where a wall ends does exactly that."""
    nx, ny, d, count = line
    if len(walls):
        turn = walls[:, 0] * nx + walls[:, 1] * ny
        away = np.abs(walls[:, 2] * np.sign(turn) - d)
        near = np.flatnonzero((np.abs(turn) > 0.9965) & (away < 0.95))
        if len(near):
            k = near[np.argmin(away[near] - 0.04 * np.minimum(walls[near, 3], 15))]
            sign = np.sign(turn[k])
            return walls[k, 0] * sign, walls[k, 1] * sign, walls[k, 2] * sign, count
    return line


def borders(planes, labels, directions, shape, old=()):
    """The lines that cut a ground plan into the faces of its roof, those with the longest border first. Those of the `old` model come last."""
    c = np.concatenate([np.column_stack((a[:-1], a[1:])) for a in (shapely.get_coordinates(ring) for ring in (shape.exterior, *shape.interiors))])
    d = c[:, 2:] - c[:, :2]
    long_ = np.hypot(d[:, 0], d[:, 1])
    c, d, long_ = c[long_ > 1.5], d[long_ > 1.5], long_[long_ > 1.5]
    normal = np.column_stack((-d[:, 1], d[:, 0])) / long_[:, None]
    walls = np.column_stack((normal, (normal * c[:, :2]).sum(axis=1), long_))
    pairs = {}
    for dr, dc in ((0, 1), (1, 0)):
        a, b = labels[:labels.shape[0] - dr, :labels.shape[1] - dc], labels[dr:, dc:]
        rows, columns = np.nonzero((a != b) & (a >= 0) & (b >= 0))
        for r, c in zip(rows, columns):
            i, k = int(a[r, c]), int(b[r, c])
            pairs.setdefault((min(i, k), max(i, k)), []).append((c + dc / 2, r + dr / 2))
    lines = []
    for (i, k), points in pairs.items():
        points = np.array(points)
        a, b, c = planes[i] - planes[k]
        steep = math.hypot(a, b)
        if steep > 0.1:
            # Where both are equally high: a ridge, a valley or a hip.
            away = np.abs(points[:, 0] * a + points[:, 1] * b + c) / steep
            hit = away < 1.1
            if hit.sum() >= max(3, 0.35 * len(points)):
                lines.append((a / steep, b / steep, -c / steep, int(hit.sum()) + 2))
                points = points[~hit]
        lines += [at_wall(line, walls) for line in straight(points, directions)]
    lines.sort(key=lambda line: -line[3])
    inner = shape.buffer(-0.5)
    for part, _ in old:
        for ring in (part.exterior, *part.interiors) if part.geom_type == 'Polygon' else ():
            for (ax, ay), (bx, by) in zip(ring.coords, ring.coords[1:]):
                long_ = math.dist((ax, ay), (bx, by))
                if long_ > 2 and inner.contains(shapely.Point((ax + bx) / 2, (ay + by) / 2)):
                    nx, ny = -(by - ay) / long_, (bx - ax) / long_
                    lines.append((nx, ny, nx * ax + ny * ay, long_))
    kept = []
    for line in lines:
        if not any(abs(line[0] * other[0] + line[1] * other[1]) > 0.996 and abs(line[2] * np.sign(line[0] * other[0] + line[1] * other[1]) - other[2]) < 0.8 for other in kept):
            kept.append(line)
    return kept[:MOST_LINES]


def neighbours(pieces):
    """Which pieces of a plan touch which, and along how many metres."""
    seen, touching = {}, [dict() for _ in pieces]
    for k, piece in enumerate(pieces):
        for ring in (piece.exterior, *piece.interiors):
            c = [(round(x, 2), round(y, 2)) for x, y in ring.coords]
            for a, b in zip(c, c[1:]):
                key = (a, b) if a < b else (b, a)
                other = seen.setdefault(key, k)
                if other != k:
                    long_ = math.dist(a, b)
                    touching[k][other] = touching[k].get(other, 0) + long_
                    touching[other][k] = touching[other].get(k, 0) + long_
    return touching


def faces_of(shape, planes, labels, z, lines):
    """The ground plan cut along the lines, every piece with the plane that suits it, so that borders are short."""
    x0, y0, x1, y1 = shape.bounds
    far = math.hypot(x1 - x0, y1 - y0) + 5
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    cuts = []
    for nx, ny, d, _ in lines:
        away = d - (cx * nx + cy * ny)
        px, py = cx + nx * away, cy + ny * away
        cuts.append(((px - ny * far, py + nx * far), (px + ny * far, py - nx * far)))
    pieces = [shape]
    if cuts:
        net = shapely.union_all([shape.boundary, *shapely.get_parts(shapely.intersection(shapely.multilinestrings(cuts), shape))], grid_size=0.01)
        pieces = [piece for piece in shapely.get_parts(shapely.polygonize([net])) if shape.contains(piece.representative_point())]
    if not pieces:
        return []
    rows, columns = np.nonzero(labels >= 0)
    own = labels[rows, columns]
    p = np.array(planes)
    cost = np.minimum(np.abs(np.outer(columns, p[:, 0]) + np.outer(rows, p[:, 1]) + p[:, 2] - z[rows, columns][:, None]), 1.2)
    # What the neighbours said counts too.
    cost[np.arange(len(own)), own] -= 0.35
    at, piece = STRtree(pieces).query(shapely.points(columns, rows), predicate='within')
    total = np.zeros((len(pieces), len(planes)))
    np.add.at(total, piece, cost[at])
    count = np.bincount(piece, minlength=len(pieces))
    lost = np.flatnonzero(count == 0)
    if len(lost):
        spots = shapely.get_coordinates(shapely.point_on_surface(np.array(pieces, dtype=object)[lost]))
        near = ((spots[:, None, 0] - columns[None, :]) ** 2 + (spots[:, None, 1] - rows[None, :]) ** 2).argmin(axis=1)
        total[lost] = cost[near]
        count[lost] = 1
    total *= (shapely.area(pieces) / count)[:, None]
    name = total.argmin(axis=1)
    if len(pieces) > 1:
        touching = neighbours(pieces)
        for _ in range(8):
            changed = False
            for k, others in enumerate(touching):
                if not others:
                    continue
                border = np.full(len(planes), sum(others.values()))
                for other, long_ in others.items():
                    border[name[other]] -= long_
                new = int((total[k] + LONGER * border).argmin())
                if new != name[k]:
                    name[k], changed = new, True
            if not changed:
                break
    result = []
    for k in np.unique(name):
        whole = shapely.union_all([pieces[i] for i in np.flatnonzero(name == k)], grid_size=0.01)
        result += [[part, int(k)] for part in shapely.get_parts(whole) if part.geom_type == 'Polygon']
    # Slivers join the neighbour with the longest common border.
    result.sort(key=lambda item: item[0].area)
    while len(result) > 1 and result[0][0].area < SMALLEST:
        small = result.pop(0)[0]
        shared = [small.boundary.intersection(other.buffer(0.03)).length for other, _ in result]
        k = int(np.argmax(shared))
        if shared[k] > 0.05:
            joined = shapely.union_all([result[k][0].buffer(0.02, join_style='mitre'), small.buffer(0.02, join_style='mitre')]).buffer(-0.02, join_style='mitre')
            parts = [part for part in shapely.get_parts(joined) if part.geom_type == 'Polygon']
            result[k][0] = max(parts, key=lambda part: part.area)
            result.sort(key=lambda item: item[0].area)
    return result


def rebuild(shape, z, random, old=()):
    """Faces of the roof over a ground plan. `z` holds the heights of the cells around it, `shape` is measured in cells with (0, 0) in the middle of the first. Planes and ridges of an `old` model
    may be used again where they fit. Returns [(polygon, plane)], without yards that belong to the plan, or nothing."""
    rows, columns = np.mgrid[:z.shape[0], :z.shape[1]]
    inside = shapely.contains_xy(shape.buffer(-0.3), columns, rows)
    z = np.where(z < GROUND, 0, z)
    if (inside & (z > 0)).sum() < 14:
        return []
    edge = inside & ~shapely.contains_xy(shape.buffer(-BESIDE), columns, rows)
    if (inside & ~edge).sum() < 9:
        edge[:] = False
    directions = axes(shape) or [0.0]
    # Faces of the old model stay where their slope is right, moved to the height that was measured. Only what is left over gets new planes.
    kept, labels = moved(z, inside, old)
    # Beside a wall the numbers are a mixture of roof and ground.
    planes, added = planes_of(z, inside & ~edge & (labels < 0), directions, random)
    labels = np.where(added >= 0, added + len(kept), labels)
    planes = kept + planes
    if not planes:
        return []
    planes, labels = settled(z, inside, edge, planes, labels, directions)
    if not planes:
        return []
    lines = borders(planes, labels, directions, shape, old) if len(planes) > 1 else []
    faces = [(part, planes[k]) for part, k in faces_of(shape, planes, labels, z, lines) if planes[k][2] != 0 or planes[k][0] != 0]
    return [(part, (a, b, c - higher() * (abs(a) + abs(b)))) for part, (a, b, c) in faces]


def moved(z, inside, old):
    """The faces of an old model that slope as the roof does, each moved up or down to where it was measured, and the cells that lie in them."""
    rows, columns = np.nonzero(inside)
    h = z[inside]
    planes, labels = [], np.full(z.shape, -1)
    for part, (a, b, c) in sorted(old, key=lambda face: face[0].area):
        at = np.flatnonzero(shapely.intersects_xy(part, columns, rows) & (labels[rows, columns] < 0) & (h > 0))
        if len(at) < 4:
            continue
        off = h[at] - (a * columns[at] + b * rows[at] + c)
        by = float(np.median(off))
        good = np.abs(off - by) < 0.45
        if abs(by) < 2 and good.sum() > 0.6 * len(at):
            labels[rows[at[good]], columns[at[good]]] = len(planes)
            planes.append((a, b, c + by))
    return planes, labels


def higher():
    """How much of its slope per metre the number of a cell lies above its middle: Heidelberg's laser tells the highest point of every cell, Munich's numbers are means."""
    return 0.36 if 'laser' in MODEL else 0.0


def off_by(shape, z, faces, free=False):
    """How far faces are off what was measured, in metres: half of all cells are closer than the first number, nine of ten closer than the second. The third tells how much they slope another way,
    in metres per metre, which is what one sees from above. `free` lets the house as a whole stand a little higher or lower, because the model may count from another point of its ground."""
    rows, columns = np.mgrid[:z.shape[0], :z.shape[1]]
    inner = shape.buffer(-0.9)
    inside = shapely.contains_xy(inner if inner.area > 9 else shape.buffer(-0.3), columns, rows)
    if inside.sum() < 5 or not faces:
        return None
    x, y, h = columns[inside], rows[inside], z[inside]
    best, falls = np.full(len(x), np.nan), np.zeros((len(x), 2))
    for part, (a, b, c) in faces:
        at = np.flatnonzero(shapely.intersects_xy(part, x, y))
        top = a * x[at] + b * y[at] + c + higher() * (abs(a) + abs(b))
        above = ~(top <= best[at])
        best[at[above]], falls[at[above]] = top[above], (a, b)
    away = h - best
    known = ~np.isnan(away)
    if not known.any():
        return None
    away = away[known]
    if free and len(away):
        away -= np.clip(np.median(away), -1.5, 1.5)
    away = np.abs(away)
    # Only where the roof is even it has a slope: not where a tree hangs over it, and not at its steps, which nobody shall take for a slope.
    planes, rough, where = local_planes(z, inside & (z > 0))
    mine = where[y, x]
    even = known & (mine >= 0)
    even[even] = rough[mine[even]] < 0.3
    turned = np.where(np.hypot(*falls.T) > 0.3, 0.4, 0.0)
    turned[even] = np.minimum(np.hypot(*(planes[mine[even], :2] - falls[even]).T), 1)
    turned = turned[known].mean()
    return *np.percentile(away, (50, 90)), float(turned)


def cost(off):
    """One number for how badly a roof fits."""
    return off[0] + 0.4 * off[1] + 1.5 * off[2]


def fetch(task):
    (folder, name), place = task
    file = os.path.join(CACHE, folder, os.path.basename(name) % place)
    if not os.path.exists(file) and (data := get('https://opengeodata.lgl-bw.de/data/' + name % place)):
        with open(file + '.part', 'wb') as out:
            out.write(data)
        os.replace(file + '.part', file)


if __name__ == '__main__':
    for folder, _ in (ABOVE, BELOW, LASER):
        os.makedirs(os.path.join(CACHE, folder), exist_ok=True)
    with ThreadPoolExecutor(8) as threads:
        list(threads.map(fetch, [(model, place) for model in (ABOVE, BELOW, LASER) for place in squares(2, 1, 0)]))
    print('heights together:', together())
