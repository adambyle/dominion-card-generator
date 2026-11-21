"""Landscape cards (2016 x 1260): scans, per-type plates, and helpers.

Landscapes come in one color per type (user decision), so each type gets its own plate:

    python tools/extract/landscape.py plates [type ...]   -> research/out/extract/ls_plate_<type>.png
    python tools/extract/landscape.py sheet               -> research/out/review_ls_plates.png

Rising Sun Events/Prophecies are only on the wiki at 1008 x 630; they are upscaled 2x (bicubic) so
they can join the stacks, but full-size scans are preferred where a type has enough of them.
"""
import os
import sys
from collections import defaultdict

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from common import REF, WORK, cards_by_file, load, save
from plates import masked_median

LW, LH = 2016, 1260
TYPES = ["Event", "Landmark", "Project", "Way", "Ally", "Trait", "Prophecy", "State", "Artifact",
         "Boon", "Hex"]


def load_ls(path):
    a = load(path)
    if a.shape[:2] != (LH, LW):
        a = cv2.resize(a, (LW, LH), interpolation=cv2.INTER_CUBIC)
    return a


def landscape_scans():
    """{type: [(path, card, full_res)]} for every landscape scan with card data."""
    out = defaultdict(list)
    by = cards_by_file()
    for f in sorted(os.listdir(REF)):
        c = by.get(f)
        if not c or c["types"][0] not in TYPES:
            continue
        with Image.open(os.path.join(REF, f)) as im:
            w, h = im.size
        if w <= h or abs(w / h - LW / LH) > 0.02:
            continue
        out[c["types"][0]].append((os.path.join(REF, f), c, (w, h) == (LW, LH)))
    return out


def files_for(t, scans, min_full=8):
    s = scans[t]
    full = [p for p, _, ok in s if ok]
    return full if len(full) >= min_full else [p for p, _, _ in s]


def plates(types):
    scans = landscape_scans()
    for t in types:
        fs = files_for(t, scans)
        if len(fs) < 3:
            print(f"{t:10s} cards={len(fs)} skipped (need 3+)")
            continue
        plate, count = masked_median(fs, loader=load_ls)
        save(plate, os.path.join(WORK, f"ls_plate_{t.lower()}.png"))
        save(np.clip(count * (255 // max(1, len(fs))), 0, 255).astype(np.uint8),
             os.path.join(WORK, f"ls_count_{t.lower()}.png"))
        print(f"{t:10s} cards={len(fs):3d} full-res={sum(1 for *_, ok in scans[t] if ok)}")


def sheet():
    ims = []
    for t in TYPES:
        p = os.path.join(WORK, f"ls_plate_{t.lower()}.png")
        if os.path.exists(p):
            ims.append(Image.open(p).resize((LW // 3, LH // 3)))
    W3, H3 = LW // 3, LH // 3
    out = Image.new("RGB", (W3 * 3 + 20, ((len(ims) + 2) // 3) * (H3 + 10)), (255, 0, 255))
    for i, im in enumerate(ims):
        out.paste(im, ((i % 3) * (W3 + 10), (i // 3) * (H3 + 10)))
    out.save(os.path.join(os.path.dirname(WORK), "review_ls_plates.png"))


# --- finished plates -------------------------------------------------------------------------
# The metal frame is the same on every landscape, but the text box and title plate are a soft
# cloudy texture that differs per card (a median of them is blotchy). So each type's plate is:
# the masked median (frame, ribbon, bottom bar) + one representative card's box / title texture
# with its text inpainted. Outputs go to assets/landscape/.

ASSETS_LS = os.path.join(os.path.dirname(WORK), "..", "..", "assets", "landscape")
ART_RECT = (80, 140, 1935, 896)  # x0, y0, x1, y1: outside this the card is always opaque


def std_map(files):
    s = np.zeros((LH, LW)); s2 = np.zeros((LH, LW))
    for f in files:
        L = cv2.cvtColor(load_ls(f), cv2.COLOR_RGB2GRAY).astype(np.float64)
        s += L; s2 += L * L
    n = len(files)
    return np.sqrt(np.maximum(s2 / n - (s / n) ** 2, 0))


def art_alpha(files, colored):
    """Frame opacity over the art window: where the frame covers the art, pixels don't vary across
    cards. (1 - a) = std / std_art, with std_art a smooth estimate from pure-art pixels."""
    std = std_map(files)
    x0, y0, x1, y1 = ART_RECT
    inside = np.zeros((LH, LW), bool); inside[y0:y1, x0:x1] = True
    art = inside & (std > 45) & ~colored
    num = cv2.blur(np.where(art, std, 0), (151, 151)); den = cv2.blur(art.astype(np.float64), (151, 151))
    std_art = np.where(den > 0.02, num / np.maximum(den, 1e-6), np.median(std[art]))
    a = np.clip(1 - std / np.maximum(std_art, 1), 0, 1)
    a = np.where(inside & ~colored, a, 1.0)
    # pure art: clean up speckle (alpha < 0.25 surrounded by art -> 0)
    a = np.where((a < 0.25) & inside, 0, a)
    a = cv2.morphologyEx((a * 255).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return a


def colored_regions(plate, kind):
    """Text box, title plate, ribbon (and Trait panels) from a strongly tinted plate."""
    r, g, b = [plate[..., i].astype(int) for i in range(3)]
    if kind == "trait":  # lavender
        m = (b - g > 18) & (b > 150)
    else:  # Way: light blue
        m = (b - r > 45) & (b > 150)
    m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m)
    keep = np.zeros(m.shape, np.uint8)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] > 3000:
            # each region is convex (box and title plate are rectangles, the ribbon a band), so the
            # hull closes notches left by set icons or lettering on the tinted plate
            ys, xs = np.nonzero(lab == i)
            hull = cv2.convexHull(np.stack([xs, ys], 1).astype(np.int32))
            cv2.fillConvexPoly(keep, hull, 1)
    return keep > 0


def ribbon_of(col):
    """The corner-ribbon component of a region map (top right)."""
    n, lab, stats, _ = cv2.connectedComponentsWithStats(col.astype(np.uint8))
    for i in range(1, n):
        x, y = stats[i, cv2.CC_STAT_LEFT], stats[i, cv2.CC_STAT_TOP]
        if x > 1600 and y < 120:
            return lab == i
    return np.zeros(col.shape, bool)


TITLE_RECT = (579, 42, 1416, 131)


# set icons sit in the top-right or bottom-right corner of the text box
ICON_RECTS = [(1795, 878, 1940, 1015), (1795, 1070, 1940, 1200)]  # reach past the box edges


def ink_mask(img, region):
    """Anything that stands out from the smooth cloudy texture: text, symbols, set icons.
    Two passes: big symbols pull a small-kernel median toward themselves, so the background is
    re-estimated with the first pass's ink inpainted away."""
    f = img.astype(np.float32)
    L = f.mean(-1)
    m = np.zeros(img.shape[:2], bool)
    bg_src = img
    for k in (61, 61):
        bg = cv2.medianBlur(bg_src, k).astype(np.float32)
        bgL = bg.mean(-1)
        d = np.abs(f - bg).max(-1)
        sat = f.max(-1) - f.min(-1)
        bgsat = bg.max(-1) - bg.min(-1)
        # black text: much darker than the local texture (relative, so contrasty textures such as
        # the Prophecy teal don't count); symbols: a clearly different saturation or color
        dark = L < bgL - np.maximum(45, 0.35 * bgL)
        m |= (dark | (np.abs(sat - bgsat) > 60) | (d > 75)) & region
        grown = cv2.dilate(m.astype(np.uint8), np.ones((15, 15), np.uint8))
        bg_src = cv2.inpaint(img, grown * 255, 9, cv2.INPAINT_TELEA)
    return cv2.dilate(m.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0


def patch_icon_corners(img, region, shift=300, feather=18):
    """Set icons sit in the box's right corners; inpainting there drags the shadow along the box
    edge inward, so instead copy the texture from `shift` px to the left, feathered."""
    out = img.astype(np.float32)
    for x0, y0, x1, y1 in ICON_RECTS:
        w = np.zeros((y1 - y0, x1 - x0), np.float32)
        w[feather:-feather, feather:-feather] = 1  # top/right/bottom feathers fall outside the box
        w = cv2.GaussianBlur(w, (0, 0), feather / 2)
        w *= region[y0:y1, x0:x1]
        src = img[y0:y1, x0 - shift:x1 - shift].astype(np.float32)
        out[y0:y1, x0:x1] = out[y0:y1, x0:x1] * (1 - w[..., None]) + src * w[..., None]
    return np.clip(out + 0.5, 0, 255).astype(np.uint8)


def inpaint(img, mask, radius=9, region=None):
    """Telea inpainting. With `region`, pixels outside it are first replaced by the nearest pixel
    inside, so the dark frame around a box can't bleed into the fill."""
    src = img
    if region is not None:
        from scipy import ndimage
        idx = ndimage.distance_transform_edt(~region, return_distances=False, return_indices=True)
        src = img[idx[0], idx[1]]
    return cv2.inpaint(src, mask.astype(np.uint8) * 255, radius, cv2.INPAINT_TELEA)


def ink_score(img, region):
    """Cheap donor ranking: dark or strongly colored pixels inside the textured regions."""
    f = img.astype(np.int16)
    L = f.mean(-1)
    sat = f.max(-1) - f.min(-1)
    return int((((L < 70) | (sat > 140)) & region).sum())


def erase_credits(plate, y0=1180, y1=1238, x0=60, x1=1956):
    """The credits sit on a horizontally uniform bar: replace each row by its median over
    columns without text (text = far from the row median)."""
    out = plate.copy()
    band = plate[y0:y1, x0:x1].astype(np.float32)
    med = np.median(band, axis=1, keepdims=True)
    text = np.abs(band - med).max(-1) > 25
    text = cv2.dilate(text.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    clean = np.where(text[..., None], np.broadcast_to(med, band.shape), band)
    # median over clean columns only
    masked = np.where(text[..., None], np.nan, band)
    rowmed = np.nanmedian(masked, axis=1, keepdims=True)
    clean = np.where(text[..., None], np.broadcast_to(rowmed, band.shape), band)
    out[y0:y1, x0:x1] = np.clip(clean, 0, 255).astype(np.uint8)
    return out


def build(types):
    from common import save as save_img
    os.makedirs(ASSETS_LS, exist_ok=True)
    scans = landscape_scans()
    way = load(os.path.join(WORK, "ls_plate_way.png"))
    trait = load(os.path.join(WORK, "ls_plate_trait.png"))
    col_std = colored_regions(way, "std")
    col_trait = colored_regions(trait, "trait")
    # types without a cost coin (Event/Project coins vary and would read as "art" in the corner)
    no_cost = [p for t in ("Landmark", "Way", "Ally", "Hex", "Boon", "State", "Prophecy")
               for p, _, ok in scans.get(t, []) if ok]
    alpha = art_alpha(no_cost, col_std)
    # Traits: the standard window, narrowed by the side panels (panel + its metal border)
    panels = col_trait & ~col_std
    # grow sideways over the panel's metal border, but barely up/down (the art runs above them)
    panels = cv2.dilate(panels.astype(np.uint8), np.ones((9, 31), np.uint8)) > 0
    x0, y0, x1, y1 = ART_RECT
    inside = np.zeros_like(panels); inside[y0:y1, x0:x1] = True
    raw_trait = art_alpha([p for p, _, ok in scans["Trait"] if ok], col_trait)
    alpha_trait = np.where(panels & inside, np.maximum(alpha, raw_trait), alpha).astype(np.uint8)
    # no corner ribbon on Traits: the art shows where other types have it
    rib = cv2.dilate(ribbon_of(col_std).astype(np.uint8), np.ones((31, 31), np.uint8)) > 0
    panel_border = cv2.dilate((col_trait & ~col_std).astype(np.uint8), np.ones((25, 31), np.uint8)) > 0
    alpha_trait = np.where(rib & inside & ~panel_border, 0, alpha_trait).astype(np.uint8)
    alpha_trait = np.where(col_trait, 255, alpha_trait).astype(np.uint8)
    save_img(alpha, os.path.join(ASSETS_LS, "alpha.png"))
    save_img(alpha_trait, os.path.join(ASSETS_LS, "alpha_trait.png"))
    save_img((col_std * 255).astype(np.uint8), os.path.join(WORK, "ls_regions.png"))
    save_img((col_trait * 255).astype(np.uint8), os.path.join(WORK, "ls_regions_trait.png"))
    landmark = load(os.path.join(WORK, "ls_plate_landmark.png"))
    for t in types:
        p = os.path.join(WORK, f"ls_plate_{t.lower()}.png")
        if not os.path.exists(p):
            print("no plate for", t); continue
        plate = load(p)
        col = col_trait if t == "Trait" else col_std
        a = alpha_trait if t == "Trait" else alpha
        # textured interiors (box, title, trait panels) come from the cleanest single card
        interior = cv2.erode(col.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        interior[:, :] &= True
        # donor: least ink; full-res scans first; cards with symbols in the box last (big symbols
        # leave smudges when inpainted)
        best = None
        for f, c, ok in scans[t]:
            img = load_ls(f)
            score = ink_score(img, interior) + (0 if ok else 10 ** 9)
            score += 10 ** 7 if "{" in (c.get("text") or "") + (c.get("text2") or "") else 0
            if best is None or score < best[0]:
                best = (score, f, img)
        _, donor_file, donor = best
        ink = ink_mask(donor, interior)
        clean = patch_icon_corners(inpaint(donor, ink, region=interior), interior)
        out = np.where(interior[..., None], clean, plate)
        # title plate: from the full-res card with the shortest title, with a looser, wider mask
        # (the big Trajan letters leave anti-aliased ghosts otherwise)
        x0, y0, x1, y1 = TITLE_RECT
        tmask = np.zeros_like(interior); tmask[y0:y1, x0:x1] = True
        tmask &= interior
        full = [(len(c["name"]), f) for f, c, ok in scans[t] if ok] or [(0, donor_file)]
        tdonor = load_ls(min(full)[1])
        f32 = tdonor.astype(np.float32)
        bgL = cv2.medianBlur(inpaint(tdonor, np.zeros_like(tmask), region=tmask), 61).astype(np.float32).mean(-1)
        tink = (f32.mean(-1) < bgL - 22) & tmask
        tink = cv2.dilate(tink.astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
        tclean = inpaint(tdonor, tink, radius=12, region=tmask)
        out = np.where(tmask[..., None], tclean, out)
        # ribbon keeps the plate (type name lettered on it); blend the interior edge softly
        if t in ("Event", "Project"):
            # cost coin in the top-left corner: take the coin-free corner from the Landmark plate
            out[0:170, 0:190] = landmark[0:170, 0:190]
        out = erase_credits(out)
        out[a == 0] = 0  # art window: black (compresses well; the art goes there)
        Image.fromarray(out).save(os.path.join(ASSETS_LS, f"{t.lower()}.jpg"), quality=92)
        print(f"{t:10s} donor={os.path.basename(donor_file)} ink px={int(ink.sum())}")


if __name__ == "__main__":
    cmd, *args = sys.argv[1:] or ["plates"]
    if cmd == "plates":
        scans = landscape_scans()
        plates(args or [t for t in TYPES if t in scans])
    elif cmd == "sheet":
        sheet()
    elif cmd == "build":
        build(args or TYPES)
