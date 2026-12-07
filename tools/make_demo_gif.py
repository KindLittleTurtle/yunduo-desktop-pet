"""把 pet.json 里指定的动作拼成一张预览 GIF（2 倍放大，帧时长取自清单）。

用法：
  python make_demo_gif.py <petDir> <out.gif> [actions] [scale]
  例：python make_demo_gif.py pets/yunduo demo/yunduo_demo.gif idle,wave,laugh,think,sleep 2
"""
import json, os, sys
from PIL import Image

pet_dir = sys.argv[1]
out_gif = sys.argv[2]
want = (sys.argv[3] if len(sys.argv) > 3 else "").strip()
scale = float(sys.argv[4]) if len(sys.argv) > 4 else 2.0
out_dir = os.path.dirname(os.path.abspath(out_gif))
os.makedirs(out_dir, exist_ok=True)

man = json.load(open(os.path.join(pet_dir, "assets", "pet.json"), encoding="utf-8"))
cw, ch = man["cell"]["w"], man["cell"]["h"]
cols = man["columns"]
sheet = Image.open(os.path.join(pet_dir, "assets", man["spritesheetPath"])).convert("RGBA")
rows = {r["id"]: r for r in man["rows"]}
order = [a.strip() for a in want.split(",") if a.strip()] or [r["id"] for r in man["rows"]]

frames, durations = [], []
for action in order:
    r = rows.get(action)
    if not r:
        print("skip missing action:", action)
        continue
    for i in range(r["frames"]):
        cell = sheet.crop((i * cw, r["row"] * ch, i * cw + cw, r["row"] * ch + ch))
        frames.append(cell)
        d = r["durations"][min(i, len(r["durations"]) - 1)]
        durations.append(max(40, int(d)))

if not frames:
    raise SystemExit("no frames")

# 1.5 倍以上统一放大，GIF 太糊
if scale != 1:
    frames = [f.resize((int(cw * scale), int(ch * scale)), Image.LANCZOS) for f in frames]

# 铺一层浅色底（GIF 只有 1 位透明，透明边缘会发黑）
bg = (232, 240, 250, 255)
flat = []
for f in frames:
    canvas = Image.new("RGBA", f.size, bg)
    canvas.alpha_composite(f)
    flat.append(canvas.convert("RGB").quantize(colors=200, method=Image.MEDIANCUT, dither=Image.NONE))

flat[0].save(out_gif, save_all=True, append_images=flat[1:], duration=durations, loop=0, optimize=False)
print("wrote", out_gif, len(flat), "frames", flat[0].size, "total", sum(durations), "ms")