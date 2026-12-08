const baseUrlEl = document.getElementById('baseUrl');
const modelEl = document.getElementById('model');
const modelHintEl = document.getElementById('modelHint');
const userNameEl = document.getElementById('userName');
const apiKeyEl = document.getElementById('apiKey');
const enabledEl = document.getElementById('enabled');
const shareContextEl = document.getElementById('shareContext');
const proactiveEl = document.getElementById('proactive');
const proactiveMinutesEl = document.getElementById('proactiveMinutes');
const clearKeyEl = document.getElementById('clearKey');
const statusEl = document.getElementById('status');
const saveBtn = document.getElementById('save');
const testBtn = document.getElementById('test');

function currentSettings() {
  return {
    baseUrl: baseUrlEl.value.trim(),
    model: modelEl.value.trim(),
    userName: userNameEl.value.trim(),
    apiKey: apiKeyEl.value.trim(),
    clearKey: clearKeyEl.checked,
    enabled: enabledEl.checked,
    shareContext: shareContextEl.checked,
    proactive: proactiveEl.checked,
    proactiveMinutes: Number(proactiveMinutesEl.value) || 2
  };
}

window.petApp.getAiSettings().then((settings) => {
  baseUrlEl.value = settings.baseUrl || 'https://api.deepseek.com';
  modelEl.value = settings.model || '';
  const modelEmpty = !modelEl.value.trim();
  modelHintEl.textContent = modelEmpty
    ? '当前模型为空；灰色示例不会作为实际值，必须填写后才能测试或启用。'
    : '当前模型会按此字段正式提交。';
  modelHintEl.classList.toggle('empty', modelEmpty);
  userNameEl.value = settings.userName || '';
  enabledEl.checked = Boolean(settings.enabled);
  shareContextEl.checked = Boolean(settings.shareContext);
  proactiveEl.checked = Boolean(settings.proactive);
  proactiveMinutesEl.value = String(settings.proactiveMinutes || 2);
  apiKeyEl.placeholder = settings.hasApiKey
    ? '已保存密钥；留空表示不修改'
    : '输入 API Key';
}).catch((error) => { statusEl.textContent = error.message; });

saveBtn.addEventListener('click', async () => {
  saveBtn.disabled = true;
  statusEl.textContent = '正在保存…';
  try {
    await window.petApp.saveAiSettings(currentSettings());
    apiKeyEl.value = '';
    clearKeyEl.checked = false;
    statusEl.textContent = '已保存。';
  } catch (error) {
    statusEl.textContent = error.message;
  } finally {
    saveBtn.disabled = false;
  }
});

testBtn.addEventListener('click', async () => {
  testBtn.disabled = true;
  statusEl.textContent = '正在调用 Responses API…';
  try {
    const result = await window.petApp.testAiConnection(currentSettings());
    statusEl.textContent = `连接成功：${result.text}`;
  } catch (error) {
    statusEl.textContent = error.message;
  } finally {
    testBtn.disabled = false;
  }
});
