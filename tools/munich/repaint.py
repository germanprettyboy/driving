"""New lines, red strips and places to wait for finished packs, without baking them again: `python3 repaint.py <junctions.pickle of that bake> [packs]`.

A tile begins with its ground, its strokes and its symbols. Lines of streets are replaced by what the rules say now. Of the ground only red strips change: a patch that junctions.py laid at the time of the bake is found
by its bytes, and the new one takes its place. The same goes for the streets, which know where drivers wait. Everything else stays as it is, byte for byte."""
import gzip
import os
import pickle
import sys
import time
from collections import Counter

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import box

import bake
import streets
import workers
from area import OUT, PACK, TILE
from bake import G, MARGIN, STYLES, SURFACES, put_lanes, put_rings, put_strokes
from stream import Stream

# What only streets.markings() paints.
PAINT = {STYLES.index(name) for name in ('centre', 'centre_solid', 'lane', 'lane_solid', 'edge', 'motorway_lane', 'motorway_edge', 'stop', 'yield', 'furt', 'zebra', 'rural_edge', 'rural_centre', 'cycle_line', 'block_line',
                                         'motorway_left', 'rural_lane', 'cycle_solid', 'warn', 'rural_warn', 'guide', 'bar', 'motorway_block', 'junction_line', 'cycle_furt')}
CYCLE, PAVEMENT = SURFACES.index('cycle'), SURFACES.index('pavement')
# Rows of crops in the corners of fields: they stood there by chance, and no photo shows any.
GONE = {k for k, name in enumerate(bake.furnish.KINDS) if name.startswith('field_')}
OLD = {}


class Tile:
    """The numbers of a tile, with the byte at which each of them begins."""

    def __init__(self, data):
        self.data, raw = data, np.frombuffer(data, dtype=np.uint8)
        last = np.flatnonzero(raw < 128)
        self.at = np.concatenate(([0], last + 1))
        which = np.repeat(np.arange(len(last)), np.diff(self.at))
        value = np.bitwise_or.reduceat((raw & 127).astype(np.uint64) << (7 * (np.arange(len(raw)) - self.at[which])).astype(np.uint64), self.at[:-1])
        self.values = (value >> np.uint64(1)).astype(np.int64) ^ -(value & np.uint64(1)).astype(np.int64)
        self.k = 0

    def next(self):
        self.k += 1
        return int(self.values[self.k - 1])

    def items(self, skip):
        """The items of a list as (first number, bytes)."""
        result = []
        for _ in range(self.next()):
            start = self.k
            first = int(self.values[start])
            skip()
            result.append((first, self.data[self.at[start]:self.at[self.k]]))
        return result

    def skip_line(self):
        self.k += 1 + 2 * int(self.values[self.k])

    def skip_patch(self):
        self.k += 4
        for _ in range(self.next()):
            self.skip_line()

    def skip_stroke(self):
        self.k += 2
        self.skip_line()

    def skip_house(self):
        self.k += 4
        self.k += 1 + 3 * int(self.values[self.k])
        for _ in range(self.next()):
            for _ in range(self.next()):
                if self.next() < 0:
                    self.k += 2
        for _ in range(self.next()):
            what = self.next()
            self.k += 1
            for _ in range(self.next() if what >= 8 else 1):
                self.k += 1 + int(self.values[self.k])

    def skip_symbol(self):
        self.k += 5

    def skip_tree(self):
        self.k += 3

    def skip_prop(self):
        self.k += 4


def number(value):
    out = Stream()
    out.put(value)
    return out.bytes()


def red_of(pack, shapes, tree, carriage):
    """The red ground on streets and beside them, as streets.lanes_for_people() lays it."""
    near = [shapes[k] for k in pack.near(tree)]
    shape = streets.union(near) if near else streets.EMPTY
    return [streets.union([part]) if not shapely.is_valid(part) else part for part in (shape.intersection(carriage), shape.difference(carriage))]


def patch(shape, x, y):
    piece = bake.clip(shape, box(x - MARGIN, y - MARGIN, x + TILE + MARGIN, y + TILE + MARGIN)) if not shape.is_empty else shape
    if piece.area <= 0.05:
        return b''
    out = Stream()
    out.put(CYCLE, 0, 0, 0)
    put_rings(out, piece, (x, y))
    return out.bytes()


def lanes(pack, x, y):
    out = Stream()
    put_lanes(out, pack.near_edges, x, y)
    return out.bytes()


def repaint(place):
    try:
        renew(place)
    except shapely.errors.GEOSException:
        streets.CAREFUL['on'] = True
        renew(place)


def renew(place):
    file = os.path.join(OUT, f'{place[0] // PACK}_{place[1] // PACK}.bin')
    with open(file, 'rb') as stream:
        whole = gzip.decompress(stream.read())
    pack, count = bake.Pack(*place), Counter()
    photo = os.path.join(bake.CACHE, 'photo', f'{place[0] // PACK}_{place[1] // PACK}.jpg')
    pack.look = bake.ground.Look(place[0] // PACK, place[1] // PACK) if os.path.exists(photo) else None
    pack.houses = pack.near(G['house_tree'])
    bake.land(pack)
    bake.roads(pack)
    before, now = red_of(pack, OLD['red'], OLD['tree'], pack.carriage), red_of(pack, G['red'], G['red_tree'], pack.carriage)
    streets.markings(pack, G, bake.noise, bake.ARROWS)
    paint = [stroke for stroke in pack.strokes if stroke[0] in PAINT]
    tree = STRtree(np.array([line for *_, line in paint], dtype=object))
    long = np.frombuffer(whole[:64], dtype='<u4')
    ends, tiles = 64 + np.cumsum(long), []
    for n, (end, size) in enumerate(zip(ends, long)):
        x, y = place[0] + n % (PACK // TILE) * TILE, place[1] + n // (PACK // TILE) * TILE
        tile = Tile(whole[end - size:end])
        ground = tile.items(tile.skip_patch)
        strokes = tile.items(tile.skip_stroke)
        # Things that no longer belong into any city, by name.
        first = tile.at[tile.k]
        for skip in (tile.skip_symbol, tile.skip_house, tile.skip_tree):
            for _ in range(tile.next()):
                skip()
        middle = tile.at[tile.k]
        things = tile.items(tile.skip_prop)
        stay = [data for code, data in things if code >> 1 not in GONE]
        count['things gone'] += len(things) - len(stay)
        rest = tile.data[first:middle] + number(len(stay)) + b''.join(stay) + tile.data[tile.at[tile.k]:]
        # Red ground.
        parts = [data for _, data in ground]
        for old, new in zip((patch(shape, x, y) for shape in before), (patch(shape, x, y) for shape in now)):
            if old and old in parts:
                k = parts.index(old)
                parts[k:k + 1] = [new] if new else []
                count['red replaced'] += old != new
            elif old:
                count['red not found'] += 1
            elif new:
                # Above all ground of this level but the islands.
                k = next((k for k, data in enumerate(parts) if data[1] != 0 or data[0] == 2 * PAVEMENT and data[2] == 2), len(parts))
                parts.insert(k, new)
                count['red added'] += 1
        # Lines.
        out = Stream()
        put_strokes(out, paint, tree, x, y)
        fresh = Tile(out.bytes())
        fresh = [data for _, data in fresh.items(fresh.skip_stroke)]
        kept = [(k, data) for k, (style, data) in enumerate(strokes) if style not in PAINT]
        first = next((k for k, (style, _) in enumerate(strokes) if style in PAINT), 0)
        lines = [data for k, data in kept if k < first] + fresh + [data for k, data in kept if k >= first]
        count['lines before'] += len(strokes) - len(kept)
        count['lines now'] += len(fresh)
        # Where drivers wait.
        new = lanes(pack, x, y)
        for index, stops in OLD['stops'].items():
            G['edges'][index]['stop'], stops[:] = list(stops), G['edges'][index]['stop']
        old = lanes(pack, x, y)
        for index, stops in OLD['stops'].items():
            G['edges'][index]['stop'], stops[:] = list(stops), G['edges'][index]['stop']
        if rest.count(old) == 1:
            count['streets replaced'] += old != new
            rest = rest.replace(old, new)
        elif len(old) > 1:
            count['streets not found'] += 1
        tiles.append(number(len(parts)) + b''.join(parts) + number(len(lines)) + b''.join(lines) + rest)
    data = gzip.compress(np.array([len(tile) for tile in tiles], dtype='<u4').tobytes() + b''.join(tiles), 9, mtime=0)
    with open(file + '.new', 'wb') as stream:
        stream.write(data)
    print(place, len(data), dict(count), flush=True)


def main():
    started = time.time()
    with open(sys.argv[1], 'rb') as file:
        old = pickle.load(file)
    with open(os.path.join(bake.CACHE, 'network.pickle'), 'rb') as file:
        plain = [list(edge['stop']) for edge in pickle.load(file)['edges']]
    bake.prepare()
    for (index, end), away in old['stops'].items():
        plain[index][end] = away
    OLD.update(red=old['red'], tree=STRtree(old['red']), stops={index: stops for index, stops in enumerate(plain) if list(G['edges'][index]['stop']) != stops})
    print('loaded', round(time.time() - started), len(OLD['stops']), 'streets where drivers wait elsewhere now', flush=True)
    names = sys.argv[2:] or [name[:-4] for name in os.listdir(OUT) if name.endswith('.bin')]
    places = [tuple(int(v) * PACK for v in (name.split('_') if '_' in name else name.split(','))) for name in names]
    done = list(workers.run([(repaint, (place,)) for place in places]))
    print(len(done), 'packs', round(time.time() - started), 's', flush=True)
    # Only when every pack is ready they take the place of the old ones.
    for x, y in places:
        file = os.path.join(OUT, f'{x // PACK}_{y // PACK}.bin')
        os.replace(file + '.new', file)


if __name__ == '__main__':
    main()
