"""The line between the two colors of a two-color card's banners.

    python tools/extract/split.py   -> research/out/extract/split_med.npy  (~30 s; publish.py reads it)

Needs fill.py's plates. One hand-drawn curve is shared by all two-color cards: each scan is tone
mapped onto the blend of its two plates, solved for the mix per pixel, and the median is kept.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, H, REF, W, WORK, cards_by_file, load, resolve_colors
from register import load_reg, usable
from stack import apply_tone, fit_tone


def plate(n):
    return load(os.path.join(WORK, f"plate_{n}.png")).astype(np.float32)


def one(job):
    f, c1, c2 = job
    p1, p2 = plate(c1), plate(c2)
    s0 = load(os.path.join(ASSETS, "split.png"), "L").astype(np.float32)[..., None] / 255
    pred = p1 * (1 - s0) + p2 * s0
    im = load_reg(os.path.join(REF, f))
    sel = np.zeros((H, W), bool)
    sel[::4, ::4] = True
    m = np.zeros((H, W), bool)
    m[30:215] = m[1790:1930] = True
    m[:, :60] = m[:, 1200:] = True
    sel &= m & (pred.max(-1) > 20)
    C, _ = fit_tone(im, pred.astype(np.uint8), sel)
    a = apply_tone(im, C).astype(np.float32)
    d = p2 - p1
    q = (d * d).sum(-1)
    t = ((a - p1) * d).sum(-1) / np.maximum(q, 1)
    t[q < 900] = np.nan                     # the two colors look alike here
    off = np.abs(a - (p1 + d * np.clip(t, 0, 1)[..., None])).max(-1) > 38
    t[off] = np.nan                         # text, coins
    return t.astype(np.float16)


if __name__ == "__main__":
    jobs = []
    for f, c in cards_by_file().items():
        c1, c2, _ = resolve_colors(c["types"])
        if c2 and c2 not in ("shelter", "ruins", "curse") and c["kind"] != "basic" and usable(f) and os.path.exists(os.path.join(REF, f)):
            jobs.append((f, c1, c2))
    with ProcessPoolExecutor(8) as ex:
        T = np.stack(list(ex.map(one, jobs)))
    out = np.empty((H, W), np.float32)
    with np.errstate(all="ignore"):
        for y in range(0, H, 126):
            out[y:y + 126] = np.nanmedian(T[:, y:y + 126].astype(np.float32), 0)
    np.save(os.path.join(WORK, "split_med.npy"), out)
    print(len(jobs), "cards")
