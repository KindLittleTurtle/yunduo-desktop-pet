"""把"张嘴帧"的嘴部整块换成待机帧里自然的闭嘴嘴型。

思路和 fix_mouth.py 不同：不做"填白 + 画线"，而是从 idle 帧裁一块
「嘴 + 周围吻部明暗」的小图，按张嘴块的大小和位置贴回去，再用羽化蒙版融合。
这样保留了吻部原有的立体阴影和自然的微笑线，不会出现"被砍掉一块"的平白区域。

用法：
    python tools/patch_mouth.py <assets_dir> <action> [--donor idle_00.png] [--repack]
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fix_mouth import mouth_mask, mouth_band, largest_component, dilate  # noqa: E402


def find_mouth(im):
    a = np.asarray(im).astype(np.float32)
    rgb, alp = a[:, :, :3], a[:, :, 3]
    m = mouth_mask(rgb, alp) & mouth_band(rgb.shape[:2])
    comp = largest_component(m)
    if not comp:
        return None
    ys = [p[0] for p in comp]
    xs = [p[1] for p in comp]
    return {
        "x0": min(xs), "x1": max(xs), "y0": min(ys), "y1": max(ys),
        "cx": sum(xs) / len(xs), "cy": sum(ys) / len(ys),
        "w": max(xs) - min(xs) + 1, "h": max(ys) - min(ys) + 1,
    }


def feathered_mask(w, h, feather=6.0):
    """圆角矩形 + 羽化，避免贴片边缘出现硬接缝。"""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    rx, ry = w / 2.0, h / 2.0
    d = np.sqrt(((xx - cx) / max(rx, 1)) ** 2 + ((yy - cy) / max(ry, 1)) ** 2)
    a = np.clip((1.0 - d) * (min(rx, ry) / max(feather, 1.0)), 0.0, 1.0)
    return Image.fromarray((a * 255).astype(np.uint8), "L").filter(
        ImageFilter.GaussianBlur(feather * 0.35)
    )


def build_donor(assets_dir, donor_name):
    """从待机帧里裁出嘴部模板（含周围吻部明暗）。"""
    im = Image.open(os.path.join(assets_dir, donor_name)).convert("RGBA")
    mo = find_mouth(im)
    if mo is None:
        raise SystemExit(f"donor {donor_name} 找不到嘴")
    # 模板范围：嘴左右各留 1.5 倍宽度、上下各留 1.4 倍高度，带出吻部阴影
    w = int(mo["w"] * 3.2)
    h = int(mo["h"] * 4.2)
    cx, cy = mo["cx"], mo["cy"] + mo["h"] * 0.15
    box = (int(cx - w / 2), int(cy - h / 2), int(cx + w / 2), int(cy + h / 2))
    box = (max(0, box[0]), max(0, box[1]),
           min(im.width, box[2]), min(im.height, box[3]))
    patch = im.crop(box)
    return patch, mo


def patch_cell(path, donor_patch, donor_mo):
    im = Image.open(path).convert("RGBA")
    mo = find_mouth(im)
    if mo is None:
        return "no-mouth"
    if mo["w"] < 22 or mo["h"] < 7:
        return f"already-closed {mo['w']}x{mo['h']}"

    target_w = int(mo["w"] * 1.55)
    target_h = int(mo["h"] * 2.05)
    scaled = donor_patch.resize((max(8, target_w), max(8, target_h)), Image.LANCZOS)
    mask = feathered_mask(scaled.width, scaled.height, feather=5.0)

    cx, cy = int(mo["cx"]), int(mo["cy"] + mo["h"] * 0.12)
    left = cx - scaled.width // 2
    top = cy - scaled.height // 2
    im.alpha_composite(scaled, (left, top)) if False else None
    im.paste(scaled, (left, top), mask)
    im.save(path)
    return f"patched {mo['w']}x{mo['h']}"


def repack(assets_dir):
    manifest = json.load(open(os.path.join(assets_dir, "pet.json"), encoding="utf-8"))
    rows = manifest["rows"]
    cw, ch = manifest["cell"]["w"], manifest["cell"]["h"]
    cols = manifest["columns"]
    sheet = Image.new("RGBA", (cw * cols, ch * len(rows)), (0, 0, 0, 0))
    for r in rows:
        for f in range(r["frames"]):
            cell = Image.open(os.path.join(assets_dir, f"{r['id']}_{f:02d}.png")).convert("RGBA")
            sheet.paste(cell, (f * cw, r["row"] * ch))
    out = os.path.join(assets_dir, manifest["spritesheetPath"])
    sheet.save(out, "WEBP", quality=92, method=6)
    return sheet.size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("assets_dir")
    ap.add_argument("action")
    ap.add_argument("--donor", default="idle_00.png")
    ap.add_argument("--repack", action="store_true")
    args = ap.parse_args()

    donor_patch, donor_mo = build_donor(args.assets_dir, args.donor)
    manifest = json.load(open(os.path.join(args.assets_dir, "pet.json"), encoding="utf-8"))
    row = next((r for r in manifest["rows"] if r["id"] == args.action), None)
    if row is None:
        raise SystemExit(f"没有动作 {args.action}")
    for f in range(row["frames"]):
        name = f"{args.action}_{f:02d}.png"
        msg = patch_cell(os.path.join(args.assets_dir, name), donor_patch, donor_mo)
        print(name, msg)
    if args.repack:
        print("repacked", repack(args.assets_dir))


if __name__ == "__main__":
    main()
