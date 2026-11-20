"""Turn raw median plates into finished frame assets.

    python tools/extract/finish.py [group ...]

For each plate_<group>.png in research/out/extract/:
  1. inpaint near-black residue in the title and type text zones (every title's serifs sit on
     the same baseline, so the median keeps a few specks there)
  2. cover elements that are on every card (cost coin, set icon, Treasure value coins in the
     title) with banner texture copied from a nearby clean spot, feathered
  3. clear the credits text to the black margin
  4. attach the art-window alpha (alpha.py) and write assets/portrait/frame_<group>.png (RGBA)
"""
import glob
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, H, W, WORK, load, lum, save

TITLE_ZONE = (150, 62, 1110, 205)
TYPE_ZONE = (215, 1795, 1105, 1905)


def disk(cx, cy, r, feather=10):
    yy, xx = np.mgrid[0:H, 0:W]
    d = np.hypot(xx - cx, yy - cy)
    return np.clip((r + feather - d) / feather, 0, 1).astype(np.float32)


def box(x0, y0, x1, y1, feather=10):
    yy, xx = np.mgrid[0:H, 0:W]
    dx = np.minimum(xx - x0, x1 - xx)
    dy = np.minimum(yy - y0, y1 - yy)
    return np.clip(np.minimum(dx, dy) / feather, 0, 1).astype(np.float32)


def patch(img, mask, dx, dy):
    """Blend into img, under mask, the image content found at offset (dx, dy)."""
    src = np.roll(img, (-dy, -dx), axis=(0, 1)).astype(np.float32)
    out = img.astype(np.float32) * (1 - mask[..., None]) + src * mask[..., None]
    return np.clip(out + 0.5, 0, 255).astype(np.uint8)


def clean_specks(img, zone, thresh=95):
    x0, y0, x1, y1 = zone
    m = np.zeros((H, W), np.uint8)
    sub = lum(img[y0:y1, x0:x1])
    m[y0:y1, x0:x1] = (sub < thresh).astype(np.uint8)
    m = cv2.dilate(m, np.ones((5, 5), np.uint8))
    return cv2.inpaint(np.ascontiguousarray(img), m, 6, cv2.INPAINT_TELEA)


def finish(group, alpha):
    img = load(os.path.join(WORK, f"plate_{group}.png")).copy()
    has_title_coins = group.startswith("treasure")
    title_zone = TITLE_ZONE if not has_title_coins else (230, 62, 1030, 205)
    img = clean_specks(img, title_zone)
    img = clean_specks(img, TYPE_ZONE)
    # cost coin (and its shadow) -> banner texture from 280 px to the right
    img = patch(img, disk(146, 1857, 86), 280, 0)
    # set icon -> texture from 190 px to the left
    img = patch(img, box(1118, 1795, 1222, 1908), -190, 0)
    if has_title_coins:
        img = patch(img, disk(138, 133, 78), 250, 0)
        img = patch(img, disk(1122, 133, 78), -250, 0)
        img = clean_specks(img, TITLE_ZONE)
    # credits text -> black
    y0, x0, x1 = 1930, 64, 1192
    zone = img[y0:, x0:x1]
    text = cv2.dilate((lum(zone) > 35).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    zone[text] = np.median(zone[~text], axis=0).astype(np.uint8)
    rgba = np.dstack([img, (alpha * 255 + 0.5).astype(np.uint8)])
    save(rgba, os.path.join(ASSETS, f"frame_{group}.png"))
    print("wrote", f"frame_{group}.png")


if __name__ == "__main__":
    alpha = np.load(os.path.join(WORK, "art_alpha.npy"))
    groups = sys.argv[1:] or [os.path.basename(p)[6:-4] for p in sorted(glob.glob(os.path.join(WORK, "plate_*.png")))]
    for g in groups:
        finish(g, alpha)
