"""Where traffic leads on. Whoever drives into a dead end can only stop there and be in the way, so every street knows for both directions whether the rest of the city can still be reached from it without
turning around. Cars choose other ways then, and none turns up on its way into a trap.

`python3 flow.py` says how many streets lead nowhere, and which ones of them allow only one direction: there the map is wrong, or a road leads into a car park."""
import os
import pickle
from collections import Counter, defaultdict

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components

from area import BOTTOM, CACHE, LEFT, RIGHT, TOP

# A group of streets from which each one can be reached from every other one is a part of the city if it has so many of them.
MANY = 400


def blind(edges):
    """For every street whether it leads nowhere, along its line and against it: an array of two columns. Streets that end at the edge of the map lead on."""
    use = [index for index, edge in enumerate(edges) if edge['rank'] >= 1]
    arms = defaultdict(list)
    for index in use:
        for end, key in enumerate(('a', 'b')):
            arms[edges[index][key]].append((index, end))
    count = 2 * len(edges)
    rows, columns = [], []
    out = np.zeros(count, dtype=bool)
    for index in use:
        edge = edges[index]
        for back in ((0, 1) if not edge['oneway'] else (0,)):
            end = 0 if back else 1
            on = [2 * other + at for other, at in arms[edge['b' if end else 'a']] if (other, at) != (index, end) and not (edges[other]['oneway'] and at == 1)]
            rows += [2 * index + back] * len(on)
            columns += on
            x, y = edge['line'].coords[-1 if end else 0][:2]
            out[2 * index + back] = min(x - LEFT, RIGHT - x, y - TOP, BOTTOM - y) < 25
    graph = csr_matrix((np.ones(len(rows), dtype=np.int8), (rows, columns)), shape=(count, count))
    _, group = connected_components(graph, directed=True, connection='strong')
    good = out | (np.bincount(group)[group] >= MANY)
    # Backwards from there, step by step.
    onto = graph.T.tocsr()
    new = good.copy()
    while new.any():
        found = (onto @ new.astype(np.int32)) > 0
        new = found & ~good
        good |= found
    result = ~good.reshape(-1, 2)
    result[[index for index, edge in enumerate(edges) if edge['rank'] < 1]] = False
    result[[index for index, edge in enumerate(edges) if edge['oneway']], 1] = False
    return result


def main():
    with open(os.path.join(CACHE, 'network.pickle'), 'rb') as file:
        edges = pickle.load(file)['edges']
    found = blind(edges)
    length = lambda which: round(sum(edges[index]['line'].length for index in which) / 1000, 1)
    lost, traps = np.flatnonzero(found.any(axis=1)), [index for index in np.flatnonzero(found[:, 0]) if edges[index]['oneway']]
    print(len(lost), 'streets with', length(lost), 'km lead nowhere in one of their directions or both;', len(traps), 'of them allow only that direction,', length(traps), 'km', Counter(edges[index]['kind'] for index in traps).most_common(8))
    for index in sorted(traps, key=lambda index: -edges[index]['rank'])[:12]:
        x, y = edges[index]['line'].coords[-1][:2]
        print(index, edges[index]['kind'], round(edges[index]['line'].length), 'm ends at', round(x), round(y))


if __name__ == '__main__':
    main()
