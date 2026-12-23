#!/usr/bin/env python3
"""Fit a pixel art car to a real size by removing or doubling whole rows/columns.
No resampling: every output pixel is an input pixel. Nose up, transparent background."""
import json, sys
import numpy as np
from PIL import Image

def fit_rows(a, target, mirrored=False):
    """Change the row count of a to target. With mirrored=True rows are handled in
    pairs (i, n-1-i), which keeps a car left/right symmetric when used on columns."""
    while a.shape[0] != target:
        n = a.shape[0]
        grow = target > n
        cost = np.abs(np.diff(a.astype(int), axis=0)).mean(axis=(1, 2))  # row i vs i+1
        used = a.shape[0]
        lo, hi = int(n * .08), (n // 2 - 2 if mirrored else int(n * .92))
        order = sorted(range(lo, hi), key=lambda i: cost[i] + cost[i - 1])
        picked = []
        need = abs(target - n) // (2 if mirrored else 1) or 1
        for i in order:
            if all(abs(i - j) > 2 for j in picked):
                picked.append(i)
            if len(picked) == need:
                break
        if not picked:
            raise SystemExit("cannot reach target size")
        idx = list(range(n))
        for i in picked + ([n - 1 - i for i in picked] if mirrored else []):
            if grow:
                idx.insert(idx.index(i), i)
            else:
                idx.remove(i)
        a = a[idx]
    return a

def body_width(a):
    widths = []
    for row in a[..., 3]:
        xs = np.nonzero(row >= 128)[0]
        if len(xs):
            widths.append(xs[-1] - xs[0] + 1)
    return int(np.percentile(widths, 90))

def fit(src, dst, width_m, length_m, ppm):
    im = Image.open(src).convert("RGBA")
    a = np.array(im.crop(im.getchannel("A").getbbox()))
    a = fit_rows(a, round(length_m * ppm))
    delta = round(width_m * ppm) - body_width(a)
    delta -= delta % 2
    a = fit_rows(a.transpose(1, 0, 2), a.shape[1] + delta, mirrored=True).transpose(1, 0, 2)
    out = Image.fromarray(a)
    out.save(dst)
    return out

if __name__ == "__main__":
    src, dst, w, l = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
    print(fit(src, dst, w, l, float(sys.argv[5]) if len(sys.argv) > 5 else 20).size)
