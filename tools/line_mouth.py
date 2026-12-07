"""把粉白交界线当整张嘴：只改这条线本身（不挖洞、不涂色块）。

两种模式：
  smile  把线弯成更深的笑弧（中间下垂、两端接回原线）
  ring   把线收成一个小小的圆圈轮廓（惊讶的"哦"，只画线，不填洞）

用法：
    python tools/line_mouth.py in.png out.png --mode smile --depth 6 --half 13
    python tools/line_mouth.py in.png out.png --mode ring --depth 5  --half 6
"""
import argparse
import sys

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, sys.path[0])
from open_mouth import muzzle_top_curve, boundary_mid_curve, eye_centers  # noqa: E402

LINE_COLOR = np.array([150, 92, 108], dtype=np.float32)


def _mouth_anchor(im):
    info = muzzle_top_curve(im)
    if info is None:
        raise SystemExit("找不到白色吻部")
    line = boundary_mid_curve(im, info)
    a = np.asarray(im).astype(np.float32)
    eyes = eye_centers(a[:, :, :3], a[:, :, 3])
    cx = int(round(sum(e[0] for e in eyes) / 2.0)) if eyes else info["cx"]
    cx = max(info["x0"] + 3, min(info["x1"] - 3, cx))
    cy = float(line[cx]) if line[cx] > 0 else float(info["y0"] + 3)
    return info, line, cx, cy


def apply_line_mouth(im, mode="smile", depth_frac=0.09, half_frac=0.16, thickness_frac=0.023):
    """depth/half/thickness 都按吻部宽度取比例，和图片分辨率无关。"""
    info, line, cx, cy = _mouth_anchor(im)
    mw = info["x1"] - info["x0"] + 1
    depth = depth_frac * mw
    half = half_frac * mw
    thickness = max(1.0, thickness_frac * mw)
    out = im.copy()
    ss = 4
    pad = int(max(depth, half) + 12)
    box = (int(cx - half - pad), int(cy - pad), int(cx + half + pad), int(cy + depth + pad))
    w, h = box[2] - box[0], box[3] - box[1]
    canvas = Image.new("L", (w * ss, h * ss), 0)
    dr = ImageDraw.Draw(canvas)

    if mode == "smile":
        pts = []
        for k in range(97):
            t = -1.0 + 2.0 * k / 96.0
            x = cx + t * half
            y = cy + depth * (1.0 - t * t)
            pts.append(((x - box[0]) * ss, (y - box[1]) * ss))
        dr.line(pts, fill=255, width=max(2, int(round(thickness * ss))), joint="curve")
    elif mode == "ring":
        rx, ry = half, max(2.0, depth * 0.75)
        dr.ellipse([((cx - rx) - box[0]) * ss, ((cy - ry) - box[1]) * ss,
                    ((cx + rx) - box[0]) * ss, ((cy + ry) - box[1]) * ss],
                   outline=255, width=max(2, int(round(thickness * ss))))
    else:
        raise SystemExit(f"未知模式 {mode}")

    mask = np.asarray(canvas.resize((w, h), Image.LANCZOS)).astype(np.float32) / 255.0
    a = np.asarray(out).astype(np.float32)
    region = a[box[1]:box[1] + h, box[0]:box[0] + w, :3]
    alpha = mask[..., None]
    region[:] = region * (1 - alpha) + LINE_COLOR[None, None, :] * alpha
    a[box[1]:box[1] + h, box[0]:box[0] + w, :3] = region
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--mode", default="smile", choices=["smile", "ring"])
    ap.add_argument("--depth", type=float, default=0.09)
    ap.add_argument("--half", type=float, default=0.16)
    ap.add_argument("--thickness", type=float, default=0.023)
    args = ap.parse_args()
    im = Image.open(args.src).convert("RGBA")
    out = apply_line_mouth(im, args.mode, args.depth, args.half, args.thickness)
    out.save(args.dst)
    print("wrote", args.dst)


if __name__ == "__main__":
    main()
