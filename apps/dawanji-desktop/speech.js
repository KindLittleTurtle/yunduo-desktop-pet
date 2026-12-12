const button = document.getElementById('speech');

window.pets.onSpeechPosition(({ below, anchor }) => {
  document.body.dataset.below = String(below);
  button.style.setProperty('--anchor', `${anchor}px`);
});
window.pets.onSpeech(({ name, text }) => {
  document.getElementById('speaker').textContent = name;
  document.getElementById('speechText').textContent = text;
  button.hidden = false;
});
button.addEventListener('click', () => window.pets.continueSpeech());
