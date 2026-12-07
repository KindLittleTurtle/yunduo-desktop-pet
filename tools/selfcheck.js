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
let windowCount = 0;
let trayCount = 0;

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
    whenReady: () => Promise.resolve(),
    on() {},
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
  ipcMain: { handle(channel, fn) { handlers.set(channel, fn); } },
  dialog: {
    showErrorBox(title, message) {
      problems.push(`showErrorBox("${title}", "${message}")`);
    }
  },
  screen: {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getCursorScreenPoint: () => ({ x: 0, y: 0 })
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
  const required = ["pet:get-initial-state", "pet:begin-drag", "pet:move-drag", "pet:end-drag", "pet:show-context-menu", "pet:open-folder"];
  for (const ch of required) if (!handlers.has(ch)) problems.push(`ipc handler missing: ${ch}`);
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