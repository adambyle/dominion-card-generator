"""Extract a clean blank card ("plate") per color scheme by masked median stacking.

    python tools/extract/plates.py [group ...]

A group is a resolved color scheme, e.g. action, treasure, duration+night, treasure/victory.
Pass 1 takes a plain per-pixel median. Pass 2 masks, on every card, the pixels that differ from
that median (text, symbols, set icons, credits: anything card-specific), grows the mask a little,
and takes the median of what is left. Pixels masked on every card are reported in a "holes" map.

Outputs (research/out/extract/): plate_<group>.png, holes_<group>.png, count_<group>.png
"""
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import (ART, H, W, WORK, has_layout_extras, load, portrait_scans,
                    resolve_colors, save)


def group_name(colors):
    c1, c2, night = colors
    name = c1 if c2 is None else f"{c1}-{c2}"
    if night and c1 != "night":
        name += "+night"
    return name


def blue_night(path):
    """Some Night printings came out slate blue instead of neutral black (a printing error);
    the neutral look is the intended one, so those scans are left out of the Night plates."""
    a = load(path)[1380:1420, 560:700].reshape(-1, 3).astype(int)
    r, g, b = np.median(a, axis=0)
    return b - r > 12


def groups():
    g = {}
    for f, c in portrait_scans():
        if has_layout_extras(c):
            continue
        name = group_name(resolve_colors(c["types"]))
        if name == "night" and blue_night(f):
            continue
        g.setdefault(name, []).append(f)
    return g


def masked_median(files, strip=96, thresh=26, grow=6, passes=3, loader=load):
    """`loader(path)` returns an RGB array; all files must load to the same size."""
    n = len(files)
    first = loader(files[0])
    H, W = first.shape[:2]
    stack = np.empty((n, H, W, 3), np.uint8)
    stack[0] = first
    for i, f in enumerate(files[1:], 1):
        stack[i] = loader(f)
    plate = np.zeros((H, W, 3), np.uint8)
    count = np.zeros((H, W), np.uint16)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1, 2 * grow + 1))
    for y0 in range(0, H, strip):
        # pad the strip so the mask dilation sees neighbors
        a0, a1 = max(0, y0 - grow), min(H, y0 + strip + grow)
        raw = stack[:, a0:a1].astype(np.float32)
        med = np.median(raw, axis=0)
        ref = med
        for _ in range(passes):
            # mask what differs from the current estimate, then re-estimate without it
            dev = np.abs(raw - ref).max(-1)  # (n, h, w): max channel deviation
            bad = np.stack([cv2.dilate((d > thresh).astype(np.uint8), kernel) > 0 for d in dev])
            s = raw.copy()
            s[bad] = np.nan
            m2 = np.nanmedian(s, axis=0)
            ref = np.where(np.isnan(m2), med, m2)
        k = (~bad).sum(0)
        lo, hi = y0 - a0, y0 - a0 + min(strip, H - y0)
        part = m2[lo:hi]
        fallback = med[lo:hi]
        part = np.where(np.isnan(part), fallback, part)
        plate[y0:y0 + hi - lo] = np.clip(part + 0.5, 0, 255).astype(np.uint8)
        count[y0:y0 + hi - lo] = k[lo:hi]
    return plate, count


def run(name, files):
    plate, count = masked_median(files)
    x0, y0, x1, y1 = ART
    holes = (count == 0)
    holes[y0:y1, x0:x1] = False  # the art window is handled separately (alpha.py)
    save(plate, os.path.join(WORK, f"plate_{name}.png"))
    save((holes * 255).astype(np.uint8), os.path.join(WORK, f"holes_{name}.png"))
    save(np.clip(count * (255 // max(1, len(files))), 0, 255).astype(np.uint8),
         os.path.join(WORK, f"count_{name}.png"))
    print(f"{name:22s} cards={len(files):3d} hole px (outside art)={int(holes.sum())}")


if __name__ == "__main__":
    g = groups()
    want = sys.argv[1:] or sorted(g, key=lambda k: -len(g[k]))
    for name in want:
        if name not in g:
            print("no cards for", name, "; groups:", sorted(g))
            continue
        if len(g[name]) < 3:
            print(f"{name:22s} cards={len(g[name]):3d} skipped (need 3+)")
            continue
        run(name, g[name])
