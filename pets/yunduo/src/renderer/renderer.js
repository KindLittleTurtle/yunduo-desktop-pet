const canvas = document.getElementById('pet');
const ctx = canvas.getContext('2d', { alpha: true });
const sheet = new Image();
// 画布按"窗口 CSS 尺寸 × devicePixelRatio"铺满，绘制坐标仍用 192×208 的逻辑坐标，
// 这样 0.75/1.25/2 倍缩放和高分屏下都是清晰的（不会糊）。
let drawScale = { x: 1, y: 1 };

let manifest = null;
let states = {};
let current = 'idle';
let frameIndex = 0;
let nextFrameAt = 0;
let transientUntil = 0;
// 播放位置（pingpong 时会走过 2n-2 步），以及"还剩几轮"计数。
// 用整轮计数代替"按毫秒截断"，动作才会完整做完，不会半帧被掐掉。
let playPos = 0;
let cyclesLeft = 0;
let dragging = false;
let movePending = false;
let pointerDownAt = 0;
let lastPointer = null;
let autoTimer = null;
let started = false;
let autoInteract = true;

const AUTO_MIN = 22_000;
const AUTO_MAX = 40_000;
const AUTO_RETRY = 5_000;

function buildStates(m) {
  const states = {};
  for (const row of m.rows) {
    const durations = Array.isArray(row.durations) && row.durations.length === row.frames
      ? row.durations.map((d) => Math.max(16, Number(d) || 120))
      : Array.from({ length: row.frames }, (_, i) => {
        // ease the first and last frame of every row a little for smoother loops
        if (i === 0) return 260;
        if (i === row.frames - 1) return 260;
        return 120;
      });
    states[row.id] = {
      id: row.id,
      label: row.label,
      row: row.row,
      frames: row.frames,
      durations,
      mirror: Boolean(row.mirror),
      transientMs: row.transientMs || 0,
      loop: row.loop !== false,
      pingpong: Boolean(row.pingpong),
      cycleMs: Number(row.cycleMs) || durations.reduce((a, b) => a + b, 0)
    };
  }
  // mirrored variants for locomotion
  for (const key of Object.keys(states)) {
    if (key.endsWith('-right')) {
      const left = states[key].id.replace('-right', '-left');
      states[left] = { ...states[key], id: left, mirror: !states[key].mirror, label: `向左${states[key].label.slice(2)}` };
    }
  }
  return states;
}

function setState(name, transientMs = 0) {
  const next = states[name];
  if (!next) return;
  if (name === current) {
    if (transientMs) transientUntil = performance.now() + transientMs;
    return;
  }
  current = name;
  frameIndex = 0;
  playPos = 0;
  nextFrameAt = 0;
  cyclesLeft = 0;
  transientUntil = transientMs ? performance.now() + transientMs : 0;
}

function randomBetween(a, b) { return a + Math.round(Math.random() * (b - a)); }

function clearAuto() {
  if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
}

function autoCandidates() {
  return manifest.rows
    .filter((r) => r.auto)
    .map((r) => ({ id: r.id, weight: r.autoWeight || 1, transientMs: r.transientMs || 3000 }));
}

function scheduleAuto(delay = randomBetween(AUTO_MIN, AUTO_MAX)) {
  clearAuto();
  if (!autoInteract) return;
  autoTimer = setTimeout(() => {
    const pool = autoCandidates().filter((a) => states[a.id] && !dragging && current === 'idle');
    if (!pool.length) { scheduleAuto(AUTO_RETRY); return; }
    const total = pool.reduce((s, a) => s + a.weight, 0);
    let pick = Math.random() * total;
    let chosen = pool[0];
    for (const item of pool) { pick -= item.weight; if (pick <= 0) { chosen = item; break; } }
    setState(chosen.id, chosen.transientMs);
    scheduleAuto(chosen.transientMs + randomBetween(AUTO_MIN, AUTO_MAX));
  }, delay);
}

function spanOf(st) {
  // pingpong：0..n-1 正向，再 n-2..1 倒回来，首尾天然衔接
  return st.pingpong ? Math.max(1, st.frames * 2 - 2) : st.frames;
}

function frameAt(st, pos) {
  if (!st.pingpong) return pos % st.frames;
  const n = st.frames;
  const p = pos % (n * 2 - 2);
  return p < n ? p : (n * 2 - 2 - p);
}

function draw(now) {
  if (transientUntil && now > transientUntil && !dragging) {
    transientUntil = 0;
    setState('idle');
  }

  const st = states[current] || states.idle;
  if (!st) { requestAnimationFrame(draw); return; }

  if (now >= nextFrameAt) {
    const span = spanOf(st);
    playPos += 1;
    if (playPos >= span) {
      if (!st.loop && !dragging) {
        frameIndex = st.frames - 1;
        if (transientUntil && now < transientUntil) {
          // 一次性动作播完后保持末帧，直到 transientMs 的最短展示时间结束。
          nextFrameAt = transientUntil;
          drawCurrent(st);
          requestAnimationFrame(draw);
          return;
        }
        playPos = 0;
        drawCurrent(st);
        setState('idle');
        requestAnimationFrame(draw);
        return;
      }
      playPos = 0;
    }
    frameIndex = frameAt(st, playPos);
    nextFrameAt = now + st.durations[frameIndex % st.durations.length];
  }

  drawCurrent(st);
  requestAnimationFrame(draw);
}

function drawCurrent(st) {
  const w = manifest.cell.w;
  const h = manifest.cell.h;
  ctx.setTransform(drawScale.x, 0, 0, drawScale.y, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  if (st.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(sheet, (frameIndex % manifest.columns) * w, st.row * h, w, h, 0, 0, w, h);
  ctx.restore();
}

if (typeof window !== 'undefined') {
  window.__state = () => ({
    current, frameIndex, playPos,
    frames: (states[current] || {}).frames || 0,
    pingpong: Boolean((states[current] || {}).pingpong),
    cyclesLeft
  });
}

function fitCanvas() {
  if (!manifest) return;
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || manifest.cell.w;
  const cssH = canvas.clientHeight || manifest.cell.h;
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));
  drawScale = {
    x: canvas.width / manifest.cell.w,
    y: canvas.height / manifest.cell.h
  };
}

function pointFrom(event) { return { screenX: event.screenX, screenY: event.screenY }; }

let dragDir = 0;   // -1 向左，+1 向右，0 还没判定

function updateDragState(event) {
  const here = pointFrom(event);
  const dx = here.screenX - (lastPointer ? lastPointer.screenX : here.screenX);
  if (Math.abs(dx) >= 2) dragDir = dx < 0 ? -1 : 1;
  const right = states['drag-right'] || states.drag;
  const left = states['drag-left'];
  if (dragDir < 0 && left) setState('drag-left');
  else if (right) setState('drag-right' in states ? 'drag-right' : 'drag');
  else if (states.running) setState('running');
  lastPointer = here;
}

let downPoint = null;     // 按下时的屏幕坐标，用来判断是「点击」还是「拖拽」
let dragStarted = false;  // 真正开始拖动后才通知主进程移动窗口
let lastClickAt = -Infinity;  // 上一次点击时间；-Infinity 表示尚未点击

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  downPoint = pointFrom(event);
  dragStarted = false;
  dragging = true;
  pointerDownAt = performance.now();
  lastPointer = downPoint;
  canvas.setPointerCapture(event.pointerId);
  dragDir = 0;
  clearAuto();
});

canvas.addEventListener('pointermove', async (event) => {
  if (!dragging) return;
  const here = pointFrom(event);
  if (!dragStarted) {
    const far = Math.abs(here.screenX - downPoint.screenX) + Math.abs(here.screenY - downPoint.screenY);
    if (far < 4) return;           // 抖动不算拖拽，避免把双击变成拖动
    dragStarted = true;
    canvas.classList.add('dragging');
    setState(states['drag-right'] ? 'drag-right' : (states.drag ? 'drag' : (states.running ? 'running' : 'idle')));
    await window.petApp.beginDrag();
    lastPointer = here;
    return;
  }
  updateDragState(event);
  if (!movePending) {
    movePending = true;
    window.petApp.moveDrag().finally(() => { movePending = false; });
  }
});

async function finishDrag(event) {
  if (!dragging) return;
  dragging = false;
  movePending = false;
  canvas.classList.remove('dragging');
  try { canvas.releasePointerCapture(event.pointerId); } catch {}

  if (dragStarted) {
    await window.petApp.endDrag();
    setState('idle');
    scheduleAuto();
    window.petApp.notifyInteraction('drag-end');
    return;
  }

  // 没有移动 = 点击：自己判定双击（窗口会跟着指针动，浏览器 dblclick 不可靠）
  const now = performance.now();
  const quick = now - pointerDownAt < 400;
  if (quick && now - lastClickAt < 360) {
    lastClickAt = -Infinity;
    setState('jump', 1200);
    scheduleAuto();
    window.petApp.notifyInteraction('double-click');
    return;
  }
  lastClickAt = quick ? now : -Infinity;
  if (quick) setState(states.pat ? 'pat' : 'wave', 1400);
  else setState('idle');
  scheduleAuto();
  if (quick) window.petApp.notifyInteraction('click');
}

canvas.addEventListener('pointerup', finishDrag);
canvas.addEventListener('pointercancel', finishDrag);
// 双击由上面的点击判定处理，不再依赖浏览器 dblclick

window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  window.petApp.showContextMenu();
});

window.petApp.onSettingsUpdated((next) => {
  if (next.scale) document.documentElement.style.setProperty('--pet-scale', next.scale);
  if (typeof next.autoInteract === 'boolean' && autoInteract !== next.autoInteract) {
    autoInteract = next.autoInteract;
    if (manifest) scheduleAuto();
  }
});
window.petApp.onPlayState(({ state, transientMs }) => { setState(state, transientMs); scheduleAuto(); });

window.petApp.getInitialState().then((initial) => {
  manifest = initial;
  autoInteract = initial.autoInteract !== false;
  states = buildStates(manifest);
  canvas.width = manifest.cell.w;
  canvas.height = manifest.cell.h;
  fitCanvas();
  window.addEventListener('resize', fitCanvas);
  sheet.addEventListener('load', () => {
    if (started) return;
    started = true;
    fitCanvas();
    setState('idle');
    scheduleAuto();
    requestAnimationFrame(draw);
  }, { once: true });
  sheet.src = `../../assets/${manifest.spritesheetPath}`;
}).catch((error) => console.error('pet init failed', error));
