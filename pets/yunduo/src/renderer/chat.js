const messagesEl = document.getElementById('messages');
const inputEl = document.getElementById('input');
const sendBtn = document.getElementById('send');
const clearBtn = document.getElementById('clear');

function addMessage(role, text) {
  const row = document.createElement('div');
  row.className = `msg ${role}`;
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  row.appendChild(bubble);
  messagesEl.appendChild(row);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function addToolResult(result) {
  if (!result) return;
  const card = document.createElement('div');
  card.className = 'tool';
  card.textContent = result.message || '办公操作已完成';
  if (result.path) {
    const line = document.createElement('div');
    line.textContent = result.path;
    card.appendChild(line);
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.textContent = '打开所在文件夹';
    openBtn.addEventListener('click', () => window.petApp.openChatOutput(result.path));
    card.appendChild(openBtn);
  }
  messagesEl.appendChild(card);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function paintHistory(history) {
  messagesEl.innerHTML = '';
  for (const item of history || []) addMessage(item.role, item.text);
  if (!(history || []).length) {
    addMessage('assistant', '朵朵在这里呀。想聊天、整理想法，或者让我帮你做一份简单办公文档，都可以。');
  }
}

async function sendMessage() {
  const text = inputEl.value.trim();
  if (!text) return;
  inputEl.value = '';
  sendBtn.disabled = true;
  addMessage('user', text);
  const typing = document.createElement('div');
  typing.className = 'typing';
  typing.textContent = '朵朵正在想…';
  messagesEl.appendChild(typing);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  try {
    const result = await window.petApp.sendChatMessage(text);
    typing.remove();
    addMessage('assistant', result.message.text);
    const toolResults = Array.isArray(result.toolResults) && result.toolResults.length
      ? result.toolResults
      : [result.toolResult].filter(Boolean);
    for (const toolResult of toolResults) addToolResult(toolResult);
  } catch (error) {
    typing.remove();
    addMessage('assistant', `这次没有接上：${error.message}`);
  } finally {
    sendBtn.disabled = false;
    inputEl.focus();
  }
}

window.petApp.getChatHistory().then(paintHistory);
window.petApp.onChatHistoryUpdated(paintHistory);

sendBtn.addEventListener('click', sendMessage);
inputEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});
clearBtn.addEventListener('click', async () => {
  await window.petApp.clearChatHistory();
  paintHistory([]);
});
document.querySelectorAll('[data-prompt]').forEach((button) => {
  button.addEventListener('click', () => {
    inputEl.value = button.dataset.prompt;
    inputEl.focus();
  });
});
