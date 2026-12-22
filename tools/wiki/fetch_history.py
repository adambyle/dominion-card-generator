"""Every full-size printing of the base-set cards (their wiki pages' card histories).

    python tools/wiki/fetch_history.py [set]   -> research/ref_history/<Card>~<version>.jpg

The newest base-set images on the wiki come from another card generator and are not references
(the owner's call, 2026-12-21); these are what may replace them. 3 connections, short pauses.
"""
import os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wiki import RESEARCH, UA, card_data, versions, wiki_url

OUT = os.path.join(RESEARCH, "ref_history")


def get(job):
    out, url = job
    req = urllib.request.Request(url, headers=UA)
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
    names = {c["wikiTitle"] for c in card_data()["cards"] if c["set"] == want}
    os.makedirs(OUT, exist_ok=True)
    jobs = []
    for n, vs in versions().items():
        if n.replace("_", " ") not in names:
            continue
        for ver, w in vs:
            if not ver[:4].isdigit() or w < 1200:
                continue
            out = os.path.join(OUT, f"{n.replace('_', ' ')}~{ver}.jpg")
            if not os.path.exists(out):
                jobs.append((out, wiki_url(f"{n}~English~{ver}.jpg")))
    print(len(jobs), "to fetch")
    with ThreadPoolExecutor(3) as ex:
        bad = [r for r in ex.map(get, jobs) if r[1]]
    print("failed:", bad)
