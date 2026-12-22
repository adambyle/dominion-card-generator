"""Finish the stacked plates: mask leftover ink, fill the holes with the same paint from Action.

    python tools/extract/fill.py        -> research/out/extract/plate_<color>.png   (~20 s)

A hole is filled with the Action plate (moved to this color's outline, tone-mapped onto this
color) plus a smooth correction that makes it meet the surroundings, so the paint texture
continues through it. Action's own holes come from
an earlier, hand-checked Action frame (seed/frame_action.png).
"""
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ART, H, SEED, W, WORK, load, save
from stack import REFERENCE, apply_tone, fit_tone, shifted

COIN = (143, 1853, 86)
CORNERS = [(136, 135, 84), (1115, 135, 84)]
ICON = (1085, 1790, 1216, 1912)
CREDITS = (58, 1932, 1202, 2004)
# colors whose stains are painted differently from Action's: holes take their own banner's grain
OWN_GRAIN = {"duration", "reaction", "victory", "night"}
INTERIOR = {"title": (30, 40, 1230, 225), "type": (30, 1780, 1230, 1926)}
BOX = (75, 1085, 1185, 1765)


def disc(m, c):
    cv2.circle(m, c[:2], c[2], 1, -1)


def rect(m, r, v=1):
    m[r[1]:r[3], r[0]:r[2]] = v


def leftover_ink(p, night=False):
    """Text / symbols that survived the median: black (white on Night) inside the banners, and
    anything far from the parchment in the text box."""
    out = np.zeros((H, W), np.uint8)
    for x0, y0, x1, y1 in ((90, 88, 1170, 190), (225, 1810, 1190, 1896)):
        a = p[y0:y1, x0:x1]
        out[y0:y1, x0:x1] = a.min(-1) > 135 if night else a.max(-1) < 78
    x0, y0, x1, y1 = 110, 1110, 1150, 1755
    a = p[y0:y1, x0:x1]
    small = cv2.medianBlur(cv2.resize(a, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_NEAREST), 17)
    d = cv2.absdiff(a, cv2.resize(small, a.shape[1::-1], interpolation=cv2.INTER_LINEAR)).max(-1)
    out[y0:y1, x0:x1] = d > 55
    big = cv2.morphologyEx(out, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return cv2.dilate(big, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)))


def silhouette_shift(action, p, y0, y1):
    """(dx, dy) moving Action's banner outline onto this color's (columns free of coin and icon)."""
    paint = lambda a: 0.45 * np.median(a[90:180, 70:300].max(-1))
    f = lambda a: (cv2.GaussianBlur(a.max(-1), (0, 0), 1.0) > paint(a)).astype(np.float32)
    A, B = f(action), f(p)[y0:y1, 240:1060]
    best = min((float(np.abs(A[y0 - dy:y1 - dy, 240 - dx:1060 - dx] - B).mean()), abs(dx) + abs(dy), dx, dy)
               for dy in range(-9, 10) for dx in range(-3, 4))
    return -best[2], -best[3]


def borrow_grain(out, hole, zone):
    """Paint texture for holes in a banner: the fine detail of the same banner a stretch to the side."""
    x0, y0, x1, y1 = zone
    a = out[y0:y1, x0:x1].astype(np.float32)
    h = hole[y0:y1, x0:x1] > 0
    k = (~h).astype(np.float32)
    s = 14
    low = cv2.GaussianBlur(a * k[..., None], (0, 0), s) / np.maximum(cv2.GaussianBlur(k, (0, 0), s), 0.02)[..., None]
    hp = a - low
    todo = h.copy()
    res = np.zeros_like(a)
    for off in (150, -150, 210, -210, 290, -290, 380, -380, 480, -480, 600, -600, 760, -760):
        src = np.roll(hp, off, 1)
        ok = np.roll(~h, off, 1)
        ok[:, :off] = False if off > 0 else ok[:, :off]
        if off < 0:
            ok[:, off:] = False
        take = todo & ok
        res[take] = src[take]
        todo &= ~take
    m = cv2.GaussianBlur(h.astype(np.float32), (0, 0), 1.5)
    hh, ww = m.shape
    ramp = lambda n: np.clip(np.minimum(np.arange(n), n - 1 - np.arange(n)) / 16, 0, 1).astype(np.float32)
    m *= ramp(hh)[:, None] * ramp(ww)[None]
    fine = a - cv2.GaussianBlur(a, (0, 0), 5)
    out[y0:y1, x0:x1] = np.where(h[..., None], a - 0.7 * fine * m[..., None] + np.clip(res, -70, 40) * m[..., None], a)


def smooth_fill(v, known):
    """Smooth interpolation of v (h,w,3) from `known` pixels, coarse scales where nothing is near."""
    out = np.zeros(v.shape, np.float32)
    left = np.ones(known.shape, np.float32)
    k = known.astype(np.float32)
    size = k.shape[::-1]
    for s, f in ((4, 1), (10, 2), (24, 4), (60, 8), (150, 16)):     # wide blurs at reduced scale
        vk = cv2.resize(np.dstack([v * k[..., None], k]), (size[0] // f, size[1] // f), interpolation=cv2.INTER_AREA)
        b = cv2.resize(cv2.GaussianBlur(vk, (0, 0), s / f), size, interpolation=cv2.INTER_LINEAR)
        w = b[..., 3]
        m = b[..., :3] / np.maximum(w, 1e-4)[..., None]
        c = np.clip(w / 0.15, 0, 1) * left
        out += m * c[..., None]
        left -= c
    return out / np.maximum(1 - left, 1e-3)[..., None]


def finish(name, action):
    z = np.load(os.path.join(WORK, f"st_{name}.npz"))
    p = z["plate"].copy()
    second = (z["n"] == 0) & (z["altn"] > 0)
    p[second] = z["alt"][second]
    hole = ((z["n"] == 0) & (z["altn"] == 0)).astype(np.uint8)
    disc(hole, COIN)
    rect(hole, ICON)
    if name == "treasure":
        for c in CORNERS:
            disc(hole, c)
    hole |= leftover_ink(p, name == "night")
    hole = cv2.dilate(hole, np.ones((3, 3), np.uint8))
    art = np.zeros((H, W), bool)
    rect(art, ART, True)
    if name == "action":
        src, shift = load(os.path.join(SEED, "frame_action.png")).copy(), {}
        for x0, y0, x1, y1 in ((90, 88, 1170, 200), (60, 1805, 1200, 1900)):    # dark specks left in it
            q = np.s_[y0:y1, x0:x1]
            m = cv2.medianBlur(src[q], 11)
            speck = (m.max(-1).astype(int) - src[q].max(-1) > 45).astype(np.uint8)
            src[q] = np.where(cv2.dilate(speck, np.ones((5, 5), np.uint8))[..., None] > 0, m, src[q])
    else:
        src = action
        shift = {"title": silhouette_shift(action, p, 30, 110), "type": silhouette_shift(action, p, 1890, 1932)}
    fill = src.copy()
    sel = np.zeros((H, W), bool)
    sel[::3, ::3] = True
    known = hole == 0
    zones = {**INTERIOR, "box": BOX, "rest": (0, 0, W, H)}
    for zone in ("rest", "box", "title", "type"):
        x0, y0, x1, y1 = zones[zone]
        s = src
        if zone in shift and shift[zone] != (0, 0):
            s = shifted(src, *shift[zone])
        q = np.s_[y0:y1, x0:x1]
        ok = (sel & known & ~art)[q]
        C, _ = fit_tone(s[q], p[q], ok)
        fill[q] = apply_tone(s[q], C)
    d = p.astype(np.float32) - fill
    corr = smooth_fill(np.clip(d, -60, 60), known & ~art)
    soft = cv2.GaussianBlur(cv2.dilate(hole, np.ones((5, 5), np.uint8)).astype(np.float32), (0, 0), 1.5)[..., None]
    out = p * (1 - soft) + (fill + corr) * soft
    if name in OWN_GRAIN:
        band = np.clip(out, 0, 255)
        for zone in ((30, 58, 1225, 208), (70, 1790, 1200, 1914)):
            borrow_grain(band, hole, zone)
        out = band
    # the margin under the banner is black
    x0, y0, x1, y1 = CREDITS
    out[y0:y1, x0:x1] = np.minimum(out[y0:y1, x0:x1], 0)
    out = np.clip(out + 0.5, 0, 255).astype(np.uint8)
    save(out, os.path.join(WORK, f"plate_{name}.png"))
    print(f"{name:9s} outline vs Action: {shift}", flush=True)
    return out


if __name__ == "__main__":
    action = finish("action", None)
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(lambda n: finish(n, action), [n for n in REFERENCE if n != "action"]))
