import json, os, shutil
import alls; from relief import REG
from PIL import Image
shutil.rmtree('v3', ignore_errors=True); os.makedirs('v3/png'); data, info = {}, {}
for n, r in REG.items():
    r['im'].save(f'v3/png/{n}.png'); s = f'props/{n}'; k = r['kind']
    info[n] = dict(group=r['sheet'], text=r['text'], kind=k, size=[r['w'], r['h']])
    if k == 'tree': data[n] = dict(sprite='props/trunk', length=12, width=12, mass=2000, fixed=True, canopy=s)
    elif k == 'flat': data[n] = dict(sprite=s, length=r['w'], width=r['h'], mass=1, flat=True)
    elif k in ('fixed', 'water'): data[n] = dict(sprite=s, length=r['w'], width=r['h'], mass=20000, fixed=True)
    else:
        data[n] = dict(sprite=s, length=r['w'], width=r['h'], mass=r['mass'])
        if r['anchor']: data[n]['anchor'] = r['anchor']
json.dump(data, open('v3/props_new.json', 'w'), indent=1); json.dump(info, open('v3/info.json', 'w'), indent=1)
for f in ('relief.py', 's1.py', 's2.py', 's3.py', 's4.py', 's5.py', 'alls.py', 'view.py', 'export.py'): shutil.copy(f, 'v3/' + f)
# overview by group, on ground colour
G = {}
for n, i in info.items(): G.setdefault(i['group'], []).append(n)
W = 1600; parts = []
from PIL import ImageDraw
for g, ns in G.items():
    im = Image.new('RGB', (W, 4000), {'harbour': '#3E7E9C', 'ground': '#55575B', 'beach': '#D3B87C', 'street': '#8E8B82', 'market': '#8E8B82', 'site': '#7C7466', 'industry': '#77777A', 'roofkit': '#8D8B86', 'winter': '#C9D6DC'}.get(g, '#5F7A4A')); x, y, h = 8, 22, 0
    ImageDraw.Draw(im).text((8, 5), f'{g}  {len(ns)}', fill='black')
    for n in sorted(ns, key=lambda n: -REG[n]['im'].height):
        q = REG[n]['im']
        if x + q.width > W - 6: x = 8; y += h + 4; h = 0
        im.paste(q, (x, y), q); x += q.width + 4; h = max(h, q.height)
    parts.append(im.crop((0, 0, W, y + h + 8)))
o = Image.new('RGB', (W, sum(p.height for p in parts))); y = 0
for p in parts: o.paste(p, (0, y)); y += p.height
o.save('v3/overview.png'); print(len(info), o.size)
