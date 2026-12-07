"""Generate all action clips for one character from its reference image.

Usage: python gen_actions.py <character> [actions...]
Reads refs from D:/dsh/tmp/ref/<character>_ref.png, writes D:/dsh/tmp/vid/<character>/<action>.mp4
"""
import os, sys, json, time, threading, queue
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wan_video as w

ACTIONS = {
    "idle": "角色安静地站着，身体轻微上下起伏呼吸，偶尔眨一下眼睛，双臂自然下垂，头部轻微晃动",
    "wave": "角色抬起右手（圆润没有手指的鳍状小手）左右挥动打招呼三次，然后放下，脸上带着微笑",
    "walk": "角色原地踏步走路，左右脚交替抬起落下，身体跟着上下起伏，双臂前后摆动，位置不移动",
    "jump": "角色原地向上跳两次，起跳时双臂向上举起，落地时身体下压再回弹",
    "sleep": "角色闭上眼睛打瞌睡，头慢慢垂下再抬起，身体轻微前后摇晃，头顶飘出小小的睡觉气泡",
    "laugh": "角色开心地大笑，嘴巴张大，身体前后晃动，双手在胸前开心地拍动",
    "sad": "角色低下头，眼睛半闭含着泪光，眼角流下一滴眼泪，身体轻轻发抖",
    "think": "角色歪着头思考，一只手放在下巴旁边，眼睛往上看，头顶冒出一个问号",
}

REF = {"yunduo": "D:/dsh/tmp/ref/yunduo2-0.png", "pi": "D:/dsh/tmp/ref/pi3-0.png"}

STYLE = ("参考图（第一帧）中的卡通角色站在纯绿色背景前。镜头完全固定，角色的大小、位置、配色和外观完全保持不变，"
         "背景始终是均匀的纯绿色 #00FF00，画面中只有一个角色。动作：{act}。")
TAIL = " 干净的扁平二维卡通动画风格，边缘清晰，无阴影，无水印。"
NOFINGER = " 注意：这只角色的手必须是无手指的圆润鳍状小手，绝对不能出现手指。"


def run(char, action, outdir, results):
    prompt = STYLE.format(act=ACTIONS[action]) + TAIL
    if char == "yunduo":
        prompt += NOFINGER
    out = os.path.join(outdir, action + ".mp4")
    for attempt in range(3):
        try:
            tid = w.submit(prompt, REF[char], duration=4, ratio="1:1", resolution="480P")
            print(f"[{char}/{action}] task {tid} attempt {attempt+1}", flush=True)
            url = w.wait(tid, timeout=900)
            w.download(url, out)
            results[action] = out
            return
        except Exception as e:
            print(f"[{char}/{action}] failed: {e}", flush=True)
            time.sleep(10)
    results[action] = None


def main():
    char = sys.argv[1]
    actions = sys.argv[2:] or list(ACTIONS)
    outdir = f"D:/dsh/tmp/vid/{char}"
    os.makedirs(outdir, exist_ok=True)
    results = {}
    q = queue.Queue()
    for a in actions:
        q.put(a)

    def worker():
        while True:
            try:
                a = q.get_nowait()
            except queue.Empty:
                return
            run(char, a, outdir, results)

    ts = [threading.Thread(target=worker) for _ in range(3)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    print(json.dumps(results, indent=1))


if __name__ == "__main__":
    main()