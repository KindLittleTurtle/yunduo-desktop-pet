const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { finished } = require('stream/promises');

const DEFAULT_REPO = 'KindLittleTurtle/yunduo-desktop-pet';
const MAX_ASSET_BYTES = 512 * 1024 * 1024;
const USER_AGENT = 'yunduo-desktop-pet-updater';
const DOWNLOAD_MIRRORS = Object.freeze({
  ghfast: { label: 'ghfast.top', prefix: 'https://ghfast.top/' },
  ghproxy: { label: 'gh-proxy.org', prefix: 'https://gh-proxy.org/' },
  ghproxyNet: { label: 'ghproxy.net', prefix: 'https://ghproxy.net/' }
});

function parseVersion(value) {
  const text = String(value || '').trim().replace(/^v/i, '');
  const match = text.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!match) return null;
  return {
    text,
    core: match.slice(1, 4).map(Number),
    prerelease: match[4] ? match[4].split('.') : []
  };
}

function compareVersionValues(a, b) {
  const av = typeof a === 'string' ? parseVersion(a) : a;
  const bv = typeof b === 'string' ? parseVersion(b) : b;
  if (!av || !bv) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (av.core[i] !== bv.core[i]) return av.core[i] > bv.core[i] ? 1 : -1;
  }
  if (!av.prerelease.length && !bv.prerelease.length) return 0;
  if (!av.prerelease.length) return 1;
  if (!bv.prerelease.length) return -1;
  const length = Math.max(av.prerelease.length, bv.prerelease.length);
  for (let i = 0; i < length; i += 1) {
    const ap = av.prerelease[i];
    const bp = bv.prerelease[i];
    if (ap === undefined) return -1;
    if (bp === undefined) return 1;
    if (ap === bp) continue;
    const an = /^\d+$/.test(ap);
    const bn = /^\d+$/.test(bp);
    if (an && bn) return Number(ap) > Number(bp) ? 1 : -1;
    if (an !== bn) return an ? -1 : 1;
    return ap > bp ? 1 : -1;
  }
  return 0;
}

function compareVersions(a, b) {
  return compareVersionValues(a, b);
}

function pickLatestRelease(releases) {
  const candidates = (Array.isArray(releases) ? releases : [])
    .filter((release) => release && !release.draft && parseVersion(release.tag_name));
  candidates.sort((a, b) => {
    const versionOrder = compareVersions(b.tag_name, a.tag_name);
    if (versionOrder) return versionOrder;
    return new Date(b.published_at || 0) - new Date(a.published_at || 0);
  });
  return candidates[0] || null;
}

function selectWindowsZipAsset(release) {
  const assets = (release && Array.isArray(release.assets) ? release.assets : [])
    .filter((asset) => asset && asset.state !== 'starter')
    .filter((asset) => /win-x64.*\.zip$/i.test(asset.name || ''))
    .filter((asset) => Number(asset.size) > 0 && Number(asset.size) <= MAX_ASSET_BYTES);
  assets.sort((a, b) => Number(a.size) - Number(b.size));
  return assets[0] || null;
}

function selectPlatformAsset(release, { platform = process.platform, arch = process.arch, installer = false } = {}) {
  const assets = (release && Array.isArray(release.assets) ? release.assets : [])
    .filter((asset) => asset && asset.state !== 'starter')
    .filter((asset) => Number(asset.size) > 0 && Number(asset.size) <= MAX_ASSET_BYTES);
  const normalizedArch = /arm64|aarch64/i.test(arch) ? 'arm64' : 'x64';
  let matcher;
  const linuxArch = normalizedArch === 'arm64' ? '(?:arm64|aarch64)' : '(?:x64|x86_64|amd64)';
  if (platform === 'win32') matcher = new RegExp(`win-${normalizedArch}.*\\.${installer ? 'exe' : 'zip'}$`, 'i');
  else if (platform === 'darwin') matcher = new RegExp(`mac-${normalizedArch}.*\\.(${installer ? 'dmg' : 'zip|dmg'})$`, 'i');
  else if (platform === 'linux') matcher = new RegExp(`linux-${linuxArch}.*\\.(${installer ? 'AppImage|deb' : 'AppImage|deb|tar\\.gz'})$`, 'i');
  else return null;
  const matching = assets.filter((asset) => matcher.test(asset.name || ''));
  const preferred = matching.find((asset) => /\.(zip|AppImage)$/i.test(asset.name || '')) || matching[0];
  return preferred || null;
}

function sha256FromDigest(digest) {
  const match = String(digest || '').match(/^sha256:([a-f0-9]{64})$/i);
  return match ? match[1].toLowerCase() : '';
}

function parseChecksumFile(text, assetName) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (match && path.basename(match[2].trim()) === assetName) return match[1].toLowerCase();
  }
  return '';
}

function applyDownloadMirror(url, prefix) {
  if (!prefix) return url;
  return String(prefix).replace(/\/+$/, '') + '/' + String(url).replace(/^\/+/, '');
}

function buildDownloadUrls(url, mode = 'auto') {
  if (!/^https:\/\/github\.com\//i.test(String(url || ''))) {
    throw new Error('拒绝非 GitHub Release 下载地址');
  }
  if (mode === 'direct') return [url];
  if (mode === 'ghfast' || mode === 'ghproxy' || mode === 'ghproxyNet') {
    return [applyDownloadMirror(url, DOWNLOAD_MIRRORS[mode].prefix), url];
  }
  if (mode && /^https:\/\//i.test(mode)) {
    return [applyDownloadMirror(url, mode), url];
  }
  return [
    ...Object.values(DOWNLOAD_MIRRORS).map((item) => applyDownloadMirror(url, item.prefix)),
    url
  ];
}

async function responseError(response, prefix) {
  let detail = '';
  try {
    const text = await response.text();
    if (text) detail = `：${text.slice(0, 300)}`;
  } catch {}
  return new Error(`${prefix}（HTTP ${response.status}）${detail}`);
}

async function fetchJson(url, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        'Accept': 'application/vnd.github+json',
        'User-Agent': USER_AGENT,
        'X-GitHub-Api-Version': '2022-11-28'
      }
    });
    if (!response.ok) throw await responseError(response, 'GitHub 请求失败');
    return await response.json();
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('连接 GitHub 超时');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLatestRelease({ repo = DEFAULT_REPO, fetchImpl = fetch, tagPrefix = '' } = {}) {
  const url = `https://api.github.com/repos/${repo}/releases?per_page=20`;
  const releases = await fetchJson(url, { fetchImpl });
  if (!tagPrefix) return pickLatestRelease(releases);
  const matching = releases.filter(item => item.tag_name?.startsWith(tagPrefix))
    .map(item => ({ ...item, tag_name: item.tag_name.slice(tagPrefix.length) }));
  const latest = pickLatestRelease(matching);
  return latest && { ...latest, tag_name: tagPrefix + latest.tag_name };
}

async function checkForUpdates({
  currentVersion,
  repo = DEFAULT_REPO,
  fetchImpl = fetch,
  platform = process.platform,
  arch = process.arch,
  installer = false,
  tagPrefix = '',
} = {}) {
  if (!parseVersion(currentVersion)) throw new Error(`当前版本号格式不正确：${currentVersion}`);
  const release = await fetchLatestRelease({ repo, fetchImpl, tagPrefix });
  if (!release) throw new Error('GitHub 仓库中没有可用 Release');
  const latestVersion = release.tag_name.slice(tagPrefix.length).replace(/^v/i, '');
  const asset = selectPlatformAsset(release, { platform, arch, installer });
  return {
    currentVersion,
    latestVersion,
    platform,
    arch,
    updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
    release,
    asset,
    releaseUrl: release.html_url || `https://github.com/${repo}/releases/tag/${release.tag_name}`
  };
}

async function fetchText(url, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: { 'Accept': 'application/octet-stream', 'User-Agent': USER_AGENT }
    });
    if (!response.ok) throw await responseError(response, '校验文件下载失败');
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

async function resolveExpectedSha256({ asset, release, fetchImpl = fetch }) {
  const digestHash = sha256FromDigest(asset && asset.digest);
  if (digestHash) return digestHash;
  const sums = (release.assets || []).find((item) => /^SHA256SUMS\.txt$/i.test(item.name || ''));
  if (!sums || !sums.browser_download_url) {
    throw new Error('Release 未提供 SHA256 digest 或 SHA256SUMS.txt，已拒绝更新');
  }
  const text = await fetchText(sums.browser_download_url, { fetchImpl });
  const sumHash = parseChecksumFile(text, asset.name);
  if (!sumHash) throw new Error(`SHA256SUMS.txt 中没有 ${asset.name}`);
  return sumHash;
}

async function downloadAsset({
  asset,
  url,
  destination,
  expectedSha256,
  fetchImpl = fetch,
  onProgress = () => {},
  signal
}) {
  if (!asset || !asset.browser_download_url) throw new Error('没有可下载的更新包');
  if (!/^[a-f0-9]{64}$/i.test(expectedSha256 || '')) throw new Error('更新包 SHA256 无效');
  const expectedSize = Number(asset.size) || 0;
  if (expectedSize > MAX_ASSET_BYTES) throw new Error('更新包超过允许的大小');

  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const partPath = `${destination}.part`;
  try { fs.rmSync(partPath, { force: true }); } catch {}

  const response = await fetchImpl(url || asset.browser_download_url, {
    signal,
    redirect: 'follow',
    headers: { 'Accept': 'application/octet-stream', 'User-Agent': USER_AGENT }
  });
  if (!response.ok) throw await responseError(response, '更新包下载失败');
  if (!response.body || typeof response.body.getReader !== 'function') {
    throw new Error('下载响应没有可读取的数据流');
  }

  const total = Number(response.headers.get('content-length')) || expectedSize;
  if (total > MAX_ASSET_BYTES) throw new Error('更新包超过允许的大小');
  const hash = crypto.createHash('sha256');
  const output = fs.createWriteStream(partPath, { flags: 'wx' });
  const reader = response.body.getReader();
  let received = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      received += chunk.length;
      if (received > MAX_ASSET_BYTES) throw new Error('更新包超过允许的大小');
      hash.update(chunk);
      if (!output.write(chunk)) await new Promise((resolve) => output.once('drain', resolve));
      onProgress({ received, total, percent: total ? Math.min(100, received / total * 100) : 0 });
    }
    output.end();
    await finished(output);
  } catch (error) {
    output.destroy();
    try { fs.rmSync(partPath, { force: true }); } catch {}
    throw error;
  }

  const actualSha256 = hash.digest('hex');
  if (actualSha256 !== String(expectedSha256).toLowerCase()) {
    try { fs.rmSync(partPath, { force: true }); } catch {}
    throw new Error(`更新包校验失败：期望 ${expectedSha256}，实际 ${actualSha256}`);
  }
  if (expectedSize && received !== expectedSize) {
    try { fs.rmSync(partPath, { force: true }); } catch {}
    throw new Error(`更新包大小不一致：期望 ${expectedSize}，实际 ${received}`);
  }

  try { fs.rmSync(destination, { force: true }); } catch {}
  fs.renameSync(partPath, destination);
  return { path: destination, size: received, sha256: actualSha256 };
}

module.exports = {
  DEFAULT_REPO,
  MAX_ASSET_BYTES,
  DOWNLOAD_MIRRORS,
  parseVersion,
  compareVersions,
  pickLatestRelease,
  selectWindowsZipAsset,
  selectPlatformAsset,
  sha256FromDigest,
  parseChecksumFile,
  applyDownloadMirror,
  buildDownloadUrls,
  fetchLatestRelease,
  checkForUpdates,
  resolveExpectedSha256,
  downloadAsset
};
