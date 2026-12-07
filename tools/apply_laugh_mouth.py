"""把 laugh 的嘴（圆张嘴 + 舌头）搬到 sad / burst 上，位置与 laugh 一致：压住粉白交界线的正中。

在 480px 的抽帧目录（D:/dsh/tmp/frames_v3）上做，做完再跑 build_sprites.py。

用法：python tools/apply_laugh_mouth.py sad burst
"""
import glob
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import open_mouth as OM  # noqa: E402

FRAMES = "D:/dsh/tmp/frames_v3"


def metrics(im):
    arr = np.asarray(im).astype(np.float32)
    rgb, al = arr[..., :3], arr[..., 3]
    info = OM.muzzle_top_curve(im)
    line = OM.boundary_mid_curve(im, info)
    eyes = OM.eye_centers(rgb, al)
    cx = int(round(sum(e[0] for e in eyes) / len(eyes)))
    cy = int(round(line[cx])) if line[cx] > 0 else int(im.height * 0.55)
    mw = info["x1"] - info["x0"] + 1
    return cx, cy, mw


def _largest_component(mask):
    """返回 mask 里面积最大的连通块（4 邻域，纯 numpy/python 实现）。"""
    h, w = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    best = None
    best_n = 0
    for y in range(h):
        for x in range(w):
            if not mask[y, x] or seen[y, x]:
                continue
            stack = [(y, x)]
            seen[y, x] = True
            comp = []
            while stack:
                cy, cx = stack.pop()
                comp.append((cy, cx))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
            if len(comp) > best_n:
                best_n, best = len(comp), comp
    out = np.zeros_like(mask)
    for (yy, xx) in (best or []):
        out[yy, xx] = True
    return out


def mouth_sticker(path):
    """只抠出「口腔 + 舌头」这一块（最大暗色连通块 + 其包围盒内的舌头），绝不带皮肤。"""
    im = Image.open(path).convert("RGBA")
    cx, cy, mw = metrics(im)
    a = np.asarray(im).astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    hole = (r < 172) & (g < 112) & (b < 112) & (a[..., 3] > 120)
    tongue = (r > 150) & (r > g + 55) & (r > b + 45) & (g > 40)
    region = np.zeros_like(hole)
    region[int(cy - mw * 0.32):int(cy + mw * 0.36), int(cx - mw * 0.46):int(cx + mw * 0.46)] = True
    hole &= region
    body = _largest_component(hole)
    if body.sum() == 0:
        body = hole
    if body.sum() > 0:
        ys, xs = np.nonzero(body)
        y0, y1, x0, x1 = int(ys.min()), int(ys.max()), int(xs.min()), int(xs.max())
        sub = np.zeros_like(tongue)
        sub[max(0, y0 - 2):y1 + 3, max(0, x0 - 2):x1 + 3] = True
        body |= (tongue & sub)
        # 口腔 + 舌头 + 2px 边
        y0, y1 = max(0, y0 - 1), min(im.height, y1 + 3)
        x0, x1 = max(0, x0 - 2), min(im.width, x1 + 3)
        box = (x0, y0, x1, y1)
    else:
        box = (int(cx - mw * 0.16), int(cy - mw * 0.10), int(cx + mw * 0.16), int(cy + mw * 0.10))
    crop = im.crop(box)
    m = body[box[1]:box[3], box[0]:box[2]].astype(np.uint8) * 255
    mm = Image.fromarray(m).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.7))
    crop.putalpha(mm)
    return crop, cx, cy, mw, box


def erase_mouth(im, box):
    arr = np.asarray(im).astype(np.float32)
    x0, y0, x1, y1 = box
    sub = arr[y0:y1, x0:x1]
    r, g, b = sub[..., 0], sub[..., 1], sub[..., 2]
    dark = (r < 205) & (g < 175) & (b < 175)
    if dark.sum() < 6:
        return im
    m = Image.fromarray((dark * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))
    dm = np.asarray(m) > 0
    work = sub.copy()
    known = ~dm
    h, w, _ = work.shape
    for _ in range(80):
        if not (dm & ~known).any():
            break
        acc = np.zeros_like(work)
        cnt = np.zeros((h, w, 1), np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                ys, xs = slice(max(0, dy), h + min(0, dy)), slice(max(0, dx), w + min(0, dx))
                ys2, xs2 = slice(max(0, -dy), h + min(0, -dy)), slice(max(0, -dx), w + min(0, -dx))
                kn = known[ys, xs]
                acc[ys2, xs2] += work[ys, xs] * kn[..., None]
                cnt[ys2, xs2] += kn[..., None]
        fill = (dm & ~known) & (cnt[..., 0] > 0)
        work[fill] = acc[fill] / cnt[fill]
        known |= fill
    arr[y0:y1, x0:x1] = work
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")


def run(action, sticker, scx, scy, smw, box):
    files = sorted(glob.glob(os.path.join(FRAMES, action, "frame-*.png")))
    for f in files:
        im = Image.open(f).convert("RGBA")
        cx, cy, mw = metrics(im)
        scale = mw / float(smw)
        sw, sh = max(2, int(round(sticker.width * scale))), max(2, int(round(sticker.height * scale)))
        st = sticker.resize((sw, sh), Image.LANCZOS)
        ox = int(round(cx - (scx - box[0]) * scale))
        oy = int(round(cy - (scy - box[1]) * scale))
        im = erase_mouth(im, (max(0, ox), max(0, oy), min(im.width, ox + sw), min(im.height, oy + sh)))
        im.alpha_composite(st, (ox, oy))
        im.save(f, "PNG")
    print(f"{action}: {len(files)} frames")


if __name__ == "__main__":
    sticker, scx, scy, smw, box = mouth_sticker(os.path.join(FRAMES, "laugh", "frame-014.png"))
    print("sticker", sticker.size, "center", scx, scy, "muzzle", smw)
    for act in sys.argv[1:]:
        run(act, sticker, scx, scy, smw, box)
