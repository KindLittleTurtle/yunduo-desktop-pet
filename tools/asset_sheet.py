"""把最新一版素材渲染成一张"资产总览图"。

输出：<out>  一张带标题、完整精灵图、动作表和参数信息的图。

用法：
    python tools/asset_sheet.py pets/yunduo D:/dsh/桌宠/demo/云朵_资产总览.jpg
"""
import json
import os
import sys
from datetime import datetime

from PIL import Image, ImageDraw, ImageFont

FONT_CANDIDATES = [
    r"C:/Windows/Fonts/msyhbd.ttc",
    r"C:/Windows/Fonts/msyh.ttc",
    r"C:/Windows/Fonts/simhei.ttf",
    r"C:/Windows/Fonts/segoeuib.ttf",
]


def font(size, bold=True):
    for p in FONT_CANDIDATES if bold else FONT_CANDIDATES[1:]:
        if os.path.isfile(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    return ImageFont.load_default()


BG = (244, 247, 251)
INK = (38, 44, 56)
MUTED = (108, 118, 134)
ACCENT = (214, 96, 140)
CARD = (255, 255, 255)


def label_width_for(rows):
    return 210


def render(pet_dir, out, version="v1.4"):
    pet_dir = pet_dir.rstrip("/\\")
    manifest = json.load(open(os.path.join(pet_dir, "assets", "pet.json"), encoding="utf-8"))
    name = manifest.get("displayName") or manifest.get("name") or "桌宠"
    cell_w, cell_h = manifest["cell"]["w"], manifest["cell"]["h"]
    columns = manifest["columns"]
    rows = manifest["rows"]
    sheet = Image.open(os.path.join(pet_dir, "assets", manifest["spritesheetPath"])).convert("RGBA")
    total_frames = sum(r["frames"] for r in rows)
    total_ms = sum(sum(r["durations"]) for r in rows)

    W = 2560
    pad = 44
    label_w = 250
    grid_scale = (W - 2 * pad - label_w) / sheet.width
    grid_w, grid_h = int(sheet.width * grid_scale), int(sheet.height * grid_scale)
    row_h = cell_h * grid_scale

    head_h = 210
    grid_h_total = grid_h + 56
    table_row_h = 34
    table_h = 56 + table_row_h * (len(rows) + 1)
    H = pad + head_h + grid_h_total + 40 + table_h + pad

    img = Image.new("RGB", (W, H), BG)
    dr = ImageDraw.Draw(img)

    # ---------- 头部 ----------
    dr.text((pad, pad + 4), f"{name} · 桌面宠物素材总览", font=font(62), fill=INK)
    mirrored = [r["id"] + "→" + r["id"].replace("-right", "-left") for r in rows if r["id"].endswith("-right")]
    playable = len(rows) + len(mirrored)
    sub = (f"{version}    动作 {len(rows)} 个（运行时镜像后 {playable} 个）    总帧数 {total_frames}    单动作最长 {max(sum(r['durations']) for r in rows) / 1000:.1f}s    "
           f"单元格 {cell_w}×{cell_h}    图集 {sheet.width}×{sheet.height}（{columns} 列 × {len(rows)} 行）")
    dr.text((pad, pad + 92), sub, font=font(30, bold=False), fill=MUTED)

    badges = [
        ("AI 管线", "实拍照片 → 绿幕定妆图 → 图生视频 → 抽帧抠像 → 精灵图"),
        ("运行时", "Electron 透明窗口 + Canvas 逐帧播放"),
    ]
    bx = pad
    for i, (k, v) in enumerate(badges):
        txt_w = dr.textlength(f"{k}：{v}", font=font(26, bold=False))
        dr.rounded_rectangle([bx, pad + 140, bx + txt_w + 34, pad + 186], radius=23, fill=(255, 255, 255), outline=(226, 232, 240))
        dr.text((bx + 17, pad + 150), f"{k}：{v}", font=font(26, bold=False), fill=INK)
        bx += txt_w + 34 + 16

    tray_path = os.path.join(pet_dir, "assets", "tray.png")
    if os.path.isfile(tray_path):
        tray = Image.open(tray_path).convert("RGBA")
        th = 84
        tray = tray.resize((int(tray.width * th / tray.height), th), Image.LANCZOS)
        tx = W - pad - tray.width - 16
        dr.rounded_rectangle([tx - 14, pad + 84, tx + tray.width + 14, pad + 84 + th + 26], radius=14, fill=CARD, outline=(226, 232, 240))
        img.paste(tray, (tx, pad + 92), tray)
        dr.text((tx - 2, pad + 84 + th + 2), "托盘图标", font=font(19, bold=False), fill=MUTED)

    # ---------- 完整精灵图 ----------
    gy = pad + head_h
    dr.rounded_rectangle([pad - 12, gy - 12, W - pad + 12, gy + grid_h_total], radius=18, fill=CARD, outline=(226, 232, 240))

    # 棋盘底，方便看 alpha
    checker = Image.new("RGB", (grid_w, grid_h), (250, 251, 253))
    cd = ImageDraw.Draw(checker)
    step = 24
    for yy in range(0, grid_h, step):
        for xx in range(0, grid_w, step):
            if ((xx // step) + (yy // step)) % 2 == 0:
                cd.rectangle([xx, yy, xx + step - 1, yy + step - 1], fill=(243, 246, 250))
    small = sheet.resize((grid_w, grid_h), Image.LANCZOS)
    checker.paste(small, (0, 0), small)
    img.paste(checker, (pad + label_w, gy))

    # 行标签
    for i, r in enumerate(rows):
        y = gy + int(i * row_h)
        dr.text((pad + 14, y + int(row_h / 2) - 18), r["id"], font=font(30), fill=INK)
        dr.text((pad + 14, y + int(row_h / 2) + 14), f"{r['frames']} 帧", font=font(22, bold=False), fill=MUTED)
        if i:
            dr.line([pad + label_w, y, W - pad, y], fill=(238, 242, 247), width=1)

    # 列号（帧序号）
    for c in range(columns):
        x = pad + label_w + int(c * cell_w * grid_scale) + 4
        dr.text((x, gy - 34), str(c + 1), font=font(18, bold=False), fill=(168, 178, 194))

    # ---------- 动作表 ----------
    ty = pad + head_h + grid_h_total + 40
    dr.rounded_rectangle([pad - 12, ty - 12, W - pad + 12, ty + table_h], radius=18, fill=CARD, outline=(226, 232, 240))
    cols = [("动作", 300), ("帧数", 140), ("时长", 170), ("单帧", 220), ("循环", 130), ("自动播放", 190), ("触发方式", 480), ("运行时镜像", 200)]
    cx = pad + 16
    for title, wd in cols:
        dr.text((cx, ty + 12), title, font=font(26), fill=MUTED)
        cx += wd
    for i, r in enumerate(rows):
        y = ty + 56 + i * table_row_h
        if i % 2 == 0:
            dr.rectangle([pad - 4, y - 6, W - pad + 4, y + table_row_h - 8], fill=(248, 250, 253))
        total = sum(r["durations"])
        per = f"{min(r['durations'])}–{max(r['durations'])} ms"
        if r["id"].endswith("-right"):
            mirror = "生成 " + r["id"].replace("-right", "-left")
        else:
            mirror = "—"
        auto = f"权重 {r.get('autoWeight')}" if r.get("auto") else "仅菜单"
        trigger = {"idle": "待机常驻", "drag": "拖拽中", "pat": "短按（单击）",
                   "jump": "双击"}.get(r["id"], "菜单 / 随机")
        vals = [r["id"], str(r["frames"]), f"{total / 1000:.2f}s", per,
                "是" if r.get("loop", True) else "否", auto, trigger, mirror]
        cx = pad + 16
        for (title, wd), v in zip(cols, vals):
            dr.text((cx, y), v, font=font(24, bold=False), fill=INK if title == "动作" else (74, 82, 96))
            cx += wd

    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    img.save(out, quality=92)
    print("wrote", out, img.size)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit("usage: python tools/asset_sheet.py <petDir> <out.jpg>")
    render(sys.argv[1], sys.argv[2])
