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
        print("fail", key, e); return
    print("ok", out, img["w"], img["h"]); time.sleep(0.3)
if __name__ == "__main__":
    # fetch_refs.py <outdir> <File names...>
    # fetch_refs.py <outdir> --list research/ref_manifest.txt   (re-download the whole sample)
    outdir = sys.argv[1]
    names = sys.argv[2:]
    if names[:1] == ["--list"]:
        names = [l.strip() for l in open(names[1], encoding="utf8") if l.strip()]
    for name in names:
        fetch("File:" + name, outdir)
