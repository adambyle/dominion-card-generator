"""Reference compositor: build a blank portrait frame for given types using only assets/portrait.
This is the model the JS renderer will implement.

    python tools/extract/compose.py "Action,Victory" out.png
    python tools/extract/compose.py --check          # compare against every scan, report error

Model:
  texture = frame_action.png
  for color k: tinted_k[region] = LUT_k,region(lum(texture)) + upsampled field_k,region
               (Action = the texture itself)
  banners + ribbons: mix(tinted_c1, tinted_c2, split)        (split = 0 for one color)
  text box:          mix(tinted_c1, tinted_c2, ramp(y))      ramp = smoothstep(y0, y1)
                     Night: the box uses "nightbox" (or "night" when Night is the only color)
"""
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, H, W, box_colors, load, lum, resolve_colors

_cache = {}


def asset(name, mode=None):
    key = (name, mode)
    if key not in _cache:
        _cache[key] = load(os.path.join(ASSETS, name), mode) if mode else load(os.path.join(ASSETS, name), "RGBA")
    return _cache[key]


def spec():
    if "spec" not in _cache:
        _cache["spec"] = json.load(open(os.path.join(ASSETS, "colors.json")))
    return _cache["spec"]


def tinted(color):
    """Full-card RGB for one color (all regions)."""
    key = ("tint", color)
    if key in _cache:
        return _cache[key]
    tex = asset("frame_action.png")[..., :3].astype(np.float32)
    if color == "action":
        _cache[key] = tex
        return tex
    s = spec()
    L = lum(tex.astype(np.uint8))
    label = asset("regions.png", "L")
    out = tex.copy()
    for rname, rid in s["regions"].items():
        e = s["colors"][color].get(rname)
        if not e:
            continue
        lut = np.array(e["lut"], np.float32)
        field = load(os.path.join(ASSETS, e["field"])).astype(np.float32) - 128
        field = cv2.resize(field, (W, H), interpolation=cv2.INTER_CUBIC)
        m = label == rid
        out[m] = lut[L[m]] + field[m]
    _cache[key] = out
    return out


def smoothstep(v, a, b):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def box_fill(c1, c2, night, style=None):
    """Text-box RGB (full card size; only the box region is meaningful). See box.py."""
    b = spec()["box"]
    if "dist" not in _cache:
        from box import distance_field
        _cache["dist"] = distance_field()
    d = _cache["dist"]
    N = tinted("action")
    if night:
        lut = np.array(b["night"]["lut"], np.float32)
        N = lut[lum(N.astype(np.uint8))]
    y = np.arange(H, dtype=np.float32)[:, None, None]

    def field(c):
        if c not in b["colors"]:
            return np.zeros((H, W, 3), np.float32)
        key = ("boxfield", c)
        if key not in _cache:
            small = load(os.path.join(ASSETS, b["colors"][c]["field"])).astype(np.float32) - 128
            _cache[key] = cv2.resize(small, (W, H), interpolation=cv2.INTER_CUBIC)
        return _cache[key]

    def edge_only(c):
        if c not in b["colors"]:
            return np.zeros((H, W, 3), np.float32)
        return field(c) - np.array(b["colors"][c]["center"], np.float32)

    def single(c):
        return N + field(c)

    if night:
        # Night: dark parchment, the other color only on the edges
        others = [c for c in (c1, c2) if c and c not in ("night", "action")]
        if not others:
            return N
        return N + b["night"]["edgeStrength"] * edge_only(others[0])
    if c2 is None:
        return single(c1)
    if style is None:
        style = "fill" if [c1, c2] in b["fillPairs"] else "edge"
    if style == "fill":
        f = b["fill"]
        r = smoothstep(y, f["y0"], f["y1"])
        def filled(c):
            if c not in b["colors"]:
                return N
            e = np.array(b["colors"][c]["edge"], np.float32)
            return N + field(c) * (1 - f["strength"]) + e * f["strength"]
        # two-tone box: color 1 filled on top, color 2 filled below
        return filled(c1) * (1 - r) + filled(c2) * r
    # edge style
    s = b["side"]
    r = smoothstep(y, s["y0"], s["y1"])
    return N + (1 - r) * edge_only(c1) + r * edge_only(c2)


def compose(types, style=None):
    c1, c2, night = resolve_colors(types)
    s = spec()
    label = asset("regions.png", "L")
    box = label == s["regions"]["box"]
    base1 = tinted(c1)
    out = base1.copy()
    if c2:
        split = asset("split.png", "L").astype(np.float32)[..., None] / 255
        out = base1 * (1 - split) + tinted(c2) * split
    b1, b2 = box_colors(types)
    fill = box_fill(b1, b2, night, style)
    out[box] = fill[box]
    rgba = np.dstack([np.clip(out + 0.5, 0, 255).astype(np.uint8), asset("frame_action.png")[..., 3]])
    return rgba


def check():
    """Mean abs error of the composed frame vs each scan, on frame pixels where the scan shows
    plain frame (text, symbols and art excluded by a deviation cap). Grouped by color scheme."""
    from common import has_layout_extras, portrait_scans
    import collections
    label = asset("regions.png", "L")
    colored = label > 0
    errs = collections.defaultdict(list)
    from plates import blue_night
    for f, c in portrait_scans():
        if has_layout_extras(c):
            continue
        if "Night" in c["types"] and blue_night(f):
            continue  # incorrect blue-tinted wiki scans (see NOTES.md)
        comp = compose(c["types"])[..., :3].astype(np.float32)
        scan = load(f).astype(np.float32)
        d = np.abs(comp - scan).max(-1)
        sel = colored & (d < 60)  # ignore text/symbol pixels
        cover = sel.sum() / colored.sum()
        key = "/".join(x for x in resolve_colors(c["types"])[:2] if x) + ("+night" if resolve_colors(c["types"])[2] else "")
        per = {n: float(np.abs(comp - scan)[sel & (label == i)].mean()) for n, i in spec()["regions"].items()}
        errs[key].append((float(np.abs(comp - scan)[sel].mean()), cover, os.path.basename(f), per))
    for k, v in sorted(errs.items(), key=lambda kv: -len(kv[1])):
        e = np.array([x[0] for x in v])
        worst = max(v)
        reg = {n: round(float(np.nanmean([x[3][n] for x in v])), 1) for n in spec()["regions"]}
        print(f"{k:22s} n={len(v):3d} err={e.mean():5.1f} cover={np.mean([x[1] for x in v]):.2f} {reg} worst={worst[2]} ({worst[0]:.1f})")


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        check()
    else:
        from common import save
        save(compose(sys.argv[1].split(",")), sys.argv[2])
