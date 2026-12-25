"""Where the asphalt of a country road ends. No kerb shows that in the terrain, but the aerial photo does: grass and soil are yellower than asphalt, in sun and shade. Country roads are laid
where their asphalt is, bend by bend, and get its width. In towns a verge within the kerbs that gutter.py found shows that these were none."""
import math
import os
import time
import warnings
from collections import defaultdict
from multiprocessing import Pool

import numpy as np
import shapely
from scipy import ndimage
from scipy.spatial import cKDTree

import ground
import kerb
import photo
from area import CACHE, PACK

# Cross sections every so many metres, samples along them, and how far they reach.
ALONG, ACROSS, FAR = 2.0, 0.2, 11.0
OFFSETS = np.arange(-FAR, FAR + ACROSS / 2, ACROSS)
MIDDLE = len(OFFSETS) // 2
# The road itself: so much to both sides of its middle nobody looks for an edge.
CORE = 0.6
# What lies within these widths to both sides of an edge is compared.
INSIDE, OUTSIDE = round(1.0 / ACROSS), round(1.6 / ACROSS)
# How much yellower than the road something has to be on average, and by how much that has to change at the edge.
YELLOW, CHANGE = 0.07, 0.05
# Darker than this part of the road and not yellow: that is a shadow.
SHADOW = 0.66
# From place to place along a road the edges are taken from so many metres around, and need to be seen by such a share of the cross sections there.
PLACES, AROUND, SHARE = 10.0, 14.0, 0.35

_trees = {}


def yellow(colour, light):
    return (np.maximum(colour[..., 0], colour[..., 1]) - colour[..., 2]) / (light + 6)


def look(job):
    """((column, row), [(number, line, middle, low, high)]) -> [(number, places along the line, offsets of both edges of the asphalt there)]"""
    (column, row), roads = job
    if not os.path.exists(os.path.join(photo.FOLDER, f'{column}_{row}.jpg')):
        return []
    pixels, left, top = photo.of_pack(column, row)
    pixels = np.asarray(pixels)
    if 'all' not in _trees:
        _trees['all'] = np.load(os.path.join(CACHE, 'trees.npy'), mmap_mode='r')
    trees = _trees['all']
    trees = trees[(trees[:, 0] > left) & (trees[:, 0] < left + PACK + 100) & (trees[:, 1] > top) & (trees[:, 1] < top + PACK + 100)]
    crowns = trees[:, 2] * 0.22 + 0.6
    if trees.shape[1] > 3:
        crowns = np.where(trees[:, 3] > 0, trees[:, 3] / 2 + 0.6, crowns)
    tree = cKDTree(trees[:, :2]) if len(trees) else None
    found = []
    for number, line, middle, low, high in roads:
        count = max(int((high - low) / ALONG), 1)
        s = low + (np.arange(count) + 0.5) * (high - low) / count
        points, right = kerb.frame(line, s)
        place = (points + right * middle)[:, None] + right[:, None] * OFFSETS[None, :, None]
        k = np.clip((place - (left, top)) / photo.SCALE - 0.5, 0, pixels.shape[0] - 1.01)
        whole = k.astype(np.int32)
        part = (k - whole).astype(np.float32)
        colour = np.zeros((*place.shape[:2], 3), dtype=np.float32)
        for dx in (0, 1):
            for dy in (0, 1):
                weight = (part[..., 0] if dx else 1 - part[..., 0]) * (part[..., 1] if dy else 1 - part[..., 1])
                colour += weight[..., None] * pixels[whole[..., 1] + dy, whole[..., 0] + dx]
        light = ground.light_of(colour)
        tint = yellow(colour, light)
        hidden = np.zeros(light.shape, dtype=bool)
        if tree is not None:
            away, which = tree.query(place.reshape(-1, 2), k=3, distance_upper_bound=9)
            hidden = (away < np.where(which < len(crowns), crowns[np.minimum(which, len(crowns) - 1)], 0)).any(axis=1).reshape(light.shape)
        core = np.abs(OFFSETS) < 0.9
        seen = np.where(hidden[:, core], np.nan, light[:, core])
        if np.isfinite(seen).mean() < 0.15:
            continue
        sunny = np.nanpercentile(seen, 75)
        usual = np.median(tint[:, core][(seen > SHADOW * sunny) & np.isfinite(seen)])
        tint -= usual
        hidden |= (light < SHADOW * sunny) & (tint < YELLOW)
        red = (colour[..., 0] - colour[..., 1]) / (light + 6) > 0.2
        edges = np.full((count, 2), np.nan)
        for side, turn in ((0, -1), (1, 1)):
            t, h, r = tint[:, ::turn], hidden[:, ::turn], red[:, ::turn]
            # Nothing counts behind the first thing that hides the ground.
            h = np.concatenate((np.repeat(h[:, MIDDLE - 2:MIDDLE + 3].any(axis=1)[:, None], MIDDLE, axis=1), np.maximum.accumulate(h[:, MIDDLE:], axis=1)), axis=1)
            total = np.concatenate((np.zeros((count, 1)), np.cumsum(t, axis=1)), axis=1)
            x = np.arange(MIDDLE + round(CORE / ACROSS), len(OFFSETS) - OUTSIDE)
            inner, outer = (total[:, x] - total[:, x - INSIDE]) / INSIDE, (total[:, x + OUTSIDE] - total[:, x]) / OUTSIDE
            step = np.where(~h[:, x + OUTSIDE - 1] & (outer > YELLOW) & (outer - inner > CHANGE) & ~r[:, x + 3], outer - inner, -1)
            around = np.lib.stride_tricks.sliding_window_view(np.pad(step, ((0, 0), (5, 5)), constant_values=-1), 11, axis=1).max(axis=2)
            peak = (step > 0) & (step >= around)
            edges[:, side] = np.where(peak.any(axis=1), turn * (OFFSETS[x[peak.argmax(axis=1)]] - ACROSS / 2), np.nan)
        found.append((number, s, edges + middle))
    return found


def measure(edges, chosen, shift_of):
    """For the chosen roads, by number: places along the line, and how far to the right of it the asphalt ends there on both sides, not a number where nobody can tell."""
    jobs = defaultdict(list)
    for number in chosen:
        edge = edges[number]
        line = edge['line']
        margin = min(6, line.length * 0.2)
        c = line.interpolate(0.5, normalized=True)
        jobs[math.floor(c.x / PACK), math.floor(c.y / PACK)].append((number, line, shift_of(edge) + edge.get('nudge', 0), margin, line.length - margin))
    result = {}
    with Pool(4) as pool:
        for found in pool.imap_unordered(look, sorted(jobs.items(), key=lambda job: -len(job[1])), chunksize=1):
            for number, *rest in found:
                result[number] = rest
    return result


def densest(values):
    """The middle of the metre in which most of the values lie, and which share of all that is."""
    known = np.sort(values[np.isfinite(values)])
    if len(known) < 3:
        return math.nan, 0.0
    count = np.searchsorted(known, known + 1.0, side='right') - np.arange(len(known))
    i = int(count.argmax())
    return float(np.median(known[i:i + count[i]])), count[i] / len(values)


def along(s, borders, length):
    """Both edges every few metres along a road, not a number where too few cross sections agree."""
    at = np.linspace(0, length, max(round(length / PLACES), 1) + 1)
    result = np.full((len(at), 2), np.nan)
    for k, place in enumerate(at):
        near = np.abs(s - place) < AROUND
        for side in (0, 1):
            value, share = densest(borders[near, side])
            if share >= SHARE:
                result[k, side] = value
    return at, result


def follow(edges, places, chosen, shift_of):
    """Lays country roads where their asphalt is, unless their paint was seen (lanes.py). Whatever is connected to them comes along. Gives every road whose width was seen its `asphalt`: how far it reaches to the
    left and to the right of the line."""
    started = time.time()
    seen = measure(edges, chosen, shift_of)
    ways, moved, total = {}, np.zeros((len(places), 2)), np.zeros(len(places))
    for number, (s, borders) in seen.items():
        edge = edges[number]
        line = edge['line']
        count = edge['fore'] + edge['back']
        at, both = along(s, borders, line.length)
        wide = both[:, 1] - both[:, 0]
        good = np.isfinite(wide)
        if good.sum() < max(2, 0.25 * len(at)):
            continue
        width = float(np.median(wide[good]))
        # Lay-bys and paths right beside the road are paved as well, so a very wide one tells nothing.
        if not (max(count * edge['lane'], 2.6) <= width <= count * edge['lane'] + (6 if edge['rank'] >= 7 else 3.5) if edge.get('read') else (1.5 if count > 1 else 2.6) * count <= width <= 4.4 * count + (1.2 if count == 1 else 0)):
            continue
        # Where only one edge shows, the other one lies as far away as elsewhere.
        middle = np.where(good, both.mean(axis=1), np.where(np.isfinite(both[:, 0]), both[:, 0] + width / 2, both[:, 1] - width / 2))
        known = np.isfinite(middle) & (~good | (np.abs(wide - width) < 1.5))
        if known.sum() < 2:
            continue
        lanes = shift_of(edge) + edge.get('nudge', 0)
        if edge.get('read'):
            # The paint tells better where the road lies, the asphalt only how far it reaches to both sides.
            aside = float(np.median(middle[known])) - lanes
            if abs(aside) <= 1.6:
                edge['asphalt'] = (lanes + aside - width / 2, lanes + aside + width / 2)
            continue
        edge['asphalt'] = (lanes - width / 2, lanes + width / 2)
        away = np.interp(at, at[known], middle[known] - lanes)
        away = ndimage.gaussian_filter1d(away, 1.2, mode='nearest')
        if np.abs(away).max() > 6:
            del edge['asphalt']
            continue
        ways[number] = at, away
        _, normals = kerb.frame(line, np.array([0.0, line.length]))
        weight = known.sum()
        for key, normal, shift, sure in ((edge['a'], normals[0], away[0], known[:4].any()), (edge['b'], normals[1], away[-1], known[-4:].any())):
            if sure:
                moved[key] += normal * shift * weight
                total[key] += weight
    # Where a road ends whose paint was seen, nothing moves.
    fixed = [edge[end] for edge in edges if edge.get('read') for end in ('a', 'b')]
    total[fixed] = 0
    moved = np.where(total[:, None] > 0, moved / np.maximum(total, 1e-9)[:, None], 0)
    gone = []
    for number, edge in enumerate(edges):
        first, last = moved[edge['a']], moved[edge['b']]
        line = edge['line']
        if number not in ways:
            if first.any() or last.any():
                c = shapely.get_coordinates(line)
                steps = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))))
                share = (steps / max(steps[-1], 1e-9))[:, None]
                edge['line'] = shapely.LineString(c + first * (1 - share) + last * share)
            continue
        at, away = ways[number]
        c = shapely.get_coordinates(line)
        steps = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))))
        s = np.unique(np.concatenate((steps, at)).round(3))
        points, normals = kerb.frame(line, s)
        value = np.interp(s, at, away)
        # Towards both ends it leads over to where the roads meet.
        reach = min(30.0, line.length * 0.45)
        t = np.clip(np.stack((1 - s / reach, 1 - (line.length - s) / reach)), 0, 1)
        t = t * t * (3 - 2 * t)
        shift = normals * value[:, None]
        shift = shift + t[0][:, None] * (first - shift[0]) + t[1][:, None] * (last - shift[-1])
        edge['line'] = shapely.simplify(shapely.LineString(points + shift), 0.04)
        gone.append((line.length, float(np.median(np.abs(value)))))
    for key in np.flatnonzero(total):
        places[key] = (places[key][0] + float(moved[key][0]), places[key][1] + float(moved[key][1]))
    if gone:
        length, far = np.array(gone).T
        order = np.argsort(far)
        share = np.cumsum(length[order]) / length.sum()
        print('asphalt seen on', round(length.sum() / 1000), 'of', round(sum(edges[k]['line'].length for k in chosen) / 1000), 'km of country roads, moved by', [round(float(far[order][np.searchsorted(share, q)]), 1) for q in (0.5, 0.9)],
              'm,', round(time.time() - started), 's', flush=True)


def within(kerbs, seen):
    """What was taken for a kerb although grass lies in front of it gives way to the edge of that grass. `kerbs` as gutter.py has them, `seen` as `measure` has it."""
    changed = 0
    for number, (s, found) in kerbs.items():
        if number not in seen:
            continue
        places, borders = seen[number]
        for k, place in enumerate(s):
            near = np.abs(places - place) < AROUND
            for side, sign in ((0, -1), (1, 1)):
                value, share = densest(borders[near, side])
                if share >= 0.5 and sign * (found[k, side] - value) > 0.8:
                    found[k, side] = value
                    changed += 1
    return changed


warnings.filterwarnings('ignore', 'All-NaN', RuntimeWarning)
warnings.filterwarnings('ignore', 'Mean of empty', RuntimeWarning)
