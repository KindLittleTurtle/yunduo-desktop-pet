#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把角色张嘴时露出的白色牙齿涂成口腔颜色。

wan/H3 生成的"大笑"总会在张开的嘴里画一条白牙，提示词压不住。
这里在已经切好的 192x208 单元格上做后处理：
  1) 在面部中下部找最大的深红连通块（口腔）；
  2) 口腔包围盒内、亮度很高且低饱和的像素判为牙齿；
  3) 用口腔的中位色覆盖这些像素。

用法：
  python fix_teeth.py <assets_dir> [action1,action2,...] [--dry]
"""
import argparse
import glob
import json
import os

import numpy as np
from PIL import Image


def mouth_mask(rgb, alpha):
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    lum = rgb.mean(axis=2)
    h, w = lum.shape
    band = np.zeros((h, w), dtype=bool)
    band[int(h * 0.40):int(h * 0.80), int(w * 0.15):int(w * 0.85)] = True
    dark = (lum < 120) & (r > 55) & (r < 175) & (g < 95) & (b < 120) & (alpha > 128) & band
    return dark


def largest_component(mask):
    """4-邻接的连通块，返回最大的那块（纯 numpy 的 BFS）。"""
    h, w = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    best = None
    best_n = 0
    ys, xs = np.nonzero(mask)
    for y0, x0 in zip(ys, xs):
        if seen[y0, x0]:
            continue
        stack = [(y0, x0)]
        seen[y0, x0] = True
        comp = []
        while stack:
            y, x = stack.pop()
            comp.append((y, x))
            for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    stack.append((ny, nx))
        if len(comp) > best_n:
            best_n = len(comp)
            best = comp
    return best


def fix_one(path, dry=False):
    im = Image.open(path).convert("RGBA")
    a = np.asarray(im).astype(np.float32)
    rgb, alpha = a[:, :, :3], a[:, :, 3]
    dark = mouth_mask(rgb, alpha)
    comp = largest_component(dark)
    if not comp or len(comp) < 120:          # 没有明显张开的口腔，跳过
        return 0
    ys = [p[0] for p in comp]
    xs = [p[1] for p in comp]
    y0, y1 = max(min(ys) - 1, 0), min(max(ys) + 2, rgb.shape[0])
    x0, x1 = max(min(xs) - 1, 0), min(max(xs) + 2, rgb.shape[1])
    lum = rgb.mean(axis=2)
    sat = rgb.max(axis=2) - rgb.min(axis=2)
    bright = (lum > 190) & (sat < 50) & (alpha > 128)
    white = np.zeros(lum.shape, dtype=bool)
    # 只有"同一行里被口腔暗色左右夹住"的亮像素才算牙齿，
    # 这样不会误伤吻部/脸颊的高光白。
    for y in range(y0, y1):
        cols = np.nonzero(dark[y, x0:x1])[0]
        if len(cols) < 2:
            continue
        for i in range(len(cols) - 1):
            a_, b_ = cols[i] + x0, cols[i + 1] + x0
            if 1 < b_ - a_ <= 70:
                seg = bright[y, a_ + 1:b_]
                white[y, a_ + 1:b_] = seg
    n = int(white.sum())
    if n == 0:
        return 0
    mouth_rgb = np.median(rgb[dark], axis=0)
    if not dry:
        a[white, 0] = mouth_rgb[0]
        a[white, 1] = mouth_rgb[1]
        a[white, 2] = mouth_rgb[2]
        Image.fromarray(a.astype(np.uint8), "RGBA").save(path)
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("assets_dir")
    ap.add_argument("actions", nargs="?", default="")
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()

    acts = [x for x in args.actions.split(",") if x] or None
    total = 0
    for d in sorted(os.listdir(args.assets_dir)):
        if not d.endswith(".png"):
            continue
        act = d.rsplit("_", 1)[0]
        if acts and act not in acts:
            continue
        if d in ("spritesheet.png", "tray.png"):
            continue
        n = fix_one(os.path.join(args.assets_dir, d), args.dry)
        if n:
            print(f"{d}: {n} px")
            total += n
    print("total", total, "(dry)" if args.dry else "")

    if not args.dry and total:
        repack(args.assets_dir)


def repack(assets_dir):
    """改完单元格后重新拼 spritesheet（pet.json 里的 rows 契约）。"""
    path = os.path.join(assets_dir, "pet.json")
    if not os.path.isfile(path):
        return
    m = json.load(open(path, encoding="utf-8"))
    rows = m.get("rows")
    if not rows:
        return
    cw, ch, cols = m["cell"]["w"], m["cell"]["h"], m["columns"]
    sheet = Image.new("RGBA", (cols * cw, len(rows) * ch), (0, 0, 0, 0))
    for r in rows:
        for f in range(r["frames"]):
            p = os.path.join(assets_dir, f"{r['id']}_{f:02d}.png")
            if os.path.isfile(p):
                sheet.alpha_composite(Image.open(p).convert("RGBA"), (f * cw, r["row"] * ch))
    sheet.save(os.path.join(assets_dir, "spritesheet.png"))
    sheet.save(os.path.join(assets_dir, "spritesheet.webp"), quality=92, method=6)
    print("repacked", sheet.size)


if __name__ == "__main__":
    main()