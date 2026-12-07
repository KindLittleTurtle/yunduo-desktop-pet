#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""MiniMax H3 视频生成客户端（V2 接口，异步）。

用法：
  python h3_video.py submit  <promptfile-or-text> [--image a.png] [--role first_frame|last_frame|reference_image]
                              [--duration 6] [--resolution 768P] [--ratio 1:1] [--model MiniMax-H3-Max]
  python h3_video.py query   <task_id>
  python h3_video.py run     <promptfile> --image a.png --out out.mp4 [...]
  python h3_video.py probe              # 探测查询接口路径

图片一律走 base64 data URI（请求体 ≤ 64MB），避免依赖公网 URL。
"""
import base64
import json
import os
import sys
import time
import urllib.request
import urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_env(path=None):
    path = path or os.path.join(ROOT, ".env")
    env = {}
    if os.path.isfile(path):
        for line in open(path, encoding="utf-8"):
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    for k in list(env):
        os.environ.setdefault(k, env[k])
    return env


ENV = load_env()
BASE = ENV.get("MM_BASE", "https://api.minimax.cn").rstrip("/")
KEY = ENV.get("MM_KEY", "")
MODEL = ENV.get("MM_MODEL", "MiniMax-H3-Max")


def api(method, path, body=None, timeout=120):
    url = BASE + path
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", "Bearer " + KEY)
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode("utf-8", "replace")
            return r.status, (json.loads(raw) if raw.strip().startswith(("{", "[")) else raw)
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw


def data_uri(path):
    ext = os.path.splitext(path)[1].lower().lstrip(".")
    mime = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp"}.get(ext, "image/jpeg")
    with open(path, "rb") as f:
        return "data:%s;base64,%s" % (mime, base64.b64encode(f.read()).decode())


def submit(prompt, images=None, duration=6, resolution="768P", ratio="1:1", model=None,
           generate_audio=False, callback=None):
    """images: [(path, role)]，role 取 first_frame / last_frame / reference_image。"""
    content = [{"type": "text", "text": prompt}]
    for path, role in (images or []):
        item = {"type": "image_url", "image_url": {"url": data_uri(path)}}
        if role:
            item["role"] = role
        content.append(item)
    body = {
        "model": model or MODEL,
        "content": content,
        "resolution": resolution,
        "duration": int(duration),
        "ratio": ratio,
        "generate_audio": bool(generate_audio),
    }
    if callback:
        body["callback_url"] = callback
    return api("POST", "/v2/video_generation", body, timeout=180)


QUERY_CANDIDATES = [
    "/v2/video_generation/%s",
    "/v2/query/video_generation/%s",
    "/v1/query/video_generation?task_id=%s",
    "/v2/video_generation?task_id=%s",
]


def query(task_id):
    last = None
    for tpl in QUERY_CANDIDATES:
        status, body = api("GET", tpl % task_id, timeout=60)
        if status == 200 and isinstance(body, dict):
            return tpl, status, body
        last = (tpl, status, body)
    return last


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return
    cmd = sys.argv[1]
    args = sys.argv[2:]

    def opt(name, default=None):
        if name in args:
            i = args.index(name)
            return args[i + 1]
        return default

    if cmd == "probe":
        print("BASE", BASE, "MODEL", MODEL, "KEY", (KEY[:10] + "...") if KEY else "(missing)")
        status, body = submit("一只粉色的小海豚玩偶在纯色背景上轻轻呼吸", duration=5, resolution="480P", ratio="1:1")
        print("submit", status, json.dumps(body, ensure_ascii=False)[:600])
        tid = None
        if isinstance(body, dict):
            tid = (body.get("task_id") or (body.get("task") or {}).get("id")
                   or (body.get("data") or {}).get("task_id"))
        print("task_id", tid)
        if tid:
            time.sleep(3)
            tpl, s, b = query(tid)
            print("query via", tpl, s, json.dumps(b, ensure_ascii=False)[:600])
        return

    if cmd == "submit":
        prompt = args[0]
        path = opt("--prompt-file")
        if path:
            prompt = open(path, encoding="utf-8").read()
        images = []
        img = opt("--image")
        if img:
            images.append((img, opt("--role", "first_frame")))
        status, body = submit(prompt, images,
                              duration=int(opt("--duration", 6)),
                              resolution=opt("--resolution", "768P"),
                              ratio=opt("--ratio", "1:1"),
                              model=opt("--model"))
        print(status, json.dumps(body, ensure_ascii=False))
        return

    if cmd == "query":
        tpl, s, b = query(args[0])
        print(tpl, s, json.dumps(b, ensure_ascii=False))
        return


if __name__ == "__main__":
    main()