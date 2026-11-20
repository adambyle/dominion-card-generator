"""Measure where color 2 shows on two-color cards.

For a two-color plate with colors (c1, c2) and the synthesized single-color plates P1, P2, each
pixel O is modeled as  O = (1 - t) P1 + t P2.  We solve t per pixel, weight it by how different
P1 and P2 are there, and pool every two-color group. Result: one map t(x, y) in [0, 1] giving
how much of color 2 shows (banner split dip + ribbons + text-box gradient).

    python tools/extract/masks.py  -> research/out/extract/split_t.npy / split_t.png, report
"""
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ROOT, WORK, load, save
from recolor import clean, region_masks

PAIRS = ["treasure-duration", "action-victory", "duration-reaction", "action-treasure",
         "treasure-victory"]


def single(color):
    if color == "action":
        return load(os.path.join(ROOT, "assets", "portrait", "frame_action.png"))[..., :3].astype(np.float32)
    return load(os.path.join(WORK, f"syn_{color}.png")).astype(np.float32)


def solve(pair):
    c1, c2 = pair.split("-")
    O = load(os.path.join(WORK, f"plate_{pair}.png")).astype(np.float32)
    P1, P2 = single(c1), single(c2)
    # compare low-pass versions: the texture is shared, the color difference is what we want
    blur = lambda a: cv2.GaussianBlur(a, (0, 0), 2)
    O, P1, P2 = blur(O), blur(P1), blur(P2)
    d = P2 - P1
    dd = (d * d).sum(-1)
    t = ((O - P1) * d).sum(-1) / np.maximum(dd, 1e-3)
    w = dd * clean(pair, 0.6)
    return np.clip(t, -0.2, 1.2), w


def per_card():
    """Solve t on every individual two-color card, ignoring ink, then take the median across cards
    (text sits in different places on each card, so it drops out)."""
    from common import has_layout_extras, portrait_scans, resolve_colors
    have = {"action", "treasure", "duration", "reaction", "victory", "reserve"}
    blur = lambda a: cv2.GaussianBlur(a, (0, 0), 1.5)
    cache, ts = {}, []
    for f, c in portrait_scans():
        if has_layout_extras(c):
            continue
        c1, c2, night = resolve_colors(c["types"])
        if c2 is None or night or not {c1, c2} <= have:
            continue
        for k in (c1, c2):
            if k not in cache:
                cache[k] = blur(single(k))
        P1, P2 = cache[c1], cache[c2]
        O = blur(load(f).astype(np.float32))
        d = P2 - P1
        dd = (d * d).sum(-1)
        t = ((O - P1) * d).sum(-1) / np.maximum(dd, 1e-3)
        fit = (1 - t)[..., None] * P1 + t[..., None] * P2
        resid = np.abs(O - fit).max(-1)
        bad = (dd < 400) | (resid > 28) | (O.mean(-1) < 45)
        bad = cv2.dilate(bad.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
        ts.append(np.where(bad, np.nan, np.clip(t, -0.2, 1.2)).astype(np.float32))
        print("card", os.path.basename(f), c1, c2)
    stack = np.stack(ts)
    t = np.nanmedian(stack, axis=0)
    n = (~np.isnan(stack)).sum(0)
    return t, n


if __name__ == "__main__":
    t, n = per_card()
    known = n >= 3
    t = np.where(known, t, np.nan).astype(np.float32)
    colorable = np.zeros(t.shape, bool)
    for m in region_masks().values():
        colorable |= m
    np.save(os.path.join(WORK, "split_t.npy"), t)
    vis = np.where(np.isnan(t), 0.5, np.clip(t, 0, 1))
    vis = np.where(colorable, vis, 0.15)
    save((vis * 255).astype(np.uint8), os.path.join(WORK, "split_t.png"))
    for name, m in region_masks().items():
        v = t[m & known]
        print(f"{name:8s} known={v.size:7d}/{int(m.sum())} mean t={np.nanmean(v):.2f}")
