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


def compose(types):
    c1, c2, night = resolve_colors(types)
    s = spec()
    label = asset("regions.png", "L")
    rid = s["regions"]
    box = label == rid["box"]
    base1 = tinted(c1)
    out = base1.copy()
    if c2:
        base2 = tinted(c2)
        split = asset("split.png", "L").astype(np.float32)[..., None] / 255
        out = base1 * (1 - split) + base2 * split
        g = s["boxGradient"]
        y = np.arange(H, dtype=np.float32)
        r = np.clip((y - g["y0"]) / (g["y1"] - g["y0"]), 0, 1)
        r = (r * r * (3 - 2 * r) * g["max"])[:, None, None]
        b1, b2 = box_colors(types)
        mixed = tinted(b1) * (1 - r) + tinted(b2) * r
        out[box] = mixed[box]
    if night and c1 != "night":
        out[box] = tinted("nightbox")[box]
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
    for f, c in portrait_scans():
        if has_layout_extras(c):
            continue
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
