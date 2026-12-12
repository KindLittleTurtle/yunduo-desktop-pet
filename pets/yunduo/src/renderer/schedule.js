const titleEl = document.getElementById('title');
const scheduledAtEl = document.getElementById('scheduledAt');
const repeatEl = document.getElementById('repeat');
const leadEl = document.getElementById('leadMinutes');
const actionEl = document.getElementById('action');
const listEl = document.getElementById('list');
const addBtn = document.getElementById('add');

const repeatLabels = { none: '不重复', daily: '每天', weekdays: '工作日', weekly: '每周' };

function toLocalInput(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function render(items) {
  listEl.innerHTML = '';
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = '还没有日程。';
    listEl.appendChild(empty);
    return;
  }
  for (const item of items) {
    const row = document.createElement('div');
    row.className = `item${item.enabled ? '' : ' disabled'}`;
    const body = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = item.title;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const date = new Date(item.scheduledAt).toLocaleString('zh-CN', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
    });
    meta.textContent = `${date} · ${repeatLabels[item.repeat] || item.repeat}${item.leadMinutes ? ` · 提前 ${item.leadMinutes} 分钟` : ''}`;
    body.appendChild(name);
    body.appendChild(meta);
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = '删除';
    del.addEventListener('click', async () => {
      await window.petApp.cancelSchedule(item.id);
      await refresh();
    });
    row.appendChild(body);
    row.appendChild(del);
    listEl.appendChild(row);
  }
}

async function refresh() {
  render(await window.petApp.listSchedules());
}

addBtn.addEventListener('click', async () => {
  addBtn.disabled = true;
  try {
    await window.petApp.createSchedule({
      title: titleEl.value,
      scheduledAt: new Date(scheduledAtEl.value).toISOString(),
      repeat: repeatEl.value,
      leadMinutes: Number(leadEl.value),
      action: actionEl.value
    });
    titleEl.value = '';
    await refresh();
  } catch (error) {
    alert(error.message);
  } finally {
    addBtn.disabled = false;
  }
});

const initial = new Date(Date.now() + 60 * 60 * 1000);
initial.setMinutes(0, 0, 0);
scheduledAtEl.value = toLocalInput(initial);
refresh();
window.petApp.onScheduleUpdated?.(refresh);
window.petApp.getCharacterName?.().then((name) => { document.querySelector('h1').textContent = `${name}日程`; });
window.petApp.listActionChoices?.().then((actions) => {
  actionEl.replaceChildren(...actions.map(({ id, label }) => new Option(label, id)));
  if (actions.some((action) => action.id === 'wave')) actionEl.value = 'wave';
});
