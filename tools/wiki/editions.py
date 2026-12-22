"""Which cards and which printing of each to compare with: second edition only.

A card that only came in first-edition boxes is left out. For the others, the printing is chosen by
edition first and size second: never older than the set's second edition (2016 for sets without one,
when the current formatting came in), full size if there is one, else at least 600 px wide, newest.
The base set uses its 2016 images only (the 2021 ones come from another card generator).

    python tools/wiki/editions.py [--dry]   checks research/ref against the wiki (HEAD requests),
                                          moves wrong printings to research/ref_old and fetches
                                          the right ones; writes research/printings.json
"""
import json, os, re, shutil, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wiki import RESEARCH, UA, card_data, card_file, manifest, versions, wiki_url

REF, OLD = os.path.join(RESEARCH, "ref"), os.path.join(RESEARCH, "ref_old")
DATA = card_data()
SECOND = {b["set"]: int(b["released"][:4]) for b in DATA["boxes"] if b.get("edition") == 2}


def first_edition(card):
    """Only ever printed in a first-edition box (removed by the second edition)."""
    return all(b.endswith("-1") for b in card["boxes"])


def choose(card, vs, current=None):
    """(version, width) or None; `current` = the version the wiki shows now, which wins ties in a year."""
    ok = []
    for ver, w in vs:
        if not re.fullmatch(r"\d{4}[a-z]?", ver) or w < 600:  # 2S~ / MF~ / TGG~: other makers; P: photos
            continue
        y = int(ver[:4])
        if y != 2016 if card["set"] == "dominion" else y < SECOND.get(card["set"], 2016):
            continue
        ok.append((w >= 1200, y, ver == current, ver, w))
    return max(ok)[3:] if ok else None


def head(job):
    name, url = job
    try:
        with urllib.request.urlopen(urllib.request.Request(url, method="HEAD", headers=UA), timeout=60) as r:
            return name, int(r.headers["Content-Length"])
    except Exception as e:
        return name, str(e)


def fetch(job):
    name, url = job
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
            data = r.read()
        if data[:2] != b"\xff\xd8":
            return name, "not a JPEG"
        path = os.path.join(REF, name)
        if os.path.exists(path):
            os.makedirs(OLD, exist_ok=True)
            shutil.move(path, os.path.join(OLD, name))
        with open(path, "wb") as f:
            f.write(data)
        time.sleep(0.2)
        return name, None
    except Exception as e:
        return name, str(e)


if __name__ == "__main__":
    V = versions()
    shown = {n[5:]: (re.search(r"~(\w+)\.jpg$", f["file"]) or [None, None])[1] for n, f in manifest().items()}
    want, none, gone = {}, [], []
    for c in DATA["cards"]:
        name = card_file(c)
        key = name[:-4].replace(" ", "_")
        if first_edition(c):
            gone.append(name)
        elif (v := choose(c, V.get(key, []), shown.get(name))):
            want[name] = (v[0], v[1], wiki_url(f"{key}~English~{v[0]}.jpg"))
        else:
            none.append((name, c["set"], V.get(key)))
    print(len(want), "with a printing;", len(gone), "first-edition cards;", len(none), "without:")
    for n in none:
        print("  ", *n)
    with ThreadPoolExecutor(4) as ex:
        size = dict(ex.map(head, [(n, u) for n, (_, _, u) in want.items()]))
    bad = [(n, s) for n, s in size.items() if isinstance(s, str)]
    print("HEAD failed:", len(bad), bad[:8])
    local = lambda n: os.path.getsize(os.path.join(REF, n)) if os.path.exists(os.path.join(REF, n)) else 0
    todo = [n for n, s in size.items() if isinstance(s, int) and s != local(n)]
    by = {}
    sets = {card_file(c): c["set"] for c in DATA["cards"]}
    for n in todo:
        by.setdefault(sets[n], []).append(n[:-4] + "~" + want[n][0])
    print(len(todo), "are another printing here:")
    for s, l in by.items():
        print("  ", s, len(l), l[:12])
    if "--dry" not in sys.argv:
        with ThreadPoolExecutor(4) as ex:
            print("failed:", [r for r in ex.map(fetch, [(n, want[n][2]) for n in todo]) if r[1]])
        json.dump({n: [v[0], v[1]] for n, v in want.items() if isinstance(size[n], int)}, open(os.path.join(RESEARCH, "printings.json"), "w"), indent=0)
