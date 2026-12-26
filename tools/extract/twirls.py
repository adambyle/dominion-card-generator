"""Which parts of the ribbons have the second color, where split.png and the plates can't say.

assets/portrait/twirls.png
red    grey on a Night card with one other color, for plates with the layout of alpha_a.png, from Werewolf
green  the same for alpha_b.png, from the four Night - Duration cards
blue   color 2 of a two-color card whose color 1 has the layout of alpha_b.png, from Duration - Reaction
assets/portrait/split.png
the same for alpha_a.png: publish.py's twirls, carried on to the ribbons' edges

The second twirl and the curl at the lower right have the second color, the rest the
first. On Night cards what isn't grey stays out: the rods (brown) and the other ribbons (orange or bright). Where the
twirl meets the rod, the plates decide: paint differs from plate to plate, wood doesn't.
Run from the repo root after publish.py and register.py:  python tools/extract/twirls.py   (~5 s)
"""
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, H, REF, W, load, save
from publish import split_mask
from register import load_reg

# opacity, plates, cards, rows of the second twirl, rows of its lower half (only rods beside it), rows of the curl
LAYOUTS = [
    ("alpha_a.png", ["action", "treasure", "victory", "reserve"], ["Werewolf"], (355, 625), (460, 608), (785, 885)),
    ("alpha_b.png", ["duration", "reaction"], ["Ghost Town", "Crypt", "Cobbler", "Den of Sin"], (335, 600), (440, 588), (755, 850)),
]
PAIRS = ["Caravan Guard", "Pirate", "Stowaway", "Village Green"]  # blue on orange
SIDE = 135  # the ribbons lie this far in from the card's sides


def paint(names):
    p = np.stack([load(os.path.join(ASSETS, "plates", f"{n}.jpg")).astype(np.float32) for n in names])
    p = np.stack([cv2.GaussianBlur(a, (0, 0), 1.0) for a in p])
    lum = p @ np.float32([0.299, 0.587, 0.114])
    c = np.stack([p[..., 0] - lum, p[..., 2] - lum], -1) / (lum[..., None] + 25)
    return (c.max(0) - c.min(0)).max(-1) > 0.13


def twirls(alpha, plates, cards, twirl, lower, curl):
    scan = np.median(np.stack([load_reg(os.path.join(REF, f"{c}.jpg")) for c in cards]), 0).astype(np.float32)
    soft = cv2.GaussianBlur(scan, (0, 0), 1.0)
    grey = (soft.max(-1) - soft.min(-1) < 22) & (soft.max(-1) < 125)
    where = np.zeros((H, W), bool)
    where[twirl[0]:twirl[1], :SIDE] = where[twirl[0]:twirl[1], W - SIDE:] = True
    where[curl[0]:curl[1], W - SIDE:] = True
    # under the art the frame ends; its soft edge belongs to the ribbon
    shown = cv2.dilate((load(os.path.join(ASSETS, alpha), "L") > 8).astype(np.uint8), np.ones((5, 5))) > 0
    beside = np.zeros((H, W), bool)
    beside[lower[0]:lower[1]] = beside[curl[0]:curl[1], W - SIDE:] = True
    m = ((grey | beside & paint(plates)) & where & shown).astype(np.uint8)
    if alpha == "alpha_a.png":   # the tip beside the left rod, where publish.py closes a notch
        pale = load(os.path.join(ASSETS, "plates", "action.jpg"))[375:396, 28:70].min(-1) > 110
        m[375:396, 28:70] |= pale
    return tidy(m)


def tidy(m):
    """Without specks of the mask in the rods, and specks of the rest in the ribbons."""
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    for v, least in ((1, 250), (0, 120)):
        _, lab, st, _ = cv2.connectedComponentsWithStats((m == v).astype(np.uint8), connectivity=4)
        for i in range(1, len(st)):
            if st[i, cv2.CC_STAT_AREA] < least:
                m[lab == i] = 1 - v
    return cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.8)


def second():
    scan = np.median(np.stack([load_reg(os.path.join(REF, f"{c}.jpg")) for c in PAIRS]), 0).astype(np.float32)
    soft = cv2.GaussianBlur(scan, (0, 0), 1.0)
    _, _, _, twirl, _, curl = LAYOUTS[1]
    m = soft[..., 2] > soft[..., 0]
    where = np.zeros((H, W), bool)
    where[twirl[0]:twirl[1], :SIDE] = where[twirl[0]:twirl[1], W - SIDE:] = True
    where[curl[0]:curl[1], W - SIDE:] = True
    return tidy((m & where).astype(np.uint8))


def to_the_edge(m, whole, plates, curl):
    """The twirls' color `m` over the rim it leaves, within the `whole` twirl. The ribbon's back, which shows
    below its end, stays color 1: it is what is left over and more than a few px wide. The `curl` shows none."""
    m = np.where(cv2.dilate(whole, np.ones((5, 5))) > 0.5, m, 0)
    lit = np.stack([load(os.path.join(ASSETS, "plates", f"{n}.jpg")).max(-1) for n in plates]).max(0) > 60
    rest = ((whole > 0.5) & (m < 0.5) & lit).astype(np.uint8)
    back = cv2.morphologyEx(rest, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
    back[curl[0]:curl[1]] = 0
    # one twirl on each side; below its end there is only the back
    past = np.zeros((H, W), bool)
    for side in (slice(0, W // 2), slice(W // 2, W)):
        top = cv2.morphologyEx((m[:curl[0] - 60, side] > 0.5).astype(np.uint8), cv2.MORPH_OPEN, np.ones((7, 7), np.uint8))
        _, lab, st, _ = cv2.connectedComponentsWithStats(top)
        i = 1 + st[1:, cv2.CC_STAT_AREA].argmax()
        m[:curl[0] - 60, side] *= cv2.dilate((lab == i).astype(np.uint8), np.ones((5, 5)))
        past[st[i, cv2.CC_STAT_TOP] + st[i, cv2.CC_STAT_HEIGHT]:curl[0], side] = True
    near = cv2.dilate((m > 0.5).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19)))
    near[curl[0]:curl[1]] = 1
    near[past] = 0
    rim = (rest & near & (1 - cv2.dilate(back, np.ones((5, 5), np.uint8)))).astype(np.float32)
    dark = ((whole > 0.5) & ~lit & (near > 0)).astype(np.float32)
    return np.maximum(m, cv2.GaussianBlur(np.maximum(np.maximum(rim, dark), (m > 0.5).astype(np.float32)), (0, 0), 0.6))


if __name__ == "__main__":
    a, b = (twirls(*l) for l in LAYOUTS)
    split = split_mask().astype(np.float32) / 255
    y0, y1 = 300, 950   # the ribbons
    split[y0:y1] = to_the_edge(split, a, LAYOUTS[0][1], LAYOUTS[0][5])[y0:y1]
    save((split * 255 + 0.5).astype(np.uint8), os.path.join(ASSETS, "split.png"))
    save((np.stack([a, b, to_the_edge(second(), b, LAYOUTS[1][1], LAYOUTS[1][5])], -1) * 255 + 0.5).astype(np.uint8), os.path.join(ASSETS, "twirls.png"))
