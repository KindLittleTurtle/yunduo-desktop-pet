"""用 wan3.0-video-prime 生成「跳跳公主」的桌宠动作（与云朵同一套管线与硬约束）。

用法：
  python tools/gen_jump.py actions --only idle,wave,run [--force] [--workers 3]
  python tools/gen_jump.py status
记录：<JUMP_WORK_ROOT>/ledger.json；视频：<JUMP_WORK_ROOT>/vid/<action>.mp4
定妆图：front=D:/dsh/tmp/ref/jump/jump_front_v5.png，side=D:/dsh/tmp/ref/jump/sd_side_final.png

ARMS EXTRA: each paw is ONE smooth rounded blob with NO interior crease, no notch, no split lobe and no thumb line. If a paw would need a crease to read as a hand, drop the crease entirely; a plain rounded blob is correct.
"""
import json
import os
import sys
import threading
import time
import hashlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wan_video as W  # noqa: E402

import os as _os
W.MODEL = _os.environ.get("JUMP_MODEL", "happywan")
VIDEO_RESOLUTION = _os.environ.get("JUMP_RESOLUTION", "720P")

TMP = os.path.abspath(os.environ.get("JUMP_WORK_ROOT", "D:/dsh/tmp/jump"))
LEDGER = os.path.join(TMP, "ledger.json")
OUT_DIR = os.path.join(TMP, "vid")
REF_FRONT = "D:/dsh/tmp/jump/ref_front_1x1.png"
REF_SIDE = "D:/dsh/tmp/jump/ref_side_1x1.png"

STYLE = (
    "ARMS RULE (critical, overrides everything): this mascot has NO fingers, NO thumb, NO knuckles, NO cuff split. "
    "Each arm is a short white sleeve whose rounded end IS the paw: one single continuous outline, one smooth convex curve, "
    "exactly like a mitten with no thumb and no line across the paw. NEVER draw a notch, a two-lobed hand, a heart-shaped dent, "
    "a thumb sticking out or any line inside the paw. If unsure, hide the paw behind the apron or let the sleeve simply taper.\n"
    "FRAMING RULE (critical): the character occupies about 60% of the frame height and is perfectly centred, "
    "with generous empty green margin on ALL four sides; the top crest tufts, the hands and the shoes are NEVER cut by the frame edge; "
    "the whole body including headwear must be fully inside the picture.\n"
    "Flat 2D vector cartoon illustration of the same white chick mascot from the reference image, children's sticker style, "
    "fine clean warm-grey outlines of even visual weight, flat matte pastel colours, soft cel shading, NO glossy highlight, no photo texture. "
    "Keep the design EXACTLY the same as the reference: one big smooth egg-shaped white head with a wide flat jaw "
    "(no bumps, no ears, no dents on the sides), two big round dark-blue eyes with light-blue rim and two white highlights and NO eyelashes, "
    "a small white rounded muzzle with ONE thin mouth line at its lower edge, "
    "pink and mint-cream crest tufts on top with tiny flowers and a green sprout, "
    "white lace headpiece with a pearl chain across the forehead, "
    "light-blue and white vertically striped apron with pink ruffles, cyan half-round bib with tiny 'MaiBoMei' lettering, pink bow at the neck, "
    "translucent pale-blue tulle skirt behind, white legs with white round-toed shoes. "
    "The character is ALWAYS facing the camera (front or three-quarter front view); it NEVER turns its back to the camera. "
    "MOUTH RULE: the mouth must ALWAYS be closed — only a single thin line on the muzzle; NEVER an open mouth, never an orange or red mouth interior, never a smile hole; only one thin mouth line is allowed; never draw a second mouth, open mouth, teeth, lip or hole. "
    "SOLID PURE CHROMA GREEN background #00FF00 everywhere, no gradient, no shadow, no floor, no text except the tiny bib letters, no other characters. "
    "Camera completely STATIC and locked, no zoom, no pan. "
    "ARMS RULE: every arm is a short white sleeve; the sleeve ends in ONE plain rounded white mitten paw, exactly like reference image 1. Each paw is a single smooth blob with ONLY its outer outline: NO thumb, NO thumb line, NO finger lines, NO crease, NO notch, NO split lobe, NO interior detail of any kind; if a crease would be needed, delete the crease and keep the plain blob. "
    "if a crease would be needed to read it as a hand, remove the crease and keep the plain blob. "
    "BODY FACING RULE: the torso and the head keep facing the camera the whole time; no torso twist, no shoulder turn, no head turn away, only a very small natural sway. "
    "GROUNDING RULE: for walking and running actions at least one foot is always touching the ground and the character never floats; EXCEPTION — in the JUMP action both feet must clearly leave the ground with real airtime, and the body must visibly rise in the frame."
)

# 轮廓问题必须由视频模型重新画对，不能再靠逐帧二值掩膜修补。
STABILITY_RULE = (
    "TEMPORAL EDGE STABILITY (critical): every frame must show the same clean, solid vector mascot with one "
    "continuous, smooth, fine warm-grey outline. The silhouette must NOT jitter, shimmer, boil, crawl, flicker, "
    "warp or change shape at random between frames. NO double outline, NO ghosting, NO translucent afterimage, "
    "NO motion-blur trail, NO residual limb, NO smeared edge and NO semi-transparent duplicate shape. "
    "Keep the outline evenly thin and anti-aliased; never make it thick, rough, broken or black. "
    "Both shoe soles must remain smooth, convex, closed rounded shapes with a complete uninterrupted outline in "
    "every frame. NEVER add a narrow downward spike, tab, bump, hook, blob or extra tip under either shoe. "
    "The tulle, hair tufts, flowers, pearl chain and paws must stay connected and clean; no isolated dark pixels, "
    "black dots, speckles, holes or frayed edges anywhere on the contour. "
    "Use stable cel shading and stable facial details; do not redraw or morph the clothing and face from frame to frame. "
    "Clean pure chroma green remains visible around the entire silhouette for reliable keying."
)

MULTI_REF_RULE = (
    "MULTI-VIEW PROPORTION RULE: when two reference images are supplied, image 1 is the canonical identity "
    "and the absolute master for head size, head-to-body ratio, leg length, face design and colour. Image 2 is "
    "ONLY a three-quarter/side silhouette reference for the requested movement. Do not copy image 2's smaller "
    "head, narrower face, longer body or longer legs. Keep the large head, short body and short legs exactly "
    "consistent with image 1 in every frame. Use image 2 only to make the direction and footwork readable."
)

SIDE_VISUAL_ACTIONS = {"run", "tiptoe", "sidestep", "fanservice", "spin"}

ACTIONS = {
    "idle": ("standing idle and breathing gently, subtle up and down bob, tiny head tilt, blinking occasionally", REF_FRONT),
    "wave": ("waving hello with one paw raised beside the head, cheerful, body swaying slightly", REF_FRONT),
    "run": (
        "a clearly readable FAST LITTLE-TROT in place, animated as four crisp alternating beats. Beat 1: the left "
        "shoe visibly lifts about 12 percent of body height while the right shoe stays planted; beat 2: the left "
        "shoe returns and the right shoe visibly lifts the same amount; repeat the alternating steps in a quick "
        "steady rhythm from 0.4 seconds to 4.5 seconds. The knees and shoes must visibly separate on every lifted "
        "beat, with a small forward lean and a very small shoulder counter-sway. The body stays at almost the same "
        "height, one foot is ALWAYS planted, and the character never travels across the frame. It must read as "
        "running footsteps at normal desktop-pet size, not as standing, breathing, swaying, hopping, jumping, "
        "skipping or bouncing. Both shoes remain fully inside frame and their soles keep the same proportions as "
        "the front reference.",
        REF_FRONT,
    ),
    "jump": ("a BIG happy hop on the spot: she crouches a little then leaps straight up so that BOTH feet clearly leave the ground — at the apex her whole body is about 40% of her height higher than standing, with a clear moment of airtime — then lands softly with knees bending; arms rise a bit; the body stays centred, no travel across the frame", REF_FRONT),
    "laugh": ("laughing happily with eyes squeezed shut in happy arcs while the mouth remains exactly one thin closed line on the muzzle; body bounces gently, no open mouth", REF_FRONT),
    "angry": ("angry pouting, brow furrowed, paws clenched at the sides, body leaning forward", REF_FRONT),
    "surprised": ("an obvious surprised reaction that is CLEARLY visible on her face: both eyebrows shoot up high above the eyes, the SAME blue eyes open WIDER (scale the whole blue eye up about 10-15%, keep blue iris + dark pupil + light-blue ring + two white highlights, make the white highlight bigger), while the mouth stays exactly one thin closed line; her body tips back slightly and both paws open a little to the sides, then she settles — the eyes must NEVER turn white, never become a blank white eyeball, the pupil must never disappear or shrink to a dot, and no black-outline only eyes", REF_FRONT),
    "cry": ("crying, eyes squeezed shut with tears, paws rubbing the eyes, shoulders shaking", REF_FRONT),
    "burst": ("crying hard, big glossy tears streaming down both cheeks, shoulders shaking, paws held up near the chest", REF_FRONT),
    "shy": ("shy, both paws covering the cheeks, blushing, looking down, swaying softly", REF_FRONT),
    "sad": ("sad and drooping, head hanging low, shoulders down, sighing", REF_FRONT),
    "bored": ("bored, eyelids drooping to HALF CLOSED with pupils still visible as a slit, head lowering, slow shrug, never fully closing the eyes", REF_FRONT),
    "sleep": ("falling asleep standing, eyes closing, then curling up and lying down on the spot, gentle breathing", REF_FRONT),
    "think": ("thinking, one paw on the chin, looking up to the side, occasional small nod", REF_FRONT),
    "pat": ("reacting to an invisible head pat, eyes closing happily, head tilting, nobody else in frame", REF_FRONT),
    "drag": ("being lifted up and dangling in the air, arms and legs hanging loosely, slightly swinging", REF_FRONT),
    "tiptoe": (
        "a very clear TIPTOE IN PLACE loop, visibly different from idle and run: both feet stay near the same spot, "
        "the heels lift together and then alternate in tiny quick steps, the toes stay planted, the knees stay low, "
        "the whole body bobs up and down slightly with each heel lift, shoulders are relaxed and both short paws stay low; "
        "one foot must remain grounded at all times; no gliding across the frame, no hopping, no long strides, no side travel, "
        "three-quarter front view with the face toward the camera. "
        "This action must read as careful tip-toeing, not standing still.",
        REF_FRONT,
    ),
    "sidestep": (
        "a crisp two-beat DODGE STEP rather than ordinary walking: start facing the camera, shoulders and hips lead quickly "
        "to one side, one short lateral step follows, the body rebounds to the centre, then a second smaller dodge to the "
        "opposite side finishes with a quick glance back to the viewer; tulle and headpiece lag naturally behind the body. "
        "Feet make small quick stepping shapes, at least one foot remains grounded, and the character stays within a narrow "
        "horizontal area. Allow only a small three-quarter shoulder lead needed to sell the dodge; the face must stay toward "
        "the camera and the back must never be shown. Do not turn this into running or a full spin.",
        REF_FRONT,
    ),
    "fanservice": (
        "a clear FAN-SERVICE beat with three readable phases: quick light approach toward the viewer without changing the "
        "locked camera, sudden little stop, then a small three-quarter shoulder turn and a quick head snap back to the lens; "
        "finish by lifting one side of the tulle skirt with both short paws kept at hip level and a shy stage bow, then "
        "straighten into a confident held pose. The eyes should acknowledge the viewer, but the mouth remains a single thin "
        "closed line. The face must remain visible, the back must never be shown, the paws must never rise above the "
        "shoulders or cross the face, and the feet must not slide.",
        REF_FRONT,
    ),
    "groove": ("dancing on the spot, bouncy hip sway, paws swinging in rhythm, head bobbing", REF_FRONT),
    "princess_pose": (
        "a clear PRINCESS REVEAL: begin in a neutral stand, then deliberately place one short paw on the chest and use the "
        "other paw at hip level to lift the tulle skirt edge; open the shoulders, lift the chin, hold the proud princess pose "
        "long enough to read, then relax back to neutral. The feet stay planted, the head and face remain toward the camera, "
        "the back is never shown, the paws stay below the shoulders and no arm crosses the face. This is a poised reveal, "
        "not a bounce or a full curtsy.",
        REF_FRONT,
    ),
    "spin": ("a slow cute HALF turn: starting from the front she rotates only about 90 degrees to a three-quarter side view, holds a moment, then turns back to the front; the camera never sees her back — her back is NEVER shown, the turn stops at the three-quarter angle; arms stay low at her sides, no arm swing", REF_FRONT),
    "cheer": ("cheering with both paws up in the air, bouncing happily, mouth line curving up", REF_FRONT),
    "doze": ("starting to doze off, head nodding down then jerking awake, eyes half closed", REF_FRONT),
}


def load_ledger():
    if os.path.isfile(LEDGER):
        return json.load(open(LEDGER, encoding="utf-8"))
    return {}


def save_ledger(d):
    os.makedirs(TMP, exist_ok=True)
    json.dump(d, open(LEDGER, "w", encoding="utf-8"), indent=2, ensure_ascii=False)


def action_seed(action, attempt=0):
    digest = hashlib.sha256(f"tiaotiao-video-redraw-v1:{action}".encode("ascii")).digest()
    return int.from_bytes(digest[:4], "big") % 2147483647 + attempt * 104729


def run_actions(only=None, workers=3, force=False, extra=""):
    led = load_ledger()
    todo = [a for a in ACTIONS if (not only or a in only) and (force or not led.get(a, {}).get("done"))]
    if not todo:
        print("nothing to do")
        return
    os.makedirs(OUT_DIR, exist_ok=True)
    lock = threading.Lock()

    def work(act):
        desc, ref = ACTIONS[act]
        for attempt in range(3):
            try:
                seed = action_seed(act, attempt)
                if act in SIDE_VISUAL_ACTIONS:
                    refs = [
                        ("reference_image", REF_FRONT),
                        ("reference_image", REF_SIDE),
                    ]
                    task_type = "reference"
                    prompt = (
                        STYLE
                        + " "
                        + STABILITY_RULE
                        + " "
                        + MULTI_REF_RULE
                        + " "
                        + desc
                        + " "
                        + extra
                    )
                else:
                    refs = [("first_frame", ref)]
                    task_type = "auto"
                    prompt = STYLE + " " + STABILITY_RULE + " " + desc + " " + extra
                tid = W.submit(
                    prompt,
                    refs,
                    duration=5,
                    ratio="1:1",
                    resolution=VIDEO_RESOLUTION,
                    seed=seed,
                    task_type=task_type,
                )
                with lock:
                    led.setdefault(act, {}).update({
                        "task": tid,
                        "status": "running",
                        "seed": seed,
                        "resolution": VIDEO_RESOLUTION,
                        "prompt_version": "video-redraw-v1",
                        "references": [path for _, path in refs],
                        "reference_types": [media_type for media_type, _ in refs],
                        "reference_task_type": task_type,
                    })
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
        print(f"{k:14s} {v.get('status',''):32s} done={v.get('done')}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd == "actions":
        only, force, workers = None, False, 3
        args = sys.argv[2:]
        for index, a in enumerate(args):
            if a.startswith("--only="):
                only = set(a.split("=", 1)[1].split(","))
            elif a == "--only" and index + 1 < len(args):
                only = set(args[index + 1].split(","))
            elif a == "--force":
                force = True
            elif a.startswith("--workers="):
                workers = int(a.split("=", 1)[1])
        run_actions(only, workers, force)
    else:
        status()
