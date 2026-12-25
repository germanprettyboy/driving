"""Draws the arrangements: `python3 gallery.py <folder> [names…]` for one picture each, with `--sheets` several on a page and with `--page` a page to leaf through."""
import argparse
import base64
import html
import io
import os
import random

from PIL import Image, ImageDraw

from area import PIXELS, ROOT
from arrangements import SCENES
from plan import PROPS, Plan, clashes, reach_of
from sprites import picture

art = {}


def load(name):
    if name not in art:
        art[name] = picture(name)
    return art[name]


def trunk(name):
    path = os.path.join(ROOT, 'assets', PROPS[name]['sprite'] + '.png')
    return Image.open(path).convert('RGBA') if os.path.exists(path) else None


def ground(name, width, height):
    tile = Image.open(os.path.join(ROOT, f'assets/sprites/ground/{name}.png')).convert('RGB')
    image = Image.new('RGB', (width, height))
    for x in range(0, width, tile.width):
        for y in range(0, height, tile.height):
            image.paste(tile, (x, y))
    return image


def draw(scene, seed=1, margin=1.4):
    plan = Plan(random.Random(seed))
    scene['build'](plan)
    if found := clashes(plan.items):
        raise ValueError(f"{scene['name']}: {found[0][0]} stands in {found[0][1]}")
    left, top, right, bottom = reach_of(plan.items)
    # Crowns and parasols reach further than what stands on the ground.
    for name, x, y, turn, over in plan.items:
        if PROPS[name].get('canopy') or over:
            r = load(name).width / PIXELS / 2 - 0.8
            left, top, right, bottom = min(left, x - r), min(top, y - r), max(right, x + r), max(bottom, y + r)
    width, height = (round((b - a + 2 * margin) * PIXELS) for a, b in ((left, right), (top, bottom)))
    image = ground(scene['on'], width, height)
    order = sorted(plan.items, key=lambda item: 0 if PROPS[item[0]].get('flat') else 3 if PROPS[item[0]].get('canopy') else 2 if item[4] else 1)
    for name, x, y, turn, _ in order:
        shown = load(name)
        if turn % 360:
            shown = shown.rotate(-turn, Image.NEAREST, expand=True)
        at = (round((x - left + margin) * PIXELS - shown.width / 2), round((y - top + margin) * PIXELS - shown.height / 2))
        image.paste(shown, at, shown)
    if scene['stand'] == 'wall':
        ImageDraw.Draw(image).rectangle((0, 0, width, round((margin - 0.35) * PIXELS)), fill=(92, 74, 66))
    return image


def sheets(folder, names, width=1800, shrink=2):
    pieces = [(name, draw(SCENES[name])) for name in names]
    pages, x, y, row = [Image.new('RGB', (width, 1800), (30, 30, 34))], 0, 0, 0
    for name, image in pieces:
        image = image.resize((image.width // shrink, image.height // shrink), Image.BOX)
        if x + image.width + 6 > width:
            x, y, row = 0, y + row + 20, 0
        if y + image.height + 20 > 1800:
            pages.append(Image.new('RGB', (width, 1800), (30, 30, 34)))
            x = y = row = 0
        pages[-1].paste(image, (x, y + 14))
        ImageDraw.Draw(pages[-1]).text((x + 2, y + 1), name, fill='white')
        x, row = x + max(image.width, len(name) * 6) + 8, max(row, image.height)
    for k, page in enumerate(pages):
        page.save(os.path.join(folder, f'sheet_{k + 1}.png'))
    print(len(pages), 'sheets')


STYLE = """
:root{--ground:#e9ebe4;--panel:#f7f8f4;--ink:#23291f;--soft:#5d6656;--line:#c9cfc0;--mark:#2f6b3f}
@media (prefers-color-scheme:dark){:root{--ground:#171b16;--panel:#20261e;--ink:#e6eadf;--soft:#9ca693;--line:#353d31;--mark:#8ecb97}}
:root[data-theme=light]{--ground:#e9ebe4;--panel:#f7f8f4;--ink:#23291f;--soft:#5d6656;--line:#c9cfc0;--mark:#2f6b3f}
:root[data-theme=dark]{--ground:#171b16;--panel:#20261e;--ink:#e6eadf;--soft:#9ca693;--line:#353d31;--mark:#8ecb97}
*{box-sizing:border-box}body{margin:0;background:var(--ground);color:var(--ink);font:15px/1.5 ui-sans-serif,system-ui,sans-serif}
header{padding:32px 24px 12px;max-width:1500px;margin:auto}h1{margin:0 0 6px;font-size:30px;line-height:1.15;letter-spacing:-.02em;text-wrap:balance}
header p{margin:0;color:var(--soft);max-width:68ch}
nav{position:sticky;top:env(safe-area-inset-top,0);z-index:2;background:var(--ground);border-bottom:1px solid var(--line)}
nav div{max-width:1500px;margin:auto;padding:10px 24px;display:flex;gap:6px;overflow-x:auto}
nav a{flex:none;color:var(--soft);text-decoration:none;padding:4px 10px;border:1px solid var(--line);border-radius:4px;font-size:13px}
nav a:hover,nav a:focus-visible{color:var(--ink);border-color:var(--mark)}
main{max-width:1500px;margin:auto;padding:0 24px 60px}section{scroll-margin-top:60px}
h2{font-size:19px;margin:34px 0 12px;display:flex;gap:10px;align-items:baseline}h2 small{color:var(--soft);font-weight:400;font-size:13px;font-variant-numeric:tabular-nums}
.grid{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end}
figure{margin:0;max-width:100%}img{display:block;max-width:100%;height:auto;image-rendering:pixelated;border-radius:3px}
figcaption{padding:6px 0 0;font-size:13px}figcaption span{color:var(--soft);font-variant-numeric:tabular-nums}
"""


def page(folder, names):
    groups = {}
    for name in names:
        groups.setdefault(SCENES[name]['group'], []).append(name)
    out = [f'<title>Street scenes</title><meta name="claude:search" content="A gallery of the street scenes of a top-down pixel art driving game: cafes, squares, markets, parks, playgrounds, courtyards, farms, fairs and more, drawn as seen from above and grouped by kind. Each picture shows how tables, trees, stalls and other things are arranged, with its size in metres. Also called arrangements or set dressing."><style>{STYLE}</style><header><h1>{len(names)} arrangements for the city</h1><p>Everything that stands on squares, in parks, yards and gardens now comes from these scenes. '
           'The city picks one that fits the place, turns it to the walls or paths around it, and varies the colours. A brown strip marks the house wall that a scene leans against.</p></header><nav><div>']
    ids = {group: f'g{k}' for k, group in enumerate(groups)}
    out += [f'<a href="#{ids[group]}">{html.escape(group)}</a>' for group in groups]
    out.append('</div></nav><main>')
    for group, members in groups.items():
        out.append(f'<section id="{ids[group]}"><h2>{html.escape(group)} <small>{len(members)}</small></h2><div class="grid">')
        for name in members:
            image = draw(SCENES[name])
            file = io.BytesIO()
            image.save(file, 'WEBP', quality=82, method=6)
            data = base64.b64encode(file.getvalue()).decode()
            title = html.escape(SCENES[name]['title'])
            out.append(f'<figure><img alt="{title}" loading="lazy" width="{round(image.width * 0.8)}" height="{round(image.height * 0.8)}" src="data:image/webp;base64,{data}">'
                       f'<figcaption>{title} <span>{image.width / PIXELS - 2.8:.0f} × {image.height / PIXELS - 2.8:.0f} m</span></figcaption></figure>')
        out.append('</div></section>')
    out.append('</main>')
    with open(os.path.join(folder, 'index.html'), 'w') as file:
        file.write('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' + ''.join(out).replace('<header>', '</head><body><header>', 1) + '</body></html>')


if __name__ == '__main__':
    options = argparse.ArgumentParser(description=__doc__)
    options.add_argument('folder')
    options.add_argument('names', nargs='*')
    options.add_argument('--sheets', action='store_true')
    options.add_argument('--page', action='store_true')
    given = options.parse_args()
    os.makedirs(given.folder, exist_ok=True)
    chosen = given.names or list(SCENES)
    if given.sheets:
        sheets(given.folder, chosen)
    elif given.page:
        page(given.folder, chosen)
    else:
        for name in chosen:
            draw(SCENES[name]).save(os.path.join(given.folder, f'{name}.png'))
