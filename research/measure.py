"""Measure layout features of portrait Dominion card scans (normalized to 1260x2016).

Usage: python research/measure.py [files...]   (default: all portrait cards in research/ref)
Prints one JSON object per card, and an aggregate summary at the end with --summary.

Features (all in 1260x2016 pixel space):
  title: bbox of title glyphs in the top banner
  type:  bbox of type-line glyphs in the bottom banner
  coin:  bbox of the gold cost coin in the bottom-left
  box:   text box background luminance (dark => Night)
  lines: text bands inside the text box: [top, bottom, left, right, kind]
         kind = 'text' | 'rule' (dividing line) | 'big' (large symbol / big number)
"""
import sys, json, glob, os
import numpy as np
from PIL import Image

W, H = 1260, 2016
BOX = (95, 1090, 1165, 1745)  # inner text-box region (x0, y0, x1, y1), avoids corner flourishes
TITLE = (60, 64, 1200, 205)
TYPE = (228, 1800, 1095, 1910)


def load(path):
    im = Image.open(path).convert("RGB")
    if im.size[0] > im.size[1]:
        return None
    if im.size != (W, H):
        im = im.resize((W, H), Image.LANCZOS)
    return np.asarray(im).astype(np.int32)


def lum(a):
    return (a[..., 0] * 299 + a[..., 1] * 587 + a[..., 2] * 114) // 1000


def sat(a):
    return a.max(-1) - a.min(-1)


def ink_mask(a, dark_bg):
    """Text ink: black on light backgrounds, white on dark (Night) backgrounds."""
    L = lum(a)
    if dark_bg:
        return (L > 185) & (sat(a) < 60)
    return L < 80


def bands(rows, min_gap=4, thresh=2):
    """Group consecutive rows whose ink count exceeds thresh into bands."""
    on = rows > thresh
    out, start, gap = [], None, 0
    for i, v in enumerate(on):
        if v:
            if start is None:
                start = i
            gap = 0
            end = i
        elif start is not None:
            gap += 1
            if gap > min_gap:
                out.append((start, end))
                start = None
    if start is not None:
        out.append((start, end))
    return out


def longest_run(row):
    best = cur = 0
    for v in row:
        cur = cur + 1 if v else 0
        best = max(best, cur)
    return best


def bbox(mask, ox, oy):
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return None
    return [int(xs.min() + ox), int(ys.min() + oy), int(xs.max() + ox), int(ys.max() + oy)]


def measure(path):
    a = load(path)
    if a is None:
        return None
    x0, y0, x1, y1 = BOX
    box = a[y0:y1, x0:x1]
    bgL = float(np.median(lum(box)))
    dark = bgL < 110
    ink = ink_mask(box, dark)
    # gold/colored symbols (coins, VP shields, potions, debt) are saturated or mid-dark
    S = sat(box)
    sym = (S > 90) & (lum(box) < 200)
    mask = ink | sym
    # corner flourishes of the text-box frame
    mask[: 1190 - y0, : 150 - x0] = False
    mask[: 1190 - y0, 1112 - x0:] = False
    ink = ink & mask
    rows = mask.sum(1)
    res = {"file": os.path.basename(path), "boxL": round(bgL), "night": dark, "lines": []}
    for (t, b) in bands(rows):
        m = mask[t:b + 1]
        cols = np.nonzero(m.any(0))[0]
        h = b - t + 1
        run = max(longest_run(r) for r in ink[t:b + 1])
        if h <= 14 and run > 250:
            kind = "rule"
        elif h > 110:
            kind = "big"
        else:
            kind = "text"
        res["lines"].append([t + y0, b + y0, int(cols.min() + x0), int(cols.max() + x0), kind])
    # title glyphs
    tx0, ty0, tx1, ty1 = TITLE
    t = a[ty0:ty1, tx0:tx1]
    tm = (lum(t) < 45) & (sat(t) < 60)
    tm &= tm.sum(0, keepdims=True) >= 4  # drop isolated texture specks
    res["title"] = bbox(tm, tx0, ty0)
    # type glyphs
    px0, py0, px1, py1 = TYPE
    p = a[py0:py1, px0:px1]
    pm = (lum(p) < 45) & (sat(p) < 60)
    pm &= pm.sum(0, keepdims=True) >= 4
    res["type"] = bbox(pm, px0, py0)
    # cost coin: gold pixels bottom-left
    c = a[1760:1960, 20:420]
    gold = (c[..., 0] > 150) & (c[..., 1] > 110) & (c[..., 2] < 75) & (c[..., 0] - c[..., 2] > 120)
    rowsum, colsum = gold.sum(1), gold.sum(0)
    if gold.sum() > 2000:
        ys = np.nonzero(rowsum > 8)[0]
        xs = np.nonzero(colsum > 8)[0]
        res["coin"] = [int(xs.min() + 20), int(ys.min() + 1760), int(xs.max() + 20), int(ys.max() + 1760)]
    return res


def summary(results):
    import statistics as st
    def stats(v):
        v = [x for x in v if x is not None]
        if not v:
            return None
        return {"n": len(v), "min": min(v), "med": st.median(v), "max": max(v)}
    text_h, pitch, rules, rule_w, big_h, left, right = [], [], [], [], [], [], []
    for r in results:
        ls = [l for l in r["lines"] if l[4] == "text"]
        for l in ls:
            text_h.append(l[1] - l[0]); left.append(l[2]); right.append(l[3])
        for a_, b_ in zip(ls, ls[1:]):
            d = b_[0] - a_[0]
            if d < 120:
                pitch.append(d)
        for l in r["lines"]:
            if l[4] == "rule":
                rules.append((l[0] + l[1]) / 2); rule_w.append(l[3] - l[2])
            if l[4] == "big":
                big_h.append(l[1] - l[0])
    return {
        "text_band_h": stats(text_h), "line_pitch": stats(pitch),
        "rule_y": stats(rules), "rule_w": stats(rule_w), "big_h": stats(big_h),
        "text_left": stats(left), "text_right": stats(right),
        "title_h": stats([r["title"][3] - r["title"][1] for r in results if r["title"]]),
        "title_cy": stats([(r["title"][3] + r["title"][1]) / 2 for r in results if r["title"]]),
        "type_h": stats([r["type"][3] - r["type"][1] for r in results if r["type"]]),
        "type_cy": stats([(r["type"][3] + r["type"][1]) / 2 for r in results if r["type"]]),
        "coin": stats([r["coin"][2] - r["coin"][0] for r in results if r.get("coin")]),
        "coin_cx": stats([(r["coin"][2] + r["coin"][0]) / 2 for r in results if r.get("coin")]),
        "coin_cy": stats([(r["coin"][3] + r["coin"][1]) / 2 for r in results if r.get("coin")]),
    }


if __name__ == "__main__":
    args = [x for x in sys.argv[1:] if not x.startswith("--")]
    files = args or sorted(glob.glob("research/ref/*.jpg"))
    out = [r for r in (measure(f) for f in files) if r]
    if "--summary" in sys.argv:
        print(json.dumps(summary(out), indent=1))
    else:
        for r in out:
            print(json.dumps(r))
