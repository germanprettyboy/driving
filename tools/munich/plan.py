"""A small language for arranging things: rows, rings and pairs around a middle, in metres. x to the right, y down; the back is up, at a wall if there is one."""
import functools
import json
import math
import os

from area import PIXELS, ROOT

with open(os.path.join(ROOT, 'data/props.json')) as file:
    PROPS = json.load(file)
KINDS = list(PROPS)
SIZE = {name: (spec['length'] / PIXELS, spec['width'] / PIXELS) for name, spec in PROPS.items()}
SPECIAL = ('_v', '_autumn', '_snow')
known = {}


def every(words):
    """All props whose names begin with one of these words. `-word` leaves some out again, `=word` means just this one."""
    if words in known:
        return known[words]

    def matching(word):
        found = [kind for kind in KINDS if kind == word or kind.startswith(word + '_')]
        if not found:
            raise ValueError(f'No prop is called {word}')
        return found
    list_ = words.split(' ')
    if strange := [word for word in list_ if word.startswith('=') and word[1:] not in PROPS]:
        raise ValueError(f'No prop is called {strange}')
    without = {kind for word in list_ if word.startswith('-') for kind in matching(word[1:])}
    found = {}
    for word in list_:
        for kind in [word[1:]] if word.startswith('=') else [] if word.startswith('-') else matching(word):
            if kind not in without:
                found[kind] = True
    known[words] = list(found)
    return known[words]


@functools.cache
def kinds(words):
    """The same for arrangements: upright twins of beds and fences, and the trees of other seasons, only by their full name."""
    named = {word.lstrip('=') for word in words.split(' ')}
    return [kind for kind in every(words) if kind in named or not kind.endswith(SPECIAL)]


@functools.cache
def colours(patterns):
    """All colours in which every one of these exists."""
    before, after = patterns[0].split('{}')
    found = [name[len(before):len(name) - len(after)] for name in KINDS if name.startswith(before) and name.endswith(after) and len(name) > len(before) + len(after)]
    found = [colour for colour in found if all(pattern.format(colour) in PROPS for pattern in patterns)]
    if not found:
        raise ValueError(f'No colour for {patterns}')
    return found


class Plan:
    """One arrangement being laid out. `roll` decides about colours and kinds, never about places. `decks` remembers what came up already, so that all variants
    of a thing have been seen in a part of the city before one comes again."""

    def __init__(self, roll, decks=None):
        self.roll = roll
        self.decks = {} if decks is None else decks
        self.items = []

    def pick(self, words):
        names = kinds(words) if isinstance(words, str) else words
        if len(names) == 1:
            return names[0]
        deck = self.decks.setdefault(tuple(names), [])
        if not deck:
            deck.extend(self.roll.sample(names, len(names)))
        return deck.pop()

    def colour(self, *patterns):
        """A colour in which all of these exist, such as `parasol_{}_small`."""
        return self.roll.choice(colours(patterns))

    def one(self, words, x, y, turn=0.0, over=False):
        """`over` may stand above others, like a parasol above a table."""
        self.items.append((self.pick(words), x, y, turn, over))
        return self

    def folded(self, over):
        """Of many parasols some are always closed, so that one sees the tables."""
        return over and self.roll.random() < 0.35

    def row(self, words, count, step, x=0.0, y=0.0, turn=0.0, same=True, down=False, over=False):
        kind = self.pick(words) if same else None
        for i in range(count):
            if self.folded(over):
                continue
            at = (i - (count - 1) / 2) * step
            self.one([kind] if same else words, x if down else x + at, y + at if down else y, turn, over)
        return self

    def pair(self, words, x, y=0.0, turn=0.0, same=True, across=False, over=False):
        """Two that mirror each other left and right, or above and below."""
        kind = self.pick(words) if same else None
        for side in (-1, 1):
            mirrored = turn if side < 0 else 180 - turn
            self.one([kind] if same else words, x if across else x * side, y * side if across else y, mirrored if across else turn * side, over)
        return self

    def corners(self, words, x, y, turn=0.0, same=True):
        kind = self.pick(words) if same else None
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            self.one([kind] if same else words, sx * x, sy * y, turn)
        return self

    def ring(self, words, count, reach, x=0.0, y=0.0, start=0.0, face='in', same=True, until=360.0, over=False):
        """Around a middle. `in` turns the front of each one to it, `out` away from it."""
        kind = self.pick(words) if same else None
        for i in range(count):
            a = start + until * i / (count if until == 360 else max(count - 1, 1))
            r = math.radians(a)
            self.one([kind] if same else words, x + math.cos(r) * reach, y + math.sin(r) * reach, a + (90 if face == 'in' else -90), over)
        return self

    def grid(self, words, columns, rows, dx, dy, x=0.0, y=0.0, turn=0.0, same=True, over=False):
        kind = self.pick(words) if same else None
        for j in range(rows):
            for i in range(columns):
                if self.folded(over):
                    continue
                self.one([kind] if same else words, x + (i - (columns - 1) / 2) * dx, y + (j - (rows - 1) / 2) * dy, turn, over)
        return self


def outline(name, x, y, turn, slack=0.0):
    length, width = SIZE[name]
    if PROPS[name].get('canopy'):
        length = width = 0.8
    a = math.radians(turn)
    c, s = math.cos(a), math.sin(a)
    u, v = max(length / 2 - slack, 0.05), max(width / 2 - slack, 0.05)
    return [(x + c * p * u - s * q * v, y + s * p * u + c * q * v) for p, q in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def reach_of(items):
    """Left, top, right and bottom of everything that stands on the ground."""
    points = [p for name, x, y, turn, _ in items for p in outline(name, x, y, turn)]
    return min(p[0] for p in points), min(p[1] for p in points), max(p[0] for p in points), max(p[1] for p in points)


def clashes(items):
    """Pairs of things that stand in each other. Flat ones may lie below anything, and a tree belongs into a round bench."""
    from shapely import Polygon
    solid = [(name, Polygon(outline(name, x, y, turn, 0.08))) for name, x, y, turn, over in items if not over and not PROPS[name].get('flat')]
    return [(a, b) for i, (a, p) in enumerate(solid) for b, q in solid[i + 1:] if p.intersects(q) and not (a.startswith('bench_round') and b.startswith('tree'))]
