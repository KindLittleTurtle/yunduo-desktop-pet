"""拿现成的绿幕视频做「重绘加粗描边」（wanx2.1-vace-plus，视频编辑）。

用法：
  python tools/wan_vace.py <action> [--function video_edit] [--prompt "加深描边"] [--res 720P]

流程：本地 mp4 → DashScope OSS 上传 → video-synthesis 提交 → 轮询 → 下载。
记录写在 D:/dsh/tmp/jump/vace_ledger.json，避免重复烧额度。
"""
import argparse
import hashlib
import json
import os
import random
import subprocess
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wan_video as W  # noqa: E402

MODEL = "wanx2.1-vace-plus"
TMP = "D:/dsh/tmp/jump"
VID_DIR = os.path.join(TMP, "vid")
OUT_DIR = os.path.join(TMP, "vace")
LEDGER = os.path.join(TMP, "vace_ledger.json")


def _policy(model=MODEL):
    url = W.BASE + "/api/v1/uploads?action=getPolicy&model=" + model
    req = urllib.request.Request(
        url, headers={"Authorization": "Bearer " + W.KEY, "Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)["data"]


def upload(path, model=MODEL):
    """把本地文件传到 DashScope 临时 OSS，返回 oss:// 地址。"""
    data = _policy(model)
    name = os.path.basename(path)
    stem, ext = os.path.splitext(name)
    stamp = hashlib.md5(f"{path}{time.time()}".encode()).hexdigest()[:8]
    key = f"{data['upload_dir']}/{stem}-{stamp}{ext}"
    fields = [
        ("key", key),
        ("OSSAccessKeyId", data["oss_access_key_id"]),
        ("Signature", data["signature"]),
        ("policy", data["policy"]),
        ("x-oss-object-acl", data.get("x_oss_object_acl", "private")),
        ("x-oss-forbid-overwrite", data.get("x_oss_forbid_overwrite", "true")),
        ("success_action_status", "200"),
    ]
    boundary = "----dsh" + "".join(random.choice("0123456789abcdef") for _ in range(24))
    body = bytearray()
    for k, v in fields:
        body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode()
    body += (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; "
        f"filename=\"{name}\"\r\nContent-Type: video/mp4\r\n\r\n"
    ).encode()
    body += open(path, "rb").read()
    body += f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(
        data["upload_host"],
        data=bytes(body),
        headers={"Content-Type": "multipart/form-data; boundary=" + boundary},
    )
    try:
        with urllib.request.urlopen(req, timeout=600) as resp:
            resp.read()
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"oss upload HTTP {exc.code}: {exc.read()[:400]!r}") from exc
    URL_MODES["oss"] = "oss://" + key
    URL_MODES["https"] = data["upload_host"].rstrip("/") + "/" + key
    return URL_MODES["oss"]


URL_MODES = {}


def url_as(mode):
    """把最近一次上传的地址换成别的 scheme。"""
    value = URL_MODES.get(mode)
    if not value:
        raise RuntimeError("no upload yet")
    return value


def submit(function, video_url, prompt, resolution="720P", mask=None, mask_frame=1):
    inp = {"function": function, "prompt": prompt, "video_url": video_url}
    if mask:
        inp["mask_image_url"] = mask
        inp["mask_frame_id"] = mask_frame
    payload = {
        "model": MODEL,
        "input": inp,
        "parameters": {
            "resolution": resolution,
            "prompt_extend": False,
            "watermark": False,
        },
    }
    return W.api(W.CREATE, payload, async_hdr=True)["output"]["task_id"]


def full_mask(src):
    """整幅白的 mask（VACE 要求必填；全白＝整段重绘）。"""
    from PIL import Image

    ff = r"D:\dsh\桌宠\_promo\tools\video\node_modules\ffmpeg-static\ffmpeg.exe"
    os.makedirs(OUT_DIR, exist_ok=True)
    probe = os.path.join(OUT_DIR, "_probe.png")
    subprocess.run(
        [ff, "-y", "-loglevel", "error", "-i", src, "-frames:v", "1", probe],
        check=True,
    )
    with Image.open(probe) as im:
        size = im.size
    out = os.path.join(OUT_DIR, f"mask-{size[0]}x{size[1]}.png")
    if not os.path.isfile(out):
        Image.new("RGB", size, (255, 255, 255)).save(out)
    return out


def load_ledger():
    if os.path.isfile(LEDGER):
        return json.load(open(LEDGER, encoding="utf-8"))
    return {}


def save_ledger(d):
    os.makedirs(TMP, exist_ok=True)
    json.dump(d, open(LEDGER, "w", encoding="utf-8"), indent=2, ensure_ascii=False)


def to_url(path, mode):
    """把本地文件变成服务端可取的地址：oss:// / https:// / data: URI。"""
    if mode == "data":
        import base64

        if path.lower().endswith(".mp4"):
            ff = r"D:\dsh\桌宠\_promo\tools\video\node_modules\ffmpeg-static\ffmpeg.exe"
            os.makedirs(OUT_DIR, exist_ok=True)
            small = os.path.join(OUT_DIR, "small-" + os.path.basename(path))
            if not os.path.isfile(small) or os.path.getmtime(small) < os.path.getmtime(path):
                subprocess.run(
                    [
                        ff, "-y", "-loglevel", "error", "-i", path,
                        "-c:v", "libx264", "-crf", "30", "-preset", "veryfast",
                        "-pix_fmt", "yuv420p", "-an", small,
                    ],
                    check=True,
                )
            path = small
            mime = "video/mp4"
        else:
            mime = "image/png"
        raw = open(path, "rb").read()
        return mime, "data:%s;base64,%s" % (mime, base64.b64encode(raw).decode())
    upload(path)
    return None, url_as(mode)


def run(actions, function, prompt, resolution, force=False, url_mode="oss"):
    led = load_ledger()
    for act in actions:
        tag = f"{act}@{function}@{prompt}@{url_mode}"
        if not force and led.get(tag, {}).get("done"):
            print(f"[{tag}] already done -> {led[tag]['file']}")
            continue
        src = os.path.join(VID_DIR, f"{act}.mp4")
        if not os.path.isfile(src):
            print(f"[{act}] missing {src}")
            continue
        for attempt in range(2):
            try:
                _, url = to_url(src, url_mode)
                print(f"[{act}] video {url[:80]}... ({len(url)}B)", flush=True)
                _, mask_url = to_url(full_mask(src), url_mode)
                print(f"[{act}] mask  {mask_url[:80]}... ({len(mask_url)}B)", flush=True)
                tid = submit(function, url, prompt, resolution, mask=mask_url)
                led[tag] = {"task": tid, "source": src, "status": "running"}
                save_ledger(led)
                print(f"[{act}] task {tid}", flush=True)
                out_url = W.wait(tid, timeout=2400, interval=10)
                os.makedirs(OUT_DIR, exist_ok=True)
                out = os.path.join(OUT_DIR, f"{act}-{function}-{len(led)}.mp4")
                W.download(out_url, out)
                led[tag].update({"done": True, "file": out, "status": "ok"})
                save_ledger(led)
                print(f"[{act}] ok {out}", flush=True)
                break
            except Exception as exc:  # noqa: BLE001
                led.setdefault(tag, {})["status"] = f"retry{attempt}: {exc}"[:240]
                save_ledger(led)
                print(f"[{act}] {str(exc)[:300]}", flush=True)
                time.sleep(10)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("actions", help="逗号分隔的动作名")
    ap.add_argument("--function", default="video_edit")
    ap.add_argument("--prompt", default="加重描边")
    ap.add_argument("--res", default="720P")
    ap.add_argument("--url-mode", default="oss", choices=["oss", "https", "data"])
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    run([x for x in a.actions.split(",") if x], a.function, a.prompt, a.res, a.force, a.url_mode)


if __name__ == "__main__":
    main()
