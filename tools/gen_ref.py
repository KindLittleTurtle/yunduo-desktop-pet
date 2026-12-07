"""Generate clean character-reference images from the mascot photos.

Uses the Bailian DashScope multimodal-generation endpoint (qwen-image-2.1-pro)
with the photo as an edit input, asking for a full-body front view on pure white.

Usage: python gen_ref.py <name> <photo> <crop l,t,r,b fractions> "<prompt>"
"""
import base64, io, json, os, sys, urllib.request

BASE = os.environ["WAN_BASE"].split("/compatible-mode")[0]
KEY = os.environ["WAN_KEY"]
URL = BASE + "/api/v1/services/aigc/multimodal-generation/generation"

from PIL import Image


def b64_image(path, crop=None, max_side=1400):
    im = Image.open(path).convert("RGB")
    if crop:
        w, h = im.size
        im = im.crop((int(crop[0] * w), int(crop[1] * h), int(crop[2] * w), int(crop[3] * h)))
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode(), im.size


def main():
    name, photo = sys.argv[1], sys.argv[2]
    crop = [float(x) for x in sys.argv[3].split(",")] if sys.argv[3] != "-" else None
    prompt = sys.argv[4]
    out = sys.argv[5] if len(sys.argv) > 5 else f"D:/dsh/tmp/ref/{name}.png"
    os.makedirs(os.path.dirname(out), exist_ok=True)
    data, size = b64_image(photo, crop)
    body = {
        "model": "qwen-image-2.1-pro",
        "input": {
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"image": data},
                        {"text": prompt},
                    ],
                }
            ]
        },
        "parameters": {"size": "1024*1024", "n": 1},
    }
    req = urllib.request.Request(
        URL,
        data=json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        res = json.load(r)
    url = res["output"]["choices"][0]["message"]["content"][0]["image"]
    with urllib.request.urlopen(url, timeout=120) as r:
        img = r.read()
    open(out, "wb").write(img)
    print("wrote", out, len(img), "bytes; input crop size", size)


if __name__ == "__main__":
    main()