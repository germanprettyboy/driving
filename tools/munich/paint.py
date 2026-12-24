"""Where fast roads really lie. People draw them within a metre or two; the white lines on the aerial photos are exact.

Along every road the light is averaged at each distance from its line. Solid lines stand out as sharp peaks, dashed ones as lower ones, while cars and patches of asphalt vanish. The lanes are then moved and widened
until their lines lie on those peaks."""
import os
import time
from collections import defaultdict
from multiprocessing import Pool

import numpy as np
import shapely
from scipy import ndimage

import ground
import kerb
import photo
from area import PACK

# Metres along and across a road from sample to sample.
ALONG, ACROSS = 0.8, 0.2
WIDTHS = np.arange(2.75, 3.96, 0.05)
# A ramp with a single lane has more room.
RAMP = np.arange(3.5, 5.36, 0.05)
# Beyond the last lane, for hard shoulders.
BEYOND = 7.0


def search_of(edge):
    """How far the lines are looked for beside the place where they should be: in towns the kerbs already tell a lot."""
    return 1.6 if edge['town'] and edge['rank'] < 8 else 3.4


def steps_of(edge):
    reach = (edge['fore'] + edge['back']) * edge['lane'] / 2 + BEYOND + search_of(edge)
    return np.arange(-reach, reach + ACROSS / 2, ACROSS)


def look(job):
    """((column, row), [(number, points, normals, steps)]) -> [(number, samples, sum of light above its surroundings, sums of the colours)] by distance from the line."""
    (column, row), roads = job
    if not os.path.exists(os.path.join(photo.FOLDER, f'{column}_{row}.jpg')):
        return []
    pixels, left, top = photo.of_pack(column, row)
    found = []
    for number, points, normals, steps in roads:
        place = points[:, None] + normals[:, None] * steps[None, :, None]
        k = np.clip((place - (left, top)) / photo.SCALE - 0.5, 0, pixels.shape[0] - 1.01).astype(np.float32)
        whole = k.astype(np.int32)
        part = k - whole
        colour = 0
        for dx in (0, 1):
            for dy in (0, 1):
                weight = (part[..., 0] if dx else 1 - part[..., 0]) * (part[..., 1] if dy else 1 - part[..., 1])
                colour = colour + weight[..., None] * pixels[whole[..., 1] + dy, whole[..., 0] + dx]
        light = ground.light_of(colour).astype(np.float32)
        # What is brighter than what lies beside it within a good metre.
        sharp = np.clip(light - ndimage.median_filter(light, (1, 13)), -25, 45)
        found.append((number, len(points), sharp.sum(axis=0), np.median(colour, axis=0) * len(points)))
    return found


def profiles(edges, chosen):
    jobs = defaultdict(list)
    for number in chosen:
        edge = edges[number]
        length = edge['line'].length
        margin = min(3, length * 0.1)
        s = np.arange(margin, length - margin + 0.01, ALONG)
        points, normals = kerb.frame(edge['line'], s)
        packs = np.floor(points / PACK).astype(int)
        steps = steps_of(edge)
        for place in np.unique(packs, axis=0):
            mine = (packs == place).all(axis=1)
            jobs[tuple(int(v) for v in place)].append((number, points[mine], normals[mine], steps))
    total = {}
    with Pool(4) as pool:
        for found in pool.imap_unordered(look, sorted(jobs.items(), key=lambda job: -len(job[1])), chunksize=1):
            for number, count, sharp, colour in found:
                old = total.get(number, (0, 0, 0))
                total[number] = (old[0] + count, old[1] + sharp, old[2] + colour)
    return {number: (count, sharp / count, colour / count) for number, (count, sharp, colour) in total.items()}


def fitted(edge, sharp, middle):
    """The shift of the lanes and their width for which most paint lies where the lines should be, how good that is, and how much better than every other place."""
    steps = steps_of(edge)
    count, back = edge['fore'] + edge['back'], edge['back']
    search = search_of(edge)
    shifts = np.arange(-search, search + 0.01, 0.1)
    smooth = ndimage.gaussian_filter1d(sharp, 0.8)
    at = lambda t: np.interp(t, steps, smooth, left=0, right=0)
    sides = edge['rank'] >= 7 or not edge['town']
    fast = edge['kind'] == 'motorway'
    ramp = count == 1 and edge['link'] and edge['rank'] == 8
    widths = RAMP if ramp else WIDTHS
    result = np.zeros((len(shifts), len(widths)))
    for column, lane in enumerate(widths):
        left = middle + shifts - count * lane / 2
        value = np.zeros(len(shifts))
        if sides:
            value += np.minimum(at(left - 0.08), 16) + np.minimum(at(left + count * lane + (0.15 if fast else 0.08)), 16)
        inner = [np.minimum(at(left + k * lane), 14 if back and k == back else 7) for k in range(1, count)]
        if inner:
            value += 1.6 * sum(inner) / len(inner) ** 0.5
        result[:, column] = value - 0.6 * np.mean([at(left + (k + 0.5) * lane) for k in range(count)], axis=0)
    result -= 0.12 * np.abs(shifts)[:, None] + (4 if ramp else 9) * np.abs(widths - edge['lane'])[None, :]
    i, j = np.unravel_index(result.argmax(), result.shape)
    others = np.abs(shifts - shifts[i]) > 0.8
    return float(shifts[i]), float(widths[j]), float(result[i, j]), float(result[i, j] - result[others].max())


def shoulder(steps, colour, start):
    """How far the asphalt goes on beyond the line at the right edge, in metres, or None where nobody can tell."""
    light, green = ground.light_of(colour), ground.green_of(colour)
    lanes = (steps > start - 3) & (steps < start - 0.8)
    if not lanes.any():
        return None
    beyond = np.flatnonzero((steps > start + 0.5) & ((green > np.median(green[lanes]) + 11) | (np.abs(light - np.median(light[lanes])) > 34)))
    return float(steps[beyond[0]] - start) if len(beyond) else None


def measure(edges, places, shift_of):
    """Moves fast roads to where their paint is and gives their lanes the width that they have. Whatever is connected to them comes along. Returns how far every road was moved to the right."""
    started = time.time()
    chosen = [k for k, edge in enumerate(edges) if edge['rank'] >= 5 and edge['level'] >= 0 and not edge['tunnel'] and not edge['round'] and edge['line'].length > 18 and (edge['rank'] >= 7 or not edge['town'] or edge['fore'] + edge['back'] > 1)]
    seen = profiles(edges, chosen)
    shifts, weights = {}, {}
    for k in chosen:
        if k not in seen:
            continue
        edge = edges[k]
        _, sharp, colour = seen[k]
        middle, steps = shift_of(edge), steps_of(edge)
        shift, lane, value, better = fitted(edge, sharp, middle)
        # Bridges lean on photos, because these were straightened for the ground below them.
        sure = value > (12 if edge['rank'] >= 7 or not edge['town'] else 7) and better > 2 and (edge['level'] == 0 or edge['line'].length > 150)
        if not sure:
            continue
        shifts[k], weights[k] = shift, min(better, 12) * min(edge['line'].length, 200)
        edge['lane'] = lane
        edge['read'] = True
        if edge['kind'] == 'motorway':
            found = shoulder(steps, colour, middle + shift + (edge['fore'] + edge['back']) * lane / 2)
            if found is not None:
                edge['shoulder'] = min(max(found - 0.3, 0.45), 3.6)
    # Every place where roads meet moves as far as the roads that were seen there do on average.
    moved = np.zeros((len(places), 2))
    total = np.zeros(len(places))
    for k, shift in shifts.items():
        line = edges[k]['line']
        points, normals = kerb.frame(line, np.array([0.0, line.length]))
        for key, normal in zip((edges[k]['a'], edges[k]['b']), normals):
            moved[key] += normal * shift * weights[k]
            total[key] += weights[k]
    moved /= np.maximum(total, 1e-9)[:, None]
    gone = np.zeros(len(edges))
    for k, edge in enumerate(edges):
        first, last = moved[edge['a']], moved[edge['b']]
        if not first.any() and not last.any():
            continue
        c = shapely.get_coordinates(edge['line'])
        steps = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))))
        share = (steps / max(steps[-1], 1e-9))[:, None]
        _, (normal, *_) = kerb.frame(edge['line'], np.array([edge['line'].length / 2]))
        edge['line'] = shapely.LineString(c + first * (1 - share) + last * share)
        gone[k] = float((first + last) / 2 @ normal)
        if k in shifts:
            edge['nudge'] = shifts[k] - gone[k]
    for key in np.flatnonzero(total):
        places[key] = (places[key][0] + float(moved[key][0]), places[key][1] + float(moved[key][1]))
    if shifts:
        length = np.array([edges[k]['line'].length for k in shifts])
        far = np.abs(np.array(list(shifts.values())))
        order = np.argsort(far)
        share = np.cumsum(length[order]) / length.sum()
        print('lines seen on', round(length.sum() / 1000), 'of', round(sum(edges[k]['line'].length for k in chosen) / 1000), 'km, moved by', [round(float(far[order][np.searchsorted(share, q)]), 1) for q in (0.5, 0.9)], 'm,', round(time.time() - started), 's', flush=True)
    return gone
