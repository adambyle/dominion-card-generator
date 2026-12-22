"""Every full-size printing of the base-set cards (their wiki pages' card histories).

    python research/fetch_history.py [set]   -> research/ref_history/<Card>~<version>.jpg

The newest base-set images on the wiki come from another card generator and are not references
(the owner's call, 2026-12-21); these are what may replace them. 3 connections, short pauses.
"""
import json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from fetch_refs import wiki_url

OUT = os.path.join(HERE, "ref_history")
CARDS = r"C:\Users\adamb\Documents\code\projects\dominion-randomizer\src\data\cards.json"


def get(job):
    out, url = job
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 card-research"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        if data[:2] != b"\xff\xd8":
            return url, "not a JPEG"
        with open(out, "wb") as f:
            f.write(data)
        time.sleep(0.3)
        return url, None
    except Exception as e:
        return url, str(e)


if __name__ == "__main__":
    want = sys.argv[1] if len(sys.argv) > 1 else "dominion"
    names = {c["wikiTitle"] for c in json.load(open(CARDS, encoding="utf8"))["cards"] if c["set"] == want}
    os.makedirs(OUT, exist_ok=True)
    jobs = []
    for line in open(os.path.join(HERE, "wiki_versions.txt"), encoding="utf8"):
        if line.startswith("#") or "=" not in line:
            continue
        n, vs = line.strip().split("=", 1)
        if n.replace("_", " ") not in names:
            continue
        for v in vs.split(","):
            ver, _, w = v.partition("@")
            if not ver[:4].isdigit() or (w and int(w) < 1200):
                continue
            out = os.path.join(OUT, f"{n.replace('_', ' ')}~{ver}.jpg")
            if not os.path.exists(out):
                jobs.append((out, wiki_url(f"{n}~English~{ver}.jpg")))
    print(len(jobs), "to fetch")
    with ThreadPoolExecutor(3) as ex:
        bad = [r for r in ex.map(get, jobs) if r[1]]
    print("failed:", bad)
