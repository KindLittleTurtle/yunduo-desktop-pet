"""README 用「动作总览」：每个动作取一张最能体现它的帧，5 列排布。

选帧：以 idle 首帧为静止基准，逐帧算 alpha 加权像素差，取最大值那帧
（即动作幅度最大、最不像待机的一帧）；idle 自身取第 12 帧。
只读取现有精灵图，不改动任何资产。

用法：
    python tools/action_grid.py pets/yunduo demo/yunduo_actions.jpg
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONTS = [r"C:/Windows/Fonts/msyhbd.ttc", r"C:/Windows/Fonts/msyh.ttc", r"C:/Windows/Fonts/simhei.ttf"]


def font(size, bold=True):
    for p in ([FONTS[0]] if bold else FONTS[1:]):
        if os.path.isfile(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


BG = (235, 241, 249)
INK = (58, 64, 76)
MUTED = (120, 130, 146)
ACCENT = (214, 96, 140)


# 每个动作"最能体现它"的帧（1 起）。逐帧看过整段后人工指定；
# 自动指标（与 idle 的像素差）会把起手/收手帧误判成峰值，故这里显式给表。
FAV = {
    "idle": 12, "wave": 15, "run": 17, "drag-right": 19, "pat": 12,
    "jump": 22, "laugh": 11, "angry": 9, "surprised": 11, "cry": 11,
    "shy": 14, "sad": 16, "burst": 20, "bored": 14, "sleep": 21, "think": 11,
    "tiptoe": 14, "sidestep": 14, "fanservice": 18, "groove": 12,
    "princess_pose": 16, "cheer": 12, "doze": 16, "drag": 12, "spin": 12,
}


def score(a, b):
    x = np.asarray(a, dtype=np.float32)
    y = np.asarray(b, dtype=np.float32)
    w = (x[..., 3:4] + y[..., 3:4]) / 510.0
    d = np.sqrt(((x[..., :3] - y[..., :3]) ** 2).sum(axis=2))
    return float((d * w[..., 0]).mean())


def render(pet_dir, out, cols=5, s=2, gap=16, label_h=34):
    man = json.load(open(os.path.join(pet_dir, "assets", "pet.json"), encoding="utf-8"))
    cw, ch = man["cell"]["w"], man["cell"]["h"]
    sheet_path = man.get("spritesheetPath", "spritesheet.png")
    sheet = Image.open(os.path.join(pet_dir, "assets", sheet_path)).convert("RGBA")
    if "rows" in man:
        rows = man["rows"]
    else:
        rows = [{"id": action, **man["actions"][action]} for action in man["order"]]
    idle_row = next((r["row"] for r in rows if r["id"] == "idle"), rows[0]["row"])
    base = sheet.crop((0, idle_row * ch, cw, (idle_row + 1) * ch)).convert("RGBA")

    n = (len(rows) + cols - 1) // cols
    cwid, chei = cw * s, ch * s
    W = gap + cols * (cwid + gap)
    H = gap + n * (chei + label_h + gap)
    img = Image.new("RGB", (W, H), BG)
    dr = ImageDraw.Draw(img)

    picks = {}
    for i, r in enumerate(rows):
        fr = [sheet.crop((k * cw, r["row"] * ch, (k + 1) * cw, (r["row"] + 1) * ch)).convert("RGBA")
              for k in range(r["frames"])]
        fav = FAV.get(r["id"])
        if fav is not None:
            idx = max(0, min(r["frames"] - 1, fav - 1))
        elif r["id"] == "idle":
            idx = min(11, r["frames"] - 1)
        else:
            idx = int(np.argmax([score(f, base) for f in fr]))
        picks[r["id"]] = idx
        cell = fr[idx].resize((cwid, chei), Image.LANCZOS)
        x = gap + (i % cols) * (cwid + gap)
        y = gap + (i // cols) * (chei + label_h + gap)
        img.paste(cell, (x, y), cell)
        dr.text((x + 2, y + chei + 6), r["id"], font=font(26), fill=INK)
        lbl = r.get("label") or ""
        if lbl:
            dr.text((x + 2 + dr.textlength(r["id"], font=font(26)) + 10, y + chei + 10), lbl,
                    font=font(19, bold=False), fill=MUTED)
        dr.text((x + cwid - 44, y + 6), f"#{idx + 1}", font=font(16, bold=False), fill=(255, 255, 255))

    img.save(out, quality=93)
    print("wrote", out, img.size)
    print("frames:", picks)


if __name__ == "__main__":
    pet = sys.argv[1] if len(sys.argv) > 1 else "pets/yunduo"
    out = sys.argv[2] if len(sys.argv) > 2 else "demo/yunduo_actions.jpg"
    render(pet, out)
