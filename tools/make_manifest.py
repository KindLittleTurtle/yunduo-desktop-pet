"""Write the app-facing pet.json (rows contract) from built sprite cells."""
import argparse, glob, json, os
import numpy as np
from PIL import Image

META = {
    # total = 一段循环时长（ms），保持各动作"本来的速度"：
    # 快的动作（run/jump/wave/laugh）本来就快，不去硬拖慢，而是在播放端多循环几次；
    # 慢的动作（sleep/bored）本来就慢，一轮就够。
    # transient = 一次性动作播几轮（这里统一给两轮，单击/双击时能看清动作）。
    "idle":       dict(label="待机",   total=2400, loop=True,  auto=False, weight=0, menu=False, transient=0),
    "wave":       dict(label="挥手",   total=1000, loop=False, auto=True,  weight=3, menu=True,  transient=2000),
    "run":        dict(label="奔跑",   total=1000,  loop=True,  auto=True,  weight=2, menu=True,  transient=3000, pingpong=False),
    "drag":       dict(label="被拎起", total=1000, loop=True,  auto=False, weight=0, menu=False, transient=0),
    "pat":        dict(label="摸摸头", total=1000, loop=False, auto=True,  weight=2, menu=True,  transient=2000),
    "jump":       dict(label="跳跃",   total=1000, loop=False, auto=True,  weight=2, menu=True,  transient=2000),
    "laugh":      dict(label="开心",   total=2000, loop=True,  auto=True,  weight=3, menu=True,  transient=4000),
    "angry":      dict(label="生气",   total=1000, loop=True,  auto=True,  weight=1, menu=True,  transient=2000),
    "surprised":  dict(label="惊讶",   total=2000, loop=False, auto=True,  weight=2, menu=True,  transient=4000),
    "cry":        dict(label="哭泣",   total=2400, loop=True,  auto=True,  weight=1, menu=True,  transient=4800),
    "shy":        dict(label="害羞",   total=2400, loop=True,  auto=True,  weight=2, menu=True,  transient=4800),
    "burst":      dict(label="泪崩",   total=2400, loop=True,  auto=True,  weight=1, menu=True,  transient=0),
    "sad":        dict(label="难过",   total=2400, loop=True,  auto=True,  weight=1, menu=True,  transient=4800),
    "bored":      dict(label="无聊",   total=2400, loop=True,  auto=True,  weight=1, menu=True,  transient=4800),
    "sleep":      dict(label="睡觉",   total=6000, loop=False, auto=True,  weight=1, menu=True,  transient=7000),
    "think":      dict(label="思考",   total=2400, loop=True,  auto=True,  weight=2, menu=True,  transient=4800),
}

def durations(n, total):
    """Ease the loop: first/last frame hold a little longer, then rescale so the
    sum matches `total` exactly (otherwise every action plays a few % fast)."""
    base = total / n
    out = []
    for i in range(n):
        if i == 0 or i == n - 1:
            out.append(base * 1.6)
        else:
            out.append(base * 0.85)
    s = sum(out)
    k = total / s if s else 1.0
    vals = [max(1, int(round(v * k))) for v in out]
    # 抹掉取整误差，把差值补到中间帧上
    diff = int(round(total)) - sum(vals)
    if diff:
        i = len(vals) // 2
        vals[i] = max(1, vals[i] + diff)
    return vals

def loop_seam(assets_dir, act, n):
    """末帧→首帧的差异 vs 相邻帧差异中位数。比值大说明循环接缝会"跳"。"""
    def arr(i):
        return np.asarray(Image.open(os.path.join(assets_dir, f"{act}_{i:02d}.png")).convert("RGBA"),
                          dtype=np.float32)
    ims = [arr(i) for i in range(n)]
    adj = [float(np.abs(ims[i] - ims[i + 1]).mean()) for i in range(n - 1)]
    seam = float(np.abs(ims[-1] - ims[0]).mean())
    med = float(np.median(adj)) or 1e-3
    return seam, med, seam / med


ap = argparse.ArgumentParser()
ap.add_argument("char")
ap.add_argument("assets_dir")
ap.add_argument("--name", default="云朵")
ap.add_argument("--display-name", default="", help="托盘/窗口标题用的名字，默认与 --name 相同")
ap.add_argument("--cols", type=int, default=10)
ap.add_argument("--dur-scale", type=float, default=1.0,
                help="整段时长的倍数，>1 表示放慢播放（默认 1.0）")
ap.add_argument("--mirror", default="", help="逗号分隔的动作，生成 -left 镜像变体")
ap.add_argument("--order", default="idle,wave,run,drag,pat,jump,laugh,angry,surprised,cry,shy,sad,bored,sleep,think")
a = ap.parse_args()

for extra in ("drag-right",):
    if extra not in META:
        META[extra] = dict(META["drag"], label="向右拖动")
order = [x for x in a.order.split(",") if x in META]
seen, rows = set(), []
for act in order:
    if act in seen:
        continue
    seen.add(act)
    # 朝向变体（如 drag-right）共用同一组素材，镜像由渲染层完成
    asset_act = act[:-6] if act.endswith("-right") and not glob.glob(os.path.join(a.assets_dir, f"{act}_*.png")) else act
    n = len(glob.glob(os.path.join(a.assets_dir, f"{asset_act}_*.png")))
    m = META[act.split("-")[0]] if act.split("-")[0] in META else META[act]
    durs = durations(n, m["total"] * a.dur_scale)
    seam, adj, ratio = loop_seam(a.assets_dir, asset_act, n)
    # 循环动作里接缝明显（>2.5 倍相邻帧差）的，播放时用 pingpong 往返，接缝天然为 0。
    # 有明确前进方向的奔跑不能倒放，由 META.pingpong=False 显式禁止。
    pingpong = bool(m["loop"] and m.get("pingpong", ratio > 2.5))
    rows.append({
        "id": act, "label": m["label"], "row": len(rows), "frames": n,
        "durations": durs, "loop": m["loop"], "pingpong": pingpong,
        "cycleMs": sum(durs),
        "seamRatio": round(ratio, 2),
        "auto": m["auto"], "autoWeight": m["weight"], "menu": m["menu"],
        "transientMs": int(m["transient"] * a.dur_scale),
        "mirror": bool(a.mirror and act.split("-")[0] in a.mirror.split(",")),
    })

manifest = {
    "name": a.name,
    # main.js 用它做托盘提示与窗口标题；缺了会让 Electron 抛
    # "Error processing argument at index 0, conversion failure from undefined"。
    "displayName": a.display_name or a.name,
    "cell": {"w": 192, "h": 208},
    "columns": a.cols,
    "spritesheetPath": "spritesheet.webp",
    "rows": rows,
}
with open(os.path.join(a.assets_dir, "pet.json"), "w", encoding="utf-8") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)

# tray icon from the first idle frame
first = sorted(glob.glob(os.path.join(a.assets_dir, "idle_*.png")))[0]
im = Image.open(first).convert("RGBA")
bb = im.getbbox()
im = im.crop(bb)
im.thumbnail((64, 64), Image.LANCZOS)
icon = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
icon.alpha_composite(im, ((64 - im.width) // 2, (64 - im.height) // 2))
icon.save(os.path.join(a.assets_dir, "tray.png"))
print(json.dumps([r["id"] for r in rows], ensure_ascii=False), "rows", len(rows))
print("pingpong:", [r["id"] for r in rows if r.get("pingpong")],
      "| seams:", {r["id"]: r["seamRatio"] for r in rows})
