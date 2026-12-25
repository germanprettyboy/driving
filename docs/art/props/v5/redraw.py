"""Props that were drawn again with more depth, and new ones for the greengrocer and the flea market.
Run it from the project folder: python3 docs/art/props/v5/redraw.py. It writes into assets/props and adds what is new to data/props.json."""
import json, math, os, random, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'v4'))
import relief
from relief import M, P, mix, prop, REG, rgb

FIX = dict(pad=20, kind='fixed')
LOOSE = dict(pad=8, kind='loose', shadow=False)


def surface(m, mask, z, colour, slope=1.0, **more):
    """A free-form surface that takes its light from its own slope."""
    m.add(mask, z, colour, slope=slope, bevel=False, **more)


# ================================================================ stages
@prop('market', 'stage_small', 170, 100, 'band shell with a wooden stage', **FIX)
def _(m):
    m.box(0, 40, 170, 60, 'woodd', 15, t=('plank', 9)); m.poly([(4, 42), (18, 16), (50, 3), (120, 3), (152, 16), (166, 42)], 'woodd', 15)
    m.box(62, 98, 46, 5, 'steeld', 9); m.box(66, 103, 38, 5, 'steeld', 5)
    # A quarter of a dome: low at the back, highest at the lip, open to the audience.
    cx, cy, rx, ry = 85, 54, 80, 52
    q = ((m.xx - cx) / rx) ** 2 + ((m.yy - cy) / ry) ** 2
    z = 18 + 62 * np.sqrt(np.maximum(1 - q, 0))
    angle = np.arctan2((cy - m.yy) / ry, (m.xx - cx) / rx)
    shell = (q <= 1) & (m.yy <= cy)
    surface(m, shell, z, 'cream', slope=.95, b=z - 5)
    for i in range(1, 8):
        m.paint(shell & (np.abs(angle - i * math.pi / 8) * np.sqrt(q) * 66 < 1.1), mix('cream', 'woodd', .55))
    for r in (.42, .72):
        m.paint(shell & (np.abs(np.sqrt(q) - r) < .012), mix('cream', 'woodd', .3))
    # The lip carries the lamps and stands on two posts.
    for i in range(24):
        a, b = (cx - rx + rx * 2 * i / 24, cx - rx + rx * 2 * (i + 1) / 24)
        h = lambda x: 20 + 62 * math.sqrt(max(0, 1 - ((x - cx) / rx) ** 2))
        m.bar(a, cy, b, cy, 2.6, 'white', h(a), h(b), b=h(a) - 6)
    for x, c in zip(range(37, 140, 16), ('yel', 'orange', 'yel', 'red', 'yel', 'orange', 'yel')): m.cyl(x, cy + 3.4, 2.2, c, 84, lum=.3)
    for x in (8, 162): m.bar(x, cy, x, 92, 1.8, 'white', 34, 17); m.cyl(x, 92, 3.4, 'steeld', 19)
    for x in (18, 134): m.box(x, 78, 18, 16, 'black', 40); m.pc(x + 6, 86, 4, 'steeld'); m.pc(x + 6, 86, 1.6, 'steel'); m.pc(x + 13, 86, 2.4, 'steeld')
    m.cyl(84, 68, 8, 'red', 27); m.pc(84, 68, 6, 'white'); m.cyl(97, 65, 5, 'white', 29); m.cyl(71, 65, 5, 'white', 29); m.cyl(100, 74, 4, 'gold', 33); m.cyl(68, 74, 4, 'gold', 33)
    m.cyl(84, 88, 3, 'dark', 17); m.bar(84, 88, 88, 84, 1, 'steel', 34); m.box(112, 66, 18, 8, 'black', 26); m.pb(112, 70, 18, 3, 'white')


def truss(m, x0, y0, x1, y1, z, width=7, step=9, c='steel'):
    """Two chords with a zigzag between them."""
    long_ = math.dist((x0, y0), (x1, y1)); ux, uy = (x1 - x0) / long_, (y1 - y0) / long_; nx, ny = -uy * width / 2, ux * width / 2
    n = max(2, round(long_ / step)); side = 1
    for i in range(n):
        a, b = i * long_ / n, (i + 1) * long_ / n
        m.bar(x0 + ux * a + nx * side, y0 + uy * a + ny * side, x0 + ux * b - nx * side, y0 + uy * b - ny * side, .7, mix(c, 'dark', .25), z - 1, b=z - 3); side = -side
    for s in (-1, 1): m.bar(x0 + nx * s, y0 + ny * s, x1 + nx * s, y1 + ny * s, 1.3, c, z, b=z - 4)


@prop('market', 'stage_large', 240, 150, 'concert stage under a vaulted roof on trusses', **FIX)
def _(m):
    m.box(0, 0, 240, 150, 'dark', 20, t=('grid', 30)); m.box(92, 146, 56, 6, 'steeld', 12)
    # Lengthwise vault of light canvas, brighter towards the sun.
    x0, y0, w, h = 9, 6, 222, 92
    q = (m.yy - y0 - h / 2) / (h / 2)
    vault = m.mb(x0, y0, w, h)
    z = 66 + 34 * np.sqrt(np.maximum(1 - q * q * .96, 0))
    surface(m, vault, z, '#AEB9C2', slope=.8, b=62)
    for i in range(1, 8): m.paint(vault & (np.abs(m.xx - x0 - i * w / 8) < 1), '#7C8892')
    m.paint(vault & (np.abs(m.xx - x0 - w / 2) < 13), P['red'])
    # Legs at the corners. The front ones lean out, so one sees from above how the roof stands on them.
    truss(m, 4, 98, 236, 98, 74, 9, 10)
    for x in (4, 236): truss(m, x, 4, x, 98, 72, 7, 10)
    for x, out in ((6, 6), (234, 234)):
        for i in range(5): y = 102 + i * 8; m.bar(x - 4, y, x + 4, y + 8, .8, 'steel', 73 - i * 9, 65 - i * 9, b=20, lum=.12)
        for d in (-4, 4): m.bar(x + d, 98, out + d, 141, 1.8, 'white', 78, 30, b=20, lum=.12)
        m.box(out - 7, 139, 14, 9, 'steeld', 25)
    for x in (82, 158): m.bar(x, 100, x, 124, 1.8, 'white', 78, 30, b=20, lum=.12); m.box(x - 4, 122, 8, 6, 'steeld', 24)
    for i, c in enumerate(('red', 'yel', 'bluel', 'greenl', 'pink', 'yel', 'bluel', 'red')): m.box(26 + i * 26, 101, 8, 6, 'black', 70, 60); m.pb(27 + i * 26, 104, 6, 3, c, f=1.35)
    for x in (18, 200): m.box(x, 108, 22, 24, 'black', 58, t=('h', 6)); m.pc(x + 6, 120, 3, 'steeld'); m.pc(x + 16, 120, 3, 'steeld')
    m.cyl(120, 114, 9, 'red', 34); m.pc(120, 114, 7, 'white'); m.cyl(134, 111, 5, 'white', 37); m.cyl(106, 111, 5, 'white', 37); m.cyl(137, 120, 4, 'gold', 42); m.cyl(103, 120, 4, 'gold', 42)
    for x in (62, 120, 178): m.cyl(x, 136, 2.6, 'black', 22); m.bar(x, 136, x + 3, 132, 1, 'steel', 44, b=22)
    for x in (54, 112, 170): m.box(x, 142, 16, 6, 'black', 27)


# ================================================================ ferris wheel
def wheel(m):
    """Seen from above a wheel would be a line. What stands high is nearer to the eye, so the rims bend apart and one sees spokes and cabins in between."""
    R, H, N = 84, 108, 10
    near = lambda z: 1 + z / 460

    def at(a, x):
        z = H + R * math.sin(a); p = near(z)
        return 25 + x * p * p, 110 + R * math.cos(a) * p * .98, z
    dim = lambda c, z: mix(c, 'black', max(0, .42 * (1 - z / (H + R))))
    m.box(-2, 92, 54, 36, 'steeld', 5, t=('grid', 9)); m.box(2, 62, 10, 96, 'concrete', 4); m.box(38, 62, 10, 96, 'concrete', 4)
    order = sorted(range(48), key=lambda i: math.sin((i + .5) / 48 * math.tau))
    for i in order:
        a, b = i / 48 * math.tau, (i + 1) / 48 * math.tau
        for x in (-10, 10):
            p, q = at(a, x), at(b, x); m.bar(*p[:2], *q[:2], 1.7, dim('white', p[2]), p[2], q[2], b=min(p[2], q[2]) - 3)
        if i % 4 == 0: p, q = at(a, -10), at(a, 10); m.bar(*p[:2], *q[:2], .8, dim('steel', p[2]), p[2], b=p[2] - 2)
    for i in range(N * 2):
        a = i / (N * 2) * math.tau
        for x in (-10, 10): p = at(a, x); c = at(a, 0); h = near(H); m.bar(25 + x * .8 * h, 110, p[0], p[1], .7, dim('steel', p[2]), H, p[2], b=min(H, p[2]) - 2)
    # Legs lean against the axle on both sides.
    for x, foot in ((8, 3), (42, 47)):
        for y in (66, 154): m.bar(foot, y, x, 110, 2.2, 'bluel', 6, H + 6, b=2)
        m.cyl(x, 110, 5, 'blue', H + 12, H - 4)
    m.bar(6, 110, 44, 110, 3.4, 'steel', H + 8, b=H - 2); m.cyl(25, 110, 6, 'gold', H + 16, H)
    colours = ('red', 'yel', 'blue', 'green', 'orange', 'purple', 'pink', 'teal', 'red', 'yel')
    for i in sorted(range(N), key=lambda i: math.sin((i + .25) / N * math.tau)):
        a = (i + .25) / N * math.tau; x, y, z = at(a, 0); s = near(z) ** 1.6 * .8; w, h = 17 * s, 13 * s; c = dim(colours[i], z)
        m.box(x - w / 2, y - h / 2, w, h, mix(c, 'black', .3), z + 1, z - 10, r=2); m.box(x - w / 2 + 1.5, y - h / 2 + 1.5, w - 3, h - 3, c, z + 6, z - 6, r=2); m.pb(x - w / 2 + 3, y - 1, w - 6, 2, dim('white', z))
    return R, H


@prop('market', 'ferris_wheel', 50, 220, 'ferris wheel with ten cabins', pad=72, kind='fixed', shadow=False)
def _(m):
    R, H = wheel(m)
    # The shadow of the standing wheel lies on the ground as a ring with spokes; it tells the height best.
    K = .46; shade = np.zeros(m.z.shape, bool)
    spot = lambda a, r=R: (25 + K * (H + r * math.sin(a)), 110 + r * math.cos(a) + K * (H + r * math.sin(a)))

    def stroke(p, q, r):
        dx, dy = q[0] - p[0], q[1] - p[1]; t = np.clip(((m.xx - p[0]) * dx + (m.yy - p[1]) * dy) / max(dx * dx + dy * dy, 1e-6), 0, 1)
        shade[np.hypot(m.xx - p[0] - t * dx, m.yy - p[1] - t * dy) <= r] = True
    for i in range(60): stroke(spot(i / 60 * math.tau), spot((i + 1) / 60 * math.tau), 2.6)
    for i in range(10):
        a = (i + .25) / 10 * math.tau; stroke(spot(a, 0), spot(a), .8); x, y = spot(a); stroke((x - 4, y), (x + 4, y), 5.5)
    for y in (66, 154):
        for x in (3, 47): stroke((x, y), (25 + K * H + (x - 25) * .4, 110 + K * H), 1.8)
    m.dec[shade] = [16, 16, 24, 92]


# ================================================================ skating
BIRCH, STEEL = '#C9A877', 'steel'


@prop('play', 'skate_quarter', 60, 80, 'quarter pipe with a platform', pad=18, kind='fixed')
def _(m):
    # Platform on the left with a railing at its back, then the curve down to the right.
    m.box(0, 0, 15, 80, mix(BIRCH, 'woodd', .35), 40, t=('h', 10))
    x0, run, high = 15, 45, 40
    u = np.clip((m.xx - x0) / run, 0, 1); z = high * (1 - np.sqrt(np.maximum(1 - (1 - u) ** 2, 0))) + .8
    ramp = m.mb(x0, 0, run, 80)
    surface(m, ramp, z, BIRCH, slope=0)
    light = .50 + .62 * np.sin(u * math.pi / 2) ** 1.25
    m.f[ramp] = light[ramp]
    # Sheets of the same length lie closer together where it gets steep.
    for i in range(1, 8):
        a = i / 8 * math.pi / 2; x = x0 + run * (1 - math.cos(a)) if i else x0
        m.paint(ramp & (np.abs(m.xx - x) < .55), mix(BIRCH, 'black', .5), f=None)
    for y in (27, 53): m.paint(ramp & (np.abs(m.yy - y) < .55), mix(BIRCH, 'black', .38))
    m.box(x0 + run - 3, 0, 3, 80, 'steel', 1.6)
    for y in (0, 77): m.box(x0, y, run, 3, 'steeld', z + 1.5, bevel=True)
    m.bar(15, 0, 15, 80, 1.9, 'white', 41)
    for y in (1, 27, 53, 79): m.cyl(1.4, y, 1.5, 'red', 60, 38)
    m.bar(1.4, 1, 1.4, 79, 1.3, 'red', 60, b=57); m.bar(1.4, 1, 1.4, 79, .9, 'red', 50, b=48)
    for pts, c in (((30, 60, 36, 50, 41, 62, 47, 48, 52, 58), 'red'), ((29, 66, 40, 70, 52, 63), 'bluel')): m.pl(*pts, c=mix(c, BIRCH, .25), t=3)


@prop('play', 'skate_funbox', 110, 50, 'skate box with banks on all sides and a rail', pad=16, kind='fixed')
def _(m):
    edge = np.minimum(np.minimum(m.xx, 110 - m.xx) / 32, np.minimum(m.yy, 50 - m.yy) / 12)
    z = 1 + 25 * np.clip(edge, 0, 1); body = m.mb(0, 0, 110, 50)
    surface(m, body, z, 'concrete', slope=0)
    side = np.argmin(np.stack([m.xx / 32, (110 - m.xx) / 32, m.yy / 12, (50 - m.yy) / 12]), 0)
    tone = np.array([1.2, .62, 1.1, .5])[side] + np.array([-.16, .2, -.14, .18])[side] * np.clip(1 - edge, 0, 1)
    m.f[body] = np.where(edge >= 1, 1.02, tone)[body]
    for x in (32, 78): m.box(x - 1, 12, 2, 26, 'steel', 26.6)
    for y in (11.5, 37): m.box(32, y, 46, 1.6, 'steeld', 26.8)
    for x in (10, 21, 89, 100): m.paint(body & (np.abs(m.xx - x) < .55) & (side < 2) & (edge < 1), mix('concrete', 'black', .4))
    m.bar(24, 31, 86, 31, 1.7, 'yel', 38, b=35)
    for x in (32, 55, 78): m.cyl(x, 31, 1.8, 'steeld', 36)
    m.pl(38, 24, 44, 15, 50, 24, 56, 15, 62, 24, 70, 15, c='#3E8FA8', t=3)


@prop('play', 'dirt_jump', 90, 60, 'dirt jump: take-off, gap and landing', pad=14, kind='fixed')
def _(m):
    R = np.random.default_rng(5); u, v = m.xx / 90, m.yy / 60
    side = np.clip(np.minimum(v, 1 - v) / .2, 0, 1); up = np.where(u < .42, (np.clip(u, 0, 1) / .42) ** 1.7, 0); down = np.where(u > .58, np.clip((1 - u) / .42, 0, 1), 0)
    z = 1 + 30 * np.maximum(up, down) * side ** .8; mask = m.mb(0, 0, 90, 60, 7)
    gx = np.where(u < .42, .9, np.where(u > .58, -1, 0)); gy = np.where(v < .2, .8, np.where(v > .8, -.8, 0))
    surface(m, mask, z, '#8A5E3C', slope=0); m.f[mask] = np.clip(1 + .24 * gx * np.maximum(up, .35) + .22 * gy, .5, 1.35)[mask]
    gap = mask & (np.abs(u - .5) < .08); m.paint(gap, '#4E3524')
    speck = R.random(m.z.shape); m.f[mask & (speck > .93)] *= 1.15; m.f[mask & (speck < .07)] *= .85
    for y in (24, 30, 36): m.paint(mask & ~gap & (np.abs(m.yy - y - np.sin(m.xx / 7)) < .6), '#6A4429')
    for x in (37.5, 52.5): m.paint(mask & (np.abs(m.xx - x) < 1) & (side > .5), '#B58A5E')


# ================================================================ cars under covers
def covered(colour):
    def f(m):
        L, W, cy = 92, 42, 21
        x, y = m.xx, np.abs(m.yy - cy)
        half = np.interp(x, [0, 3, 9, 20, 66, 80, 89, 92], [13, 17.5, 20, 21, 21, 20, 16.5, 11])
        body = (x >= 0) & (x <= L) & (y <= half)
        # Bonnet to the right, windscreen, roof, rear window, boot.
        spine = np.interp(x, [0, 5, 17, 31, 50, 63, 84, 92], [15, 20, 22, 34, 35, 23, 18.5, 12])
        roof = np.interp(x, [0, 17, 31, 50, 63, 92], [18, 17, 13.5, 13.5, 17, 18])
        z = 7 + (spine - 7) * np.clip((half - y) / np.maximum(half - roof, 1), 0, 1) ** .62
        # Cloth hangs in folds between the wheels and pulls from the corners of the roof.
        low = np.clip((half - y) / 7, 0, 1); z = z + (1 - low) * 2.6 * np.sin(x * .62 + np.sin(x * .19) * 2)
        for ax, ay, bx, by in ((31, 13, 14, 20), (50, 13, 66, 20), (31, 13, 2, 9), (50, 13, 88, 8)):
            t = np.clip(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1); d = np.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)); z = z + 1.3 * np.exp(-(d / 1.3) ** 2)
        for a in range(2): z = (z + np.roll(z, 1, 0) + np.roll(z, -1, 0) + np.roll(z, 1, 1) + np.roll(z, -1, 1)) / 5
        for my in (-1, 1): m.dome(60, cy + my * 21.5, 3, colour, 13, 5, ry=2.4)
        surface(m, body, z, colour, slope=.95)
        # Hem with a rubber band in it, and eyelets.
        m.f[body & (half - y < 1.6)] *= .74
        m.paint(body & (np.abs(half - y - 3.4) < .55) & (np.floor(x) % 3 > 0), mix(colour, 'white', .45))
        m.paint(body & (np.abs(m.yy - cy) < .5) & (x > 3) & (x < 89), mix(colour, 'black', .22))
        for sx in (24, 72): m.paint(body & (np.abs(x - sx) < .8) & (y > 8), mix(colour, 'black', .5))
    return f


for name, colour in (('', '#5F8FC2'), ('_green', '#4C7A50'), ('_grey', '#9AA1A6'), ('_red', '#A8483E'), ('_black', '#4B4E57'), ('_cream', '#D6C9A4')):
    prop('vehicles', 'car_covered' + name, 92, 42, 'car under a cover', pad=10, kind='loose', mass=1100, shadow=False)(covered(colour))


# ================================================================ fruit and vegetables, big enough to tell apart
def fruit(kind, m, x, y, s=1.0, z=8, i=0):
    """One piece, about 6 px wide at s = 1."""
    ball = lambda c, r=3.0, ry=None, h=None: m.dome(x, y, r * s, c, z, (h or r) * s, ry=ry and ry * s)
    dot = lambda dx, dy, c, r=.7: m.pc(x + dx * s, y + dy * s, r * max(s, .8), c)
    if kind in ('apples', 'green_apples'): ball(('red', '#B8322C', '#D4553A')[i % 3] if kind == 'apples' else ('greenl', '#8FBF52')[i % 2]); dot(0, -.6, 'brown'); dot(1, -1.4, 'greenl')
    elif kind == 'oranges': ball(('orange', '#E58A2E')[i % 2]); dot(0, 0, 'greend', .6)
    elif kind == 'lemons': ball('#F1D93E', 3.5, 2.4); dot(3, 0, '#C9A820')
    elif kind == 'limes': ball('#6FAE3A', 3.0, 2.3); dot(2.6, 0, '#4B7F28')
    elif kind == 'plums': ball(('#5C3A78', '#6D3E72')[i % 2], 2.8, 2.4); dot(-.6, 0, '#8E6AA6', .6)
    elif kind == 'peaches': ball('#EFA06A'); dot(-1, .6, '#D9593F', 1.3)
    elif kind == 'pears': m.dome(x, y + .9 * s, 2.9 * s, '#B9C24A', z, 3 * s); m.dome(x, y - 1.9 * s, 1.7 * s, '#C6CE58', z + s, 2 * s); dot(0, -3.6, 'brown')
    elif kind == 'cherries':
        for dx in (-1.6, 1.6): m.dome(x + dx * s, y + s, 1.8 * s, '#A81F2C', z, 2 * s)
        m.bar(x - 1.6 * s, y + .4 * s, x, y - 2.6 * s, .5, 'greenl', z + 3); m.bar(x + 1.6 * s, y + .4 * s, x, y - 2.6 * s, .5, 'greenl', z + 3)
    elif kind == 'tomatoes': ball('#D23A28'); [dot(math.cos(a) * 1.2, math.sin(a) * 1.2, 'greend', .6) for a in np.arange(0, 6.2, 1.57)]; dot(0, 0, 'greenl', .6)
    elif kind == 'peppers': c = ('#D23A28', '#EDB82E', '#4F9A3E')[i % 3]; m.dome(x - 1.3 * s, y, 2.2 * s, c, z, 3 * s, ry=2.9 * s); m.dome(x + 1.3 * s, y, 2.2 * s, c, z, 3 * s, ry=2.9 * s); dot(0, -2, 'greend', 1)
    elif kind == 'aubergines': m.dome(x + .5 * s, y + .8 * s, 2.5 * s, '#4C2C66', z, 3 * s, ry=3.6 * s); dot(.4, -2.4, 'greenl', 1.3); dot(-.6, .6, '#8E6AB0', .6)
    elif kind == 'carrots': m.bar(x - 3 * s, y, x + 2 * s, y, 1.5 * s, '#E8792A', z + 2); m.bar(x + 2 * s, y, x + 3.6 * s, y, .7 * s, '#E8792A', z + 2); [m.bar(x - 3 * s, y, x - 5.2 * s, y + d * s, .7, 'greenl', z + 3) for d in (-1.4, 0, 1.4)]
    elif kind == 'cabbages': m.lump(x, y, 4 * s, '#8DB866', z, 4 * s, rough=.2, seed=i); m.dome(x, y, 2.4 * s, '#C3DB97', z + 2 * s, 2.4 * s); m.pl(x - 3 * s, y, x + 3 * s, y, c='#DCEBBB'); m.pl(x, y - 3 * s, x, y + 3 * s, c='#DCEBBB')
    elif kind == 'lettuce': m.lump(x, y, 4.2 * s, '#5E9E3C', z, 3 * s, rough=.3, seed=i); m.lump(x, y, 2.9 * s, '#8CC451', z + 2 * s, 2.6 * s, rough=.3, seed=i + 5); m.dome(x, y, 1.4 * s, '#C6E387', z + 4 * s, 1.5 * s)
    elif kind == 'cauliflower': m.lump(x, y, 4.4 * s, 'leaf', z, 2 * s, rough=.3, seed=i); [m.dome(x + 1.7 * s * math.cos(a), y + 1.7 * s * math.sin(a), 1.7 * s, 'white', z + 2 * s, 2 * s) for a in np.arange(0, 6.2, 1.05)]; m.dome(x, y, 1.7 * s, 'cream', z + 3 * s, 2 * s)
    elif kind == 'onions': ball(('#C98A3E', '#B9752F')[i % 2], 2.9); dot(0, -2.2, '#E9D3A0', .9)
    elif kind == 'potatoes': m.lump(x, y, 3.1 * s, ('#B58D5A', '#A67C48')[i % 2], z, 2.6 * s, rough=.22, ry=2.4 * s, seed=i); dot(.6, .3, '#7F5C33', .5)
    elif kind == 'beetroot': ball('#7A2448', 2.8); m.bar(x, y - 2 * s, x - 1.5 * s, y - 4.4 * s, .7, '#9E3A5C', z + 3); m.bar(x, y - 2 * s, x + 1.5 * s, y - 4.4 * s, 1, 'greenl', z + 3)
    elif kind == 'mushrooms': ball('white', 2.9); dot(.6, .9, '#C9BFA6', .9)
    elif kind == 'coconuts': m.dome(x, y, 3.6 * s, 'brown', z, 3.6 * s, t=('noise', .2)); [dot(dx, dy, 'black', .6) for dx, dy in ((-1, 0), (1, 0), (0, 1.4))]
    elif kind == 'avocados':
        if i % 4 == 1: m.dome(x, y, 2.6 * s, '#3F5A2A', z, 2 * s, ry=3.4 * s); m.pc(x, y, 1.9 * s, '#CBD982', 2.7 * s); m.dome(x, y + .6 * s, 1.2 * s, 'brown', z + 2 * s, 1.2 * s)
        else: m.dome(x, y, 2.6 * s, '#3F5A2A', z, 3 * s, ry=3.4 * s); dot(-.7, -.8, '#6E8C48', .6)
    elif kind in ('melons', 'watermelons'):
        q = ((m.xx - x) / (5.4 * s)) ** 2 + ((m.yy - y) / (4.4 * s)) ** 2 <= 1
        if kind == 'watermelons' and i % 3 == 1: m.cyl(x, y, 5 * s, '#2E6B34', z + 3, ry=4.4 * s); m.pc(x, y, 4.3 * s, 'white', 3.7 * s); m.pc(x, y, 3.8 * s, '#DB3B45', 3.2 * s); [dot(dx, dy, 'black', .5) for dx, dy in ((-1.8, 0), (1.6, .4), (0, -1.5), (.2, 1.5))]
        else: base, line = ('#3B7A3A', '#1F4E28') if kind == 'watermelons' else ('#D7C26A', '#A99243'); m.dome(x, y, 5.4 * s, base, z, 4.6 * s, ry=4.4 * s); [m.paint(q & (np.abs(m.yy - y - k * 1.9 * s * np.sqrt(np.maximum(1 - ((m.xx - x) / (5.4 * s)) ** 2, 0))) < .55), line) for k in (-1.4, 0, 1.4)]
    elif kind == 'bananas':
        for k in range(4):
            for a in np.arange(-.9, .95, .3): m.dome(x + (5 + k * 1.5) * s * math.sin(a), y - 3.4 * s + (3.2 + k * 1.5) * s * math.cos(a), 1.15 * s, ('#F2D23C', '#E3BC2C')[k % 2], z + 3 - k * .6, 1.4 * s)
        dot(-3.6, -1.2, 'brown', 1)
    elif kind == 'pineapples': m.dome(x + 2.4 * s, y, 4.6 * s, '#D29A33', z, 4 * s, ry=3.2 * s, t=('check', 2, '#A8701F')); [m.bar(x - 1.6 * s, y, x - 6 * s, y + d * s, .9 * s, ('greend', 'leafl')[k % 2], z + 4, z + 6) for k, d in enumerate((-2.6, -1.2, 0, 1.2, 2.6))]
    elif kind == 'grapes': c = ('#6B3A86', '#9DBF4A')[i % 2]; [m.dome(x + dx * s, y + dy * s, 1.5 * s, c, z + 1, 1.7 * s) for dx, dy in ((-2.6, -1.6), (0, -2), (2.6, -1.6), (-1.4, .4), (1.4, .4), (0, 2.6))]; dot(0, -3.4, 'greend', .8)
    elif kind == 'strawberries': m.dome(x, y, 2 * s, '#D22F38', z, 2.2 * s, ry=2.5 * s); dot(0, -1.8, 'greenl', .9); dot(.6, .7, '#F3D27A', .4)
    elif kind == 'leeks': m.bar(x - 9 * s, y, x, y, 1.5 * s, 'white', z + 2); m.bar(x, y, x + 9 * s, y, 2 * s, ('#4E8E43', '#5E9E50')[i % 2], z + 2)
    elif kind == 'corn': m.dome(x, y, 5 * s, '#EFC63A', z, 2.6 * s, ry=1.9 * s, t=('check', 1, '#D9A527')); m.bar(x - 6 * s, y - s, x - 1 * s, y - 1.8 * s, 1, 'greenl', z + 2); m.bar(x - 6 * s, y + s, x - 1 * s, y + 1.8 * s, 1, 'greenl', z + 2)
    elif kind == 'pumpkins': [m.dome(x + dx * s, y, 2.6 * s, ('#E07B25', '#CF6A1B')[abs(k) % 2], z + 2 - abs(k), 4 * s, ry=4.6 * s) for k, dx in ((-2, -3.6), (2, 3.6), (-1, -1.9), (1, 1.9), (0, 0))]; dot(0, 0, 'greend', 1.3)


#          across, down, size
CRATES = dict(apples=(4, 3, .92), green_apples=(4, 3, .92), oranges=(4, 3, .92), lemons=(3, 3, .95), aubergines=(5, 2, 1), potatoes=(4, 3, 1), tomatoes=(4, 3, .95), peppers=(4, 2, 1.05), carrots=(2, 4, 1.05), cabbages=(3, 2, .95),
              plums=(4, 3, .95), pears=(4, 2, 1), peaches=(4, 3, .95), onions=(4, 3, .92), beetroot=(4, 2, 1), limes=(4, 3, .92), coconuts=(3, 2, 1), mushrooms=(4, 3, .92), melons=(2, 2, .95), cherries=(4, 2, 1.1), avocados=(4, 2, 1.05))
for name, (columns, rows, size) in CRATES.items():
    def _(m, name=name, columns=columns, rows=rows, size=size):
        m.tray(0, 0, 28, 20, 'woodl', 11, 'woodd', 3, 1.6)
        for j in range(rows):
            for i in range(columns):
                shift = (j % 2) * .8 - .4 if columns > 3 else 0
                fruit(name, m, 14 + (i - (columns - 1) / 2) * 24 / columns + shift + (1 if name == 'carrots' else 0), 10.2 + (j - (rows - 1) / 2) * 15.6 / rows, size, 5, i + j * 3)
    prop('market', 'crate_' + name, 28, 20, 'crate of ' + name.replace('_', ' '), pad=2, kind='loose', mass=14, shadow=False)(_)


def display(name, text, goods):
    """Two steps of slanting boxes, the upper one at the wall."""
    @prop('market', name, 116, 58, text, pad=6, kind='loose', mass=160, anchor=60, shadow=False)
    def _(m):
        m.box(0, 0, 116, 58, 'woodd', 12); m.box(0, 0, 116, 29, 'woodd', 24)
        for k, (kind, columns, rows, size) in enumerate(goods):
            x, y, z = 1.5 + k % 4 * 28.4, (1.5, 30)[k // 4], (28, 16)[k // 4]
            m.tray(x, y, 27.6, 26.6, 'wood', z + 3, 'greend' if k % 2 else 'cream', z - 3, 1.6)
            for j in range(rows):
                for i in range(columns): fruit(kind, m, x + 13.8 + (i - (columns - 1) / 2) * 23 / columns, y + 13.6 + (j - (rows - 1) / 2) * 22 / rows, size, z - 1, i + j)
            m.box(x + 10, y + 22.4, 8, 4, 'white', z + 8, z); m.pl(x + 11, y + 24, x + 16, y + 24, c='black')


display('fruit_display', 'fruit on two steps', (('pineapples', 1, 2, 1.35), ('bananas', 1, 2, 1.25), ('watermelons', 2, 2, 1.05), ('grapes', 2, 2, 1.25), ('apples', 3, 3, 1.15), ('oranges', 3, 3, 1.15), ('strawberries', 4, 4, 1.15), ('pears', 4, 2, 1.25)))
display('vegetable_display', 'vegetables on two steps', (('lettuce', 2, 2, 1.25), ('cauliflower', 2, 2, 1.2), ('pumpkins', 1, 2, 1.25), ('corn', 1, 4, 1.25), ('tomatoes', 3, 3, 1.15), ('carrots', 1, 4, 1.7), ('aubergines', 4, 2, 1.25), ('peppers', 3, 3, 1.05)))
display('vegetable_display_green', 'leeks, cabbage and roots on two steps', (('leeks', 1, 4, 1.15), ('cabbages', 2, 2, 1.25), ('avocados', 4, 2, 1.25), ('beetroot', 3, 2, 1.3), ('onions', 3, 3, 1.15), ('potatoes', 3, 3, 1.15), ('mushrooms', 3, 3, 1.1), ('limes', 3, 3, 1.1)))


# ================================================================ flea market
def table(m, cloth, w=92, h=40):
    m.box(0, 0, w, h, cloth, 15); m.pb(2, 2, w - 4, h - 4, mix(cloth, 'white', .16)); m.pb(4, 4, w - 8, h - 8, cloth)


def flea(name, text, w=92, h=40, mass=45, kind='loose'):
    return prop('market', name, w, h, text, pad=6, kind=kind, mass=mass, shadow=False)


@flea('flea_china', 'flea market table with china')
def _(m):
    table(m, '#5B7C99')
    for x, y, r, c in ((12, 13, 7.5, 'white'), (12, 29, 6, 'white'), (28, 11, 5.5, '#E9D9C2')): m.cyl(x, y, r, c, 17); m.ring(x, y, r - 1.4, .8, 'blue', 17); m.pc(x, y, r * .45, mix(c, 'blue', .18))
    m.bar(47, 20, 55, 15, 1.6, 'white', 24); m.ring(35, 20, 4, 1.1, 'white', 24); m.dome(42, 20, 7.5, 'white', 17, 9); m.dome(42, 20, 2, 'gold', 26, 2); [m.pc(42 + 4.8 * math.cos(a), 20 + 4.8 * math.sin(a), 1, 'red') for a in np.arange(0, 6.2, 1.05)]
    for x, y in ((60, 11), (70, 11), (60, 22), (70, 22)): m.cyl(x, y, 4, 'white', 17); m.cyl(x, y, 2.8, 'white', 22); m.pc(x, y, 1.8, 'brown'); m.bar(x + 2.6, y, x + 4.4, y, .7, 'white', 21)
    m.cyl(83, 13, 5.4, 'teal', 30); m.cyl(83, 13, 3, 'black', 30.5); m.cyl(83, 29, 4, 'gold', 26); m.cyl(83, 29, 2, 'black', 26.5)
    for x in (24, 34, 44, 54, 64): m.bar(x, 30, x + 1, 36, .7, 'steel', 17); m.pc(x, 30.5, 1.2, 'steel')


@flea('flea_records', 'gramophone and boxes of records')
def _(m):
    table(m, '#7A3F3A'); m.box(6, 8, 24, 24, 'wood', 24); m.cyl(17, 20, 10, 'black', 26); m.ring(17, 20, 6.5, .5, 'steeld', 26.2); m.pc(17, 20, 3.2, 'red'); m.pc(17, 20, .8, 'gold')
    # The horn opens towards the visitors.
    for i in range(12): t = i / 11; m.cyl(28 + 8 * t, 12 + 10 * t ** 1.5, 1.6 + 8.6 * t ** 1.8, mix('gold', 'black', .3 * (1 - t)), 30 + 14 * t, 28)
    m.pc(36, 22, 7.6, mix('gold', 'black', .45)); m.pc(36, 22, 4, 'black')
    for k, x in enumerate((50, 71)):
        m.tray(x, 5, 18, 30, 'woodl', 25, 'black', 16, 1.6)
        for i, c in enumerate(('red', 'cream', 'blue', 'yel', 'black', 'teal', 'orange', 'white', 'purple', 'green', 'pink', 'blued')): m.box(x + 2, 7.2 + i * 2.2, 14, 1.7, c if k == 0 else ('teal', 'white', 'orange', 'black', 'yel', 'red', 'greenl', 'cream', 'blue', 'pink', 'dark', 'gold')[i], 26)


@flea('flea_lamps', 'lamps and clocks')
def _(m):
    table(m, '#6B7A4C')
    for x, y, r, c in ((13, 14, 10, 'cream'), (33, 25, 8.5, '#C96A4A'), (13, 32, 5.5, 'teal')):
        m.cone(x, y, r, c, 26, 14, b=24); m.cyl(x, y, r * .42, mix(c, 'black', .3), 38, 30); m.pc(x, y, r * .26, '#FFF3C0', f=1.4); [m.pl(x + r * .45 * math.cos(a), y + r * .45 * math.sin(a), x + r * .92 * math.cos(a), y + r * .92 * math.sin(a), c=mix(c, 'black', .22)) for a in np.arange(0, 6.2, .785)]
    for x, y, r in ((53, 14, 8), (72, 11, 6)): m.cyl(x, y, r, 'gold', 22); m.pc(x, y, r - 1.8, 'white'); m.pl(x, y, x, y - r + 3, c='black'); m.pl(x, y, x + r - 4, y + 1, c='black'); [m.pc(x + (r - 2.8) * math.cos(a), y + (r - 2.8) * math.sin(a), .5, 'black') for a in np.arange(0, 6.2, 1.57)]
    m.box(47, 27, 20, 10, 'woodd', 30); m.pc(57, 32, 3.6, 'white'); m.pl(57, 32, 57, 30, c='black'); m.pl(57, 32, 59, 32, c='black')
    for x in (76, 85): m.cyl(x, 29, 3.6, 'gold', 18); m.cyl(x, 29, 1.6, 'cream', 34); m.pc(x, 29, .7, 'black')
    m.box(80, 6, 9, 12, 'woodd', 24); m.pb(81.5, 7.5, 6, 9, 'bluel')


@flea('flea_toys', 'old toys')
def _(m):
    table(m, '#C9A24B')
    bear = '#9A6A3A'; [m.dome(x, y, r, bear, 17, h) for x, y, r, h in ((9, 9, 3, 9), (21, 9, 3, 9), (15, 25, 8, 7), (6, 22, 3, 5), (24, 22, 3, 5), (10, 33, 3.6, 5), (20, 33, 3.6, 5), (15, 13, 7, 10))]; m.pc(15, 15.5, 2.8, '#D9B98C'); m.pc(15, 14.4, .9, 'black'); m.pc(12.4, 11.5, .8, 'black'); m.pc(17.6, 11.5, .8, 'black'); m.pc(15, 26, 4, '#C89A62')
    m.dome(35, 12, 7, 'red', 15, 12); m.paint(m.mc(35, 12, 7) & (np.abs(m.xx - 35) < 1.8), 'white'); m.paint(m.mc(35, 12, 7) & (np.abs(m.yy - 12) < 1.8), 'yel'); m.pc(35, 12, 1.4, 'blue')
    m.box(30, 27, 20, 9, 'blue', 20, r=2); m.box(35, 28, 9, 7, 'bluel', 25, r=2); [m.box(x, y, 4, 2, 'black', 18) for x in (32, 44) for y in (25.6, 35.4)]
    for i, c in enumerate(('green', 'red', 'yel')): m.box(48 + i * 14, 7, 12, 9, c, 21); m.pc(51 + i * 14, 17, 1.6, 'black'); m.pc(57 + i * 14, 17, 1.6, 'black')
    m.cyl(52, 11.5, 2.2, 'black', 28); m.box(56, 8, 4, 7, 'dark', 27)
    for x, y, c in ((58, 28, 'red'), (65, 30, 'yel'), (60, 34, 'green')): m.box(x, y - 4, 6, 6, c, 21); m.pb(x + 2, y - 2, 2, 2, 'white')
    m.box(74, 24, 14, 13, 'white', 24); m.gable(73, 23, 16, 15, 'redd', 26, 9, b=24)


@flea('flea_books', 'boxes of books')
def _(m):
    table(m, '#4F6B70')
    R = random.Random(8); colours = ('red', 'blue', 'cream', 'green', 'brown', 'white', 'orange', 'teal', 'blued', 'yel', 'redd', 'purple')
    for k in range(3):
        m.tray(3 + k * 21, 4, 19, 22, '#B58A5A', 23, 'black', 15, 1.4)
        x = 4.6 + k * 21
        while x < 19.4 + k * 21: w = R.choice((1.8, 2.4, 3)); w = min(w, 20.6 + k * 21 - x); m.box(x, 5.8 + R.random() * 2, w, 17, R.choice(colours), 23 + R.random() * 3, 15); x += w
    for x, y, a, b, c in ((6, 29, 13, 9, 'redd'), (24, 29, 12, 8, 'blued'), (41, 28, 14, 10, 'greend')): m.box(x, y, a, b, c, 18); m.pb(x + a - 1.6, y + 1, 1, b - 2, 'white'); m.pb(x + 3, y + 2.5, a - 7, 1, 'gold')
    m.box(67, 5, 11, 15, 'cream', 17); m.box(78, 5, 11, 15, 'cream', 17); [m.pl(x, 8 + i * 2.4, x + 6, 8 + i * 2.4, c='steeld') for x in (69, 80) for i in range(4)]
    m.box(66, 25, 22, 11, 'black', 24); m.pb(68, 27, 18, 5, 'steel'); [m.pc(69.5 + i * 3.1, 33.6, 1, 'white') for i in range(6)]


@flea('flea_pictures', 'framed pictures on a blanket', 96, 52, 20)
def _(m):
    m.box(0, 0, 96, 52, '#7B4A5E', 1.5); [m.pb(0, y, 96, 1.5, '#A8748A') for y in (4, 46)]; [m.pb(x, 0, 1.6, 52, '#A8748A') for x in (3, 91)]
    def frame(x, y, w, h, c): m.box(x, y, w, h, c, 5); m.pb(x + 2.4, y + 2.4, w - 4.8, h - 4.8, '#9FC7DD')
    frame(8, 9, 34, 24, 'gold'); m.pp([(11, 30), (20, 17), (26, 24), (31, 19), (39, 30)], '#6C7F8E'); m.pb(10.4, 25, 29, 5.6, 'greenl'); m.pc(34, 15, 2.2, 'yel')
    frame(46, 8, 20, 26, 'woodd'); m.pb(48.4, 10.4, 15.2, 21, '#5A4636'); m.pc(56, 18, 4, 'skin'); m.pc(56, 15, 4, 'brown', 2.4); m.pp([(50, 31), (52, 24), (60, 24), (62, 31)], 'redd')
    frame(70, 9, 19, 17, 'white'); m.pb(72.4, 18, 14.2, 5.6, 'water'); m.pp([(75, 18), (79, 12), (79, 18)], 'white'); m.pb(74, 18, 8, 1.8, 'brown')
    m.cyl(77, 38, 9, 'gold', 5, ry=8); m.pc(77, 38, 6.6, '#CFE3EA', 5.8); m.pl(73, 40, 79, 34, c='white'); m.box(12, 37, 22, 9, 'gold', 4); m.pb(14, 39, 18, 5, 'cream'); m.pl(16, 41.4, 29, 41.4, c='purple', t=2)
    m.box(42, 38, 9, 9, 'black', 5); m.pb(43.6, 39.6, 6, 6, 'white'); m.pc(46.5, 42.5, 1.6, 'red')


@flea('flea_instruments', 'guitar, accordion and drum on a blanket', 96, 52, 20)
def _(m):
    m.box(0, 0, 96, 52, '#3F5F58', 1.5); [m.pb(0, y, 96, 1.5, '#7FA096') for y in (4, 46)]
    m.cyl(14, 15, 9, '#C4803A', 6); m.cyl(26, 15, 7, '#C4803A', 6); m.box(16, 9.5, 8, 11, '#C4803A', 6, bevel=False); m.pc(25, 15, 2.8, 'black'); m.pb(11, 12, 1.6, 6, 'woodd'); m.box(31, 13.4, 26, 3.4, 'woodd', 7); m.box(56, 12, 8, 6, 'black', 7); m.pl(12, 15, 58, 15, c='cream')
    m.box(10, 31, 9, 17, 'redd', 12); [m.box(19 + i * 2.4, 32, 2.2, 15, ('black', 'red')[i % 2], 9 + (i % 2) * 2) for i in range(6)]; m.box(33.4, 31, 10, 17, 'redd', 12); [m.pb(34.6, 32.4 + i * 1.9, 4, 1.2, 'white') for i in range(8)]; [m.pc(12.5 + a * 3, 34 + b * 3.4, .7, 'white') for a in range(2) for b in range(4)]
    m.cyl(60, 36, 10, 'blue', 14); m.ring(60, 36, 9.4, 1, 'gold', 14); m.pc(60, 36, 8, 'white'); m.bar(54, 32, 68, 39, .9, 'woodl', 16); m.bar(56, 42, 68, 32, .9, 'woodl', 16)
    m.bar(74, 12, 88, 12, 1.4, 'gold', 6); m.cone(74, 12, 5, 'gold', 4, 4); m.pc(74, 12, 2.4, mix('gold', 'black', .5)); m.ring(83, 15, 3.6, 1, 'gold', 6)
    m.lump(83, 36, 7, 'wood', 1, 6, ry=5.4, rough=.05); m.box(80, 24, 3, 12, 'woodd', 7); m.pb(81.6, 32, .8, 8, 'cream'); m.bar(90, 25, 92, 46, .7, 'woodl', 3)


@flea('clothes_rail', 'clothes on a rail', 88, 30, 30)
def _(m):
    for x in (3, 85): m.box(x - 1.4, 1, 2.8, 28, 'steeld', 4)
    R = random.Random(4)
    for i in range(15):
        c = ('red', 'blue', 'white', 'greend', 'yel', 'dark', 'pink', 'teal', 'orange', 'blued', 'cream', 'purple', 'redd', 'steel', 'green')[i]; w = R.uniform(9, 12.5); x = 6 + i * 5.2
        m.box(x, 15 - w, 4.6, 2 * w, c, 24 + R.random() * 2, 6, r=2); m.pb(x + 1.8, 15 - w + 2, .9, 2 * w - 4, mix(c, 'black', .28)); m.pb(x + .8, 13.4, 3, 3.2, mix(c, 'white', .35))
    m.bar(2, 15, 86, 15, 1.3, 'steel', 31, b=29); [m.pc(8.3 + i * 5.2, 15, .7, 'black') for i in range(15)]


@flea('flea_boxes', 'cardboard boxes full of odds and ends', 60, 44, 25)
def _(m):
    card = '#B8905F'
    for x, y, w, h in ((1, 2, 28, 22), (32, 0, 26, 24), (8, 26, 30, 17)):
        m.poly([(x - 2, y - 2), (x + w + 2, y - 2), (x + w, y), (x, y)], mix(card, 'white', .2), 12); m.tray(x, y, w, h, card, 14, mix(card, 'black', .55), 3, 1.4)
    m.dome(9, 10, 5, 'teal', 5, 7); m.box(15, 5, 10, 6, 'red', 13); m.bar(6, 20, 24, 16, 1.2, 'steel', 12); m.dome(20, 17, 3.4, 'yel', 6, 6)
    m.cyl(40, 9, 6, 'white', 13); m.ring(40, 9, 4.6, .7, 'red', 13); m.box(47, 4, 8, 14, 'greend', 12); m.pb(48.4, 5.4, 5, 3, 'cream'); m.bar(36, 20, 54, 20, 1.4, 'woodl', 13)
    [m.box(11 + i * 4.2, 28.4, 3.4, 12, c, 13) for i, c in enumerate(('blue', 'cream', 'redd', 'greenl', 'black', 'orange'))]
    m.dome(48, 34, 6, '#C96A4A', 2, 12); m.bar(48, 34, 55, 40, 1.4, 'woodd', 6)


# ================================================================ into the game
if __name__ == '__main__':
    data = 'data/props.json'
    text = open(data).read(); known = json.loads(text); fresh = []
    for name, r in REG.items():
        r['im'].save(f'assets/props/{name}.png')
        if name in known: assert (known[name]['length'], known[name]['width']) == (r['w'], r['h']), name
        else: fresh.append((name, dict(sprite=f'props/{name}', length=r['w'], width=r['h'], mass=r['mass'], **({'anchor': r['anchor']} if r['anchor'] else {}))))
    if fresh:
        body = text.rstrip()[:-1].rstrip() + ',\n' + ',\n'.join(f'  {json.dumps(n)}: {{ ' + ', '.join(f'{json.dumps(a)}: {json.dumps(b)}' for a, b in v.items()) + ' }' for n, v in fresh) + '\n}\n'
        json.loads(body); open(data, 'w').write(body)
    print(len(REG), 'pictures,', len(fresh), 'new', relief.WIDE)
