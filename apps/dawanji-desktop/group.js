const { requestResponse, outputTextFromPayload, modelSettings } = require('./ai-runtime');

function parseReply(text, pet) {
  let parsed;
  const raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { parsed = JSON.parse(raw); } catch {}
  const reply = typeof parsed?.text === 'string' ? parsed.text.trim() : raw;
  const action = typeof parsed?.action === 'string' && Object.hasOwn(pet.actions, parsed.action) ? parsed.action : null;
  if (!reply) throw new Error('模型返回了空消息');
  return { text: reply.slice(0, 2000), action };
}

function demoReply(pet) {
  return { text: pet.demo.text, action: pet.demo.action };
}

async function modelReply(pet, context, config, purpose = 'group') {
  const instructions = [
    `你是${pet.name}。角色资料如下。`,
    (purpose === 'group' ? pet.persona : pet.brief).slice(0, 14000),
    purpose === 'group' ? '只以你自己的身份加入群聊，不替用户或其他桌宠说话。动作资料只作内部背景，别主动复述记录或提到通知。只有用户直接问到相关动作时才自然作答，不猜测别人的想法。' : '你正在主动发一个简短气泡。写一句轻柔的话，避免打断用户。',
    `只输出 {"text":"你的回复","action":"动作 ID 或 null"}。动作 ID 只能选：${Object.keys(pet.actions).join('、')}。`,
  ].join('\n');
  const result = await requestResponse({ ...config, instructions, input: JSON.stringify(context),
    purpose, limits: config.limits || modelSettings(config), maxOutputTokens: purpose === 'group' ? 420 : 100, timeoutMs: 25000 });
  return parseReply(outputTextFromPayload(result.payload), pet);
}

class PetGroup {
  constructor(catalog, { reply = demoReply, onChanged = () => {}, clock = Date.now } = {}) {
    this.catalog = catalog;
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
    const record = { petId, name: pet.name, action, label: pet.actions[action].label, at: this.clock() };
    this.activities = [...this.activities, record].slice(-24);
    return record;
  }

  async send(raw, participants, onAction = () => {}) {
    const text = String(raw || '').trim();
    const ids = [...new Set(Array.isArray(participants) ? participants : [])].filter((id) => Object.hasOwn(this.catalog, id)).slice(0, 8);
    if (!text || text.length > 2000 || !ids.length) throw new Error('请选至少一只桌宠，输入 1–2000 字');
    if (this.busy) throw new Error('请等本轮回复结束');
    this.busy = true;
    this.messages = [...this.messages, { role: 'user', name: '你', text }].slice(-40);
    this.publish();
    try {
      for (const id of ids) {
        const pet = this.catalog[id];
        const now = this.clock();
        const activities = this.activities.filter((activity) => activity.petId !== id && ids.includes(activity.petId)
          && now - activity.at <= 10 * 60_000).slice(-6);
        try {
          const result = await this.reply(pet, {
            roster: ids.map((participant) => this.catalog[participant].name),
            messages: this.messages.filter((message) => message.role !== 'error').slice(-12)
              .map(({ name, text: content, role }) => ({ name, role, text: content.slice(0, 1200) })),
            activities,
          });
          this.messages.push({ role: 'pet', petId: id, name: pet.name, text: result.text });
          if (result.action && Object.hasOwn(pet.actions, result.action)) onAction(id, result.action);
        } catch (error) {
          this.messages.push({ role: 'error', petId: id, name: pet.name, text: error.message || '回复失败' });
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
