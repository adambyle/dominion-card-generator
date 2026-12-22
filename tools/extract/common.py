"""Shared helpers for extracting card-frame assets from the wiki scans.

Scans live in research/ref/ (git-ignored). Everything works in proof space: 1260 x 2016.
"""
import json
import os

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
REF = os.path.join(ROOT, "research", "ref")
WORK = os.path.join(ROOT, "research", "out", "extract")  # intermediate files (git-ignored)
ASSETS = os.path.join(ROOT, "assets", "portrait")  # final plates (committed)
SEED = os.path.join(os.path.dirname(os.path.abspath(__file__)), "seed")  # results of the first extraction, still used
RANDOMIZER = os.environ.get("RANDOMIZER_DIR") or os.path.join(ROOT, "..", "dominion-randomizer")
CARDS = os.path.join(RANDOMIZER, "src", "data", "cards.json")

W, H = 1260, 2016

# --- regions (proof space) -------------------------------------------------
ART = (60, 205, 1197, 1062)            # x0, y0, x1, y1 of the art window

# --- color rules (docs/colors.md; the app has the same in src/render/colors.ts) ---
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
    """A full-size second-edition scan (tools/wiki/editions.py). First-edition cards and printings are
    left out, and so are the half-size scans (most of Cornucopia & Guilds, 2024)."""
    global _printings
    if _printings is None:
        _printings = json.load(open(os.path.join(ROOT, "research", "printings.json"), encoding="utf8"))
    p = _printings.get(os.path.basename(name))
    return bool(p and p[1] >= 1200)


def load(path, mode="RGB"):
    return np.asarray(Image.open(path).convert(mode))


def save(arr, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(arr).save(path)
