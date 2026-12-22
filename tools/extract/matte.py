"""Opacity of the frame around the art window, measured on aligned scans.

    python tools/extract/matte.py [names]   -> research/out/extract/alpha_<name>.png   (~40 s)

Over many cards the art varies and the frame does not. Where the frame covers a share `a` of a
pixel, the variation that is left is (1 - a) of the art's own variation next to it, which gives
soft edges and the banners' soft shadows directly. Cards are the ones whose banner artwork sits as
on the plate (stack.py's JSON). Colors with few cards share Action's artwork placement (fill.py
prints it) and use its opacity.
"""
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ART, REF, WORK, save
from register import load_reg, read
from stack import LS_ART

LANDSCAPE = ["landmark", "way", "ally", "prophecy", "state", "artifact"]     # types without a cost coin
PORTRAIT = ["action", "treasure", "duration", "reaction", "victory"]
PAD = 46
# certainly art (x0, y0, x1, y1): inside the soft edges of every layout
INNER = {"portrait": (100, 262, 1160, 1040), "landscape": (120, 180, 1700, 870), "trait": (185, 185, 1840, 870)}


def cards(name):
    j = json.load(open(os.path.join(WORK, f"st_{name}.json")))
    off = {(n, k): (dx, dy) for n, k, dx, dy, v in j["info"]}
    return [f for f, k in zip(j["files"], j["keep"]) if k and off.get((f[:-4], "title"), (0, 0)) == (0, 0)]


def matte(name):
    if name == "landscape":
        fs = [f for n in LANDSCAPE if os.path.exists(os.path.join(WORK, f"st_{n}.json")) for f in cards(n)]
        rect, ld = LS_ART, load_reg
        fs = fs[:: max(1, len(fs) // 90)]
    elif name == "trait":
        fs, rect, ld = cards(name), LS_ART, read
    else:
        fs, rect, ld = cards(name), ART, load_reg
    x0, y0, x1, y1 = rect[0] - PAD, rect[1] - PAD, rect[2] + PAD, rect[3] + PAD
    x0, y0 = max(x0, 0), max(y0, 0)
    n = 0
    for f in fs:
        a = ld(os.path.join(REF, f))[y0:y1, x0:x1].astype(np.float32)
        if n == 0:
            m, m2 = np.zeros_like(a), np.zeros_like(a)
        n += 1
        d = a - m
        m += d / n
        m2 += d * (a - m)
    sd = np.sqrt((m2 / n).mean(-1))
    h, w = sd.shape
    # pure art: the middle, grown outward while the variation stays that of art
    mid = float(np.median(sd[h // 3:2 * h // 3, w // 4:3 * w // 4]))
    s5 = cv2.blur(sd, (5, 5))
    core = (s5 > 0.72 * mid).astype(np.uint8)
    core = cv2.erode(core, np.ones((9, 9), np.uint8))
    ix0, iy0, ix1, iy1 = INNER.get(name, INNER["portrait"])
    core[iy0 - y0:iy1 - y0, ix0 - x0:ix1 - x0] = 1
    _, lab = cv2.connectedComponents(core)
    core = (lab == lab[h // 2, w // 2]).astype(np.uint8)
    # the art's own variation, carried outward from the pure art
    k = core.astype(np.float32)
    b = cv2.GaussianBlur(k, (0, 0), 14)
    art = cv2.GaussianBlur(sd * k, (0, 0), 14) / np.maximum(b, 1e-4)
    reach = b > 1e-3
    floor = np.percentile(sd[~cv2.dilate(core, np.ones((61, 61), np.uint8)).astype(bool)], 40) if (core == 0).any() else 3
    t = np.where(reach, np.sqrt(np.maximum(sd ** 2 - floor ** 2, 0)) / np.maximum(art, 1), 0)
    if n < 40:      # few cards: noisy estimate
        t = cv2.medianBlur(t.astype(np.float32), 3)
    t = np.where(core > 0, 1, t)
    # ends: scan noise at both ends of the scale is not translucency
    t = np.clip((t - 0.18) / 0.68, 0, 1)
    grow = cv2.dilate(core, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (61, 61)))
    t *= grow
    if name in ("landscape", "trait"):
        # straight edges: average along them
        def flat(a, lo, hi, axis):
            m = np.median(a[lo:hi] if axis == 0 else a[:, lo:hi], axis)
            m[m > 0.93], m[m < 0.12] = 1, 0
            return m
        r0 = 868 - y0
        t[882 - y0:] = 0       # from here on the bar and box: solid, but colored by type
        row = flat(t[r0:], 200 - x0, 1820 - x0, 1)
        a, b = (178, 1846) if name == "trait" else (90, 1926)
        t[r0:, a - x0:b - x0] = row[:, None]
        if name == "trait":
            for c0, c1 in ((130, 190), (1836, 1896)):
                t[232 - y0:876 - y0, c0 - x0:c1 - x0] = flat(t[:, c0 - x0:c1 - x0], 260 - y0, 700 - y0, 0)[None]
    # keep only what connects to the art window (and the clear gaps in the landscape scrollwork)
    _, lab, st, _ = cv2.connectedComponentsWithStats((t > 0.3).astype(np.uint8))
    keep = np.isin(lab, [i for i in range(1, len(st)) if i == lab[h // 2, w // 2]
                         or (h < w and name in ("landscape", "trait") and st[i, 4] >= 25 and t[lab == i].max() > 0.8)])
    t[cv2.dilate(keep.astype(np.uint8), np.ones((3, 3) if name in ("landscape", "trait") else (9, 9), np.uint8)) == 0] = 0
    H, W = (1260, 2016) if name in ("landscape", "trait") else (2016, 1260)
    out = np.full((H, W), 255, np.uint8)
    out[y0:y1, x0:x1] = np.clip((1 - t) * 255 + 0.5, 0, 255)
    save(out, os.path.join(WORK, f"alpha_{name}.png"))
    return f"{name:9s} {n} cards, art sd {mid:.0f}, noise floor {floor:.1f}"


if __name__ == "__main__":
    cv2.setNumThreads(2)
    names = sys.argv[1:] or PORTRAIT + ["landscape", "trait"]
    with ProcessPoolExecutor(7) as ex:
        for r in ex.map(matte, names):
            print(r, flush=True)
