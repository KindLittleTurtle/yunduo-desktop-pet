"""把"张太大/一块黑"的嘴巴换成闭嘴微笑。

思路：不指望模型改，直接后期合成。
  1. 在每一帧里找最大的深红连通块 = 口腔；
  2. 用周围吻部（白色）的中位色把口腔连同描边盖掉；
  3. 从 idle_00.png（本来就是闭嘴浅笑）裁一小块"吻部+唇线"，缩放到同样宽度
     贴回原位，边缘用径向 alpha 羽化，避免出现方块接缝。

用法:
  python tools/fix_mouth.py pets/yunduo/assets laugh [--dry]
"""
import argparse
import json
import os
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def mouth_mask(rgb, alpha):
    """深红/暗红的口腔内部（不含白牙、粉脸）。"""
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    return (
        (r > 35) & (r < 190) & (g < 65) & (b < 100)
        & (r > g + 22) & (b >= g - 12) & (alpha > 128)
    )


def mouth_band(shape):
    h, w = shape
    band = np.zeros(shape, dtype=bool)
    band[int(h * 0.42):int(h * 0.82), int(w * 0.16):int(w * 0.84)] = True
    return band


def largest_component(mask, min_px=60):
    seen = np.zeros_like(mask, dtype=bool)
    best = None
    h, w = mask.shape
    for y in range(h):
        for x in np.nonzero(mask[y])[0]:
            if seen[y, x]:
                continue
            q = deque([(y, x)])
            seen[y, x] = True
            comp = []
            while q:
                cy, cx = q.popleft()
                comp.append((cy, cx))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            q.append((ny, nx))
            if best is None or len(comp) > len(best):
                best = comp
    return best if best and len(best) >= min_px else None


def dilate(mask, times=1):
    out = mask.copy()
    for _ in range(times):
        out = (
            out
            | np.roll(out, 1, 0) | np.roll(out, -1, 0)
            | np.roll(out, 1, 1) | np.roll(out, -1, 1)
        )
    return out


def radial_alpha(w, h, feather=6.0):
    yy, xx = np.mgrid[0:h, 0:w]
    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    rx, ry = max(cx - 1, 1), max(cy - 1, 1)
    d = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
    a = np.clip((1.0 - d) * (min(w, h) / feather), 0.0, 1.0)
    return (a * 255).astype(np.uint8)


def mouth_line_color(assets_dir):
    """从 idle 帧的嘴部取一条唇线的颜色。"""
    path = os.path.join(assets_dir, "idle_00.png")
    a = np.asarray(Image.open(path).convert("RGBA")).astype(np.float32)
    m = mouth_mask(a[:, :, :3], a[:, :, 3]) & mouth_band(a.shape[:2])
    if not m.any():
        return (176, 104, 122)
    px = a[:, :, :3][m]
    c = np.median(px, axis=0) * 0.55 + 255 * 0.45
    return tuple(int(v) for v in c)


def draw_smile(base, cx, cy, width, color, thickness=3.0, curve=9.0):
    """在 base 上画一条闭嘴微笑弧线（4 倍超采样后缩回去，边缘平滑）。"""
    s = 4
    w = max(6, int(width)); h = int(curve * 2 + thickness * 4 + 8)
    layer = Image.new("RGBA", (w * s, h * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    pts = []
    n = 60
    for i in range(n + 1):
        t = (i / n) * 2 - 1                 # -1..1
        x = (w / 2 + t * (w / 2 - 1)) * s
        y = (h / 2 - curve * (t * t) + curve / 2) * s
        pts.append((x, y))
    d.line(pts, fill=color + (255,), width=int(thickness * s), joint="curve")
    r = thickness * s / 2
    for x, y in (pts[0], pts[-1]):          # 圆头收口
        d.ellipse([x - r, y - r, x + r, y + r], fill=color + (255,))
    layer = layer.resize((w, h), Image.LANCZOS)
    base.alpha_composite(layer, (int(cx - w / 2), int(cy - h / 2)))


def make_donor(assets_dir):
    """从 idle 第一帧裁出闭嘴微笑（吻部+唇线）做模板。"""
    path = os.path.join(assets_dir, "idle_00.png")
    im = Image.open(path).convert("RGBA")
    a = np.asarray(im).astype(np.float32)
    comp = largest_component(mouth_mask(a[:, :, :3], a[:, :, 3]), min_px=20)
    if not comp:
        raise SystemExit("idle 帧里没找到嘴，无法做模板")
    ys = [p[0] for p in comp]; xs = [p[1] for p in comp]
    cy = (min(ys) + max(ys)) // 2; cx = (min(xs) + max(xs)) // 2
    half_w, half_h = 26, 15
    box = (cx - half_w, cy - half_h, cx + half_w, cy + half_h)
    box = (max(box[0], 0), max(box[1], 0), min(box[2], im.width), min(box[3], im.height))
    patch = im.crop(box)
    return patch, radial_alpha(patch.width, patch.height, feather=4.0)


def fix_cell(path, donor, line_color, dry=False):
    patch, alpha = donor
    im = Image.open(path).convert("RGBA")
    a = np.asarray(im).astype(np.float32)
    rgb, alp = a[:, :, :3], a[:, :, 3]
    m = mouth_mask(rgb, alp) & mouth_band(rgb.shape[:2])
    comp = largest_component(m)
    if not comp:
        return 0, "no-mouth"
    ys = [p[0] for p in comp]; xs = [p[1] for p in comp]
    y0, y1, x0, x1 = min(ys), max(ys), min(xs), max(xs)
    mw, mh = x1 - x0 + 1, y1 - y0 + 1
    if mw < 20 or mh < 7:
        return 0, f"already-closed {mw}x{mh}"

    # 吻部颜色：嘴周围一圈亮像素的中位数
    ring = []
    for yy in range(max(0, y0 - 12), min(im.height, y1 + 13)):
        for xx in range(max(0, x0 - 12), min(im.width, x1 + 13)):
            if yy < y0 - 2 or yy > y1 + 2 or xx < x0 - 2 or xx > x1 + 2:
                if alp[yy, xx] > 128 and rgb[yy, xx].mean() > 200:
                    ring.append(rgb[yy, xx])
    muzzle = np.median(np.array(ring), axis=0) if ring else np.array([252, 246, 240.0])

    # 只填"这个口腔块"本身，不要把脸上的其他暗色（腮红边、耳影）也涂白
    comp_mask = np.zeros_like(m)
    for yy, xx in comp:
        comp_mask[yy, xx] = True
    fill = dilate(comp_mask, 2)
    fill &= alp > 0

    # 双向（左右 + 上下）插值补洞，再做一次局部高斯虚化，
    # 这样填补区和周围吻部的明暗过渡是连续的，不会留一条横向接缝
    out = a.copy()
    ys_f = np.nonzero(fill.any(axis=1))[0]
    xs_f = np.nonzero(fill.any(axis=0))[0]
    fy0, fy1 = int(ys_f.min()), int(ys_f.max())
    fx0, fx1 = int(xs_f.min()), int(xs_f.max())
    hgt, wdt = fy1 - fy0 + 1, fx1 - fx0 + 1
    patch_rgb = np.zeros((hgt, wdt, 3), dtype=np.float32)
    patch_msk = np.zeros((hgt, wdt), dtype=bool)
    for yy in range(fy0, fy1 + 1):
        row = np.nonzero(fill[yy])[0]
        if len(row) == 0:
            continue
        lx, rx = int(row.min()), int(row.max())
        c_l = rgb[yy, max(0, lx - 3)]
        c_r = rgb[yy, min(im.width - 1, rx + 3)]
        if c_l.mean() < 195:
            c_l = muzzle
        if c_r.mean() < 195:
            c_r = muzzle
        n_ = max(1, rx - lx)
        for xx in range(lx, rx + 1):
            t = (xx - lx) / n_
            patch_rgb[yy - fy0, xx - fx0] = (1 - t) * c_l + t * c_r
            patch_msk[yy - fy0, xx - fx0] = True

    # 上下方向再插一遍（看同一列洞的上下边界色），和水平结果按距离加权
    for xx in range(fx0, fx1 + 1):
        col = np.nonzero(fill[:, xx])[0]
        if len(col) == 0:
            continue
        ty, by = int(col.min()), int(col.max())
        c_t = rgb[max(0, ty - 3), xx]
        c_b = rgb[min(im.height - 1, by + 3), xx]
        if c_t.mean() < 195:
            c_t = muzzle
        if c_b.mean() < 195:
            c_b = muzzle
        n_ = max(1, by - ty)
        for yy in range(ty, by + 1):
            t = (yy - ty) / n_
            vert = (1 - t) * c_t + t * c_b
            horiz = patch_rgb[yy - fy0, xx - fx0]
            # 靠近上下边界的像素更信上下插值，靠近左右边界的更信水平插值
            wv = 0.5
            patch_rgb[yy - fy0, xx - fx0] = wv * vert + (1 - wv) * horiz

    patched = Image.fromarray(
        np.clip(patch_rgb, 0, 255).astype(np.uint8), "RGB"
    ).filter(ImageFilter.GaussianBlur(0.8))
    mask_img = Image.fromarray((patch_msk * 255).astype(np.uint8), "L").filter(
        ImageFilter.GaussianBlur(0.6)
    )
    region = out[fy0:fy1 + 1, fx0:fx1 + 1]
    base_im = Image.fromarray(np.clip(region, 0, 255).astype(np.uint8), "RGBA")
    base_im.paste(patched, (0, 0), mask_img)
    out[fy0:fy1 + 1, fx0:fx1 + 1] = np.asarray(base_im).astype(np.float32)
    base = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")

    # 画一条闭嘴微笑：宽度取口腔宽的 0.78，线条细一点，贴在口腔下缘
    ys_c = sum(p[0] for p in comp) / len(comp)
    xs_c = sum(p[1] for p in comp) / len(comp)
    cx, cy = xs_c, ys_c + mh * 0.16
    draw_smile(base, cx, cy, width=mw * 0.78, color=line_color,
               thickness=max(1.8, mh * 0.13), curve=max(4.0, mh * 0.34))
    if not dry:
        base.save(path)
    return len(comp), f"{mw}x{mh}->smile {int(mw * 0.92)}px"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("assets_dir")
    ap.add_argument("actions", nargs="+")
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--repack", action="store_true")
    args = ap.parse_args()

    donor = make_donor(args.assets_dir)
    line_color = mouth_line_color(args.assets_dir)
    total = 0
    for act in args.actions:
        for f in sorted(__import__("glob").glob(os.path.join(args.assets_dir, f"{act}_*.png"))):
            n, why = fix_cell(f, donor, line_color, args.dry)
            total += n
            print(os.path.basename(f), why)
    print("total", total, "(dry)" if args.dry else "")

    if args.repack and not args.dry:
        repack(args.assets_dir)


def repack(assets_dir):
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
