"""Text-box overlays: the Heirloom scroll and the Traveller arrow.

    python tools/extract/overlays.py   -> assets/portrait/heirloom.png, traveller.png  (~20 s)

Both come from comparing scans with the blank card of the same color, over the cards that have
them, stored as an RGBA patch with its position in plates.json.
"""
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, H, REF, W, WORK, load, resolve_colors, cards_by_file
from fill import smooth_fill
from register import load_reg
from stack import apply_tone, fit_tone

HEIRLOOM = ["Cemetery", "Fool", "Pixie", "Pooka", "Secret Cave", "Shepherd", "Tracker"]
TRAVELLER = ["Page", "Treasure Hunter", "Warrior", "Hero", "Peasant", "Soldier", "Fugitive", "Disciple"]


def matched(names, rows, skip, raw=False):
    """Scans tone-mapped onto their plate, and the plates; rows of interest only."""
    by = cards_by_file()
    out = []
    for n in names:
        c1, _, _ = resolve_colors(by[n + ".jpg"]["types"])
        p = load(os.path.join(WORK, f"plate_{c1}.png"))
        a = load_reg(os.path.join(REF, n + ".jpg"))
        sel = np.zeros((H, W), bool)
        sel[1075:1935:3, 20:1240:3] = True
        x0, y0, x1, y1 = skip
        sel[y0:y1, x0:x1] = False
        C, good = fit_tone(a, p, sel)
        out.append((n, (a if raw else apply_tone(a, C))[rows[0]:rows[1]].astype(np.float32), p[rows[0]:rows[1]].astype(np.float32), round(good, 2)))
    print([(n, g) for n, _, _, g in out])
    return out


def write(name, rgba, x0, y0):
    a = rgba[..., 3]
    ys, xs = np.nonzero(a > 2)
    bx0, by0, bx1, by1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    Image.fromarray(np.clip(rgba[by0:by1, bx0:bx1] + 0.5, 0, 255).astype(np.uint8), "RGBA").save(os.path.join(ASSETS, name + ".png"))
    return {"file": name + ".png", "x": int(x0 + bx0), "y": int(y0 + by0), "w": int(bx1 - bx0), "h": int(by1 - by0)}


def heirloom():
    """The scroll lies over the parchment and behind the type banner, so it ends at the banner's
    upper edge. One print run (Nocturne), so its paint is taken as scanned."""
    y0, y1 = 1660, 1812
    names = [n for n in HEIRLOOM if n != "Cemetery"]        # the same background: white banner
    ms = matched(names, (y0, y1), (0, y0, W, y1))
    S = np.stack([m[1] for m in ms])
    R = np.stack([m[1] for m in matched(names, (y0, y1), (0, y0, W, y1), raw=True)])
    dark = np.stack([cv2.dilate((r.max(-1) < 100).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0 for r in R])
    inside = np.zeros(S.shape[1:3], bool)
    inside[1698 - y0:1786 - y0, 180:1090] = True            # the name (italic), wherever it is dark
    F = np.nanmedian(np.where((dark & inside)[..., None], np.nan, R), 0)
    hole = np.isnan(F).any(-1)
    F[hole] = smooth_fill(np.nan_to_num(F).astype(np.float32), ~hole)[hole]
    B, A = ms[0][2], np.median(S, 0)
    diff = np.abs(cv2.GaussianBlur(A, (0, 0), 0.6) - cv2.GaussianBlur(B, (0, 0), 0.6)).max(-1)
    a = np.clip((diff - 14) / 30, 0, 1)
    # above the type banner (the parchment's lower edge), or on its curled ends where changed
    box = load(os.path.join(ASSETS, "box.png"), "L")[y0:y1] > 127
    edge = np.array([box[:, x].nonzero()[0].max(initial=0) if 140 < x < 1100 else 0 for x in range(W)])
    x = np.arange(W)
    ok = (edge > 90) & (x > 240)
    edge = np.interp(x, x[ok], edge[ok])
    yy = np.arange(y1 - y0)[:, None]
    solid = cv2.morphologyEx((a > 0.5).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((21, 21), np.uint8))
    solid[yy[:, 0] > edge.max()] = 0
    mid = (x > 60) & (x < 1200)
    solid[(yy > edge[None] + 1) & mid[None]] = 0
    _, lab, st, _ = cv2.connectedComponentsWithStats(solid)
    big = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
    core = cv2.erode(big, np.ones((7, 7), np.uint8)) > 0
    near = cv2.dilate(big, np.ones((5, 5), np.uint8)) > 0
    a = np.where(core, 1, np.where(near, a, 0))
    a[(yy <= edge[None] + 1) & (yy > edge[None] - 6) & mid[None] & (big > 0)] = 1
    a[(yy > edge[None] + 1) & mid[None]] = 0
    white = (F.max(-1) > 110) & (F.max(-1) - F.min(-1) < 48) & ~mid[None]     # the banner's own curled ends
    a[cv2.dilate(white.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0] = 0
    a = cv2.GaussianBlur(a.astype(np.float32), (0, 0), 0.7)
    return write("heirloom", np.dstack([F, a * 255]), 0, y0)


def traveller():
    y0, y1 = 1070, 1800
    ms = matched(TRAVELLER, (y0, y1), (320, 1080, 960, 1790))
    D = []
    for _, s, p, _ in ms:
        d = s - p
        ink = cv2.dilate((s.max(-1) < 0.62 * p.max(-1)).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        sym = cv2.dilate(((s.max(-1) - s.min(-1)) > 60).astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
        d[ink | sym] = np.nan
        D.append(d.mean(-1))
    d = np.nanmedian(np.stack(D), 0)
    hole = np.isnan(d)
    print("arrow holes", int(hole.sum()))
    d = np.where(hole, smooth_fill(np.nan_to_num(d)[..., None].astype(np.float32).repeat(3, 2), ~hole)[..., 0], d)
    # the arrow is mirror-symmetric: average both halves
    best = min((float(np.abs(d[150:650, c - 250:c] - d[150:650, c:c + 250][:, ::-1]).mean()), c) for c in range(590, 671))
    c = best[1]
    print("axis", best)
    half = 260
    sub = d[:, c - half:c + half]
    sub = (sub + sub[:, ::-1]) / 2
    sub = cv2.medianBlur(sub.astype(np.float32), 5)
    sub[np.abs(sub) < 3] = 0
    # the arrow's face is flat: its level away from the text everywhere inside
    face = cv2.erode((cv2.medianBlur((sub > 6).astype(np.uint8), 15)), np.ones((13, 13), np.uint8)) > 0
    print("face", np.percentile(sub[face], (10, 50, 90)).round(1))
    sub[face] = np.median(sub[face])
    P = 190.0
    a = np.where(sub > 0, sub / (255 - P), -sub / P)
    m = (np.abs(sub) > 5).astype(np.uint8)
    _, lab, st, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)))
    a[cv2.dilate((lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8), np.ones((5, 5), np.uint8)) == 0] = 0
    v = np.where(sub > 0, 255.0, 0.0)
    return write("traveller", np.dstack([v, v, v, np.clip(a, 0, 1) * 255]), c - half, y0)


if __name__ == "__main__":
    f = os.path.join(ASSETS, "plates.json")
    spec = json.load(open(f))
    spec["overlays"] = {"heirloom": heirloom(), "traveller": traveller()}
    json.dump(spec, open(f, "w"), indent=1)
    print(spec["overlays"])
