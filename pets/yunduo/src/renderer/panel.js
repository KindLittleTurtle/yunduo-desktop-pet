const actions = document.getElementById('actions');
const status = document.getElementById('status');
const categories = {
  move: new Set(['run', 'jump', 'wave']),
  emotion: new Set(['angry', 'surprised', 'laugh', 'cry', 'shy', 'sad', 'burst']),
};

document.querySelectorAll('[data-tool]').forEach((button) => {
  button.addEventListener('click', () => window.petApp.openPanelTool(button.dataset.tool).catch((error) => { status.textContent = error.message; }));
});
document.querySelectorAll('[data-filter]').forEach((button) => {
  button.addEventListener('click', () => {
    const filter = button.dataset.filter;
    for (const item of document.querySelectorAll('[data-filter]')) item.setAttribute('aria-pressed', String(item === button));
    for (const item of actions.children) item.hidden = filter !== 'all' && item.dataset.category !== filter;
  });
});

async function boot() {
  const pet = await window.petApp.getInitialState();
  document.getElementById('title').textContent = `${pet.displayName}控制台`;
  const atlas = new Image();
  atlas.src = `../../assets/${pet.spritesheetPath}`;
  await atlas.decode();
  const { w, h } = pet.cell;
  for (const row of pet.rows) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.category = categories.move.has(row.id) ? 'move' : categories.emotion.has(row.id) ? 'emotion' : 'daily';
    const canvas = document.createElement('canvas');
    canvas.width = 84;
    canvas.height = Math.round(84 * h / w);
    canvas.getContext('2d').drawImage(atlas, w * Math.floor(row.frames / 2), h * row.row, w, h, 0, 0, canvas.width, canvas.height);
    button.append(canvas, row.label);
    button.addEventListener('click', () => window.petApp.playAction(row.id));
    actions.append(button);
  }
}

boot().catch((error) => { status.textContent = error.message; });
