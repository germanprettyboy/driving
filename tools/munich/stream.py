"""Writes tiles as numbers with one to five bytes each. src/city/tile.ts reads them."""
import numpy as np


def whole(coords, closed=False):
    """Points in whole px without those that end up on top of the one before."""
    points = np.rint(coords).astype(np.int64)
    if len(points) > 1:
        keep = np.ones(len(points), dtype=bool)
        keep[1:] = np.any(points[1:] != points[:-1], axis=1)
        keep[0] = not closed or np.any(points[0] != points[-1])
        points = points[keep]
    return points


class Stream:
    def __init__(self):
        self.parts = []

    def put(self, *numbers):
        self.parts.append(np.array(numbers, dtype=np.int64))

    def raw(self, numbers):
        """An array of whole numbers as it is."""
        self.parts.append(np.asarray(numbers, dtype=np.int64))

    def line(self, coords):
        """Points in whole px, the first one as it is, the others as steps."""
        points = whole(coords)
        steps = np.diff(points, axis=0, prepend=np.zeros((1, 2), dtype=np.int64))
        self.parts.append(np.concatenate(([len(points)], steps.ravel())))

    def bytes(self):
        if not self.parts:
            return b''
        numbers = np.concatenate(self.parts)
        folded = ((numbers << 1) ^ (numbers >> 63)).astype(np.uint64)
        columns = [((folded >> np.uint64(7 * k)) & np.uint64(127)).astype(np.uint8) for k in range(5)]
        more = [folded >= np.uint64(1 << (7 * k)) for k in range(1, 5)]
        table = np.stack(columns, axis=1)
        use = np.stack([np.ones(len(folded), dtype=bool), *more], axis=1)
        for k in range(4):
            table[:, k] |= (more[k].astype(np.uint8) << 7)
        return table[use].tobytes()
