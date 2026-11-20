"""Write the portrait frame assets used by the renderer.

    python tools/extract/export.py

assets/portrait/
  frame_action.png   RGBA base texture (Action colors); alpha = art window (from finish.py)
  regions.png        label map: 1 title banner, 2 type banner, 3 ribbons, 4 text box, 0 other
  split.png          grayscale: how much of color 2 shows on banners and ribbons (0..255)
  fields/<color>_<region>.png   smooth per-color light field at 1/8 size, value-128 = offset
  colors.json        per color: per region a 256-entry LUT (Action luminance -> RGB);
                     plus the text-box gradient parameters
"""
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, H, W, WORK, save
from recolor import region_masks

REGION_IDS = {"title": 1, "type": 2, "ribbons": 3, "box": 4}
# exported color -> (source group, regions taken from it)
COLORS = {
    "treasure": ("treasure", ["title", "type", "ribbons", "box"]),
    "duration": ("duration", ["title", "type", "ribbons", "box"]),
    "reaction": ("reaction", ["title", "type", "ribbons", "box"]),
    "victory": ("victory", ["title", "type", "ribbons", "box"]),
    "reserve": ("reserve", ["title", "type", "ribbons", "box"]),
    "night": ("night", ["title", "type", "ribbons", "box"]),       # Night as the only color
    "nightbox": ("duration+night", ["box"]),                       # Night next to another color
}
# Box fade from color 1 to color 2 (proof-space y), measured in masks.py
BOX_GRADIENT = {"y0": 1290, "y1": 1510, "max": 1.0}


def split_mask():
    t = np.load(os.path.join(WORK, "split_t.npy"))
    regions = region_masks()
    banner = regions["title"] | regions["type"] | regions["ribbons"]
    nan = np.isnan(t)
    v = np.clip(np.nan_to_num(t, nan=0.5), 0, 1)
    v8 = (v * 255).astype(np.uint8)
    # fill unknown spots (under the cost coin and set icon) from their surroundings
    v8 = cv2.inpaint(v8, (nan & banner).astype(np.uint8), 9, cv2.INPAINT_TELEA)
    # under the cost coin and the set icon the split was never visible: copy the measured split
    # from a clean stretch of the same banner, with a feathered seam
    def copy_cols(x0, x1, dx, y0=1765, y1=1925, feather=24):
        src = v8[y0:y1, x0 + dx:x1 + dx].astype(np.float32)
        dst = v8[y0:y1, x0:x1].astype(np.float32)
        xs = np.arange(x1 - x0)
        w = np.clip(np.minimum(xs, x1 - x0 - 1 - xs) / feather, 0, 1)[None, :]
        v8[y0:y1, x0:x1] = (dst * (1 - w) + src * w).astype(np.uint8)
    copy_cols(40, 250, 260)
    copy_cols(1090, 1225, -230)
    v8 = cv2.medianBlur(v8, 5)
    v8 = cv2.GaussianBlur(v8, (0, 0), 1.2)
    return np.where(banner, v8, 0).astype(np.uint8)


if __name__ == "__main__":
    regions = region_masks()
    label = np.zeros((H, W), np.uint8)
    for name, i in REGION_IDS.items():
        label[regions[name]] = i
    save(label, os.path.join(ASSETS, "regions.png"))
    save(split_mask(), os.path.join(ASSETS, "split.png"))
    out = {"regions": REGION_IDS, "boxGradient": BOX_GRADIENT, "fieldScale": 8, "colors": {}}
    for color, (group, regs) in COLORS.items():
        luts = json.load(open(os.path.join(WORK, f"lut_{group}.json")))
        entry = {}
        for r in regs:
            lut = luts.get(r) or luts["title"]  # Reaction ribbons: too few clean pixels, use banner
            field = np.load(os.path.join(WORK, f"field_{group}_{r}.npy"))
            fname = f"fields/{color}_{r}.png"
            save(np.clip(field + 128.5, 0, 255).astype(np.uint8), os.path.join(ASSETS, fname))
            entry[r] = {"lut": lut, "field": fname}
        out["colors"][color] = entry
    json.dump(out, open(os.path.join(ASSETS, "colors.json"), "w"), separators=(",", ":"))
    print("exported", list(out["colors"]))
