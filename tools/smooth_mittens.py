#!/usr/bin/env python
"""把两只手的"拇指/指缝"抹平：只在手臂窗口内对手部做凸包填平 + 补描边。

思路：
1. 在手臂窗口内取出不透明 mask，做形态学闭运算（圆盘 r≈3），填掉小缺口/指缝；
2. 对新填出来的像素，用最近的粉色像素的中位色填充；
3. 对被改动区域的边界，用邻近描边色（暗红棕）补一圈，保持线稿风格。
"""
import argparse, glob, json, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ARM_WINDOWS = [(0, 104, 82, 200), (110, 104, 192, 200)]   # (x0,y0,x1,y1)


def disk(r):
    y, x = np.ogrid[-r:r + 1, -r:r + 1]
    return (x * x + y * y) <= r * r


def dilate(m, r):
    d = disk(r); out = np.zeros_like(m)
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if not d[dy + r, dx + r]:
                continue
            out |= np.roll(np.roll(m, dy, 0), dx, 1)
    return out


def erode(m, r):
    return ~dilate(~m, r)


def process_cell(path, r=3, outline_lum=150):
    im = Image.open(path).convert("RGBA")
    a = np.asarray(im).astype(np.float32)
    al = a[..., 3] > 40
    rgb = a[..., :3]
    lum = 0.3 * rgb[..., 0] + 0.59 * rgb[..., 1] + 0.11 * rgb[..., 2]
    pink = (rgb[..., 0] > 190) & (rgb[..., 1] > 110) & (rgb[..., 2] > 135) & al

    out = a.copy()
    for (x0, y0, x1, y1) in ARM_WINDOWS:
        win = np.zeros_like(al); win[y0:y1, x0:x1] = True
        m = al & win
        if m.sum() < 200:
            continue
        closed = erode(dilate(m, r), r) & win    # 闭运算，填小缺口
        added = closed & ~m
        if added.sum() == 0:
            continue
        # 用最近的粉色像素填色
        fill = np.zeros_like(a)
        weight = np.zeros_like(al, dtype=np.float32)
        for dy in range(-6, 7):
            for dx in range(-6, 7):
                sh_pink = np.roll(np.roll(pink, dy, 0), dx, 1)
                sh_rgb = np.roll(np.roll(rgb, dy, 0), dx, 1)
                w = sh_pink.astype(np.float32)
                fill[..., :3] += sh_rgb * w[..., None]
                weight += w
        weight[weight == 0] = 1
        fill[..., :3] /= weight[..., None]
        # 补描边：被改动区域的外缘用邻近描边色
        edge = added & ~erode(closed, 1)
        dark_near = np.zeros_like(al, dtype=np.float32)
        dark_rgb = np.zeros_like(a)
        darkness = (lum < outline_lum) & al
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                sh_d = np.roll(np.roll(darkness, dy, 0), dx, 1).astype(np.float32)
                sh_c = np.roll(np.roll(rgb, dy, 0), dx, 1)
                dark_rgb[..., :3] += sh_c * sh_d[..., None]
                dark_near += sh_d
        has_dark = dark_near > 0
        dark_rgb[..., :3] = np.where(has_dark[..., None], dark_rgb[..., :3] / np.maximum(dark_near, 1)[..., None], fill[..., :3])
        out[..., :3] = np.where(added[..., None], fill[..., :3], out[..., :3])
        out[..., :3] = np.where(edge[..., None], dark_rgb[..., :3], out[..., :3])
        out[..., 3] = np.where(added, 255, out[..., 3])
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("assets")
    ap.add_argument("--radius", type=int, default=3)
    ap.add_argument("--only", default="")
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--debug-dir", default="")
    a = ap.parse_args()
    only = set(x for x in a.only.split(",") if x)
    n = 0
    for p in sorted(glob.glob(os.path.join(a.assets, "*.png"))):
        name = os.path.basename(p)
        act = name.rsplit("_", 1)[0]
        if only and act not in only:
            continue
        im = process_cell(p, a.radius)
        n += 1
        if a.dry:
            if a.debug_dir:
                os.makedirs(a.debug_dir, exist_ok=True)
                Image.open(p).convert("RGBA").save(os.path.join(a.debug_dir, "before_" + name))
                im.save(os.path.join(a.debug_dir, "after_" + name))
            continue
        im.save(p, "PNG")
    print(("dry-run" if a.dry else "smoothed"), n, "cells")


if __name__ == "__main__":
    main()
