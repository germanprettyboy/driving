"""Builds the missing cars from parts of the fourteen finished ones."""
import re, colorsys, random, zlib, sys
import numpy as np
from PIL import Image, ImageDraw
D = str(__import__('pathlib').Path(__file__).resolve().parents[3]) + '/'
IDS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20, 31, 38, 61]
RGB = {n: np.array(Image.open(D + f'assets/cars/car_{n:03d}.png').convert('RGBA')).astype(int) for n in IDS}
FRONT = {2: 24, 3: 23, 4: 28, 5: 21, 6: 22, 7: 21, 8: 22, 9: 23, 10: 24, 11: 23, 20: 28, 31: 24, 38: 21, 61: 26}
CABIN = {11: (23, 69), 20: (28, 81), 31: (24, 56), 38: (21, 56), 61: (26, 76), 10: (24, 58), 7: (21, 52), 2: (24, 59)}
REAR = {2: 60, 3: 53, 4: 70, 5: 49, 6: 50, 7: 53, 8: 53, 9: 60, 10: 60, 11: 69, 20: 81, 31: 56, 38: 56, 61: 76}
ROOF = {11: (38, 55, 9, 29), 20: (41, 67, 11, 29), 31: (38, 55, 11, 29), 38: (38, 55, 12, 28), 61: (38, 75, 10, 28)}
HUE = {2: 208, 3: 43, 6: 178, 7: 18, 9: 325, 10: 138, 20: 130, 31: 178, 38: 178, 61: 330}
# outline, shadow, base, light
PAINT = {'signal red': ('#4A1612', '#8E251F', '#C4302B', '#EE6A50'), 'burnt orange': ('#5A2410', '#A8481C', '#DE6A22', '#F7A050'), 'sun yellow': ('#7A5210', '#C08A1C', '#F0C22C', '#FCE67C'), 'racing green': ('#10301F', '#1B4A30', '#2A6E46', '#58A372'),
         'teal': ('#0E3A44', '#17606C', '#1F8C98', '#64C2C6'), 'deep blue': ('#141F46', '#1F3A78', '#2C5CA8', '#649AD8'), 'plum': ('#321640', '#552A68', '#7C4090', '#AE78BE'), 'off white': ('#4A443E', '#B0A698', '#E6E1D6', '#FBF9F2'), 'silver': ('#363C46', '#727A86', '#A6ACB6', '#D4D9DE'), 'graphite': ('#14151A', '#272A32', '#40444E', '#6A707C')}
hx = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)])
lum = lambda a: (a[..., :3] * (.3, .59, .11)).sum(-1)

# the Falter's stripe goes, its neighbours close the gap
_a = RGB[9]; _w = _a.shape[1]; _l = _w // 2 - 3
for _y in range(_a.shape[0]):
    if not (FRONT[9] <= _y < 58):
        for _x in range(_l, _w - _l):
            if _a[_y, _x, 3]: _a[_y, _x] = _a[_y, _l - 1] if _y < 3 or _y > _a.shape[0] - 4 else (135, 54, 97, 255)
def paint_mask(n):
    a = RGB[n]; m = np.zeros(a.shape[:2], bool); q = np.zeros(a.shape[:2])
    for y in range(a.shape[0]):
        for x in range(a.shape[1]):
            r, g, b, al = a[y, x]
            if al == 0: continue
            h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255); h *= 360
            if n in HUE:
                d = abs((h - HUE[n] + 180) % 360 - 180); lim = 24 if n not in (6, 31, 38) else 13
                m[y, x] = d < lim and s > .3 and v > (.2 if n not in (6, 31, 38) else .3)
                if n in (6, 31, 38): m[y, x] = ((170 < h < 194 and s > .48 and v > .18) or (160 < h < 196 and s > .18 and v > .5)) and not (v < .3 and FRONT[n] < y < 56 and 6 < x < a.shape[1] - 7)
            elif n == 5: m[y, x] = s < .35 and .16 < v and not (h < 60 and s > .2)
            elif n == 8: m[y, x] = (s < .3 and v > .36) or (s < .45 and .2 < v <= .5 and (y < 20 or y > 52))
            else: m[y, x] = v > .5 and s < .24
    if n in (7, 2, 3, 9, 10): m[FRONT[n] + 14:REAR[n] - 3, 7:-7] = False
    # the cabin glass of white cars reflects greys: only keep what is not enclosed by the windscreen
    if n in (11, 4, 8, 5):
        f = FRONT[n]; m[f:f + 14, 9:-9] &= lum(a[f:f + 14, 9:-9]) > (170 if n != 5 else 999)
    return m
MASK = {n: paint_mask(n) for n in IDS}

def tones(n):
    """Position of every paint pixel between outline (0), shadow (1), base (2) and light (3)."""
    l = lum(RGB[n]); m = MASK[n]; v = l[m]; hist, e = np.histogram(v, 24); mid = e[hist.argmax()] + 3; lo, hi = np.percentile(v, 2), max(np.percentile(v, 99), mid + 18)
    return np.where(l < mid, np.clip((l - lo) / max(mid - lo, 1), 0, 1) * 1.6 + .4, 2 + np.clip((l - mid) / (hi - mid), 0, 1))
TONE = {n: tones(n) for n in IDS}

def paint(t, name):
    p = np.array([hx(c) for c in PAINT[name]]); steps = np.array([p[0], (p[0] + p[1]) / 2, p[1], (p[1] + p[2]) / 2, p[2], (p[2] + p[3]) / 2, p[3]])
    return steps[np.clip(np.round(t * 2).astype(int), 0, 6)]

def fit(a, n, axis):
    """Removes or doubles the lines that differ least from their neighbour, in pairs for columns so that a car stays symmetrical."""
    a = a if axis == 0 else a.swapaxes(0, 1)
    while a.shape[0] != n:
        d = np.abs(np.diff(a[..., :5].astype(float), axis=0)).sum((1, 2)); d[:4] += 1e6; d[-4:] += 1e6
        if axis == 1: d = d + d[::-1]
        pair = axis == 1 and abs(a.shape[0] - n) >= 2; last = a.shape[0] - 1
        if axis == 1 and not pair: i = [last // 2]
        else: k = int(np.argmin(d if axis == 0 else d[:len(d) // 2])); i = [k] if axis == 0 else [k, last - k]
        if a.shape[0] > n: a = np.delete(a, i, 0)
        else: a = np.insert(a, i, a[i], 0)
        if axis == 0:   # do not always stretch the same line
            pass
    return a if axis == 0 else a.swapaxes(0, 1)

def part(n, y0, y1): return np.dstack([RGB[n], MASK[n] * 1, np.round(TONE[n] * 100).astype(int)])[y0:y1]

def build(no, w, h, text, f, c, r):
    L = text; W = w + (w % 2); pw = lambda q: fit(q, W, 1)
    fr, ca, re_ = pw(part(f, 0, FRONT[f])), pw(part(c, *CABIN[c])), pw(part(r, REAR[r], RGB[r].shape[0]))
    total = len(fr) + len(ca) + len(re_); d = h - total; share = np.array([len(fr), len(ca) * .55, len(re_)], float); share /= share.sum(); add = np.round(share * d).astype(int); add[0] += d - add.sum()
    roof = ROOF.get(c); y0c = CABIN[c][0]
    fr = fit(fr, len(fr) + add[0], 0); old = len(ca); ca = fit(ca, len(ca) + add[1], 0); re_ = fit(re_, len(re_) + add[2], 0)
    a = np.vstack([fr, ca, re_]); H = len(a); F, K = len(fr), len(fr) + len(ca)
    colour = next(k for k in PAINT if k + ' paint' in L); m = a[..., 4] == 1; t = a[..., 5] / 100; out = a[..., :4].copy(); out[m, :3] = paint(t, colour)[m]
    P = [hx(q) for q in PAINT[colour]]; dark, glass = hx('#1E2027'), hx('#22303E'); x0, x1 = 0, W; mid = W // 2
    def sym(y, x, col, only=None):
        for X in (x, W - 1 - x):
            if 0 <= y < H and 0 <= X < W and out[y, X, 3] and (only is None or only[y, X]): out[y, X, :3] = col
    if roof:
        k = len(ca) / old; ry0, ry1 = F + round((roof[0] - y0c) * k), F + round((roof[1] - y0c) * k); s = W / RGB[c].shape[1]; rx = round(roof[2] * s)
        top = np.zeros(out.shape[:2], bool); top[ry0:ry1, rx:W - rx] = True; top &= out[..., 3] > 0
        own = c in (31, 38); old_roof = top & (m if not own else (lum(out) < 130))
        if own and 'black roof' not in L: out[old_roof, :3] = P[2]; out[ry0:ry1, rx][old_roof[ry0:ry1, rx], :3] = P[3]; out[ry0:ry1, W - 1 - rx, :3] = P[1]
        ref = lum(out)
        if 'black roof' in L: out[old_roof, :3] = np.where((ref[old_roof] > lum(P[2]) + 6)[:, None], hx('#4A4D56'), np.where((ref[old_roof] < lum(P[2]) - 12)[:, None], hx('#1C1D22'), hx('#2C2E35'))) if not own else out[old_roof, :3]
        if 'two-tone roof' in L:
            alt = {'off white': 'deep blue', 'silver': 'graphite', 'graphite': 'silver', 'sun yellow': 'graphite', 'burnt orange': 'off white', 'racing green': 'off white', 'deep blue': 'off white', 'signal red': 'off white', 'plum': 'silver', 'teal': 'off white'}[colour]; Q = [hx(q) for q in PAINT[alt]]
            out[old_roof, :3] = np.where((ref[old_roof] > lum(P[2]) + 6)[:, None], Q[3], np.where((ref[old_roof] < lum(P[2]) - 12)[:, None], Q[1], Q[2]))
        if c == 61 and 'centre ridge' not in L: out[ry0 + 1:ry1, mid - 1:mid + 1, :3] = out[ry0 + 1:ry1, mid - 4:mid - 3, :3]
        if 'centre ridge' in L and c != 61: out[ry0 + 1:ry1 - 1, mid - 1, :3] = out[(ry0 + ry1) // 2, mid - 4, :3] * .72; out[ry0 + 1:ry1 - 1, mid, :3] = np.minimum(255, out[(ry0 + ry1) // 2, mid - 4, :3] * 1.22 + 8)
        if 'roof rails' in L:
            for y in range(ry0 + 2, ry1 - 1): sym(y, rx + 1, hx('#B8BEC6')); sym(y, rx + 2, hx('#30333A'))
        if 'roof spoiler' in L:
            for x in range(rx, mid): sym(ry1 - 1, x, P[3]); sym(ry1, x, P[0]); sym(ry1 + 1, x, dark)
        if 'louvres' in L and c in (11, 20):
            for i, y in enumerate(range(ry1 + 3, K - 2)):
                for x in range(rx + 1, mid):
                    if lum(out[y, x]) < 110 and not m[y, x]: sym(y, x, hx('#4C525C') if i % 3 == 0 else hx('#15171C'))
    else: ry0, ry1, rx = F + 14, K, 8
    mm = m & (out[..., 3] > 0)
    if 'racing stripe' in L:
        st = hx('#EFE6CC') if colour not in ('off white', 'silver', 'sun yellow') else hx('#2A3E72') if colour != 'sun yellow' else hx('#24262C')
        for y in range(1, H - 1):
            if not roof and F <= y < K: continue
            for x in (mid - 3, mid - 2, mid - 1):
                q = t[y, x]
                sym(y, x, st * (.72 if q < 1.3 else 1), mm)
        if roof and c in (31, 38) or 'black roof' in L or 'two-tone' in L:
            for y in range(ry0 + 1, ry1 - 1):
                for x in (mid - 3, mid - 2, mid - 1): sym(y, x, st)
    if 'bonnet vents' in L:
        y = round(F * .52)
        for x in (mid - 8, mid - 7, mid - 6, mid - 5): sym(y, x, P[0], mm); sym(y + 1, x, dark, mm)
        for x in (mid - 8, mid - 7, mid - 6, mid - 5): sym(y + 2, x, P[3], mm)
    if 'side intakes' in L:
        y = ry1 - 2 if c != 20 else ry1 - 6
        for i in range(7):
            for x in range(3, 4 + (6 - i) // 3): sym(y + i, x, dark)
        for i in range(8): sym(y + i, 5 + (0 if i > 3 else 1), P[3], mm)
    lights = [(y, x) for y in range(0, F) for x in range(1, mid) if not m[y, x] and out[y, x, 3] and lum(out[y, x]) > 125]
    if lights and ('round headlights' in L or 'slit headlights' in L):
        ys = [y for y, _ in lights]; xs = [x for _, x in lights]; cy, cx = round(np.mean(ys)), round(np.mean(xs))
        for y, x in lights: sym(y, x, P[2] if t[y, x] >= 0 else P[2])
        for y in range(cy - 3, cy + 4):
            for x in range(cx - 4, cx + 5):
                if 'round' in L.split('headlights')[0][-7:]:
                    d = np.hypot(y - cy, x - cx); inside = x < mid - 2 and x > 2
                    if inside and d < 2.9: sym(y, x, hx('#FFF8D8') if d < 1.3 else hx('#D8C894') if d < 2.2 else P[0])
                elif x < mid - 3 and x > 2:
                    if y == cy and abs(x - cx) < 4: sym(y, x, hx('#FFFBE4'))
                    elif y in (cy - 1, cy + 1) and abs(x - cx) < 5: sym(y, x, P[0])
    if 'flared wheel arches' in L:
        for cy in (round(H * .22), round(H * .79)):
            for y in range(cy - 6, cy + 7):
                xs = [x for x in range(mid) if out[y, x, 3] and m[y, x]]
                if not xs: continue
                e = xs[0]; sym(y, e + 1, P[3] if abs(y - cy) < 5 else P[1]); sym(y, e + 3, P[1], mm)
    if 'twin-intake nose' in L:
        for x in range(mid - 8, mid - 2): sym(2, x, dark); sym(3, x, hx('#3A3E48')); sym(4, x, P[3], mm)
    if 'ducktail' in L:
        y = H - 9
        for x in range(6, mid): sym(y, x, P[3], mm); sym(y + 1, x, P[1], mm); sym(y + 2, x, P[0], mm)
    pad_rows = 0
    if 'large rear wing' in L:
        y = H - 8; wing = P if colour == 'graphite' or 'black' not in L else [dark, dark, hx('#32353D'), hx('#5A5F6A')]
        for x in range(2, mid):
            for dy, col in ((0, wing[3]), (1, wing[2]), (2, wing[2]), (3, wing[1]), (4, wing[0]), (-1, wing[0])): sym(y + dy, x, col)
            sym(y + 5, x, np.array(out[min(y + 5, H - 1), x, :3]) * .7)
        for dy in range(-2, 5): sym(y + dy, 2, wing[0]); sym(y + dy, 3, wing[3] if dy < 3 else wing[1])
    if 'quad exhaust' in L:
        y = H - 1; xs = [x for x in range(mid - 11, mid - 4)]
        for x in (mid - 11, mid - 10, mid - 8, mid - 7):
            out[y, [x, W - 1 - x], :] = [*hx('#B4BAC2'), 255]; sym(y - 1, x, hx('#2A2C32'))
    if 'chrome' in L:
        for y in (1, H - 3):
            for x in range(8, mid):
                if out[y, x, 3]: sym(y, x, hx('#C8CED6') if x % 5 else hx('#F4F7FA'))
    # narrowing a tail can eat its lamps: let small ones grow towards the middle again
    lamp = lambda y, x: out[y, x, 3] and out[y, x, 0] > 100 and out[y, x, 1] < out[y, x, 0] * .42 and out[y, x, 1] <= out[y, x, 2] < out[y, x, 0] * .45
    if colour not in ('signal red',):
        spots = [(y, x) for y in range(H - round(H * .13), H) for x in range(mid) if lamp(y, x)]
        right = sum(bool(lamp(y, x)) for y in range(H - round(H * .13), H) for x in range(mid, W))
        if spots and min(len(spots), right) < 6:
            ys = sorted({y for y, _ in spots}); xs = [x for _, x in spots]
            for y in ys[-2:] if len(ys) > 1 else [ys[0], ys[0] + 1]:
                for x in range(min(xs), max(max(xs), min(xs) + 3) + 1): sym(y, x, hx('#C8283C') if y == ys[0] else hx('#96182C'))
    # tailpipes of a wide tail stand too close together on a narrow one
    if no == 93:
        for y in range(H - 4, H):
            if 0 < (out[y, :, 3] > 0).sum() < 14:
                row = out[y].copy(); out[y] = 0; out[y, :mid - 2] = row[2:mid]; out[y, mid + 2:] = row[mid:-2]
    if W != w: out = np.delete(out, W // 2, 1)
    return np.clip(out, 0, 255).astype('uint8')

SETS = {   # fronts, cabins and rears that suit a class
    'roadster': ((8,), (7,), (8,)), 'compact two-door coupe': ((3, 6, 11, 7, 10, 2, 31, 9), (11,), (11, 7, 8, 9, 5, 2)), 'long-bonnet': ((4, 10, 20, 9, 8, 2), (11, 20), (4, 10, 20, 9, 8)), 'supercar': ((31, 38, 6, 3, 10), (31, 38), (31, 6, 3, 38)),
    'hypercar': ((38, 31, 10, 6), (38, 31), (38, 3, 31, 6)), 'muscle': ((20, 2, 11, 61, 4), (11, 20), (20, 2, 11, 7)), 'hatchback': ((61, 7, 5, 11, 3, 8), (61,), (61,)), 'saloon': ((20, 11, 2, 4, 61, 10), (20,), (20, 11, 2, 7)),
    'motorsport': ((3, 11, 38, 7, 31, 6), (11, 31, 38, 61), (11, 31, 3, 7)), 'vintage': ((10, 8, 6, 4, 9), (11,), (10, 4, 8, 9))}
NOSE = {'pointed': (3, 6, 10, 38, 9), 'blunt': (2, 20, 61, 5, 7), 'rounded': (4, 8, 9, 31, 10), 'twin-intake': (4, 11, 20, 31)}

def cars():
    seen = {}
    for no, name, w, h, text in re.findall(r'\| `car_(\d+)\.png` \| ([^|]+) \| (\d+) x (\d+) \| ([^|]+) \|', open(D + 'docs/art/PIXEL_ART_HANDOFF.md').read()):
        no = int(no)
        if no in IDS: continue
        kind = next(k for k in SETS if k in text); fs, cs, rs = SETS[kind]; nose = next(v for k, v in NOSE.items() if k in text); R = random.Random(no * 7)
        ff = [q for q in fs if q in nose] or list(fs); best = min(((seen.get((kind, f, c, r), 0) * 9 + seen.get((kind, f), 0) * 2 + seen.get((kind, 'r', r), 0) * 2 + seen.get((kind, 'c', c), 0) + (3 if c in (31, 38, 11, 20) and r in (61,) and c != 61 else 0) + (4 if c == 61 and r != 61 else 0) + (4 if c in (31, 38) and r not in (31, 38, 3, 6) else 0) + (4 if c in (11, 20) and r in (31, 38, 3, 6) else 0) + R.random(), f, c, r) for f in ff for c in cs for r in rs))
        _, f, c, r = best
        if no == 90: f, c, r = 3, 31, 31   # would look like car 35 otherwise
        if kind == 'motorsport' and c == 61: r = 61
        for k in ((kind, f, c, r), (kind, f), (kind, 'r', r), (kind, 'c', c)): seen[k] = seen.get(k, 0) + 1
        yield no, name.strip(), int(w), int(h), text, (f, c, r)
if __name__ == '__main__':
    import os; os.makedirs('out', exist_ok=True); k = 4; A = []
    for no, name, w, h, text, p in cars():
        a = build(no, w, h, text, *p); assert a.shape[:2] == (h, w), (no, a.shape, h, w); im = Image.fromarray(a, 'RGBA'); im.save(f'out/car_{no:03d}.png'); A.append((no, name, im, p))
    for pg in range(0, len(A), 30):
        o = Image.new('RGB', (1900, 1330), '#3E4044'); d = ImageDraw.Draw(o)
        for i, (no, name, im, p) in enumerate(A[pg:pg + 30]): x, y = i % 10 * 190 + 8, i // 10 * 442 + 16; q = im.resize((im.width * k, im.height * k), 0); o.paste(q, (x, y), q); d.text((x, y - 14), f'{no} {name} {p}', fill='white')
        o.save(f'sheet{pg // 30}.png')
    t = Image.new('RGB', (14 * 130, 300), '#3E4044')
    for i, n in enumerate(IDS): a = RGB[n].copy(); a[MASK[n], :3] = (255, 0, 255); q = Image.fromarray(a.astype('uint8'), 'RGBA'); q = q.resize((q.width * 3, q.height * 3), 0); t.paste(q, (i * 130, 5), q)
    t.save('masks.png')
