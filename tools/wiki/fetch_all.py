"""Download every card scan in the randomizer's card data that isn't in research/ref yet, a few at a
time (3 connections, short pauses). Uses the URLs in the randomizer's wiki manifest.

    python tools/wiki/fetch_all.py [--limit N] [--dry]

Files are named after the card record ("Smithy.jpg"). Where the manifest is stale the URL comes from
research/wiki_versions.txt (listed from the wiki's API on 2026-12-21): the newest full-size printing.
"""
import os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wiki import RESEARCH, UA, card_data, card_file, manifest, versions, wiki_url

REF = os.path.join(RESEARCH, "ref")


def newest():
    """{card name: URL of the newest full-size English printing}"""
    out = {}
    for name, vs in versions().items():
        # 2S~ / MF~ / TGG~ are scans of other makers, P: photos
        ok = [(w == 1260, w, ver) for ver, w in vs if ver[:4].isdigit() and not ver.endswith("P")]
        if ok:
            out[name.replace("_", " ")] = wiki_url(f"{name}~English~{max(ok)[2]}.jpg")
    return out


def get(job):
    name, url = job
    out = os.path.join(REF, name)
    req = urllib.request.Request(url.replace("http:", "https:"), headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        if data[:2] != b"\xff\xd8":
            return name, f"not a JPEG ({data[:40]!r})"
        with open(out, "wb") as f:
            f.write(data)
        time.sleep(0.3)
        return name, None
    except Exception as e:
        return name, str(e)


if __name__ == "__main__":
    cards = card_data()["cards"]
    os.makedirs(REF, exist_ok=True)
    have = set(os.listdir(REF))
    files = manifest()
    listed = newest()
    jobs, nomanifest = {}, []
    for c in cards:
        name = card_file(c)
        if name in have or name in jobs:
            continue
        img = files.get("File:" + name)
        if name[:-4] in listed:
            jobs[name] = listed[name[:-4]]
        elif img:
            jobs[name] = img["url"]
        else:
            nomanifest.append(name)
    todo = list(jobs.items())
    if "--limit" in sys.argv:
        todo = todo[: int(sys.argv[sys.argv.index("--limit") + 1])]
    print(len(todo), "to fetch;", len(nomanifest), "not in the manifest:", nomanifest)
    if "--dry" not in sys.argv:
        t = time.time()
        with ThreadPoolExecutor(3) as ex:
            res = list(ex.map(get, todo))
        bad = [r for r in res if r[1]]
        print("ok", len(res) - len(bad), "failed", len(bad), f"{time.time() - t:.0f}s")
        for r in bad:
            print("  ", *r)
