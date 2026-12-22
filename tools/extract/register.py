"""Register every scan to one common frame.

The wiki's scans come from several print files that differ by a few pixels (and a few by ~1% in
scale). Stacking them unaligned blurs and doubles every edge, so all medians go through
`load_reg()`, which shifts / scales a scan onto the reference first.

    python tools/extract/register.py     -> research/out/extract/reg.json  (~40 s)

Portrait reference: Hermit; landscape: Aqueduct. Offsets are measured by phase correlation on
metal parts that every card shares (never on banners: their artwork differs by color).
"""
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from common import H, REF, W, WORK, trusted

REG = os.path.join(WORK, "reg.json")
PORTRAIT_REF = "Hermit.jpg"
LANDSCAPE_REF = "Aqueduct.jpg"
# x0, y0, x1, y1
WINDOWS = {
    "portrait": [(56, 1030, 186, 1190), (1076, 1030, 1204, 1190)],
    "landscape": [(210, 20, 560, 140), (1420, 20, 1640, 140), (5, 900, 78, 1250), (1938, 900, 2010, 1250)],
}


def read(path):
    """RGB at proof size (cards of another size are scaled), or None for unusable shapes."""
    im = Image.open(path).convert("RGB")
    w, h = im.size
    TW, TH = (W, H) if h > w else (H, W)
    if abs(w / h - TW / TH) > 0.012 or max(w, h) < 1000:
        return None
    a = np.asarray(im)
    if (w, h) != (TW, TH):
        a = cv2.resize(a, (TW, TH), interpolation=cv2.INTER_CUBIC if w < TW else cv2.INTER_AREA)
    return a


def edges(a):
    g = a.astype(np.float32).mean(-1)
    return cv2.GaussianBlur(g, (0, 0), 1.0) - cv2.GaussianBlur(g, (0, 0), 8)


@lru_cache(4)
def _ref(kind):
    return edges(read(os.path.join(REF, PORTRAIT_REF if kind == "portrait" else LANDSCAPE_REF)))


def ncc(A, B):
    A, B = A - A.mean(), B - B.mean()
    return float((A * B).sum() / (np.sqrt((A * A).sum() * (B * B).sum()) + 1e-6))


def offset(R, G, win, reach=24):
    """(dx, dy, score): where the reference window is found in G, sub-pixel."""
    x0, y0, x1, y1 = win
    pad = lambda v, lo, hi: min(max(v, lo), hi)
    X0, Y0, X1, Y1 = pad(x0 - reach, 0, G.shape[1]), pad(y0 - reach, 0, G.shape[0]), pad(x1 + reach, 0, G.shape[1]), pad(y1 + reach, 0, G.shape[0])
    # template: the window shrunk where the search area is cut off by the card edge
    m = 12
    t = R[y0 + m:y1 - m, x0 + m:x1 - m]
    s = cv2.matchTemplate(G[Y0:Y1, X0:X1], t, cv2.TM_CCOEFF_NORMED)
    _, v, _, (mx, my) = cv2.minMaxLoc(s)

    def sub(a, b, c):
        d = a - 2 * b + c
        return 0 if abs(d) < 1e-9 else 0.5 * (a - c) / d
    fx = sub(s[my, mx - 1], s[my, mx], s[my, mx + 1]) if 0 < mx < s.shape[1] - 1 else 0
    fy = sub(s[my - 1, mx], s[my, mx], s[my + 1, mx]) if 0 < my < s.shape[0] - 1 else 0
    return X0 + mx + fx - (x0 + m), Y0 + my + fy - (y0 + m), float(v)


def measure(name):
    a = read(os.path.join(REF, name))
    if a is None:
        return name, None
    kind = "portrait" if a.shape[0] > a.shape[1] else "landscape"
    R, G = _ref(kind), edges(a)
    pts = []
    for win in WINDOWS[kind]:
        dx, dy, v = offset(R, G, win)
        if v > 0.55:
            pts.append(((win[0] + win[2]) / 2, (win[1] + win[3]) / 2, dx, dy, v))
    if len(pts) < 2:
        return name, {"kind": kind, "ok": False, "n": len(pts)}
    P = np.array(pts)
    med = np.median(P[:, 2:4], 0)
    spread = float(np.abs(P[:, 2:4] - med).max())
    # `M` maps reference coordinates to scan coordinates
    out = {"kind": kind, "resid": round(spread, 2)}
    if spread < 0.7:
        dx, dy = (round(v) if abs(v - round(v)) < 0.35 else round(float(v), 2) for v in med)
        out.update(ok=True, M=[[1, 0, dx], [0, 1, dy]])
    else:
        # a slightly rotated / resized scan: good enough to compare with, not for the medians
        src = P[:, :2].astype(np.float32)
        M, _ = cv2.estimateAffinePartial2D(src, src + P[:, 2:4].astype(np.float32))
        out.update(ok=False, M=None if M is None else np.round(M, 6).tolist())
    return name, out


_reg = None


def reg():
    global _reg
    if _reg is None:
        _reg = json.load(open(REG))
    return _reg


def load_reg(path):
    """The scan in the reference frame. Whole-pixel shifts are exact copies; others interpolate."""
    a = read(path)
    r = reg().get(os.path.basename(path))
    if a is None or not r or not r.get("M"):
        return a
    M = np.array(r["M"], np.float64)
    if np.array_equal(M, np.eye(3)[:2]):
        return a
    whole = np.array_equal(M, np.round(M))
    return cv2.warpAffine(a, M, (a.shape[1], a.shape[0]),
                          flags=(cv2.INTER_NEAREST if whole else cv2.INTER_CUBIC) | cv2.WARP_INVERSE_MAP,
                          borderMode=cv2.BORDER_REPLICATE)


def usable(path):
    """Full-size scans whose frame lines up after a plain shift: the ones to build medians from
    (second-edition printings only, see common.trusted)."""
    r = reg().get(os.path.basename(path))
    return bool(r and r["ok"] and trusted(path))


if __name__ == "__main__":
    _ref("portrait"); _ref("landscape")
    names = sorted(f for f in os.listdir(REF) if f.endswith(".jpg"))
    with ProcessPoolExecutor(12) as ex:
        res = dict(ex.map(measure, names, chunksize=8))
    os.makedirs(WORK, exist_ok=True)
    json.dump(res, open(REG, "w"), indent=0)
    from collections import Counter
    print(len(res), "scans; unusable size:", [n for n, r in res.items() if not r])
    print("rotated / resized / odd frame:", [n for n, r in res.items() if r and not r["ok"]])
    print(Counter((r["kind"], *(row[2] for row in r["M"])) for r in res.values() if r and r["ok"]).most_common(20))
