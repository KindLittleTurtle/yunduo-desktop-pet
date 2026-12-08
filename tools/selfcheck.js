// 不开窗口的启动自检：用假的 electron 模块 require 真实的 src/main.js，
// 把 loadPet → readSettings → createWindow → createTray → 菜单模板 这一整条启动路径跑一遍。
// 目的是在没有窗口站的环境里也能抓到 "label 是 undefined" 这类只有启动时才炸的错。
// 用法：node selfcheck.js <petDir>
const Module = require("node:module");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

const petDir = path.resolve(process.argv[2] || ".");
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "petselfcheck-"));

const problems = [];
const handlers = new Map();
const appHandlers = new Map();
let windowCount = 0;
let trayCount = 0;
const trays = [];

function checkMenu(template, trail = "menu") {
  if (!Array.isArray(template)) {
    problems.push(`${trail}: template is not an array`);
    return;
  }
  template.forEach((item, i) => {
    const at = `${trail}[${i}]`;
    if (item == null) { problems.push(`${at}: item is ${item}`); return; }
    if ("label" in item && typeof item.label !== "string") {
      problems.push(`${at}: label is ${typeof item.label} (${String(item.label)})`);
    }
    if ("label" in item && item.label.trim() === "") problems.push(`${at}: label is empty`);
    // 模板字符串里混进 undefined 时，Electron 不会报错但菜单会显示成 "隐藏 undefined"
    if (typeof item.label === "string" && /undefined|NaN/.test(item.label)) problems.push(`${at}: label looks broken -> "${item.label}"`);
    if ("click" in item && typeof item.click !== "function") problems.push(`${at}: click is not a function`);
    if ("checked" in item && typeof item.checked !== "boolean") problems.push(`${at}: checked is not boolean`);
    if (item.submenu) checkMenu(item.submenu, `${at}.submenu`);
  });
}

class FakeWindow {
  constructor(options) {
    windowCount++;
    this.options = options;
    for (const key of ["width", "height", "x", "y"]) {
      if (!Number.isFinite(options[key])) problems.push(`BrowserWindow.${key} = ${options[key]}`);
    }
    if (typeof options.title !== "string") problems.push(`BrowserWindow.title = ${typeof options.title}`);
    this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height };
    this.webContents = {
      setVisualZoomLevelLimits() {},
      setZoomFactor() {},
      send(channel, payload) {
        if (payload === undefined) problems.push(`webContents.send(${channel}) payload undefined`);
      },
      once() {},
      on() {}
    };
    this.handlers = {};
  }
  loadFile(p) {
    const abs = path.resolve(p);
    if (!fs.existsSync(abs)) problems.push(`loadFile missing: ${abs}`);
  }
  once(ev, fn) { this.handlers[ev] = fn; }
  on(ev, fn) { this.handlers[ev] = fn; }
  setMenu() {}
  setAlwaysOnTop() {}
  showInactive() {}
  hide() {}
  isDestroyed() { return false; }
  getBounds() { return this.bounds; }
  setBounds(next) { this.bounds = { ...this.bounds, ...next }; }
}

class FakeTray {
  constructor(image) {
    trayCount++;
    trays.push(this);
    if (!image) problems.push("Tray constructed without image");
    this.menu = null;
  }
  setContextMenu(menu) {
    if (!menu) problems.push("tray.setContextMenu(undefined)");
    this.menu = menu;
  }
  setToolTip(tip) {
    if (typeof tip !== "string" || !tip.trim()) problems.push(`tray.setToolTip(${typeof tip}: ${String(tip)})`);
  }
  on() {}
}

const electron = {
  app: {
    getPath: () => userData,
    getName: () => "selfcheck",
    getVersion: () => "1.3.0-pre-selfcheck",
    isPackaged: false,
    whenReady: () => Promise.resolve(),
    on(event, handler) { appHandlers.set(event, handler); },
    quit() {},
    dock: { hide() {} }
  },
  BrowserWindow: FakeWindow,
  Menu: {
    buildFromTemplate(template) {
      checkMenu(template);
      return { popup() {}, template };
    }
  },
  Tray: FakeTray,
  ipcMain: {
    handle(channel, fn) { handlers.set(channel, fn); },
    on(channel, fn) { handlers.set(channel, fn); }
  },
  dialog: {
    showErrorBox(title, message) {
      problems.push(`showErrorBox("${title}", "${message}")`);
    }
  },
  screen: {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getCursorScreenPoint: () => ({ x: 0, y: 0 })
  },
  powerMonitor: {
    getSystemIdleTime: () => 0
  },
  safeStorage: {
    isEncryptionAvailable: () => false
  },
  nativeImage: {
    createFromPath(p) {
      if (!fs.existsSync(p)) problems.push(`tray image missing: ${p}`);
      return { isEmpty: () => !fs.existsSync(p) };
    },
    createEmpty: () => ({})
  },
  shell: { showItemInFolder() {} }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "electron") return electron;
  return originalLoad.call(this, request, parent, isMain);
};

require(path.join(petDir, "src", "main.js"));

setTimeout(() => {
  const required = [
    "pet:get-initial-state",
    "pet:begin-drag",
    "pet:move-drag",
    "pet:end-drag",
    "pet:show-context-menu",
    "pet:open-folder",
    "pet:interaction",
    "update:cancel",
    "ai:get-settings",
    "ai:save-settings",
    "ai:test",
    "speech:continue-topic",
    "chat:get-history",
    "chat:send",
    "chat:clear",
    "chat:open-output",
    "schedule:list",
    "schedule:create",
    "schedule:cancel"
  ];
  for (const ch of required) if (!handlers.has(ch)) problems.push(`ipc handler missing: ${ch}`);
  const onAllClosed = appHandlers.get("window-all-closed");
  if (!onAllClosed) {
    problems.push("app handler missing: window-all-closed");
  } else {
    try {
      // Electron 不会给 window-all-closed 传 event；托盘应用只需拦截默认退出。
      onAllClosed();
    } catch (error) {
      problems.push(`window-all-closed threw: ${error.message}`);
    }
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(petDir, "assets", "pet.json"), "utf8"));
  const run = manifest.rows.find((row) => row.id === "run");
  if (!run) problems.push("run action missing");
  if (run?.pingpong) problems.push("run action must not pingpong");
  if (!(Number(run?.transientMs) > 0)) problems.push("run action needs a finite transientMs");
  const trayMenu = trays[0] && trays[0].menu && trays[0].menu.template;
  const mirrorMenu = Array.isArray(trayMenu)
    ? trayMenu.find((item) => item.label === "下载镜像")
    : null;
  const aiMenu = Array.isArray(trayMenu)
    ? trayMenu.find((item) => item.label === "AI 互动")
    : null;
  if (!aiMenu || !Array.isArray(aiMenu.submenu) || !aiMenu.submenu.some((item) => item.label === "AI 互动设置…")) {
    problems.push("tray menu missing AI settings");
  }
  if (!aiMenu?.submenu?.some((item) => item.label === "和云朵聊天…")) {
    problems.push("tray menu missing chat");
  }
  if (!aiMenu?.submenu?.some((item) => item.label === "继续刚才的话题…")) {
    problems.push("tray menu missing continue speech topic");
  }
  const scheduleMenu = Array.isArray(trayMenu)
    ? trayMenu.find((item) => item.label === "日程与系统")
    : null;
  if (!scheduleMenu?.submenu?.some((item) => item.label === "管理日程…")) {
    problems.push("tray menu missing schedule manager");
  }
  if (!mirrorMenu || !Array.isArray(mirrorMenu.submenu)) {
    problems.push("tray menu missing update download mirrors");
  } else {
    const ghfast = mirrorMenu.submenu.find((item) => item.label === "ghfast.top");
    if (!ghfast || !ghfast.click) problems.push("mirror menu missing ghfast.top");
    else {
      ghfast.click();
      const saved = JSON.parse(fs.readFileSync(path.join(userData, "settings.json"), "utf8"));
      if (saved.downloadMirror !== "ghfast") problems.push("mirror choice was not persisted");
      if (saved.ai?.model !== "deepseek-flash") problems.push("AI default model missing");
      if (saved.ai?.proactiveMinutes !== 2) problems.push("AI proactive interval missing");
    }
  }
  console.log(`window created: ${windowCount}, tray created: ${trayCount}, ipc handlers: ${handlers.size}`);
  if (problems.length) {
    console.log("PROBLEMS:");
    for (const p of problems) console.log(" -", p);
    process.exitCode = 1;
  } else {
    console.log("OK: 启动路径无问题");
  }
  process.exit(process.exitCode || 0);
}, 400);
