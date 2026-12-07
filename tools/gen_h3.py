#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""用 MiniMax H3 批量出动作视频。

python gen_h3.py <char> <action[,action...]> [--model MiniMax-H3-Max] [--res 480P] [--dur 5] [--threads 3]

动作表在 ACTIONS 里：prompt 片段 + 参考图 + role。结果落 tmp/vid2/<char>/<action>.mp4。
"""
import json
import os
import sys
import threading
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import h3_video as H

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.dirname(ROOT)  # D:/dsh，素材在 D:/dsh/tmp
REF_FRONT = os.path.join(DATA, "tmp", "ref", "yunduo2-0.png")
REF_SIDE = os.path.join(DATA, "tmp", "ref", "yunduo-side-0.png")
PHOTO_SIDE = os.path.join(DATA, "tmp", "newphotos", "side-crop.jpg")

STYLE = (
    "Flat vector cartoon mascot animation, thick clean outlines, soft cel shading, "
    "same character design as the reference image: a cute chubby pink dolphin plush mascot with a big round head, "
    "long white muzzle, large dark maroon eyes with white highlights, blue star blushes on the cheeks, "
    "a fluffy white cotton ball on top of the head with a tiny red flower and green sprout, "
    "a white puffy tutu skirt, pink shoes with small white stars. "
    "Full body visible, generous empty margin above the head and below the feet, character centered, "
    "camera locked off and completely static, no zoom, no pan, no crop, "
    "SOLID PURE CHROMA GREEN background color #00FF00 covering the entire frame, no gradient, no ground shadow, no props, no text. "
    "IMPORTANT: the character must NEVER have fingers or claws; hands are smooth rounded flipper mittens with no digits at all. "
)

# 每个动作的英文描述（都接在 STYLE 后面）
ACTIONS = {
    "wave": ("Standing still, raising the right arm and waving the flipper hello twice, friendly smile, "
             "the other arm stays down, feet planted, smooth gentle motion.", "front"),
    "drag": ("Being lifted up by the scruff, body hanging in the air, legs dangling loosely, "
             "arms swaying slightly, a little surprised but calm, whole body drifting up and down gently.", "front"),
    "pat": ("Someone is patting the top of the head: eyes squeeze shut in a happy squint, cheeks lift, "
            "head tilts down a little and bobs twice under the pat, body sways shyly.", "front"),
    "angry": ("Angry and pouting: cheeks puffed out, brows pushed down, small steam puffs popping above the head, "
              "fists on hips, body shaking with tiny stomps.", "front"),
    "surprised": ("Surprised: eyes wide open, mouth in a small o shape, body leaning back a little, "
                  "arms flinching up, then relaxing.", "front"),
    "cry": ("Crying: big tears rolling down both cheeks, shoulders shaking, mouth trembling, "
            "flippers rubbing the eyes.", "front"),
    "shy": ("Shy and blushing: both flippers covering the cheeks, head lowered, eyes glancing down, "
            "tiny shy sway left and right.", "front"),
    "bored": ("Bored: head resting on one flipper, eyes half closed, a slow sigh, body slumping slightly, "
              "then straightening again.", "front"),
    "run-right": ("Side view facing the right of the frame: jogging on the spot with small quick steps, "
                  "body leaning forward a little, arms swinging, skirt bouncing, full body always inside the frame "
                  "with the head never cropped.", "side"),
    "turn-side": ("Standing in place, slowly turning the body to show a 3/4 side view, then holding still, "
                  "arms at the sides, no footwork.", "side"),
}

REFS = {"front": REF_FRONT, "side": REF_SIDE}


def wait_task(task_id, timeout=900, interval=6):
    t0 = time.time()
    while time.time() - t0 < timeout:
        tpl, status, body = H.query(task_id)
        task = (body or {}).get("task") or {}
        st = task.get("status")
        if st in ("succeeded", "success", "completed"):
            return task
        if st in ("failed", "error", "cancelled"):
            raise RuntimeError("task failed: " + json.dumps(body, ensure_ascii=False)[:400])
        time.sleep(interval)
    raise TimeoutError("timeout " + task_id)


def download(url, out):
    os.makedirs(os.path.dirname(out), exist_ok=True)
    req = urllib.request.Request(url)
    with urllib.request.urlopen(req, timeout=180) as r:
        data = r.read()
    with open(out, "wb") as f:
        f.write(data)
    return len(data)


def run_one(char, action, model, res, dur, lock, results):
    prompt = STYLE + ACTIONS[action][0]
    ref = REFS[ACTIONS[action][1]]
    try:
        status, body = H.submit(prompt, [(ref, "first_frame")], duration=dur,
                                resolution=res, ratio="1:1", model=model)
        tid = (body or {}).get("task_id")
        if not tid:
            raise RuntimeError("submit failed: " + json.dumps(body, ensure_ascii=False)[:400])
        print(f"[{action}] submitted {tid}", flush=True)
        task = wait_task(tid)
        url = ((task.get("content") or {}).get("url")
               or (task.get("content") or {}).get("video_url"))
        out = os.path.join(DATA, "tmp", "vid2", char, action + ".mp4")
        size = download(url, out)
        with lock:
            results[action] = ("ok", out, size, tid)
        print(f"[{action}] done {size} bytes -> {out}", flush=True)
    except Exception as e:
        with lock:
            results[action] = ("fail", str(e), 0, None)
        print(f"[{action}] FAILED {e}", flush=True)


def main():
    char = sys.argv[1]
    actions = sys.argv[2].split(",")
    rest = sys.argv[3:]

    def opt(name, default):
        return rest[rest.index(name) + 1] if name in rest else default

    model = opt("--model", H.MODEL)
    res = opt("--res", "480P")
    dur = int(opt("--dur", 5))
    threads = int(opt("--threads", 3))

    lock = threading.Lock()
    results = {}
    queue = list(actions)
    workers = []

    def worker():
        while True:
            with lock:
                if not queue:
                    return
                action = queue.pop(0)
            run_one(char, action, model, res, dur, lock, results)

    for _ in range(min(threads, len(actions))):
        t = threading.Thread(target=worker, daemon=True)
        t.start()
        workers.append(t)
    for t in workers:
        t.join()

    print("\n== summary")
    for k, v in results.items():
        print(k, v[0], v[1])


if __name__ == "__main__":
    main()