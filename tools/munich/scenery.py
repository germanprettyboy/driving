"""Finds places for whole arrangements: along walls, in the middle of squares, in rows over a park. An arrangement stands complete or not at all."""
import math

import shapely

from area import PACK
from arrangements import SCENES
from plan import PROPS, SIZE, Plan, reach_of

HOUSE, ROAD, PATH, WATER, THING, RAIL, SCENE, PUBLIC = 1, 2, 4, 8, 16, 32, 64, 128
MARGIN = 0.4


class Scenery:
    def __init__(self, pack, room, direction):
        self.pack, self.room, self.direction = pack, room, direction
        self.roll = room.random
        self.last = []
        self.decks = {}
        self.count = {}
        self.by_use = {}
        for scene in SCENES.values():
            for use in scene['where']:
                self.by_use.setdefault(use, []).append(scene)

    def choose(self, use, stands):
        list_ = [scene for scene in self.by_use[use] if scene['stand'] in stands and self.count.get(scene['name'], 0) < scene['most']]
        if not list_:
            return None
        # What stood nearby last comes up less often.
        weights = [scene['often'] * (0.15 if scene['name'] in self.last else 1) for scene in list_]
        return self.roll.choices(list_, weights)[0]

    def build(self, scene):
        plan = Plan(self.roll, self.decks)
        scene['build'](plan)
        # Where every real tree is known, arrangements bring none of their own.
        items = [item for item in plan.items if not (self.pack.planted and item[0].startswith('tree_') and PROPS[item[0]].get('canopy'))]
        return (items, reach_of(items)) if items else (plan.items, reach_of(plan.items))

    def fits(self, items, reach, x, y, angle, bad, gap, within=None):
        """The whole plan on free ground, and every piece clear of what stands there already."""
        left, top, right, bottom = reach
        c, s = math.cos(angle), math.sin(angle)
        u, v = (left + right) / 2, (top + bottom) / 2
        cx, cy = x + c * u - s * v, y + s * u + c * v
        half, deep = (right - left) / 2, (bottom - top) / 2
        # Neighbouring packs know nothing of each other, so nothing may reach over.
        if not all(self.inside(cx + c * p * half - s * q * deep, cy + s * p * half + c * q * deep) for p, q in ((-1, -1), (1, -1), (1, 1), (-1, 1))):
            return False
        if within is not None:
            xs = [cx + c * p * half - s * q * deep for p, q in ((-1, -1), (1, -1), (1, 1), (-1, 1), (0, -1), (0, 1))]
            ys = [cy + s * p * half + c * q * deep for p, q in ((-1, -1), (1, -1), (1, 1), (-1, 1), (0, -1), (0, 1))]
            if not shapely.contains_xy(within, xs, ys).all():
                return False
        room = self.room
        if not room.free(right - left + gap, bottom - top + gap, cx, cy, angle, (bad & ~THING) | SCENE):
            return False
        if bad & THING:
            for name, px, py, turn, over in items:
                if not over and not room.free(*foot(name), x + c * px - s * py, y + s * px + c * py, angle + math.radians(turn), THING):
                    return False
        return True

    def stand(self, items, reach, x, y, angle, raised=False):
        left, top, right, bottom = reach
        c, s = math.cos(angle), math.sin(angle)
        for name, px, py, turn, over in items:
            self.room.set(name, x + c * px - s * py, y + s * px + c * py, angle + math.radians(turn), 0 if over or raised or PROPS[name].get('flat') else THING, raised)
        if not raised:
            u, v = (left + right) / 2, (top + bottom) / 2
            self.room.cover(right - left + 0.6, bottom - top + 0.6, x + c * u - s * v, y + s * u + c * v, angle, SCENE)

    def inside(self, x, y):
        return self.pack.x <= x < self.pack.x + PACK and self.pack.y <= y < self.pack.y + PACK

    def remember(self, scene):
        self.last = [*self.last[-3:], scene['name']]
        self.count[scene['name']] = self.count.get(scene['name'], 0) + 1

    def attempt(self, use, stands, x, y, angle, bad, gap, within=None, tries=3, turns=(0, 2)):
        """One arrangement around this place, or a little beside it."""
        for tried in range(tries):
            scene = self.choose(use, stands)
            if scene is None:
                return False
            items, reach = self.build(scene)
            if tried > 0 and (other := self.choose(use, stands)) is not scene:
                # Where the first did not fit, the smaller of two has better chances.
                small = self.build(other)
                if area(small[1]) < area(reach):
                    scene, (items, reach) = other, small
            for turn in turns:
                a = angle + turn * math.pi / 2
                for shift in (0, 1.5, -1.5) if tried < 2 else (0,):
                    px, py = x + math.cos(angle) * shift, y + math.sin(angle) * shift
                    if self.fits(items, reach, px, py, a, bad, gap, within):
                        self.stand(items, reach, px, py, a)
                        self.remember(scene)
                        return True
        return False

    def each(self, use, shape, bad=255, gap=1.5, tries=40):
        """Every arrangement for this use, the largest first, and again while it brings a colour or kind that nobody has seen here, as long as there is room."""
        shapely.prepare(shape)
        angle = self.direction(shape)
        x0, y0, x1, y1 = shape.bounds
        seen = set()
        for again in range(8):
            plans = sorted(((scene, *self.build(scene)) for scene in self.by_use[use]), key=lambda plan: -area(plan[2]))
            for scene, items, reach in plans:
                names = {item[0] for item in items}
                if again and names <= seen:
                    continue
                for _ in range(tries):
                    x, y = self.roll.uniform(x0, x1), self.roll.uniform(y0, y1)
                    a = angle + self.roll.choice((0, 1, 2, 3)) * math.pi / 2
                    if shapely.contains_xy(shape, x, y) and self.fits(items, reach, x, y, a, bad, gap, shape):
                        self.stand(items, reach, x, y, a)
                        self.remember(scene)
                        seen |= names
                        break

    def centre(self, use, shape, bad=255, least=5.0, gap=2.0):
        """The one thing that a square or lawn is about, where most room is."""
        if not any(scene['stand'] == 'middle' for scene in self.by_use[use]):
            return False
        circle = shapely.maximum_inscribed_circle(shape, tolerance=1)
        p, q = shapely.get_coordinates(circle)
        if math.dist(p, q) < least or not self.inside(*p):
            return False
        return self.attempt(use, ('middle',), float(p[0]), float(p[1]), self.direction(shape), bad, gap, shape, tries=5, turns=(0, 1))

    def fill(self, use, shape, per, bad=255, gap=1.5, stands=('free',), chance=0.85, tries=3, turns=(0, 2, 1)):
        """Rows in line with the ground, one arrangement for so many square metres."""
        if shape.is_empty:
            return
        shapely.prepare(shape)
        angle = self.direction(shape)
        step = math.sqrt(per)
        c, s = math.cos(angle), math.sin(angle)
        x0, y0, x1, y1 = shape.bounds
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2
        # Only the part of a wide zone that lies in this pack.
        x0, y0, x1, y1 = max(x0, self.pack.x), max(y0, self.pack.y), min(x1, self.pack.x + PACK), min(y1, self.pack.y + PACK)
        if x0 >= x1 or y0 >= y1:
            return
        ends = [((x - mx) * c + (y - my) * s, (y - my) * c - (x - mx) * s) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        i0, i1 = (math.floor(min(e[0] for e in ends) / step), math.ceil(max(e[0] for e in ends) / step))
        j0, j1 = (math.floor(min(e[1] for e in ends) / step), math.ceil(max(e[1] for e in ends) / step))
        for j in range(j0, j1 + 1):
            for i in range(i0, i1 + 1):
                u, v = (i + (j % 2) * 0.5) * step, j * step
                x, y = mx + u * c - v * s, my + u * s + v * c
                if not self.inside(x, y) or not shapely.contains_xy(shape, x, y) or self.roll.random() > chance:
                    continue
                self.attempt(use, stands, x, y, angle, bad, gap, shape, tries, turns)

    def along(self, use, wall, bad=255, gap=1.2, within=None, chance=0.7, stands=('wall',), most=99, pause=3.0, away=0.35, start=None):
        """With the back to the outer walls of a house, at whatever of its sides there is room."""
        ring = shapely.get_coordinates(shapely.get_parts(wall)[0].exterior if wall.geom_type != 'Polygon' else wall.exterior)
        if not shapely.is_ccw(shapely.LinearRing(ring)):
            ring = ring[::-1]
        count = 0
        edges = sorted(zip(ring[:-1], ring[1:]), key=lambda e: -math.dist(*e))
        for a, b in edges:
            long_ = math.dist(a, b)
            if long_ < 3.5 or count >= most:
                break
            fx, fy = (b[0] - a[0]) / long_, (b[1] - a[1]) / long_
            # Outside lies to the right of a ring that runs counterclockwise by the numbers.
            ox, oy = fy, -fx
            angle = math.atan2(oy, ox) - math.pi / 2
            s = 0.8 + self.roll.random() * 2 if start is None else start
            while s < long_ - 2 and count < most:
                if self.roll.random() > chance:
                    s += 6
                    continue
                done = False
                for _ in range(3):
                    scene = self.choose(use, stands)
                    if scene is None:
                        return count
                    items, reach = self.build(scene)
                    left, top, right, bottom = reach
                    if s + right - left > long_ + 0.5:
                        continue
                    # The far right of the plan lies towards the start of the wall when it looks away from it.
                    at = s + (right if math.cos(angle) * fx + math.sin(angle) * fy < 0 else -left)
                    x, y = a[0] + fx * at + ox * (away - top), a[1] + fy * at + oy * (away - top)
                    if self.inside(x, y) and self.fits(items, reach, x, y, angle, bad, 0, within):
                        self.stand(items, reach, x, y, angle)
                        self.remember(scene)
                        s += right - left + pause
                        count += 1
                        done = True
                        break
                if not done:
                    s += 3.5
        return count

    def on_roof(self, use, shape, angle, per, most):
        """Machines and terraces in line with the walls below."""
        taken = []
        if shape.is_empty:
            return taken
        x0, y0, x1, y1 = shape.bounds
        shapely.prepare(shape)
        for _ in range(most * 5):
            if len(taken) >= most:
                break
            x, y = self.roll.uniform(x0, x1), self.roll.uniform(y0, y1)
            if not shapely.contains_xy(shape, x, y):
                continue
            scene = self.choose(use, ('free',))
            items, (left, top, right, bottom) = self.build(scene)
            a = angle + self.roll.choice((0, math.pi / 2))
            c, s = math.cos(a), math.sin(a)
            foot_ = shapely.Polygon([(x + c * u - s * v, y + s * u + c * v) for u, v in ((left, top), (right, top), (right, bottom), (left, bottom))])
            if not shape.contains(foot_) or any(foot_.distance(other) < 1.2 for other in taken):
                continue
            taken.append(foot_)
            self.stand(items, (left, top, right, bottom), x, y, a, True)
            self.remember(scene)
        return taken


def area(reach):
    return (reach[2] - reach[0]) * (reach[3] - reach[1])


def foot(name):
    length, width = SIZE[name]
    return (1.0, 1.0) if PROPS[name].get('canopy') else (length, width)
