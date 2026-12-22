"""Set icons: where they are printed, and at what size.

    python tools/extract/icons.py   -> assets/icons/<set>.png + assets/icons/icons.json  (~40 s)

The artwork is the wiki's icon images (research/icons). Its place is measured on up to 8 scans per
set and card shape by template matching over sizes; the median is stored ("portrait"/"landscape":
center x, center y, height).
"""
import json
import os
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from common import REF, ROOT, cards_by_file
from register import read

SRC = os.path.join(ROOT, "research", "icons")
OUT = os.path.join(ROOT, "assets", "icons")
FILES = {"dominion": "Dominion", "intrigue": "Intrigue", "seaside": "Seaside", "alchemy": "Alchemy", "prosperity": "Prosperity",
         "cornucopia-guilds": "Cornucopia_&_Guilds", "hinterlands": "Hinterlands", "dark-ages": "Dark_Ages",
         "adventures": "Adventures", "empires": "Empires", "nocturne": "Nocturne", "renaissance": "Renaissance",
         "menagerie": "Menagerie_(expansion)", "allies": "Allies", "plunder": "Plunder_(expansion)", "rising-sun": "Rising_Sun", "promo": "Promo"}


def icon(path):
    im = Image.open(path).convert("RGBA")
    a = np.asarray(im)
    if a[..., 3].min() > 200:       # no transparency: white is the background
        lum = a[..., :3].min(-1)
        a = np.dstack([a[..., :3], 255 - lum])
    ys, xs = np.nonzero(a[..., 3] > 40)
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def locate(job):
    f, src = job
    a = read(os.path.join(REF, f))
    if a is None:
        return None
    land = a.shape[1] > a.shape[0]
    way = land and cards_by_file()[f]["types"][0] == "Way"
    x0, y0, x1, y1 = (1770, 890, 1935, 1030) if way else (1770, 890, 1935, 1192) if land else (1060, 1770, 1240, 1935)
    # (landscapes: the whole right edge of the text box; Menagerie prints its Events' icon at the top)
    return locate_in(a, icon(src), (x0, y0, x1, y1))


def locate_in(a, ic, area):
    """(match, center x, center y, height) of the icon in that area of a card."""
    x0, y0, x1, y1 = area
    win = a[y0:y1, x0:x1].astype(np.float32).mean(-1)
    best = (-1, 0, 0, 0)
    for h in range(40, 112, 2):
        w = round(ic.shape[1] * h / ic.shape[0])
        if h + 6 >= win.shape[0] or w + 6 >= win.shape[1]:
            continue
        r = cv2.resize(ic, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32)
        al = r[..., 3] / 255
        t = np.pad(r[..., :3].mean(-1) * al + 200 * (1 - al), 3, constant_values=200)
        m = cv2.matchTemplate(win, t.astype(np.float32), cv2.TM_CCOEFF_NORMED)
        _, v, _, p = cv2.minMaxLoc(m)
        if v > best[0]:
            best = (v, x0 + p[0] + 3 + w / 2, y0 + p[1] + 3 + h / 2, h)
    return best


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    jobs, keys = [], []
    groups = defaultdict(list)
    for f, c in sorted(cards_by_file().items()):
        if c["set"] in FILES and c["kind"] != "basic" and os.path.exists(os.path.join(REF, f)):
            with Image.open(os.path.join(REF, f)) as im:
                land = im.size[0] > im.size[1]
            groups[(c["set"], "way" if c["types"][0] == "Way" else "landscape" if land else "portrait")].append(f)
    for (s, k), fs in groups.items():
        src = os.path.join(SRC, FILES[s] + "_icon.png")
        if not os.path.exists(src):
            print("no icon for", s)
            continue
        for f in fs[:: max(1, len(fs) // 8)][:8]:
            jobs.append((f, src)); keys.append((s, k))
    res = defaultdict(list)
    with ProcessPoolExecutor(10) as ex:
        for k, r in zip(keys, ex.map(locate, jobs, chunksize=4)):
            if r and r[0] > 0.55:
                res[k].append(r)
    out = {}
    for (s, k), rs in sorted(res.items()):
        v, x, y, h = np.median(np.array(rs), 0)
        spread = np.ptp(np.array(rs)[:, 1:], 0).round(0).tolist()
        print(f"{s:12s} {k:9s} n {len(rs)}  match {v:.2f}  center ({x:.0f}, {y:.0f})  height {h:.0f}  spread {spread}")
        out.setdefault(s, {})[k] = [round(float(x), 1), round(float(y), 1), round(float(h), 1)]
    for s, f in FILES.items():
        src = os.path.join(SRC, f + "_icon.png")
        if os.path.exists(src):
            a = Image.fromarray(icon(src))
            a.thumbnail((260, 260), Image.LANCZOS)
            a.save(os.path.join(OUT, s + ".png"))
            out.setdefault(s, {})
    json.dump(out, open(os.path.join(OUT, "icons.json"), "w"), indent=1)
