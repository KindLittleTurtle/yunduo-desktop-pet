"""用 wan3.0-video-prime 重绘「云朵」的全部动作。

预算：15 个动作 + 1 次定妆图清理 = 16 次调用（用户授权 m03818）。
用法：
  python tools/gen_wan3_rewrite.py cleanup          # 第 1 次：去掉胸口红吊带，产出干净定妆图
  python tools/gen_wan3_rewrite.py actions [--only a,b] [--workers 3]
  python tools/gen_wan3_rewrite.py status
记录写在 D:/dsh/tmp/wan3_ledger.json，避免重复提交烧额度。
"""
import json
import os
import sys
import time
import threading

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wan_video as W  # noqa: E402

W.MODEL = "wan3.0-video-prime"

TMP = "D:/dsh/tmp"
LEDGER = os.path.join(TMP, "wan3_ledger.json")
REF_RAW = "D:/dsh/tmp/ref/yunduo2-0.png"
REF_CLEAN = "D:/dsh/tmp/ref/yunduo3-0.png"
OUT_DIR = os.path.join(TMP, "vid4")

STYLE = (
    'ARMS RULE (very important): the character has NO hands and NO fingers. Each arm is a simple tapered pink sleeve that ends in a smooth rounded tip; a small white five-petal flower patch sits on the sleeve near the tip. Absolutely no thumb, no finger split, no knuckle, no crease line, no palm shape, no mitten with a thumb. The arm outline is one clean convex curve from shoulder to tip.\n' +
    "Flat 2D vector cartoon illustration of the same pink dolphin mascot in the reference image, "
    "children's sticker style, thick clean outlines, flat pastel colors, soft cel shading, no photo texture. "
    "Keep the design EXACTLY the same as the reference: big round pink head, long white muzzle with the mouth drawn as one thin line, "
    "dark red glossy eyes with blue star freckles, pink star blush, white cotton-ball tuft on the head with a red flower and green leaf, "
    "white layered tutu skirt with a red shell brooch, pink shoes with small stars. "
    "IMPORTANT: there are NO red straps, NO lanyard, NO name badge on the chest - the white apron is plain. "
    "NO separate hand shape at all: the sleeve just tapers to a rounded tip. "
    "SOLID PURE CHROMA GREEN background #00FF00 everywhere, no gradient, no shadow, no text, no other characters. "
    "Full body head to shoes, centred, with empty green margin all around, camera completely STATIC and locked, no zoom, no pan."
)
STYLE = STYLE + (
    "MOUTH RULE (critical): the ONLY mouth is the thin line where the pink cheek meets the white muzzle. "
    "Never draw a second mouth, lip, frown line, hole or open mouth inside the white area or on the pink area; "
    "if the expression needs a mouth, only that boundary line may curve slightly. "
    "HANDS RULE (critical): hands are smooth rounded mitten flippers with NO fingers, NO thumb, NO knuckles, "
    "NO separations or creases on the hand. "
)

ACTIONS = {
    "idle": "standing idle and breathing gently, subtle up and down bob, tiny head tilt, blinking occasionally",
    "wave": "waving hello with one hand raised beside the head, cheerful, body swaying slightly",
    "run": "running in place on the spot, quick alternating leg steps, arms swinging, tutu bouncing, must NOT travel across the frame",
    "drag": "being lifted up by the scruff and dangling in the air, arms and legs hanging loosely, slightly swinging",
    "pat": "reacting to an invisible head pat, eyes closing happily, head tilting, shoulders relaxing, nobody else in frame",
    "jump": "jumping up in the air, both feet leaving the ground, arms spread, landing softly, stays inside the frame",
    "laugh": "laughing with the mouth open in a happy wide smile, eyes squeezed shut, shoulders bouncing",
    "angry": "angry pouting, frowning, fists clenched at the sides, cheeks puffed, body leaning forward",
    "surprised": "surprised gasp, eyes wide open, eyebrows raised, mouth opening into a small round shape, body jolting back slightly",
    "burst": "crying hard and heartbroken, big glossy tears streaming down both cheeks, mouth trembling, shoulders shaking, hands held up near the chest",
    "cry": "crying, eyes squeezed shut with tears, hands rubbing the eyes, shoulders shaking",
    "shy": "shy, both hands covering the cheeks, blushing, looking down, swaying softly",
    "sad": "sad and drooping, head hanging low, shoulders down, sighing",
    "bored": "bored, eyelids drooping to HALF CLOSED with pupils still visible as a slit, head lowering, slow shrug, never fully closing the eyes",
    "sleep": "sleeping standing up, eyes fully closed, head nodding slowly, gentle breathing",
    "think": "thinking, one hand on the chin, looking up to the side, occasional small nod",
}


def load_ledger():
    if os.path.isfile(LEDGER):
        return json.load(open(LEDGER, encoding="utf-8"))
    return {}


def save_ledger(d):
    os.makedirs(TMP, exist_ok=True)
    json.dump(d, open(LEDGER, "w", encoding="utf-8"), indent=2, ensure_ascii=False)


def cleanup():
    led = load_ledger()
    if "cleanup" in led and led["cleanup"].get("done"):
        print("cleanup already done ->", led["cleanup"]["file"])
        return
    prompt = (
        "Clean up this reference illustration without changing the character: keep the pose, colours, shading and every "
        "design element IDENTICAL, but ERASE the two thin red diagonal straps on the chest and the small name badge they hold, "
        "leaving a plain clean white apron there. Do not add anything else. " + STYLE
    )
    tid = W.submit(prompt, REF_RAW, duration=5, ratio="1:1", resolution="480P")
    led["cleanup"] = {"task": tid, "started": time.time()}
    save_ledger(led)
    print("cleanup task", tid, flush=True)
    url = W.wait(tid, timeout=1500, interval=10)
    out = os.path.join(TMP, "vid4", "cleanup.mp4")
    W.download(url, out)
    led["cleanup"].update({"done": True, "file": out})
    save_ledger(led)


def run_actions(only=None, workers=3, force=False, extra=""):
    led = load_ledger()
    todo = [a for a in ACTIONS if (not only or a in only) and (force or not led.get(a, {}).get("done"))]
    if not todo:
        print("nothing to do")
        return
    lock = threading.Lock()

    def work(act):
        for attempt in range(3):
            try:
                tid = W.submit(STYLE + " " + ACTIONS[act] + " " + extra, REF_CLEAN, duration=5, ratio="1:1", resolution="480P")
                with lock:
                    led.setdefault(act, {})["task"] = tid
                    led[act]["status"] = "running"
                    save_ledger(led)
                print(f"[{act}] task {tid}", flush=True)
                url = W.wait(tid, timeout=1800, interval=10)
                out = os.path.join(OUT_DIR, f"{act}.mp4")
                W.download(url, out)
                with lock:
                    led[act].update({"done": True, "file": out, "status": "ok"})
                    save_ledger(led)
                print(f"[{act}] ok", flush=True)
                return
            except Exception as exc:  # noqa: BLE001
                with lock:
                    led.setdefault(act, {})["status"] = f"retry{attempt}: {exc}"[:200]
                    save_ledger(led)
                print(f"[{act}] {exc}"[:300], flush=True)
                time.sleep(20)

    threads = []
    for act in todo:
        t = threading.Thread(target=work, args=(act,), daemon=True)
        t.start()
        threads.append(t)
        while sum(1 for x in threads if x.is_alive()) >= workers:
            time.sleep(2)
    for t in threads:
        t.join()


def status():
    led = load_ledger()
    for k, v in led.items():
        print(f"{k:10s} {v.get('status', ''):30s} done={v.get('done')}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd == "cleanup":
        cleanup()
    elif cmd == "actions":
        only = None
        for a in sys.argv[2:]:
            if a.startswith("--only="):
                only = set(a.split("=", 1)[1].split(","))
        run_actions(only)
    else:
        status()
