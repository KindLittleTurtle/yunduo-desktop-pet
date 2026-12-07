const { app, BrowserWindow, Menu, Tray, ipcMain, dialog, screen, nativeImage, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');
const PET_JSON_PATH = path.join(ASSETS_DIR, 'pet.json');
const SPRITESHEET_PATH = path.join(ASSETS_DIR, 'spritesheet.webp');
const TRAY_ICON_PATH = path.join(ASSETS_DIR, 'tray.png');

const SCALE_MIN = 0.5;
const SCALE_MAX = 2.5;
const SCALE_STEP = 0.1;

function clampScale(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 1;
  const snapped = Math.round(v / SCALE_STEP) * SCALE_STEP;
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(snapped * 100) / 100));
}

// portable userdata：把 settings/log/缓存放在宠物目录里，
// 避免 %APPDATA% 里的残留 profile 让 Electron 启动即崩溃（0xC0000005），
// 也方便整个文件夹拷到别的机器。目录不可写时静默回落到默认位置。
try {
  const portable = path.join(__dirname, '..', 'userdata');
  fs.mkdirSync(portable, { recursive: true });
  fs.accessSync(portable, fs.constants.W_OK);
  app.setPath('userData', portable);
} catch {}

// 启动日志：桌面双击时看不到控制台，所以同时写一份到 userData，
// 出问题时把 pet-startup.log 发出来就能定位。
let logPath = null;
function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map((a) => (a && a.stack) || String(a)).join(' ')}`;
  try {
    console.log(line);
  } catch {}
  try {
    if (!logPath) {
      const dir = app.getPath('userData');
      fs.mkdirSync(dir, { recursive: true });
      logPath = path.join(dir, 'pet-startup.log');
    }
    fs.appendFileSync(logPath, line + '\n');
  } catch {}
}

let mainWindow = null;
let tray = null;
let settings = null;
let dragState = null;
let isQuitting = false;
let pet = null;

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function cell() {
  return pet.cell;
}

function defaultBounds(scale) {
  const display = screen.getPrimaryDisplay();
  const area = display.workArea;
  return {
    x: Math.round(area.x + area.width - cell().w * scale - 80),
    y: Math.round(area.y + area.height - cell().h * scale - 80)
  };
}

function readSettings() {
  const defaults = { scale: 1, alwaysOnTop: true, hidden: false, bounds: null };
  try {
    const parsed = JSON.parse(fs.readFileSync(getSettingsPath(), 'utf8'));
    return {
      ...defaults,
      ...parsed,
      scale: clampScale(parsed.scale),
      alwaysOnTop: typeof parsed.alwaysOnTop === 'boolean' ? parsed.alwaysOnTop : true,
      hidden: typeof parsed.hidden === 'boolean' ? parsed.hidden : false
    };
  } catch {
    return defaults;
  }
}

let settingsWarned = false;
function saveSettings() {
  if (!settings) return;
  // 有些环境（受管账户、只读漫游目录）不允许写 APPDATA；
  // 设置存不下来不该让拖拽/缩放直接报错，降级为仅内存生效。
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(getSettingsPath(), JSON.stringify(settings, null, 2));
    settingsWarned = false;
  } catch (error) {
    if (!settingsWarned) {
      settingsWarned = true;
      log('settings not writable, keeping in memory', error.message);
    }
  }
}

function windowSize() {
  return {
    width: Math.round(cell().w * settings.scale),
    height: Math.round(cell().h * settings.scale)
  };
}

function normalizeBounds(bounds) {
  const size = windowSize();
  if (!bounds || !Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)) {
    return { ...defaultBounds(settings.scale), ...size };
  }
  return { x: Math.round(bounds.x), y: Math.round(bounds.y), ...size };
}

function enforceWindowSize() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getBounds();
  const size = windowSize();
  if (bounds.width !== size.width || bounds.height !== size.height) {
    mainWindow.setBounds({ x: bounds.x, y: bounds.y, ...size });
  }
}

function loadPet() {
  if (!fs.existsSync(PET_JSON_PATH)) throw new Error(`缺少 ${PET_JSON_PATH}`);
  if (!fs.existsSync(SPRITESHEET_PATH)) throw new Error(`缺少 ${SPRITESHEET_PATH}`);
  pet = JSON.parse(fs.readFileSync(PET_JSON_PATH, 'utf8'));
  if (!pet.cell || !Array.isArray(pet.rows) || !pet.rows.length) {
    throw new Error('pet.json 格式不正确：需要 cell 与 rows');
  }
  // 老清单里只有 name，没有 displayName；Tray.setToolTip / BrowserWindow.title
  // 收到 undefined 会直接抛 "conversion failure from undefined"，所以在入口统一兜底。
  pet.displayName = pet.displayName || pet.name || '桌面宠物';
  return pet;
}

function emitSettings() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('settings-updated', {
    scale: settings.scale,
    alwaysOnTop: settings.alwaysOnTop,
    hidden: settings.hidden
  });
}

function setWindowVisibility(visible) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  settings.hidden = !visible;
  if (visible) {
    // Windows 的「显示桌面」会把窗口最小化；只 showInactive() 不会还原，
    // 托盘菜单里点「显示 云朵」就会看起来毫无反应。先把最小化状态还原。
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.showInactive();
    mainWindow.moveTop();
  } else {
    mainWindow.hide();
  }
  saveSettings();
  updateTrayMenu();
  emitSettings();
}

function setScale(scale) {
  const next = clampScale(scale);
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (settings.scale === next) return;
  const bounds = mainWindow.getBounds();
  settings.scale = next;
  mainWindow.setBounds({ x: bounds.x, y: bounds.y, ...windowSize() });
  settings.bounds = mainWindow.getBounds();
  saveSettings();
  updateTrayMenu();
  emitSettings();
}

let scalePanel = null;

function openScalePanel() {
  if (scalePanel && !scalePanel.isDestroyed()) {
    scalePanel.show();
    scalePanel.focus();
    return;
  }
  scalePanel = new BrowserWindow({
    width: 300,
    height: 128,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  scalePanel.setMenu(null);
  scalePanel.loadFile(path.join(__dirname, 'renderer', 'scale.html'));
  scalePanel.on('closed', () => { scalePanel = null; });
  scalePanel.webContents.on('did-finish-load', () => {
    scalePanel.webContents.send('scale-changed', settings.scale);
  });
}

function setAlwaysOnTop(enabled) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  settings.alwaysOnTop = enabled;
  mainWindow.setAlwaysOnTop(enabled, enabled ? 'screen-saver' : 'normal');
  saveSettings();
  updateTrayMenu();
  emitSettings();
}

function playState(state, transientMs) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('play-state', { state, transientMs });
}

function resetPosition() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setBounds(normalizeBounds(defaultBounds(settings.scale)));
  settings.bounds = mainWindow.getBounds();
  settings.hidden = false;
  mainWindow.showInactive();
  saveSettings();
  updateTrayMenu();
  emitSettings();
}

function buildMenuTemplate(isTrayMenu) {
  const name = pet.displayName;
  const actionRows = pet.rows.filter((row) => row.menu !== false);
  return [
    { label: settings.hidden ? `显示 ${name}` : `隐藏 ${name}`, click: () => setWindowVisibility(settings.hidden) },
    { label: '始终置顶', type: 'checkbox', checked: settings.alwaysOnTop, click: (item) => setAlwaysOnTop(item.checked) },
    { type: 'separator' },
    { label: `显示大小…（当前 ${Math.round(settings.scale * 100)}%）`, click: () => openScalePanel() },
    {
      label: '动作',
      submenu: actionRows.map((row) => ({
        label: row.label,
        click: () => playState(row.id, row.transientMs || 0)
      }))
    },
    { label: '回到右下角', click: resetPosition },
    { type: 'separator' },
    { label: isTrayMenu ? `退出 ${name}` : '退出', click: () => { isQuitting = true; app.quit(); } }
  ];
}

function popupPetMenu() {
  Menu.buildFromTemplate(buildMenuTemplate(false)).popup({ window: mainWindow });
}

function updateTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate(buildMenuTemplate(true)));
}

function createTray() {
  const image = nativeImage.createFromPath(TRAY_ICON_PATH);
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image);
  tray.setToolTip(pet.displayName);
  tray.on('click', () => setWindowVisibility(settings.hidden));
  updateTrayMenu();
}

function createWindow() {
  const bounds = normalizeBounds(settings.bounds);
  mainWindow = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: settings.alwaysOnTop,
    backgroundColor: '#00000000',
    icon: TRAY_ICON_PATH,
    title: pet.displayName,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.setMenu(null);
  mainWindow.setAlwaysOnTop(settings.alwaysOnTop, settings.alwaysOnTop ? 'screen-saver' : 'normal');
  mainWindow.webContents.setVisualZoomLevelLimits(1, 1);
  mainWindow.webContents.setZoomFactor(1);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  if (process.env.YUNDUO_PET_SMOKE_TEST === '1') {
    mainWindow.webContents.once('did-finish-load', () => console.log('PET_SMOKE_LOADED'));
    mainWindow.once('ready-to-show', () => {
      console.log('PET_SMOKE_READY');
      setTimeout(() => { isQuitting = true; app.quit(); }, 600);
    });
  }

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => log('did-fail-load', code, desc, url));
  mainWindow.webContents.once('did-finish-load', () => {
    log('did-finish-load');
    if (!settings.hidden && !mainWindow.isDestroyed()) mainWindow.showInactive();
    if (process.argv.includes('--self-test')) {
      log('SELF-TEST OK');
      setTimeout(() => app.exit(0), 1500);
    }

    // 交互回归：--test-click <报告文件>，模拟单击/双击后读渲染进程状态
    const ti = process.argv.indexOf('--test-click');
    if (ti >= 0) {
      const out = process.argv[ti + 1] || 'click-report.json';
      const script = `(async () => {
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        const cv = document.querySelector('canvas');
        const r = cv.getBoundingClientRect();
        const x = r.x + r.width / 2, y = r.y + r.height * 0.55;
        const ev = (t, extra = {}) => cv.dispatchEvent(new PointerEvent(t, Object.assign({
          bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse',
          clientX: x, clientY: y, screenX: x, screenY: y, button: 0, buttons: t === 'pointerdown' ? 1 : 0
        }, extra)));
        const tap = async () => { ev('pointerdown'); await sleep(25); ev('pointerup'); };
        const out = { before: window.__state() };
        await tap(); await sleep(120); out.single = window.__state();
        await sleep(700);
        await tap(); await sleep(60); await tap(); await sleep(160);
        out.double = window.__state();
        await sleep(1500); out.after = window.__state();
        return JSON.stringify(out);
      })()`;
      mainWindow.webContents.executeJavaScript(script, true)
        .then((res) => { log('CLICK-TEST ' + res); require('fs').writeFileSync(out, res); app.exit(0); })
        .catch((err) => { log('CLICK-TEST ERR ' + err.message); app.exit(2); });
    }
  });

  mainWindow.once('ready-to-show', () => {
    log('ready-to-show', `hidden=${settings.hidden}`);
    if (settings.hidden) mainWindow.hide();
    else mainWindow.showInactive();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      setWindowVisibility(false);
      return;
    }
    settings.bounds = mainWindow.getBounds();
    saveSettings();
  });

  mainWindow.on('moved', () => {
    if (!dragState && mainWindow && !mainWindow.isDestroyed()) {
      enforceWindowSize();
      settings.bounds = mainWindow.getBounds();
      saveSettings();
    }
  });

  mainWindow.on('resize', enforceWindowSize);

  // 与「显示桌面」/任务栏最小化保持同步：窗口被系统最小化时，托盘菜单应显示「显示 云朵」
  mainWindow.on('minimize', () => {
    if (!settings.hidden) {
      settings.hidden = true;
      saveSettings();
      updateTrayMenu();
    }
  });
  mainWindow.on('restore', () => {
    if (settings.hidden) {
      settings.hidden = false;
      saveSettings();
      updateTrayMenu();
    }
  });
  mainWindow.on('show', () => {
    if (settings.hidden) {
      settings.hidden = false;
      saveSettings();
      updateTrayMenu();
    }
  });
}

ipcMain.handle('pet:get-initial-state', () => ({ ...pet, scale: settings.scale }));

ipcMain.handle('pet:begin-drag', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  dragState = { screenX: cursor.x, screenY: cursor.y, bounds: mainWindow.getBounds() };
  enforceWindowSize();
});

ipcMain.handle('pet:move-drag', () => {
  if (!mainWindow || !dragState || mainWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const nextX = Math.round(dragState.bounds.x + cursor.x - dragState.screenX);
  const nextY = Math.round(dragState.bounds.y + cursor.y - dragState.screenY);
  mainWindow.setBounds({ x: nextX, y: nextY, ...windowSize() });
});

ipcMain.handle('pet:end-drag', () => {
  if (!mainWindow || mainWindow.isDestroyed()) { dragState = null; return; }
  dragState = null;
  enforceWindowSize();
  settings.bounds = mainWindow.getBounds();
  saveSettings();
});

ipcMain.handle('pet:set-scale', (_event, value) => {
  setScale(value);
  return settings.scale;
});
ipcMain.handle('pet:close-scale-panel', () => {
  if (scalePanel && !scalePanel.isDestroyed()) scalePanel.close();
});
ipcMain.handle('pet:show-context-menu', () => popupPetMenu());
ipcMain.handle('pet:open-folder', () => shell.showItemInFolder(PET_JSON_PATH));

process.on('uncaughtException', (error) => {
  log('uncaughtException', error);
  try {
    dialog.showErrorBox('桌面宠物 运行出错', error.message);
  } catch {}
});

app.whenReady().then(() => {
  log('whenReady', `electron=${process.versions.electron}`, `chrome=${process.versions.chrome}`,
    `platform=${process.platform}`, `cwd=${process.cwd()}`, `resources=${process.resourcesPath}`,
    `RUN_AS_NODE=${process.env.ELECTRON_RUN_AS_NODE || ''}`);
  if (process.platform === 'darwin' && app.dock) app.dock.hide();
  try {
    loadPet();
    settings = readSettings();
    log('pet loaded', pet.displayName, `rows=${pet.rows.length}`, `scale=${settings.scale}`, `hidden=${settings.hidden}`);
    createWindow();
    log('window created');
    createTray();
    log('tray created');
  } catch (error) {
    log('startup failed', error);
    dialog.showErrorBox(`${pet?.displayName || '桌面宠物'} 启动失败`, error.message);
    app.quit();
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      loadPet();
      settings = readSettings();
      createWindow();
    } else {
      setWindowVisibility(true);
    }
  });
});

app.on('before-quit', () => { isQuitting = true; });
app.on('window-all-closed', (event) => { event.preventDefault(); });