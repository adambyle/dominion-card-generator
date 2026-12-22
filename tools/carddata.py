"""Real cards to start a card from -> assets/cards.json.

Second-edition cards of the randomizer's card data (../dominion-randomizer, read only; RANDOMIZER_DIR if it
is elsewhere), by research/printings.json. Text and costs only: no art.

Run from the repo root:  python tools/carddata.py
"""
import json
import os

src = os.path.join(os.environ.get("RANDOMIZER_DIR", "../dominion-randomizer"), "src/data/cards.json")
data = json.load(open(src, encoding="utf8"))
current = json.load(open("research/printings.json", encoding="utf8"))
order = [s["id"] for s in data["sets"]]
cards = [c for c in data["cards"] if (c.get("image") or c["wikiTitle"] + ".jpg") in current]
cards.sort(key=lambda c: (c["name"].casefold(), order.index(c["set"])))
keep = ("name", "set", "types", "cost", "text", "text2")
out = {"sets": {s["id"]: s["name"] for s in data["sets"]}, "cards": [{k: c[k] for k in keep if c.get(k)} for c in cards]}
with open("assets/cards.json", "w", encoding="utf8", newline="\n") as f:
    f.write('{"sets": ' + json.dumps(out["sets"], ensure_ascii=False) + ',\n"cards": [\n')
    f.write(",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in out["cards"]))
    f.write("\n]}\n")
print(len(cards), "cards")
