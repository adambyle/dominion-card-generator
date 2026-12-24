"""Builds the usual card backs (assets/backs) at the size of a real card: 59 x 91 mm at 600 dpi.

From two pictures in research/backs (see docs/sources.md):
  back_scan.webp   a scan of the usual back at 300 dpi, 65 x 97 mm with the bleed; the user's own file
  Randomizer.jpg   the wiki's small scan of a randomizer: the color of its border
The art is 51 x 83 mm in the middle of the card, measured on a real card, on this scan and on the wiki's 600 dpi Stash.

    python tools/backs/build.py          (needs opencv and numpy)
"""
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "wiki"))
from wiki import wiki_url  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC, OUT = ROOT / "research" / "backs", ROOT / "assets" / "backs"
DPMM = 600 / 25.4
CARD, ART = (59, 91), (51, 83)
W, H = round(ART[0] * DPMM), round(ART[1] * DPMM)


def load(name):
    path = SRC / name.replace("~", "_")
    if not path.exists():
        import urllib.request
        SRC.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(wiki_url(name).replace("https:", "http:"), headers={"User-Agent": "Mozilla/5.0"})
        path.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    img = cv2.imread(str(path))
    if img is None:
        raise SystemExit(f"{path} is not a picture")
    return img


def corners(img, margin):
    """The corners of the art: lines through the steps from the black edge to the art. `margin`: how far in to look."""
    g = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), (0, 0), max(0.6, img.shape[1] / 900)).astype(float)
    h, w = g.shape
    skip = round(min(w, h) * 0.02)

    def line(get, length):
        t = np.arange(int(length * 0.15), int(length * 0.85))
        d = np.array([skip + np.argmax(np.diff(get(i)[skip:margin])) + 1.0 for i in t])
        for _ in range(4):
            f = np.polyfit(t, d, 1)
            e = abs(np.polyval(f, t) - d)
            keep = e <= max(1, 2 * np.median(e))
            t, d = t[keep], d[keep]
        return f

    left, right = line(lambda i: g[i], h), line(lambda i: g[i, ::-1], h)
    top, bottom = line(lambda i: g[:, i], w), line(lambda i: g[::-1, i], w)
    right, bottom = (-right[0], w - right[1]), (-bottom[0], h - bottom[1])

    def cross(side, end):  # x = a y + b, y = c x + d
        y = (end[0] * side[1] + end[1]) / (1 - end[0] * side[0])
        return [side[0] * y + side[1], y]
    return np.float32([cross(left, top), cross(right, top), cross(right, bottom), cross(left, bottom)])


def flat(img, margin):
    to = np.float32([[0, 0], [W, 0], [W, H], [0, H]])
    return cv2.warpPerspective(img, cv2.getPerspectiveTransform(corners(img, margin), to), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def terms(x):
    r, g, b = [x[:, i] / 255 for i in range(3)]
    return np.stack([np.ones_like(r), r, g, b, r * r, g * g, b * b, r * g, g * b, r * b], 1)


def blue_border(art, real):
    """The border of a randomizer: the colors around the edge, by how those of `art` compare with a real one."""
    d = np.minimum.reduce([np.tile(np.arange(W), (H, 1)), np.tile(np.arange(W)[::-1], (H, 1)), np.tile(np.arange(H)[:, None], (1, W)), np.tile(np.arange(H)[::-1, None], (1, W))])
    ring = (d > W * 0.008) & (d < W * 0.075)
    a, b = [cv2.GaussianBlur(x, (0, 0), 5)[ring][::7].astype(np.float64) for x in (art, real)]
    keep = np.ones(len(a), bool)
    for _ in range(4):
        k = np.linalg.lstsq(terms(a[keep]), b[keep], rcond=None)[0]
        e = np.linalg.norm(terms(a) @ k - b, axis=1)
        keep = e < np.percentile(e, 85)
    new = (terms(art.reshape(-1, 3).astype(np.float64)) @ k).reshape(H, W, 3)
    mask = np.clip((W * 0.082 - d) / (W * 0.014), 0, 1)[..., None]
    return art * (1 - mask) + new * mask


def main():
    art = flat(load("back_scan.webp"), 120)
    art = cv2.GaussianBlur(art, (0, 0), 1.2).astype(np.float32)  # less of the dots it is printed with
    art += 0.8 * (art - cv2.GaussianBlur(art, (0, 0), 3))
    art = np.clip(art, 0, 255)
    blue = blue_border(art, flat(load("Randomizer.jpg"), 14))
    OUT.mkdir(parents=True, exist_ok=True)

    def save(name, art, turn=False):
        card = np.zeros((round(CARD[1] * DPMM), round(CARD[0] * DPMM), 3), np.uint8)
        y, x = (card.shape[0] - H) // 2, (card.shape[1] - W) // 2
        card[y:y + H, x:x + W] = np.clip(art, 0, 255).astype(np.uint8)
        if turn:
            card = cv2.rotate(card, cv2.ROTATE_90_COUNTERCLOCKWISE)
        cv2.imwrite(str(OUT / f"{name}.jpg"), card, [cv2.IMWRITE_JPEG_QUALITY, 88])
        print(name, card.shape, (OUT / f"{name}.jpg").stat().st_size // 1024, "KB")

    save("portrait", art)
    save("landscape", art, True)  # on a landscape the same picture lies on its side
    save("randomizer", blue)


if __name__ == "__main__":
    main()
