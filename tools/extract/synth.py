"""Synthesize clean color plates from the Action plate.

    python tools/extract/synth.py [group ...]

Model per region (title banner, type banner, ribbons, text box):
    color(x, y) = LUT_region(lum(action(x, y))) + field_region(x, y)
LUT comes from recolor.py. `field` is the smooth, low-frequency residual (the text-box vignette,
gentle shading along banners), estimated robustly so text and symbol leftovers in the median
plate are ignored. Uncolored parts (black margin, wooden rods, metal bar and flourishes) come
straight from the Action plate.

Outputs research/out/extract/syn_<group>.png and field_<group>_<region>.npy, and prints the error
against the real median plate on clean pixels.
"""
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import H, ROOT, W, WORK, load, lum, save
from recolor import clean, fit, region_masks

DOWN = 8  # fields are estimated at 1/8 resolution


def smooth_field(resid, valid, sigma):
    """Robust low-frequency estimate of resid over valid pixels, defined everywhere."""
    h, w = H // DOWN, W // DOWN
    small = cv2.resize(np.where(valid[..., None], resid, 0).astype(np.float32), (w, h), interpolation=cv2.INTER_AREA)
    wt = cv2.resize(valid.astype(np.float32), (w, h), interpolation=cv2.INTER_AREA)
    with np.errstate(invalid="ignore", divide="ignore"):
        small = small / wt[..., None]
    ok = wt > 0.5
    small = np.where(ok[..., None], small, 0)
    # median within the region to drop leftovers, then a normalized Gaussian
    med = np.dstack([cv2.medianBlur(np.ascontiguousarray(small[..., c]), 5) for c in range(3)])
    num = cv2.GaussianBlur(np.where(ok[..., None], med, 0).astype(np.float32), (0, 0), sigma)
    den = cv2.GaussianBlur(ok.astype(np.float32), (0, 0), sigma)
    field = num / np.maximum(den, 1e-3)[..., None]
    return cv2.resize(field, (W, H), interpolation=cv2.INTER_CUBIC)


SIGMA = {"title": 3, "type": 3, "ribbons": 4, "box": 4}  # in 1/8-res pixels


def synth(group):
    fit(group)
    luts = {k: np.array(v, np.float32) for k, v in json.load(open(os.path.join(WORK, f"lut_{group}.json"))).items()}
    # texture source: the finished Action frame (coin, set icon and credits already removed)
    a = load(os.path.join(ROOT, "assets", "portrait", "frame_action.png"))
    t = load(os.path.join(WORK, f"plate_{group}.png")).astype(np.float32)
    La = lum(a)
    ok = clean("action") & clean(group)
    out = a.astype(np.float32).copy()
    masks = region_masks()
    report = {}
    for name, m in masks.items():
        if name not in luts:
            # too few clean pixels (e.g. Reaction ribbons): borrow the title banner's look
            if name == "ribbons" and "title" in luts:
                luts[name] = luts["title"]
            else:
                continue
        pred = luts[name][La]
        resid = t - pred
        valid = m & ok & (np.abs(resid).max(-1) < 30)
        if valid.sum() > 500:
            field = smooth_field(resid, valid, SIGMA[name])
        else:
            field = np.zeros((H, W, 3), np.float32)
        np.save(os.path.join(WORK, f"field_{group}_{name}.npy"), cv2.resize(field, (W // DOWN, H // DOWN)))
        out[m] = pred[m] + field[m]
        sel = m & ok
        report[name] = round(float(np.abs(out[sel] - t[sel]).mean()), 2)
    out = np.clip(out + 0.5, 0, 255).astype(np.uint8)
    save(out, os.path.join(WORK, f"syn_{group}.png"))
    print(group, "MAE vs median plate:", report)


if __name__ == "__main__":
    for g in sys.argv[1:]:
        synth(g)
