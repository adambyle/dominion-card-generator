"""The two banners of player mats, blank, from the scan of the Favors mat.

assets/mat/title.webp, text.webp   with their transparent surroundings and a soft shadow

The outlines are traced by hand, since the art behind them is as light as the paper in places. Letters are filled with the paper
around them, and the printing dots are smoothed away.

Run from the repo root:  python tools/extract/mat_banners.py
"""

import os

import cv2
import numpy as np

SCAN = "research/ref_formats/Favors_mat~English~2022.jpg"
OUT = "assets/mat"
MARGIN = 24
# (x0, y0, x1, y1) and the outline, clockwise from the upper left corner, in pixels of the scan
BANNERS = {
    "title": ((738, 81, 2216, 399), [
        (738, 101), (770, 91), (805, 83), (850, 81), (2140, 81), (2175, 86), (2205, 99), (2216, 112), (2214, 200), (2214, 386),
        (2101, 398), (2097, 372), (2026, 372), (2010, 367), (1992, 366), (1984, 360), (1980, 361), (1980, 368), (1950, 372),
        (1818, 372), (1806, 364), (1796, 364), (1780, 367), (1765, 368), (1750, 372), (1246, 372), (1247, 350), (1243, 347),
        (1239, 352), (1234, 372), (850, 372), (852, 398), (739, 386)]),
    "text": ((349, 1530, 2626, 1851), [
        (351, 1568), (362, 1556), (385, 1545), (420, 1537), (460, 1531), (520, 1530), (2500, 1530), (2545, 1532), (2580, 1540),
        (2612, 1553), (2624, 1566), (2624, 1790), (2626, 1834), (2518, 1849), (2512, 1823), (2240, 1823), (2232, 1817), (2222, 1807),
        (2219, 1810), (2224, 1823), (2158, 1823), (2150, 1817), (2148, 1823), (2058, 1823), (2050, 1819), (2030, 1820), (2020, 1823),
        (1376, 1823), (1372, 1809), (1367, 1807), (1362, 1812), (1362, 1823), (1164, 1823), (1140, 1815), (1112, 1803), (1100, 1805),
        (1088, 1813), (1078, 1823), (666, 1823), (656, 1814), (640, 1814), (630, 1819), (620, 1823), (464, 1823), (462, 1848), (349, 1838)]),
}


def soft(img, known, sigma):
    """Blurred, from the known pixels only."""
    k = cv2.GaussianBlur(known.astype(np.float32), (0, 0), sigma)
    return cv2.GaussianBlur(img * known[..., None], (0, 0), sigma) / np.maximum(k, 1e-4)[..., None], k


def main():
    os.makedirs(OUT, exist_ok=True)
    scan = cv2.imread(SCAN)
    rng = np.random.default_rng(1)
    for name, ((x0, y0, x1, y1), outline) in BANNERS.items():
        x0, y0, x1, y1 = x0 - MARGIN, y0 - MARGIN, x1 + MARGIN, y1 + MARGIN
        img = scan[y0:y1, x0:x1].astype(np.float32)
        big = np.zeros((img.shape[0] * 4, img.shape[1] * 4), np.uint8)
        cv2.fillPoly(big, [np.int32([((x - x0) * 4, (y - y0) * 4) for x, y in outline])], 255)
        mask = cv2.GaussianBlur(cv2.resize(big, img.shape[1::-1], interpolation=cv2.INTER_AREA), (0, 0), 0.9).astype(np.float32) / 255
        inside = cv2.erode((mask > 0.99).astype(np.uint8), np.ones((5, 5))) > 0
        # letters are far darker than the paper; the shade of a curl is not
        ink = cv2.dilate((cv2.GaussianBlur(img, (0, 0), 1).max(-1) < 150).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))) > 0
        known = inside & ~ink
        fine, k = soft(img, known, 2.5)
        for sigma in (8, 20, 45):
            more, km = soft(img, known, sigma)
            fine = np.where((k < 0.35)[..., None], more, fine)
            k = np.where(k < 0.35, km, k)
        # smooth where the fillings of several sizes meet
        hole = cv2.GaussianBlur((ink & inside).astype(np.float32), (0, 0), 3)[..., None]
        fine = fine * (1 - np.clip(hole * 2, 0, 1)) + cv2.GaussianBlur(fine, (0, 0), 7) * np.clip(hole * 2, 0, 1)
        grain = cv2.GaussianBlur(rng.normal(0, 1, img.shape[:2]).astype(np.float32), (0, 0), 1.6)
        fine += (grain / grain.std() * 1.6)[..., None]
        shadow = cv2.GaussianBlur(np.roll(mask, 5, 0), (0, 0), 7) * 0.5
        alpha = mask + (1 - mask) * shadow
        rgb = fine * mask[..., None] / np.maximum(alpha, 1e-3)[..., None]
        out = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).round().astype(np.uint8)
        cv2.imwrite(f"{OUT}/{name}.webp", out, [cv2.IMWRITE_WEBP_QUALITY, 90])
        print(name, out.shape, os.path.getsize(f"{OUT}/{name}.webp") // 1024, "KB")


if __name__ == "__main__":
    main()
