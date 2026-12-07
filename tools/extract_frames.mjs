// Extract frames from an mp4 by driving headless Chrome's <video> + <canvas>.
// Usage: node extract_frames.mjs <video.mp4> <outDir> <count> [t0] [t1]
// Writes frame-000.png ... (square pixels, native video size).
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const [video, outDir, countArg, t0Arg, t1Arg] = process.argv.slice(2);
if (!video || !outDir) {
  console.error("usage: node extract_frames.mjs <video> <outDir> <count> [t0] [t1]");
  process.exit(1);
}
const COUNT = Number(countArg || 12);
const PORT = 9333 + Math.floor(Math.random() * 300);
const tmp = resolve(outDir, "_player.html");
mkdirSync(outDir, { recursive: true });

const html = `<!doctype html><html><body style="margin:0;background:#000">
<video id="v" src="${pathToFileURL(resolve(video)).href}" muted playsinline preload="auto"></video>
<canvas id="c"></canvas>
<script>
window.ready = new Promise((res) => {
  const v = document.getElementById('v');
  v.addEventListener('loadeddata', () => res({ w: v.videoWidth, h: v.videoHeight, d: v.duration }));
});
window.grab = async (t) => {
  const v = document.getElementById('v');
  await new Promise((res) => {
    if (Math.abs(v.currentTime - t) < 1e-3) return res();
    v.addEventListener('seeked', res, { once: true });
    v.currentTime = t;
  });
  const c = document.getElementById('c');
  c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  return c.toDataURL('image/png');
};
</script></body></html>`;
writeFileSync(tmp, html);

const chrome = spawn(CHROME, [
  "--headless=new",
  `--remote-debugging-port=${PORT}`,
  "--allow-file-access-from-files",
  "--disable-web-security",
  "--autoplay-policy=no-user-gesture-required",
  "--window-size=800,800",
  "--user-data-dir=" + resolve(outDir, "_chromeprofile"),
  pathToFileURL(tmp).href,
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        ws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
        };
        return;
      }
    } catch {}
    await sleep(250);
  }
  throw new Error("chrome devtools not reachable");
}
function send(method, params = {}) {
  return new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
}
async function evalJs(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
}

try {
  await connect();
  await send("Runtime.enable");
  const info = await evalJs("window.ready");
  console.log("video", info.w + "x" + info.h, "dur", info.d);
  const t0 = t0Arg ? Number(t0Arg) : 0;
  const t1 = t1Arg ? Number(t1Arg) : Math.max(0, info.d - 1 / 30);
  for (let i = 0; i < COUNT; i++) {
    const t = t0 + (t1 - t0) * (COUNT === 1 ? 0 : i / (COUNT - 1)) * 0.999;
    const data = await evalJs(`window.grab(${t})`);
    const b64 = data.split(",")[1];
    const name = `frame-${String(i).padStart(3, "0")}.png`;
    writeFileSync(resolve(outDir, name), Buffer.from(b64, "base64"));
    process.stdout.write(`\r${i + 1}/${COUNT}`);
  }
  console.log("\ndone ->", outDir);
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
}