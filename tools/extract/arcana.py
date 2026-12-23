"""Arcana, from the previews: the Study plate, the purple Study banner, the Book and the set icon.

    python tools/extract/arcana.py   -> assets/landscape/study.jpg, alpha_study.png, assets/portrait/study.png (+ plates.json),
                                        assets/symbols/book.png, assets/icons/arcana.png (+ icons.json)  (~15 s)

Kept apart from the other steps, which need many scans of a color: here there are three of each. Needs the
Arcana scans in research/ref, and alpha_landscape.png in research/out/extract. Run it
again after publish.py or icons.py, which rewrite the two json files.
"""
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, REF, ROOT, WORK, load
from fill import smooth_fill
from icons import icon, locate_in
from publish import under_art, write_jpg
from register import REG, measure, read

STUDIES = ["Art of Memory", "Hunting", "Pottery"]
LEARNING = ["Archivist", "Footman", "Potter"]
PROJECTS = ["Cairn", "Coinage", "Expertise", "Geology", "Quadrangle"]
ACTIONS = ["Lab Rats", "Scribe", "Settlement", "Survey", "Witch's Tower"]
ELL = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))


def aligned(name, reg):
    """The scan in the reference frame. Its shift is stored for the dashboard."""
    f = name + ".jpg"
    _, r = measure(f)
    reg[f] = r
    a = read(os.path.join(REF, f))
    return cv2.warpAffine(a, np.array(r["M"], np.float64), a.shape[1::-1], flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)


def merged(scans, ink):
    """Median of what isn't ink; and where every scan has ink."""
    S = np.stack(scans).astype(np.float32)
    S[np.stack(ink)] = np.nan
    hole = np.isnan(S).all(0).any(-1)
    S[:, hole] = 0
    return np.nanmedian(S, 0), hole


def grain_fill(p, hole, paint, source):
    """Holes in `paint` continue the light and dark around them, with the grain of a clean piece (`source`:
    x0, y0, x1, y1) laid over it, mirrored at its ends."""
    base = smooth_fill(p.astype(np.float32), paint & ~hole)
    x0, y0, x1, y1 = source
    s = p[y0:y1, x0:x1]
    g = s - cv2.GaussianBlur(s, (0, 0), 12)
    H, W = p.shape[:2]
    tile = lambda n, m: np.abs((np.arange(n) + m) % (2 * m) - m).clip(0, m - 1)
    full = g[tile(H, y1 - y0)][:, tile(W, x1 - x0)]
    hole = hole & (cv2.dilate(paint.astype(np.uint8), ELL(17)) > 0)  # ink is taken with a margin, which may pass the edge
    m = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 1.5)[..., None]
    soft = cv2.GaussianBlur(base, (0, 0), 3)
    known = np.where(hole[..., None], soft + full, p)
    return known * (1 - m) + (soft + full) * m


def study_plate(scans):
    H, W = scans[0].shape[:2]
    rect = lambda *r: cv2.rectangle(np.zeros((H, W), np.uint8), r[:2], r[2:], 1, -1) > 0
    box, title = rect(92, 912, 1920, 1178), rect(640, 54, 1366, 122)
    ribbon = np.zeros((H, W), np.uint8)
    cv2.fillConvexPoly(ribbon, np.array([(1700, 74), (1768, 74), (1932, 236), (1932, 306)], np.int32), 1)
    ribbon = ribbon > 0
    box[1130:, :130] = box[1140:, 1900:] = False                    # the frame's curls
    ink = []
    for a in scans:
        v = a.astype(int)
        purple = np.abs(v - np.median(v[box], 0)).max(-1) < 62      # white letters and icon, and the coin
        bad = cv2.dilate(((~purple) & (box | title | ribbon)).astype(np.uint8), ELL(13)) > 0
        ink.append(bad)
    p, hole = merged(scans, ink)
    print("study: no clean scan for", int(hole.sum()), "px")
    clean = (110, 925, 360, 1165)                                   # left of every text
    for area in (box, title, ribbon):
        p = grain_fill(p, hole, area, clean)
    # credits bar: continue the clean middle stretch to both sides
    y0, y1, a, b = 1187, 1234, 780, 1290
    mid = p[y0:y1, a:b].copy()
    for x in range(96, 1924):
        if not a <= x < b:
            t = (x - a) % (2 * (b - a))
            p[y0:y1, x] = mid[:, t if t < b - a else 2 * (b - a) - 1 - t]
    out = np.clip(p + 0.5, 0, 255).astype(np.uint8)
    print("  title #%02x%02x%02x" % tuple(np.median(out[title], 0).astype(int)), " box #%02x%02x%02x" % tuple(np.median(out[box], 0).astype(int)))
    alpha = load(os.path.join(WORK, "alpha_landscape.png"), "L").copy()
    # the bar over the text box is lower than on the other types, so the art window is taller
    drop, bar = 10, 889                                             # the bar's first row without art
    alpha[bar - 25:bar] = alpha[bar - 25 - drop:bar - drop].copy()  # copied: they overlap
    Image.fromarray(alpha).save(os.path.join(ROOT, "assets", "landscape", "alpha_study.png"), optimize=True)
    write_jpg(under_art(out, alpha, 1), os.path.join(ROOT, "assets", "landscape", "study.jpg"))


def study_banner(scans):
    """The purple banner lies over the box, the wooden sides and the type banner's curled tips, and behind
    the type banner itself."""
    y0, y1 = 1640, 1810
    S = [s[y0:y1].astype(np.float32) for s in scans]
    H, W = S[0].shape[:2]
    ink = []
    for s in S:
        w = (s.min(-1) > 175).astype(np.uint8)
        w[:, :260] = w[:, 1060:] = 0
        w[:50] = w[128:] = 0
        ink.append(cv2.dilate(w, ELL(9)) > 0)
    p, hole = merged(S, ink)
    v = cv2.GaussianBlur(p, (0, 0), 1)
    m = ((v[..., 0] + v[..., 2]) / 2 - v[..., 1] > 6).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, ELL(9))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, ELL(5))
    _, lab, st, _ = cv2.connectedComponentsWithStats(m)
    m = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
    outline, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    m = cv2.drawContours(np.zeros_like(m), outline, -1, 1, -1)
    p = grain_fill(p, hole, m > 0, (150, 55, 280, 115))
    a = cv2.GaussianBlur(cv2.dilate(m, np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 0.7) * 255
    ys, xs = np.nonzero(a > 2)
    bx0, by0, bx1, by1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    out = np.dstack([p, a])[by0:by1, bx0:bx1]
    Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8), "RGBA").save(os.path.join(ASSETS, "study.png"))
    f = os.path.join(ASSETS, "plates.json")
    spec = json.load(open(f))
    spec["overlays"]["study"] = {"file": "study.png", "x": int(bx0), "y": int(y0 + by0), "w": int(bx1 - bx0), "h": int(by1 - by0)}
    json.dump(spec, open(f, "w"), indent=1)
    print("banner", spec["overlays"]["study"], "no clean scan for", int(hole.sum()), "px")


def set_icon(portrait, projects):
    ic = icon(os.path.join(ROOT, "research", "icons", "Arcana_icon.png"))
    im = Image.fromarray(ic)
    im.thumbnail((260, 260), Image.LANCZOS)
    im.save(os.path.join(ROOT, "assets", "icons", "arcana.png"))
    f = os.path.join(ROOT, "assets", "icons", "icons.json")
    spec = json.load(open(f))
    spec["arcana"] = {}
    for kind, scans, area in (("landscape", projects, (1770, 890, 1935, 1192)), ("portrait", portrait, (1060, 1770, 1250, 1935))):
        found = np.array([locate_in(a, ic, area) for a in scans])
        _, x, y, h = np.median(found, 0)
        print(f"icon {kind}: center ({x:.0f}, {y:.0f}) height {h:.0f}  spread {np.ptp(found[:, 1:], 0).round(1).tolist()}  match {found[:, 0].min():.2f}")
        spec["arcana"][kind] = [round(float(x), 1), round(float(y), 1), round(float(h), 1)]
    json.dump(spec, open(f, "w"), indent=1)


def book():
    im = Image.open(os.path.join(ROOT, "research", "icons", "Book.png")).convert("RGBA")
    im.crop(im.getchannel("A").getbbox()).save(os.path.join(ROOT, "assets", "symbols", "book.png"))


if __name__ == "__main__":
    reg = json.load(open(REG))
    get = lambda names: [aligned(n, reg) for n in names]
    study_plate(get(STUDIES))
    learning = get(LEARNING)
    study_banner(learning)
    set_icon(get(ACTIONS), get(PROJECTS))
    get(["Herb Garden", "Witch's Apprentice"])
    book()
    json.dump(reg, open(REG, "w"), indent=0)
