const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const images = new Map();
let info;
let current;
let animation;
let pointer;
let generation = 0;
let clickTimeout;

async function loadImage(src) {
  if (images.has(src)) return images.get(src);
  const image = new Image();
  image.src = src;
  await image.decode();
  images.set(src, image);
  const idleStrip = info.actions.idle.strip;
  if (images.size > 3) {
    const expired = Array.from(images.keys()).find((key) => key !== idleStrip && key !== src);
    images.delete(expired);
  }
  return image;
}

async function play(action, token) {
  const clip = info?.actions[action];
  if (!clip) return;
  const request = ++generation;
  try {
    const image = await loadImage(clip.strip);
    if (generation !== request) return;
    const sequence = Array.from({ length: clip.frames }, (_, index) => index);
    if (clip.pingpong) sequence.push(...sequence.slice(1, -1).reverse());
    let period = 0;
    const timeline = sequence.map((frame) => ({ frame, end: period += clip.durations?.[frame] ?? clip.duration / clip.frames }));
    current = { clip, action, image, token, timeline, period, start: performance.now(), frame: -1 };
    refreshVisibility();
  } catch (error) { console.error(error.message); }
}

function step(now) {
  animation = null;
  if (!current || document.hidden) return;
  const { clip, action, image, start, period, timeline } = current;
  const elapsed = Math.max(0, now - start);
  if (action !== 'idle' && elapsed >= period) { play('idle'); return; }
  const frame = timeline.find((step) => step.end > elapsed % period)?.frame ?? 0;
  if (frame !== current.frame) {
    const { w, h } = info.cell;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    if (clip.mirror) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(image, frame * w, clip.row * h, w, h, 0, 0, canvas.width, canvas.height);
    ctx.restore();
    current.frame = frame;
    canvas.dataset.action = action;
    if (current.token) {
      window.pets.painted(current.token);
      current.token = null;
    }
  }
  animation = requestAnimationFrame(step);
}

function refreshVisibility() {
  if (document.hidden) {
    if (animation) cancelAnimationFrame(animation);
    animation = null;
  } else if (!animation) {
    animation = requestAnimationFrame(step);
  }
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  pointer = { x: event.screenX, y: event.screenY, dragging: false };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (!pointer) return;
  const { screenX, screenY } = event;
  if (!pointer.dragging && Math.abs(pointer.x - screenX) + Math.abs(pointer.y - screenY) > 4) {
    pointer.dragging = true;
    window.pets.drag('begin', pointer.x, pointer.y);
  }
  if (pointer.dragging) window.pets.drag('move', screenX, screenY);
});
function endPointer(event) {
  if (!pointer) return;
  if (pointer.dragging) window.pets.drag('end', event.screenX, event.screenY);
  else if (event.type === 'pointerup') {
    if (clickTimeout) {
      clearTimeout(clickTimeout);
      clickTimeout = null;
      window.pets.click(true);
    } else {
      clickTimeout = setTimeout(() => { clickTimeout = null; window.pets.click(false); }, 280);
    }
  }
  pointer = null;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (event) => { event.preventDefault(); window.pets.openControls(); });
document.addEventListener('visibilitychange', refreshVisibility);

window.pets.onAction((payload) => play(payload.action, payload.token));
window.pets.init().then((state) => {
  info = state.pet;
  document.title = info.name;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(info.width * dpr);
  canvas.height = Math.round(info.height * dpr);
  return play('idle');
}).catch((error) => console.error(error.message));
