"""Masks for recoloring the finished plates (own colors).

assets/portrait/masks.png
red    banners and ribbons: where the plates' colors change together from one card color to the next
green  metal and wood: everything else outside the text box, plus the two metal corners inside it
The rest (1 - red - green) is the text box with the bar above it.

assets/landscape/masks.png, masks_trait.png
red    title plate and ribbon (Traits: title plate and side panels)
green  text box; the rest is metal

Run from the repo root after publish.py and landscape_fill.py:  python tools/extract/masks.py
"""

import numpy as np
from PIL import Image
from scipy import ndimage

DIR = "assets/portrait"
LAND = "assets/landscape"
COLORS = "treasure victory reaction duration reserve curse ruins shelter".split()


def plate(name):
    return np.asarray(Image.open(f"{DIR}/plates/{name}.jpg").convert("RGB")).astype(float)


def chroma(p):
    lum = p @ [0.299, 0.587, 0.114]
    return np.stack([p[..., 0] - lum, p[..., 2] - lum], -1) / (lum[..., None] + 25)


def keep_large(m, size):
    lab, n = ndimage.label(m)
    area = ndimage.sum(m, lab, range(1, n + 1))
    return np.isin(lab, 1 + np.flatnonzero(area >= size))


def landscape(names, out, banners, box, close):
    """`banners` and `box`: rectangles (x0, y0, x1, y1) the parts lie in."""
    p = np.stack([np.asarray(Image.open(f"{LAND}/{n}.jpg").convert("RGB")).astype(np.float32) for n in names])
    lum = p @ np.float32([0.299, 0.587, 0.114])
    c = np.stack([p[..., 0] - lum, p[..., 2] - lum], -1) / (lum[..., None] + 25)
    if len(names) > 1:  # the painted parts are what changes color from type to type
        paint = np.sqrt(((c - c.mean(0)) ** 2).sum(-1).mean(0)) > 0.1
    else:
        paint = np.sqrt((c[0] ** 2).sum(-1)) > 0.045
    paint &= lum.mean(0) > 60

    def part(rects):
        m = np.zeros(paint.shape, bool)
        for x0, y0, x1, y1 in rects:
            s = ndimage.binary_closing(np.pad(paint[y0:y1, x0:x1], 12), iterations=close)[12:-12, 12:-12]
            s = ndimage.binary_fill_holes(ndimage.binary_opening(s, iterations=3))
            m[y0:y1, x0:x1] |= keep_large(s, 5000)
        return np.clip(ndimage.gaussian_filter(m.astype(float), 0.8), 0, 1)

    if close > 5:  # the ribbon's edges, at 45 degrees
        y, x = np.mgrid[:paint.shape[0], :paint.shape[1]]
        paint &= (x < 1600) | (y > 200 + 700) | ((x - y >= 1598) & (x - y <= 1752) & (y >= 49) & (x <= 1947))
    red, green = part(banners), part(box)
    if close <= 5:  # a plain rectangle
        x0, y0, x1, y1 = box[0]
        green[:] = 0
        green[y0:y1, x0:x1] = 1
        for x0, y0, x1, y1 in ((612, 48, 1384, 128), (40, 262, 130, 1028), (1899, 262, 1988, 1028)):
            red[y0:y1, x0:x1] = 1  # pale spots of the paint, clear of the bolts
    Image.fromarray(np.uint8(np.round(np.stack([red, green, np.zeros_like(red)], -1) * 255))).save(f"{LAND}/{out}", optimize=True)


def main():
    title = (560, 30, 1436, 148)
    landscape(["event", "landmark", "project", "way", "ally", "prophecy", "artifact", "hex"], "masks.png",
              [title, (1620, 40, 1962, 372)], [(70, 886, 1946, 1200)], 8)
    landscape(["trait"], "masks_trait.png", [(576, 42, 1420, 136), (36, 218, 134, 1072), (1895, 218, 1992, 1072)], [(155, 907, 1873, 1187)], 3)
    box = np.asarray(Image.open(f"{DIR}/box.png").convert("L")) / 255
    h, w = box.shape
    y, x = np.mgrid[:h, :w]
    c = np.stack([chroma(plate(n)) for n in COLORS])
    # the banners' own colors, from their middles; then how far each pixel follows them (0..1)
    ref = c[:, 90:180, 200:1060].mean((1, 2))
    d, r = c - c.mean(0), ref - ref.mean(0)
    follow = ndimage.gaussian_filter((d * r[:, None, None, :]).sum((0, 3)) / (r * r).sum(), 1.2)
    lum = plate("action") @ [0.299, 0.587, 0.114]
    # Action's banners are much lighter than its parchment, where only the tint follows the color
    solid = (follow > 0.5) & ((box < 0.5) | (lum > 212)) & ((y < 960) | (y > 1690)) & (y < 1935)
    # the ribbons' tips follow less well, but Action's are far lighter than the wood behind them
    solid |= (lum > 150) & (y > 215) & (y < 960) & ((x < 100) | (x > 1160))
    solid = keep_large(solid, 300)
    solid = ~keep_large(~solid, 400)  # dark flecks inside a banner belong to it
    solid = ndimage.binary_closing(np.pad(solid, 8), iterations=3)[8:-8, 8:-8]
    # the lit rims at the far left and right, outside the rods
    rim = ndimage.binary_dilation(solid, iterations=10) & ((x < 36) | (x > 1224)) & (lum > 25) & (y > 50) & (y < 1935)
    solid = ndimage.binary_closing(np.pad(solid | rim, 8), iterations=2)[8:-8, 8:-8]
    banner = np.clip(ndimage.gaussian_filter(solid.astype(float), 1.0), 0, 1)

    # the metal corners: unlike the smooth parchment beside them
    corner = np.zeros_like(box, bool)
    for x0, x1, beside in ((56, 150, 170), (1110, 1206, 1060)):
        part = lum[1072:1184, x0:x1]
        parchment = np.median(lum[1090:1184, beside:beside + 30])
        corner[1072:1184, x0:x1] = ndimage.binary_closing(np.abs(part - parchment) > 28, iterations=3)
    corner = ndimage.binary_fill_holes(corner)
    near = ndimage.binary_dilation(corner, iterations=4) & (box > 0.5)
    corner = ndimage.gaussian_filter(keep_large(corner, 150).astype(float), 0.8)

    metal = np.maximum(np.clip(1 - banner - box, 0, 1), np.where(near, corner * (1 - banner), 0))
    out = np.uint8(np.round(np.stack([banner, metal, np.zeros_like(box)], -1) * 255))
    Image.fromarray(out).save(f"{DIR}/masks.png", optimize=True)


if __name__ == "__main__":
    main()
