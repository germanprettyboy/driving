"""Draws assets/props/subway_stairs.png: stairs that lead down, away from the open end at the top. Run it from the root of the project.

Seen from above, depth shows in four ways: the shaft narrows, the steps get shorter, the light goes, and the shadow of the west wall grows.
The numbers in s2.py for this prop are the old, flat version."""
import numpy as np
from PIL import Image

PAD, W, H = 10, 60, 110
WALL = 4          # parapet around the shaft
STEPS = 13
SHRINK = 0.62     # width of the lowest step against that of the highest
MOUTH = 92        # where the stairs vanish below the ceiling

rng = np.random.default_rng(4)
image = np.zeros((H + 2 * PAD, W + 2 * PAD, 4), float)


def put(x, y, colour, alpha=255):
    if 0 <= x < W + 2 * PAD and 0 <= y < H + 2 * PAD:
        image[y, x] = (*colour, alpha)


def tone(colour, light):
    return tuple(max(0, min(255, c * light)) for c in colour)


# A low parapet throws a short shadow outside, so that nobody takes the whole for a box.
for y in range(4, H + 4):
    for x in range(2, W + 4):
        put(PAD + x, PAD + y, (24, 22, 28), 96)

# Edges of the steps, each a little shorter than the one before.
heights = np.linspace(1.35, 0.62, STEPS)
edges = 5 + np.concatenate(([0], np.cumsum(heights) / heights.sum())) * (MOUTH - 5)
STONE, TILE = (176, 172, 160), (206, 204, 190)
middle = PAD + W / 2
for y in range(H):
    deep = min(max((y - 5) / (MOUTH - 5), 0), 1)
    half = (W / 2 - WALL) * (1 - (1 - SHRINK) * deep)
    step = int(np.clip(np.searchsorted(edges, y, 'right') - 1, 0, STEPS - 1))
    down = step / (STEPS - 1)
    light = 1.06 * (1 - down) ** 1.35 + 0.1
    shade = 2 + 19 * down
    for x in range(PAD + WALL, PAD + W - WALL):
        off = x + 0.5 - middle
        if y < 5:
            # Ribbed strip for the blind, level with the pavement.
            put(x, PAD + y, (226, 218, 190) if x % 3 else (178, 168, 138))
        elif abs(off) > half:
            # Tiled walls that go down on both sides: the east one catches the sun, the west one never does.
            rim = (abs(off) - half) / max(W / 2 - WALL - half, 1)
            lit = (0.92 if off > 0 else 0.5) * (0.22 + 0.78 * rim) * (1 - 0.45 * deep)
            joint = 0.82 if (y + int(rim * 3) * 2) % 6 == 0 else 1
            put(x, PAD + y, tone(TILE, lit * joint))
        elif y >= MOUTH:
            put(x, PAD + y, (9, 9, 13))
        else:
            top = int(np.ceil(edges[step]))
            colour = tone(STONE, light * rng.uniform(0.97, 1.03))
            if y == top:
                colour = tone((236, 226, 176) if step == 0 else (214, 211, 200), min(light * 1.25, 1.05))
            elif y >= int(np.ceil(edges[step + 1])) - 1:
                colour = tone(STONE, light * 0.42)
            if off + half < shade * (1 - 0.1 * (y - top)):
                colour = tone(colour, 0.5)
            put(x, PAD + y, colour)

# Lamps of the station far below.
for y in range(MOUTH - 9, MOUTH + 6):
    for x in range(PAD + WALL, PAD + W - WALL):
        off = abs(x + 0.5 - middle)
        glow = min(1, max(0, 1.7 - off / 11)) * max(0, 1 - (MOUTH + 5 - y) / 13)
        image[PAD + y, x, :3] = image[PAD + y, x, :3] + np.array((104, 78, 36)) * round(glow * 5) / 5 * 0.7

# Handrails: one on each wall and one in the middle, closer together the deeper they are.
for y in range(3, MOUTH):
    deep = max((y - 5) / (MOUTH - 5), 0)
    half = (W / 2 - WALL) * (1 - (1 - SHRINK) * deep)
    light = 1 - 0.72 * deep
    for off in (-half - 0.5, 0, half - 0.5):
        x = int(np.floor(middle + off))
        put(x, PAD + y, tone((186, 200, 208), light))
        if off == 0 and y > 5:
            image[PAD + y, x + 1, :3] *= 0.55

# Parapet on three sides, open where one walks in, and the ceiling that the stairs disappear under.
CAP = (214, 211, 198)
for y in range(H):
    for x in range(W):
        side = x < WALL or x >= W - WALL
        if not side and y < MOUTH + 6:
            continue
        rim = x in (0, W - 1) or y in (0, H - 1)
        inner = side and x in (WALL - 1, W - WALL) and y < MOUTH + 6
        if y >= MOUTH + 6:
            colour = (92, 96, 104) if rim else (52, 112, 184) if y < H - 5 else CAP
            if y == MOUTH + 6:
                colour = (128, 172, 222)
            if 23 <= x < 37 and MOUTH + 7 <= y < H - 5:
                colour = (238, 236, 226)
            # An arrow that points down the stairs.
            if MOUTH + 8 <= y < MOUTH + 12 and -1.1 < abs(x - 29.5) - (MOUTH + 11.5 - y) < 1.1:
                colour = (52, 112, 184)
        else:
            colour = (74, 72, 70) if rim else tone(CAP, 0.72 if inner else 1.0)
        put(PAD + x, PAD + y, colour)

Image.fromarray(np.clip(image, 0, 255).astype(np.uint8), 'RGBA').save('assets/props/subway_stairs.png')
