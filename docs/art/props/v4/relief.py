"""Tiny relief renderer. Objects are built from solids with real heights (20 px = 1 m) and seen exactly from above.
Light comes from the top left; every solid shades, casts a shadow on lower solids and on the ground."""
import math, random, zlib
import numpy as np
from PIL import Image, ImageDraw

K = .36                      # shadow offset in px (x and y) per px of height
L = np.array([-.55, -.55, .63])
P = dict(
    wood='#A9713C', woodd='#7A4E28', woodl='#C99A62', grey='#8F979C', steel='#A7B0B5', steeld='#5B6268', dark='#383B41', black='#26272B', white='#EAE8E0', cream='#E3D5AE',
    red='#C03A30', redd='#8A2A26', orange='#DD7A2C', yel='#E6B432', green='#3F8046', greend='#2C5C36', greenl='#6FAA58', blue='#3568AA', blued='#264B7E', bluel='#6C9DD2', teal='#2F8C88',
    pink='#DE8FA8', purple='#7A5AA0', glass='#8FC4D6', water='#3E93B8', stone='#A8A59B', stoned='#7F7C74', stonel='#C6C3B8', soil='#6A4A32', sand='#DCC286', brick='#A5523C', brown='#6B4A33',
    straw='#D9B45A', skin='#D9A277', concrete='#B4B2A9', copper='#5FA08A', rust='#96573A', olive='#6B7146', gold='#D8A93A', asphalt='#4A4C50', leaf='#43803C', leafl='#6DA54A', leafd='#2D6236')
def rgb(c):
    c = P.get(c, c)
    return np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], float)
def mix(a, b, t): return '#%02X%02X%02X' % tuple(int(round(v)) for v in rgb(a) * (1 - t) + rgb(b) * t)


class M:
    def __init__(self, w, h, pad=0):
        self.w, self.h, self.pad = w, h, pad + 2; p = self.pad
        self.W, self.H = w + 2 * p, h + 2 * p
        self.yy, self.xx = np.mgrid[0:self.H, 0:self.W].astype(float); self.xx += .5 - p; self.yy += .5 - p
        self.z = np.full((self.H, self.W), -1.); self.c = np.zeros((self.H, self.W, 3)); self.f = np.ones((self.H, self.W)); self.cast = []; self.id = np.zeros((self.H, self.W), int); self.n = 0
        self.dec = np.zeros((self.H, self.W, 4))

    # -- core
    def add(self, mask, z, c, b=0, tex=None, bevel=True, shade=True, lum=0, slope=.62):
        z = np.broadcast_to(np.asarray(z, float), mask.shape).copy(); self.n += 1
        if not mask.any(): return
        f = np.ones(mask.shape)
        if shade and np.ptp(z[mask]) > 0:
            gy, gx = np.gradient(z); n = np.sqrt(gx ** 2 + gy ** 2 + 1); d = (-gx * L[0] - gy * L[1] + L[2]) / n / L[2]; f = np.clip(1 + (d - 1) * slope, .58, 1.42)
        if bevel:
            up = np.zeros_like(mask); up[1:] |= mask[1:] & ~mask[:-1]; up[:, 1:] |= mask[:, 1:] & ~mask[:, :-1]
            dn = np.zeros_like(mask); dn[:-1] |= mask[:-1] & ~mask[1:]; dn[:, :-1] |= mask[:, :-1] & ~mask[:, 1:]
            f = np.where(dn, f * .78, np.where(up, f * 1.22, f))
        col = np.broadcast_to(rgb(c), mask.shape + (3,)).copy()
        if tex: col, f = self.texture(tex, col, f)
        top = mask & (z >= self.z); self.z[top] = z[top]; self.c[top] = col[top]; self.f[top] = f[top] + lum; self.id[top] = self.n
        self.cast.append((mask, z, np.broadcast_to(np.asarray(b, float), mask.shape)))

    def hollow(self, mask):
        """Cuts a hole: what was solid there neither shows nor casts a shadow."""
        self.z[mask] = -1; self.cast = [(m & ~mask, z, b) for m, z, b in self.cast if (m & ~mask).any()]

    def texture(self, t, col, f):
        k, s = t[0], t[1]; x, y = self.xx, self.yy; R = np.random.default_rng(self.n + self.w)
        if k == 'v': f = np.where((np.floor(x) % s) == 0, f * .74, f)                 # lines from top to bottom
        elif k == 'h': f = np.where((np.floor(y) % s) == 0, f * .74, f)
        elif k == 'rib': f = f * np.where((np.floor(x) % s) < s / 2, 1.08, .86)
        elif k == 'ribh': f = f * np.where((np.floor(y) % s) < s / 2, 1.08, .86)
        elif k == 'grid': f = np.where(((np.floor(x) % s) == 0) | ((np.floor(y) % s) == 0), f * .72, f)
        elif k == 'brick': r = np.floor(y / 4); f = np.where((np.floor(y) % 4 == 0) | (np.floor(x + r * s / 2) % s == 0), f * .7, f * (1 + .1 * np.sin(np.floor((x + r * s / 2) / s) * 7 + r * 13)))
        elif k == 'tile': r = np.floor(y / s); f = np.where(np.floor(y) % s == 0, f * .72, np.where(np.floor(x + (r % 2) * s / 2) % s == 0, f * .84, f))
        elif k == 'noise': g = R.random((self.H // 2 + 1, self.W // 2 + 1)).repeat(2, 0).repeat(2, 1)[:self.H, :self.W]; f = f * np.where(g > .86, 1 + s, np.where(g < .14, 1 - s, 1))
        elif k == 'plank': f = np.where((np.floor(x) % s) == 0, f * .66, f * (1 + .09 * np.sin(np.floor(x / s) * 5.3)))
        elif k == 'plankh': f = np.where((np.floor(y) % s) == 0, f * .66, f * (1 + .09 * np.sin(np.floor(y / s) * 5.3)))
        elif k == 'stripe' or k == 'stripeh':
            q = (np.floor((x if k == 'stripe' else y) / s) % 2) == 1; col[q] = rgb(t[2])
        elif k == 'diag': q = (np.floor((x + y) / s) % 2) == 1; col[q] = rgb(t[2])
        elif k == 'check': q = ((np.floor(x / s) + np.floor(y / s)) % 2) == 1; col[q] = rgb(t[2])
        elif k == 'dots': q = R.random((self.H // 3 + 1, self.W // 3 + 1)).repeat(3, 0).repeat(3, 1)[:self.H, :self.W] < s; col[q] = rgb(t[2])
        elif k == 'camo':
            q = sum(np.sin(x * R.uniform(.1, .32) + y * R.uniform(-.32, .32) + R.uniform(0, 6)) for _ in range(4)); col[q > 1] = rgb(t[2]); col[q < -1.1] = rgb(t[3])
        return col, f

    # -- masks
    def mb(self, x, y, w, h, r=0):
        m = (self.xx > x) & (self.xx < x + w) & (self.yy > y) & (self.yy < y + h)
        if r:
            dx = np.maximum(np.maximum(x + r - self.xx, self.xx - (x + w - r)), 0); dy = np.maximum(np.maximum(y + r - self.yy, self.yy - (y + h - r)), 0); m &= dx ** 2 + dy ** 2 <= r * r
        return m
    def mc(self, cx, cy, r, ry=None): return ((self.xx - cx) / r) ** 2 + ((self.yy - cy) / (ry or r)) ** 2 <= 1
    def mp(self, pts):
        p = self.pad; im = Image.new('1', (self.W, self.H)); ImageDraw.Draw(im).polygon([(x + p, y + p) for x, y in pts], fill=1); return np.array(im)

    # -- solids: c colour, z top, b bottom, t texture
    def box(self, x, y, w, h, c, z=10, b=0, t=None, r=0, **k): self.add(self.mb(x, y, w, h, r), z, c, b, t, **k)
    def tray(self, x, y, w, h, c, z, floor, zf, k=3, b=0, t=None):
        """Open box: a floor at zf and four walls up to z."""
        self.box(x, y, w, h, floor, zf, b, t, bevel=False)
        for q in ((x, y, w, k), (x, y + h - k, w, k), (x, y, k, h), (x + w - k, y, k, h)): self.box(*q, c, z, b)
    def cyl(self, cx, cy, r, c, z=10, b=0, t=None, ry=None, **k): self.add(self.mc(cx, cy, r, ry), z, c, b, t, **k)
    def poly(self, pts, c, z=10, b=0, t=None, **k): self.add(self.mp(pts), z, c, b, t, **k)
    def dome(self, cx, cy, r, c, z=0, h=None, b=0, t=None, ry=None, **k):
        h = r if h is None else h; q = 1 - ((self.xx - cx) / r) ** 2 - ((self.yy - cy) / (ry or r)) ** 2; self.add(q >= 0, z + h * np.sqrt(np.maximum(q, 0)), c, b, t, bevel=False, **k)
    def cone(self, cx, cy, r, c, z=0, h=10, b=0, t=None, **k): d = np.hypot(self.xx - cx, self.yy - cy); self.add(d <= r, z + h * (1 - d / r), c, b, t, **k)
    def gable(self, x, y, w, h, c, z=40, rise=14, b=0, t=None, d='x', **k):
        q = np.abs(self.yy - (y + h / 2)) / (h / 2) if d == 'x' else np.abs(self.xx - (x + w / 2)) / (w / 2); self.add(self.mb(x, y, w, h), z + rise * (1 - q), c, b, t, **k)
    def hip(self, x, y, w, h, c, z=40, rise=14, b=0, t=None, **k):
        q = np.minimum(np.minimum(self.xx - x, x + w - self.xx), np.minimum(self.yy - y, y + h - self.yy)) / (min(w, h) / 2); self.add(self.mb(x, y, w, h), z + rise * q, c, b, t, **k)
    def ramp(self, x, y, w, h, c, z0, z1, d='x', b=0, t=None, **k):
        q = (self.xx - x) / w if d == 'x' else (self.yy - y) / h; self.add(self.mb(x, y, w, h), z0 + (z1 - z0) * q, c, b, t, **{**dict(slope=.34), **k})
    def bar(self, x0, y0, x1, y1, r, c, z=10, z1=None, b=None, t=None, **k):
        """Round bar between two points; z and z1 are the heights of its axis at the ends."""
        z1 = z if z1 is None else z1; dx, dy = x1 - x0, y1 - y0; q = np.clip(((self.xx - x0) * dx + (self.yy - y0) * dy) / max(dx * dx + dy * dy, 1e-6), 0, 1)
        d = np.hypot(self.xx - x0 - q * dx, self.yy - y0 - q * dy); a = z + (z1 - z) * q; self.add(d <= r, a + np.sqrt(np.maximum(r * r - d * d, 0)), c, a - r if b is None else b, t, bevel=False, **k)
    def ring(self, cx, cy, r, th, c, z=4, b=0, t=None, **k): d = np.abs(np.hypot(self.xx - cx, self.yy - cy) - r); self.add(d <= th, z + np.sqrt(np.maximum(th * th - d * d, 0)), c, b, t, bevel=False, **k)
    def tube(self, x, y, w, h, c, z=0, d='x', b=0, t=None, rise=None, **k):
        """Lying cylinder that fills the box."""
        r = (h if d == 'x' else w) / 2; q = (self.yy - y - r if d == 'x' else self.xx - x - r) / r; self.add(self.mb(x, y, w, h), z + (r if rise is None else rise) * np.sqrt(np.maximum(1 - q * q, 0)), c, b, t, bevel=False, **k)
    def lump(self, cx, cy, r, c, z=0, h=None, n=9, rough=.12, b=0, t=None, ry=None, seed=0, **k):
        """Uneven dome: rocks, heaps, crowns."""
        R = random.Random(seed * 77 + self.n * 13 + self.w); a = np.arctan2(self.yy - cy, self.xx - cx); e = 1 - rough + sum(rough / 2.2 * math.cos(0) * np.cos(a * q + R.random() * 6.28) * R.uniform(.5, 1) for q in (2, 3, 5, n))
        d = np.hypot(self.xx - cx, (self.yy - cy) * (r / (ry or r))) / (r * e); self.add(d <= 1, z + (r if h is None else h) * np.sqrt(np.maximum(1 - d * d, 0)), c, b, t, bevel=False, **k)
    def crown(self, cx, cy, r, cols, z=30, h=None, n=None, seed=1, dots=None, b=None, ry=None):
        """Leaf crown made of many small leaf balls."""
        R = random.Random(seed * 31 + int(r)); h = r * .8 if h is None else h; b = z * .6 if b is None else b; n = n or int(r * 2.1) + 10
        self.lump(cx, cy, r * .86, cols[0], z, h * .7, 8, .1, b, seed=seed, ry=ry and ry * .86)
        for i in range(n):
            q = math.sqrt((i + .5) / n); a = i * 2.39996 + R.uniform(-.3, .3); d = q * r * .8; s = r * R.uniform(.12, .2) + 1.6; x, y = cx + d * math.cos(a), cy + d * math.sin(a) * ((ry or r) / r)
            self.dome(x, y, s, cols[1 + (R.random() < .35)] if len(cols) > 2 else cols[-1], z + h * .85 * math.sqrt(max(0, 1 - q * q * .9)), s * .8, b)
            if dots and R.random() < .75: self.pc(x + R.uniform(-s / 2, s / 2), y + R.uniform(-s / 2, s / 2), 1.5, dots)

    # -- paint on whatever is on top, no height
    def paint(self, m, c, f=None):
        m = m & (self.z > -1); self.c[m] = rgb(c)
        if f is not None: self.f[m] = f
    def pb(self, x, y, w, h, c, r=0, f=None): self.paint(self.mb(x, y, w, h, r), c, f)
    def pc(self, cx, cy, r, c, ry=None, f=None): self.paint(self.mc(cx, cy, r, ry), c, f)
    def pp(self, pts, c, f=None): self.paint(self.mp(pts), c, f)
    def pl(self, *p, c='black', t=1):
        q = self.pad; im = Image.new('1', (self.W, self.H)); ImageDraw.Draw(im).line([v + q for v in p], fill=1, width=t); self.paint(np.array(im), c)
    # -- see-through marks on the ground
    def ground(self, m, c, a=200): self.dec[m] = [*rgb(c), a]

    def render(self, shadow=True, outline=True):
        z, D = self.z, 26; sh = np.zeros(z.shape, bool); gs = np.zeros(z.shape, bool); full = z > -1; zz = np.where(full, z, 0)
        top = max((float(q[1][q[0]].max()) for q in self.cast), default=0)
        for mask, zt, zb in self.cast:
            for d in range(1, min(D, int(top * K) + 1) + 1):
                s = lambda a, fill: np.pad(a, ((d, 0), (d, 0)), constant_values=fill)[:self.H, :self.W]
                mm, t, bb = s(mask, False), s(zt, 0), s(zb, 0); lev = zz + d / K; hit = mm & (lev <= t + .01) & (lev >= bb - 1.4)
                sh |= hit & full & (t > zz + 1.2); gs |= hit & ~full
        f = np.where(sh, self.f * .66, self.f); f = np.round(f / .09) * .09; f = np.clip(f, .3, 1.6)
        col = np.where(f[..., None] <= 1, self.c * f[..., None], self.c + (255 - self.c) * (f[..., None] - 1) * .75)
        dark = np.clip(1 - f, 0, 1)[..., None]; col = col * (1 - .16 * dark) + np.array([30, 26, 60]) * .16 * dark   # shade slightly blue
        out = np.zeros(z.shape + (4,)); out[self.dec[..., 3] > 0] = self.dec[self.dec[..., 3] > 0]
        if shadow: g = gs & (out[..., 3] == 0); out[g] = [16, 16, 24, 92]; g2 = gs & (self.dec[..., 3] > 0); out[g2, :3] *= .7
        out[full, :3] = col[full]; out[full, 3] = 255
        if outline:
            e = np.zeros(z.shape, bool); Z = np.where(full, z, -1)
            for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
                q = np.roll(Z, d, ax); e |= full & (q <= -1); e |= full & (q - z > 7)      # silhouette, and the foot of high steps
            sil = full & np.any([np.roll(Z, d, ax) <= -1 for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1))], 0)
            out[e & ~sil, :3] *= .62; out[sil, :3] = out[sil, :3] * .3 + np.array([24, 20, 26]) * .5
        return Image.fromarray(np.clip(out, 0, 255).round().astype('uint8'))


G = ('leafd', 'leaf', 'leafl')
REG, DOUBLE, FN, WIDE = {}, [], {}, []
def prop(sheet, name, w, h, text='', pad=0, kind='fixed', mass=0, anchor=0, **ropt):
    """Registers a sprite. The body is w x h; pad leaves room for the shadow on every side, so that the centre stays the centre."""
    def deco(f):
        if name in REG: DOUBLE.append(name); return f        # already there, never counted twice
        FN[name] = (sheet, w, h, pad, kind, mass, anchor, ropt, f)
        assert name not in REG, name
        for more in range(0, 21, 4):        # a wider rim whenever something, mostly the shadow, reaches the edge
            random.seed(zlib.crc32(name.encode())); m = M(w, h, pad + more); f(m); im = m.render(**{**dict(shadow=kind == 'fixed'), **ropt})
            a = np.array(im)[..., 3] > 0
            if not (a[0].any() or a[-1].any() or a[:, 0].any() or a[:, -1].any()): break
        else: WIDE.append(name)
        if name.startswith('field_'): im = im.crop((m.pad, m.pad, m.pad + w, m.pad + h))      # fields join edge to edge
        REG[name] = dict(im=im, sheet=sheet, text=text or name.replace('_', ' '), w=w, h=h, kind=kind, mass=mass, anchor=anchor); return f
    return deco


def variant(base, name, text, sheet=None, **colours):
    """The same object with other colours: palette name = new colour."""
    sh, w, h, pad, kind, mass, anchor, ropt, f = FN[base]; new = {k: P.get(v, v) for k, v in colours.items()}; old = {k: P[k] for k in new}; P.update(new)
    try: prop(sheet or sh, name, w, h, text, pad=pad, kind=kind, mass=mass, anchor=anchor, **ropt)(f)
    finally: P.update(old)
