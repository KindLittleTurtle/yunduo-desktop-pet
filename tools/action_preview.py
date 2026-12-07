"""生成"全动作演示图"：每个动作挑最能体现它的 4 个关键帧。

挑选逻辑：以 idle 首帧为静止基准，逐帧算与基准的像素均方差
(alpha 加权)，取差异最大的一帧作为"动作峰值帧"，再围绕峰值取
起始 / 峰值前半 / 峰值 / 峰值之后，保证四格能看出动作走向。
idle 本身没有位移，按等距取 4 帧。

用法：
    python tools/action_preview.py pets/yunduo demo/云朵_全动作演示_v1.4.jpg
"""
import json
import os
import sys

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


BG = (244, 247, 251)
CARD = (255, 255, 255)
INK = (36, 42, 54)
MUTED = (112, 122, 138)
ACCENT = (214, 96, 140)


def cells(sheet, row, n, cw, ch):
    out = []
    for i in range(n):
        out.append(sheet.crop((i * cw, row["row"] * ch, (i + 1) * cw, (row["row"] + 1) * ch)))
    return out


def diff_score(a, b):
    import numpy as np
    x = np.asarray(a, dtype=np.float32)
    y = np.asarray(b, dtype=np.float32)
    w = (x[..., 3:4] + y[..., 3:4]) / 510.0
    d = ((x[..., :3] - y[..., :3]) ** 2).sum(axis=2) ** 0.5
    return float((d * w[..., 0]).mean())


def pick_frames(frames, base, n=4):
    import numpy as np
    if base is None:
        return [int(round(i * (len(frames) - 1) / (n - 1))) for i in range(n)]
    scores = [diff_score(f, base) for f in frames]
    peak = int(np.argmax(scores))
    picks = [0, max(1, peak // 2), peak, min(len(frames) - 1, peak + 6)]
    out = []
    for p in picks:
        if p not in out:
            out.append(p)
    while len(out) < n:
        cand = min(len(frames) - 1, out[-1] + 4)
        out.append(cand if cand not in out else min(len(frames) - 1, cand + 1))
    return out[:n]


def render(pet_dir, out, cols=4, scale=1.45, version="v1.4"):
    man = json.load(open(os.path.join(pet_dir, "assets", "pet.json"), encoding="utf-8"))
    cw, ch = man["cell"]["w"], man["cell"]["h"]
    sheet = Image.open(os.path.join(pet_dir, "assets", man["spritesheetPath"])).convert("RGBA")
    rows = man["rows"]
    name = man.get("displayName") or man.get("name") or "桌宠"
    cwid, chei = int(cw * scale), int(ch * scale)

    base = None
    if rows and rows[0]["id"] == "idle":
        base = sheet.crop((0, rows[0]["row"] * ch, cw, (rows[0]["row"] + 1) * ch)).convert("RGBA")

    pad, gap, label_w = 40, 14, 250
    W = pad * 2 + label_w + cols * (cwid + gap)
    head = 196
    H = pad + head + len(rows) * (chei + gap) + pad

    img = Image.new("RGB", (W, H), BG)
    dr = ImageDraw.Draw(img)

    dr.text((pad, pad + 4), f"{name} · 全动作演示", font=font(58), fill=INK)
    dr.text((pad, pad + 82),
            f"{version}    16 动作 · 每动作 24 帧 · 每行取 4 个关键帧（含动作峰值帧）    单格 {cw}×{ch}",
            font=font(27, bold=False), fill=MUTED)
    dr.text((pad, pad + 124),
            "取帧规则：以 idle 首帧为静止基准，逐帧计算差异 → 峰值帧 = 最能体现该动作的一帧；其余三帧为起始 / 峰值前一瞬 / 峰值之后",
            font=font(23, bold=False), fill=MUTED)

    gy = pad + head
    for i, r in enumerate(rows):
        y = gy + i * (chei + gap)
        dr.rounded_rectangle([pad - 12, y - 6, W - pad + 12, y + chei + 6], radius=16, fill=CARD, outline=(228, 234, 242))
        dr.text((pad + 6, y + 22), r["id"], font=font(34), fill=INK)
        dr.text((pad + 6, y + 66), r.get("label") or "", font=font(24, bold=False), fill=MUTED)
        dr.text((pad + 6, y + 104), f"{r['frames']} 帧 · {sum(r['durations'])}ms", font=font(21, bold=False), fill=MUTED)

        fr = cells(sheet, r, r["frames"], cw, ch)
        picks = [int(round(k * (r["frames"] - 1) / (cols - 1))) for k in range(cols)] if r["id"] == "idle" else pick_frames(fr, base, cols)
        for j, idx in enumerate(picks):
            c = fr[idx].resize((cwid, chei), Image.LANCZOS)
            x = pad + label_w + j * (cwid + gap)
            img.paste(c, (x, y), c)
            if r["id"] != "idle" and idx == picks[2]:
                dr.rounded_rectangle([x, y, x + 74, y + 26], radius=13, fill=ACCENT)
                dr.text((x + 11, y + 3), "峰值", font=font(17, bold=False), fill=(255, 255, 255))
            dr.text((x + 2, y + chei - 4), f"#{idx + 1}", font=font(17, bold=False), fill=MUTED)

    img.save(out, quality=93)
    print("wrote", out, img.size)


if __name__ == "__main__":
    pet = sys.argv[1] if len(sys.argv) > 1 else "pets/yunduo"
    out = sys.argv[2] if len(sys.argv) > 2 else "demo/云朵_全动作演示_v1.4.jpg"
    render(pet, out)
