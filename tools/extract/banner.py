"""Bottom (type) banner assets for the parametric banner model (src/render/banner.ts).

    python tools/extract/banner.py [color ...]        default: every color with enough scans

Why: Treasure banners reuse the Action frame's parchment texture exactly, but Duration, Night,
Reaction, Victory and Reserve banners carry their own texture (it correlates only ~0.6 with
the Action texture and sits ~8 px to the right). Recoloring the Action texture can't reproduce
them, so each color gets its own texture plate, taken from its scans.

Per color, in the banner strip (y BAND_Y0..BAND_Y1, full width):
  1. Load the single-color scans, find each scan's banner shift against the group median
     (high-pass correlation on text-free strips, sub-pixel), and shift it into place.
  2. Mask card-specific ink (type line, cost coin, set icon) and take a masked median.
     Holes (always covered, e.g. under the coin) are filled with an inpainted base plus the
     Action texture's fine detail.
  3. Soft mask: how strongly each pixel differs from the Action frame, relative to the banner
     interior (so dark outlines, rods and the black margin stay out), limited to a band around
     the old hard banner region; text/coin/icon zones are forced in.
  4. Starting values for the tunable model (multiply tint + levels + saturation), fitted to the
     plate's clean interior.

Outputs:
  assets/portrait/banner/texture_<color>.png   L, band-sized: the color's own texture (luminance)
  assets/portrait/banner/mask_<color>.auto.png L, band-sized: soft banner mask (0-255)
  assets/portrait/banner/mask_<color>.png      the mask in use: a copy of the auto mask unless it
                                               exists already (hand edits from tune.html survive)
  assets/portrait/banner/fit.json              starting values per color ("Reset to fit")
  assets/portrait/banner/tuning.json           the values in use; created from fit.json if missing,
                                               then owned by tune.html (new colors are added)
  research/out/extract/banner_plate_<color>.png, banner_holes_<color>.png (review)
"""
import json
import os
import sys

import cv2
import numpy as np
from scipy.optimize import least_squares

sys.path.insert(0, os.path.dirname(__file__))
from common import ASSETS, W, WORK, has_layout_extras, load, portrait_scans, resolve_colors, save
from plates import blue_night

BAND_Y0, BAND_Y1 = 1630, 1970  # keep in step with BANNER_BAND in src/render/banner.ts
OUT = os.path.join(ASSETS, "banner")

# text-free strips of the banner used to align scans (band coordinates)
ALIGN_BOXES = [(260, 1786, 1040, 1812), (260, 1900, 1040, 1922)]
TEXT_ZONE = (200, 1795, 1135, 1922)          # type line ink
COIN = (146, 1857, 82)                       # cx, cy, r: cost coin (+ halo)
ICON = (1095, 1790, 1240, 1926)              # set icon
# zones where the measured mask is unreliable (ink on every scan): forced into the mask
FORCE_ZONES = [(215, 1800, 1100, 1918), ICON]
DETAIL_SIGMA = 3.0  # keep in step with DETAIL_SIGMA in banner.ts


def band(a):
    return a[BAND_Y0:BAND_Y1]


def lum_f(a):
    a = a.astype(np.float32)
    return a[..., 0] * 0.299 + a[..., 1] * 0.587 + a[..., 2] * 0.114


def hp(x, s=5):
    return x - cv2.GaussianBlur(x, (0, 0), s)


def group_files(color):
    out = []
    for f, c in portrait_scans():
        if has_layout_extras(c):
            continue
        c1, c2, night = resolve_colors(c["types"])
        if c1 != color or c2 is not None:
            continue
        if color == "night" and blue_night(f):
            continue
        out.append(f)
    return out


def best_shift(ref_h, h, search=8):
    """Sub-pixel shift (dx, dy) of h relative to ref_h on the alignment strips."""
    scores = np.full((2 * search + 1, 2 * search + 1), -1.0)
    for j, dy in enumerate(range(-search, search + 1)):
        for i, dx in enumerate(range(-search, search + 1)):
            num = den_a = den_b = 0.0
            for x0, y0, x1, y1 in ALIGN_BOXES:
                y0, y1 = y0 - BAND_Y0, y1 - BAND_Y0
                a = ref_h[y0:y1, x0:x1]
                b = h[y0 + dy:y1 + dy, x0 + dx:x1 + dx]
                num += float((a * b).sum()); den_a += float((a * a).sum()); den_b += float((b * b).sum())
            scores[j, i] = num / np.sqrt(den_a * den_b + 1e-6)
    j, i = np.unravel_index(np.argmax(scores), scores.shape)

    def sub(v_m, v_0, v_p):
        d = v_m - 2 * v_0 + v_p
        return 0.0 if d >= 0 else 0.5 * (v_m - v_p) / d
    fx = sub(scores[j, i - 1], scores[j, i], scores[j, i + 1]) if 0 < i < 2 * search else 0.0
    fy = sub(scores[j - 1, i], scores[j, i], scores[j + 1, i]) if 0 < j < 2 * search else 0.0
    return i - search + fx, j - search + fy, float(scores[j, i])


def shift_img(a, dx, dy):
    m = np.float32([[1, 0, dx], [0, 1, dy]])
    # sample a(x + dx, y + dy): content moves by -d
    return cv2.warpAffine(a, m, (a.shape[1], a.shape[0]), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                          borderMode=cv2.BORDER_REPLICATE)


def ink_mask(crop):
    """Card-specific marks in the band: type-line ink, cost coin, set icon (True = ignore)."""
    L = lum_f(crop)
    h, w = L.shape
    yy, xx = np.mgrid[BAND_Y0:BAND_Y1, 0:w]
    bg = cv2.medianBlur(np.clip(L, 0, 255).astype(np.uint8), 31).astype(np.float32)
    x0, y0, x1, y1 = TEXT_ZONE
    ink = (L < 0.62 * bg) & (xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1)
    ink = cv2.dilate(ink.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    cx, cy, r = COIN
    ink |= np.hypot(xx - cx, yy - cy) < r
    x0, y0, x1, y1 = ICON
    ink |= (xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1)
    return ink


def plate(color, files):
    crops = [band(load(f)).astype(np.float32) for f in files]
    med0 = np.median(np.stack(crops), axis=0)
    ref_h = hp(lum_f(med0))
    shifts = []
    for k in range(2):  # align to the median, then to the median of the aligned scans
        aligned = []
        for f, c in zip(files, crops):
            dx, dy, cc = best_shift(ref_h, hp(lum_f(c)))
            aligned.append(shift_img(c, dx, dy))
            if k == 1:
                shifts.append((os.path.basename(f)[:-4], round(dx, 2), round(dy, 2), round(cc, 2)))
        ref_h = hp(lum_f(np.median(np.stack(aligned), axis=0)))
    stack = np.stack(aligned)
    masks = np.stack([ink_mask(a) for a in aligned])
    s = stack.copy()
    s[masks] = np.nan
    med = np.nanmedian(s, axis=0)
    # second pass: drop what still differs from the median (stray marks), then re-median
    dev = np.abs(stack - np.where(np.isnan(med), 0, med)).max(-1)
    bad = masks | np.stack([cv2.dilate((d > 30).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0 for d in dev])
    s = stack.copy()
    s[bad] = np.nan
    med2 = np.nanmedian(s, axis=0)
    holes = np.isnan(med2).any(-1)
    med2 = np.where(np.isnan(med2), np.where(np.isnan(med), 0, med), med2)
    return med2, holes, shifts


def fill_holes(p, holes, action_band):
    """Fill holes (always covered on the scans: cost coin, set icon) with the clean Action frame
    mapped into this color: a per-channel quadratic of Action luminance, fitted on a ring of
    banner pixels around each hole. Keeps the banner's shape (ends, flaps, shadows)."""
    if not holes.any():
        return p
    La = lum_f(action_band)
    old = old_region().astype(np.uint8)
    inside = cv2.erode(old, np.ones((5, 5), np.uint8)) > 0
    n, lab = cv2.connectedComponents(cv2.dilate(holes.astype(np.uint8), np.ones((3, 3), np.uint8)))
    out = p.copy()
    for i in range(1, n):
        h = lab == i
        if h.sum() < 50:
            ring_w = 9
        else:
            ring_w = 31
        ring = (cv2.dilate(h.astype(np.uint8), np.ones((ring_w, ring_w), np.uint8)) > 0) & ~h & ~holes & inside
        if ring.sum() < 30:
            continue
        # multiply-style: this color = Action luminance x a per-channel ratio from the ring
        bright = ring & (La > 120)
        if bright.sum() > 30:
            k = np.median(p[bright] / La[bright][:, None], axis=0)
            fill = La[..., None] * k[None, None]
        else:
            fill = np.broadcast_to(np.median(p[ring], axis=0), p.shape).astype(np.float32)
        # the fill has the Action frame's shape but not this color's texture: borrow the fine
        # detail of the banner ~260 px further in (the banner runs horizontally)
        ys, xs = np.nonzero(h)
        if h.sum() > 400:
            dx = 260 if xs.mean() < W / 2 else -260
            det = p - cv2.GaussianBlur(p, (0, 0), 4)
            src = np.roll(det, -dx, axis=1)
            src_ok = np.roll(~holes, -dx, axis=1)
            fill = cv2.GaussianBlur(fill.astype(np.float32), (0, 0), 4) + np.where(src_ok[..., None], src, 0)
        soft = cv2.GaussianBlur(h.astype(np.float32), (0, 0), 1.5)[..., None]
        out = out * (1 - soft) + fill * soft
    return out


ROD_COLS = [(26, 64), (1194, 1236)]
ROD_Y1 = 1790  # the rods pass in front of the banner's curled ends down to about here


def rodlike(action_band):
    """Wooden rods (brown, darker) in the Action frame, in the rod columns above the banner body;
    never part of the banner mask."""
    lab = cv2.cvtColor(np.clip(action_band, 0, 255).astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)
    yy, xx = np.mgrid[BAND_Y0:BAND_Y1, 0:W]
    cols = np.zeros(xx.shape, bool)
    for x0, x1 in ROD_COLS:
        cols |= (xx >= x0) & (xx < x1)
    r = cols & (yy < ROD_Y1) & ((lab[..., 2] > 137) | (lab[..., 0] < 100))
    r = cv2.morphologyEx(r.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return cv2.GaussianBlur(cv2.dilate(r, np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 0.8)


def old_region():
    r = load(os.path.join(ASSETS, "regions.png"), "L")
    return band(r) == 2


def soft_mask(p, action_band):
    d = np.abs(p - action_band).sum(-1)
    d = cv2.GaussianBlur(d, (0, 0), 0.8)
    yy, xx = np.mgrid[BAND_Y0:BAND_Y1, 0:W]
    interior = np.zeros_like(d, bool)
    for x0, y0, x1, y1 in ALIGN_BOXES:
        interior |= (xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1)
    ref = float(np.median(d[interior]))
    lo = 0.18 * ref
    a = np.clip((d - lo) / (0.75 * ref - lo), 0, 1)
    old = old_region().astype(np.uint8)
    zone = cv2.dilate(old, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17))) > 0
    a[~zone] = 0
    core = cv2.erode(old, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21))) > 0
    force = np.zeros_like(core)
    cx, cy, r = COIN
    force |= np.hypot(xx - cx, yy - cy) < r
    for x0, y0, x1, y1 in FORCE_ZONES:
        force |= (xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1)
    a = np.where(core & force, 1.0, a)
    # rods: only outside the banner's solid core (grime spots inside look rod-like too)
    a = np.where(core, a, a * (1 - rodlike(action_band)))
    # drop specks (credit text below the banner, etc.): keep only large connected parts
    n, lab, stats, _ = cv2.connectedComponentsWithStats((a > 0.1).astype(np.uint8), connectivity=8)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < 3000:
            a[lab == i] = 0
    # fill pin-holes inside the banner (grime that happens to match), keep edges as measured
    closed = cv2.morphologyEx(a.astype(np.float32), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    a = np.maximum(a, closed * (cv2.erode(old, np.ones((7, 7), np.uint8)) > 0))
    return a, ref


# --- the tunable model (keep in step with banner.ts) ------------------------------------------

def model(params, T, Tb):
    """T, Tb: texture luminance and its blur (0..255). Returns RGB 0..255 (multiply mode)."""
    r, g, b, black, white, gamma, sat = params
    t = (Tb + 1.0 * (T - Tb)) / 255
    t = np.clip((t - black / 255) / max(1e-3, (white - black) / 255), 0, 1) ** gamma
    rgb = t[..., None] * np.array([r, g, b], np.float32)[None] / 255
    l = (rgb * [0.299, 0.587, 0.114]).sum(-1, keepdims=True)
    rgb = l + sat * (rgb - l)
    return rgb * 255


def fit(T, target, sel):
    Tb = cv2.GaussianBlur(T, (0, 0), DETAIL_SIGMA)
    Ts, Tbs, tg = T[sel], Tb[sel], target[sel]
    idx = np.random.default_rng(0).choice(len(Ts), min(60000, len(Ts)), replace=False)
    Ts, Tbs, tg = Ts[idx], Tbs[idx], tg[idx]
    x0 = list(np.clip(np.median(tg, 0) * 255 / max(1, np.median(Ts)), 0, 255)) + [0, 255, 1, 1]
    res = least_squares(lambda p: (model(p, Ts, Tbs) - tg).ravel(), x0,
                        bounds=([0, 0, 0, 0, 120, 0.3, 0], [255, 255, 255, 120, 255, 3, 3]), loss="soft_l1", f_scale=10)
    p = res.x
    err = float(np.abs(model(p, Ts, Tbs) - tg).mean())
    return p, err


def run(color):
    files = group_files(color)
    if len(files) < 3:
        print(f"{color}: {len(files)} scans, need 3+")
        return None
    action = band(load(os.path.join(ASSETS, "frame_action.png"))).astype(np.float32)
    p, holes, shifts = plate(color, files)
    p = fill_holes(p, holes, action)
    save(np.clip(p + 0.5, 0, 255).astype(np.uint8), os.path.join(WORK, f"banner_plate_{color}.png"))
    save((holes * 255).astype(np.uint8), os.path.join(WORK, f"banner_holes_{color}.png"))
    a, ref = soft_mask(p, action)
    os.makedirs(OUT, exist_ok=True)
    m8 = np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8)
    save(m8, os.path.join(OUT, f"mask_{color}.auto.png"))
    if not os.path.exists(os.path.join(OUT, f"mask_{color}.png")):  # never overwrite hand edits
        save(m8, os.path.join(OUT, f"mask_{color}.png"))

    # texture source: the Action texture when the color's banner matches it (Treasure), else own
    La, Lp = lum_f(action), lum_f(p)
    interior = np.zeros(La.shape, bool)
    for x0, y0, x1, y1 in ALIGN_BOXES:
        interior[y0 - BAND_Y0:y1 - BAND_Y0, x0:x1] = True
    corr = float(np.corrcoef(hp(La)[interior], hp(Lp)[interior])[0, 1])
    source = "action" if corr > 0.8 else "own"
    save(np.clip(Lp + 0.5, 0, 255).astype(np.uint8), os.path.join(OUT, f"texture_{color}.png"))
    T = La if source == "action" else Lp
    sel = (a > 0.97) & ~holes & ~cv2.dilate(holes.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
    params, err = fit(T, p, sel)
    r, g, b, black, white, gamma, sat = [float(v) for v in params]
    print(f"{color:9s} scans={len(files):2d} texture corr with Action {corr:.2f} -> {source}; "
          f"mask ref diff {ref:.0f}; fit MAE {err:.1f}")
    print("   shifts:", " ".join(f"{n}({dx:+.1f},{dy:+.1f};{cc})" for n, dx, dy, cc in shifts))
    return {
        "texture": source, "mode": "multiply",
        "color": [round(r), round(g), round(b)],
        "black": round(black, 1), "white": round(white, 1), "gamma": round(gamma, 3),
        "detail": 1, "saturation": round(sat, 3), "amount": 1, "shadow": 0, "shadowSoft": 20,
    }


ALL = ["treasure", "duration", "reaction", "victory", "reserve", "night"]

if __name__ == "__main__":
    colors = sys.argv[1:] or ALL
    path = os.path.join(OUT, "fit.json")
    fits = json.load(open(path)) if os.path.exists(path) else {}
    for c in colors:
        r = run(c)
        if r:
            fits[c] = r
            json.dump(fits, open(path, "w"), indent=2)
    tpath = os.path.join(OUT, "tuning.json")
    tuning = json.load(open(tpath)) if os.path.exists(tpath) else {"colors": {}, "mask": {"grow": 0, "feather": 0}}
    for c, v in fits.items():
        tuning["colors"].setdefault(c, v)
    json.dump(tuning, open(tpath, "w"), indent=2)
