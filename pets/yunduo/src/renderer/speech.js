const bubble = document.getElementById('bubble');
const textEl = document.getElementById('text');

function showSpeech(payload = {}) {
  textEl.textContent = String(payload.text || '朵朵在这里呀。').slice(0, 120);
  bubble.classList.remove('show');
  requestAnimationFrame(() => requestAnimationFrame(() => bubble.classList.add('show')));
}

window.petApp.onSpeechText(showSpeech);
bubble.addEventListener('click', () => {
  window.petApp.continueSpeechTopic();
});
bubble.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    window.petApp.continueSpeechTopic();
  }
});
