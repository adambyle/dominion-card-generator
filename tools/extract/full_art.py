"""The frame of cards with full art (Copper, Estate, Curse ...), from the scans of the basic cards.

assets/full/treasure.jpg, victory.jpg, curse.jpg   the blank frames, all in the same place (Copper's)
assets/full/alpha.png                              how opaque the frame is around the art
assets/full/masks.png                              red: banners and ribbons, green: metal and wood

The base cards of 2016 were made from one file, so where the same pixel differs between them there is art or ink. Titles, coins
and types leave holes. They are filled from the other colors, whose paper has the same stains, and from the other banner, which
is the same one mirrored.

Run from the repo root:  python tools/extract/full_art.py
"""

import os

import cv2
import numpy as np
from scipy import ndimage

W, H = 1260, 2016
OUT = "assets/full"
CARDS = {"treasure": ["Copper", "Silver", "Gold"], "victory": ["Estate", "Duchy", "Province"], "curse": ["Curse"]}
# (x0, y0, x1, y1), with room for shadows
TITLE = (300, 88, 960, 232)
CORNERS = [(52, 88, 236, 268), (1030, 88, 1214, 268)]
COST = (52, 1735, 236, 1912)
TYPES = (330, 1750, 930, 1860)
ICON = (1095, 1762, 1215, 1870)
# the strip under the lower banner, between and below its curled ends
CREDITS = [(110, 1932, 1150, H), (68, 1948, 1190, H), (1135, 1934, 1190, H)]


def scan(name):
    return cv2.imread(f"research/ref/{name}.jpg")


def grey(i):
    return cv2.cvtColor(np.clip(i, 0, 255).astype(np.uint8), cv2.COLOR_BGR2GRAY).astype(np.float32)


def rect(*rs):
    m = np.zeros((H, W), bool)
    for x0, y0, x1, y1 in rs:
        m[y0:y1, x0:x1] = True
    return m


def onto(ref, img):
    """`img` moved to where `ref` has its frame."""
    m = np.zeros((H, W), np.uint8)
    for x0, y0, x1, y1 in [(10, 20, 62, 260), (1200, 20, 1250, 260), (10, 1720, 62, 1990), (1200, 1720, 1250, 1990), (240, 50, 1020, 90), (240, 235, 1020, 262), (240, 1880, 1050, 1930)]:
        m[y0:y1, x0:x1] = 255
    M = np.eye(2, 3, dtype=np.float32)
    half = [cv2.resize(a, (W // 2, H // 2), interpolation=cv2.INTER_AREA) for a in (grey(ref), grey(img), m)]
    _, M = cv2.findTransformECC(half[0], half[1], M, cv2.MOTION_AFFINE, (3, 60, 1e-5), half[2], 5)
    M[:, 2] = M[:, 2] * 2 + (M[:, :2] @ [1, 1] - 1) * 0.5
    _, M = cv2.findTransformECC(grey(ref), grey(img), M, cv2.MOTION_AFFINE, (3, 8, 1e-5), m, 5)
    return cv2.warpAffine(img, M, (W, H), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)


def soft(img, known, sigma):
    """Blurred, from the known pixels only."""
    k = cv2.GaussianBlur(known.astype(np.float32), (0, 0), sigma)
    return cv2.GaussianBlur(img * known[..., None], (0, 0), sigma) / np.maximum(k, 1e-4)[..., None]


def opacity(cards):
    """1 where the frame is, 0 where the art shows."""
    s = np.stack(cards).astype(np.int16)
    differs = (s.max(0) - s.min(0)).max(-1) > 14
    differs &= ~rect((0, 0, W, 262), (0, 1722, W, H))
    differs |= rect((110, 320, 1140, 1660))
    window = ndimage.binary_closing(np.pad(differs, 8), iterations=5)[8:-8, 8:-8]
    window = ndimage.binary_opening(ndimage.binary_fill_holes(window), iterations=3)
    lab, _ = ndimage.label(window)
    window = lab == lab[H // 2, W // 2]
    # the outermost row of pixels is mixed with the art
    return 1 - np.clip(ndimage.gaussian_filter(ndimage.binary_dilation(window, iterations=1).astype(np.float32), 0.8), 0, 1)


def flipped(f, m):
    """The upper banner of a frame where its lower one is, and the other way round: they are the same paper, mirrored."""
    return cv2.warpAffine(f, m, (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)


def mirror(f, keep):
    """How the two banners lie on each other: y -> d + s * y."""
    g = np.where(keep, grey(f), 0).astype(np.float32)
    low, best = np.zeros((H, W), np.uint8), None
    low[1712:1732, 250:1040] = 255
    low[1890:1925, 250:1040] = 255
    for d in range(1970, 2000, 4):
        M = np.float32([[1, 0, 0], [0, -1, d]])
        c, M = cv2.findTransformECC(grey(f), grey(f), M, cv2.MOTION_AFFINE, (3, 30, 1e-4), low, 3)
        if best is None or c > best[0]:
            best = c, M
    print("banners alike:", round(best[0], 3))
    return best[1]


def ink(img, rs):
    """Letters and thin lines, which are black, with their soft edges."""
    return ndimage.binary_dilation((grey(img) < 62) & rect(*rs), iterations=7)


def painted(vic, cur, solid):
    """The banners and ribbons: green on Victory and purple on Curse, where metal and wood are the same."""
    v, c = (cv2.GaussianBlur(i.astype(np.float32), (0, 0), 1.2) for i in (vic, cur))
    green = v[..., 1] - v[..., 2] - 0.05 * v[..., 1]
    purple = np.minimum(c[..., 0], c[..., 2]) - c[..., 1] - 0.05 * c[..., 1]
    m = (np.maximum(green, 0) + np.maximum(purple, 0) > 9) & solid
    m |= rect((60, 100, 1200, 250), (60, 1740, 1200, 1890))
    m = ndimage.binary_opening(ndimage.binary_closing(np.pad(m, 9), iterations=3)[9:-9, 9:-9], iterations=2)
    lab, n = ndimage.label(m)
    return np.isin(lab, 1 + np.flatnonzero(ndimage.sum(m, lab, range(1, n + 1)) > 400))


def like(target, donor, both):
    """`donor` in the colors that `target` has at the same lightness, learned where both are known."""
    d, out = np.clip(grey(donor), 0, 255).astype(np.uint8), np.zeros_like(target)
    n = np.bincount(d[both], minlength=256).astype(np.float64)
    for c in range(3):
        total = np.bincount(d[both], weights=target[..., c][both], minlength=256)
        k = lambda v: ndimage.gaussian_filter1d(v, 5)
        lut = np.maximum.accumulate(k(total) / np.maximum(k(n), 1e-6))
        out[..., c] = lut[d]
    return out


def main():
    first = scan("Copper")
    cards = {name: [scan(c) if name == "treasure" else onto(first, scan(c)) for c in names] for name, names in CARDS.items()}
    alpha = opacity(cards["treasure"])
    solid = alpha > 0.99
    window = ndimage.binary_dilation(alpha < 0.99, iterations=9)
    paint = painted(cards["victory"][0], cards["curse"][0], solid)

    frames, known = {}, {}
    for name, list_ in cards.items():
        s = np.stack(list_).astype(np.float32)
        bad = np.stack([ink(c, [TITLE, TYPES, ICON]) for c in list_])
        blank = bad.all(0)
        f = np.nanmedian(np.where(bad[..., None] & ~blank[None, ..., None], np.nan, s), 0)
        k = ~bad.all(0) & ~rect(COST, *(CORNERS if name == "treasure" else []))
        if name != "treasure":  # these lie a pixel or two off beside the art
            k &= ~window & ~rect((110, 1916, 1150, H), (68, 1948, 1190, H), (1135, 1934, 1190, H))
        frames[name], known[name] = f, k & solid

    M = mirror(frames["victory"], known["victory"])
    banners = rect((0, 0, W, 300), (0, 1690, W, H))
    out = {}
    for name in frames:
        f, k = frames[name].copy(), known[name].copy()
        edge = k.copy()
        donors = []
        flip = lambda n: (flipped(frames[n], M), flipped(known[n].astype(np.uint8) * 255, M) > 250)
        others = [n for n in frames if n != name]
        for n in others:
            donors.append((frames[n], known[n]))
        for n in [name, *others]:
            g, kg = flip(n)
            donors.append((g, kg & banners))
        for g, kg in donors:
            hole = ~k & kg & solid
            if not hole.any():
                continue
            both = edge & kg & paint
            c = like(frames[name], g, both)
            # as light as the paper around the hole
            use = (edge & kg & paint).astype(np.float32)
            blur = lambda v: cv2.GaussianBlur(v * use, (0, 0), 30)
            gain = np.clip((blur(grey(frames[name])) + 0.02) / (blur(grey(c)) + 0.02), 0.85, 1.15)
            c *= gain[..., None]
            # wood and metal are the same on all
            c = np.where(paint[..., None], c, g)
            f[hole] = c[hole]
            k |= hole
        lost = solid & ~k
        print(name, "not filled:", int(lost.sum()))
        if lost.any():
            f = cv2.inpaint(np.clip(f, 0, 255).astype(np.uint8), (lost * 255).astype(np.uint8), 5, cv2.INPAINT_TELEA).astype(np.float32)
        # no hard line where the filling starts
        seam = ndimage.binary_dilation(edge, iterations=2) & ndimage.binary_dilation(~edge, iterations=2) & solid & paint
        f = np.where(ndimage.gaussian_filter(seam.astype(np.float32), 1)[..., None] > 0.4, cv2.GaussianBlur(f, (0, 0), 1.2), f)
        f[rect(*CREDITS)] = 0
        # beyond the frame its own colors go on, so that the soft edge has no foreign ones
        f = np.where(solid[..., None], f, np.where(alpha[..., None] > 0, soft(f, solid, 3), 0))
        out[name] = np.clip(f, 0, 255).astype(np.uint8)
    red = np.clip(ndimage.gaussian_filter((paint | (ndimage.binary_dilation(paint, iterations=4) & ~solid)).astype(np.float32), 0.8), 0, 1)
    red[alpha == 0] = 0
    os.makedirs(OUT, exist_ok=True)
    for name, i in out.items():
        cv2.imwrite(f"{OUT}/{name}.jpg", i, [cv2.IMWRITE_JPEG_QUALITY, 92])
    cv2.imwrite(f"{OUT}/alpha.png", np.round(alpha * 255).astype(np.uint8))
    m = np.zeros((H, W, 3), np.uint8)
    m[..., 2] = np.round(red * 255)
    m[..., 1] = 255 - m[..., 2]
    cv2.imwrite(f"{OUT}/masks.png", m)


main()
