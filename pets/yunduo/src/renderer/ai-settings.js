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
function showError(error) {
  statusEl.textContent = String(error.message || error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}
const saveBtn = document.getElementById('save');
const testBtn = document.getElementById('test');
const modelFields = ['apiStyle', 'contextTokens', 'maxOutputTokens', 'supportsImages', 'supportsReasoning', 'reasoningEffort', 'webSearch', 'userGender', 'petNickname', 'autoInteract', 'roam', 'updateRepo']
  .map((id) => document.getElementById(id));

const useShared = document.getElementById('useShared');
const capabilityFields = modelFields.filter(field => ['apiStyle', 'contextTokens', 'maxOutputTokens', 'supportsImages', 'supportsReasoning', 'reasoningEffort', 'webSearch'].includes(field.id));
let shared;
let ownModel;

function refreshControls() {
  const inherited = useShared.checked;
  const protocol = document.getElementById('apiStyle').value;
  const chat = protocol === 'chat' || (protocol === 'auto' && /\/chat\/completions\/?$/i.test(baseUrlEl.value));
  for (const field of [baseUrlEl, modelEl, apiKeyEl, clearKeyEl, ...capabilityFields]) field.disabled = inherited;
  document.getElementById('reasoningEffort').disabled = inherited || chat || !document.getElementById('supportsReasoning').checked;
  document.getElementById('webSearch').disabled = inherited || chat;
  document.getElementById('supportsReasoning').disabled = inherited || chat;
  document.getElementById('testSearch').disabled = chat;
  modelHintEl.textContent = inherited ? '在控制台的「程序设置」中修改默认模型，取消勾选后可单独配置。'
    : modelEl.value.trim() ? '当前使用独立模型设置。' : shared ? '地址、模型留空时使用程序默认值。' : '请填写模型名称。';
  document.getElementById('budgetHint').textContent = chat ? 'Chat Completions 的搜索与推理由服务商提供。' : '可输入 32K、1M 或完整数字。对话推理与搜索使用 Responses 协议。';
}

function setModel(config) {
  for (const field of [baseUrlEl, modelEl, ...capabilityFields]) {
    if (field.type === 'checkbox') field.checked = Boolean(config[field.id]);
    else field.value = config[field.id] ?? '';
  }
  apiKeyEl.placeholder = config.hasApiKey || config.hasKey ? '密钥已保存' : '输入 API Key';
  refreshControls();
}

useShared.addEventListener('change', () => {
  if (useShared.checked) {
    ownModel = currentSettings();
    apiKeyEl.value = '';
    clearKeyEl.checked = false;
  }
  setModel(useShared.checked ? shared : ownModel);
});
document.querySelector('.grid').addEventListener('input', refreshControls);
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
    ...(shared ? { useShared: useShared.checked } : {}),
    ...Object.fromEntries(modelFields.filter(field => !shared || field.id !== 'updateRepo').map((field) => [field.id, field.type === 'checkbox' ? field.checked : field.value.trim()])),
  };
}

window.petApp.getAiSettings().then((settings) => {
  if (settings.characterName) {
    document.title = `${settings.characterName} · AI 互动`;
    document.querySelector('h1').textContent = document.title;
  }
  shared = settings.shared;
  document.getElementById('sharedRow').hidden = !shared;
  document.getElementById('repoField').hidden = Boolean(shared);
  useShared.checked = Boolean(settings.useShared);
  document.getElementById('petNickname').placeholder = settings.characterName || '云朵';
  document.getElementById('userGender').options[0].textContent = settings.defaultUserCall || '你';
  userNameEl.value = settings.userName || '';
  enabledEl.checked = Boolean(settings.enabled);
  shareContextEl.checked = Boolean(settings.shareContext);
  proactiveEl.checked = Boolean(settings.proactive);
  proactiveMinutesEl.value = String(settings.proactiveMinutes || 2);
  for (const field of modelFields) {
    if (field.type === 'checkbox') field.checked = Boolean(settings[field.id]);
    else field.value = settings[field.id] ?? '';
  }
  ownModel = settings.ownModel || settings;
  setModel(useShared.checked ? shared : ownModel);
}).catch((error) => { statusEl.textContent = error.message; });

saveBtn.addEventListener('click', async () => {
  saveBtn.disabled = true;
  statusEl.textContent = '正在保存…';
  try {
    const result = await window.petApp.saveAiSettings(currentSettings());
    if (result?.ownModel) ownModel = result.ownModel;
    apiKeyEl.value = '';
    clearKeyEl.checked = false;
    statusEl.textContent = '已保存。';
  } catch (error) {
    showError(error);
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
    showError(error);
  } finally {
    testBtn.disabled = false;
  }
});

window.petApp.onAiSettingsUpdated?.(next => {
  if (next.shared) {
    shared = next.shared;
    if (useShared.checked) setModel(shared);
  }
  if (typeof next.roam === 'boolean') document.getElementById('roam').checked = next.roam;
  if (typeof next.autoInteract === 'boolean') document.getElementById('autoInteract').checked = next.autoInteract;
});

document.getElementById('testSearch').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  statusEl.textContent = '正在测试搜索能力…';
  try {
    await window.petApp.testWebSearch(currentSettings());
    statusEl.textContent = '接口接受了搜索工具。';
  } catch (error) { showError(error); }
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
document.getElementById('clearPreferences').addEventListener('click', () => {
  if (confirm('清空当前角色的全部偏好？')) runPreferenceAction(window.petApp.clearPreferences);
});
window.addEventListener('focus', () => runPreferenceAction(window.petApp.getPreferences));
runPreferenceAction(window.petApp.getPreferences);
