"""Generate several reference-image candidates and download them all.

Usage: python gen_variants.py <name> <photo> <crop|-> <prompt> [n] [size]
Writes D:/dsh/tmp/ref/<name>-0.png ...
"""
import base64, io, json, os, sys, urllib.request
from PIL import Image

BASE = os.environ["WAN_BASE"].split("/compatible-mode")[0]
KEY = os.environ["WAN_KEY"]
URL = BASE + "/api/v1/services/aigc/multimodal-generation/generation"


def b64(path, crop, max_side=1200):
    im = Image.open(path).convert("RGB")
    if crop:
        w, h = im.size
        im = im.crop((int(crop[0] * w), int(crop[1] * h), int(crop[2] * w), int(crop[3] * h)))
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, "JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()


def main():
    name, photo, crop_s, prompt = sys.argv[1:5]
    n = int(sys.argv[5]) if len(sys.argv) > 5 else 4
    size = sys.argv[6] if len(sys.argv) > 6 else "1024*1024"
    crop = None if crop_s == "-" else [float(x) for x in crop_s.split(",")]
    body = {"model": "qwen-image-2.1-pro",
            "input": {"messages": [{"role": "user", "content": [
                {"image": b64(photo, crop)}, {"text": prompt}]}]},
            "parameters": {"size": size, "n": n}}
    req = urllib.request.Request(URL, data=json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + KEY,
                                          "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=600) as r:
        res = json.load(r)
    os.makedirs("D:/dsh/tmp/ref", exist_ok=True)
    for i, c in enumerate(res["output"]["choices"]):
        u = c["message"]["content"][0]["image"]
        with urllib.request.urlopen(u, timeout=180) as rr:
            data = rr.read()
        out = f"D:/dsh/tmp/ref/{name}-{i}.png"
        open(out, "wb").write(data)
        print("wrote", out, len(data))


if __name__ == "__main__":
    main()