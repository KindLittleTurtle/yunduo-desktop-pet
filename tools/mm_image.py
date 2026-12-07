#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""MiniMax image-01 出图（支持 subject_reference 角色一致性）。

python mm_image.py <out.png> "<prompt>" [--ref a.png ...] [--ratio 1:1] [--n 4] [--seed 42]
"""
import base64
import io
import json
import os
import sys
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV = {}
for line in open(os.path.join(ROOT, ".env"), encoding="utf-8"):
    if "=" in line and not line.startswith("#"):
        k, v = line.strip().split("=", 1)
        ENV[k] = v
BASE = ENV.get("MM_BASE", "https://api.minimax.cn").rstrip("/")
KEY = ENV.get("MM_KEY", "")


def data_uri(path, max_side=1400):
    from PIL import Image
    im = Image.open(path)
    if max(im.size) > max_side:
        im = im.copy()
        im.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    im.convert("RGB").save(buf, format="JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def generate(prompt, refs=(), ratio="1:1", n=2, seed=None, model="image-01"):
    body = {
        "model": model,
        "prompt": prompt,
        "aspect_ratio": ratio,
        "response_format": "url",
        "n": n,
        "prompt_optimizer": False,
    }
    if refs:
        body["subject_reference"] = [{"type": "character", "image_url": data_uri(r)} for r in refs]
    if seed is not None:
        body["seed"] = seed
    req = urllib.request.Request(BASE + "/v1/image_generation",
                                 data=json.dumps(body).encode(), method="POST")
    req.add_header("Authorization", "Bearer " + KEY)
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raise SystemExit("HTTP %s: %s" % (e.code, e.read().decode()[:500]))


def download(url, out):
    req = urllib.request.Request(url)
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read()
    with open(out, "wb") as f:
        f.write(data)
    return len(data)


def main():
    out = sys.argv[1]
    prompt = sys.argv[2]
    args = sys.argv[3:]

    def opt(name, default=None):
        return args[args.index(name) + 1] if name in args else default

    refs = []
    while "--ref" in args:
        i = args.index("--ref")
        refs.append(args[i + 1])
        args = args[:i] + args[i + 2:]

    res = generate(prompt, refs, ratio=opt("--ratio", "1:1"), n=int(opt("--n", 2)),
                   seed=int(opt("--seed")) if opt("--seed") else None)
    urls = (res.get("data") or {}).get("image_urls") or []
    print("got", len(urls), "images")
    base, ext = os.path.splitext(out)
    for i, u in enumerate(urls):
        p = f"{base}-{i}{ext}"
        print(p, download(u, p), "bytes")


if __name__ == "__main__":
    main()