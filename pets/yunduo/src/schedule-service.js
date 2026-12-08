const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REPEAT_TYPES = new Set(['none', 'daily', 'weekdays', 'weekly']);
const DEFAULT_GRACE_MS = 30 * 60 * 1000;

function clampLeadMinutes(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(1440, Math.max(0, Math.round(number)));
}

function normalizeSchedule(input, now = new Date()) {
  const title = String(input.title || '').trim().slice(0, 80);
  if (!title) throw new Error('日程标题为空');
  const date = new Date(input.scheduledAt);
  if (!Number.isFinite(date.getTime())) throw new Error('日程时间格式不正确');
  const repeat = REPEAT_TYPES.has(input.repeat) ? input.repeat : 'none';
  if (repeat === 'none' && date.getTime() + clampLeadMinutes(input.leadMinutes) * 60_000 < now.getTime()) {
    throw new Error('一次性日程时间已经过去');
  }
  return {
    title,
    scheduledAt: date.toISOString(),
    repeat,
    leadMinutes: clampLeadMinutes(input.leadMinutes),
    action: String(input.action || 'wave'),
    enabled: true
  };
}

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function localOccurrence(base, day) {
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    base.getHours(),
    base.getMinutes(),
    base.getSeconds(),
    0
  );
}

function latestOccurrence(schedule, now = new Date()) {
  const base = new Date(schedule.scheduledAt);
  if (!Number.isFinite(base.getTime())) return null;
  const leadMs = clampLeadMinutes(schedule.leadMinutes) * 60_000;
  if (schedule.repeat === 'none') return new Date(base.getTime() - leadMs);

  let latest = null;
  for (let offset = 0; offset <= 14; offset += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    if (day < new Date(base.getFullYear(), base.getMonth(), base.getDate())) break;
    const repeatMatches = schedule.repeat === 'daily'
      || (schedule.repeat === 'weekdays' && day.getDay() >= 1 && day.getDay() <= 5)
      || (schedule.repeat === 'weekly' && day.getDay() === base.getDay());
    if (!repeatMatches) continue;
    const occurrence = new Date(localOccurrence(base, day).getTime() - leadMs);
    if (occurrence <= now && (!latest || occurrence > latest)) latest = occurrence;
  }
  return latest;
}

class ScheduleService {
  constructor(filePath, { now = () => new Date() } = {}) {
    this.filePath = filePath;
    this.now = now;
    this.items = this.load();
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(parsed) ? parsed.filter((item) => item && item.id && item.scheduledAt) : [];
    } catch {
      return [];
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(this.items, null, 2), 'utf8');
    fs.renameSync(temp, this.filePath);
  }

  list() {
    return this.items
      .slice()
      .sort((a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt))
      .map((item) => ({ ...item }));
  }

  create(input) {
    const normalized = normalizeSchedule(input, this.now());
    const item = {
      id: crypto.randomUUID(),
      ...normalized,
      createdAt: this.now().toISOString(),
      lastTriggeredAt: null
    };
    this.items.push(item);
    this.save();
    return { ...item };
  }

  update(id, patch) {
    const index = this.items.findIndex((item) => item.id === id);
    if (index < 0) throw new Error('找不到该日程');
    const current = this.items[index];
    const next = normalizeSchedule({
      ...current,
      ...patch,
      scheduledAt: patch.scheduledAt || current.scheduledAt
    }, this.now());
    this.items[index] = { ...current, ...next, lastTriggeredAt: patch.resetTriggered ? null : current.lastTriggeredAt };
    delete this.items[index].resetTriggered;
    this.save();
    return { ...this.items[index] };
  }

  cancel(id) {
    const before = this.items.length;
    this.items = this.items.filter((item) => item.id !== id);
    if (this.items.length === before) throw new Error('找不到该日程');
    this.save();
    return true;
  }

  due(now = this.now(), graceMs = DEFAULT_GRACE_MS) {
    const due = [];
    for (const item of this.items) {
      if (!item.enabled) continue;
      const occurrence = latestOccurrence(item, now);
      if (!occurrence) continue;
      if (occurrence > now) continue;
      if (now.getTime() - occurrence.getTime() > graceMs) continue;
      if (item.lastTriggeredAt && new Date(item.lastTriggeredAt) >= occurrence) continue;
      due.push({ ...item, occurrence: occurrence.toISOString() });
    }
    return due;
  }

  markTriggered(id, occurrence) {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return;
    item.lastTriggeredAt = occurrence;
    if (item.repeat === 'none') item.enabled = false;
    this.save();
  }
}

module.exports = {
  REPEAT_TYPES,
  DEFAULT_GRACE_MS,
  clampLeadMinutes,
  normalizeSchedule,
  latestOccurrence,
  localDateKey,
  ScheduleService
};
