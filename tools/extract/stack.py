"""One clean blank card per color, straight from the scans (portrait and landscape).

    python tools/extract/stack.py [color|type ...]   -> research/out/extract/st_<name>.npz + .png

For every card of a color:
  1. load it registered (register.py);
  2. tone-map it onto the color's reference printing: print runs differ by a smooth color change
     that is the same for all cards of a run, so a quadratic RGB → RGB fit on frame pixels undoes it;
  3. mask what differs from the current estimate (text, symbols, icons, art), grow the mask, and
     take the per-pixel median of what is left. Repeat with the better estimate.
Print runs also place the banner artwork differently (a few px); such cards only help in the text
box and metal, plus, shifted into place, as second-tier samples (`alt`, `altn`) for holes.
`n` counts the samples behind each pixel (0 = hole; fill.py fills them).
"""
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ART, H, REF, W, WORK, cards_by_file, resolve_colors, save
from register import load_reg, reg, usable

# reference printing per color: cards of one print run (their median starts the estimate)
REFERENCE = {
    "action": ["Archer", "Blacksmith", "Merchant Camp", "Broker", "Clashes", "Old Map", "Camel Train", "Cardinal", "Hunter", "Town"],
    "treasure": ["Supplies", "Stockpile", "Ducat", "Spices"],
    "duration": ["Barge", "Gatekeeper", "Mastermind"],
    "reaction": ["Black Cat", "Falconer", "Sheepdog", "Sleigh"],
    "victory": ["Crumbling Castle", "Grand Castle", "Haunted Castle", "King's Castle", "Sprawling Castle"],
    "reserve": ["Duplicate", "Guide", "Ratcatcher", "Royal Carriage", "Transmogrify", "Wine Merchant"],
    "night": ["Bat", "Changeling", "Exorcist"],
    "ruins": ["Abandoned Mine", "Ruined Library", "Ruined Market", "Ruined Village", "Survivors"],
}
# the seed cards of these colors were printed darker than the rest: match this card's tone
TONE = {"victory": "Duke"}
LANDSCAPES = ["Event", "Landmark", "Project", "Way", "Ally", "Trait", "Prophecy", "State", "Artifact", "Boon", "Hex"]
LS_REFERENCE = {
    "event": ["Annex", "Advance", "Delve", "Conquest", "Ritual", "Triumph"],
    "prophecy": ["Growth", "Progress"], "state": ["Deluded", "Envious", "Lost in the Woods"],
}
MAX = 44
LS_ART = (84, 148, 1930, 890)


def terms(x):
    r, g, b = x[..., 0], x[..., 1], x[..., 2]
    return np.stack([np.ones_like(r), r, g, b, r * r, g * g, b * b, r * g, r * b, g * b], -1)


def fit_tone(src, dst, ok):
    """Quadratic RGB map src → dst on sample rows; robust (3 rounds of outlier removal)."""
    s, d = src[ok].astype(np.float64) / 255, dst[ok].astype(np.float64) / 255
    T = terms(s)
    keep = np.ones(len(s), bool)
    C = None
    for lim in (0.30, 0.10, 0.05, 0.05):
        R = T[keep]
        C = np.linalg.solve(R.T @ R + 1e-3 * np.eye(10), R.T @ d[keep])
        e = np.abs(T @ C - d).max(-1)
        keep = e < max(lim, np.percentile(e, 25))
    return C, float(np.mean(e < 0.06))


def apply_tone(a, C):
    out = np.empty(a.shape, np.float32)
    for y in range(0, a.shape[0], 128):
        out[y:y + 128] = terms(a[y:y + 128].astype(np.float32) / 255) @ C.astype(np.float32) * 255
    return np.clip(out + 0.5, 0, 255).astype(np.uint8)


def masked_median(stack, bad):
    """Per-pixel median ignoring `bad` samples (channelwise); also the number of samples left."""
    n = len(stack)
    cnt = n - bad.sum(0)
    s = stack.copy()
    s[bad] = 255
    s.sort(axis=0)
    k = np.maximum(cnt - 1, 0)
    lo = np.take_along_axis(s, (k // 2)[None, ..., None], 0)[0].astype(np.uint16)
    hi = np.take_along_axis(s, ((k + 1) // 2)[None, ..., None], 0)[0].astype(np.uint16)
    return ((lo + hi + 1) // 2).astype(np.uint8), cnt


def art_mask(name, shape):
    """Where the art shows, from an earlier matte.py run (None the first time)."""
    f, dy = {"duration": ("duration", 0), "reaction": ("duration", 2), "victory": ("action", 1), "trait": ("trait", 0)}.get(
        name, ("action" if name in REFERENCE else "landscape", 0))
    path = os.path.join(WORK, f"alpha_{f}.png")
    if not os.path.exists(path):
        return None
    a = cv2.imread(path, 0) < 250
    return np.roll(a, dy, 0) if dy else a


def ink(stack, est, thresh, grow, art=None):
    """`art`: pixels to leave out, so that differing art does not mask the frame beside it."""
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1,) * 2)
    out = np.empty(stack.shape[:3], bool)
    for i, a in enumerate(stack):
        d = cv2.absdiff(a, est).max(-1)
        if art is not None:
            d[art] = 0
        m = (d > thresh).astype(np.uint8)
        # soft shadows around symbols: a weaker threshold on the blurred difference
        m |= (cv2.blur(d, (9, 9)) > thresh * 0.45).astype(np.uint8)
        out[i] = cv2.dilate(m, k) > 0
    return out


def members(name):
    """(reference files, all files, art rect)."""
    by = cards_by_file()
    if name in REFERENCE:
        fs = []
        for f, c in by.items():
            if not os.path.exists(os.path.join(REF, f)) or not usable(f) or reg()[f]["kind"] != "portrait":
                continue
            c1, c2, night = resolve_colors(c["types"])
            if "Ruins" in c["types"]:
                c1, c2 = "ruins", None
            if c["kind"] == "basic" and name != "ruins" or c2 or c1 != name or (night and name != "night"):
                continue
            if name == "night" and f[:-4] not in REFERENCE["night"]:
                continue
            fs.append(f)
        return [n + ".jpg" for n in REFERENCE[name]], sorted(fs), ART
    T = name.capitalize()
    fs = [f for f, c in by.items() if c["types"][0] == T and reg().get(f) and reg()[f]["kind"] == "landscape" and (usable(f) or T in ("Trait", "Boon"))]
    full = [f for f in fs if cv2.imread(os.path.join(REF, f), 0).shape == (1260, 2016)]
    refs = [n + ".jpg" for n in LS_REFERENCE.get(name, [])]
    refs = [r for r in refs if r in fs] or full[:12] or fs[:12]
    return refs, (full if len(full) >= 8 else fs), LS_ART


# portrait banner regions: rows, a text-poor window for measuring the placement
BANNERS = {"title": (0, 1000, (70, 60, 1190, 205)), "type": (1740, 2016, (70, 1795, 1190, 1915))}


def grain(a):
    """Clipped high-pass of the paint texture (clipping keeps text from dominating)."""
    g = a.astype(np.float32).mean(-1)
    h = cv2.GaussianBlur(g, (0, 0), 1.2) - cv2.GaussianBlur(g, (0, 0), 9)
    return np.clip(h / (np.percentile(np.abs(h), 70) + 1e-3), -1.5, 1.5).astype(np.float32)


def placement(ref, a, rect, m=34):
    """(dx, dy, score) of the banner artwork of `a` relative to `ref` (both grain images)."""
    x0, y0, x1, y1 = rect
    r = cv2.matchTemplate(a[y0 - m:y1 + m, x0 - m:x1 + m], ref[y0:y1, x0:x1], cv2.TM_CCOEFF_NORMED)
    _, v, _, p = cv2.minMaxLoc(r)
    return p[0] - m, p[1] - m, float(v)


def shifted(a, dx, dy):
    """a moved so that a point at (x+dx, y+dy) lands on (x, y)."""
    return cv2.warpAffine(a, np.float32([[1, 0, -dx], [0, 1, -dy]]), a.shape[1::-1], borderMode=cv2.BORDER_REPLICATE)


def run(name):
    refs, fs, art = members(name)
    fs = refs + [f for f in fs if f not in refs]
    if len(fs) > MAX:
        rest = fs[len(refs):]
        fs = refs + [rest[i] for i in np.linspace(0, len(rest) - 1, MAX - len(refs)).astype(int)]
    # Traits have a frame of their own (all scans share it): no registration
    ld = (lambda p: __import__("register").read(p)) if name == "trait" else load_reg
    stack = np.stack([ld(os.path.join(REF, f)) for f in fs])
    h, w = stack.shape[1:3]
    portrait = h > w
    x0, y0, x1, y1 = art
    frame = np.ones((h, w), bool)
    frame[y0:y1, x0:x1] = False
    sel = np.zeros((h, w), bool)
    sel[::5, ::5] = True
    sel &= frame
    est = np.median(stack[:len(refs)], axis=0).astype(np.uint8)
    if name in TONE:
        target = ld(os.path.join(REF, TONE[name] + ".jpg"))
        lit = sel & (est.max(-1) > 20)
        lit[::20, ::20] |= frame[::20, ::20]
        est = apply_tone(est, fit_tone(est, target, lit)[0])
    few = np.zeros((h, w), bool)
    few[::20, ::20] = True      # a few black samples pin the dark end without outvoting the paint
    sel &= (est.max(-1) > 20) | few
    keep, info = [], []
    away = np.zeros((len(fs), h), bool)     # rows where this card's banner artwork sits elsewhere
    moved = []                              # (card, region, dx, dy): usable after shifting
    if portrait:
        g0 = grain(est)
    for i in range(len(fs)):
        C, good = fit_tone(stack[i], est, sel)
        stack[i] = apply_tone(stack[i], C)
        keep.append(good > 0.25 or i < len(refs))
        if portrait:
            g = grain(stack[i])
            for k, (r0, r1, rect) in BANNERS.items():
                dx, dy, v = placement(g0, g, rect)
                if v < 0.25 or max(abs(dx), abs(dy)) > 0:
                    away[i, r0:r1] = i >= len(refs) or v < 0.25
                if v >= 0.25 and away[i, r0]:
                    moved.append((i, k, dx, dy))
                info.append((fs[i][:-4], k, dx, dy, round(v, 2)))
    for i in range(len(fs)):
        if not keep[i]:
            away[i] = True
    if name in TONE:
        # the seed cards print the same things in the same places (a VP shield, the initial "C"):
        # there, start from the sample nearest to the surrounding paint
        for X0, Y0, X1, Y1 in ((200, 1090, 1060, 1760), (150, 70, 1070, 200)):
            ok = [i for i in range(len(fs)) if keep[i] and not away[i, (Y0 + Y1) // 2]]
            band = stack[ok][:, Y0:Y1, X0:X1].astype(np.int16)
            lo = cv2.resize(np.percentile(band, 65, 0).astype(np.uint8), None, fx=0.2, fy=0.2, interpolation=cv2.INTER_AREA)
            bg = cv2.resize(cv2.medianBlur(lo, 31), (X1 - X0, Y1 - Y0), interpolation=cv2.INTER_LINEAR).astype(np.int16)
            soft = np.stack([cv2.blur(np.abs(b - bg).max(-1).astype(np.float32), (13, 13)) for b in band])
            pick = soft.argmin(0)
            est[Y0:Y1, X0:X1] = np.take_along_axis(band, pick[None, ..., None], 0)[0].astype(np.uint8)
    first = away
    hidden = art_mask(name, (h, w))
    for t, g in ((40, 5), (26, 6), (20, 7)):
        bad = ink(stack, est, t, g, hidden) | first[:, :, None]
        est2, cnt = masked_median(stack, bad)
        est = np.where((cnt > 0)[..., None], est2, est)
    # what every sample agrees on can still be ink (the word "Treasure", a set's icon, the coin):
    # the caller masks those places (fill.py). Second-tier samples: banners shifted into place.
    alt, altn = np.zeros_like(est), np.zeros((h, w), np.uint8)
    for k, (r0, r1, _) in BANNERS.items():
        ms = [m for m in moved if m[1] == k and keep[m[0]]] if portrait else []
        if not ms:
            continue
        band = np.stack([shifted(stack[i], dx, dy)[r0:r1] for i, _, dx, dy in ms])
        b = ink(band, est[r0:r1], 26, 6, None if hidden is None else hidden[r0:r1])
        alt[r0:r1], c = masked_median(band, b)
        altn[r0:r1] = np.minimum(c, 255)
    np.savez_compressed(os.path.join(WORK, f"st_{name}.npz"), plate=est, n=np.minimum(cnt, 255).astype(np.uint8), alt=alt, altn=altn)
    json.dump({"files": fs, "keep": [bool(k) for k in keep], "info": info}, open(os.path.join(WORK, f"st_{name}.json"), "w"))
    hole = (cnt == 0) & (altn == 0) & frame
    tb = [f"{k} {int((~away[:, r[0]]).sum())}+{sum(m[1] == k for m in moved)}" for k, r in BANNERS.items()] if portrait else []
    return f"{name:9s} cards {int(np.sum(keep)):3d}/{len(fs)} {' '.join(tb)} hole px {int(hole.sum())}, <3 samples {int(((cnt + altn < 3) & frame).sum())}"


if __name__ == "__main__":
    names = [a.lower() for a in sys.argv[1:]] or list(REFERENCE) + [t.lower() for t in LANDSCAPES]
    cv2.setNumThreads(2)
    with ProcessPoolExecutor(min(6, len(names))) as ex:
        for r in ex.map(run, names):
            print(r, flush=True)
