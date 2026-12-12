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
const modelFields = ['apiStyle', 'contextTokens', 'maxOutputTokens', 'supportsImages', 'supportsReasoning', 'reasoningEffort', 'webSearch', 'userGender', 'petNickname', 'autoInteract', 'roam', 'updateRepo']
  .map((id) => document.getElementById(id));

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
    proactiveMinutes: Number(proactiveMinutesEl.value) || 2,
    ...Object.fromEntries(modelFields.map((field) => [field.id, field.type === 'checkbox' ? field.checked : field.value.trim()])),
  };
}

window.petApp.getAiSettings().then((settings) => {
  if (settings.characterName) document.querySelector('h1').textContent = `${settings.characterName} · AI 互动`;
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
  for (const field of modelFields) {
    if (field.type === 'checkbox') field.checked = Boolean(settings[field.id]);
    else field.value = settings[field.id] ?? '';
  }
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
  statusEl.textContent = '正在测试模型接口…';
  try {
    const result = await window.petApp.testAiConnection(currentSettings());
    statusEl.textContent = `连接成功（${result.style === 'chat' ? 'Chat Completions' : 'Responses'}） ${result.text}`;
  } catch (error) {
    statusEl.textContent = error.message;
  } finally {
    testBtn.disabled = false;
  }
});

document.getElementById('testSearch').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  statusEl.textContent = '正在测试搜索能力…';
  try {
    await window.petApp.testWebSearch(currentSettings());
    statusEl.textContent = '接口接受了搜索工具。';
  } catch (error) { statusEl.textContent = error.message; }
  finally { button.disabled = false; }
});

const list = document.getElementById('preferences');
function paintPreferences(items) {
  list.replaceChildren();
  for (const item of items) {
    const row = document.createElement('li');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '删除';
    remove.addEventListener('click', () => runPreferenceAction(() => window.petApp.removePreference(item.id)));
    row.append(item.text, ' ', remove);
    list.append(row);
  }
  if (!items.length) {
    const row = document.createElement('li');
    row.textContent = '还没有记录偏好。';
    list.append(row);
  }
}

async function runPreferenceAction(action) {
  try { paintPreferences(await action()); }
  catch (error) { statusEl.textContent = error.message; }
}

document.getElementById('sortPreferences').addEventListener('click', () => runPreferenceAction(window.petApp.organizePreferences));
document.getElementById('clearPreferences').addEventListener('click', () => runPreferenceAction(window.petApp.clearPreferences));
window.addEventListener('focus', () => runPreferenceAction(window.petApp.getPreferences));
runPreferenceAction(window.petApp.getPreferences);
