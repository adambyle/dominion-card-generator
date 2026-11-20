"""Map reference image filenames to card data from the dominion-randomizer project."""
import json, os
CARDS = r"C:\Users\adamb\Documents\code\projects\dominion-randomizer\src\data\cards.json"
_cards = json.load(open(CARDS, encoding="utf8"))["cards"]
by_file = {}
for c in _cards:
    by_file.setdefault((c.get("image") or c["wikiTitle"] + ".jpg"), c)
def card_for(path):
    return by_file.get(os.path.basename(path))
