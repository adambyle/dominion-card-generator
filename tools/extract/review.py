"""Visual checks for the frame assets (output in research/out/, git-ignored).

    python tools/extract/review.py sheet  [card names...]   real scans (top) vs composed frames (bottom)
    python tools/extract/review.py ends   [card names...]   bottom-banner ends and flaps, real vs composed:
                                                             columns = real left | ours left | real right | ours right
    python tools/extract/review.py banners [card names...]  title + type banners, real (top) vs composed (bottom)
    python tools/extract/review.py masks                     regions.png, split.png and flaps over the Action frame

Composed frames sit on top of the real scan, so the real art shows through the art window.
"""
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, ROOT, WORK, cards_by_file
from compose import compose

OUT = os.path.join(ROOT, "research", "out")
DEFAULT = ["Mill", "Astrolabe", "Duplicate", "Bat", "Ghost Town", "Tunnel", "Caravan Guard",
           "Fool's Gold", "Humble Castle", "Amulet", "Gardens", "Moat"]


def pair(name):
    c = cards_by_file()[name + ".jpg"]
    real = Image.open(os.path.join(ROOT, "research", "ref", name + ".jpg")).convert("RGB").resize((1260, 2016))
    comp = Image.fromarray(compose(c["types"]))
    over = real.convert("RGBA")
    over.alpha_composite(comp)
    return real, over.convert("RGB")


def sheet(names, w=210, h=336):
    out = Image.new("RGB", (w * len(names), h * 2), "black")
    for i, n in enumerate(names):
        real, comp = pair(n)
        out.paste(real.resize((w, h)), (i * w, 0))
        out.paste(comp.resize((w, h)), (i * w, h))
    return out


def ends(names, s=260):
    out = Image.new("RGB", (4 * s, s * len(names)), "black")
    L, R = (0, 1680, 260, 1940), (1000, 1680, 1260, 1940)
    for i, n in enumerate(names):
        real, comp = pair(n)
        for j, (im, b) in enumerate([(real, L), (comp, L), (real, R), (comp, R)]):
            out.paste(im.crop(b).resize((s, s)), (j * s, i * s))
    return out


def banners(names, w=630):
    rows = []
    for n in names:
        real, comp = pair(n)
        for im in (real, comp):
            top = im.crop((0, 20, 1260, 230))
            bot = im.crop((0, 1690, 1260, 1940))
            row = Image.new("RGB", (1260, 460))
            row.paste(top, (0, 0))
            row.paste(bot, (0, 210))
            rows.append(row.resize((w, w * 460 // 1260)))
    out = Image.new("RGB", (w, sum(r.height for r in rows)))
    y = 0
    for r in rows:
        out.paste(r, (0, y))
        y += r.height
    return out


def masks():
    frame = np.asarray(Image.open(os.path.join(ASSETS, "frame_action.png")).convert("RGB")).astype(np.float32)
    lab = np.asarray(Image.open(os.path.join(ASSETS, "regions.png")))
    split = np.asarray(Image.open(os.path.join(ASSETS, "split.png"))).astype(np.float32) / 255
    colors = {1: (255, 60, 60), 2: (60, 120, 255), 3: (60, 200, 60), 4: (230, 200, 40)}
    vis = frame * 0.45
    for k, c in colors.items():
        vis[lab == k] = vis[lab == k] * 0.4 + np.array(c) * 0.6
    vis = vis * (1 - split[..., None] * 0.6) + split[..., None] * 0.6 * 255
    fl = os.path.join(WORK, "flaps.png")
    if os.path.exists(fl):
        f = np.asarray(Image.open(fl)) > 127
        vis[f] = (255, 0, 255)
    return Image.fromarray(np.clip(vis, 0, 255).astype(np.uint8))


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "sheet"
    names = sys.argv[2:] or (DEFAULT if mode == "sheet" else ["Mill", "Ghost Town", "Caravan Guard", "Tunnel"])
    img = {"sheet": lambda: sheet(names), "ends": lambda: ends(names), "banners": lambda: banners(names),
           "masks": masks}[mode]()
    path = os.path.join(OUT, f"review_{mode}.png")
    img.save(path)
    print("wrote", path)
