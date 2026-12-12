const { app, BrowserWindow, ipcMain, Menu, Tray, screen, nativeImage, safeStorage, shell,
  globalShortcut, powerMonitor, Notification } = require('electron');
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { discoverCharacters, seedCharacterLibrary } = require('./catalog');
const { PetGroup, modelReply, demoReply } = require('./group');
const { normalizeBaseUrl, categorizeProcess, preferences, readAttachment, updater } = require('./ai-runtime');
const { PetServices } = require('./pet-services');
const { checkProgramUpdate, downloadProgramUpdate, updateRepo } = require('./program-updater');
const { migrateProfile } = require('./profile');

const smoke = !app.isPackaged && process.argv.includes('--smoke');
const profile = smoke ? process.env.DAWANJI_SMOKE_PROFILE : null;
const dataOverride = profile || process.env.DAWANJI_USER_DATA;
const dataDirectory = path.resolve(dataOverride || (app.isPackaged
  ? path.join(app.getPath('appData'), 'dawanji-desktop') : path.join(__dirname, 'userdata')));
fs.mkdirSync(dataDirectory, { recursive: true });
app.setPath('userData', dataDirectory);
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

const catalog = Object.create(null);
const charactersDirectory = path.join(dataDirectory, 'characters');
const pets = new Map();
const toolWindows = new Map();
const sharedUI = app.isPackaged ? path.join(__dirname, 'shared-ui') : path.join(__dirname, '../../pets/yunduo/src/renderer');
let control;
let tray;
let stopping = false;
let provider;
let serial = 0;
let saved;
let saveTimer;
let characterErrors = [];
let lastCategory = '使用电脑';
let systemTimer;
let availableUpdate;
let updateController;
let automaticUpdateTimer;

function readSettings() {
  try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8')) || {}; }
  catch { return {}; }
}

function writeSettings() {
  const root = app.getPath('userData');
  fs.mkdirSync(root, { recursive: true });
  const target = path.join(root, 'settings.json');
  const temp = `${target}.tmp`;
  const entries = Array.from(pets, ([id, pet]) => [id, {
    visible: pet.visible, scale: pet.scale, position: pet.window?.getPosition() || pet.position,
    autonomous: pet.autonomous, alwaysOnTop: pet.alwaysOnTop, model: pet.services.settings,
  }]);
  fs.writeFileSync(temp, JSON.stringify({ provider, pets: Object.fromEntries(entries) }, null, 2));
  fs.renameSync(temp, target);
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { writeSettings(); } catch (error) { console.error(error.message); } }, 250);
}

function runtimeProvider() {
  let apiKey = '';
  try { if (provider.key && safeStorage.isEncryptionAvailable()) apiKey = safeStorage.decryptString(Buffer.from(provider.key, 'base64')); }
  catch {}
  return { baseUrl: provider.baseUrl, model: provider.model, apiStyle: provider.apiStyle, apiKey };
}

function publicProvider() {
  return { baseUrl: provider.baseUrl, model: provider.model, apiStyle: provider.apiStyle,
    hasKey: Boolean(runtimeProvider().apiKey), proactive: provider.proactive === true,
    updateRepo: provider.updateRepo || '', mirror: provider.mirror || 'auto',
    loginSupported: app.isPackaged && ['win32', 'darwin'].includes(process.platform),
    login: app.isPackaged && ['win32', 'darwin'].includes(process.platform) && app.getLoginItemSettings().openAtLogin,
  };
}

const group = new PetGroup(catalog, {
  reply: (pet, context) => {
    const config = pets.get(pet.id)?.services.runtime() || runtimeProvider();
    if (!config.apiKey || !config.model || config.enabled === false) return demoReply(pet, context);
    return modelReply(pet, context, config);
  },
  onChanged: () => publish(),
});

function snapshot() {
  const { messages, busy } = group.snapshot();
  return { messages, busy, provider: publicProvider(), characterErrors, pets: Array.from(pets, ([id, pet]) => ({
    id, name: pet.services.view().characterName, avatar: pet.info.avatar, visible: pet.visible,
    autonomous: pet.autonomous, scale: pet.scale,
    alwaysOnTop: pet.alwaysOnTop,
    actions: Object.entries(pet.info.actions).filter(([action]) => action !== 'idle').map(([action, data]) => ({ id: action, label: data.label })),
  })) };
}

function publish() {
  if (control && !control.isDestroyed() && !control.webContents.isLoading()) control.webContents.send('dawanji:state', snapshot());
}

function constrain(pet, position) {
  const [width, height] = [pet.info.width, pet.info.height].map((value) => Math.round(value * pet.scale));
  const [x, y] = position;
  const work = screen.getDisplayMatching({ x, y, width, height }).workArea;
  return { x: Math.round(Math.max(work.x, Math.min(x, work.x + work.width - width))),
    y: Math.round(Math.max(work.y, Math.min(y, work.y + work.height - height))), width, height };
}

async function loadTrayIcon() {
  try {
    const image = nativeImage.createFromBuffer(fs.readFileSync(path.join(__dirname, 'tray.png')));
    if (!image.isEmpty()) return image;
  } catch (error) {
    console.warn('无法读取托盘图标', error.message);
  }
  return app.getFileIcon(process.execPath, { size: 'normal' });
}

function sizeTrayIcon(image) {
  const size = Math.round(16 * screen.getPrimaryDisplay().scaleFactor);
  return image.resize({ width: size, height: size, quality: 'best' });
}

function menu() {
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: '打开控制台', click: openControl },
    ...(availableUpdate?.updateAvailable ? [{ label: `新版本 ${availableUpdate.latestVersion}`, click: openControl }] : []),
    ...Array.from(pets, ([id, pet]) => ({ label: pet.info.name, type: 'checkbox', checked: pet.visible,
      click: (item) => changePet(id, { visible: item.checked }) })),
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  ]));
}

function windowOptions() {
  return { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false };
}

function openControl() {
  if (!control || control.isDestroyed()) {
    control = new BrowserWindow({ width: 480, height: 552, minWidth: 410, minHeight: 450,
      title: '大湾鸡桌宠', backgroundColor: '#181a1e', webPreferences: windowOptions(),
      ...(process.platform === 'win32' ? {
        titleBarStyle: 'hidden', titleBarOverlay: { color: '#181a1e', symbolColor: '#dce6ee', height: 40 },
      } : {}),
    });
    control.removeMenu();
    control.loadFile(path.join(__dirname, 'index.html'));
    control.on('close', (event) => {
      if (stopping) return;
      event.preventDefault();
      control.webContents.send('dawanji:show-console');
      const trayVisible = process.platform !== 'win32' ? Boolean(tray) : tray?.getBounds()?.width > 0;
      if (trayVisible) control.hide();
      else control.minimize();
    });
  } else {
    control.webContents.send('dawanji:show-console');
    if (control.isMinimized()) control.restore();
  }
  control.show();
  control.focus();
}

function sendToTools(id, channel, payload, kind) {
  for (const [win, role] of toolWindows) {
    if (role.id === id && (!kind || role.kind === kind) && !win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function openTool(id, kind) {
  const pet = pets.get(id);
  const windows = {
    chat: ['聊天与办公', 560, 720], settings: ['AI 与角色', 585, 740],
    schedule: ['日程', 450, 650], scale: ['显示大小', 310, 128], gallery: ['动作画廊', 520, 590],
  };
  if (!pet || !Object.hasOwn(windows, kind)) throw new Error('找不到该角色工具');
  let win = [...toolWindows].find(([, role]) => role.id === id && role.kind === kind)?.[0];
  if (!win || win.isDestroyed()) {
    const [label, width, height] = windows[kind];
    win = new BrowserWindow({ title: `${pet.services.view().characterName} · ${label}`, width, height,
      resizable: kind !== 'scale', backgroundColor: '#191c21', webPreferences: windowOptions() });
    toolWindows.set(win, { id, kind });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('page-title-updated', (event) => event.preventDefault());
    win.on('close', (event) => { if (!stopping) { event.preventDefault(); win.hide(); } });
    win.on('closed', () => toolWindows.delete(win));
    win.webContents.once('did-finish-load', () => {
      win.webContents.insertCSS(
        'html, body { background-color: #191c21; color: #f2f4f6; } .primary, .send { background: #dbe5ed !important; color: #252930 !important; } .msg.user .bubble { background: #3e4853 !important; color: #f2f4f6 !important; }',
      ).catch(() => {});
      if (kind === 'scale' && !win.isDestroyed()) win.webContents.send('tool:scale', pet.scale);
    });
    win.loadFile(path.join(kind === 'gallery' ? __dirname : sharedUI, `${kind === 'settings' ? 'ai-settings' : kind}.html`), { query: { role: id } });
  }
  win.show();
  win.focus();
  if (kind === 'chat') sendToTools(id, 'tool:history', pet.services.history(), 'chat');
  return win;
}

function toolPet(event, expected) {
  const win = BrowserWindow.fromWebContents(event.sender);
  const role = toolWindows.get(win);
  const permitted = Array.isArray(expected) ? expected.includes(role?.kind) : role?.kind === expected;
  const pet = permitted ? pets.get(role.id) : null;
  if (!pet) throw new Error('该操作不可在此窗口使用');
  return pet;
}

function continueSpeech(pet) {
  if (!pet?.speech) return;
  const { text, source } = pet.speech;
  pet.speech = null;
  closeBubble(pet);
  if (source !== 'chat') pet.services.addTopic(text);
  openTool(pet.info.id, 'chat');
}

function closeBubble(pet) {
  clearTimeout(pet.bubbleTimer);
  if (pet.bubble && !pet.bubble.isDestroyed()) pet.bubble.destroy();
  pet.bubble = null;
}

function placeBubble(pet) {
  const popup = pet.bubble;
  if (!popup || popup.isDestroyed()) return;
  const bounds = pet.window.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(304, area.width);
  const height = 112;
  const center = bounds.x + bounds.width / 2;
  const x = Math.round(Math.max(area.x, Math.min(center - width / 2, area.x + area.width - width)));
  const below = bounds.y - height + 7 < area.y;
  const y = below ? Math.min(area.y + area.height - height, bounds.y + bounds.height - 7) : bounds.y - height + 7;
  const anchor = Math.round(Math.max(24, Math.min(width - 44, center - x - 10)));
  popup.setBounds({ x, y, width, height });
  popup.webContents.send('speech:position', { below, anchor });
}

function showBubble(pet, speech, source) {
  pet.speech = { text: String(speech).slice(0, 180), source };
  if (!pet.bubble || pet.bubble.isDestroyed()) {
    const popup = new BrowserWindow({ parent: pet.window, show: false, frame: false, transparent: true,
      backgroundColor: '#00000000', focusable: false, resizable: false, skipTaskbar: true,
      alwaysOnTop: pet.alwaysOnTop, hasShadow: false, webPreferences: windowOptions() });
    pet.bubble = popup;
    popup.once('ready-to-show', () => { if (pet.bubble === popup) displayBubble(pet); });
    popup.loadFile(path.join(__dirname, 'speech.html'), { query: { role: pet.info.id } });
  } else if (!pet.bubble.webContents.isLoading()) displayBubble(pet);
}

function displayBubble(pet) {
  if (!pet.visible || !pet.speech) return;
  placeBubble(pet);
  pet.bubble.webContents.send('speech:show', { name: pet.services.view().characterName, text: pet.speech.text });
  pet.bubble.showInactive();
  clearTimeout(pet.bubbleTimer);
  pet.bubbleTimer = setTimeout(() => closeBubble(pet), 6500);
}

function openPet(pet) {
  if (!pet.window || pet.window.isDestroyed()) {
    pet.window = new BrowserWindow({ ...constrain(pet, pet.position), title: pet.info.name,
      transparent: true, backgroundColor: '#00000000', frame: false, resizable: false, alwaysOnTop: pet.alwaysOnTop, skipTaskbar: true,
      hasShadow: false, show: false, webPreferences: windowOptions() });
    pet.window.removeMenu();
    pet.window.setVisibleOnAllWorkspaces(true);
    pet.window.on('close', (event) => { if (!stopping) { event.preventDefault(); changePet(pet.info.id, { visible: false }); } });
    pet.window.on('moved', scheduleSave);
    pet.window.on('move', () => placeBubble(pet));
    pet.window.on('resize', () => placeBubble(pet));
    pet.window.once('ready-to-show', () => {
      pet.ready = true;
      if (pet.visible) pet.window.showInactive();
    });
    pet.window.loadFile(path.join(__dirname, 'pet.html'));
  } else if (pet.ready) pet.window.showInactive();
}

function refreshCharacters() {
  if (group.busy || Array.from(pets.values()).some((pet) => pet.services.busy)) throw new Error('请等对话回复后再刷新角色');
  seedCharacterLibrary(charactersDirectory);
  const discovered = discoverCharacters(charactersDirectory);
  characterErrors = discovered.errors;
  const previousSettings = { ...saved.pets };
  for (const [id, pet] of pets) {
    if (JSON.stringify(pet.info) === JSON.stringify(discovered.catalog[id])) continue;
    previousSettings[id] = { visible: pet.visible, scale: pet.scale, autonomous: pet.autonomous, alwaysOnTop: pet.alwaysOnTop,
      model: pet.services.settings,
      position: pet.window?.getPosition() || pet.position };
    pet.visible = false;
    clearTimeout(pet.timer);
    closeBubble(pet);
    pet.window?.destroy();
    for (const [win, role] of toolWindows) if (role.id === id) win.destroy();
    pets.delete(id);
    delete catalog[id];
  }
  const work = screen.getPrimaryDisplay().workArea;
  for (const [index, info] of Object.values(discovered.catalog).entries()) {
    if (pets.has(info.id)) continue;
    catalog[info.id] = info;
    const setting = previousSettings[info.id] || {};
    const pet = { info, visible: setting.visible !== false, autonomous: setting.autonomous !== false, ready: false,
      alwaysOnTop: setting.alwaysOnTop !== false, scale: scaleOf(setting.scale) || 1,
      position: Array.isArray(setting.position) && setting.position.length === 2 && setting.position.every(Number.isFinite)
        ? setting.position : [work.x + work.width - (index % 4 + 1) * 210, work.y + work.height - (Math.floor(index / 4) + 1) * 230] };
    pets.set(info.id, pet);
    pet.services = new PetServices(info, dataDirectory, setting.model, {
      globalProvider: runtimeProvider,
      preferencesChanged: () => sendToTools(info.id, 'tool:preferences', null, 'settings'),
      chatChanged: (value) => sendToTools(info.id, 'tool:history', value, 'chat'),
      playChatAction: (action, text) => playAction(info.id, action, 'chat', text),
      category: () => lastCategory,
      officeRoot: process.env.DAWANJI_OFFICE_ROOT || app.getPath('desktop'),
    });
    if (pet.visible) openPet(pet);
    scheduleProactive(pet);
  }
  menu();
  publish();
  return snapshot();
}

function scaleOf(value) {
  return Number.isFinite(value) && value >= 0.5 && value <= 2.5 ? Math.round(value * 20) / 20 : null;
}

function changePet(id, input) {
  const pet = pets.get(id);
  if (!pet) throw new Error('桌宠不存在');
  const scale = scaleOf(input.scale);
  if (scale) {
    pet.scale = scale;
    if (pet.window) pet.window.setBounds(constrain(pet, pet.window.getPosition()));
    sendToTools(id, 'tool:scale', scale, 'scale');
  }
  if (typeof input.alwaysOnTop === 'boolean') {
    pet.alwaysOnTop = input.alwaysOnTop;
    pet.window?.setAlwaysOnTop(pet.alwaysOnTop);
    pet.bubble?.setAlwaysOnTop(pet.alwaysOnTop);
  }
  if (typeof input.autonomous === 'boolean') {
    pet.autonomous = input.autonomous;
    scheduleProactive(pet);
  }
  if (typeof input.visible === 'boolean') {
    pet.visible = input.visible;
    if (pet.visible) openPet(pet);
    else {
      pet.pending = null;
      closeBubble(pet);
      pet.window?.hide();
    }
    scheduleProactive(pet);
  }
  if (input.resetPosition === true) {
    const work = screen.getPrimaryDisplay().workArea;
    const index = [...pets.keys()].indexOf(id);
    pet.position = [work.x + work.width - (index % 4 + 1) * 210, work.y + work.height - (Math.floor(index / 4) + 1) * 230];
    if (pet.window) pet.window.setBounds(constrain(pet, pet.position));
  }
  menu();
  scheduleSave();
  publish();
  return snapshot();
}

function playAction(id, action, source = 'manual', speech = '') {
  const pet = pets.get(id);
  if (!pet || !Object.hasOwn(pet.info.actions, action) || !pet.visible || !pet.ready) return false;
  const token = ++serial;
  pet.pending = source === 'proactive' ? { token, action } : null;
  if (speech) showBubble(pet, speech, source);
  pet.window.webContents.send('dawanji:action', { token, action });
  return true;
}

async function proactive(pet, demoOnly = false) {
  if (!pet.visible || !pet.ready || pet.thinking || !pet.info.auto.length) return false;
  pet.thinking = true;
  try {
    let action = pet.info.auto[Math.floor(Math.random() * pet.info.auto.length)];
    let text = '';
    const config = pet.services.runtime();
    const timedSpeech = Date.now() - (pet.lastAiAt || 0) >= pet.services.settings.proactiveMinutes * 60_000;
    if ((provider.proactive || pet.services.settings.proactive) && timedSpeech && config.enabled && config.apiKey && config.model && !demoOnly) {
      try {
        pet.lastAiAt = Date.now();
        const context = pet.services.context(config, 'idle');
        delete context.preferences;
        const result = await modelReply(pet.info, context, config, 'proactive');
        action = result.action && result.action !== 'idle' ? result.action : action;
        text = result.text;
      } catch (error) { console.error(error.message); }
    }
    if (!text && (pet.services.settings.proactive || demoOnly)) text = pet.info.demo.text;
    const played = pets.get(pet.info.id) === pet && playAction(pet.info.id, action, 'proactive', text);
    if (played && pet.services.settings.roam && !demoOnly && !pet.drag && config.enabled) moveAround(pet, config).catch(() => {});
    return played;
  } finally { pet.thinking = false; }
}

async function moveAround(pet, config) {
  if (!config.apiKey || !config.model || Date.now() - (pet.lastRoamAt || 0) < 4 * 60_000) return;
  pet.lastRoamAt = Date.now();
  const { requestResponse, outputTextFromPayload } = require('./ai-runtime');
  const { payload } = await requestResponse({ ...config, instructions: `你是${pet.info.name}。只返回 left、right、up、down 或 stay。`,
    input: '可选择走一小段，或留在原地。', maxOutputTokens: 32, timeoutMs: 12000 });
  const vector = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[outputTextFromPayload(payload).trim().toLowerCase()];
  if (!Array.isArray(vector) || !pet.visible || pet.drag) return;
  const [x, y] = pet.window.getPosition();
  const end = constrain(pet, [x + vector[0] * 95, y + vector[1] * 95]);
  if (end.x === x && end.y === y) return;
  const walking = Object.hasOwn(pet.info.actions, 'run') ? 'run' : pet.info.auto[0];
  if (walking) playAction(pet.info.id, walking, 'proactive');
  for (let step = 1; step <= 10; step++) {
    if (!pet.visible || pet.drag || pet.window.isDestroyed()) break;
    pet.window.setPosition(Math.round(x + (end.x - x) * step / 10), Math.round(y + (end.y - y) * step / 10));
    await new Promise((resolve) => setTimeout(resolve, 55));
  }
}

function checkReminders() {
  for (const pet of pets.values()) {
    for (const item of pet.services.schedule.due()) {
      pet.services.schedule.markTriggered(item.id, item.occurrence);
      playAction(pet.info.id, pet.services.validAction(item.action), 'schedule', `提醒：${item.title}`);
      if (Notification.isSupported()) {
        const toast = new Notification({ title: `${pet.services.view().characterName} · 日程`, body: item.title });
        toast.on('click', () => openTool(pet.info.id, 'schedule'));
        toast.show();
      }
    }
    sendToTools(pet.info.id, 'tool:schedules', null, 'schedule');
  }
}

function pollCategory() {
  if (process.platform !== 'win32' || !Array.from(pets.values()).some((pet) => pet.services.settings.shareContext)) return;
  const script = app.isPackaged ? path.join(process.resourcesPath, 'windows-context.ps1')
    : path.join(__dirname, '../../pets/yunduo/src/windows-context.ps1');
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', script], { windowsHide: true, timeout: 3500 }, (error, output) => {
    if (!error) {
      try { lastCategory = categorizeProcess(JSON.parse(output).processName); } catch {}
    }
  });
}

function scheduleProactive(pet) {
  clearTimeout(pet.timer);
  if (!pet.visible || !pet.autonomous || !pet.info.auto.length || smoke) return;
  pet.timer = setTimeout(async () => {
    if (pet.autonomous) await proactive(pet);
    scheduleProactive(pet);
  }, (60 + Math.random() * 60) * 1000);
}

function petFrom(event) {
  return Array.from(pets.values()).find((pet) => pet.window?.webContents === event.sender);
}

function controlOnly(event) {
  if (event.sender !== control?.webContents) throw new Error('请从控制台执行此操作');
}

ipcMain.handle('dawanji:init', (event) => {
  const pet = petFrom(event);
  if (pet) return { pet: pet.info };
  controlOnly(event);
  return snapshot();
});
ipcMain.handle('dawanji:pet', (event, id, settings) => { controlOnly(event); return changePet(id, settings || {}); });
ipcMain.handle('dawanji:open-tool', (event, id, kind) => { controlOnly(event); openTool(id, kind); });
ipcMain.handle('dawanji:play', (event, id, action) => { controlOnly(event); return playAction(id, action); });
ipcMain.handle('dawanji:demo-action', (event, id) => {
  controlOnly(event);
  const pet = pets.get(id);
  if (!pet) throw new Error('桌宠不存在');
  return proactive(pet, true);
});
ipcMain.handle('dawanji:send', (event, text, ids) => { controlOnly(event); return group.send(text, ids, playAction); });
ipcMain.handle('dawanji:clear', (event) => { controlOnly(event); return group.clear(); });
ipcMain.handle('dawanji:character-folder', async (event) => {
  controlOnly(event);
  const error = await shell.openPath(charactersDirectory);
  if (error) throw new Error(error);
});
ipcMain.handle('dawanji:reload-characters', (event) => {
  controlOnly(event);
  if (group.busy) throw new Error('请等本轮回复后再刷新角色');
  const state = refreshCharacters();
  scheduleSave();
  return state;
});
ipcMain.handle('dawanji:provider', (event, raw = {}) => {
  controlOnly(event);
  const baseUrl = String(raw.baseUrl || '').trim();
  const model = String(raw.model || '').trim();
  if (baseUrl) normalizeBaseUrl(baseUrl);
  let key = raw.clearKey ? '' : provider.key;
  if (raw.apiKey) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('系统安全存储不可用');
    key = safeStorage.encryptString(String(raw.apiKey).trim()).toString('base64');
  }
  if (key && (!baseUrl || !model)) throw new Error('请同时填写接口地址和模型');
  provider = { ...provider, baseUrl, model, key, apiStyle: ['responses', 'chat'].includes(raw.apiStyle) ? raw.apiStyle : 'auto', proactive: raw.proactive === true };
  writeSettings();
  publish();
  return publicProvider();
});

ipcMain.handle('dawanji:system', (event, raw = {}) => {
  controlOnly(event);
  const repo = updateRepo(raw.updateRepo);
  if (provider.updateRepo !== repo) provider.lastUpdateAt = 0;
  provider.updateRepo = repo;
  provider.mirror = ['auto', 'direct', 'ghfast', 'ghproxy', 'ghproxyNet'].includes(raw.mirror) ? raw.mirror : 'auto';
  if (publicProvider().loginSupported && typeof raw.login === 'boolean') app.setLoginItemSettings({ openAtLogin: raw.login });
  availableUpdate = null;
  writeSettings();
  scheduleUpdateCheck();
  return publicProvider();
});

async function refreshUpdateInfo() {
  const repo = provider.updateRepo;
  const result = await checkProgramUpdate({ repo, currentVersion: app.getVersion() });
  if (provider.updateRepo !== repo) throw new Error('更新仓库已改变，请重新检查');
  availableUpdate = result;
  provider.lastUpdateAt = Date.now();
  writeSettings();
  menu();
  return result;
}

function scheduleUpdateCheck() {
  clearTimeout(automaticUpdateTimer);
  if (!app.isPackaged || !provider.updateRepo) return;
  const interval = 24 * 60 * 60 * 1000;
  const elapsed = Date.now() - Number(provider.lastUpdateAt || 0);
  automaticUpdateTimer = setTimeout(async () => {
    try { await refreshUpdateInfo(); }
    catch {
      provider.lastUpdateAt = Date.now();
    } finally { if (!stopping) scheduleUpdateCheck(); }
  }, Math.max(8000, interval - elapsed));
}

ipcMain.handle('dawanji:check-update', async (event) => {
  controlOnly(event);
  const result = await refreshUpdateInfo();
  scheduleUpdateCheck();
  return { latestVersion: result.latestVersion, updateAvailable: result.updateAvailable, installable: Boolean(result.asset && app.isPackaged),
    notes: String(result.release.body || '').slice(0, 1600) };
});
ipcMain.handle('dawanji:open-release', (event) => {
  controlOnly(event);
  if (availableUpdate?.releaseUrl.startsWith('https://github.com/')) return shell.openExternal(availableUpdate.releaseUrl);
});
ipcMain.handle('dawanji:install-update', async (event) => {
  controlOnly(event);
  if (!app.isPackaged || !availableUpdate || availableUpdate.repo !== provider.updateRepo) throw new Error('请在成品窗口先检查更新');
  if (updateController) throw new Error('更新下载进行中');
  updateController = new AbortController();
  const timeout = setTimeout(() => updateController.abort(), 180000);
  try {
    const destination = await downloadProgramUpdate({ result: availableUpdate, root: path.join(dataDirectory, 'updates'),
      mirror: provider.mirror, signal: updateController.signal,
      onProgress: ({ percent }) => { if (!control.isDestroyed()) control.webContents.send('dawanji:update-progress', percent); },
    });
    if (process.platform === 'linux' && /\.AppImage$/i.test(destination)) {
      fs.chmodSync(destination, 0o700);
      const child = spawn(destination, [], { detached: true, stdio: 'ignore' });
      await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      child.unref();
    } else {
      const error = await shell.openPath(destination);
      if (error) throw new Error(error);
    }
    if (process.platform === 'win32' || /\.AppImage$/i.test(destination)) app.quit();
    return '已核验并打开更新包';
  } finally { clearTimeout(timeout); updateController = null; }
});
ipcMain.handle('dawanji:cancel-update', (event) => { controlOnly(event); updateController?.abort(); });

ipcMain.handle('tool:request', (event, command, payload) => {
  const handlers = new Map([
    ['settings', [['get', (pet) => ({ ...pet.services.view(), updateRepo: provider.updateRepo || '' })],
      ['save', (pet) => {
        const updated = pet.services.saveSettings(payload);
        if (typeof payload.updateRepo === 'string') provider.updateRepo = updateRepo(payload.updateRepo);
        if (typeof payload.autoInteract === 'boolean') changePet(pet.info.id, { autonomous: payload.autoInteract });
        writeSettings();
        sendToTools(pet.info.id, 'tool:settings', updated);
        scheduleProactive(pet);
        publish();
        return updated;
      }],
      ['test', (pet) => pet.services.connection(payload)], ['search', (pet) => pet.services.connection(payload, true)],
      ['preferences', (pet) => preferences.maintain(pet.services.preferences).items],
      ['organize', (pet) => { preferences.maintain(pet.services.preferences); return pet.services.writePreferences(); }],
      ['removePreference', (pet) => {
        pet.services.preferences.items = pet.services.preferences.items.filter((item) => item.id !== payload);
        return pet.services.writePreferences();
      }], ['clearPreferences', (pet) => { pet.services.preferences = preferences.emptyStore(); return pet.services.writePreferences(); }]]],
    ['chat', [['get', (pet) => pet.services.view()], ['history', (pet) => pet.services.history()],
      ['send', (pet) => pet.services.chat(payload)], ['clear', (pet) => pet.services.clearChat()],
      ['file', (pet) => readAttachment(payload, pet.services.settings.supportsImages)],
      ['output', (pet) => pet.services.openOutput(payload)], ['link', (pet) => pet.services.openLink(payload)]]],
    ['schedule', [['list', (pet) => pet.services.schedule.list()], ['actions', actionChoices],
      ['create', (pet) => pet.services.schedule.create({ ...payload, action: pet.services.validAction(payload?.action) })],
      ['cancel', (pet) => pet.services.schedule.cancel(payload)]]],
    ['scale', [['set', (pet) => changePet(pet.info.id, { scale: payload })],
      ['close', () => BrowserWindow.fromWebContents(event.sender).hide()]]],
    ['gallery', [['manifest', (pet) => pet.info], ['play', (pet) => playAction(pet.info.id, payload)]]],
  ]);
  const role = toolWindows.get(BrowserWindow.fromWebContents(event.sender));
  if (role && command === 'character') return toolPet(event, role.kind).services.view().characterName;
  const handler = handlers.get(role?.kind)?.find(([name]) => name === command)?.[1];
  if (!handler) throw new Error('不支持的角色工具操作');
  const pet = toolPet(event, role.kind);
  if (command === 'get') return { ...handler(pet), autoInteract: pet.autonomous };
  return handler(pet);
});

function actionChoices(pet) {
  return Object.entries(pet.info.actions).map(([id, action]) => ({ id, label: action.label }));
}

ipcMain.on('dawanji:painted', (event, token) => {
  const pet = petFrom(event);
  if (!pet?.pending || pet.pending.token !== token || !pet.visible) return;
  group.recordAction(pet.info.id, pet.pending.action);
  pet.pending = null;
});
ipcMain.on('dawanji:drag', (event, phase, position) => {
  const pet = petFrom(event);
  if (!pet || !Array.isArray(position) || position.length !== 2 || !position.every(Number.isFinite)) return;
  if (phase === 'begin') {
    const [x, y] = pet.window.getPosition();
    pet.drag = [x - position[0], y - position[1]];
  } else if (phase === 'move' && pet.drag) {
    const { x, y } = constrain(pet, [position[0] + pet.drag[0], position[1] + pet.drag[1]]);
    pet.window.setPosition(x, y);
  } else if (phase === 'end') pet.drag = null;
});
ipcMain.on('dawanji:click', async (event, doubleClick) => {
  const pet = petFrom(event);
  if (!pet) return;
  const action = pet.services.validAction(doubleClick ? 'jump' : 'pat');
  playAction(pet.info.id, action, 'manual');
  const config = pet.services.runtime();
  if (!config.enabled || !config.apiKey || !config.model || pet.thinking) {
    playAction(pet.info.id, action, 'proactive', pet.info.demo.text);
    return;
  }
  if (Date.now() - (pet.lastClickAiAt || 0) < 15000) return;
  pet.lastClickAiAt = Date.now();
  pet.thinking = true;
  try {
    const response = await modelReply(pet.info, { ...pet.services.context(config, doubleClick ? 'double-click' : 'click'), preferences: [] }, config, 'proactive');
    playAction(pet.info.id, pet.services.validAction(response.action || action), 'proactive', response.text);
  } catch { playAction(pet.info.id, action, 'proactive', pet.info.demo.text); }
  finally { pet.thinking = false; }
});
ipcMain.on('dawanji:open-controls', (event) => {
  const pet = petFrom(event);
  if (!pet) return;
  Menu.buildFromTemplate([
    { label: '打开控制台', click: openControl },
    { type: 'separator' },
    ...[['gallery', '动作画廊'], ['chat', '聊天与办公'], ['settings', 'AI 与角色'], ['schedule', '日程'], ['scale', '显示大小']]
      .map(([kind, label]) => ({ label, click: () => openTool(pet.info.id, kind) })),
    { label: '继续气泡话题', enabled: Boolean(pet.speech), click: () => continueSpeech(pet) },
    { label: '立即回应', click: () => proactive(pet) },
    { label: '始终置顶', type: 'checkbox', checked: pet.alwaysOnTop, click: (item) => changePet(pet.info.id, { alwaysOnTop: item.checked }) },
    { label: '回到右下角', click: () => changePet(pet.info.id, { resetPosition: true }) },
    { label: '隐藏', click: () => changePet(pet.info.id, { visible: false }) },
  ]).popup({ window: pet.window });
});
ipcMain.on('dawanji:continue-speech', (event) => {
  const pet = Array.from(pets.values()).find((entry) => entry.bubble?.webContents === event.sender);
  continueSpeech(pet);
});

app.whenReady().then(async () => {
  if (!primary) return;
  if (app.isPackaged && !dataOverride) migrateProfile(path.join(app.getPath('appData'), 'desktop-pet-manager'), dataDirectory);
  saved = readSettings();
  provider = saved.provider && typeof saved.provider === 'object' ? saved.provider : {};
  provider.updateRepo ??= updater.DEFAULT_REPO;
  refreshCharacters();
  const icon = await loadTrayIcon();
  const trayIcon = sizeTrayIcon(icon);
  tray = new Tray(trayIcon);
  tray.setToolTip('大湾鸡桌宠');
  tray.on('click', openControl);
  screen.on('display-metrics-changed', (_event, _display, metrics) => {
    if (metrics.includes('scaleFactor') && !tray.isDestroyed()) tray.setImage(sizeTrayIcon(icon));
  });
  menu();
  openControl();
  scheduleUpdateCheck();
  globalShortcut.register('CommandOrControl+Alt+G', openControl);
  systemTimer = setInterval(() => { checkReminders(); pollCategory(); }, 20000);
  powerMonitor.on('resume', checkReminders);
  checkReminders();
  if (smoke) {
    const { verify } = require('./smoke');
    await verify(control, pets, charactersDirectory, group, trayIcon, tray);
    app.quit();
  }
}).catch((error) => { console.error(error); app.exit(1); });

app.on('second-instance', () => { if (provider) openControl(); });
app.on('before-quit', () => {
  stopping = true;
  clearInterval(systemTimer);
  clearTimeout(automaticUpdateTimer);
  globalShortcut.unregisterAll();
  clearTimeout(saveTimer);
  for (const pet of pets.values()) {
    clearTimeout(pet.timer);
    closeBubble(pet);
  }
  if (provider && !smoke) {
    try { writeSettings(); } catch (error) { console.error(error.message); }
  }
});
app.on('window-all-closed', () => {});
