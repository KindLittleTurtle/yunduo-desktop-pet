#!/usr/bin/env python
"""逐动作检查左右两只手：把每帧的手臂窗口放大输出成拼图，便于肉眼核对有没有手指/拇指/指缝。"""
import argparse, glob, json, os
from PIL import Image, ImageDraw, ImageFont

LEFT = (0, 100, 86, 200)
RIGHT = (106, 100, 192, 200)


def load_frames(assets, act):
    fs = sorted(glob.glob(os.path.join(assets, f"{act}_*.png")))
    if not fs:
        base = act.replace("-right", "")
        fs = sorted(glob.glob(os.path.join(assets, f"{base}_*.png")))
    return fs


def sheet(assets, act, outdir, scale=5, frames=6):
    fs = load_frames(assets, act)
    if not fs:
        return None
    picks = [fs[min(i * max(1, len(fs) // frames), len(fs) - 1)] for i in range(frames)]
    f = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 18)
    tiles = []
    for p in picks:
        im = Image.open(p).convert("RGBA")
        for side, box in (("L", LEFT), ("R", RIGHT)):
            c = im.crop(box)
            c = c.resize((int(c.width * scale), int(c.height * scale)), Image.LANCZOS)
            d = ImageDraw.Draw(c)
            d.rectangle([0, 0, c.width - 1, c.height - 1], outline=(255, 90, 90), width=2)
            tiles.append((f"{os.path.basename(p).split('.')[0]}-{side}", c))
    tw, th = tiles[0][1].width, tiles[0][1].height
    cols = 4
    rows = (len(tiles) + cols - 1) // cols
    o = Image.new("RGB", (cols * (tw + 8) + 8, rows * (th + 26) + 8), (235, 241, 249))
    dr = ImageDraw.Draw(o)
    for k, (label, c) in enumerate(tiles):
        x = 8 + (k % cols) * (tw + 8); y = 8 + (k // cols) * (th + 26)
        o.paste(c, (x, y + 20), c); dr.text((x, y), label, font=f, fill=(30, 34, 44))
    os.makedirs(outdir, exist_ok=True)
    out = os.path.join(outdir, f"hands_{act.replace('-', '_')}.jpg")
    o.save(out, quality=94)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("assets"); ap.add_argument("outdir")
    ap.add_argument("--scale", type=float, default=5)
    ap.add_argument("--frames", type=int, default=6)
    a = ap.parse_args()
    m = json.load(open(os.path.join(a.assets, "pet.json"), encoding="utf-8"))
    for r in m["rows"]:
        p = sheet(a.assets, r["id"], a.outdir, a.scale, a.frames)
        print(r["id"], "->", p)


if __name__ == "__main__":
    main()
