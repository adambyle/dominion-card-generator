"""Fit how each card color is derived from the white (Action) frame.

The colored frames use the same texture as the Action frame, so for each region (banners,
ribbons, text box) we fit a lookup table: Action-plate luminance -> target RGB. If the fit is
close, one Action frame plus small LUTs can render every color, including custom ones.

    python tools/extract/recolor.py [group ...]   -> research/out/extract/lut_<group>.json + report
"""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ART, H, W, WORK, load, lum

ALPHA = None


REFERENCE_GROUPS = ["treasure", "duration", "reaction", "victory"]


def colorable():
    """Pixels whose color changes with the card color: parchment of banners, ribbons and box.
    Found by comparing the single-color median plates with the Action plate; metal, wood and the
    black margin look the same on every card. Cached in colorable.png."""
    path = os.path.join(WORK, "colorable.png")
    if os.path.exists(path):
        return load(path, "L") > 127
    import cv2
    a = load(os.path.join(WORK, "plate_action.png")).astype(np.float32)
    diffs = []
    for g in REFERENCE_GROUPS:
        t = load(os.path.join(WORK, f"plate_{g}.png")).astype(np.float32)
        diffs.append(np.abs(t - a).sum(-1))
    d = np.median(np.stack(diffs), axis=0)
    d = cv2.medianBlur(np.clip(d, 0, 255).astype(np.uint8), 7)
    m = (d > 40).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    # fill small enclosed holes (spots where every reference plate still had a symbol leftover)
    n, lab, stats, _ = cv2.connectedComponentsWithStats((1 - m).astype(np.uint8), connectivity=4)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < 20000:
            m[lab == i] = 1
    # only frame pixels (not the art window)
    alpha = np.load(os.path.join(WORK, "art_alpha.npy"))
    m[alpha < 0.5] = 0
    # the cost coin and set icon sit on the type banner on every card, so the comparison can't
    # see the banner under them: count the light (parchment) pixels there as colorable
    finished = load(os.path.join(os.path.dirname(WORK), "..", "..", "assets", "portrait", "frame_action.png"))
    light = lum(finished[..., :3]) > 120
    yy, xx = np.mgrid[0:H, 0:W]
    under = (np.hypot(xx - 146, yy - 1857) < 100) | ((xx >= 1110) & (xx < 1230) & (yy >= 1790) & (yy < 1912))
    m[under & light] = 1
    Image = __import__("PIL.Image", fromlist=["Image"])
    Image.fromarray(m * 255).save(path)
    return m > 0


def flaps():
    """The bottom banner's tips that wrap around the wooden rods and peek up into the bottom
    corners of the text box. They belong to the banner (color 1), not the box. Found on the
    Night-Duration plate, where the box is black and the banner orange."""
    import cv2
    path = os.path.join(WORK, "flaps.png")
    if os.path.exists(path):
        return load(path, "L") > 127
    p = load(os.path.join(WORK, "plate_duration+night.png")).astype(int)
    yy, xx = np.mgrid[0:H, 0:W]
    orange = (p[..., 0] > 120) & (p[..., 0] - p[..., 2] > 45)
    corners = (yy >= 1670) & (yy < 1790) & ((xx < 280) | (xx > 980))
    m = (orange & corners).astype(np.uint8)
    # the banner's own top edge across the middle (the box parchment continues down behind it)
    m |= (orange & (yy >= 1740) & (yy < 1800)).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    m = cv2.dilate(m, np.ones((5, 5), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < 150:
            m[lab == i] = 0
    Image = __import__("PIL.Image", fromlist=["Image"])
    Image.fromarray(m * 255).save(path)
    return m > 0


def region_masks():
    """Boolean masks of the recolorable regions."""
    c = colorable()
    f = flaps()
    yy, xx = np.mgrid[0:H, 0:W]
    m = {}
    m["title"] = c & (yy < 222)
    # bottom banner: everything from y 1800 down, plus its measured top edge and flaps above that
    m["type"] = c & ((yy >= 1800) | f | ((yy >= 1765) & ((xx < 60) | (xx >= 1200))))
    m["box"] = c & (yy >= 1040) & (yy < 1800) & (xx >= 60) & (xx < 1200) & ~f
    m["ribbons"] = c & ~(m["title"] | m["type"] | m["box"])
    return m


def fit_lut(src_l, dst):
    """Median dst RGB for each source luminance, interpolated over gaps."""
    lut = np.full((256, 3), np.nan)
    for v in range(256):
        sel = src_l == v
        if sel.sum() >= 5:
            lut[v] = np.median(dst[sel], axis=0)
    idx = np.arange(256)
    for c in range(3):
        ok = ~np.isnan(lut[:, c])
        lut[:, c] = np.interp(idx, idx[ok], lut[ok, c])
    return lut


def clean(group, frac=0.5):
    """Pixels that most cards of the group agreed on (not hole-filled)."""
    cnt = load(os.path.join(WORK, f"count_{group}.png"), "L").astype(np.float32) / 255
    return cnt >= frac


def fit(group):
    a = load(os.path.join(WORK, "plate_action.png"))
    t = load(os.path.join(WORK, f"plate_{group}.png")).astype(np.float32)
    La = lum(a)
    ok = clean("action") & clean(group)
    out, report = {}, {}
    for name, m in region_masks().items():
        sel = m & ok
        if sel.sum() < 2000:
            continue
        lut = fit_lut(La[sel], t[sel])
        pred = lut[La[sel]]
        err = np.abs(pred - t[sel]).mean()
        out[name] = np.round(lut).astype(int).tolist()
        report[name] = {"px": int(sel.sum()), "mae": round(float(err), 2),
                        "target_mean": [round(float(v)) for v in t[sel].mean(0)]}
    json.dump(out, open(os.path.join(WORK, f"lut_{group}.json"), "w"))
    return report


if __name__ == "__main__":
    groups = sys.argv[1:]
    for g in groups:
        print(g, json.dumps(fit(g)))
