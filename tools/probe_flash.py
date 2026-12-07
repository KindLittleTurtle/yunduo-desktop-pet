import os, sys, json, time
sys.path.insert(0, os.path.dirname(__file__))
import wan_video as wv

MODEL = "wan2.2-i2v-flash"
img = r"D:/dsh/tmp/ref/yunduo2-0.png"
prompt = "cute chibi pink dolphin mascot girl gently waving her right rounded flipper-hand, body stays facing camera, feet planted, soft squash and stretch, pure green screen background, no camera movement"
uri = wv.data_uri(img, 768)

def try_body(key):
    payload = {"model": MODEL, "input": {"prompt": prompt}, "parameters": {"resolution": "480P", "prompt_extend": False, "watermark": False}}
    if key == "img_url":
        payload["input"]["img_url"] = uri
    else:
        payload["input"]["media"] = [{"type": "first_frame", "url": uri}]
    try:
        r = wv.api(wv.CREATE, payload, async_hdr=True)
        print(key, "OK", json.dumps(r)[:300])
        return r["output"]["task_id"]
    except Exception as e:
        print(key, "FAIL", str(e)[:400])
        return None

tid = try_body("img_url") or try_body("media")
if tid:
    try:
        url = wv.wait(tid, timeout=420, interval=8)
        print("URL", url)
        wv.download(url, r"D:/dsh/tmp/vid/flash_wave.mp4")
    except Exception as e:
        print("WAIT FAIL", e)
