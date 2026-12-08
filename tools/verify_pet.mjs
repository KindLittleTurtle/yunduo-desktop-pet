// 用 headless Chrome + CDP 在没有窗口站的环境里验证桌宠渲染管线：
// 加载 pets/<name>/src/renderer/index.html 的"替身页"（stub 掉 preload 的 window.petApp），
// 用 Emulation.setDeviceMetricsOverride 精确设定窗口尺寸/像素比，截图并统计画布内容，验证：
//   1) 画布铺满窗口且角色在格子内居中、脚底对齐；
//   2) 切换动作（wave/laugh/think/sleep）时画面确实变化；
//   3) 高 DPI（deviceScaleFactor=2）下依然清晰（画布 backing store 随之放大）。
// 用法：node verify_pet.mjs <petDir> <outDir> [scales=1,2]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const [petDirArg, outDirArg, scalesArg] = process.argv.slice(2);
if (!petDirArg || !outDirArg) {
  console.error("usage: node verify_pet.mjs <petDir> <outDir> [scales=1,2]");
  process.exit(1);
}
const petDir = resolve(petDirArg);
const outDir = resolve(outDirArg);
mkdirSync(outDir, { recursive: true });
const SCALES = (scalesArg || "1,2").split(",").map(Number);
const problems = [];

const manifest = JSON.parse(readFileSync(join(petDir, "assets", "pet.json"), "utf8"));
const { w: CW, h: CH } = manifest.cell;

// 替身页：与 index.html 同目录，样式/脚本都用真的，只把 preload 的桥替换成 stub。
const harness = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>verify ${manifest.name}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' file:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';">
<link rel="stylesheet" href="./styles.css"></head><body>
<canvas id="pet" width="${CW}" height="${CH}"></canvas>
<script>
window.__errors = [];
window.addEventListener('error', (e) => window.__errors.push(String(e.message)));
window.__playState = null;
window.__initial = ${JSON.stringify(manifest)};
window.petApp = {
  getInitialState: () => Promise.resolve(window.__initial),
  beginDrag: () => Promise.resolve(),
  moveDrag: () => Promise.resolve(),
  endDrag: () => Promise.resolve(),
  showContextMenu: () => Promise.resolve(),
  onPlayState: (fn) => { window.__playState = fn; return () => {}; },
  onSettingsUpdated: () => () => {}
};
window.__emit = (state, transientMs) => window.__playState && window.__playState({ state, transientMs });
window.__stats = () => {
  const c = document.getElementById('pet');
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let opaque = 0, minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const a = d[(y * c.width + x) * 4 + 3];
      if (a > 8) {
        opaque++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  return { backing: [c.width, c.height], css: [c.clientWidth, c.clientHeight],
           dpr: window.devicePixelRatio, opaque,
           bbox: opaque ? [minX, minY, maxX, maxY] : null,
           errors: window.__errors };
};
window.__hash = () => {
  const c = document.getElementById('pet');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let h = 2166136261;
  for (let i = 0; i < d.length; i += 4) { h ^= d[i]; h = Math.imul(h, 16777619); }
  return h >>> 0;
};
</script>
<script src="./renderer.js"></script>
</body></html>`;
const harnessPath = join(petDir, "src", "renderer", "_verify.html");
writeFileSync(harnessPath, harness);

const PORT = 9700 + Math.floor(Math.random() * 250);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, [
  "--headless=new",
  `--remote-debugging-port=${PORT}`,
  "--allow-file-access-from-files",
  "--disable-web-security",
  "--hide-scrollbars",
  "--user-data-dir=" + join(outDir, "_chromeprofile"),
  pathToFileURL(harnessPath).href
], { stdio: "ignore" });

let ws, msgId = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 80; i++) {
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
    await sleep(200);
  }
  throw new Error("devtools unreachable");
}
const send = (method, params = {}) =>
  new Promise((res) => { const i = ++msgId; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
async function evalJs(expression) {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result && r.result.result ? r.result.result.value : undefined;
}

async function shot(name) {
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  const path = join(outDir, name);
  writeFileSync(path, Buffer.from(r.result.data, "base64"));
  return path;
}

const report = { pet: manifest.name, cell: manifest.cell, scales: {} };
await connect();
await send("Page.enable");
await send("Runtime.enable");

for (const scale of SCALES) {
  const W = Math.round(CW * scale);
  const H = Math.round(CH * scale);
  const dpr = scale >= 1.5 ? 2 : 1;
  await send("Emulation.setDeviceMetricsOverride", {
    width: W, height: H, deviceScaleFactor: dpr, mobile: false
  });
  await send("Page.navigate", { url: pathToFileURL(harnessPath).href + `?s=${scale}` });
  // 等精灵图加载 + 首帧
  let stats = null;
  for (let i = 0; i < 60; i++) {
    await sleep(200);
    stats = await evalJs("window.__stats ? window.__stats() : null");
    if (stats && stats.opaque > 0) break;
  }
  const idleHash = await evalJs("window.__hash ? window.__hash() : 0");
  const p1 = await shot(`scale${scale}-idle.png`);

  // 逐个动作截图 + 校验画面确实变化
  const states = ["wave", "laugh", "think", "sleep"];
  const seen = {};
  for (const s of states) {
    const has = manifest.rows.some((r) => r.id === s);
    if (!has) { seen[s] = null; continue; }
    await evalJs(`window.__emit(${JSON.stringify(s)}, 100000)`);
    await sleep(700);
    const h = await evalJs("window.__hash()");
    seen[s] = h;
    await shot(`scale${scale}-${s}.png`);
  }
  report.scales[scale] = {
    window: [W, H], dpr, stats,
    idleHash,
    changed: Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v === null ? "missing" : v !== idleHash]))
  };
  console.log(`scale ${scale}: window ${W}x${H} dpr ${dpr} backing ${stats && stats.backing} opaque ${stats && stats.opaque} bbox ${stats && stats.bbox}`);
  console.log("  errors:", (stats && stats.errors) || []);
  console.log("  changed:", report.scales[scale].changed);
  if (!stats || (stats.errors || []).length) problems.push(`scale ${scale}: renderer errors`);
  for (const [id, changed] of Object.entries(report.scales[scale].changed)) {
    if (changed !== true) problems.push(`scale ${scale}: ${id} did not render`);
  }
}
// ---- 播放行为探针：pingpong 是否生效、帧序是否连续 ----
await send("Emulation.setDeviceMetricsOverride", { width: CW, height: CH, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: pathToFileURL(harnessPath).href + "?probe=1" });
await sleep(1200);
report.playback = {};
for (const id of ["idle", "drag", "angry", "sleep", "run", "jump"]) {
  const row = manifest.rows.find((r) => r.id === id);
  if (!row) continue;
  await evalJs(`window.__emit(${JSON.stringify(id)}, 0)`);
  await sleep(200);
  const samples = [];
  const dur = Math.min(3200, (row.cycleMs || 1000) * 2.2);
  for (let t = 0; t < dur; t += 60) {
    const st = await evalJs("window.__state && window.__state()");
    if (st) samples.push(st);
    await sleep(60);
  }
  let span = 0, jumps = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    span = Math.max(span, b.playPos);
    if (b.playPos === a.playPos + 1) {
      const d = Math.abs(b.frameIndex - a.frameIndex);
      const limit = b.pingpong ? 1 : 1;
      if (d > limit) jumps++;
    }
  }
  report.playback[id] = {
    pingpong: row.pingpong === true,
    frames: row.frames,
    maxPlayPos: span,
    wrappedPastForward: span >= row.frames,
    seamJumps: jumps,
    endedInIdle: samples.length ? samples[samples.length - 1].current === "idle" : null
  };
  console.log(`playback ${id}: pingpong=${row.pingpong} maxPlayPos=${span} jumps=${jumps} end=${samples[samples.length-1].current}`);
  if (jumps) problems.push(`playback ${id}: ${jumps} frame jumps`);
  if (id === "run" && row.pingpong) problems.push("playback run: pingpong must stay disabled");
}

// 菜单触发的奔跑必须在一段有限时间内回到待机，不能因为 loop=true 永久卡住。
const runRow = manifest.rows.find((row) => row.id === "run");
report.timedRun = null;
if (runRow) {
  const transientMs = Number(runRow.transientMs) || 3000;
  await evalJs(`window.__emit("run", ${transientMs})`);
  await sleep(1200);
  const held = await evalJs("window.__state && window.__state()");
  await sleep(transientMs - 1200 + 400);
  const after = await evalJs("window.__state && window.__state()");
  const ok = held?.current === "run" && after?.current === "idle";
  report.timedRun = { transientMs, held, after, ok };
  console.log(`timed run: transientMs=${transientMs} held=${held?.current} after=${after?.current} ok=${ok}`);
  if (!ok) problems.push("timed run: did not return to idle");
}

report.problems = problems;
writeFileSync(join(outDir, "verify.json"), JSON.stringify(report, null, 2));
ws.close();
chrome.kill();
console.log("wrote", join(outDir, "verify.json"));
if (problems.length) {
  console.error("PROBLEMS:");
  for (const problem of problems) console.error(" -", problem);
  process.exitCode = 1;
}
