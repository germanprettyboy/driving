"""Pictures of the props, for looking at arrangements without the game."""
import json
import os
import sys

from PIL import Image, ImageDraw

from area import ROOT

with open(os.path.join(ROOT, 'data/props.json')) as file:
    PROPS = json.load(file)


def picture(name):
    """What one sees from above: the crown if there is one."""
    spec = PROPS[name]
    path = spec.get('canopy') or spec['sprite']
    for folder in ('assets', 'assets/sprites'):
        found = os.path.join(ROOT, folder, path + '.png')
        if os.path.exists(found):
            return Image.open(found).convert('RGBA')
    return None


def sheet(names, file, width=1500):
    image = Image.new('RGB', (width, 6000), (110, 120, 110))
    pen = ImageDraw.Draw(image)
    x = y = row = 0
    for name in names:
        art = picture(name) if name in PROPS else None
        if art is None:
            print('no picture of', name)
            continue
        w, h = max(art.width, len(name) * 6) + 8, art.height + 16
        if x + w > width:
            x, y, row = 0, y + row + 4, 0
        image.paste(art, (x + 2, y + 12), art)
        pen.text((x + 2, y), name, fill='white')
        x, row = x + w, max(row, h)
    image.crop((0, 0, width, y + row)).save(file)


if __name__ == '__main__':
    sheet(sys.argv[2:], sys.argv[1])
