"""Generate a character reference from identity and style images.

Usage:
  python gen_multi_ref.py --identity <photo> --style <image> --crop l,t,r,b
      --prompt "<prompt>" --out-prefix D:/path/name [--n 1] [--size 1024*1024]

The first image controls the character identity and outfit. The second image
controls the flat illustration style only; its subject must not be copied.
"""
import argparse
import base64
import io
import json
import os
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


def data_uri(path, crop=None, max_side=1400):
    image = Image.open(path).convert("RGB")
    if crop:
        width, height = image.size
        image = image.crop((
            int(crop[0] * width),
            int(crop[1] * height),
            int(crop[2] * width),
            int(crop[3] * height),
        ))
    image.thumbnail((max_side, max_side), Image.LANCZOS)
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=94)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--identity", required=True)
    parser.add_argument("--style", required=True)
    parser.add_argument("--support")
    parser.add_argument("--crop", default="")
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--out-prefix", required=True)
    parser.add_argument("--n", type=int, default=1)
    parser.add_argument("--size", default="1024*1024")
    parser.add_argument("--model", default="qwen-image-2.1-pro")
    parser.add_argument("--negative-prompt", default="")
    parser.add_argument("--seed", type=int)
    args = parser.parse_args()

    load_env()
    base = os.environ["WAN_BASE"].split("/compatible-mode")[0]
    key = os.environ["WAN_KEY"]
    url = base + "/api/v1/services/aigc/multimodal-generation/generation"
    crop = [float(value) for value in args.crop.split(",")] if args.crop else None
    content = [
        {"image": data_uri(args.identity, crop)},
        {"image": data_uri(args.style)},
    ]
    if args.support:
        content.append({"image": data_uri(args.support)})
    content.append({"text": args.prompt})
    parameters = {"size": args.size, "n": args.n, "prompt_extend": False}
    if args.negative_prompt:
        parameters["negative_prompt"] = args.negative_prompt
    if args.seed is not None:
        parameters["seed"] = args.seed
    body = {
        "model": args.model,
        "input": {
            "messages": [{
                "role": "user",
                "content": content,
            }]
        },
        "parameters": parameters,
    }
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=600) as response:
        result = json.load(response)
    os.makedirs(os.path.dirname(args.out_prefix), exist_ok=True)
    for index, choice in enumerate(result["output"]["choices"]):
        image_url = choice["message"]["content"][0]["image"]
        with urllib.request.urlopen(image_url, timeout=180) as response:
            data = response.read()
        output = f"{args.out_prefix}-{index}.png"
        with open(output, "wb") as file:
            file.write(data)
        print("wrote", output, len(data))


if __name__ == "__main__":
    main()
