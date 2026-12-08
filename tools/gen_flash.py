"""Generate action clips with wan2.2-i2v-flash (cheap), 3 in parallel."""
import os, sys, json, time, subprocess
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))
import wan_video as wv

MODEL = "wan2.2-i2v-flash"
BASE = {
    "yunduo": ("Q-version chibi pink dolphin mascot girl with white muzzle, dark red eyes, blue star blush, white pom-pom and red flower hairpiece, white fluffy skirt and pink boots (same character, same colors and outfit as the reference image)",
               r"D:/dsh/tmp/ref/yunduo2-0.png",
               "no fingers, rounded flipper hands, mouth closed with lips together, never show teeth or an open toothy mouth"),
    "pipi": ("Q-version chibi boy in Pinocchio costume with orange pointed hat with blue band, brown hair, big blue eyes, red round nose, yellow shirt, blue vest with red trim, teal bow tie, red shorts, white gloves, striped socks, yellow shoes (same character, same colors and outfit as the reference image)",
             r"D:/dsh/tmp/ref/pi3-0.png", ""),
    "tiaotiao": ("Q-version white plush dolphin-chicken mascot, huge blue-ringed glossy eyes, small red cheek labels, pastel pink-and-green head ornament, blue-and-pink striped apron with pink ruffles and bow, layered pale skirt details, short plush legs and white feet, no handheld props (same character, same colors and outfit as the reference image)",
                   r"D:/dsh/tmp/ref/tiaotiao-anime-0.png",
                   "flat 2D chibi cartoon illustration identical to the reference image, clean dark outlines and soft cel shading, no photorealistic plush texture, no photo, no human body shape, no readable letters, no props, no other characters, no human hands, no fingers, rounded plush flipper-like arms"),
}
LOCK = ("static locked camera, no zoom, no pan, no camera movement, character keeps exactly the same size and stays centered, "
        "full body always visible from the top of the head to the shoes, generous empty green space above the head and below the feet, "
        "nothing ever cropped, smooth looping motion, flat vector cartoon illustration style identical to the reference image, "
        "the head always faces the camera (front view), the head never turns sideways, no 3/4 head turn, the face stays symmetric, "
        "the muzzle stays short and centered on the face with no long protruding snout or beak, "
        "pure solid chroma key green background without shadow or gradient, no text, no watermark")
ACTIONS = {
    "idle": "breathing gently and blinking, tiny soft body bob up and down",
    "jump": "jumping up and catching air happily, small repeated hops, arms lifted",
    "laugh": "giggling with the mouth completely CLOSED: nose scrunched, eyes squeezed shut into happy curves, cheeks puffed, shoulders bouncing up and down, hands on the belly. The mouth is only a small closed curved line exactly like the reference image; the mouth never opens, no open mouth, no teeth, no tongue, no dark mouth interior visible",
    "sad": "looking sad, shoulders drooping, head lowered, a small tear in the eye",
    "sleep": "sleeping with eyes closed, head tilted to one side, slow gentle breathing",
    "think": "thinking, one hand touching the chin, head tilted, eyes looking up",
    "run": "running in place on the spot facing the camera, quick alternating little steps, arms swinging, body bobbing, never turning to the side",
    "wave": "waving one hand to say hello, other hand relaxed, body facing camera",
    "drag": "being lifted gently up in the air, legs dangling and swinging, arms hanging loose, slightly surprised but calm. The head stays perfectly frontal like a fixed sticker, the body stays upright, and the mouth stays a small closed curved line, no open mouth",
    "pat": "the mascot reacts to an invisible head pat from above: eyes squeezed shut in a happy smile, head bobbing down twice, body swaying shyly, tiny sparkles. ABSOLUTELY NO human hand, no arm, no person, no skin-colored shape anywhere in the frame, only the mascot character; the mouth stays a small closed curved line",
    "angry": "angry pouting, cheeks puffed, brows down, small steam puffs above the head, fists on hips, tiny stomps. The head must stay perfectly frontal like a fixed sticker and must not rotate at all: only the arms, fists and body move",
    "surprised": "looking surprised: eyes wide open, eyebrows raised, shoulders lifted, a tiny gasp. The small round open mouth must be drawn in the MIDDLE of the big white muzzle area, well BELOW the boundary line where pink face meets white muzzle, centred horizontally, small like a coin; never draw a second mouth or a mouth on the pink part of the face. Body stays upright with both feet planted, head perfectly frontal like a fixed sticker",
    "cry": "crying softly, eyes squeezed shut with tears rolling down the cheeks, shoulders shaking, one flipper rubbing the eye. The mouth stays a tiny closed trembling curved line the whole time, no open mouth, no teeth, no tongue, no dark mouth interior",
    "shy": "shy and blushing, both flippers covering the cheeks, head lowered, gentle sway left and right",
    "bored": "bored and fed up: the upper eyelids droop slowly until the eyes are HALF CLOSED (heavy lids halfway down, pupils still visible as a slit) and stay half closed, then lift again; head droops down, shoulders slump, a long slow sigh, mouth a small flat closed line. The eyes must NEVER be fully shut in this clip - half-lidded only",
    "tiptoe": "doing rapid tiny tip-toe steps in place, alternating feet with light springy body bobs, shoulders relaxed, the head ornament swaying gently with a slight delay, happy focused expression, then returning smoothly to the starting pose",
    "sidestep": "a quick playful side-feint: shoulders lead to one side, feet follow with two short side steps, body briefly swings back the other way, then returns to the centered pose and glances toward the camera; no overall horizontal travel",
    "fanservice": "taking two tiny running steps toward the camera, stopping cleanly, doing a fast half-turn and returning to face the camera, whipping the head with the head ornament following, then giving a bright confident princess fan-service pose and returning to neutral; no large travel and no leaving the frame",
}

def gen(character, action, outdir):
    desc, img, extra = BASE[character]
    prompt = f"{desc}, {ACTIONS[action]}, {LOCK}" + (f", {extra}" if extra else "")
    uri = wv.data_uri(img, 768)
    payload = {"model": MODEL, "input": {"prompt": prompt, "img_url": uri},
               "parameters": {"resolution": "480P", "prompt_extend": False, "watermark": False}}
    for attempt in range(3):
        try:
            tid = wv.api(wv.CREATE, payload, async_hdr=True)["output"]["task_id"]
            url = wv.wait(tid, timeout=600, interval=6)
            out = os.path.join(outdir, f"{action}.mp4")
            os.makedirs(outdir, exist_ok=True)
            wv.download(url, out)
            return f"OK {character}/{action} {tid}"
        except Exception as e:
            msg = f"ERR {character}/{action} attempt{attempt+1}: {str(e)[:180]}"
            print(msg, flush=True)
            time.sleep(5)
    return f"FAIL {character}/{action}"

if __name__ == "__main__":
    character = sys.argv[1]
    actions = sys.argv[2].split(",")
    outdir = rf"D:/dsh/tmp/vid/{character}"
    with ThreadPoolExecutor(max_workers=3) as ex:
        for r in ex.map(lambda a: gen(character, a, outdir), actions):
            print(r, flush=True)
