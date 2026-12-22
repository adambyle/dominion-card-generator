"""Finish the landscape plates and write assets/landscape.

    python tools/extract/landscape_fill.py    (after stack.py and matte.py; ~40 s)

Every landscape type prints the same box / title / ribbon texture in its own color (correlation
≈ 1.0; Traits have a frame and texture of their own). So a hole in one type (text, set icon, coin,
the type's name on the ribbon) is filled with other types, tone-mapped onto it.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ROOT, WORK, load, save
from fill import smooth_fill
from publish import under_art, write_jpg
from stack import LANDSCAPES, LS_ART, apply_tone, fit_tone

OUT = os.path.join(ROOT, "assets", "landscape")
NAMES = [t.lower() for t in LANDSCAPES]
W, H = 2016, 1260
BAR = (96, 1187, 1924, 1234)          # credits
CLEAN = (760, 1300)                   # columns of the bar no credit reaches


def raw(name):
    z = np.load(os.path.join(WORK, f"st_{name}.npz"))
    p, hole = z["plate"].copy(), (z["n"] == 0).astype(np.uint8)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19))
    ink = np.zeros((H, W), np.uint8)
    if name == "trait":
        x0, y0, x1, y1 = 830, 46, 1190, 131
        ink[y0:y1, x0:x1] = p[y0:y1, x0:x1].max(-1) < 95
    else:
        poly = np.zeros((H, W), np.uint8)       # the word on the corner ribbon
        cv2.fillConvexPoly(poly, np.array([(1690, 58), (1775, 58), (1944, 230), (1944, 318)], np.int32), 1)
        dark = p.max(-1) < (70 if name in ("prophecy", "hex", "landmark") else 100)
        ink |= (dark & (poly > 0)).astype(np.uint8)
    hole |= cv2.dilate(ink, k)
    # text the few samples of a type agree on: dark against the box
    for x0, y0, x1, y1 in (((200, 920, 1820, 1175), (640, 60, 1370, 116)) if name == "trait" else ((110, 905, 1905, 1180), (610, 52, 1390, 124))):
        a = p[y0:y1, x0:x1].max(-1)
        local = cv2.resize(cv2.medianBlur(cv2.resize(a, None, fx=0.25, fy=0.25), 21), a.shape[::-1])
        d = (a.astype(int) < local.astype(int) * 0.55).astype(np.uint8)
        hole[y0:y1, x0:x1] |= cv2.dilate(d, k)
    # set icon: lower right, on Ways upper right (so each fills the other)
    if name == "way":
        hole[902:1010, 1808:1922] = 1
    elif name == "trait":
        hole[1085:1183, 1745:1862] = 1
    else:
        hole[1072:1186, 1795:1922] = 1
    if name == "trait":                         # keep the metal rim around the title and panels
        rim = np.zeros((H, W), bool)
        rim[30:140, 560:1440] = True
        rim[56:120, 606:1396] = False
        rim[46:131, 820:1200] = False           # the word reaches almost to the metal
        rim[214:1078, 30:140] = rim[214:1078, 1886:1996] = True
        rim[262:1030, 48:122] = rim[262:1030, 1904:1978] = False
        rim &= z["n"] > 0
        hole[rim] = 0
    if name in ("event", "project"):
        cv2.circle(hole, (136, 140), 92, 1, -1)
    x0, y0, x1, y1 = BAR
    hole[y0:y1, x0:x1] = 1
    hole[y0:y1, CLEAN[0]:CLEAN[1]] = 0
    return p, hole


def finish(name):
    p, hole = raw(name)
    known = hole == 0
    x0, y0, x1, y1 = LS_ART
    art = np.zeros((H, W), bool)
    art[y0 + 6:y1 - 6, x0 + 6:x1 - 6] = True
    alpha = load(os.path.join(WORK, f"alpha_{'trait' if name == 'trait' else 'landscape'}.png"), "L")
    art &= alpha < 250
    num, den = np.zeros((H, W, 3), np.float32), np.zeros((H, W), np.float32)
    if name != "trait":
        sel = np.zeros((H, W), bool)
        sel[::4, ::4] = True
        for u in NAMES:
            if u in (name, "trait"):
                continue
            q, hq = raw(u)
            kq = (hq == 0) & (np.load(os.path.join(WORK, f"st_{u}.npz"))["n"] >= 3)
            r = np.zeros((H, W, 3), np.float32)
            # paint and metal are tinted separately
            for zone in ((0, 0, W, H), (76, 902, 1932, 1186), (596, 48, 1404, 128)):
                a, b, c, d = zone
                s = np.s_[b:d, a:c]
                C, _ = fit_tone(q[s], p[s], (sel & known & kq & ~art)[s])
                r[s] = apply_tone(q[s], C)
            w = kq.astype(np.float32) * (0.2 if u in ("state", "boon", "ally") else 1)
            num += r * w[..., None]
            den += w
    fill = np.where(den[..., None] > 0, num / np.maximum(den, 1e-3)[..., None], p).astype(np.float32)
    ok = known & ~art
    no = (den == 0) & ~known                    # nothing to borrow
    # each painted area is continued from itself, not from the metal around it
    areas = [(0, 0, W, H), (90, 902, 1922, 1183), (596, 50, 1402, 126)]
    if name == "trait":
        areas = [(0, 0, W, H), (166, 916, 1862, 1183), (596, 46, 1402, 132), (46, 262, 124, 1030), (1902, 262, 1980, 1030)]
    for a, b, c, d in areas:
        s = np.s_[b:d, a:c]
        base = smooth_fill(p[s].astype(np.float32), ok[s])
        fill[s][no[s]] = base[no[s]]
    corr = smooth_fill(np.clip(p.astype(np.float32) - fill, -60, 60), ok & (den > 0) if name != "trait" else ok)
    corr[no] = 0
    m = cv2.GaussianBlur(cv2.dilate(hole, np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 1.2)[..., None]
    out = p * (1 - m) + (fill + corr) * m
    if name != "trait":     # faint outlines of the ribbon's word: the paint there is smooth
        poly = np.zeros((H, W), np.uint8)
        cv2.fillConvexPoly(poly, np.array([(1700, 74), (1768, 74), (1932, 236), (1932, 306)], np.int32), 1)
        w = cv2.GaussianBlur((poly * hole).astype(np.float32), (0, 0), 3)[..., None]
        k = poly.astype(np.float32)
        b = cv2.GaussianBlur(out * k[..., None], (0, 0), 9) / np.maximum(cv2.GaussianBlur(k, (0, 0), 9), 0.05)[..., None]
        out = out * (1 - w) + b * w
    # credits bar: continue the clean middle stretch to both sides
    bx0, by0, bx1, by1 = BAR
    a, b = CLEAN[0] + 10, CLEAN[1] - 10
    n = b - a
    mid = out[by0:by1, a:b].copy()
    level = mid.mean(1, keepdims=True)
    for x in range(bx0, bx1):
        if not a <= x < b:
            t = (x - a) % (2 * n)
            out[by0:by1, x] = level[:, 0] + (mid[:, t if t < n else 2 * n - 1 - t] - level[:, 0])
    out = np.clip(out + 0.5, 0, 255).astype(np.uint8)
    save(out, os.path.join(WORK, f"ls_{name}.png"))
    write_jpg(under_art(out, alpha, 1), os.path.join(OUT, f"{name}.jpg"))
    return f"{name}: borrowed {int((~known & (den > 0) & ~art).sum())} px, interpolated {int((no & ~art).sum())} px"


if __name__ == "__main__":
    cv2.setNumThreads(2)
    save(load(os.path.join(WORK, "alpha_landscape.png"), "L"), os.path.join(OUT, "alpha.png"))
    save(load(os.path.join(WORK, "alpha_trait.png"), "L"), os.path.join(OUT, "alpha_trait.png"))
    with ProcessPoolExecutor(6) as ex:
        for r in ex.map(finish, NAMES):
            print(r, flush=True)
