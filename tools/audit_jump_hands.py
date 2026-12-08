"""跳跳精灵图手部审查：把每个动作 8 帧的左右手窗口放大 5× 拼图，便于人眼确认有没有"拇指/分瓣"。

用法：python tools/audit_jump_hands.py [--sheet D:/dsh/tmp/jump/sprites/spritesheet.png] [--out D:/dsh/tmp/jump/hands_audit.jpg]
"""
import argparse
import json
import os
from PIL import Image, ImageDraw, ImageFont

S = 5
WIN = {"L": (20, 86, 96, 168), "R": (112, 86, 188, 168), "M": (54, 84, 138, 132)}  # cell 坐标（192×208）


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="D:/dsh/tmp/jump/sprites")
    ap.add_argument("--out", default="D:/dsh/tmp/jump/hands_audit.jpg")
    ap.add_argument("--frames", default="2,6,10,14,18,22")
    a = ap.parse_args()
    man = json.load(open(os.path.join(a.dir, "pet.json"), encoding="utf-8"))
    sheet = Image.open(os.path.join(a.dir, "spritesheet.png")).convert("RGBA")
    CW, CH = man["cell"]["w"], man["cell"]["h"]
    picks = [int(v) for v in a.frames.split(",")]
    f = ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc", 16)
    rows = []
    for act in man["order"]:
        row = man["actions"][act]["row"]
        tiles = []
        for fi in picks:
            cell = sheet.crop((fi*CW, row*CH, fi*CW+CW, row*CH+CH))
            for side in ("L", "R", "M"):
                c = cell.crop(WIN[side]).resize(((WIN[side][2]-WIN[side][0])*S, (WIN[side][3]-WIN[side][1])*S), Image.LANCZOS)
                bg = Image.new("RGBA", c.size, (234, 240, 248, 255)); bg.alpha_composite(c)
                tiles.append((f"{act}#{fi}{side}", bg.convert("RGB")))
        rows.append(tiles)
    tw, th = rows[0][0][1].size
    cols = len(rows[0])
    W = cols*tw + (cols-1)*6
    H = len(rows)*(th+22) + (len(rows)-1)*8
    im = Image.new("RGB", (W, H), (255, 255, 255)); d = ImageDraw.Draw(im)
    y = 0
    for tiles in rows:
        for i, (lab, t) in enumerate(tiles):
            im.paste(t, (i*(tw+6), y))
            if i % 3 == 0:
                d.text((i*(tw+6)+4, y+th), lab, font=f, fill=(60, 70, 88))
        y += th + 22 + 8
    im.save(a.out, quality=95)
    print(a.out, im.size)


if __name__ == "__main__":
    main()
