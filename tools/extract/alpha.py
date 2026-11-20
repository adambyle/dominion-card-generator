"""Estimate the frame's opacity over the art window ("matting by many backgrounds").

Over the art window, each scan is  O_i = a*F + (1-a)*A_i  where F is the frame (ribbons, banner
edges, shadows), A_i the art of card i, and a the frame opacity. Across cards with different art:
    var(O) = (1-a)^2 var(A)        mean(O) = a*F + (1-a) mean(A)
var(A) and mean(A) are smooth fields we can estimate from pixels that are clearly pure art. That
gives a per pixel, then F wherever a > 0.

    python tools/extract/alpha.py            -> research/out/extract/art_alpha.png, art_frame_action.png
"""
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from common import ART, H, W, WORK, has_layout_extras, load, portrait_scans, save
from plates import group_name, resolve_colors

PAD = 40
X0, Y0, X1, Y1 = ART[0] - PAD, ART[1] - PAD, ART[2] + PAD, ART[3] + PAD


def moments(files):
    s = np.zeros((Y1 - Y0, X1 - X0, 3))
    s2 = np.zeros((Y1 - Y0, X1 - X0, 3))
    for f in files:
        a = load(f)[Y0:Y1, X0:X1].astype(np.float64)
        s += a
        s2 += a * a
    n = len(files)
    mean = s / n
    var = np.maximum(s2 / n - mean * mean, 0) * n / (n - 1)
    return mean, var


def smooth_where(field, mask, k=201):
    """Average of `field` over `mask`, spread smoothly to every pixel (normalized box blur).
    Pixels with no mask samples nearby get the global average over the mask."""
    m = mask.astype(np.float32)
    num = cv2.blur((field * m[..., None] if field.ndim == 3 else field * m).astype(np.float32), (k, k))
    den = cv2.blur(m, (k, k))
    den = den[..., None] if field.ndim == 3 else den
    glob = field[mask].mean(0)
    w = np.clip(den / 0.05, 0, 1)  # blend toward the global value where samples are sparse
    return w * num / np.maximum(den, 1e-6) + (1 - w) * glob


def estimate(files, lo=0.12, hi=0.35):
    """Robust version: median absolute deviation instead of variance, so a few slightly
    misregistered scans don't make sharp frame edges look transparent."""
    stack = np.stack([load(f)[Y0:Y1, X0:X1] for f in files])  # (n, h, w, 3) uint8
    med = np.median(stack, axis=0).astype(np.float32)
    mad = np.median(np.abs(stack.astype(np.float32) - med), axis=0).max(-1)
    mean = stack.mean(0)
    del stack
    core = np.zeros(mad.shape, bool)
    core[PAD + 40:-PAD - 40, PAD + 140:-PAD - 140] = True
    core &= mad > np.percentile(mad[core], 30)
    mad_art = smooth_where(mad, core)
    m_art = smooth_where(mean, core)
    r = mad / np.maximum(mad_art, 1e-6)
    a = np.clip((hi - r) / (hi - lo), 0, 1).astype(np.float32)
    # clean up: solid regions decided by connected components, soft values only near edges
    solid = (a > 0.5).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(solid, connectivity=8)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < 600:
            solid[lab == i] = 0
    n, lab, stats, _ = cv2.connectedComponentsWithStats(1 - solid, connectivity=4)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < 3000:
            solid[lab == i] = 1
    edge = cv2.morphologyEx(solid, cv2.MORPH_GRADIENT, np.ones((5, 5), np.uint8)) > 0
    a = np.where(edge, a, solid.astype(np.float32))
    a = cv2.GaussianBlur(a, (0, 0), 0.6)
    with np.errstate(divide="ignore", invalid="ignore"):
        F = (mean - (1 - a)[..., None] * m_art) / a[..., None]
    F = np.where((a > 0.9)[..., None], med, F)
    F = np.where(a[..., None] > 0.02, F, 0)
    return a, np.clip(F, 0, 255)


def to_full(a, F):
    """Place the window estimate into a full card: alpha 1 outside the padded window."""
    alpha = np.ones((H, W), np.float32)
    alpha[Y0:Y1, X0:X1] = a
    color = np.zeros((H, W, 3), np.float32)
    color[Y0:Y1, X0:X1] = F
    return alpha, color


if __name__ == "__main__":
    files = [f for f, c in portrait_scans()
             if not has_layout_extras(c) and group_name(resolve_colors(c["types"])) == "action"]
    a, F = estimate(files)
    alpha, color = to_full(a, F)
    np.save(os.path.join(WORK, "art_alpha.npy"), alpha)
    save((alpha * 255 + 0.5).astype(np.uint8), os.path.join(WORK, "art_alpha.png"))
    save(color.astype(np.uint8), os.path.join(WORK, "art_frame_action.png"))
    inner = alpha[ART[1]:ART[3], ART[0]:ART[2]]
    print("cards", len(files), "| window px opaque", int((inner == 1).sum()),
          "partial", int(((inner > 0) & (inner < 1)).sum()), "clear", int((inner == 0).sum()))
