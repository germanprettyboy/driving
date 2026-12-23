"""Writes the add-on package v4/: pictures, data, list, picture overviews, sources, installer."""
import json, os, pickle, shutil, alls, relief
from drops import DROP
from PIL import Image, ImageDraw
A = {}
for m in ('s6', 's7', 's8'): A.update({n: r for n, r in pickle.load(open(m + '.pkl', 'rb')).items() if n not in DROP})
assert not set(A) & set(relief.REG)
shutil.rmtree('v4', ignore_errors=True); os.makedirs('v4/png'); data, info = {}, {}
for n, r in A.items():
    r['im'].save(f'v4/png/{n}.png'); s = f'props/{n}'; k = r['kind']; info[n] = dict(group=r['sheet'], text=r['text'], kind=k, size=[r['w'], r['h']])
    if k == 'tree': data[n] = dict(sprite='props/trunk', length=12, width=12, mass=2000, fixed=True, canopy=s)
    elif k == 'flat': data[n] = dict(sprite=s, length=r['w'], width=r['h'], mass=1, flat=True)
    elif k in ('fixed', 'water'): data[n] = dict(sprite=s, length=r['w'], width=r['h'], mass=20000, fixed=True)
    else:
        data[n] = dict(sprite=s, length=r['w'], width=r['h'], mass=r['mass'])
        if r['anchor']: data[n]['anchor'] = r['anchor']
json.dump(data, open('v4/props_new.json', 'w'), indent=1); json.dump(info, open('v4/info.json', 'w'), indent=1)
for f in ('relief', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 'alls', 'store', 'pages2', 'dup', 'drops', 'export2'): shutil.copy(f + '.py', 'v4/')
shutil.copy('install4.py', 'v4/install.py')
BG = {'harbour': '#3E7E9C', 'water': '#3E7E9C', 'ground': '#6A6C70', 'beach': '#D3B87C', 'street': '#8E8B82', 'market': '#8E8B82', 'roofkit': '#8D8B86', 'winter': '#A9B8BF', 'industry': '#77777A', 'site': '#7C7466'}
G = {}
for n, i in info.items(): G.setdefault(i['group'], []).append(n)
W = 2400; parts = []
for g, ns in G.items():
    im = Image.new('RGB', (W, 9000), BG.get(g, '#5F7A4A')); x, y, h = 8, 22, 0; ImageDraw.Draw(im).text((8, 5), f'{g}  {len(ns)}', fill='black')
    for n in sorted(ns, key=lambda n: (-A[n]['im'].height, n)):
        q = A[n]['im']
        if x + q.width > W - 6: x = 8; y += h + 4; h = 0
        im.paste(q, (x, y), q); x += q.width + 4; h = max(h, q.height)
    parts.append(im.crop((0, 0, W, y + h + 8)))
o = Image.new('RGB', (W, sum(p.height for p in parts))); y = 0
for p in parts: o.paste(p, (0, y)); y += p.height
o.save('v4/overview.png'); print(len(info), o.size, {k: sum(i['kind'] == k for i in info.values()) for k in ('fixed', 'loose', 'flat', 'tree', 'water')})
