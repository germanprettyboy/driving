"""Where every painted line comes from.

    PHOTO    strokes of it are to be seen on an aerial photo
    RULE     the photo shows bare asphalt there, worn paint perhaps, and the line is there because the rules want it
    UNSEEN   trees, cars, bridges or shade hide the place, or there is no photo of it: the rules alone paint it

junctions.py asks for it once everything is decided, so it changes nothing. gate.py counts it."""
import os
import pickle

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

import numpy as np
import shapely
from shapely import STRtree

import comb
import marking
from area import CACHE

PHOTO, RULE, UNSEEN = 'photo', 'rule', 'unseen'
# A stroke belongs to a line if it lies that close to it, and a line is known from the photo if so much of it is there. Lines without gaps are looked at every so many metres.
CLOSE, SHARE, STEP = 0.6, 0.4, 2.0


class Origin:
    def __init__(self):
        with open(os.path.join(CACHE, 'strokes.pickle'), 'rb') as file:
            found = pickle.load(file)
        ends = np.concatenate([strokes[:, :4] for strokes, *_ in found.values() if len(strokes)])
        self.strokes, self.photo = STRtree(shapely.linestrings(ends.reshape(-1, 2, 2))), marking.Photo(found)

    def of(self, lines):
        """The origin of each of [(style, points)]."""
        places, which = [], []
        for k, (style, points) in enumerate(lines):
            line = shapely.LineString(np.asarray(points, float))
            if style in comb.PATTERNS:
                dash, gap = comb.PATTERNS[style]
                at = np.arange(dash / 2, max(line.length, dash / 2 + 0.01), dash + gap)
            else:
                at = np.arange(min(STEP, line.length) / 2, max(line.length, 0.01), STEP)
            places.append(shapely.line_interpolate_point(line, at))
            which.append(np.full(len(at), k))
        if not places:
            return []
        places, which = np.concatenate(places), np.concatenate(which)
        seen = np.zeros(len(places), dtype=bool)
        seen[self.strokes.query(places, predicate='dwithin', distance=CLOSE)[0]] = True
        bare = self.photo.at(shapely.get_coordinates(places)) == 1
        count = np.bincount(which, minlength=len(lines))
        share = np.bincount(which, weights=seen, minlength=len(lines)) / count
        hidden = np.bincount(which, weights=~seen & ~bare, minlength=len(lines)) / np.maximum(count - np.bincount(which, weights=seen, minlength=len(lines)), 1)
        return [PHOTO if a >= SHARE else UNSEEN if b > 0.5 else RULE for a, b in zip(share, hidden)]
