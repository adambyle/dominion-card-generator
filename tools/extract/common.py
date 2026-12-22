"""Shared helpers for extracting card-frame assets from the wiki scans.

Scans live in research/ref/ (git-ignored). Everything works in proof space: 1260 x 2016.
"""
import glob
import json
import os

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
REF = os.path.join(ROOT, "research", "ref")
WORK = os.path.join(ROOT, "research", "out", "extract")  # intermediate files (git-ignored)
ASSETS = os.path.join(ROOT, "assets", "portrait")  # final plates (committed)
CARDS = r"C:\Users\adamb\Documents\code\projects\dominion-randomizer\src\data\cards.json"

W, H = 1260, 2016

# --- regions (proof space) -------------------------------------------------
ART = (60, 205, 1197, 1062)            # x0, y0, x1, y1 of the art window
TITLE_BANNER = (0, 40, W, 222)
TYPE_BANNER = (0, 1765, W, 1925)
TEXT_BOX = (60, 1062, 1200, 1770)
CREDITS = (0, 1925, W, H)

# --- color rules (see research/NOTES.md section 5) -------------------------
COLOR_OF = {
    "Action": "action", "Treasure": "treasure", "Victory": "victory", "Curse": "curse",
    "Reaction": "reaction", "Duration": "duration", "Reserve": "reserve",
    "Ruins": "ruins", "Shelter": "shelter",
}
MODIFIERS = {"duration", "reaction", "reserve"}
PRIORITY = ["action", "treasure", "duration", "reserve", "victory", "reaction",
            "curse", "ruins", "shelter"]


def resolve_colors(types):
    """Return (color1, color2 or None, night) for a list of card types."""
    cols = [COLOR_OF[t] for t in types if t in COLOR_OF]
    night = "Night" in types
    if "ruins" in cols:
        cols = ["ruins"]
    if MODIFIERS & set(cols):
        cols = [c for c in cols if c != "action"]
    cols = sorted(set(cols), key=PRIORITY.index)
    if not cols:
        return ("night" if night else "action", None, night)
    return (cols[0], cols[1] if len(cols) > 1 else None, night)


def box_colors(types):
    """Colors at the top and bottom of the text box. Usually the banner colors, but the
    Duration-Reaction cards (Seaside 2nd edition: Caravan Guard, Pirate, Stowaway) fade from the
    Action box to Reaction even though their banners are Duration/Reaction."""
    c1, c2, night = resolve_colors(types)
    if (c1, c2) == ("duration", "reaction") and "Action" in types:
        return ("action", "reaction")
    return (c1, c2)


# --- card data --------------------------------------------------------------
_cards = None


def cards_by_file():
    global _cards
    if _cards is None:
        _cards = {}
        for c in json.load(open(CARDS, encoding="utf8"))["cards"]:
            _cards.setdefault(c.get("image") or c["wikiTitle"] + ".jpg", c)
    return _cards


_printings = None


def trusted(name):
    """A full-size second-edition scan (research/editions.py). First-edition cards and printings are
    left out, and so are the half-size scans (most of Cornucopia & Guilds, 2024)."""
    global _printings
    if _printings is None:
        _printings = json.load(open(os.path.join(ROOT, "research", "printings.json"), encoding="utf8"))
    p = _printings.get(os.path.basename(name))
    return bool(p and p[1] >= 1200)


def portrait_scans():
    """(path, card) for every full-resolution portrait scan with card data."""
    out = []
    by = cards_by_file()
    for f in sorted(glob.glob(os.path.join(REF, "*.jpg"))):
        c = by.get(os.path.basename(f))
        if not c:
            continue
        with Image.open(f) as im:
            if im.size != (W, H):
                continue
        out.append((f, c))
    return out


def has_layout_extras(card):
    """Cards whose text box carries something besides text (excluded from plain plates)."""
    t = card["types"]
    text = card.get("text", "") + card.get("text2", "")
    return ("Traveller" in t or "Heirloom:" in text or card["kind"] == "basic"
            or "{cost:" in card.get("text", "")[:8] and card["kind"] == "basic")


def load(path, mode="RGB"):
    return np.asarray(Image.open(path).convert(mode))


def save(arr, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(arr).save(path)


def lum(a):
    a = a.astype(np.int32)
    return (a[..., 0] * 299 + a[..., 1] * 587 + a[..., 2] * 114) // 1000
