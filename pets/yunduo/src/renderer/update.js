const titleEl = document.getElementById('title');
const statusEl = document.getElementById('status');
const progressEl = document.getElementById('progress');
const barEl = document.getElementById('bar');
const percentEl = document.getElementById('percent');
const cancelBtn = document.getElementById('cancel');

function formatSize(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${value} B`;
}

function paint(data = {}) {
  titleEl.textContent = data.title || '检查更新';
  statusEl.textContent = data.status || '';
  const percent = Number(data.percent);
  const determinate = Number.isFinite(percent) && percent >= 0;
  progressEl.classList.toggle('indeterminate', !determinate);
  if (determinate) barEl.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  percentEl.textContent = determinate
    ? `${percent.toFixed(percent >= 10 ? 0 : 1)}%${data.received ? ` · ${formatSize(data.received)}` : ''}`
    : '';
  cancelBtn.hidden = !data.cancellable;
}

window.petApp.onUpdateStatus(paint);
cancelBtn.addEventListener('click', () => {
  cancelBtn.disabled = true;
  cancelBtn.textContent = '正在取消…';
  window.petApp.cancelUpdate();
});
