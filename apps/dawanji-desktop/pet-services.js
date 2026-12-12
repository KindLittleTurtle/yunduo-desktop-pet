const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { app, clipboard, powerMonitor, safeStorage, shell } = require('electron');
const {
  actionReply, chatAttachments, createChatInteraction, executeOfficeTool, modelSettings, normalizeBaseUrl,
  preferences, requestResponse, roleSettings, ScheduleService, tokenCount, userCall,
} = require('./ai-runtime');

function decrypt(value) {
  if (!value || !safeStorage.isEncryptionAvailable()) return '';
  try { return safeStorage.decryptString(Buffer.from(value, 'base64')); } catch { return ''; }
}

function shortText(value, limit) {
  return String(value || '').trim().slice(0, limit);
}

function localDateTime(date = new Date()) {
  const offset = -date.getTimezoneOffset();
  const prefix = new Date(date.getTime() + offset * 60_000).toISOString().slice(0, 19);
  const pad = (number) => String(number).padStart(2, '0');
  return `${prefix}${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

function checkedModel(values) {
  for (const [key, title, min, max] of [['contextTokens', '上下文', 4096, 2000000], ['maxOutputTokens', '输出', 64, 32768]]) {
    if (values[key] === undefined) continue;
    const count = tokenCount(values[key], 0);
    if (count < min || count > max) throw new Error(`${title}应在 ${min} 到 ${max} tokens 之间`);
  }
  const limits = modelSettings(values);
  if (tokenCount(values.maxOutputTokens, 0) > limits.contextTokens - 2048) throw new Error('请为输入和角色资料预留至少 2048 tokens');
  return limits;
}

async function probeModel(config, search) {
  if (!config.baseUrl || !config.apiKey || !config.model) throw new Error('请填写 API 地址、模型和密钥');
  if (search && config.limits.apiStyle === 'chat') throw new Error('搜索检测需要 Responses 接口');
  const result = await requestResponse({ ...config, purpose: search ? 'search-probe' : 'probe',
    instructions: '只回复 OK', input: '连接测试', maxOutputTokens: 64 });
  if (result.payload?.error || !result.payload?.output_text && !result.payload?.output && !result.payload?.choices) {
    throw new Error('接口没有返回有效的模型响应');
  }
  return { style: result.style, text: '接口已响应', searched: result.payload.output?.some(item => item.type === 'web_search_call') === true };
}

function settingsValues(payload) {
  return {
    ...roleSettings(payload), ...modelSettings(payload), enabled: payload.enabled === true,
    baseUrl: shortText(payload.baseUrl, 500), model: shortText(payload.model, 160),
    shareContext: payload.shareContext === true, proactive: payload.proactive === true, roam: payload.roam === true,
    proactiveMinutes: Math.max(1, Math.min(30, Number(payload.proactiveMinutes) || 3)),
  };
}

function matchingPath(root, requested) {
  const realRoot = fs.realpathSync(root);
  const selected = fs.realpathSync(path.resolve(requested));
  const relative = path.relative(realRoot, selected);
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) throw new Error('只能打开当前桌宠的办公文件');
  return selected;
}

class PetServices {
  constructor(pet, dataDirectory, saved, { preferencesChanged, chatChanged, globalProvider, playChatAction, category, officeRoot, recentActions }) {
    this.pet = pet;
    this.directory = path.join(dataDirectory, 'roles', pet.id);
    this.preferences = preferences.maintain(preferences.load(this.directory));
    this.schedule = new ScheduleService(path.join(this.directory, 'schedules.json'));
    this.settings = { ...settingsValues(saved || {}), useShared: saved?.useShared ?? !saved?.customized, key: saved?.key || '', customized: saved?.customized === true };
    this.officeRoot = path.join(officeRoot, '桌宠办公', pet.id);
    this.messages = [];
    this.memory = [];
    this.busy = false;
    this.preferencesChanged = preferencesChanged;
    this.chatChanged = chatChanged;
    this.globalProvider = globalProvider;
    this.playChatAction = playChatAction;
    this.category = category;
    this.recentActions = recentActions;
  }

  actions() { return Object.keys(this.pet.actions); }

  validAction(action) {
    if (Object.hasOwn(this.pet.actions, action)) return action;
    return Object.hasOwn(this.pet.actions, 'wave') ? 'wave' : 'idle';
  }

  runtime(overrides = {}) {
    const shared = this.globalProvider();
    const merged = { ...this.settings, ...overrides };
    const useShared = merged.useShared;
    const baseUrl = useShared ? shared.baseUrl : merged.baseUrl || shared.baseUrl;
    const model = useShared ? shared.model : merged.model || shared.model;
    const sameEndpoint = !baseUrl || !shared.baseUrl || baseUrl === shared.baseUrl || new URL(baseUrl).origin === new URL(shared.baseUrl).origin;
    if (!useShared && this.settings.key && !overrides.apiKey && !overrides.clearKey && this.settings.baseUrl && baseUrl &&
      new URL(baseUrl).origin !== new URL(this.settings.baseUrl).origin && merged.key === this.settings.key) {
      throw new Error('切换角色接口服务商后，请重新输入密钥');
    }
    const fallback = sameEndpoint ? shared.apiKey : '';
    const ownKey = shortText(overrides.apiKey, 2000) || (overrides.clearKey || useShared ? '' : decrypt(merged.key));
    const apiKey = useShared ? shared.apiKey : ownKey || fallback;
    const enabled = merged.customized ? merged.enabled : Boolean(shared.apiKey);
    return { baseUrl, model, apiKey, enabled: enabled && (!useShared || shared.enabled),
      limits: useShared ? shared.limits : modelSettings(merged), userName: userCall(merged) };
  }

  view() {
    const { key, customized, ...settings } = this.settings;
    const runtime = this.runtime();
    const { apiKey, ...shared } = this.globalProvider();
    return { ...settings, ...runtime.limits, enabled: runtime.enabled, hasApiKey: Boolean(runtime.apiKey),
      ownModel: { ...modelSettings(settings), baseUrl: settings.baseUrl, model: settings.model, hasKey: Boolean(key) },
      shared: { ...shared.limits, baseUrl: shared.baseUrl, model: shared.model, hasKey: Boolean(apiKey) },
      characterName: settings.petNickname || this.pet.name };
  }

  saveSettings(payload = {}) {
    const useShared = payload.useShared ?? this.settings.useShared;
    const next = settingsValues({ ...this.settings, ...payload });
    let key = payload.clearKey && !useShared ? '' : this.settings.key;
    if (useShared) {
      next.baseUrl = this.settings.baseUrl;
      next.model = this.settings.model;
      Object.assign(next, modelSettings(this.settings));
    } else {
      if (next.baseUrl) normalizeBaseUrl(next.baseUrl);
      Object.assign(next, checkedModel({ ...this.settings, ...payload }));
      const supplied = shortText(payload.apiKey, 2000);
      if (supplied) {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('当前系统安全存储不可用');
        key = safeStorage.encryptString(supplied).toString('base64');
      }
    }
    const settings = { ...next, key, useShared, customized: true };
    const actual = this.runtime(settings);
    if (next.enabled && !useShared && (!actual.baseUrl || !actual.model || !actual.apiKey)) {
      throw new Error('启用 AI 前请填写模型、接口和密钥，或配置程序默认模型');
    }
    this.settings = settings;
    return this.view();
  }

  context(config, event = 'chat') {
    const date = new Date();
    return {
      event, localDateTime: localDateTime(date), userName: config.userName,
      localTime: date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
      idleSeconds: powerMonitor.getSystemIdleTime(), appCategory: this.settings.shareContext ? this.category() : '未共享',
      role: { name: this.pet.name, selfReference: this.pet.selfReference },
      preferences: preferences.promptItems(this.preferences),
      activities: this.recentActions(),
    };
  }

  async connection(payload, search = false) {
    if (!payload.useShared) checkedModel(payload);
    return probeModel(this.runtime(payload), search);
  }

  history() {
    return this.messages.map(({ attachments, ...message }) => ({ ...message,
      attachments: attachments?.map(({ kind, name }) => ({ kind, name })),
    }));
  }

  addTopic(text) {
    const message = { role: 'assistant', text: shortText(text, 180), source: 'speech' };
    if (!message.text) return;
    this.messages = [...this.messages, message].slice(-24);
    this.memory = [...this.memory, message].slice(-32);
    this.chatChanged(this.history());
  }

  clearChat() {
    if (this.busy) throw new Error('请等待本轮回复结束');
    this.messages = [];
    this.memory = [];
    this.chatChanged(this.history());
  }

  async chat(payload = {}) {
    const input = typeof payload === 'string' ? { text: payload } : payload;
    const config = this.runtime();
    const attachments = chatAttachments(input?.attachments, config.limits.supportsImages);
    const text = shortText(input?.text || (attachments.length ? '请看看这些附件。' : ''), 2000);
    if (!text) throw new Error('消息为空');
    if (this.busy) throw new Error('请等待本轮回复结束');
    if (attachments.length && (!config.enabled || !config.apiKey || !config.model)) throw new Error('启用模型后再发送附件');
    this.busy = true;
    const user = { role: 'user', text, attachments };
    const working = [...this.memory, user].slice(-32);
    const toolResults = [];
    try {
      let result = { text: this.pet.demo.text, action: this.pet.demo.action };
      if (config.enabled && config.apiKey && config.model) {
        for (let round = 0; round < 3; round++) {
          result = await createChatInteraction({ ...config, profile: this.pet.profile,
            context: this.context(config), allowedActions: this.actions(), history: working });
          if (!result.tool) break;
          let output;
          try { output = await this.officeTool(result.tool, text); }
          catch (error) { output = { ok: false, message: error.message }; }
          toolResults.push(output);
          // The model can refer to the result. Keep absolute local paths on the device.
          const { path: localPath, ...portable } = output;
          working.push({ role: 'assistant', text: result.text, tool: { name: result.tool.name } },
            { role: 'tool', text: JSON.stringify(portable) });
          if (round === 2 && !output.ok) result.text = output.message;
        }
      }
      result = actionReply(result, this.actions());
      const remembered = attachments.length ? [] : preferences.merge(this.preferences, result.memory || []);
      if (remembered.length) this.writePreferences();
      const assistant = { role: 'assistant', text: result.text, toolResults, remembered };
      this.messages = [...this.messages, user, assistant].slice(-24);
      this.memory = [...working, assistant].slice(-32);
      this.chatChanged(this.history());
      if (result.action && Object.hasOwn(this.pet.actions, result.action)) this.playChatAction(result.action, result.text);
      return { message: assistant, history: this.history() };
    } finally { this.busy = false; }
  }

  writePreferences() {
    if (!preferences.save(this.directory, this.preferences)) throw new Error('保存本地偏好失败');
    this.preferencesChanged();
    return this.preferences.items;
  }

  async officeTool(tool, userText) {
    const name = tool?.name;
    const args = tool?.arguments || {};
    if (name === 'create_schedule') {
      const schedule = this.schedule.create({ ...args, action: this.validAction(args.action) });
      return { ok: true, schedule, message: `已创建日程 ${schedule.title}` };
    }
    if (name === 'list_schedules') return { ok: true, schedules: this.schedule.list(), message: '已读取日程' };
    if (name === 'cancel_schedule') {
      this.schedule.cancel(args.id);
      return { ok: true, message: '已删除日程' };
    }
    if (name === 'read_clipboard' || name === 'write_clipboard') {
      if (!/剪贴板|复制|粘贴/.test(userText)) throw new Error('请在消息里明确要求使用剪贴板');
      if (name === 'read_clipboard') return { ok: true, text: clipboard.readText().slice(0, 20000), message: '已读取剪贴板' };
      clipboard.writeText(shortText(args.text, 20000));
      return { ok: true, message: '已写入剪贴板' };
    }
    if (name === 'system_status') return { ok: true, localDateTime: localDateTime(),
      idleSeconds: powerMonitor.getSystemIdleTime(), uptimeMinutes: Math.round(os.uptime() / 60),
      totalMemoryMB: Math.round(os.totalmem() / 1048576), freeMemoryMB: Math.round(os.freemem() / 1048576),
      appCategory: this.settings.shareContext ? this.category() : '未共享', message: '已读取系统状态' };
    return executeOfficeTool(tool, {
      desktopRoot: path.dirname(this.officeRoot), outputFolder: path.basename(this.officeRoot), draftName: '桌宠草稿',
      openPath: (target) => shell.openPath(target), showItemInFolder: (target) => shell.showItemInFolder(target),
      openUrl: (url) => this.openLink(url),
      scheduleReminder: (minutes, title) => this.schedule.create({ title, scheduledAt: new Date(Date.now() + minutes * 60_000), action: this.validAction('wave') }),
    });
  }

  async openOutput(target) {
    const item = matchingPath(this.officeRoot, String(target));
    if (fs.statSync(item).isDirectory()) return shell.openPath(item);
    return shell.showItemInFolder(item);
  }

  openLink(target) {
    const url = new URL(target);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('只允许打开普通网页链接');
    return shell.openExternal(url.href);
  }
}

module.exports = { PetServices, localDateTime, checkedModel, probeModel };
