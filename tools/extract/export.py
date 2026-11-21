"""Write the portrait frame assets used by the renderer.

    python tools/extract/export.py

assets/portrait/
  frame_action.png   RGBA base texture (Action colors); alpha = art window (from finish.py)
  regions.png        label map: 1 title banner, 2 type banner, 3 ribbons, 4 text box, 0 other
  split.png          grayscale: how much of color 2 shows on banners and ribbons (0..255)
  fields/<color>_<region>.png   smooth per-color light field at 1/8 size, value-128 = offset
  colors.json        per color: per region (banners, ribbons) a 256-entry LUT (Action luminance
                     -> RGB) and a field; "box": the text-box tint model from box.py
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
    "treasure": ("treasure", ["title", "type", "ribbons"]),
    "duration": ("duration", ["title", "type", "ribbons"]),
    "reaction": ("reaction", ["title", "type", "ribbons"]),
    "victory": ("victory", ["title", "type", "ribbons"]),
    "reserve": ("reserve", ["title", "type", "ribbons"]),
    "night": ("night", ["title", "type", "ribbons"]),   # Night as the only color (neutral printing)
}
# The text box is not a LUT: see box.py (vignette tint model), merged in as "box".


def boundary(v, inside, x0=60, x1=1200):
    """Per column, the y where color 1 gives way to color 2 (measured over x0..x1, smoothed,
    then held flat beyond the ends so color 2 never creeps up the scroll ends)."""
    from scipy.ndimage import median_filter
    yb = np.full(W, np.nan)
    for x in range(x0, x1 + 1):
        col = v[:, max(0, x - 3):x + 4].mean(1)
        rows = np.nonzero(inside[:, x])[0]
        if len(rows) < 30:
            continue
        top, bot = rows.min(), rows.max()
        run = 0
        for y in range(top + 4, bot - 5):
            if col[y] < 0.5:
                run += 1
            elif run >= 8 and col[y:y + 5].mean() > 0.5:
                yb[x] = y
                break
    xs = np.arange(W)
    good = ~np.isnan(yb)
    yb = np.interp(xs, xs[good], yb[good])
    yb = median_filter(yb, size=41, mode="nearest")
    yb = cv2.GaussianBlur(yb.astype(np.float32).reshape(1, -1), (0, 0), 8).ravel()
    yb[:x0] = yb[x0]
    yb[x1:] = yb[x1]
    return yb


def split_mask():
    from recolor import flaps
    t = np.load(os.path.join(WORK, "split_t.npy"))
    regions = region_masks()
    banner = regions["title"] | regions["type"] | regions["ribbons"]
    nan = np.isnan(t)
    v = np.clip(np.nan_to_num(t, nan=0.5), 0, 1)
    v8 = (v * 255).astype(np.uint8)
    # fill unknown spots (under the cost coin and set icon) from their surroundings
    v8 = cv2.inpaint(v8, (nan & banner).astype(np.uint8), 9, cv2.INPAINT_TELEA)
    # the set icon sits on every card: copy the measured split from a clean stretch to its left
    def copy_cols(x0, x1, dx, y0=1765, y1=1925, feather=24):
        src = v8[y0:y1, x0 + dx:x1 + dx].astype(np.float32)
        dst = v8[y0:y1, x0:x1].astype(np.float32)
        xs = np.arange(x1 - x0)
        w = np.clip(np.minimum(xs, x1 - x0 - 1 - xs) / feather, 0, 1)[None, :]
        v8[y0:y1, x0:x1] = (dst * (1 - w) + src * w).astype(np.uint8)
    copy_cols(1090, 1225, -230)
    v = v8.astype(np.float32) / 255
    out = v.copy()
    yy = np.arange(H, dtype=np.float32)[:, None]
    BAND = 14  # keep the measured rough edge this close to the boundary
    for name, (y0, y1) in (("title", (40, 222)), ("type", (1765, 1930))):
        inside = regions[name].copy()
        inside[:y0] = False
        inside[y1:] = False
        if name == "type":
            inside &= ~flaps()
            # the cost coin hides x < ~250 on every card: measure from 250 and hold flat
            yb = boundary(v, inside, 250, 1200)
        else:
            yb = boundary(v, inside)
        dist = yy - yb[None, :]
        smooth = np.clip(dist / 10 + 0.5, 0, 1)
        # rough edge: measured values near the boundary in the measured span, mirrored
        # inward at the ends so the texture continues
        rough = v.copy()
        lo, hi = (250 if name == "type" else 60), 1200
        for x in list(range(0, lo)) + list(range(hi + 1, W)):
            xs = 2 * lo - x if x < lo else 2 * hi - x
            sy = int(round(yb[x] - yb[xs]))
            rough[:, x] = np.roll(v[:, xs], sy)
        m = np.where(np.abs(dist) <= BAND, rough, smooth)
        out = np.where(inside, m, out)
        print(f"{name}: boundary y at x=60 {yb[60]:.0f}, x=300 {yb[300]:.0f}, x=630 {yb[630]:.0f}, x=1000 {yb[1000]:.0f}, x=1200 {yb[1200]:.0f}")
    out[flaps()] = 0  # flaps take color 1
    v8 = (np.clip(out, 0, 1) * 255).astype(np.uint8)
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
    out = {"regions": REGION_IDS, "fieldScale": 8, "colors": {},
           "box": json.load(open(os.path.join(WORK, "box.json")))}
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
