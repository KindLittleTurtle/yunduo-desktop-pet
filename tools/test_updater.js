const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const U = require('../pets/yunduo/src/updater');

function release(tag, assets = [], extra = {}) {
  return {
    tag_name: tag,
    draft: false,
    prerelease: false,
    published_at: '2026-01-01T00:00:00Z',
    html_url: `https://github.com/example/releases/tag/${tag}`,
    assets,
    ...extra
  };
}

async function main() {
  assert.equal(U.compareVersions('1.3.0-pre', '1.3.0'), -1);
  assert.equal(U.compareVersions('2.0.0', '1.9.9'), 1);
  assert.equal(U.compareVersions('2.0.0-pre.2', '2.0.0-pre.10'), -1);
  assert.equal(U.compareVersions('2.0.0', 'v2.0.0'), 0);

  const selected = U.pickLatestRelease([
    release('v1.9.0', [], { draft: true }),
    release('v1.10.0'),
    release('v2.0.0-pre')
  ]);
  assert.equal(selected.tag_name, 'v2.0.0-pre');

  const zip = {
    name: 'yunduo-desktop-pet-v2.0.0-win-x64.zip',
    size: 1024,
    state: 'uploaded',
    digest: `sha256:${'a'.repeat(64)}`,
    browser_download_url: 'https://example.invalid/update.zip'
  };
  assert.equal(U.selectWindowsZipAsset(release('v2.0.0', [
    { ...zip, name: 'source.tar.gz' },
    zip
  ])).name, zip.name);
  const platformAssets = release('v2.0.0', [
    { ...zip, name: 'yunduo-desktop-pet-2.0.0-win-x64.zip' },
    { ...zip, name: 'yunduo-desktop-pet-2.0.0-mac-arm64.zip' },
    { ...zip, name: 'yunduo-desktop-pet-2.0.0-mac-x64.zip' },
    { ...zip, name: 'yunduo-desktop-pet-2.0.0-linux-x64.AppImage' }
  ]);
  assert.equal(U.selectPlatformAsset(platformAssets, { platform: 'darwin', arch: 'arm64' }).name, 'yunduo-desktop-pet-2.0.0-mac-arm64.zip');
  assert.equal(U.selectPlatformAsset(platformAssets, { platform: 'linux', arch: 'x64' }).name, 'yunduo-desktop-pet-2.0.0-linux-x64.AppImage');
  assert.equal(U.sha256FromDigest(zip.digest), 'a'.repeat(64));
  assert.equal(
    U.parseChecksumFile(`${'b'.repeat(64)}  yunduo.zip\r\n`, 'yunduo.zip'),
    'b'.repeat(64)
  );
  const githubUrl = 'https://github.com/example/releases/download/v2/update.zip';
  assert.deepEqual(U.buildDownloadUrls(githubUrl, 'direct'), [githubUrl]);
  assert.equal(
    U.buildDownloadUrls(githubUrl, 'ghfast')[0],
    `https://ghfast.top/${githubUrl}`
  );
  assert.equal(U.buildDownloadUrls(githubUrl, 'auto').length, 4);
  assert.throws(() => U.buildDownloadUrls('https://example.com/update.zip', 'auto'));

  const live = await U.checkForUpdates({ currentVersion: '1.2.0' });
  assert.equal(live.updateAvailable, true);
  assert.ok(live.asset);
  const releaseHash = await U.resolveExpectedSha256({ asset: live.asset, release: live.release });
  assert.match(releaseHash, /^[a-f0-9]{64}$/);

  const payload = Buffer.from('fake-update-payload-for-hash-check');
  const expectedHash = crypto.createHash('sha256').update(payload).digest('hex');
  const server = http.createServer((_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': payload.length
    });
    res.end(payload);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yunduo-updater-test-'));
  const destination = path.join(dir, 'update.zip');
  try {
    const progress = [];
    const downloaded = await U.downloadAsset({
      asset: {
        name: 'update.zip',
        size: payload.length,
        browser_download_url: `http://127.0.0.1:${port}/update.zip`
      },
      destination,
      expectedSha256: expectedHash,
      onProgress: (item) => progress.push(item.percent)
    });
    assert.equal(downloaded.sha256, expectedHash);
    assert.ok(fs.readFileSync(destination).equals(payload));
    assert.ok(progress.length > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log('OK: updater version, release selection, GitHub API and download verification');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
