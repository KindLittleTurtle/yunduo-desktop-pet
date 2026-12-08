"""把 wan3 重绘后的 15 个 mp4 统一抽成 24 帧，放到 D:/dsh/tmp/frames_v3/<action>/。

按动作的运动节奏挑窗口：快动作 1 秒 24fps，慢动作 2.4 秒 10fps，睡觉 3.8 秒 6fps（要包含躺下）。
用法：python tools/extract_wan3.py [--only a,b]
"""
import argparse
import os
import shutil
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FFMPEG = os.path.join(ROOT, "_promo", "tools", "video", "node_modules", "ffmpeg-static", "ffmpeg.exe")
SRC = "D:/dsh/tmp/vid4"
DST = "D:/dsh/tmp/frames_v3"

# action -> (start_sec, duration_sec, fps)
WINDOWS = {
    "idle": (0.2, 2.4, 10),
    "wave": (0.4, 2.0, 12),
    # 0.2s 起的窗口前半段尚未起跑；3.0–3.8s 是一段连续、可顺接的原地跑循环。
    "run": (3.0, 0.8, 30),
    "drag": (0.3, 2.4, 10),
    "pat": (0.3, 2.0, 12),
    "jump": (0.3, 1.0, 24),
    "laugh": (0.3, 2.0, 12),
    "angry": (0.3, 2.0, 12),
    "surprised": (0.2, 2.0, 12),
    "cry": (0.3, 2.4, 10),
    "shy": (0.3, 2.4, 10),
    "sad": (0.3, 2.4, 10),
    "bored": (0.2, 2.4, 10),
    "sleep": (0.2, 3.8, 6.3),
    "think": (0.3, 2.4, 10),
}


def pick_frames(mp4, out, start, dur, fps, count=24):
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out, exist_ok=True)
    subprocess.run(
        [FFMPEG, "-hide_banner", "-loglevel", "error", "-ss", f"{start:.2f}", "-t", f"{dur:.2f}",
         "-i", mp4, "-vf", f"fps={fps},scale=480:480", "-y", os.path.join(out, "f%03d.png")],
        check=True,
    )
    files = sorted(f for f in os.listdir(out) if f.endswith(".png"))
    while len(files) < count:                     # 不够就重复最后一帧
        shutil.copy(os.path.join(out, files[-1]), os.path.join(out, f"f{len(files) + 1:03d}.png"))
        files.append(files[-1])
    for f in files[:count]:
        os.rename(os.path.join(out, f), os.path.join(out, "frame-" + f[1:]))
    for f in files[count:]:
        os.remove(os.path.join(out, f))
    return len(os.listdir(out))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    only = {x for x in args.only.split(",") if x}
    for act, (s, d, fps) in WINDOWS.items():
        if only and act not in only:
            continue
        mp4 = os.path.join(SRC, f"{act}.mp4")
        if not os.path.isfile(mp4):
            print(f"skip {act}: no mp4")
            continue
        n = pick_frames(mp4, os.path.join(DST, act), s, d, fps)
        print(f"{act:10s} {n} frames  start={s}s dur={d}s fps={fps}")


if __name__ == "__main__":
    main()
