"""Submit + poll a Wan 3.0 video task and save the mp4.

Usage:
  python wan_video.py --prompt "<text>" [--image ref.png] [--duration 4]
                     [--ratio 1:1] [--resolution 480P] --out out.mp4

Reads WAN_BASE / WAN_KEY / WAN_MODEL from the environment (.env).
"""
import argparse, base64, json, os, sys, time, urllib.request

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_env(path=None):
    """把 <项目>/.env 读进环境变量（已存在的变量不覆盖）。"""
    path = path or os.path.join(_ROOT, ".env")
    env = {}
    if os.path.isfile(path):
        for line in open(path, encoding="utf-8"):
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    for k, v in env.items():
        os.environ.setdefault(k, v)
    return env


_ENV = load_env()
BASE = _ENV["WAN_BASE"].split("/compatible-mode")[0]
KEY = _ENV["WAN_KEY"]
MODEL = _ENV.get("WAN_MODEL", "wan3.0-video-prime")
CREATE = BASE + "/api/v1/services/aigc/video-generation/video-synthesis"
TASK = BASE + "/api/v1/tasks/"


def data_uri(path, max_side=768):
    from PIL import Image
    import io
    im = Image.open(path).convert("RGB")
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=93)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def api(url, body=None, async_hdr=False):
    headers = {"Authorization": "Bearer " + KEY, "Content-Type": "application/json"}
    if async_hdr:
        headers["X-DashScope-Async"] = "enable"
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode() if body else None,
        headers=headers,
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}: {e.read()[:600]!r}")


def submit(prompt, image=None, duration=4, ratio="1:1", resolution="480P", seed=None,
           task_type=None):
    payload = {"model": MODEL, "input": {"prompt": prompt}}
    if image:
        if isinstance(image, str):
            media = [("first_frame", image)]
        else:
            media = list(image)
        if not media:
            raise ValueError("image list is empty")
        payload["input"]["media"] = [
            {"type": media_type, "url": data_uri(path)}
            for media_type, path in media
        ]
    params = {
        "resolution": resolution,
        "ratio": ratio,
        "duration": duration,
        "audio": False,
        "prompt_extend": False,
        "watermark": False,
    }
    if task_type:
        params["reference_task_type"] = task_type
    if seed is not None:
        params["seed"] = seed
    payload["parameters"] = params
    return api(CREATE, payload, async_hdr=True)["output"]["task_id"]


def wait(task_id, timeout=900, interval=10):
    t0 = time.time()
    while time.time() - t0 < timeout:
        o = api(TASK + task_id)["output"]
        st = o["task_status"]
        if st == "SUCCEEDED":
            return o["video_url"]
        if st in ("FAILED", "UNKNOWN", "CANCELED"):
            raise RuntimeError(f"task {task_id} {st}: {o}")
        time.sleep(interval)
    raise TimeoutError(task_id)


def download(url, out):
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    with urllib.request.urlopen(url, timeout=300) as r:
        open(out, "wb").write(r.read())
    print("wrote", out, os.path.getsize(out))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--image")
    ap.add_argument("--duration", type=int, default=4)
    ap.add_argument("--ratio", default="1:1")
    ap.add_argument("--resolution", default="480P")
    ap.add_argument("--seed", type=int)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    tid = submit(a.prompt, a.image, a.duration, a.ratio, a.resolution, a.seed)
    print("task", tid, flush=True)
    download(wait(tid), a.out)


if __name__ == "__main__":
    main()
