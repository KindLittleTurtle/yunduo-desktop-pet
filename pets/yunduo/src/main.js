const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  ipcMain,
  dialog,
  screen,
  nativeImage,
  shell,
  safeStorage,
  powerMonitor,
  Notification,
  clipboard,
  globalShortcut
} = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  checkForUpdates: checkGitHubUpdates,
  resolveExpectedSha256,
  downloadAsset,
  buildDownloadUrls,
  DOWNLOAD_MIRRORS
} = require('./updater');
const {
  DEFAULT_BASE_URL: DEFAULT_AI_BASE_URL,
  DEFAULT_MODEL: DEFAULT_AI_MODEL,
  normalizeBaseUrl: normalizeAiBaseUrl,
  categorizeProcess,
  outputTextFromPayload,
  parseWalkReply, walkLine, ChatPause, chatBubbleText,
  createInteraction: createAiInteraction,
  createChatInteraction: createAiChatInteraction,
  requestResponse: requestAiResponse
} = require('./ai-interaction');
const { executeOfficeTool } = require('./office-harness');
const { ScheduleService } = require('./schedule-service');
const { modelSettings, checkedModel, roleSettings, userCall } = require('./model-settings');
const { readAttachment, chatAttachments } = require('./chat-attachments');
const preferences = require('./preferences');

const ROOT_DIR = path.join(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');
const PET_JSON_PATH = path.join(ASSETS_DIR, 'pet.json');
const SPRITESHEET_PATH = path.join(ASSETS_DIR, 'spritesheet.webp');
const TRAY_ICON_PATH = path.join(ASSETS_DIR, 'tray.png');

const SCALE_MIN = 0.5;
const SCALE_MAX = 2.5;
const SCALE_STEP = 0.05;
const UPDATE_REPO = 'KindLittleTurtle/yunduo-desktop-pet';
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const AI_COOLDOWN_MS = 15_000;
const SPEECH_WIDTH = 360;
const SPEECH_HEIGHT = 160;

function clampScale(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 1;
  const snapped = Math.round(v / SCALE_STEP) * SCALE_STEP;
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(snapped * 100) / 100));
}

// 安装版固定使用稳定的可写数据目录；便携版继续把数据放在应用目录。
let installedMode = false;
try {
  const markerPath = path.join(__dirname, '..', 'install-mode.json');
  const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
  installedMode = marker.installed === true;
} catch {}
try {
  if (process.env.YUNDUO_USER_DATA) {
    fs.mkdirSync(process.env.YUNDUO_USER_DATA, { recursive: true });
    app.setPath('userData', path.resolve(process.env.YUNDUO_USER_DATA));
  } else if (installedMode) {
    const stableData = path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'YunduoPet', 'userdata');
    fs.mkdirSync(stableData, { recursive: true });
    app.setPath('userData', stableData);
  } else {
    const portable = path.join(__dirname, '..', 'userdata');
    fs.mkdirSync(portable, { recursive: true });
    fs.accessSync(portable, fs.constants.W_OK);
    app.setPath('userData', portable);
  }
} catch {}

const primaryInstance = app.requestSingleInstanceLock?.() !== false;
if (!primaryInstance) app.quit();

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
let restoreChip = null;
let settings = null;
let dragState = null;
let isQuitting = false;
let pet = null;
let updateWindow = null;
let pendingUpdateStatus = null;
let updateBusy = false;
let updateAbortController = null;
let availableUpdate = null;
let speechWindow = null;
let speechHideTimer = null;
let pendingSpeech = null;
let lastSpeechTopic = null;
let aiSettingsWindow = null;
let chatWindow = null;
let panelWindow = null;
let chatHistory = [];
let chatMemory = [];
let chatBusy = false;
const chatPause = new ChatPause(() => chatBusy || Boolean(chatWindow?.isFocused()));

function enterChat(message = false) {
  if (message) chatPause.message();
  else chatPause.enter();
  if (['idle', 'roam'].includes(lastSpeechTopic?.event)) hideSpeech();
}
let preferenceStore = preferences.emptyStore();
let scheduleWindow = null;
let scheduleService = null;
let scheduleTimer = null;
let aiBusy = false;
let lastAiInteractionAt = 0;
let lastForegroundCategory = '使用电脑';
let aiContextTimer = null;
let aiProactiveTimer = null;
let aiContextPolling = false;
let nextRoamAt = 0;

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
  const defaults = {
    scale: 1,
    alwaysOnTop: true,
    hidden: false,
    bounds: null,
    updateRepo: UPDATE_REPO,
    lastUpdateCheckAt: 0,
    downloadMirror: 'auto',
    ai: {
      enabled: false,
      baseUrl: DEFAULT_AI_BASE_URL,
      model: DEFAULT_AI_MODEL,
      userName: '',
      apiKeyEnc: '',
      shareContext: false,
      proactive: false,
      proactiveMinutes: 2,
      autoInteract: true,
      roam: false,
      ...modelSettings(),
      ...roleSettings()
    }
  };
  try {
    const parsed = JSON.parse(fs.readFileSync(getSettingsPath(), 'utf8'));
    const parsedAi = parsed.ai && typeof parsed.ai === 'object' ? parsed.ai : {};
    return {
      ...defaults,
      ...parsed,
      scale: clampScale(parsed.scale),
      alwaysOnTop: typeof parsed.alwaysOnTop === 'boolean' ? parsed.alwaysOnTop : true,
      hidden: typeof parsed.hidden === 'boolean' ? parsed.hidden : false,
      updateRepo: validUpdateRepo(parsed.updateRepo) || UPDATE_REPO,
      lastUpdateCheckAt: Number(parsed.lastUpdateCheckAt) || 0,
      downloadMirror: ['auto', 'direct', 'ghfast', 'ghproxy', 'ghproxyNet'].includes(parsed.downloadMirror)
        ? parsed.downloadMirror
        : 'auto',
      ai: {
        enabled: parsedAi.enabled === true,
        baseUrl: typeof parsedAi.baseUrl === 'string' && parsedAi.baseUrl.trim()
          ? parsedAi.baseUrl.trim()
          : DEFAULT_AI_BASE_URL,
        model: Object.prototype.hasOwnProperty.call(parsedAi, 'model')
          ? (typeof parsedAi.model === 'string' ? parsedAi.model.trim() : '')
          : DEFAULT_AI_MODEL,
        ...roleSettings(parsedAi),
        ...modelSettings(parsedAi),
        autoInteract: parsedAi.autoInteract !== false,
        roam: parsedAi.roam === true,
        apiKeyEnc: typeof parsedAi.apiKeyEnc === 'string' ? parsedAi.apiKeyEnc : '',
        shareContext: parsedAi.shareContext === true,
        proactive: parsedAi.proactive === true,
        proactiveMinutes: Math.min(30, Math.max(1, Number(parsedAi.proactiveMinutes) || 2))
      }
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
    autoInteract: settings.ai.autoInteract,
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
    mainWindow.setSkipTaskbar?.(true);
  } else if (globalShortcut && !hasTrayEntry()) {
    mainWindow.setSkipTaskbar(false);
    mainWindow.minimize();
    hideSpeech();
  } else {
    mainWindow.hide();
    hideSpeech();
  }
  saveSettings();
  updateTrayMenu();
  emitSettings();
  updateRestoreChip();
}

function hasTrayEntry() {
  if (process.platform !== 'win32') return Boolean(tray);
  try { return Boolean(tray?.getBounds().width); } catch { return false; }
}

function updateRestoreChip() {
  if (!settings?.hidden || hasTrayEntry()) {
    if (restoreChip && !restoreChip.isDestroyed()) restoreChip.hide();
    return;
  }
  if (!restoreChip || restoreChip.isDestroyed()) {
    const work = screen.getPrimaryDisplay().workArea;
    restoreChip = new BrowserWindow({ x: work.x + work.width - 150, y: work.y + 18, width: 132, height: 44,
      frame: false, skipTaskbar: true, resizable: false, alwaysOnTop: true, show: false, backgroundColor: '#252930',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
    });
    restoreChip.loadFile(path.join(__dirname, 'renderer', 'restore.html'));
  }
  restoreChip.showInactive();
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
  reuseWindow(scalePanel);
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

function updateWorkDir() {
  const base = process.env.LOCALAPPDATA || app.getPath('appData');
  return path.join(base, 'YunduoPet', 'updates');
}

function updateLayoutInfo() {
  const exeDir = path.dirname(process.execPath);
  if (fs.existsSync(path.join(exeDir, 'resources', 'app.asar'))) {
    return { layout: 'builder', targetRoot: exeDir };
  }
  const wrapped = path.basename(exeDir).toLowerCase() === 'runtime';
  return {
    layout: wrapped ? 'wrapped' : 'single',
    targetRoot: wrapped ? path.dirname(exeDir) : exeDir
  };
}

function findUpdateBackups() {
  if (!app.isPackaged) return [];
  const current = updateLayoutInfo();
  const parent = path.dirname(current.targetRoot);
  const prefix = `${path.basename(current.targetRoot)}.backup-`;
  try {
    return fs.readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix))
      .map((entry) => path.join(parent, entry.name));
  } catch {
    return [];
  }
}

function directorySize(dir) {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) total += directorySize(target);
      else if (entry.isFile()) {
        try { total += fs.statSync(target).size; } catch {}
      }
    }
  } catch {}
  return total;
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function cleanupUpdateBackups() {
  const backups = findUpdateBackups();
  if (!backups.length) {
    await showMessageBox({
      type: 'info',
      title: '清理更新备份',
      message: '没有需要清理的更新备份',
      buttons: ['知道了']
    });
    return;
  }
  const size = backups.reduce((sum, dir) => sum + directorySize(dir), 0);
  const choice = await showMessageBox({
    type: 'warning',
    title: '清理更新备份',
    message: `删除 ${backups.length} 份旧版本备份？`,
    detail: `可释放约 ${formatBytes(size)}。当前版本、动作素材和 userdata 不会被删除。`,
    buttons: ['删除备份', '取消'],
    defaultId: 1,
    cancelId: 1,
    noLink: true
  });
  if (choice.response !== 0) return;
  let removed = 0;
  for (const dir of backups) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      removed += 1;
    } catch (error) {
      log('remove update backup failed', dir, error.message);
    }
  }
  await showMessageBox({
    type: removed === backups.length ? 'info' : 'warning',
    title: '清理更新备份',
    message: removed === backups.length
      ? `已清理 ${removed} 份备份，释放约 ${formatBytes(size)}`
      : `已清理 ${removed}/${backups.length} 份备份，部分文件可能仍被占用`,
    buttons: ['知道了']
  });
}

function sendUpdateStatus(payload) {
  pendingUpdateStatus = payload;
  if (!updateWindow || updateWindow.isDestroyed()) return;
  updateWindow.webContents.send('update-status', payload);
}

function openUpdateWindow(payload) {
  if (updateWindow && !updateWindow.isDestroyed()) {
    updateWindow.show();
    updateWindow.focus();
    if (payload) sendUpdateStatus(payload);
    return;
  }
  updateWindow = new BrowserWindow({
    width: 430,
    height: 178,
    parent: mainWindow || undefined,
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
  updateWindow.setMenu(null);
  updateWindow.loadFile(path.join(__dirname, 'renderer', 'update.html'));
  updateWindow.webContents.on('did-finish-load', () => {
    if (pendingUpdateStatus && updateWindow && !updateWindow.isDestroyed()) {
      updateWindow.webContents.send('update-status', pendingUpdateStatus);
    }
  });
  updateWindow.on('closed', () => { updateWindow = null; });
  if (payload) sendUpdateStatus(payload);
}

function closeUpdateWindow() {
  if (updateWindow && !updateWindow.isDestroyed()) updateWindow.close();
  updateWindow = null;
  pendingUpdateStatus = null;
}

function updateMenuLabel() {
  if (updateBusy) return '正在检查更新…';
  if (availableUpdate) return `检查更新…（发现 v${availableUpdate.latestVersion}）`;
  return '检查更新…';
}

function setDownloadMirror(mode) {
  settings.downloadMirror = mode;
  saveSettings();
  updateTrayMenu();
}

function openReleasePage(url) {
  if (!url) return;
  shell.openExternal(url).catch((error) => log('open release page failed', error.message));
}

function showMessageBox(options) {
  return mainWindow && !mainWindow.isDestroyed()
    ? dialog.showMessageBox(mainWindow, options)
    : dialog.showMessageBox(options);
}

async function promptInstallUpdate(result) {
  const notes = String(result.release.body || '').trim();
  const detail = [
    `当前版本：v${result.currentVersion}`,
    `最新版本：v${result.latestVersion}`,
    '',
    notes ? notes.slice(0, 1400) : '发布页没有提供更新说明。'
  ].join('\n');
  const options = {
    type: 'info',
    title: '发现新版本',
    message: `云朵 v${result.latestVersion} 已发布`,
    detail,
    buttons: ['下载并更新', '打开发布页', '稍后'],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  };
  const choice = await showMessageBox(options);
  if (choice.response === 1) {
    openReleasePage(result.releaseUrl);
    return;
  }
  if (choice.response === 0) {
    if (result.nativeInstaller) await downloadNativeUpdate(result);
    else await downloadAndApplyUpdate(result);
  }
}

function validUpdateRepo(value) {
  const repo = String(value || '').trim();
  return /^[\w-]+\/[\w.-]+$/.test(repo) ? repo : '';
}

async function downloadNativeUpdate(result) {
  const asset = result.asset;
  const expectedSha256 = await resolveExpectedSha256({ asset, release: result.release });
  const folder = fs.mkdtempSync(path.join(app.getPath('temp'), 'yunduo-update-'));
  const destination = path.join(folder, path.basename(asset.name));
  const urls = buildDownloadUrls(asset.browser_download_url, settings.downloadMirror);
  const controller = new AbortController();
  updateAbortController = controller;
  const timeout = setTimeout(() => controller.abort(), 180_000);
  let retained = false;
  try {
    openUpdateWindow({ title: '下载更新', status: '正在下载并验证 SHA256…', cancellable: true });
    let lastError;
    for (const url of urls) {
      try {
        await downloadAsset({ asset, url, destination, expectedSha256, signal: controller.signal,
          onProgress: ({ percent }) => sendUpdateStatus({ title: '下载更新', status: '正在下载更新', percent, cancellable: true }),
        });
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        if (controller.signal.aborted) break;
      }
    }
    if (lastError || !fs.existsSync(destination)) throw lastError || new Error('没有可用的下载源');
    closeUpdateWindow();
    const choice = await showMessageBox({ type: 'info', title: '已验证更新包', message: `打开 ${asset.name} 安装更新？`,
      buttons: ['打开更新包', '稍后'], defaultId: 0, cancelId: 1 });
    if (choice.response !== 0) return;
    if (process.platform === 'linux' && /\.AppImage$/i.test(destination)) {
      fs.chmodSync(destination, 0o700);
      const child = spawn(destination, [], { detached: true, stdio: 'ignore' });
      await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      child.unref();
    } else {
      const error = await shell.openPath(destination);
      if (error) throw new Error(error);
    }
    retained = true;
    if (process.platform === 'win32' || /\.AppImage$/i.test(destination)) app.quit();
  } finally {
    clearTimeout(timeout);
    updateAbortController = null;
    closeUpdateWindow();
    if (!retained) fs.rmSync(folder, { recursive: true, force: true });
  }
}

function downloadSourceLabel(url) {
  for (const mirror of Object.values(DOWNLOAD_MIRRORS)) {
    if (url.startsWith(mirror.prefix)) return mirror.label;
  }
  try { return new URL(url).hostname; } catch { return '下载源'; }
}

async function performUpdateCheck({ manual = false } = {}) {
  if (updateBusy) return;
  updateBusy = true;
  updateTrayMenu();
  if (manual) {
    openUpdateWindow({
      title: '检查更新',
      status: '正在连接 GitHub，获取最新 Release…',
      cancellable: false
    });
  }

  try {
    const nativeInstaller = process.platform !== 'win32' || updateLayoutInfo().layout === 'builder';
    const result = await checkGitHubUpdates({
      currentVersion: app.getVersion(),
      repo: settings.updateRepo || UPDATE_REPO,
      platform: process.platform,
      arch: process.arch,
      installer: nativeInstaller,
    });
    result.nativeInstaller = nativeInstaller;
    settings.lastUpdateCheckAt = Date.now();
    saveSettings();
    availableUpdate = result.updateAvailable ? result : null;
    updateTrayMenu();

    if (!result.updateAvailable) {
      if (manual) {
        closeUpdateWindow();
        await showMessageBox({
          type: 'info',
          title: '检查更新',
          message: `当前已是最新版本 v${app.getVersion()}`,
          buttons: ['知道了']
        });
      }
      return;
    }
    if (!result.asset) throw new Error(`v${result.latestVersion} 没有当前平台的可用安装资产`);

    if (!app.isPackaged) {
      if (manual) {
        closeUpdateWindow();
        const choice = await showMessageBox({
          type: 'info',
          title: '发现新版本',
          message: `GitHub 最新版本为 v${result.latestVersion}`,
          detail: '当前正在从源码运行，不能自动替换源文件。可以前往 Release 页面手动更新。',
          buttons: ['打开发布页', '稍后'],
          defaultId: 0,
          cancelId: 1,
          noLink: true
        });
        if (choice.response === 0) openReleasePage(result.releaseUrl);
      }
      return;
    }

    if (manual) {
      closeUpdateWindow();
      await promptInstallUpdate(result);
    }
  } catch (error) {
    log('update check failed', error);
    closeUpdateWindow();
    if (manual) dialog.showErrorBox('检查更新失败', error.message);
  } finally {
    updateBusy = false;
    updateTrayMenu();
  }
}

async function downloadAndApplyUpdate(result) {
  if (!app.isPackaged) throw new Error('源码模式不支持自动安装更新');
  if (process.platform !== 'win32' || updateLayoutInfo().layout === 'builder') {
    throw new Error('当前安装包不支持原位自动更新');
  }
  if (!result.asset) throw new Error('没有可用的更新包');
  const current = updateLayoutInfo();
  const expectedSha256 = await resolveExpectedSha256({
    asset: result.asset,
    release: result.release
  });
  const work = path.join(updateWorkDir(), result.latestVersion);
  const zipPath = path.join(work, result.asset.name);
  fs.mkdirSync(work, { recursive: true });

  openUpdateWindow({
    title: `更新到 v${result.latestVersion}`,
    status: '准备下载 Windows x64 更新包…',
    percent: 0,
    received: 0,
    cancellable: true
  });
  updateAbortController = new AbortController();
  try {
    const urls = buildDownloadUrls(result.asset.browser_download_url, settings.downloadMirror);
    let downloaded = null;
    let lastError = null;
    for (let i = 0; i < urls.length; i += 1) {
      const source = downloadSourceLabel(urls[i]);
      let lastPaint = 0;
      try {
        sendUpdateStatus({
          title: `更新到 v${result.latestVersion}`,
          status: `正在从 ${source} 下载（${i + 1}/${urls.length}）…`,
          percent: 0,
          received: 0,
          cancellable: true
        });
        downloaded = await downloadAsset({
          asset: result.asset,
          url: urls[i],
          destination: zipPath,
          expectedSha256,
          signal: updateAbortController.signal,
          onProgress: ({ received, total, percent }) => {
            const now = Date.now();
            if (now - lastPaint < 120 && percent < 100) return;
            lastPaint = now;
            sendUpdateStatus({
              title: `更新到 v${result.latestVersion}`,
              status: `正在从 ${source} 下载并计算 SHA256…`,
              received,
              total,
              percent,
              cancellable: true
            });
          }
        });
        break;
      } catch (error) {
        if (error.name === 'AbortError' || updateAbortController.signal.aborted) throw error;
        lastError = error;
        log('update download source failed', source, error.message);
      }
    }
    if (!downloaded) {
      throw new Error(`所有下载源均失败${lastError ? `：${lastError.message}` : ''}`);
    }
    sendUpdateStatus({
      title: `更新到 v${result.latestVersion}`,
      status: '下载完成，SHA256 校验通过。正在准备替换程序…',
      percent: 100,
      received: result.asset.size,
      total: result.asset.size,
      cancellable: false
    });

    const helperSource = path.join(__dirname, 'update-apply.ps1');
    const helperPath = path.join(work, 'update-apply.ps1');
    fs.copyFileSync(helperSource, helperPath);
    const powershell = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    );
    if (!fs.existsSync(powershell)) throw new Error('找不到 Windows PowerShell');

    const child = spawn(powershell, [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-File', helperPath,
      '-ParentPid', String(process.pid),
      '-TargetRoot', current.targetRoot,
      '-ZipPath', zipPath,
      '-ExpectedHash', expectedSha256,
      '-ExpectedVersion', result.latestVersion,
      '-Layout', current.layout,
      '-WorkDir', work
    ], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();

    sendUpdateStatus({
      title: `更新到 v${result.latestVersion}`,
      status: '校验完成。云朵即将退出并完成替换，随后会自动重新启动…',
      percent: 100,
      cancellable: false
    });
    setTimeout(() => {
      isQuitting = true;
      app.quit();
    }, 900);
  } catch (error) {
    const cancelled = error.name === 'AbortError'
      || Boolean(updateAbortController && updateAbortController.signal.aborted);
    updateAbortController = null;
    closeUpdateWindow();
    if (cancelled) {
      log('update download cancelled');
      return;
    }
    dialog.showErrorBox('更新失败', error.message);
  } finally {
    updateAbortController = null;
  }
}

function scheduleAutomaticUpdateCheck() {
  if (!app.isPackaged) return;
  const elapsed = Date.now() - Number(settings.lastUpdateCheckAt || 0);
  if (elapsed < UPDATE_CHECK_INTERVAL_MS) return;
  setTimeout(() => {
    performUpdateCheck({ manual: false }).catch((error) => log('automatic update check failed', error));
  }, 8000);
}

function allowedAiActions() {
  const actions = new Set(['idle']);
  for (const row of pet.rows) {
    if (row.menu !== false && !String(row.id).startsWith('drag-')) actions.add(row.id);
  }
  return [...actions];
}

function loadCharacterProfile() {
  const profilePath = path.join(ASSETS_DIR, 'character.json');
  return JSON.parse(fs.readFileSync(profilePath, 'utf8'));
}

function savePreferences() {
  if (!preferences.save(app.getPath('userData'), preferenceStore)) throw new Error('无法将偏好保存到本机');
  return preferenceStore.items;
}

function decryptAiKey(value) {
  if (!value) return '';
  try {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) return '';
    return safeStorage.decryptString(Buffer.from(value, 'base64'));
  } catch (error) {
    log('decrypt AI key failed', error.message);
    return '';
  }
}

function aiRuntimeConfig(overrides = {}) {
  const baseUrl = overrides.baseUrl
    || process.env.YUNDUO_AI_BASE_URL
    || settings.ai.baseUrl
    || DEFAULT_AI_BASE_URL;
  const model = String(overrides.model ?? process.env.YUNDUO_AI_MODEL ?? settings.ai.model ?? '').trim();
  let apiKey = String(overrides.apiKey || process.env.YUNDUO_AI_KEY || '').trim();
  if (!apiKey) apiKey = decryptAiKey(settings.ai.apiKeyEnc);
  return {
    baseUrl,
    model,
    apiKey,
    userName: userCall(roleSettings({ ...settings.ai, ...overrides })),
    limits: checkedModel({ ...settings.ai, ...overrides }),
    enabled: settings.ai.enabled,
    shareContext: settings.ai.shareContext,
    proactive: settings.ai.proactive,
    proactiveMinutes: settings.ai.proactiveMinutes
  };
}

function aiSettingsView() {
  return {
    baseUrl: settings.ai.baseUrl,
    model: settings.ai.model,
    ...roleSettings(settings.ai),
    ...modelSettings(settings.ai),
    updateRepo: settings.updateRepo,
    autoInteract: settings.ai.autoInteract !== false,
    roam: settings.ai.roam === true,
    proactiveMinutes: settings.ai.proactiveMinutes,
    hasApiKey: Boolean(process.env.YUNDUO_AI_KEY || decryptAiKey(settings.ai.apiKeyEnc)),
    enabled: settings.ai.enabled,
    shareContext: settings.ai.shareContext,
    proactive: settings.ai.proactive
  };
}

async function saveAiSettings(payload = {}) {
  const baseUrl = String(payload.baseUrl || DEFAULT_AI_BASE_URL).trim();
  normalizeAiBaseUrl(baseUrl);
  const model = String(payload.model || '').trim();
  if (payload.enabled && !model) throw new Error('启用 AI 前需要填写模型名');
  if (payload.updateRepo !== undefined && !validUpdateRepo(payload.updateRepo)) throw new Error('更新仓库请使用 owner/repo 格式');
  const limits = checkedModel({ ...settings.ai, ...payload });

  let encrypted = settings.ai.apiKeyEnc;
  const suppliedKey = String(payload.apiKey || '').trim();
  if (payload.clearKey && !suppliedKey) encrypted = '';
  if (suppliedKey) {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      throw new Error('Windows 加密存储不可用，已拒绝以明文保存 API Key');
    }
    encrypted = safeStorage.encryptString(suppliedKey).toString('base64');
  }
  if (payload.enabled && !process.env.YUNDUO_AI_KEY && !decryptAiKey(encrypted)) {
    throw new Error('启用 AI 前需要填写 API Key');
  }

  settings.ai = {
    enabled: payload.enabled === true,
    baseUrl,
    model,
    ...roleSettings({ ...settings.ai, ...payload }),
    ...limits,
    autoInteract: payload.autoInteract !== false,
    roam: payload.roam === true,
    apiKeyEnc: encrypted,
    shareContext: payload.shareContext === true,
    proactive: payload.proactive === true,
    proactiveMinutes: Math.min(30, Math.max(1, Number(payload.proactiveMinutes) || 2))
  };
  if (payload.updateRepo !== undefined) settings.updateRepo = validUpdateRepo(payload.updateRepo);
  saveSettings();
  restartAiServices();
  updateTrayMenu();
  emitSettings();
  for (const win of [chatWindow, panelWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send('ai-settings-updated', aiSettingsView());
  }
  return { ok: true };
}

async function testAiConnection(payload = {}) {
  const config = aiRuntimeConfig(payload);
  if (!config.apiKey) throw new Error('尚未填写 API Key');
  if (!config.model) throw new Error('尚未填写模型名');
  const result = await createAiInteraction({
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    model: config.model,
    limits: config.limits,
    profile: loadCharacterProfile(),
    context: {
      event: 'api-test',
      localTime: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }),
      idleSeconds: powerMonitor ? powerMonitor.getSystemIdleTime() : 0,
      appCategory: '连接测试',
      recentAction: '测试 Responses API',
      userName: config.userName
    },
    allowedActions: allowedAiActions()
  });
  return { text: result.text, action: result.action, style: result.style };
}

async function testWebSearch(payload) {
  const config = aiRuntimeConfig(payload);
  if (!config.apiKey || !config.model) throw new Error('请先填写模型和 API Key');
  if (config.limits.apiStyle === 'chat') throw new Error('联网搜索探测适用于 Responses 接口');
  await requestAiResponse({
    ...config, purpose: 'search-probe', instructions: '只回复 OK', input: '连接测试',
    maxOutputTokens: 64, timeoutMs: 20000,
  });
  return true;
}

function positionSpeechWindow() {
  if (!speechWindow || speechWindow.isDestroyed() || !mainWindow || mainWindow.isDestroyed()) return;
  const petBounds = mainWindow.getBounds();
  const display = screen.getDisplayMatching(petBounds);
  const area = display.workArea;
  const x = Math.round(Math.min(
    Math.max(area.x + 6, petBounds.x + petBounds.width / 2 - SPEECH_WIDTH / 2),
    area.x + area.width - SPEECH_WIDTH - 6
  ));
  const y = Math.round(Math.min(
    Math.max(area.y + 6, petBounds.y - SPEECH_HEIGHT + 20),
    area.y + area.height - SPEECH_HEIGHT - 6
  ));
  speechWindow.setBounds({ x, y, width: SPEECH_WIDTH, height: SPEECH_HEIGHT });
}

function showSpeech(text, meta = {}) {
  const speechText = String(text || '').slice(0, 120);
  if (!speechText || settings.hidden) return;
  lastSpeechTopic = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    text: speechText,
    event: meta.event || 'speech',
    action: meta.action || '',
    requestId: meta.requestId || '',
    createdAt: new Date().toISOString(),
    injectedToChat: meta.event === 'chat'
  };
  pendingSpeech = { text: speechText };
  if (!speechWindow || speechWindow.isDestroyed()) {
    speechWindow = new BrowserWindow({
      width: SPEECH_WIDTH,
      height: SPEECH_HEIGHT,
      frame: false,
      resizable: false,
      transparent: true,
      hasShadow: false,
      focusable: true,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });
    speechWindow.setMenu(null);
    speechWindow.webContents.on('did-finish-load', () => {
      if (pendingSpeech && speechWindow && !speechWindow.isDestroyed()) {
        speechWindow.webContents.send('speech-text', pendingSpeech);
      }
    });
    speechWindow.on('closed', () => { speechWindow = null; });
    speechWindow.loadFile(path.join(__dirname, 'renderer', 'speech.html'));
    positionSpeechWindow();
  } else {
    speechWindow.webContents.send('speech-text', pendingSpeech);
  }
  speechWindow.setSize(SPEECH_WIDTH, SPEECH_HEIGHT);
  positionSpeechWindow();
  speechWindow.showInactive();
  positionSpeechWindow();
  clearTimeout(speechHideTimer);
  speechHideTimer = setTimeout(() => {
    if (speechWindow && !speechWindow.isDestroyed()) speechWindow.hide();
  }, 9000);
}

function hideSpeech() {
  clearTimeout(speechHideTimer);
  if (speechWindow && !speechWindow.isDestroyed()) speechWindow.hide();
}

function pollForegroundContext() {
  if (!settings.ai.shareContext || aiContextPolling) return;
  aiContextPolling = true;
  const done = (error, processName) => {
    aiContextPolling = false;
    if (error) {
      log('foreground context failed', error.message);
      return;
    }
    const category = categorizeProcess(processName);
    if (category !== '和朵朵互动') lastForegroundCategory = category;
  };
  if (process.platform === 'win32') {
    const script = path.join(__dirname, 'windows-context.ps1');
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    if (!fs.existsSync(script) || !fs.existsSync(powershell)) { aiContextPolling = false; return; }
    execFile(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
      timeout: 6000,
      windowsHide: true
    }, (error, stdout) => {
      if (error) return done(error);
      try { done(null, JSON.parse(String(stdout || '{}')).processName || ''); }
      catch (parseError) { done(parseError); }
    });
    return;
  }
  if (process.platform === 'darwin') {
    execFile('/usr/bin/osascript', [
      '-e',
      'tell application "System Events" to get name of first application process whose frontmost is true'
    ], { timeout: 6000 }, (error, stdout) => done(error, String(stdout || '').trim()));
    return;
  }
  if (process.platform === 'linux') {
    execFile('xdotool', ['getactivewindow', 'getwindowpid'], { timeout: 6000 }, (error, stdout) => {
      if (error) return done(error);
      const pid = String(stdout || '').trim();
      if (!/^\d+$/.test(pid)) return done(new Error('无法读取前台窗口进程'));
      execFile('ps', ['-p', pid, '-o', 'comm='], { timeout: 6000 }, (psError, psOut) => {
        done(psError, String(psOut || '').trim());
      });
    });
    return;
  }
  aiContextPolling = false;
}

function restartAiServices() {
  clearInterval(aiContextTimer);
  clearInterval(aiProactiveTimer);
  aiContextTimer = null;
  aiProactiveTimer = null;
  if (settings.ai.shareContext) {
    pollForegroundContext();
    aiContextTimer = setInterval(pollForegroundContext, 60_000);
  } else {
    lastForegroundCategory = '使用电脑';
  }
  if (settings.ai.autoInteract && (settings.ai.proactive || settings.ai.roam)) {
    const proactiveCooldown = Math.max(1, Number(settings.ai.proactiveMinutes) || 2) * 60_000;
    aiProactiveTimer = setInterval(() => {
      if (settings.hidden || aiBusy || Date.now() - lastAiInteractionAt < proactiveCooldown) return;
      const idleSeconds = powerMonitor ? powerMonitor.getSystemIdleTime() : 0;
      if (idleSeconds < 60 || chatPause.blocked()) return;
      if (settings.ai.roam && Date.now() >= nextRoamAt && settings.ai.enabled) {
        nextRoamAt = Date.now() + (4 + Math.random() * 5) * 60_000;
        roamAround();
      } else if (settings.ai.proactive) generateAiInteraction('idle');
    }, 30_000);
  }
}

function offlineInteraction(event) {
  const lines = {
    click: ['摸摸头收到啦。', 'pat'],
    'double-click': ['朵朵轻轻跳一下。', 'jump'],
    'drag-end': ['这里景色也不错。', 'wave'],
    idle: ['朵朵在旁边待一小会儿。', 'bored'],
    manual: ['朵朵在这里呀。', 'wave'],
  };
  const [text, action] = lines[event] || lines.manual;
  return { text, action, offline: true };
}

function showInteraction(result, event) {
  lastAiInteractionAt = Date.now();
  const row = pet.rows.find((item) => item.id === result.action);
  if (row && (!result.offline || !['click', 'double-click'].includes(event))) playState(row.id, row.transientMs || 3000);
  showSpeech(result.text, { event, action: result.action, requestId: result.requestId });
  return result;
}

async function generateAiInteraction(event = 'manual', { manual = false } = {}) {
  const generation = chatPause.generation;
  if (event === 'idle' && chatPause.blocked()) return null;
  if (process.env.YUNDUO_DISABLE_AI === '1' || aiBusy || settings.hidden) return null;
  if (!manual && Date.now() - lastAiInteractionAt < AI_COOLDOWN_MS) return null;
  const config = aiRuntimeConfig();
  if ((!config.enabled && !manual) || !config.apiKey || !config.model) return showInteraction(offlineInteraction(event), event);
  aiBusy = true;
  try {
    const result = await createAiInteraction({
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model: config.model,
      limits: config.limits,
      profile: loadCharacterProfile(),
      context: {
        event,
        localTime: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }),
        idleSeconds: powerMonitor ? powerMonitor.getSystemIdleTime() : 0,
        appCategory: config.shareContext ? lastForegroundCategory : '未共享',
        recentAction: event,
        userName: config.userName
      },
      allowedActions: allowedAiActions()
    });
    log('AI interaction', event, result.action, result.requestId || '');
    if (generation !== chatPause.generation || (event === 'idle' && chatPause.blocked())) return null;
    return showInteraction(result, event);
  } catch (error) {
    log('AI interaction failed', error.message);
    if (generation !== chatPause.generation || (event === 'idle' && chatPause.blocked())) return null;
    return showInteraction(offlineInteraction(event), event);
  } finally {
    aiBusy = false;
  }
}

let lastWalkLine = '';
async function roamAround() {
  const generation = chatPause.generation;
  if (chatPause.blocked()) return;
  const config = aiRuntimeConfig();
  if (!config.apiKey || !config.model || dragState || !mainWindow || process.env.YUNDUO_DISABLE_AI === '1') return;
  aiBusy = true;
  try {
    const { payload } = await requestAiResponse({
      ...config, instructions: '你是朵朵，温柔又俏皮的小海豚。只输出 JSON {"move":"left|right|up|down|stay","say":"走完后说的一句自然短话，18字内"}。不要提及方向或坐标。',
      input: '朵朵想去哪儿散步？', maxOutputTokens: Math.min(config.limits.maxOutputTokens, 512), timeoutMs: 15000,
    });
    const { move: direction, say } = parseWalkReply(outputTextFromPayload(payload));
    const vector = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[direction];
    if (!Array.isArray(vector) || !settings.ai.roam || settings.hidden || dragState || chatPause.blocked(generation)) return;
    const start = mainWindow.getBounds();
    const work = screen.getDisplayMatching(start).workArea;
    const point = (sign) => ({
      x: Math.max(work.x, Math.min(start.x + sign * vector[0] * 95, work.x + work.width - start.width)),
      y: Math.max(work.y, Math.min(start.y + sign * vector[1] * 95, work.y + work.height - start.height)),
    });
    let destination = point(1);
    if (Math.abs(destination.x - start.x) + Math.abs(destination.y - start.y) < 12) destination = point(-1);
    if (Math.abs(destination.x - start.x) + Math.abs(destination.y - start.y) < 12) return;
    playState('run', 1800);
    let completed = false;
    for (let step = 1; step <= 10; step++) {
      if (dragState || settings.hidden || !settings.ai.roam || !settings.ai.enabled || mainWindow.isDestroyed() || chatPause.blocked(generation)) break;
      mainWindow.setPosition(Math.round(start.x + (destination.x - start.x) * step / 10), Math.round(start.y + (destination.y - start.y) * step / 10));
      await new Promise((resolve) => setTimeout(resolve, 55));
      completed = step === 10;
    }
    if (!mainWindow.isDestroyed()) {
      settings.bounds = mainWindow.getBounds();
      saveSettings();
      if (completed && !chatPause.blocked(generation) && !dragState && !settings.hidden && settings.ai.roam && settings.ai.enabled &&
          (settings.bounds.x !== start.x || settings.bounds.y !== start.y)) {
        lastWalkLine = walkLine('yunduo', say, lastWalkLine);
        lastAiInteractionAt = Date.now();
        showSpeech(lastWalkLine, { event: 'roam', action: 'run' });
      }
    }
  } catch (error) { log('AI roam failed', error.message); }
  finally { aiBusy = false; }
}

function openAiSettings() {
  if (aiSettingsWindow && !aiSettingsWindow.isDestroyed()) {
    aiSettingsWindow.show();
    aiSettingsWindow.focus();
    return;
  }
  aiSettingsWindow = new BrowserWindow({
    width: 570,
    height: 790,
    parent: mainWindow || undefined,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    title: '云朵 · AI 互动设置',
    backgroundColor: '#181b24',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  aiSettingsWindow.setMenu(null);
  aiSettingsWindow.loadFile(path.join(__dirname, 'renderer', 'ai-settings.html'));
  reuseWindow(aiSettingsWindow);
  aiSettingsWindow.on('closed', () => { aiSettingsWindow = null; });
}

function officeDesktopRoot() {
  return path.resolve(process.env.YUNDUO_OFFICE_ROOT || app.getPath('desktop'));
}

function localIsoWithOffset(date = new Date()) {
  const pad = (value) => String(Math.abs(value)).padStart(2, '0');
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
  const offset = -date.getTimezoneOffset();
  return `${local}${offset >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

function initializeScheduleService() {
  const file = process.env.YUNDUO_SCHEDULE_FILE || path.join(app.getPath('userData'), 'schedules.json');
  scheduleService = new ScheduleService(file);
  clearInterval(scheduleTimer);
  scheduleTimer = setInterval(checkDueSchedules, 20_000);
  setTimeout(checkDueSchedules, 1500);
}

function checkDueSchedules() {
  if (!scheduleService) return;
  let due = [];
  try { due = scheduleService.due(new Date()); } catch (error) {
    log('schedule check failed', error.message);
    return;
  }
  if (!due.length) return;
  const labels = due.map((item) => item.title);
  showSpeech(`朵朵提醒你：${labels.join('；')}`, { event: 'schedule', action: due[0].action || 'wave' });
  const action = due[0].action || 'wave';
  playState(action, 3000);
  if (Notification && Notification.isSupported()) {
    for (const item of due) {
      try {
        const notification = new Notification({
          title: '云朵日程提醒',
          body: item.title,
          silent: false
        });
        notification.on('click', () => setWindowVisibility(true));
        notification.show();
      } catch (error) {
        log('system notification failed', error.message);
      }
    }
  }
  for (const item of due) scheduleService.markTriggered(item.id, item.occurrence);
}

function openScheduleManager() {
  if (scheduleWindow && !scheduleWindow.isDestroyed()) {
    scheduleWindow.show();
    scheduleWindow.focus();
    return;
  }
  scheduleWindow = new BrowserWindow({
    width: 580,
    height: 720,
    minWidth: 500,
    minHeight: 600,
    parent: mainWindow || undefined,
    title: '云朵日程',
    backgroundColor: '#171a22',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  scheduleWindow.setMenu(null);
  scheduleWindow.loadFile(path.join(__dirname, 'renderer', 'schedule.html'));
  reuseWindow(scheduleWindow);
  scheduleWindow.on('closed', () => { scheduleWindow = null; });
}

function startupEnabled() {
  if (process.platform === 'linux') {
    const home = process.env.HOME || app.getPath('home');
    return fs.existsSync(path.join(home, '.config', 'autostart', 'yunduo-desktop-pet.desktop'));
  }
  if (process.platform !== 'win32' && process.platform !== 'darwin') return false;
  try { return app.getLoginItemSettings().openAtLogin === true; } catch { return false; }
}

function setStartupEnabled(enabled) {
  if (process.platform === 'linux') {
    const home = process.env.HOME || app.getPath('home');
    const file = path.join(home, '.config', 'autostart', 'yunduo-desktop-pet.desktop');
    if (!enabled) {
      try { fs.rmSync(file, { force: true }); } catch {}
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const quote = (value) => `"${String(value).replace(/"/g, '\\"')}"`;
      fs.writeFileSync(file, [
        '[Desktop Entry]',
        'Type=Application',
        'Name=云朵桌宠',
        `Exec=${quote(process.execPath)} ${quote(app.getAppPath())} --startup`,
        'Terminal=false',
        'X-GNOME-Autostart-enabled=true'
      ].join('\n'), 'utf8');
    }
  } else if (process.platform === 'darwin') {
    app.setLoginItemSettings({ openAtLogin: enabled === true });
  } else if (process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: enabled === true,
      path: process.execPath,
      args: [app.getAppPath(), '--startup']
    });
  } else {
    throw new Error('当前系统不支持登录启动设置');
  }
  updateTrayMenu();
}

function officeRoot() {
  return path.join(officeDesktopRoot(), '云朵办公');
}

function scheduleReminder(minutes, message) {
  setTimeout(() => {
    showSpeech(`提醒你：${message}`, { event: 'reminder', action: 'wave' });
    playState('wave', 2500);
  }, Math.max(1, minutes) * 60_000);
}

function chatHistoryView() {
  return chatHistory.map(({ role, text, source, attachments, toolResults, remembered }) => ({
    role, text, source: source || '',
    attachments: attachments?.map(({ kind, name }) => ({ kind, name })),
    toolResults,
    remembered,
  }));
}

function emitChatHistory() {
  const payload = chatHistoryView();
  for (const win of [chatWindow, panelWindow]) {
    if (win && !win.isDestroyed() && !win.webContents.isLoading()) {
      win.webContents.send('chat-history-updated', payload);
    }
  }
}

async function continueSpeechTopic() {
  if (!lastSpeechTopic) throw new Error('还没有可以继续的话题');
  if (!lastSpeechTopic.injectedToChat) {
    const entry = { role: 'assistant', text: lastSpeechTopic.text, source: 'speech' };
    chatHistory.push(entry);
    chatHistory = chatHistory.slice(-24);
    chatMemory.push(entry);
    chatMemory = chatMemory.slice(-40);
    lastSpeechTopic.injectedToChat = true;
  }
  openChatWindow();
  emitChatHistory();
  hideSpeech();
  return { ok: true, topic: lastSpeechTopic.text };
}

function openChatWindow() {
  if (chatWindow && !chatWindow.isDestroyed()) {
    if (chatWindow.isMinimized()) chatWindow.restore();
    chatWindow.show();
    chatWindow.focus();
    emitChatHistory();
    return;
  }
  chatWindow = new BrowserWindow({
    width: 520,
    height: 740,
    minWidth: 450,
    minHeight: 620,
    parent: mainWindow || undefined,
    skipTaskbar: false,
    title: '和云朵聊天',
    backgroundColor: '#171a22',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  chatWindow.setMenu(null);
  chatWindow.on('focus', () => enterChat());
  chatWindow.webContents.setWindowOpenHandler?.(() => ({ action: 'deny' }));
  chatWindow.loadFile(path.join(__dirname, 'renderer', 'chat.html'));
  reuseWindow(chatWindow);
  chatWindow.on('closed', () => { chatWindow = null; });
}

function reuseWindow(win) {
  win.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    win.hide();
  });
}

function openPanel() {
  if (!panelWindow || panelWindow.isDestroyed()) {
    panelWindow = new BrowserWindow({
      width: 500, height: 670, title: `${displayName()} · 控制台`, backgroundColor: '#191c21',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
    });
    panelWindow.setMenu(null);
    panelWindow.loadFile(path.join(__dirname, 'renderer', 'panel.html'));
    reuseWindow(panelWindow);
  }
  panelWindow.show();
  panelWindow.focus();
}

async function executeAssistantTool(tool, { userText = '' } = {}) {
  const name = tool?.name;
  const args = tool?.arguments && typeof tool.arguments === 'object' ? tool.arguments : {};
  if (name === 'create_schedule') {
    if (!scheduleService) throw new Error('日程服务尚未启动');
    const action = allowedAiActions().includes(args.action) ? args.action : 'wave';
    return {
      ok: true,
      action: name,
      schedule: scheduleService.create({ ...args, action }),
      message: `已创建日程：${args.title}`
    };
  }
  if (name === 'list_schedules') {
    if (!scheduleService) throw new Error('日程服务尚未启动');
    const schedules = scheduleService.list();
    return { ok: true, action: name, schedules, message: `当前共有 ${schedules.length} 个日程` };
  }
  if (name === 'cancel_schedule') {
    if (!scheduleService) throw new Error('日程服务尚未启动');
    scheduleService.cancel(args.id);
    return { ok: true, action: name, message: '日程已删除' };
  }
  if (name === 'read_clipboard') {
    if (!/剪贴板|复制的内容|复制内容|粘贴/.test(userText)) {
      throw new Error('用户没有明确要求读取剪贴板');
    }
    const text = String(process.env.YUNDUO_CLIPBOARD_TEST_TEXT ?? clipboard.readText()).slice(0, 20_000);
    return { ok: true, action: name, text, message: text ? '已读取剪贴板' : '剪贴板为空' };
  }
  if (name === 'write_clipboard') {
    if (!/剪贴板|复制|粘贴/.test(userText)) {
      throw new Error('用户没有明确要求写入剪贴板');
    }
    const text = String(args.text || '').slice(0, 20_000);
    clipboard.writeText(text);
    return { ok: true, action: name, message: '已写入剪贴板' };
  }
  if (name === 'system_status') {
    return {
      ok: true,
      action: name,
      localDateTime: localIsoWithOffset(),
      idleSeconds: powerMonitor ? powerMonitor.getSystemIdleTime() : 0,
      uptimeMinutes: Math.round(os.uptime() / 60),
      totalMemoryMB: Math.round(os.totalmem() / 1024 / 1024),
      freeMemoryMB: Math.round(os.freemem() / 1024 / 1024),
      appCategory: settings.ai.shareContext ? lastForegroundCategory : '未共享',
      message: '已读取系统状态'
    };
  }
  return executeOfficeTool(tool, {
    desktopRoot: officeDesktopRoot(),
    openPath: (target) => shell.openPath(target),
    showItemInFolder: async (target) => shell.showItemInFolder(target),
    openUrl: (url) => shell.openExternal(url),
    scheduleReminder
  });
}

async function handleChatMessage(input) {
  const text = typeof input === 'string' ? input : input?.text;
  const attachments = chatAttachments(input?.attachments, settings.ai.supportsImages);
  const userText = String(text || (attachments.length ? '请查看我附上的文件。' : '')).trim();
  if (!userText) throw new Error('消息为空');
  if (userText.length > 2000) throw new Error('单条消息最多 2000 字');
  if (chatBusy) throw new Error('云朵还在回复上一条消息');
  const config = aiRuntimeConfig();
  if (!config.apiKey) throw new Error('请先在 AI 互动设置中填写 API Key');
  if (!config.model) throw new Error('请先在 AI 互动设置中填写模型名');

  chatBusy = true;
  enterChat(true);
  const userEntry = { role: 'user', text: userText, attachments };
  chatHistory.push(userEntry);
  chatHistory = chatHistory.slice(-24);
  chatMemory.push(userEntry);
  chatMemory = chatMemory.slice(-40);
  try {
    const toolResults = [];
    let finalResult = null;
    for (let round = 0; round < 3; round += 1) {
      const result = await createAiChatInteraction({
        baseUrl: config.baseUrl,
        apiKey: config.apiKey,
        model: config.model,
        limits: config.limits,
        profile: loadCharacterProfile(),
        context: {
          localTime: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }),
          localDateTime: localIsoWithOffset(),
          idleSeconds: powerMonitor ? powerMonitor.getSystemIdleTime() : 0,
          appCategory: config.shareContext ? lastForegroundCategory : '未共享',
          userName: config.userName,
          preferences: preferences.promptItems(preferenceStore)
        },
        allowedActions: allowedAiActions(),
        history: chatMemory
      });
      finalResult = result;
      if (!result.tool) break;

      chatMemory.push({ role: 'assistant', text: result.text, tool: result.tool });
      let toolResult;
      try {
        toolResult = await executeAssistantTool(result.tool, { userText });
      } catch (toolError) {
        toolResult = { ok: false, action: result.tool.name, message: toolError.message };
        log('assistant tool failed', result.tool.name || 'unknown', toolError.message);
      }
      toolResults.push(toolResult);
      chatMemory.push({ role: 'tool', text: JSON.stringify(toolResult) });
      chatMemory = chatMemory.slice(-40);
      if (round === 2) break;
    }

    const result = finalResult || { text: '朵朵做完啦。', action: 'pat' };
    const remembered = attachments.length ? [] : preferences.merge(preferenceStore, result.memory || []);
    if (remembered.length) savePreferences();
    const assistant = { role: 'assistant', text: result.text, toolResults, remembered };
    chatHistory.push(assistant);
    chatHistory = chatHistory.slice(-24);
    chatMemory.push(assistant);
    chatMemory = chatMemory.slice(-40);
    const row = pet.rows.find((item) => item.id === result.action);
    if (row) playState(result.action, row.transientMs || 2500);
    showSpeech(chatBubbleText(result.text), { event: 'chat' });
    lastAiInteractionAt = Date.now();
    emitChatHistory();
    log('AI chat', result.action, toolResults.map((item) => item.action).join(',') || 'none', result.requestId || '');
    return {
      message: assistant,
      toolResult: toolResults.length === 1 ? toolResults[0] : null,
      toolResults,
      action: result.action,
      history: chatHistoryView()
    };
  } catch (error) {
    chatHistory = chatHistory.filter((item) => item !== userEntry);
    chatMemory = chatMemory.filter((item) => item !== userEntry);
    throw error;
  } finally {
    chatBusy = false;
    chatPause.message();
  }
}

async function openChatOutput(target) {
  const root = path.resolve(officeRoot()) + path.sep;
  const resolved = path.resolve(String(target || ''));
  if (!resolved.startsWith(root)) throw new Error('只能打开云朵办公目录中的文件');
  if (!fs.existsSync(resolved)) throw new Error('文件不存在');
  shell.showItemInFolder(resolved);
  if (fs.statSync(resolved).isDirectory()) await shell.openPath(resolved);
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

function displayName() {
  return settings.ai.petNickname || pet.displayName;
}

function buildMenuTemplate(isTrayMenu) {
  const name = displayName();
  const actionRows = pet.rows.filter((row) => row.menu !== false);
  return [
    { label: '控制台与动作画廊…', click: openPanel },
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
    { type: 'separator' },
    {
      label: '日程与系统',
      submenu: [
        {
          label: '管理日程…',
          click: () => openScheduleManager()
        },
        {
          label: '随 Windows 启动',
          type: 'checkbox',
          checked: startupEnabled(),
          click: (item) => {
            try {
              setStartupEnabled(item.checked);
            } catch (error) {
              dialog.showErrorBox('登录启动设置失败', error.message);
            }
          }
        }
      ]
    },
    {
      label: 'AI 互动',
      submenu: [
        {
          label: 'AI 互动设置…',
          click: () => openAiSettings()
        },
        {
          label: '和云朵聊天…',
          click: () => openChatWindow()
        },
        {
          label: '继续刚才的话题…',
          enabled: Boolean(lastSpeechTopic),
          click: () => continueSpeechTopic().catch((error) => dialog.showErrorBox('无法继续话题', error.message))
        },
        {
          label: '让云朵回应一下',
          click: () => generateAiInteraction('manual', { manual: true })
        }
      ]
    },
    {
      label: updateMenuLabel(),
      enabled: !updateBusy,
      click: () => performUpdateCheck({ manual: true })
    },
    {
      label: '下载镜像',
      submenu: [
        {
          label: '自动（推荐）',
          type: 'radio',
          checked: settings.downloadMirror === 'auto',
          click: () => setDownloadMirror('auto')
        },
        {
          label: 'GitHub 直连',
          type: 'radio',
          checked: settings.downloadMirror === 'direct',
          click: () => setDownloadMirror('direct')
        },
        ...Object.entries(DOWNLOAD_MIRRORS).map(([id, mirror]) => ({
          label: mirror.label,
          type: 'radio',
          checked: settings.downloadMirror === id,
          click: () => setDownloadMirror(id)
        }))
      ]
    },
    {
      label: '清理更新备份…',
      enabled: app.isPackaged && findUpdateBackups().length > 0,
      click: () => cleanupUpdateBackups()
    },
    { label: `当前版本 v${app.getVersion()}`, enabled: false },
    { type: 'separator' },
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
  tray.setToolTip(availableUpdate
    ? `${displayName()} · 新版 v${availableUpdate.latestVersion} 可用`
    : displayName());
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

  if (process.env.YUNDUO_PET_SMOKE_TEST === '1' || process.argv.includes('--smoke')) {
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
        await sleep(1000); out.singleHeld = window.__state();
        await sleep(400); out.singleAfterHold = window.__state();
        await tap(); await sleep(60); await tap(); await sleep(160);
        out.double = window.__state();
        await sleep(1500); out.after = window.__state();
        out.ok = out.single.current === 'pat'
          && out.singleHeld.current === 'pat'
          && out.singleAfterHold.current === 'idle'
          && out.double.current === 'jump'
          && out.after.current === 'idle';
        return JSON.stringify(out);
      })()`;
      mainWindow.webContents.executeJavaScript(script, true)
        .then((res) => {
          log('CLICK-TEST ' + res);
          require('fs').writeFileSync(out, res);
          app.exit(JSON.parse(res).ok ? 0 : 1);
        })
        .catch((err) => { log('CLICK-TEST ERR ' + err.message); app.exit(2); });
    }

    // 更新窗口回归：--test-update-window <报告文件>
    const uwi = process.argv.indexOf('--test-update-window');
    if (uwi >= 0) {
      const out = process.argv[uwi + 1] || 'update-window-report.json';
      openUpdateWindow({
        title: '更新窗口测试',
        status: '正在验证进度与取消按钮',
        percent: 42,
        received: 42,
        total: 100,
        cancellable: true
      });
      setTimeout(() => {
        updateWindow.webContents.executeJavaScript(`JSON.stringify({
          title: document.getElementById('title').textContent,
          status: document.getElementById('status').textContent,
          percent: document.getElementById('percent').textContent,
          cancellable: !document.getElementById('cancel').hidden
        })`).then((res) => {
          const report = JSON.parse(res);
          report.ok = report.title === '更新窗口测试'
            && report.status === '正在验证进度与取消按钮'
            && report.cancellable === true
            && /42/.test(report.percent);
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        }).catch((error) => {
          log('UPDATE-WINDOW-TEST ERR ' + error.message);
          app.exit(2);
        });
      }, 700);
    }

    // 气泡窗口回归：--test-speech-window <报告文件>
    const swi = process.argv.indexOf('--test-speech-window');
    if (swi >= 0) {
      const out = process.argv[swi + 1] || 'speech-window-report.json';
      showSpeech('今天的云也很轻，朵朵陪你一会儿。');
      setTimeout(() => {
        speechWindow.webContents.executeJavaScript(`JSON.stringify({
          text: document.getElementById('text').textContent,
          visible: document.getElementById('bubble').classList.contains('show')
        })`).then((res) => {
          const report = JSON.parse(res);
          report.ok = report.text.includes('陪你一会儿') && report.visible === true;
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        }).catch((error) => {
          log('SPEECH-WINDOW-TEST ERR ' + error.message);
          app.exit(2);
        });
      }, 700);
    }

    // 屏幕边缘气泡尺寸回归：--test-speech-edge <报告文件>
    const swe = process.argv.indexOf('--test-speech-edge');
    if (swe >= 0) {
      const out = process.argv[swe + 1] || 'speech-edge-report.json';
      const area = screen.getPrimaryDisplay().workArea;
      mainWindow.setBounds({
        x: area.x + area.width - cell().w,
        y: area.y + area.height - cell().h,
        ...windowSize()
      });
      showSpeech('桌宠被拖到屏幕边缘时，这段话应该自动换行，气泡尺寸不能随着窗口拖动而变长。');
      setTimeout(async () => {
        const first = speechWindow.getBounds();
        speechWindow.setSize(520, 320);
        speechWindow.hide();
        showSpeech('再次点击时，气泡也必须恢复到固定尺寸。');
        setTimeout(async () => {
          const second = speechWindow.getBounds();
          const dom = JSON.parse(await speechWindow.webContents.executeJavaScript(`JSON.stringify({
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            bubbleHeight: document.getElementById('bubble').getBoundingClientRect().height
          })`));
          const report = {
            ok: first.width === SPEECH_WIDTH
              && first.height === SPEECH_HEIGHT
              && second.width === SPEECH_WIDTH
              && second.height === SPEECH_HEIGHT
              && second.x >= area.x
              && second.y >= area.y
              && second.x + second.width <= area.x + area.width
              && second.y + second.height <= area.y + area.height
              && dom.innerWidth === SPEECH_WIDTH
              && dom.innerHeight === SPEECH_HEIGHT
              && dom.bubbleHeight <= SPEECH_HEIGHT,
            first,
            second,
            area,
            dom
          };
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        }, 500);
      }, 700);
    }

    // 点击气泡继续话题：--test-speech-topic <报告文件>
    const swt = process.argv.indexOf('--test-speech-topic');
    if (swt >= 0) {
      const out = process.argv[swt + 1] || 'speech-topic-report.json';
      showSpeech('刚才的话题应该能带进聊天窗继续聊。', { event: 'idle', action: 'wave' });
      setTimeout(() => {
        speechWindow.webContents.executeJavaScript("document.getElementById('bubble').click(); true")
          .then(() => setTimeout(() => {
            const history = chatHistoryView();
            const report = {
              ok: Boolean(
                chatWindow
                && !chatWindow.isDestroyed()
                && history.some((item) => item.source === 'speech' && item.text.includes('带进聊天窗'))
              ),
              history,
              speechVisible: Boolean(speechWindow && !speechWindow.isDestroyed() && speechWindow.isVisible())
            };
            require('fs').writeFileSync(out, JSON.stringify(report));
            app.exit(report.ok ? 0 : 1);
          }, 500))
          .catch((error) => {
            require('fs').writeFileSync(out, JSON.stringify({ ok: false, error: error.message }));
            app.exit(2);
          });
      }, 500);
    }

    // AI 设置窗口回归：--test-ai-settings-window <报告文件>
    const asi = process.argv.indexOf('--test-ai-settings-window');
    if (asi >= 0) {
      const out = process.argv[asi + 1] || 'ai-settings-window-report.json';
      openAiSettings();
      setTimeout(() => {
        aiSettingsWindow.webContents.executeJavaScript(`JSON.stringify({
          baseUrl: document.getElementById('baseUrl').value,
          enabled: document.getElementById('enabled').checked,
          hasSaveButton: Boolean(document.getElementById('save')),
          hasUserName: Boolean(document.getElementById('userName')),
          hasProactiveMinutes: Boolean(document.getElementById('proactiveMinutes')),
          modelHint: document.getElementById('modelHint').textContent,
          scrollHeight: document.documentElement.scrollHeight,
          innerHeight: window.innerHeight
        })`).then((res) => {
          const report = JSON.parse(res);
          report.ok = report.baseUrl === DEFAULT_AI_BASE_URL
            && report.hasSaveButton === true
            && report.hasUserName === true
            && report.hasProactiveMinutes === true
            && report.modelHint.length > 0
            && report.scrollHeight <= report.innerHeight + 2;
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        }).catch((error) => {
          log('AI-SETTINGS-WINDOW-TEST ERR ' + error.message);
          app.exit(2);
        });
      }, 900);
    }

    // 聊天窗口回归：--test-chat-window <报告文件>
    const cwi = process.argv.indexOf('--test-chat-window');
    if (cwi >= 0) {
      const out = process.argv[cwi + 1] || 'chat-window-report.json';
      openChatWindow();
      setTimeout(() => {
        chatWindow.webContents.executeJavaScript(`JSON.stringify({
          title: document.title,
          hasInput: Boolean(document.getElementById('input')),
          quickCount: document.querySelectorAll('[data-prompt]').length,
          hasAiNotice: document.querySelector('.notice').textContent.includes('AI 生成说明'),
          hasPrivacyNotice: document.querySelector('.notice').textContent.includes('隐私说明'),
          scrollHeight: document.documentElement.scrollHeight,
          innerHeight: window.innerHeight
        })`).then((res) => {
          const report = JSON.parse(res);
          report.ok = report.title === '和云朵聊天'
            && report.hasInput === true
            && report.quickCount >= 4
            && report.hasAiNotice === true
            && report.hasPrivacyNotice === true
            && report.scrollHeight <= report.innerHeight + 2;
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        }).catch((error) => {
          log('CHAT-WINDOW-TEST ERR ' + error.message);
          app.exit(2);
        });
      }, 900);
    }

    // 日程窗口回归：--test-schedule-window <报告文件>
    const swiSchedule = process.argv.indexOf('--test-schedule-window');
    if (swiSchedule >= 0) {
      const out = process.argv[swiSchedule + 1] || 'schedule-window-report.json';
      openScheduleManager();
      setTimeout(() => {
        scheduleWindow.webContents.executeJavaScript(`JSON.stringify({
          title: document.title,
          hasTitle: Boolean(document.getElementById('title')),
          hasTime: Boolean(document.getElementById('scheduledAt')),
          hasList: Boolean(document.getElementById('list')),
          scrollHeight: document.documentElement.scrollHeight,
          innerHeight: window.innerHeight
        })`).then((res) => {
          const report = JSON.parse(res);
          report.ok = report.title === '云朵日程'
            && report.hasTitle === true
            && report.hasTime === true
            && report.hasList === true
            && report.scrollHeight <= report.innerHeight + 2;
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        }).catch((error) => {
          log('SCHEDULE-WINDOW-TEST ERR ' + error.message);
          app.exit(2);
        });
      }, 900);
    }

    // API Key 加密回归：--test-ai-encryption <报告文件>
    const aei = process.argv.indexOf('--test-ai-encryption');
    if (aei >= 0) {
      const out = process.argv[aei + 1] || 'ai-encryption-report.json';
      try {
        const available = Boolean(safeStorage && safeStorage.isEncryptionAvailable());
        const sample = 'yunduo-local-encryption-test';
        const encrypted = available ? safeStorage.encryptString(sample).toString('base64') : '';
        const decrypted = available ? safeStorage.decryptString(Buffer.from(encrypted, 'base64')) : '';
        const report = {
          available,
          encrypted: Boolean(encrypted && encrypted !== sample),
          roundTrip: decrypted === sample
        };
        report.ok = available && report.encrypted && report.roundTrip;
        require('fs').writeFileSync(out, JSON.stringify(report));
        app.exit(report.ok ? 0 : 1);
      } catch (error) {
        require('fs').writeFileSync(out, JSON.stringify({ ok: false, error: error.message }));
        app.exit(1);
      }
    }

    // AI 实际调用回归：--test-ai-interaction <报告文件>
    const aii = process.argv.indexOf('--test-ai-interaction');
    if (aii >= 0) {
      const out = process.argv[aii + 1] || 'ai-interaction-report.json';
      setTimeout(async () => {
        const result = await generateAiInteraction('manual', { manual: true });
        setTimeout(async () => {
          let speech = '';
          try {
            speech = speechWindow && !speechWindow.isDestroyed()
              ? await speechWindow.webContents.executeJavaScript("document.getElementById('text').textContent")
              : '';
          } catch {}
          const report = {
            ok: Boolean(result && result.text && result.action && speech === result.text),
            result,
            speech
          };
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        }, 1000);
      }, 600);
    }

    // 对话办公回归：--test-chat-office <报告文件>
    const cto = process.argv.indexOf('--test-chat-office');
    if (cto >= 0) {
      const out = process.argv[cto + 1] || 'chat-office-report.json';
      setTimeout(async () => {
        try {
          const result = await handleChatMessage('请调用 create_note 工具，创建 Markdown 文件“今日待办”，文件名使用“今日待办”，内容为“- 回复邮件\\n- 整理会议纪要”。不要只回复文字，必须调用工具。');
          const file = result.toolResult?.path || '';
          const report = {
            ok: Boolean(result.toolResult?.ok && file && fs.existsSync(file)),
            message: result.message,
            toolResult: result.toolResult,
            fileContent: file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
          };
          chatHistory = [];
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        } catch (error) {
          chatHistory = [];
          require('fs').writeFileSync(out, JSON.stringify({ ok: false, error: error.message }));
          app.exit(1);
        }
      }, 700);
    }

    // 日程工具回归：--test-schedule-tool <报告文件>
    const sto = process.argv.indexOf('--test-schedule-tool');
    if (sto >= 0) {
      const out = process.argv[sto + 1] || 'schedule-tool-report.json';
      setTimeout(async () => {
        try {
          const created = await executeAssistantTool({
            name: 'create_schedule',
            arguments: {
              title: '自动化测试提醒',
              scheduledAt: new Date(Date.now() + 2 * 60_000).toISOString(),
              repeat: 'none',
              leadMinutes: 0,
              action: 'wave'
            }
          });
          const listed = await executeAssistantTool({ name: 'list_schedules', arguments: {} });
          await executeAssistantTool({ name: 'cancel_schedule', arguments: { id: created.schedule.id } });
          const after = await executeAssistantTool({ name: 'list_schedules', arguments: {} });
          const report = {
            ok: created.ok && listed.schedules.some((item) => item.id === created.schedule.id) && !after.schedules.some((item) => item.id === created.schedule.id),
            created,
            listedCount: listed.schedules.length,
            afterCount: after.schedules.length
          };
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        } catch (error) {
          require('fs').writeFileSync(out, JSON.stringify({ ok: false, error: error.message }));
          app.exit(1);
        }
      }, 500);
    }

    // 日程触发回归：--test-schedule-trigger <报告文件>
    const strg = process.argv.indexOf('--test-schedule-trigger');
    if (strg >= 0) {
      const out = process.argv[strg + 1] || 'schedule-trigger-report.json';
      setTimeout(() => {
        try {
          checkDueSchedules();
          const items = scheduleService ? scheduleService.list() : [];
          const report = {
            ok: items.length === 1 && items[0].enabled === false && Boolean(items[0].lastTriggeredAt),
            items
          };
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        } catch (error) {
          require('fs').writeFileSync(out, JSON.stringify({ ok: false, error: error.message }));
          app.exit(1);
        }
      }, 2200);
    }

    // AI 创建日程回归：--test-chat-schedule <报告文件>
    const csch = process.argv.indexOf('--test-chat-schedule');
    if (csch >= 0) {
      const out = process.argv[csch + 1] || 'chat-schedule-report.json';
      setTimeout(async () => {
        try {
          const result = await handleChatMessage('请在 2 分钟后提醒我喝水。必须调用 create_schedule 工具，repeat 使用 none，提醒动作使用 wave。');
          const schedules = scheduleService ? scheduleService.list() : [];
          const report = {
            ok: result.toolResults.some((item) => item.action === 'create_schedule' && item.ok) && schedules.length === 1,
            message: result.message,
            toolResults: result.toolResults,
            schedules
          };
          chatHistory = [];
          chatMemory = [];
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        } catch (error) {
          chatHistory = [];
          chatMemory = [];
          require('fs').writeFileSync(out, JSON.stringify({ ok: false, error: error.message }));
          app.exit(1);
        }
      }, 700);
    }

    // 多轮工具回归：--test-chat-multi-turn <报告文件>
    const cmt = process.argv.indexOf('--test-chat-multi-turn');
    if (cmt >= 0) {
      const out = process.argv[cmt + 1] || 'chat-multi-turn-report.json';
      setTimeout(async () => {
        try {
          const result = await handleChatMessage('请读取我的剪贴板，然后用一句话总结。');
          const report = {
            ok: result.toolResults.some((item) => item.action === 'read_clipboard' && item.ok)
              && result.message.text.includes('测试剪贴板'),
            result
          };
          chatHistory = [];
          chatMemory = [];
          require('fs').writeFileSync(out, JSON.stringify(report));
          app.exit(report.ok ? 0 : 1);
        } catch (error) {
          chatHistory = [];
          chatMemory = [];
          require('fs').writeFileSync(out, JSON.stringify({ ok: false, error: error.message }));
          app.exit(1);
        }
      }, 600);
    }

    // 从环境导入 AI 凭据：--import-ai-env <报告文件>；报告和日志不包含 Key。
    const ime = process.argv.indexOf('--import-ai-env');
    if (ime >= 0) {
      const out = process.argv[ime + 1] || 'ai-import-report.json';
      try {
        const apiKey = String(process.env.YUNDUO_AI_KEY || '').trim();
        if (!apiKey) throw new Error('环境中没有 YUNDUO_AI_KEY');
        if (!safeStorage || !safeStorage.isEncryptionAvailable()) throw new Error('Windows 加密存储不可用');
        settings.ai.baseUrl = normalizeAiBaseUrl(process.env.YUNDUO_AI_BASE_URL || DEFAULT_AI_BASE_URL)
          .replace(/\/responses$/i, '');
        settings.ai.model = String(process.env.YUNDUO_AI_MODEL || DEFAULT_AI_MODEL).trim();
        settings.ai.apiKeyEnc = safeStorage.encryptString(apiKey).toString('base64');
        saveSettings();
        const report = {
          ok: true,
          baseUrl: settings.ai.baseUrl,
          model: settings.ai.model,
          hasApiKey: Boolean(settings.ai.apiKeyEnc),
          enabled: settings.ai.enabled
        };
        require('fs').writeFileSync(out, JSON.stringify(report));
        app.exit(0);
      } catch (error) {
        require('fs').writeFileSync(out, JSON.stringify({ ok: false, error: error.message }));
        app.exit(1);
      }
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
    if (speechWindow && !speechWindow.isDestroyed() && speechWindow.isVisible()) positionSpeechWindow();
  });

  mainWindow.on('resize', () => {
    enforceWindowSize();
    if (speechWindow && !speechWindow.isDestroyed() && speechWindow.isVisible()) positionSpeechWindow();
  });

  // 与「显示桌面」/任务栏最小化保持同步：窗口被系统最小化时，托盘菜单应显示「显示 云朵」
  mainWindow.on('minimize', () => {
    hideSpeech();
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

ipcMain.handle('pet:get-initial-state', () => ({ ...pet, displayName: displayName(), scale: settings.scale, autoInteract: settings.ai.autoInteract }));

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
ipcMain.on('update:cancel', () => {
  if (updateAbortController) updateAbortController.abort();
  closeUpdateWindow();
});
ipcMain.handle('ai:get-settings', () => aiSettingsView());
ipcMain.handle('ai:save-settings', (_event, payload) => saveAiSettings(payload));
ipcMain.handle('ai:test', (_event, payload) => testAiConnection(payload));
ipcMain.handle('ai:test-search', (_event, payload) => testWebSearch(payload));
ipcMain.handle('chat:read-file', (_event, filename) => readAttachment(filename, settings.ai.supportsImages));
ipcMain.handle('preferences:list', () => preferences.maintain(preferenceStore).items);
ipcMain.handle('preferences:organize', () => {
  preferences.maintain(preferenceStore);
  return savePreferences();
});
ipcMain.handle('preferences:remove', (_event, id) => {
  preferenceStore.items = preferenceStore.items.filter((item) => item.id !== id);
  return savePreferences();
});
ipcMain.handle('preferences:clear', () => {
  preferenceStore = preferences.emptyStore();
  return savePreferences();
});
ipcMain.handle('speech:continue-topic', () => continueSpeechTopic());
ipcMain.handle('chat:get-history', () => chatHistoryView());
ipcMain.handle('chat:send', (_event, text) => handleChatMessage(text));
ipcMain.handle('chat:clear', () => {
  if (chatBusy) throw new Error('请等云朵回复后再清空');
  chatHistory = [];
  chatMemory = [];
  emitChatHistory();
  return { ok: true };
});
ipcMain.handle('chat:open-output', (_event, target) => openChatOutput(target));
ipcMain.handle('chat:open-link', (_event, target) => {
  const url = new URL(target);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('链接格式不受支持');
  return shell.openExternal(url.href);
});
ipcMain.handle('panel:tool', (_event, tool) => {
  const tools = { chat: openChatWindow, settings: openAiSettings, schedule: openScheduleManager, scale: openScalePanel,
    successor: () => shell.openExternal('https://github.com/KindLittleTurtle/dawanji-desktop-pet/releases/latest'),
    update: () => performUpdateCheck({ manual: true }) };
  if (Object.hasOwn(tools, tool)) return tools[tool]();
});
ipcMain.handle('panel:play', (_event, action) => {
  const row = pet.rows.find((item) => item.id === action);
  if (row) playState(row.id, row.id === 'idle' ? 0 : row.transientMs || row.cycleMs || 3000);
});
ipcMain.handle('pet:restore', () => setWindowVisibility(true));
ipcMain.handle('schedule:list', () => scheduleService ? scheduleService.list() : []);
ipcMain.handle('schedule:create', (_event, payload) => {
  if (!scheduleService) throw new Error('日程服务尚未启动');
  const action = allowedAiActions().includes(payload?.action) ? payload.action : 'wave';
  return scheduleService.create({ ...payload, action });
});
ipcMain.handle('schedule:cancel', (_event, id) => {
  if (!scheduleService) throw new Error('日程服务尚未启动');
  return scheduleService.cancel(id);
});
ipcMain.on('pet:interaction', (_event, type) => {
  if (!['click', 'double-click', 'drag-end'].includes(type)) return;
  setTimeout(() => { generateAiInteraction(type); }, 350);
});

process.on('uncaughtException', (error) => {
  log('uncaughtException', error);
  try {
    dialog.showErrorBox('桌面宠物 运行出错', error.message);
  } catch {}
});

app.whenReady().then(() => {
  if (!primaryInstance) return;
  if (app.setAppUserModelId) app.setAppUserModelId('com.dsh.pet.yunduo');
  log('whenReady', `electron=${process.versions.electron}`, `chrome=${process.versions.chrome}`,
    `platform=${process.platform}`, `cwd=${process.cwd()}`, `resources=${process.resourcesPath}`,
    `RUN_AS_NODE=${process.env.ELECTRON_RUN_AS_NODE || ''}`);
  if (process.platform === 'darwin' && app.dock) app.dock.hide();
  try {
    loadPet();
    settings = readSettings();
    preferenceStore = preferences.maintain(preferences.load(app.getPath('userData')));
    log('pet loaded', pet.displayName, `rows=${pet.rows.length}`, `scale=${settings.scale}`, `hidden=${settings.hidden}`);
    createWindow();
    log('window created');
    createTray();
    globalShortcut?.register('CommandOrControl+Alt+Y', () => setWindowVisibility(settings.hidden));
    if (settings.hidden && globalShortcut) setTimeout(updateRestoreChip, 1500).unref();
    log('tray created');
    initializeScheduleService();
    if (powerMonitor && powerMonitor.on) powerMonitor.on('resume', checkDueSchedules);
    restartAiServices();
    scheduleAutomaticUpdateCheck();
    if (process.argv.includes('--utility=panel')) openPanel();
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
app.on('second-instance', () => { if (settings) setWindowVisibility(true); });
app.on('will-quit', () => globalShortcut?.unregisterAll());
// 注册该监听器即可阻止 Electron 在关闭全部窗口后自动退出。
// 不要调用 event.preventDefault()：此事件不会传入 event 对象。
app.on('window-all-closed', () => {});
