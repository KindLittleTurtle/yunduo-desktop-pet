"""把"粉白交界线"当成整张嘴，用局部形变让它弯成笑弧（不画洞、不上色块）。

· 嘴 = 粉色脸颊和白色吻部之间那条线；
· 笑 = 这条线本身在中间下弯、两端微翘；
· 实现：在嘴附近做一个竖直方向的局部重采样（warp），把线所在的窄带整体往下推，
  粉色脸颊跟着延展下来，白吻部跟着下移一点，视觉上就是"那条线弯了"。
  纯几何形变，不涂抹，所以不会出现色块或接缝。
"""
import argparse
import math
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, sys.path[0])
from open_mouth import muzzle_top_curve, boundary_mid_curve, eye_centers  # noqa: E402


def _bilinear(rgb, ys, xs):
    """对整张图做 (ys, xs) 浮点采样。"""
    h, w = rgb.shape[:2]
    ys = np.clip(ys, 0, h - 1.001)
    xs = np.clip(xs, 0, w - 1.001)
    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = y0 + 1
    x1 = x0 + 1
    wy = (ys - y0)[..., None]
    wx = (xs - x0)[..., None]
    a = rgb[y0, x0] * (1 - wx) + rgb[y0, x1] * wx
    b = rgb[y1, x0] * (1 - wx) + rgb[y1, x1] * wx
    return a * (1 - wy) + b * wy


def curve_mouth(im, depth_frac, span_frac=0.46, window_frac=0.16):
    info = muzzle_top_curve(im)
    if info is None:
        raise SystemExit("找不到白色吻部")
    a = np.asarray(im).astype(np.float32)
    rgb, alp = a[:, :, :3].copy(), a[:, :, 3]
    h, w = rgb.shape[:2]
    line = boundary_mid_curve(im, info)
    mw = info["x1"] - info["x0"] + 1

    eyes = eye_centers(rgb, alp)
    cx = int(round(sum(e[0] for e in eyes) / 2.0)) if eyes else info["cx"]
    cx = max(info["x0"] + 3, min(info["x1"] - 3, cx))

    span = max(8.0, mw * span_frac)
    depth = depth_frac * mw
    half_win = max(6.0, mw * window_frac)      # 竖直影响范围

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    ly_cols = np.where(line > 0, line, np.nan)
    # 每一列的线位置（缺失的列用中位数补）
    med = np.nanmedian(ly_cols) if np.isfinite(ly_cols).any() else (info["y0"] + info["y1"]) / 2.0
    ly_cols = np.where(np.isfinite(ly_cols), ly_cols, med)

    s = np.clip((xx - cx) / (span / 2.0), -1.0, 1.0)
    inside_span = (xx >= cx - span / 2) & (xx <= cx + span / 2)
    # 中心下弯、两端轻微上翘
    push = np.where(inside_span, depth * (1.0 - s * s) - 0.20 * depth * (s * s), 0.0)

    ly_map = ly_cols[None, :]
    d = yy - ly_map
    win = np.clip(1.0 - (np.abs(d) / half_win) ** 2, 0.0, 1.0)
    win = win * win * (3 - 2 * win)   # smoothstep

    ys = yy - push * win
    warped = _bilinear(rgb, ys, xx)

    res = np.dstack([np.clip(warped, 0, 255), alp])
    return Image.fromarray(res.astype(np.uint8), "RGBA")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--depth", type=float, default=0.10)
    ap.add_argument("--span", type=float, default=0.46)
    ap.add_argument("--window", type=float, default=0.16)
    args = ap.parse_args()
    im = Image.open(args.src).convert("RGBA")
    curve_mouth(im, args.depth, args.span, args.window).save(args.dst)
    print("wrote", args.dst)


if __name__ == "__main__":
    main()
