const slider = document.getElementById('slider');
const valueEl = document.getElementById('value');
const closeBtn = document.getElementById('close');

function percent(scale) {
  return Math.round(Number(scale) * 100);
}

function paint(pct) {
  valueEl.textContent = `${pct}%`;
  slider.value = String(pct);
  const ratio = (pct - 50) / (250 - 50) * 100;
  slider.style.setProperty('--pct', `${ratio}%`);
}

paint(100);

function chooseScale(pct) {
  paint(pct);
  if (window.petApp && window.petApp.setScale) window.petApp.setScale(pct / 100);
}

slider.addEventListener('input', () => chooseScale(Number(slider.value)));
document.querySelectorAll('[data-scale]').forEach((button) => {
  button.addEventListener('click', () => chooseScale(Number(button.dataset.scale)));
});

closeBtn.addEventListener('click', () => {
  if (window.petApp && window.petApp.closeScalePanel) window.petApp.closeScalePanel();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeBtn.click();
});

if (window.petApp && window.petApp.onScaleChanged) {
  window.petApp.onScaleChanged((scale) => paint(percent(scale)));
}
