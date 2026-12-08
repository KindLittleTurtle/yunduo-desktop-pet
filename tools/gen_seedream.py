"""Generate or edit a character reference with Doubao Seedream.

Usage:
  python gen_seedream.py --identity <image> [--style <image>] [--support <image>]
      --prompt "<prompt>" --out <file> [--size 2K]

Image order is preserved for the prompt: identity, style, optional support.
Reads ARK_BASE, ARK_KEY and ARK_IMAGE_MODEL from the project .env.
"""
import argparse
import base64
import io
import json
import os
import urllib.error
import urllib.request

from PIL import Image


def load_env(path=".env"):
    if not os.path.isfile(path):
        return
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


def image_data_uri(path, max_side=2048):
    image = Image.open(path).convert("RGB")
    image.thumbnail((max_side, max_side), Image.LANCZOS)
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--identity", required=True)
    parser.add_argument("--style")
    parser.add_argument("--support", action="append")
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--size", default="2K")
    args = parser.parse_args()

    load_env()
    base = os.environ.get("ARK_BASE", "https://ark.cn-beijing.volces.com/api/v3").rstrip("/")
    key = os.environ["ARK_KEY"]
    model = os.environ["ARK_IMAGE_MODEL"]
    images = [args.identity, args.style, *(args.support or [])]
    image_payload = [image_data_uri(path) for path in images if path]
    body = {
        "model": model,
        "prompt": args.prompt,
        "image": image_payload,
        "size": args.size,
        "output_format": "png",
        "background": "opaque",
        "response_format": "url",
        "watermark": False,
    }
    request = urllib.request.Request(
        base + "/images/generations",
        data=json.dumps(body).encode(),
        headers={
            "Authorization": "Bearer " + key,
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=600) as response:
            result = json.load(response)
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")
        raise RuntimeError(f"Seedream HTTP {error.code}: {detail[:1500]}") from error

    data = result.get("data") or []
    if not data:
        raise RuntimeError("Seedream returned no image: " + json.dumps(result, ensure_ascii=False)[:1000])
    item = data[0]
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    if item.get("b64_json"):
        payload = base64.b64decode(item["b64_json"])
    elif item.get("url"):
        with urllib.request.urlopen(item["url"], timeout=180) as response:
            payload = response.read()
    else:
        raise RuntimeError("Seedream response has neither b64_json nor url")
    with open(args.out, "wb") as file:
        file.write(payload)
    print("wrote", args.out, len(payload))


if __name__ == "__main__":
    main()
