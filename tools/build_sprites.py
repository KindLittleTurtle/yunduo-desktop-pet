"""Turn rendered frames into a transparent, aligned sprite sheet.

Pipeline: chroma-key green screen (border flood fill, so interior greens stay),
despill, trim, normalize scale/position, pack into cells, write manifest.

Usage:
  python build_sprites.py <character> <framesRoot> <outDir> [--cols 16]
framesRoot/<action>/frame-*.png
"""
import argparse, glob, json, os
import numpy as np
from PIL import Image, ImageFilter

CELL_W, CELL_H = 192, 208
SAT = 1.0
CON = 1.0
FOOT_Y = 200.0


# 动作语义上的特殊处理
KEEP_ALL_FRAMES = {"sleep"}   # 睡觉要保留"躺下"的宽扁帧，不能被离群帧过滤掉
ANCHOR_X = {"run"}
LIFT_BOOST = {"jump": 1.8}   # 跳跃的离地幅度在合成时放大（AI 生成的抬升偏小）            # 原地跑只保留上下起伏，锁住整只角色左右漂移


def load_frames(d):
    return sorted(glob.glob(os.path.join(d, "frame-*.png")))


def bg_color(a):
    h, w, _ = a.shape
    border = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
    return np.median(border, axis=0)


def greenness(a):
    return a[:, :, 1] - np.maximum(a[:, :, 0], a[:, :, 2])


def key_frame(img: Image.Image, tol=38.0):
    """Return RGBA numpy array with the green background removed."""
    a = np.asarray(img.convert("RGB")).astype(np.float32)
    h, w, _ = a.shape
    bg = bg_color(a)
    dist = np.sqrt(((a - bg) ** 2).sum(axis=2))
    g = greenness(a)

    # 预先把"暗绿地面阴影"涂成背景色：wan 有时会在脚下画一层暗绿阴影，
    # 其绿色分量仍占主导，但亮度低、离背景色远，原逻辑会把它留成灰块。
    # 只按"暗绿"判定（max<175），浅绿装饰/水花不受影响；涂成背景色后由原 flood fill 处理，
    # 边缘柔化逻辑完全不改。
    shadow = (g > 55) & (a.max(axis=2) < 175)
    a[shadow] = bg
    dist = np.sqrt(((a - bg) ** 2).sum(axis=2))
    g = greenness(a)

    # candidate background: close to border colour OR strongly green
    cand = (dist < tol) | (g > 90)

    # flood fill from the border so enclosed greens (sprouts, gems) survive
    mask = np.zeros((h, w), dtype=bool)
    stack = []
    for x in range(w):
        for y in (0, h - 1):
            if cand[y, x] and not mask[y, x]:
                mask[y, x] = True
                stack.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if cand[y, x] and not mask[y, x]:
                mask[y, x] = True
                stack.append((y, x))
    while stack:
        y, x = stack.pop()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and cand[ny, nx] and not mask[ny, nx]:
                mask[ny, nx] = True
                stack.append((ny, nx))

    alpha = np.where(mask, 0.0, 1.0)

    # soft edge: pixels just outside the mask that are greenish get partial alpha
    gm = np.clip((g - 25) / 60.0, 0, 1)
    edge = (~mask) & (gm > 0.15) & (dist < tol * 2.2)
    alpha[edge] = np.clip(1.0 - gm[edge] * 1.6, 0, 1)

    # despill: 只处理靠近绿幕的边缘与半透明像素，角色内部（尤其是青色眼泪/水花）保持原色
    other = np.maximum(a[:, :, 0], a[:, :, 2])
    spill = np.clip(a[:, :, 1] - other, 0, None)
    cyan = (a[:, :, 2] > a[:, :, 0] + 18)          # 偏蓝的青色（眼泪、水花）不参与去绿
    near_edge = (alpha < 0.995) | (dist <= tol * 2.6)
    apply = (spill > 0) & near_edge & (~cyan)
    a[:, :, 1] = np.where(apply, a[:, :, 1] - spill * 0.9, a[:, :, 1])

    out = np.dstack([a, alpha * 255.0]).astype(np.uint8)
    im = Image.fromarray(out, "RGBA")
    # clean stray speckles
    al = im.getchannel("A").filter(ImageFilter.MedianFilter(3))
    im.putalpha(al)
    return im


def bbox(im: Image.Image, thr=110, min_frac=0.02):
    """Bounding box of the main silhouette.

    Rows/columns whose opaque mass is negligible (leftover shadow, specks,
    despill fringes) are dropped, so the normalisation follows the character
    rather than stray pixels."""
    a = np.asarray(im.getchannel("A")) > thr
    if not a.any():
        return None
    rows = a.sum(axis=1).astype(np.float32)
    cols = a.sum(axis=0).astype(np.float32)
    rlim = rows.max() * min_frac
    clim = cols.max() * min_frac
    ys = np.where(rows > rlim)[0]
    xs = np.where(cols > clim)[0]
    if len(ys) == 0 or len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def _alpha_metrics(im):
    """角色在画面里的重心与脚底（alpha 掩膜），用来保留原始位移。"""
    a = np.asarray(im.getchannel("A"))
    ys, xs = np.nonzero(a > 110)
    if len(ys) == 0:
        return None
    return {"cx": float(xs.mean()),
            "foot": float(np.percentile(ys, 99.5)),
            "top": float(np.percentile(ys, 0.5)),
            "bbox_bottom": float(ys.max())}


def pack_character(char, frames_root, out_dir, actions, cols=16, ref_action="idle", motion=True,
                   bbox_baseline=(), side_actions=(), side_sx=1.0, side_sy=1.0):
    os.makedirs(out_dir, exist_ok=True)
    sheet_rows = []
    manifest = {"cell": {"w": CELL_W, "h": CELL_H}, "actions": {}, "order": []}

    # Normalise by silhouette AREA, not bounding-box height: bbox height is
    # easily inflated by a leftover shadow or a despill fringe, which is why
    # some frames came out noticeably smaller than the rest.
    def mass(im):
        return float((np.asarray(im.getchannel("A")) > 110).sum())

    target_mass = None
    calib = 1.0
    ref_files = load_frames(os.path.join(frames_root, ref_action)) or []
    if ref_files:
        ms, hs = [], []
        for f in ref_files:
            im = key_frame(Image.open(f))
            b = bbox(im)
            ms.append(mass(im))
            hs.append((b[3] - b[1]) if b else 0)
        ms = [m for m in ms if m > 0]
        if ms:
            target_mass = float(np.median(ms))
            i0 = int(np.argmax(ms))
            if hs[i0]:
                calib = 186.0 / (hs[i0] * (target_mass / ms[i0]) ** 0.5)
    print("target mass", target_mass, "calib", round(calib, 4))

    for ai, action in enumerate(actions):
        files = load_frames(os.path.join(frames_root, action))
        if not files:
            print("skip", action)
            continue
        keyed = [key_frame(Image.open(f)) for f in files]
        boxes = [bbox(im) for im in keyed]

        # drop frames whose silhouette size is an outlier: those are the tail
        # frames where the generator zoomed away or froze a shadow into frame
        if boxes and action not in KEEP_ALL_FRAMES:
            hs = [b[3] - b[1] for b in boxes]
            med = float(np.median(hs))
            keep = [i for i, h in enumerate(hs) if abs(h - med) <= 0.18 * med]
            if len(keep) >= 4 and len(keep) < len(boxes):
                print(f"  {action}: drop frames {[i for i in range(len(boxes)) if i not in keep]}")
                keyed = [keyed[i] for i in keep]
                boxes = [boxes[i] for i in keep]

        # 先把每帧剪出来量好，再统一决定缩放/位移，保留跑跳的离地位移
        items = []
        for im, b in zip(keyed, boxes):
            if not b:
                items.append(None)
                continue
            crop = im.crop(b)
            m = max(mass(im), 1.0)
            scale = calib * (target_mass / m) ** 0.5 if target_mass else 186.0 / max(float(b[3] - b[1]), 1.0)
            _sx = side_sx if action in side_actions else 1.0
            _sy = side_sy if action in side_actions else 1.0
            nw, nh = max(1, round(crop.width * scale * _sx)), max(1, round(crop.height * scale * _sy))
            items.append([crop, nw, nh, _alpha_metrics(im)])

        cells = []
        valid = [it for it in items if it is not None and it[3] is not None]
        if motion and valid:
            ref_cx = float(np.median([it[3]["cx"] for it in valid]))
            ref_foot = float(np.median([it[3]["foot"] for it in valid]))
        else:
            ref_cx = ref_foot = None

        # 位移：以"中位脚底/中位重心"为基准，保留每帧相对位移（跑跳才有离地感）
        raw = []
        for it in items:
            if it is None:
                raw.append(None)
                continue
            crop, nw, nh, mt = it
            if ref_cx is None:
                dx = dy = 0.0
            elif action in bbox_baseline:
                # 躺姿没有"脚底"：每帧轮廓下沿一律贴到基准线，躺下后不悬空
                dx = (mt["cx"] - ref_cx)
                dy = 0.0
            else:
                # 奔跑要像原地跑：每帧重心对齐到统一锚点，只保留上下起伏。
                if action in ANCHOR_X:
                    dx = -(mt["cx"] - ref_cx)
                else:
                    dx = (mt["cx"] - ref_cx)
                dy = (mt["foot"] - ref_foot) * LIFT_BOOST.get(action, 1.0)
            raw.append([crop, nw, nh, dx, dy])

        # 统一收缩系数：保证"最高的一帧 + 最大上抬"和"最宽的一帧 + 最大横移"都塞得进格子
        k = 1.0
        hs = [it[2] - it[4] for it in raw if it]          # 头顶到基线距离
        ws = [it[1] / 2.0 + abs(it[3]) for it in raw if it]
        if hs and max(hs) > CELL_H - 10:
            k = min(k, (CELL_H - 10) / max(hs))
        if ws and max(ws) > CELL_W / 2 - 4:
            k = min(k, (CELL_W / 2 - 4) / max(ws))

        for it in raw:
            if it is None:
                cells.append(Image.new("RGBA", (CELL_W, CELL_H), (0, 0, 0, 0)))
                continue
            crop, nw, nh, dx, dy = it
            nw, nh = max(1, round(nw * k)), max(1, round(nh * k))
            crop = crop.resize((nw, nh), Image.LANCZOS)
            cell = Image.new("RGBA", (CELL_W, CELL_H), (0, 0, 0, 0))
            _kx = side_sx if action in side_actions else 1.0
            _ky = side_sy if action in side_actions else 1.0
            x = round(CELL_W / 2 + dx * k * _kx - nw / 2)
            y = round(FOOT_Y + dy * k * _ky - nh)
            x = min(max(x, 1), CELL_W - nw - 1)
            y = min(max(y, 1), CELL_H - nh - 1)
            cell.alpha_composite(crop, (x, y))
            if SAT != 1.0 or CON != 1.0:
                from PIL import ImageEnhance
                import numpy as _np
                arr = _np.asarray(cell).astype(_np.float32)
                vis = arr[..., 3] > 8
                rgb = Image.merge("RGB", cell.split()[:3])
                if vis.any():
                    # 透明像素是纯黑，会污染 Contrast 的均值 → 先用可见像素均值填底再增强，最后按 alpha 贴回
                    mean = tuple(int(v) for v in arr[..., :3][vis].mean(0))
                    base = Image.new("RGB", cell.size, mean)
                    tmp = Image.composite(rgb, base, cell.getchannel("A").point(lambda v: 255 if v > 8 else 0))
                    if SAT != 1.0:
                        tmp = ImageEnhance.Color(tmp).enhance(SAT)
                    if CON != 1.0:
                        tmp = ImageEnhance.Contrast(tmp).enhance(CON)
                    rgb = Image.composite(tmp, rgb, cell.getchannel("A").point(lambda v: 255 if v > 8 else 0))
                cell = Image.merge("RGBA", (*rgb.split(), cell.getchannel("A")))
            cells.append(cell)

        for i, c in enumerate(cells):
            c.save(os.path.join(out_dir, f"{action}_{i:02d}.png"))

        manifest["order"].append(action)
        manifest["actions"][action] = {
            "row": ai,
            "frames": len(cells),
            "durationMs": (2400 if action in ("idle", "sleep")
                           else 2600 if action == "burst"
                           else 2200 if action in ("spin", "fanservice", "surprised")
                           else 1600),
        }
        sheet_rows.append(cells)
        print(f"{action}: {len(cells)} frames, scale {scale:.3f}")

    # assemble
    if sheet_rows:
        rows = len(sheet_rows)
        sheet = Image.new("RGBA", (cols * CELL_W, rows * CELL_H), (0, 0, 0, 0))
        for r, cells in enumerate(sheet_rows):
            for c, cell in enumerate(cells[:cols]):
                sheet.alpha_composite(cell, (c * CELL_W, r * CELL_H))
        sheet.save(os.path.join(out_dir, "spritesheet.png"))
        sheet.save(os.path.join(out_dir, "spritesheet.webp"), quality=92, method=6)
        print("sheet", sheet.size)

    json.dump(manifest, open(os.path.join(out_dir, "pet.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=2)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("char")
    ap.add_argument("frames_root")
    ap.add_argument("out_dir")
    ap.add_argument("--actions", default="")
    ap.add_argument("--cols", type=int, default=16)
    ap.add_argument("--sat", type=float, default=1.0)
    ap.add_argument("--contrast", type=float, default=1.0)
    ap.add_argument("--no-motion", action="store_true", help="关掉位移保留（默认保留）")
    ap.add_argument("--ref", default="idle")
    ap.add_argument("--bbox-baseline", default="", help="逗号分隔的动作，用轮廓下沿当基线（躺姿用）")
    ap.add_argument("--side-actions", default="run,sidestep,tiptoe", help="按侧视参考生成的动作，做头身比补偿")
    ap.add_argument("--side-sx", type=float, default=1.06, help="侧向动作横向倍率（放大头宽）")
    ap.add_argument("--side-sy", type=float, default=0.98, help="侧向动作纵向倍率（压低身高）")

    a = ap.parse_args()
    SAT = a.sat          # 模块级作用域，直接赋值即可（加 global 会被判「先赋值后声明」）
    CON = a.contrast
    acts = a.actions.split(",") if a.actions else sorted(
        [d for d in os.listdir(a.frames_root) if os.path.isdir(os.path.join(a.frames_root, d))])
    pack_character(a.char, a.frames_root, a.out_dir, acts, cols=a.cols, ref_action=a.ref,
                   motion=not a.no_motion,
                   bbox_baseline=[x for x in a.bbox_baseline.split(",") if x],
                   side_actions=[x for x in a.side_actions.split(",") if x],
                   side_sx=a.side_sx, side_sy=a.side_sy)
