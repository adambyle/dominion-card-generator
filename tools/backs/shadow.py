"""Builds the frame and the banner on the back of Shadow cards (assets/backs/shadow.webp), 1260 x 2016 like a card.

The five real ones (the wiki's <Name>~Back~English~2024.jpg) have the same frame and banner over different art, so what
is common to them is the overlay: where the art shows through, how strongly, is a line fitted through the five.

    python tools/backs/shadow.py          (needs opencv, numpy and Pillow; the scans go to research/backs/shadow)
"""
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "wiki"))
from wiki import wiki_url  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC, OUT = ROOT / "research" / "backs" / "shadow", ROOT / "assets" / "backs"
NAMES = ["Alley", "Fishmonger", "Ninja", "Ronin", "Tanuki"]
W, H = 630, 1008
BANNER = (slice(800, 925), slice(55, 565))
OUTER = 14  # the black around the frame


def load(name):
    path = SRC / f"{name}.jpg"
    if not path.exists():
        import urllib.request
        SRC.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(wiki_url(f"{name}~Back~English~2024.jpg").replace("https:", "http:"), headers={"User-Agent": "Mozilla/5.0"})
        path.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    return cv2.imread(str(path))


def grown(mask, r):
    return cv2.dilate(mask.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))) > 0


def shade(scans, solid, reach=26):
    """How dark the frame's soft shadow is. Up to `reach` px from the frame the art is guessed from farther in and
    compared with what shows; then the blur of the frame's shape that explains it best is taken, which has no traces of
    the art."""
    near = grown(solid, reach)
    art = np.stack([cv2.inpaint(s, near.astype(np.uint8), 3, cv2.INPAINT_TELEA) for s in scans]).astype(np.float32).mean(3)
    seen = scans.astype(np.float32).mean(3)
    ring = near & ~grown(solid, 2)
    ring[BANNER[0].start - 10:] = False
    dark = 1 - np.median(seen / np.maximum(art, 20), 0)
    best = None
    for sigma in np.arange(2, 12, 0.5):
        blur = cv2.GaussianBlur(solid.astype(np.float32), (0, 0), sigma)
        for power in (1, 1.25, 1.5, 2):
            x = blur[ring] ** power
            k = float((x * dark[ring]).sum() / (x * x).sum())
            e = np.abs(np.clip(k * x, 0, 1) - dark[ring]).mean()
            if best is None or e < best[0]:
                best = (e, sigma, power, k, np.clip(k * blur ** power, 0, 1))
    print("shadow: error %.3f, sigma %.1f, power %.2f, strength %.2f" % best[:4])
    return best[4]


def main():
    scans = np.stack([load(n) for n in NAMES])
    # the banner is not in the same place on all of them: take those where it is
    gray = scans.astype(np.float32).mean(3)
    parts = [g[BANNER] for g in gray]
    ref = parts[NAMES.index("Ninja")]
    shift = [cv2.phaseCorrelate(ref, p, cv2.createHanningWindow(ref.shape[::-1], cv2.CV_32F))[0] for p in parts]
    same = [i for i, (x, y) in enumerate(shift) if abs(x) < 1 and abs(y) < 1]
    print("banner in one place on", [NAMES[i] for i in same])

    sd = scans.astype(np.float32).std(0).max(2)
    calm = cv2.morphologyEx((cv2.GaussianBlur(sd, (0, 0), 0.8) < 12).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5)))
    calm[BANNER] = 0
    _, label = cv2.connectedComponents(calm)
    frame = label == label[40, 25]
    frame[:OUTER] = frame[-OUTER:] = frame[:, :OUTER] = frame[:, -OUTER:] = True
    frame &= grown(frame[:, ::-1], 1)  # it is the same on both sides; art can look calm by chance
    dark = shade(scans, frame)
    mid = np.median(scans, 0).astype(np.uint8)
    # the frame's colors go on under its smooth edge
    stone = cv2.inpaint(mid, (grown(frame, 4) & ~frame).astype(np.uint8), 3, cv2.INPAINT_TELEA).astype(np.float32)
    cover = cv2.GaussianBlur(frame.astype(np.float32), (0, 0), 0.6)[..., None]
    alpha = (cover + dark[..., None] * (1 - cover))[..., 0]
    color = stone * cover  # the shadow is black

    sel = scans[same]
    sdb = sel.astype(np.float32).std(0).max(2)
    b = np.zeros((H, W), np.uint8)
    b[BANNER] = (cv2.GaussianBlur(sdb, (0, 0), 0.8) < 14)[BANNER]
    b = cv2.morphologyEx(b, cv2.MORPH_CLOSE, np.ones((9, 9)))
    n, label, stats, _ = cv2.connectedComponentsWithStats(b)
    banner = (label == 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])).astype(np.uint8)
    outline, _ = cv2.findContours(banner, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    banner = cv2.drawContours(banner, outline, -1, 1, cv2.FILLED) > 0  # also where the words are
    paper = np.median(sel, 0).astype(np.uint8)
    # without its words
    ink = np.zeros((H, W), bool)
    inside = cv2.erode(banner.astype(np.uint8), np.ones((9, 9))) > 0
    ink[inside] = (paper.max(2) < 185)[inside]
    ys, xs = np.nonzero(ink)
    print("text", xs.min(), xs.max(), ys.min(), ys.max())
    paper = cv2.inpaint(paper, (grown(ink, 3) & banner).astype(np.uint8), 5, cv2.INPAINT_TELEA).astype(np.float32)
    ys, xs = np.nonzero(banner)
    print("banner", xs.min(), xs.max() + 1, ys.min(), ys.max() + 1)
    edge = cv2.GaussianBlur(cv2.erode(banner.astype(np.uint8), np.ones((3, 3))).astype(np.float32), (0, 0), 0.7)[..., None]
    a = alpha[..., None] * (1 - edge) + edge
    c = color * (1 - edge) + paper * edge
    c[:OUTER - 2] = c[2 - OUTER:] = c[:, :OUTER - 2] = c[:, 2 - OUTER:] = 0

    big = lambda x: cv2.resize(x, (2 * W, 2 * H), interpolation=cv2.INTER_CUBIC)
    a, c = np.clip(big(a[..., 0]), 0, 1), np.clip(big(c), 0, 255)
    rgb = np.where(a[..., None] > 0.004, c / np.maximum(a, 0.004)[..., None], 0)
    out = np.dstack([np.clip(rgb, 0, 255)[..., ::-1], a * 255]).round().astype(np.uint8)
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(out, "RGBA").save(OUT / "shadow.webp", quality=90, alpha_quality=95, method=6)
    print((OUT / "shadow.webp").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
