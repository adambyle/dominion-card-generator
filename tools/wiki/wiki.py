"""Shared by the scripts in this folder: where things are, and how to address the wiki's images.

Card data and image URLs come from the dominion-randomizer project next to this one (set
RANDOMIZER_DIR if it is elsewhere). Scans go to research/ref* (git-ignored).
"""
import hashlib
import json
import os
import urllib.parse

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
RANDOMIZER = os.environ.get("RANDOMIZER_DIR") or os.path.join(ROOT, "..", "dominion-randomizer")
CARDS = os.path.join(RANDOMIZER, "src", "data", "cards.json")
MANIFEST = os.path.join(RANDOMIZER, "data", "raw", "wiki-images.json")
RESEARCH = os.path.join(ROOT, "research")
UA = {"User-Agent": "Mozilla/5.0 card-research"}


def card_data():
    return json.load(open(CARDS, encoding="utf8"))


def card_file(card):
    """The scan's file name ("Smithy.jpg")."""
    return card.get("image") or card["wikiTitle"] + ".jpg"


def manifest():
    """{"File:<name>": {url, file, w, h}} from the randomizer's list of the wiki's images."""
    d = json.load(open(MANIFEST, encoding="utf8"))
    files = dict(d["files"])
    for lst in d["categories"].values():
        for img in lst:
            files.setdefault(img["file"], img)
    return files


def versions():
    """{Card_name: [(version, width)]} from research/wiki_versions.txt (full-size scans are 1260 wide)."""
    out = {}
    for line in open(os.path.join(RESEARCH, "wiki_versions.txt"), encoding="utf8"):
        if line.startswith("#") or "=" not in line:
            continue
        name, vs = line.strip().split("=", 1)
        out[name] = [(v.partition("@")[0], int(v.partition("@")[2] or 1260)) for v in vs.split(",")]
    return out


def wiki_url(filename):
    """MediaWiki image URL: the path comes from the MD5 of the file name (spaces → underscores)."""
    f = filename.replace(" ", "_")
    h = hashlib.md5(f.encode()).hexdigest()
    return f"https://wiki.dominionstrategy.com/images/{h[0]}/{h[:2]}/{urllib.parse.quote(f)}"
