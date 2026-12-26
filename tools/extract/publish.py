"""Write the portrait frame assets the app loads, from the finished plates.

    python tools/extract/publish.py    (after stack.py, fill.py, matte.py; ~40 s)

assets/portrait/
  plates/<color>.jpg   the blank card of that color, frame colors continued under the art window
  alpha_a.png / alpha_b.png   opacity over the art window for the two banner layouts in use
  split.png            how much of color 2 shows on the banners and ribbons
  box.png              where the text-box parchment shows (outside it: paper, metal, rods)
  fields/<color>_box.png      text-box tint relative to the Action box (two-color boxes)
  plates.json          which opacity each plate uses, box-mixing constants
"""
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, H, REF, SEED, W, WORK, load, save
from fill import leftover_ink, smooth_fill
from register import load_reg, read
from stack import REFERENCE, apply_tone, fit_tone, grain, placement, shifted

# opacity per color: (file, rows down). The banner silhouette is one painting; measured offsets.
ALPHA = {"action": ("a", 0), "treasure": ("a", 0), "victory": ("a", 1), "reserve": ("a", 0),
         "night": ("b", 0), "ruins": ("a", 0), "shelter": ("a", 0), "curse": ("a", 0),
         "duration": ("b", 0), "reaction": ("b", 2)}
BOX = (75, 1085, 1185, 1765)
SCALE = 8
SIDE = {"y0": 1340, "y1": 1490}   # where edge-tinted boxes pass from color 1 to color 2
NIGHT_EDGE = 0.42                # strength of the other color at the edges of a Night box (six Night - Duration scans)
# Two-color boxes, measured on the scans: which pairs are filled right to the center (the rest are
# tinted at the edges only), each color's flat tint over Action's parchment, and how much of color 2
# shows by row. Action-Victory follows the newest printings (Mill and Nobles 2021, Demesne 2024: edges),
# though the older scans are filled. The blend depends on color 1 (or on a Shelter below).
FILL_PAIRS = [["treasure", "victory"], ["duration", "victory"], ["reserve", "victory"],
              ["treasure", "reserve"], ["treasure", "reaction"], ["victory", "reaction"],
              ["duration", "reaction"], ["action", "reaction"], ["action", "shelter"], ["reaction", "shelter"], ["victory", "shelter"]]
FILL = {"flat": {"treasure": [4, -12, -52], "duration": [4, -30, -67], "reaction": [-45, -27, -16], "victory": [-35, -9, -42], "reserve": [-13, -22, -49], "shelter": [8, -58, -62]},
        "ramp": {"action": [[1230, 0], [1290, 0.12], [1350, 0.2], [1410, 0.32], [1470, 0.59], [1530, 0.81], [1590, 0.91], [1690, 1]],
                 "shelter": [[1390, 0], [1410, 0.06], [1430, 0.28], [1450, 0.53], [1470, 0.66], [1510, 0.76], [1590, 0.86], [1690, 1]],
                 "other": [[1210, 0], [1270, 0.12], [1350, 0.29], [1410, 0.45], [1430, 0.64], [1450, 0.79], [1470, 0.94], [1490, 1]]}}


def plate(n):
    return load(os.path.join(WORK, f"plate_{n}.png"))


def alpha_for(color):
    f, dy = ALPHA[color]
    a = load(os.path.join(WORK, f"alpha_{'action' if f == 'a' else 'duration'}.png"), "L")
    out = a.copy()
    if dy:
        out[dy:940] = a[:940 - dy]
    return out


def without_notch(a):
    """A sliver between the left rod and the second twirl's tip was taken for art; no card shows any there."""
    out = a.copy()
    y0, y1, x0, x1 = 355, 392, 28, 64
    out[y0:y1, x0:x1] = cv2.morphologyEx(a, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))[y0:y1, x0:x1]
    return out


def without_smudges(a):
    """Below the ribbons there is only art between the rods, the same on both banner layouts; Duration's has
    leftovers of its cards' art there, Action's doesn't."""
    out = a.copy()
    out[875:1030, 50:1210] = alpha_for("action")[875:1030, 50:1210]
    return out


def clean_edges(p):
    """Victory's twirls without the yellow and purple pixels at their edges, left from the art behind them."""
    q = p.astype(np.int16)
    bad = (q.max(-1) - q.min(-1) > 14) & ((q[..., 1] - q[..., 0] < 10) | (q[..., 0] - q[..., 2] > 30)) & (q.max(-1) > 90)
    zone = np.zeros((H, W), bool)
    zone[340:600, 8:32] = zone[340:600, 60:112] = zone[360:600, 1138:1196] = zone[360:530, 1212:1252] = True
    zone[780:890, 1216:1252] = True
    return cv2.inpaint(p, (bad & zone).astype(np.uint8), 3, cv2.INPAINT_TELEA)


def clean_night(p):
    """Night's ribbons without the blue and purple left at their inner edges from the art behind them."""
    q = p.astype(np.int16)
    bad = cv2.dilate((q[..., 2] - q[..., 0] > 6).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    zone = np.zeros((H, W), bool)
    zone[232:900, 45:125] = zone[232:900, 1135:1200] = True
    out = cv2.inpaint(p, (zone & (bad | (alpha_for("night") <= 8))).astype(np.uint8), 3, cv2.INPAINT_TELEA)
    # the paint is neutral, only the rods are brown; the fill mixes the two where they meet
    grey = np.repeat(out.max(-1, keepdims=True), 3, -1)
    rod = np.zeros((H, W), bool)
    rod[:, 28:68] = rod[:, 1190:1226] = True
    return np.where((zone & ~rod)[..., None], grey, out).astype(np.uint8)


def split_mask():
    """Color 2 lies below one hand-drawn line on each banner; trace it from the two-color cards."""
    v = np.load(os.path.join(WORK, "split_med.npy"))
    out = np.zeros((H, W), np.float32)
    yy = np.arange(H, dtype=np.float32)[:, None]
    for y0, y1, skip in ((40, 205, ()), (1795, 1905, ((56, 226),))):
        b = np.nan_to_num(np.clip(v[y0:y1], 0, 1), nan=0.5)
        # best step position per column: cost of calling rows < k color 1 and rows >= k color 2
        up = np.vstack([np.zeros((1, W)), np.cumsum(b, 0)])
        dn = np.vstack([np.cumsum((1 - b)[::-1], 0)[::-1], np.zeros((1, W))])
        yb = (up + dn).argmin(0).astype(np.float32) + y0
        # half-coverage row inside the edge pixel
        ok = np.zeros(W, bool)
        ok[24 if y0 < 1000 else 16:1236] = True
        for a, c in skip:
            ok[a:c] = False
        x = np.arange(W)
        med = np.array([np.median(yb[max(0, i - 4):i + 5]) for i in range(W)])
        ok &= np.abs(yb - med) < 4
        yb = np.interp(x, x[ok], yb[ok])
        yb = cv2.GaussianBlur(yb.astype(np.float32)[None], (0, 0), 1.2)[0]
        m = np.clip((yy - yb[None]) / 3.0 + 0.5, 0, 1)
        r0, r1 = (0, 232) if y0 < 1000 else (1768, H)
        out[r0:r1] = m[r0:r1]
        if y0 < 1000:   # beside the art, ribbons and rods of color 1 follow at row 220; over it the wavy edge ends the banner
            beside = alpha_for("action")[231] >= 128
            out[r0:r1, beside] *= np.clip((221.5 - yy[r0:r1]) / 3, 0, 1)
    # ribbons: whole pieces in one color
    r = np.nan_to_num(np.clip(v[232:950], 0, 1), nan=0.0)
    r = cv2.GaussianBlur(cv2.medianBlur((r * 255).astype(np.uint8), 9), (0, 0), 1.2).astype(np.float32) / 255
    r = np.clip((r - 0.35) / 0.3, 0, 1)
    r[:, 110:1150] = 0
    out[232:950] = r
    # the flaps above the type banner belong to color 1
    return (out * 255 + 0.5).astype(np.uint8)


def recolored(action, scan, rows, weight=None):
    """The Action plate tone-mapped onto the paint of one scan inside `rows` (few-sample colors)."""
    y0, y1 = rows
    ga, g = grain(action), grain(scan)
    dx, dy, v = placement(ga, g, (70, y0, 1190, y1))
    s = shifted(scan, dx, dy) if v > 0.2 else scan
    ink = leftover_ink(s)
    sel = np.zeros((H, W), bool)
    sel[y0:y1:2, 60:1200:2] = True
    if weight is not None:
        sel &= weight
    return s, sel & (ink == 0), (dx, dy, round(v, 2))


def box_mask():
    """The parchment: the old box region, with its lower border (against the type banner and its
    flaps) traced from the two-color cards, where the box is color 2 and the paper color 1."""
    v = np.load(os.path.join(WORK, "split_med.npy"))
    old = load(os.path.join(SEED, "regions.png"), "L")
    m = (old == 4).astype(np.float32)
    low = np.nan_to_num(np.clip(v[1720:1812, 60:1200], 0, 1), nan=0.0)
    low = cv2.medianBlur((low * 255).astype(np.uint8), 5)
    fg = (low > 140).astype(np.uint8)
    _, lab, st, _ = cv2.connectedComponentsWithStats(fg)
    fg = lab == lab[10, 570]
    # the coin's rim covers the edge at the left: continue the border level there
    top = 1812 - 1720
    edge = np.array([fg[:, x].nonzero()[0].max(initial=0) + 1 for x in range(1140)])
    good = edge[190:260]
    for x in range(75, 190):
        fg[:, x] &= np.arange(top) < np.median(good) + 1
    m[1720:1812] = 0
    m[1720:1812, 60:1200] = fg
    m[1812:] = 0
    return cv2.GaussianBlur(m, (0, 0), 0.7)


def flaps(action):
    """The banner's curls over the text box and beside the rods, by brightness: paper is brighter
    than the box's parchment (0..1, soft)."""
    v = cv2.GaussianBlur(action, (0, 0), 0.8).min(-1)
    near = np.zeros((H, W), bool)
    near[1690:1830, :210] = near[1690:1830, 1050:] = True
    beside = np.zeros((H, W), bool)
    beside[:, :62] = beside[:, 1200:] = True
    cand = near & (v > np.where(beside, 90, 198))
    _, lab = cv2.connectedComponents(cand.astype(np.uint8), connectivity=8)
    keep = np.unique(lab[cand & (v > 222)])
    m = cand & np.isin(lab, keep[keep > 0])
    m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    return cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.8)


def paper_box(action):
    return box_mask() * (1 - flaps(action))


def paint_mask(action):
    """The colorable paper (banners, ribbons, flaps) of the Action layout, soft-edged."""
    m = np.isin(load(os.path.join(SEED, "regions.png"), "L"), (1, 2, 3)).astype(np.float32)
    m = np.maximum(cv2.GaussianBlur(m, (0, 0), 0.8), flaps(action))
    # the wooden rods, which the old regions partly count as paper
    a = cv2.GaussianBlur(action, (0, 0), 1.5).astype(int)
    rod = (a[..., 0] - a[..., 2] > 22) & (a[..., 1] < 150)
    rod = cv2.morphologyEx(rod.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((15, 9), np.uint8)) > 0
    rod[:, 80:1180] = rod[:225] = rod[1770:] = False
    rod &= a.min(-1) < 130
    return m * (1 - cv2.GaussianBlur(rod.astype(np.float32), (0, 0), 0.8)) * (1 - paper_box(action))


def paint_tone(src, dst):
    """Tone map between two paints, held proportional toward black (too few dark samples)."""
    f = np.linspace(0, 1, 12)[:, None, None]
    k = slice(None, None, max(1, len(src) // 4000))
    a, b = src[k], dst[k]
    s = np.concatenate([src] + [np.repeat(a * v, 2, 0) for v in f[:-1, 0]])
    d = np.concatenate([dst] + [np.repeat(b * v, 2, 0) for v in f[:-1, 0]])
    return fit_tone(s, d, np.ones(len(s), bool))[0]


def shelter(action, split):
    src, dst = [], []
    diff = []
    for f in ("Necropolis", "Hovel", "Overgrown Estate"):
        im = load_reg(os.path.join(REF, f + ".jpg"))
        s, sel, info = recolored(action, im, (70, 205), split > 250)
        print("  shelter from", f, info)
        src.append(action[sel]); dst.append(s[sel])
        b = im[1640:1740, 140:1120].astype(np.float32) - action[1640:1740, 140:1120]
        diff.append(np.median(b.reshape(-1, 3), 0))
    C = paint_tone(np.concatenate(src), np.concatenate(dst))
    print("  box tint per card", [d.round().tolist() for d in diff])
    m = paint_mask(action)
    out = (action * (1 - m[..., None]) + apply_tone(action, C) * m[..., None]).astype(np.uint8)
    d = np.median(diff, 0)
    out = np.clip(out + d * paper_box(action)[..., None], 0, 255).astype(np.uint8)
    return out, d


def curse(action):
    s, sel, info = recolored(action, read(os.path.join(REF, "Curse.jpg")), (70, 205))
    print("  curse from Curse", info)
    C = paint_tone(action[sel], s[sel])
    m = paint_mask(action)
    return (action * (1 - m[..., None]) + apply_tone(action, C) * m[..., None]).astype(np.uint8)


def under_art(p, a, margin=3):
    """Continue the frame's own color under its soft edge and the art window."""
    solid = cv2.erode((a >= 250).astype(np.uint8), np.ones((margin, margin), np.uint8))
    dist, lab = cv2.distanceTransformWithLabels(1 - solid, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(solid)
    idx = np.zeros(lab.max() + 1, np.int64)
    idx[lab[ys, xs]] = ys * p.shape[1] + xs
    out = p.reshape(-1, 3)[idx[lab]].reshape(p.shape)
    far = np.clip((dist - 8) / 40, 0, 1)[..., None]
    out = out * (1 - far) + cv2.blur(out, (81, 81)) * far
    return np.where(solid[..., None] > 0, p, out).astype(np.uint8)


def write_jpg(a, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(a).save(path, quality=94, subsampling=0, optimize=True)


def box_field(name, p, action):
    x0, y0, x1, y1 = BOX
    d = np.zeros((H, W, 3), np.float32)
    known = np.zeros((H, W), bool)
    known[y0:y1, x0:x1] = True
    d[known] = p[known].astype(np.float32) - action[known]
    small = lambda a: cv2.resize(a, (W // SCALE, H // SCALE), interpolation=cv2.INTER_AREA)
    k = small(known.astype(np.float32))
    f = cv2.GaussianBlur(small(d), (0, 0), 1.6) / np.maximum(cv2.GaussianBlur(k, (0, 0), 1.6), 1e-3)[..., None]
    # hold the border value outside the box
    lx0, ly0, lx1, ly1 = x0 // SCALE + 1, y0 // SCALE + 1, x1 // SCALE - 1, y1 // SCALE - 1
    f = cv2.copyMakeBorder(f[ly0:ly1, lx0:lx1], ly0, H // SCALE - ly1, lx0, W // SCALE - lx1, cv2.BORDER_REPLICATE)
    save(np.clip(f + 128.5, 0, 255).astype(np.uint8), os.path.join(ASSETS, "fields", f"{name}_box.png"))
    c = f[1330 // 8:1520 // 8, 480 // 8:780 // 8].reshape(-1, 3).mean(0)
    ring = np.concatenate([f[ly0:ly1, lx0 + 1:lx0 + 4].reshape(-1, 3), f[ly0:ly1, lx1 - 4:lx1 - 1].reshape(-1, 3)])
    return {"field": f"fields/{name}_box.png", "center": np.round(c, 1).tolist(), "edge": np.round(np.median(ring, 0), 1).tolist()}


if __name__ == "__main__":
    P = {n: plate(n) for n in REFERENCE}
    split = split_mask()
    save(split, os.path.join(ASSETS, "split.png"))
    save((box_mask() * 255 + 0.5).astype(np.uint8), os.path.join(ASSETS, "box.png"))
    P["shelter"], sh = shelter(P["action"], split)
    P["curse"] = curse(P["action"])
    P["victory"], P["night"] = clean_edges(P["victory"]), clean_night(P["night"])
    save(without_notch(alpha_for("action")), os.path.join(ASSETS, "alpha_a.png"))
    save(without_smudges(alpha_for("duration")), os.path.join(ASSETS, "alpha_b.png"))
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(lambda n: write_jpg(under_art(P[n], alpha_for(n)), os.path.join(ASSETS, "plates", f"{n}.jpg")), P))
    boxes = {n: box_field(n, P[n], P["action"]) for n in ("treasure", "duration", "reaction", "victory", "reserve", "ruins", "shelter")}
    spec = {"plates": {n: {"alpha": f"alpha_{a}.png", "dy": dy} for n, (a, dy) in ALPHA.items()},
            "box": {"rect": BOX, "side": SIDE, "fill": FILL, "fillPairs": FILL_PAIRS,
                    "nightEdge": NIGHT_EDGE, "colors": boxes}}
    json.dump(spec, open(os.path.join(ASSETS, "plates.json"), "w"), indent=1)
    for n, b in boxes.items():
        print(n, b["center"], b["edge"])
