const { requestResponse, outputTextFromPayload, modelSettings, roleContext, tokenEstimate, actionReply } = require('./ai-runtime');

function parseReply(text, pet) {
  let parsed;
  const raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { parsed = JSON.parse(raw); } catch {}
  const reply = typeof parsed?.text === 'string' ? parsed.text.trim() : raw;
  const action = typeof parsed?.action === 'string' && Object.hasOwn(pet.actions, parsed.action) ? parsed.action : null;
  if (!reply) throw new Error('模型返回了空消息');
  return actionReply({ text: reply, action }, Object.keys(pet.actions));
}

function demoReply(pet) {
  return { text: pet.demo.text, action: pet.demo.action };
}

async function modelReply(pet, context, config, purpose = 'group') {
  const limits = config.limits || modelSettings(config);
  const group = purpose === 'group';
  const rules = [
    `你是${pet.name}，自称${pet.selfReference || pet.name}。`,
    group ? '只以你自己的身份加入群聊，不替用户或其他桌宠说话。动作资料只作内部背景，别主动复述记录或提到通知。只有用户直接问到相关动作时才自然作答，不猜测别人的想法。' : '你正在主动发一个简短气泡。写一两句轻柔的话，避免打断用户。',
    `只输出 {"text":"你的回复","action":"动作 ID 或 null"}。动作 ID 只能选：${Object.keys(pet.actions).join('、')}。`,
  ].join('\n');
  const maxOutputTokens = group ? limits.maxOutputTokens : Math.min(limits.maxOutputTokens, 100);
  const budget = limits.contextTokens - maxOutputTokens - tokenEstimate(rules) - 64;
  const turns = context.messages || [];
  const topic = turns.filter(item => item.role === 'user').slice(-2).map(item => item.text).join(' ');
  const question = turns.findLast(item => item.role === 'user');
  const reserve = question ? tokenEstimate(JSON.stringify({ ...context, activities: [], messages: [question] })) : 0;
  const roleBudget = Math.max(0, Math.min(group ? 3600 : 560, Math.floor(budget * 0.45), budget - reserve));
  const role = roleContext(pet.profile || pet, topic, roleBudget);
  const instructions = `${rules}\n${role}`;
  const inputBudget = budget - tokenEstimate(role);
  const data = { ...context };
  if (group) {
    data.messages = [];
    data.activities = [...(context.activities || [])];
    const lastUser = turns.findLastIndex(item => item.role === 'user');
    if (lastUser >= 0) data.messages.push(turns[lastUser]);
    while (data.activities.length && tokenEstimate(JSON.stringify(data)) > inputBudget) data.activities.shift();
    for (let index = turns.length - 1; index >= 0; index--) {
      if (index === lastUser) continue;
      const entry = turns[index];
      const position = index > lastUser && lastUser >= 0 ? 1 : 0;
      data.messages.splice(position, 0, entry);
      if (tokenEstimate(JSON.stringify(data)) > inputBudget) {
        data.messages.splice(position, 1);
        break;
      }
    }
  }
  const input = JSON.stringify(data);
  if (tokenEstimate(input) > inputBudget) throw new Error('消息超出当前上下文，请提高上下文长度或减小最大输出。');
  const result = await requestResponse({ ...config, instructions, input, purpose, limits, maxOutputTokens, timeoutMs: 40000 });
  return parseReply(outputTextFromPayload(result.payload), pet);
}

class PetGroup {
  constructor(catalog, { reply = demoReply, displayName = pet => pet.name, onChanged = () => {}, clock = Date.now } = {}) {
    this.catalog = catalog;
    this.displayName = displayName;
    this.reply = reply;
    this.onChanged = onChanged;
    this.clock = clock;
    this.messages = [];
    this.activities = [];
    this.busy = false;
  }

  snapshot() {
    return { messages: this.messages.slice(), activities: this.activities.slice(), busy: this.busy };
  }

  publish() {
    this.onChanged(this.snapshot());
  }

  recordAction(petId, action) {
    const pet = this.catalog[petId];
    if (!Object.hasOwn(this.catalog, petId) || !Object.hasOwn(pet.actions, action) || action === 'idle') return null;
    const record = { petId, name: this.displayName(pet), action, label: pet.actions[action].label, at: this.clock() };
    this.activities = [...this.activities, record].slice(-24);
    return record;
  }

  recentActions(id, members = Object.keys(this.catalog)) {
    const now = this.clock();
    return this.activities.filter(item => item.petId !== id && members.includes(item.petId)
      && now - item.at <= 10 * 60_000).slice(-6);
  }

  async send(raw, participants, onAction = () => {}) {
    const text = String(raw || '').trim();
    const ids = [...new Set(Array.isArray(participants) ? participants : [])].filter((id) => Object.hasOwn(this.catalog, id));
    if (ids.length > 8) throw new Error('每轮最多选择 8 位角色。');
    if (!text || text.length > 2000 || !ids.length) throw new Error('请选至少一只桌宠，输入 1–2000 字');
    if (this.busy) throw new Error('请等本轮回复结束');
    this.busy = true;
    this.messages = [...this.messages, { role: 'user', name: '你', text }].slice(-40);
    this.publish();
    try {
      for (const id of ids) {
        const pet = this.catalog[id];
        const activities = this.recentActions(id, ids);
        try {
          const result = await this.reply(pet, {
            roster: ids.map((participant) => this.displayName(this.catalog[participant])),
            messages: this.messages.filter((message) => message.role !== 'error').slice(-12)
              .map(({ name, text: content, role }) => ({ name, role, text: content })),
            activities,
          });
          this.messages.push({ role: 'pet', petId: id, name: this.displayName(pet), text: result.text });
          if (result.action && Object.hasOwn(pet.actions, result.action)) onAction(id, result.action);
        } catch (error) {
          this.messages.push({ role: 'error', petId: id, name: this.displayName(pet), text: error.message || '回复失败' });
        }
        this.messages = this.messages.slice(-40);
        this.publish();
      }
    } finally {
      this.busy = false;
      this.publish();
    }
    return this.snapshot();
  }

  clear() {
    if (this.busy) throw new Error('请等本轮回复结束');
    this.messages = [];
    this.publish();
    return this.snapshot();
  }
}

module.exports = { PetGroup, modelReply, parseReply, demoReply };
