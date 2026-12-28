"""The frame of pile markers, from the old generator's two layers in this repository's history.

assets/marker/frame.webp   grey, transparent where the art shows; the app colors it

Run from the repo root:  python tools/extract/pile_marker.py
"""

import os
import subprocess

import cv2
import numpy as np

COMMIT = "b39ae96"
W, H = 2016, 1260
OUT = "assets/marker"


def layer(name):
    data = subprocess.run(["git", "show", f"{COMMIT}:legacy/card-resources/{name}.png"], capture_output=True, check=True).stdout
    i = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED).astype(np.float32)
    return i[..., :3], i[..., 3:] / 255


def main():
    os.makedirs(OUT, exist_ok=True)
    frame, alpha = layer("PileMarkerGrey")
    # the same plates, as light as they are printed
    plates, over = layer("PileMarkerColorOne")
    img = frame * (1 - over) + plates * over
    y, x = (alpha.shape[0] - H) // 2, (alpha.shape[1] - W) // 2
    out = np.dstack([img, alpha * 255])[y : y + H, x : x + W]
    grey = cv2.cvtColor(out[..., :3], cv2.COLOR_BGR2GRAY)
    out = np.dstack([grey, grey, grey, out[..., 3]]).round().astype(np.uint8)
    cv2.imwrite(f"{OUT}/frame.webp", out, [cv2.IMWRITE_WEBP_QUALITY, 90])
    ys, xs = np.where(out[..., 3] < 128)
    print("window", xs.min(), ys.min(), xs.max(), ys.max(), os.path.getsize(f"{OUT}/frame.webp") // 1024, "KB")
    m = out[..., 3] > 250
    left, right = m & (grey > 150), None
    ys, xs = np.where(left)
    for side in (xs < W // 2, xs >= W // 2):
        print("plate", np.percentile(xs[side], [1, 99]), np.percentile(ys[side], [1, 99]))
    print("plate lightness", grey[left].mean())


if __name__ == "__main__":
    main()
