"""在"粉白交界线"上开一个小口，做出真正的张嘴表情。

云朵的嘴就是粉色脸颊和白色吻部之间那条交界线，白色区域里没有第二张嘴。
所以张嘴不能新画一个椭圆，只能让这条线本身向下凹。

做法：
1. 用白色像素连通块找出吻部，得到每个 x 列的上边界 y_line(x)；
2. 在嘴中心附近的一小段列区间内，把 y_line(x) 往下"拉开" depth(x)（抛物线深度）；
3. 开口内部填口腔暗色（上深下浅，底部带一点舌色），下缘画一条比肤色更深的边，
   上缘保留原交界线的颜色，这样读起来就是"线中间裂开成小口"。

用法：
    python tools/open_mouth.py in.png out.png --depth 9 --width 0.42
"""
import argparse
import math
import sys

import numpy as np
from PIL import Image, ImageFilter

MOUTH_DARK = np.array([104, 30, 54], dtype=np.float32)     # 口腔深处
MOUTH_MID = np.array([146, 54, 78], dtype=np.float32)      # 口腔中部
TONGUE = np.array([196, 96, 112], dtype=np.float32)        # 舌/下唇内侧
RIM = np.array([120, 52, 72], dtype=np.float32)            # 开口边线


def white_mask(rgb, alp):
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    m = (r > 232) & (g > 224) & (b > 210) & (alp > 200)
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    m &= (mx - mn) < 26
    return m


def largest_blob(mask):
    h, w = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    best = []
    for y in range(h):
        for x in range(w):
            if mask[y, x] and not seen[y, x]:
                stack = [(y, x)]
                seen[y, x] = True
                comp = []
                while stack:
                    cy, cx = stack.pop()
                    comp.append((cy, cx))
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            ny, nx = cy + dy, cx + dx
                            if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                                seen[ny, nx] = True
                                stack.append((ny, nx))
                if len(comp) > len(best):
                    best = comp
    return best


def muzzle_top_curve(im):
    """返回 (top_y 数组, 吻部掩码, 吻部中心 x)。"""
    a = np.asarray(im).astype(np.float32)
    rgb, alp = a[:, :, :3], a[:, :, 3]
    h, w = rgb.shape[:2]
    m = white_mask(rgb, alp)
    band = np.zeros_like(m)
    band[int(h * 0.40):int(h * 0.74), int(w * 0.22):int(w * 0.78)] = True
    m &= band
    comp = largest_blob(m)
    if not comp:
        return None
    ys = [p[0] for p in comp]
    xs = [p[1] for p in comp]
    mask = np.zeros_like(m)
    for y, x in comp:
        mask[y, x] = True
    top = np.full(w, -1, dtype=np.int32)
    for x in range(w):
        col = np.nonzero(mask[:, x])[0]
        if len(col):
            top[x] = col.min()
    cx = int(np.median(xs))
    cy_top = int(np.median([top[x] for x in range(cx - 3, cx + 4) if top[x] >= 0]))
    return {"top": top, "mask": mask, "cx": cx, "cy": cy_top,
            "x0": min(xs), "x1": max(xs), "y0": min(ys), "y1": max(ys)}


def eye_centers(rgb, alp):
    """找两只眼睛（深栗色大块），返回它们的中点 x，作为嘴的水平中心。"""
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    m = (r > 55) & (r < 185) & (g < 80) & (b < 105) & (alp > 200)
    h, w = m.shape
    m[int(h * 0.78):, :] = False
    mask = np.zeros_like(m)
    comps = []
    seen = np.zeros_like(m)
    ys, xs = np.nonzero(m)
    for y, x in zip(ys, xs):
        if seen[y, x]:
            continue
        stack = [(y, x)]
        seen[y, x] = True
        comp = []
        while stack:
            cy, cx = stack.pop()
            comp.append((cy, cx))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and m[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
        if len(comp) > 120:
            comps.append(comp)
    comps.sort(key=len, reverse=True)
    comps = comps[:2]
    if len(comps) < 2:
        return None
    centers = [(sum(p[1] for p in c) / len(c), sum(p[0] for p in c) / len(c)) for c in comps]
    return centers


def boundary_mid_curve(im, info):
    """粉→白 过渡带的中线：取"最后一个粉色像素"和"第一个白色像素"之间的中点，
    这才是眼睛看到的那条交界线（直接用第一个白像素会偏到吻部里面）。"""
    a = np.asarray(im).astype(np.float32)
    rgb = a[:, :, :3]
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    white = (r > 232) & (g > 224) & (b > 210) & (np.abs(r - g) < 26) & (np.abs(g - b) < 30)
    pinkb = (r > 205) & (g > 110) & (g < 215) & (b > 140) & (b < 225) & (r > g + 25)
    top = info["top"]
    h, w = r.shape
    line = np.full(w, -1.0, dtype=np.float32)
    for x in range(info["x0"], min(info["x1"] + 1, w)):
        y0 = int(top[x]) if top[x] >= 0 else -1
        if y0 < 0:
            continue
        last_pink = None
        first_white = None
        for y in range(max(0, y0 - 14), min(h, y0 + 10)):
            if pinkb[y, x]:
                last_pink = y
            if white[y, x] and first_white is None and last_pink is not None:
                first_white = y
                break
        if last_pink is not None and first_white is not None:
            line[x] = (last_pink + first_white) / 2.0
        elif first_white is not None:
            line[x] = float(first_white)
        elif top[x] >= 0:
            line[x] = float(top[x])
    return line


def apply_opening(im, depth_frac, width_frac=0.34, open_center=None, ss=5):
    """depth_frac 是"开口深度 / 吻部宽度"，与图片分辨率无关。"""
    """在粉白交界线上开一个小口：椭圆嘴坐在交界线上，两侧带一点点唇线。"""
    info = muzzle_top_curve(im)
    if info is None:
        raise SystemExit("找不到白色吻部")
    src = np.asarray(im).astype(np.float32)
    rgb = src[:, :, :3]
    h, w = rgb.shape[:2]
    top = info["top"]
    line = boundary_mid_curve(im, info)

    eyes = eye_centers(rgb, src[:, :, 3])
    if eyes is not None:
        cx = int(round(sum(e[0] for e in eyes) / 2.0))
    else:
        cx = info["cx"]
    cx = max(info["x0"] + 4, min(info["x1"] - 4, cx))
    mw = info["x1"] - info["x0"] + 1
    depth_px = max(2.0, float(depth_frac) * mw)   # 实际开口深度（像素）
    rx = max(3.5, mw * width_frac / 2.0)          # 嘴半宽
    ry = max(2.0, depth_px * 0.55)                # 嘴半高
    if line[cx] > 0:
        cy = float(line[cx])
    elif top[cx] >= 0:
        cy = float(top[cx])
    else:
        cy = (info["y0"] + info["y1"]) / 2.0
    # 嘴心必须正好压在粉白交界线（过渡带中线）上

    # 在超采样画布上画椭圆 + 两侧唇线，再降采样，边缘才平滑
    pad = 6
    x0 = int(cx - rx - pad * 2)
    y0 = int(cy - ry - pad * 2)
    pw = int(2 * (rx + pad * 2)) + 1
    ph = int(2 * (ry + pad * 2)) + 1
    from PIL import ImageDraw
    big = Image.new("L", (pw * ss, ph * ss), 0)
    dr = ImageDraw.Draw(big)

    def P(x, y):
        return ((x - x0) * ss, (y - y0) * ss)

    # 透镜形（两端收尖）而不是正椭圆，更像嘴
    pts = []
    for k in range(0, 97):
        ang = 2.0 * math.pi * k / 96.0
        xx = cx + rx * math.copysign(abs(math.cos(ang)) ** 0.62, math.cos(ang))
        yy = cy + ry * math.copysign(abs(math.sin(ang)) ** 1.0, math.sin(ang))
        pts.append(P(xx, yy))
    dr.polygon(pts, fill=255)
    # 两侧唇线：从椭圆左右端点沿交界线延伸
    lip = 2
    for sgn in (-1, 1):
        xa = cx + sgn * rx
        pts = []
        for k in range(0, 0):
            xx = int(xa + sgn * k)
            if xx <= info["x0"] or xx >= info["x1"] or top[xx] < 0:
                break
            pts.append(P(xx, top[xx] + 1))
        if len(pts) > 1:
            dr.line(pts, fill=210, width=max(1, int(lip * ss * 0.45)))
    mask = np.asarray(big.resize((pw, ph), Image.LANCZOS)).astype(np.float32) / 255.0

    grad = np.linspace(0.0, 1.0, ph).astype(np.float32)[:, None]
    g1 = np.clip(grad / 0.55, 0, 1)
    fill = MOUTH_DARK[None, None, :] * (1 - g1)[..., None] + MOUTH_MID[None, None, :] * g1[..., None]
    g2 = np.clip((grad - 0.55) / 0.45, 0, 1)
    fill = fill * (1 - g2[..., None] * 0.75) + TONGUE[None, None, :] * (g2[..., None] * 0.75)

    out = src.copy()
    region = out[y0:y0 + ph, x0:x0 + pw, :3]
    alpha = mask[..., None]
    region[:] = region * (1 - alpha) + fill * alpha

    grown = np.asarray(
        Image.fromarray((mask * 255).astype(np.uint8), "L").filter(ImageFilter.MaxFilter(3))
    ).astype(np.float32) / 255.0
    edge = np.clip(grown - mask, 0, 1)[..., None] * 0.9
    region[:] = region * (1 - edge) + RIM[None, None, :] * edge
    out[y0:y0 + ph, x0:x0 + pw, :3] = region

    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--depth", type=float, default=9.0)
    ap.add_argument("--width", type=float, default=0.42)
    ap.add_argument("--center", type=int, default=None)
    args = ap.parse_args()
    im = Image.open(args.src).convert("RGBA")
    out = apply_opening(im, args.depth, args.width, args.center)
    out.save(args.dst)
    print("wrote", args.dst)


if __name__ == "__main__":
    main()
