const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { ScheduleService, latestOccurrence } = require('../pets/yunduo/src/schedule-service');

function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yunduo-schedule-'));
  const file = path.join(root, 'schedules.json');
  let current = new Date(2026, 11, 8, 9, 0, 0);
  const service = new ScheduleService(file, { now: () => new Date(current) });
  try {
    const one = service.create({
      title: '喝水',
      scheduledAt: new Date(2026, 11, 8, 9, 10, 0).toISOString(),
      leadMinutes: 5,
      repeat: 'none',
      action: 'wave'
    });
    assert.equal(service.list().length, 1);
    assert.equal(service.due(new Date(2026, 11, 8, 9, 4, 0)).length, 0);
    const due = service.due(new Date(2026, 11, 8, 9, 5, 1));
    assert.equal(due.length, 1);
    assert.equal(due[0].id, one.id);
    service.markTriggered(one.id, due[0].occurrence);
    assert.equal(service.list()[0].enabled, false);

    const daily = service.create({
      title: '日报',
      scheduledAt: new Date(2026, 11, 8, 18, 0, 0).toISOString(),
      leadMinutes: 0,
      repeat: 'daily',
      action: 'think'
    });
    current = new Date(2026, 11, 9, 18, 0, 2);
    const dailyDue = service.due(current);
    assert.equal(dailyDue.some((item) => item.id === daily.id), true);
    service.markTriggered(daily.id, dailyDue[0].occurrence);
    assert.equal(service.due(new Date(2026, 11, 9, 18, 1, 0)).length, 0);
    assert.ok(latestOccurrence(service.list().find((item) => item.id === daily.id), current));

    service.cancel(one.id);
    assert.equal(service.list().some((item) => item.id === one.id), false);
    console.log('OK: persistent schedules, lead time, recurrence, trigger dedupe and cancel');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main();
