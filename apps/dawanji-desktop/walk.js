const directions = {
  left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1],
};

function pick(items, random) {
  return items[Math.floor(random() * items.length)];
}

function room(bounds, area) {
  return {
    left: bounds.x - area.x,
    right: area.x + area.width - bounds.x - bounds.width,
    up: bounds.y - area.y,
    down: area.y + area.height - bounds.y - bounds.height,
  };
}

function chooseWalk({ bounds, area, actions, recent = [], suggestion = {}, random = Math.random }) {
  const space = room(bounds, area);
  const possible = Object.keys(directions).filter(dir => space[dir] >= 40);
  const steps = ['run', 'tiptoe', 'sidestep', 'walk'].filter(id => Object.hasOwn(actions, id));
  if (!possible.length || !steps.length || ['none', 'stay'].includes(suggestion.move)) return null;
  const repeated = recent.length >= 2 && recent.at(-1) === recent.at(-2) ? recent.at(-1) : null;
  const choices = possible.length > 1 ? possible.filter(dir => dir !== repeated) : possible;
  const direction = choices.includes(suggestion.move) ? suggestion.move : pick(choices, random);
  const action = steps.includes(suggestion.action) ? suggestion.action : pick(steps, random);
  const desired = Number.isFinite(suggestion.distance) ? suggestion.distance : 60 + random() * 140;
  const distance = Math.round(Math.min(space[direction], 200, Math.max(40, desired)));
  const [dx, dy] = directions[direction];
  return { direction, action, dx: dx * distance, dy: dy * distance };
}

module.exports = { room, chooseWalk };
