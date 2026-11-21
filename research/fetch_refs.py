"""Download full-resolution wiki card scans listed on the command line (or a default sample).
Uses the dominion-randomizer manifest for URLs. Output: research/ref/<name>.jpg (git-ignored)."""
import json, sys, os, urllib.request, time
MANIFEST = r"C:\Users\adamb\Documents\code\projects\dominion-randomizer\data\raw\wiki-images.json"
d = json.load(open(MANIFEST, encoding="utf8"))
files = dict(d["files"])
for lst in d["categories"].values():
    for img in lst: files.setdefault(img["file"], img)
def fetch(key, outdir):
    img = files.get(key)
    if not img: print("missing", key); return
    url = img["url"].replace("http:", "https:")
    ext = os.path.splitext(url)[1]
    out = os.path.join(outdir, key[5:].rsplit(".",1)[0] + ext)
    if os.path.exists(out): return
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 card-research"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: open(out, "wb").write(r.read())
    except Exception as e:
        # the wiki renamed many scans to "Name~English~Year.jpg"; try that before giving up
        if renamed(key[5:], out):
            return
        print("fail", key, e); return
    print("ok", out, img["w"], img["h"]); time.sleep(0.3)


def wiki_url(filename):
    """MediaWiki image URL: the path comes from the MD5 of the file name (spaces → underscores)."""
    import hashlib, urllib.parse
    f = filename.replace(" ", "_")
    h = hashlib.md5(f.encode()).hexdigest()
    return f"https://wiki.dominionstrategy.com/images/{h[0]}/{h[:2]}/{urllib.parse.quote(f)}"


def renamed(name, out, years=range(2008, 2027)):
    base, ext = name.rsplit(".", 1)
    for y in years:
        url = wiki_url(f"{base}~English~{y}.{ext}")
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 card-research"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r: open(out, "wb").write(r.read())
        except Exception:
            continue
        print("ok", out, f"(renamed: ~English~{y})"); time.sleep(0.3)
        return True
    return False
if __name__ == "__main__":
    # fetch_refs.py <outdir> <File names...>
    # fetch_refs.py <outdir> --list research/ref_manifest.txt   (re-download the whole sample)
    outdir = sys.argv[1]
    names = sys.argv[2:]
    if names[:1] == ["--list"]:
        names = [l.strip() for l in open(names[1], encoding="utf8") if l.strip()]
    for name in names:
        fetch("File:" + name, outdir)
