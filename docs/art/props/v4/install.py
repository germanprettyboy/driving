"""Adds the second set of props to the game. Run from the project folder: python3 <this folder>/install.py
It only adds: nothing that is already in the project is overwritten, except the corrected pictures in first_set/. Running it again is harmless."""
import json, os, shutil, struct, sys
D = os.path.dirname(os.path.abspath(__file__)); J = lambda *p: os.path.join(D, *p)
if not os.path.exists('data/props.json') or not os.path.isdir('assets/props'): sys.exit('Run this from the driving folder.')
if "'flat" not in open('src/render/scenery.ts').read() and 'flat' not in open('src/render/scenery.ts').read(): sys.exit('The first set of props is missing.')
new, info = json.load(open(J('props_new.json'))), json.load(open(J('info.json'))); mark = J('installed.json'); mine = set(json.load(open(mark))) if os.path.exists(mark) else set()
text = open('data/props.json').read(); cur = json.loads(text)
clash = [n for n in new if n not in mine and (n in cur or os.path.exists(f'assets/props/{n}.png'))]
if clash: print('left alone, name already used:', *clash)
add = [n for n in new if n not in clash]
for n in add: shutil.copyfile(J('png', n + '.png'), f'assets/props/{n}.png')
fixed = [f for f in sorted(os.listdir(J('first_set'))) if os.path.exists('assets/props/' + f)]
for f in fixed: shutil.copyfile(J('first_set', f), 'assets/props/' + f)
print('corrected', len(fixed), 'pictures of the first set')
fresh = [n for n in add if n not in cur]
if fresh:
    body = text.rstrip(); assert body.endswith('}'); body = body[:-1].rstrip()
    body += ',\n' + ',\n'.join('  ' + json.dumps(n) + ': { ' + ', '.join(f'{json.dumps(a)}: {json.dumps(b)}' for a, b in new[n].items()) + ' }' for n in fresh) + '\n}\n'
    assert len(json.loads(body)) == len(cur) + len(fresh); open('data/props.json', 'w').write(body)
json.dump(sorted(add), open(mark, 'w'))
def size(p):
    with open(p, 'rb') as f: return struct.unpack('>II', f.read(24)[16:24])
SETS = {'propyard_plants': ('trees', 'bushes', 'nature', 'farm', 'animals', 'cemetery', 'fences'), 'propyard_vehicles': ('vehicles', 'rail', 'airport', 'air', 'fuel', 'harbour', 'guard'), 'propyard_town': ('street', 'market', 'waste', 'ground', 'paths', 'garden', 'roofkit', 'winter', 'beach', 'water'), 'propyard_works': ('site', 'industry', 'play', 'festival', 'party', 'courts', 'sport', 'ruins')}
assert {i['group'] for i in info.values()} == {g for s in SETS.values() for g in s}
for name, groups in SETS.items():
    m = json.load(open('maps/propyard/map.tmj')); L = {l['name']: l for l in m['layers']}; meta = json.load(open('maps/propyard/map.json')); objs = []; i = 0; x = y = 800; h = 0; W = 6000
    for g in groups:
        for n in sorted((n for n in add if info[n]['group'] == g), key=lambda n: (-size(f'assets/props/{n}.png')[1], n)):
            w, q = size(f'assets/props/{n}.png')
            if x + w > W - 300: x = 800; y += h + 40; h = 0
            i += 1; objs.append(dict(id=i, name='', type=n, x=round(x + w / 2), y=round(y + q / 2), width=0, height=0, rotation=0, visible=True, point=True)); x += w + 36; h = max(h, q)
    bottom = -(-(y + h + 400) // 20) * 20; L['props']['objects'] = objs; road = L['roads']['objects'][0]; spawn = L['spawns']['objects'][0]
    road.update(id=i + 1, polygon=[dict(x=a, y=b) for a, b in ((0, 0), (W, 0), (W, bottom), (0, bottom))]); spawn.update(id=i + 2, x=3300, y=bottom + 265)
    m.update(height=(bottom + 600 + 19) // 20, nextobjectid=i + 3)
    if 'name' in meta: meta['name'] = name.replace('_', ' ').capitalize()
    os.makedirs(f'maps/{name}', exist_ok=True); json.dump(m, open(f'maps/{name}/map.tmj', 'w'), indent=1); json.dump(meta, open(f'maps/{name}/map.json', 'w'), indent=2); print(name, len(objs))
out = [f'# More props\n\n{len(add)} further props, added to the ones in PROPS.md. Many are colour, size or load variants of one design. Each can be seen on a map: ' + ', '.join(f'`?map={k}`' for k in SETS) + '.\n']
for g in dict.fromkeys(i['group'] for i in info.values()):
    out.append(f'\n## {g.capitalize()}\n\n| Prop | What it is | Size in px | Behaviour |\n|--|--|--|--|\n' + ''.join(f"| `{n}` | {info[n]['text']} | {info[n]['size'][0]} x {info[n]['size'][1]} | " + {'tree': 'tree', 'flat': 'flat, cars drive over it', 'fixed': 'fixed', 'water': 'fixed, belongs on water'}.get(info[n]['kind'], f"{new[n]['mass']} kg") + ' |\n' for n in add if info[n]['group'] == g))
open('docs/art/PROPS-2.md', 'w').write(''.join(out)); print('added', len(fresh), 'props; data now', len(json.load(open('data/props.json'))))
