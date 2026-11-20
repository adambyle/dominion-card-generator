"""Fit the text-box coloring model.

The text box is the neutral (Action) parchment N shifted toward a color:
    box = N + W(x, y) * shift
(an additive shift keeps the parchment texture exactly as strong as on Action cards, and lets
channels get brighter as well as darker, like the real edges do)
W is a vignette: 1 at the box edges, decaying with distance d from the edge,
    W = floor + (1 - floor) * exp(-d / L)
so colors sit along the edges and fade toward a paler center. Each color has a `shift` (RGB at
full strength), a `floor` (how much tint reaches the center) and a decay length L.

Two-color boxes come in two styles (Dominion uses both; the editor lets the user pick):
  edge: the tint stays on the edges; color 1 on the upper part, color 2 on the lower part,
        switching halfway down the sides; the center stays neutral   (Mill, Astrolabe, Crown)
  fill: a two-tone box: the upper part filled with color 1, the lower part with color 2
                                                                     (Tunnel, Fool's Gold, Humble Castle)
Night replaces N with a dark parchment; another color then tints only its edges (Ghost Town).

    python tools/extract/box.py   -> research/out/extract/box.json  (merged into colors.json by export.py)
"""
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, H, W, WORK, has_layout_extras, load, lum, portrait_scans, resolve_colors
from plates import blue_night

RECT = (75, 1075, 1185, 1765)  # text-box parchment, proof space
SOFT = 25                      # corner rounding of the distance field
COLORS = ["treasure", "duration", "reaction", "victory", "reserve"]
SIDE = {"y0": 1340, "y1": 1490}   # where the edges switch from color 1 to color 2 (measured)
FILL = {"y0": 1350, "y1": 1470, "strength": 0.7}
EDGE_FLOOR = 0.0
# default style per (color 1, color 2), from the scans; anything else defaults to "edge"
FILL_PAIRS = [["treasure", "victory"], ["duration", "victory"], ["treasure", "reaction"],
              ["victory", "reaction"], ["duration", "reaction"], ["action", "reaction"]]


def distance_field():
    x0, y0, x1, y1 = RECT
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dx = np.minimum(xx - x0, x1 - xx)
    dy = np.minimum(yy - y0, y1 - yy)
    d = -SOFT * np.log(np.exp(-np.clip(dx, -50, 2000) / SOFT) + np.exp(-np.clip(dy, -50, 2000) / SOFT))
    return np.clip(d, 0, None)


def neutral():
    return load(os.path.join(ASSETS, "frame_action.png"))[..., :3].astype(np.float32)


def ratio_profile(files, base, d, label_box, step=10, dmax=400):
    """Median of (scan - base) per distance bin over all files, ignoring ink and symbols.
    (Name kept from the multiplicative version; it now returns differences.)"""
    bins = [[] for _ in range(dmax // step)]
    bsm = cv2.GaussianBlur(base, (0, 0), 3)
    Lbase = lum(base.astype(np.uint8)).astype(np.float32)
    for f in files:
        raw = load(f)
        # ink and symbols, found on the unblurred scan, with a generous margin (anti-aliasing)
        Lr = lum(raw).astype(np.float32)
        sat = raw.max(-1).astype(np.float32) - raw.min(-1)
        ink = (np.abs(Lr - Lbase) > 55) | (sat > 110)
        ink = cv2.dilate(ink.astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
        o = cv2.GaussianBlur(raw.astype(np.float32), (0, 0), 3)
        r = o - bsm
        ok = label_box & ~ink & (np.abs(r).max(-1) < 110) & (d >= 6)
        ok[::2] = False  # subsample rows
        for i in range(len(bins)):
            sel = ok & (d >= i * step) & (d < (i + 1) * step)
            if sel.any():
                bins[i].append(r[sel])
    prof = np.array([np.median(np.concatenate(b), axis=0) if b else [np.nan] * 3 for b in bins])
    centers = np.arange(len(bins)) * step + step / 2
    return centers, prof


def weight(d, floor, L, plateau):
    """Vignette weight: full strength for `plateau` px from the edge, then exponential decay."""
    return floor + (1 - floor) * np.exp(-np.maximum(d - plateau, 0) / L)


def fit_vignette(centers, prof):
    """Grid-search L, floor and plateau; the RGB shift by least squares."""
    ok = ~np.isnan(prof).any(1)
    c, p = centers[ok], prof[ok]
    best = None
    for plateau in range(0, 81, 10):
        for L in range(30, 305, 5):
            for floor in np.arange(0, 0.61, 0.02):
                w = weight(c, floor, L, plateau)
                gm1 = (p * w[:, None]).sum(0) / (w * w).sum()
                err = ((p - w[:, None] * gm1) ** 2).sum()
                if best is None or err < best[0]:
                    best = (err, L, float(floor), plateau, gm1)
    err, L, floor, plateau, gm1 = best
    return {"L": L, "floor": round(floor, 3), "plateau": plateau,
            "shift": [round(float(v), 2) for v in gm1], "err": float(err)}


def shift_field(files, base, label_box, sigma=40, down=4):
    """Smooth 2D color shift (scan - base) over the text box, ink masked, holes filled by
    normalized Gaussian smoothing. Returned at full size."""
    Lbase = lum(base.astype(np.uint8)).astype(np.float32)
    num = np.zeros((H, W, 3), np.float32)
    den = np.zeros((H, W), np.float32)
    for f in files:
        raw = load(f)
        Lr = lum(raw).astype(np.float32)
        sat = raw.max(-1).astype(np.float32) - raw.min(-1)
        ink = (np.abs(Lr - Lbase) > 55) | (sat > 110)
        ink = cv2.dilate(ink.astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
        ok = label_box & ~ink
        num += np.where(ok[..., None], raw.astype(np.float32) - base, 0)
        den += ok
    h, w = H // down, W // down
    n = cv2.resize(num, (w, h), interpolation=cv2.INTER_AREA)
    dn = cv2.resize(den, (w, h), interpolation=cv2.INTER_AREA)
    s = sigma / down
    n = cv2.GaussianBlur(n, (0, 0), s)
    dn = cv2.GaussianBlur(dn, (0, 0), s)
    field = n / np.maximum(dn, 1e-3)[..., None]
    return cv2.resize(field, (W, H), interpolation=cv2.INTER_CUBIC)


def night_lut(files, base, label_box):
    """Dark Night parchment as a function of the neutral parchment's luminance."""
    Lb = lum(base.astype(np.uint8))
    acc = [[] for _ in range(256)]
    for f in files:
        o = load(f).astype(np.float32)
        ok = label_box & (lum(o.astype(np.uint8)) < 110)  # drop the white text
        for v in range(256):
            sel = ok & (Lb == v)
            if sel.sum() > 20:
                acc[v].append(np.median(o[sel], axis=0))
    lut = np.full((256, 3), np.nan)
    for v in range(256):
        if acc[v]:
            lut[v] = np.median(np.array(acc[v]), axis=0)
    idx = np.arange(256)
    for ch in range(3):
        good = ~np.isnan(lut[:, ch])
        lut[:, ch] = np.interp(idx, idx[good], lut[good, ch])
    # smooth: the dark parchment should keep texture, not add noise
    lut = cv2.GaussianBlur(lut.astype(np.float32).reshape(256, 1, 3), (1, 0), sigmaX=0, sigmaY=4).reshape(256, 3)
    return lut


if __name__ == "__main__":
    base = neutral()
    d = distance_field()
    label = load(os.path.join(ASSETS, "regions.png"), "L")
    box = label == 4
    scans = [(f, c) for f, c in portrait_scans() if not has_layout_extras(c)]
    out = {"rect": RECT, "soft": SOFT, "side": SIDE, "fill": FILL, "edgeFloor": EDGE_FLOOR,
           "fillPairs": FILL_PAIRS, "colors": {}}
    Ls = []
    for col in COLORS:
        files = [(f, c["set"]) for f, c in scans if resolve_colors(c["types"]) == (col, None, False)]
        # Each set's printing is internally consistent but sets differ in tint. Averaging them per
        # channel gives a muddy color no printing has, so take each printing's measured profile
        # (color shift vs distance from the box edge) and use the middle one by edge brightness.
        cands = []
        for st in sorted({s_ for _, s_ in files}):
            centers, p = ratio_profile([f for f, s_ in files if s_ == st], base, d, box)
            if np.isnan(p[:4]).any():
                continue
            # fill gaps, then smooth lightly along the distance axis
            for ch in range(3):
                good = ~np.isnan(p[:, ch])
                p[:, ch] = np.interp(centers, centers[good], p[good, ch])
            p = cv2.GaussianBlur(p.astype(np.float32).reshape(-1, 1, 3), (1, 0), sigmaX=0, sigmaY=1.5).reshape(-1, 3)
            edge = p[:4].mean(0)
            cands.append((float(0.299 * edge[0] + 0.587 * edge[1] + 0.114 * edge[2]), st, p))
        cands.sort(key=lambda t: t[0])
        _, st, prof = cands[len(cands) // 2]
        # pool every card whose printing matches the chosen one (more cards = better coverage
        # under the text), judged by the edge tint
        def edge_tint(f):
            raw = load(f).astype(np.float32)
            sel = box & (d >= 6) & (d < 40)
            return np.median((raw - base)[sel], axis=0)
        tints = {f: edge_tint(f) for f, _ in files}
        ref = np.median([tints[f] for f, s_ in files if s_ == st], axis=0)
        set_files = [f for f, _ in files if np.abs(tints[f] - ref).max() < 16]
        print(f"          pooled {len(set_files)} cards with the {st} printing's tint")
        field = shift_field(set_files, base, box)
        center = np.median(field[1300:1560, 400:860].reshape(-1, 3), axis=0)
        edge = np.median(field[(d < 30) & box], axis=0)
        fname = f"fields/{col}_box.png"
        small = cv2.resize(field, (W // 8, H // 8), interpolation=cv2.INTER_AREA)
        cv2.imwrite(os.path.join(ASSETS, fname), np.clip(small[..., ::-1] + 128.5, 0, 255).astype(np.uint8))
        out["colors"][col] = {"set": st, "field": fname, "center": np.round(center, 1).tolist(),
                              "edge": np.round(edge, 1).tolist(), "step": 10,
                              "profile": np.round(prof, 1).tolist()}
        print(f"{col:9s} printings={[c_[1] for c_ in cands]} -> {st}: edge {np.round(prof[1]).tolist()} center {np.round(prof[-1]).tolist()}")
        Ls.append(80)
    out["L"] = int(np.median(Ls))
    # Night: dark parchment from the neutral-black printings
    night_files = [f for f, c in scans if resolve_colors(c["types"])[2] and not blue_night(f)
                   and resolve_colors(c["types"])[0] in ("night", "action")]
    lut = night_lut(night_files, base, box)
    out["night"] = {"lut": np.round(lut).astype(int).tolist()}
    # Night + another color: how strongly that color tints the dark edges (from Night-Duration)
    nd = [f for f, c in scans if resolve_colors(c["types"]) == ("duration", None, True)]
    dark = lut[lum(base.astype(np.uint8))]
    centers, prof = ratio_profile(nd, dark, d, box)
    dp = np.array(out["colors"]["duration"]["profile"])
    g = dp - np.array(out["colors"]["duration"]["center"])  # edge-only part of the Duration tint
    okp = ~np.isnan(prof).any(1)
    k = float((prof[okp] * g[okp]).sum() / (g[okp] ** 2).sum())
    out["night"]["edgeStrength"] = round(k, 3)
    print("night files", [os.path.basename(f) for f in night_files], "edge strength", round(k, 3), "L", out["L"])
    json.dump(out, open(os.path.join(WORK, "box.json"), "w"))
