const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

function tokenCount(value, fallback) {
  const match = String(value ?? '').trim().replace(/[,\s]/g, '').match(/^(\d+(?:\.\d+)?)([km])?$/i);
  if (!match) return fallback;
  const unit = match[2]?.toLowerCase();
  const number = Number(match[1]) * (unit === 'm' ? 1024 ** 2 : unit === 'k' ? 1024 : 1);
  return Number.isFinite(number) ? Math.round(number) : fallback;
}

function modelSettings(value = {}) {
  const contextTokens = Math.min(2_000_000, Math.max(4096, tokenCount(value.contextTokens, 32768)));
  const maxOutputTokens = Math.min(contextTokens - 2048, 32768, Math.max(64, tokenCount(value.maxOutputTokens, 1000)));
  return {
    contextTokens,
    maxOutputTokens,
    apiStyle: ['auto', 'responses', 'chat'].includes(value.apiStyle) ? value.apiStyle : 'auto',
    supportsImages: value.supportsImages === true,
    supportsReasoning: value.supportsReasoning === true,
    reasoningEffort: REASONING_EFFORTS.includes(value.reasoningEffort) ? value.reasoningEffort : 'none',
    webSearch: value.webSearch === true,
  };
}

function roleSettings(value = {}) {
  return {
    userName: String(value.userName || '').trim().slice(0, 24),
    userGender: ['female', 'male'].includes(value.userGender) ? value.userGender : '',
    petNickname: String(value.petNickname || '').trim().slice(0, 24),
  };
}

function userCall(value) {
  return value.userName || ({ female: 'ee', male: '99' })[value.userGender] || '';
}

function redactError(value, key) {
  const text = String(value?.message || value || '未知错误');
  return (key ? text.split(key).join('[已隐藏]') : text)
    .replace(/\bsk-[\w-]{6,}/gi, 'sk-[已隐藏]')
    .replace(/\bBearer\s+[^\s,;'"<>]+/gi, 'Bearer [已隐藏]')
    .replace(/\b(api[_-]?key|access[_-]?token|authorization)\b(["']?\s*[:=]\s*["']?)[^\s,'"<>;}]+/gi, '$1$2[已隐藏]');
}

module.exports = { modelSettings, roleSettings, tokenCount, userCall, redactError };
