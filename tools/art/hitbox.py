#!/usr/bin/env python3
"""Compute car hitboxes from sprites (nose pointing up, transparent background).

usage: hitbox.py [--ppm 20] [--preview out.png] sprite.png ...
Prints JSON: size in metres and a convex polygon (max 8 points), origin at the
sprite's body centre, +x right, +y towards the tail.
"""
import argparse, json
from pathlib import Path
from PIL import Image, ImageDraw

def hitbox(path):
    a = Image.open(path).convert("RGBA").getchannel("A")
    w, h = a.size
    rows = []
    for y in range(h):
        xs = [x for x in range(w) if a.getpixel((x, y)) >= 128]
        if xs:
            rows.append((y, xs[0], xs[-1] + 1))
    if not rows:
        raise SystemExit(f"{path}: sprite is empty")
    top, bottom = rows[0][0], rows[-1][0] + 1
    cx = (min(r[1] for r in rows) + max(r[2] for r in rows)) / 2
    # Mirrors stick out on a few rows only, so cap the width at the 90th percentile.
    halves = sorted(max(cx - l, r - cx) for _, l, r in rows)
    half = halves[int(.9 * (len(halves) - 1))]
    length = bottom - top
    band = max(1, round(length * .12))

    def end_half(sel):  # half-width close to the nose or tail, for the chamfer
        return min(half, max(max(cx - l, r - cx) for _, l, r in sel))

    nose, tail = end_half(rows[:max(1, band // 3)]), end_half(rows[-max(1, band // 3):])
    cy = (top + bottom) / 2
    pts = [(-nose, top), (nose, top), (half, top + band), (half, bottom - band),
           (tail, bottom), (-tail, bottom), (-half, bottom - band), (-half, top + band)]
    return dict(cx=cx, cy=cy, width=2 * half, length=length,
                poly=[(x, y - cy) for x, y in pts])

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("sprites", nargs="+")
    ap.add_argument("--ppm", type=float, default=20, help="pixels per metre")
    ap.add_argument("--preview")
    args = ap.parse_args()
    out, tiles = {}, []
    for p in args.sprites:
        b = hitbox(p)
        out[Path(p).name] = dict(
            width_m=round(b["width"] / args.ppm, 2), length_m=round(b["length"] / args.ppm, 2),
            polygon_m=[[round(x / args.ppm, 3), round(y / args.ppm, 3)] for x, y in b["poly"]])
        if args.preview:
            s = 6
            im = Image.open(p).convert("RGBA")
            im = im.resize((im.width * s, im.height * s), Image.NEAREST)
            d = ImageDraw.Draw(im)
            d.polygon([((b["cx"] + x) * s, (b["cy"] + y) * s) for x, y in b["poly"]], outline=(255, 255, 0), width=3)
            tiles.append(im)
    print(json.dumps(out, indent=1))
    if tiles:
        sheet = Image.new("RGBA", (sum(t.width + 30 for t in tiles) + 30, max(t.height for t in tiles) + 40), (62, 64, 68, 255))
        x = 30
        for t in tiles:
            sheet.alpha_composite(t, (x, 20)); x += t.width + 30
        sheet.save(args.preview)

if __name__ == "__main__":
    main()
