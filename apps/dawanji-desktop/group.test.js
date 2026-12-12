const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { loadCatalog, discoverCharacters, seedCharacterLibrary } = require('./catalog');
const { migrateProfile } = require('./profile');
const { PetGroup, parseReply, modelReply } = require('./group');

const catalog = loadCatalog();
const { checkProgramUpdate, downloadProgramUpdate, releaseAsset } = require('./program-updater');

test('both characters use their own assets and action allowlist', () => {
  assert.equal(Object.keys(catalog.yunduo.actions).length, 16);
  assert.equal(Object.keys(catalog.tiaotiao.actions).length, 24);
  assert.equal(parseReply('{"text":"转一圈","action":"spin"}', catalog.yunduo).action, null);
  assert.equal(parseReply('{"text":"转一圈","action":"spin"}', catalog.tiaotiao).action, 'spin');
});

test('a proactive action stays outside chat and is visible to the other character on the next turn', async () => {
  const calls = [];
  const group = new PetGroup(catalog, { reply: async (pet, context) => {
    calls.push({ pet: pet.id, context });
    return { text: `${pet.name}的回复`, action: 'wave' };
  } });
  assert.equal(group.recordAction('tiaotiao', 'spin').label, '半转身');
  assert.equal(group.recordAction('yunduo', 'spin'), null);
  assert.deepEqual(group.messages, []);
  assert.equal(calls.length, 0);
  const actions = [];
  const result = await group.send('你们刚才在做什么？', ['yunduo', 'tiaotiao', 'tiaotiao'], (...args) => actions.push(args));
  assert.deepEqual(result.messages.map(({ name }) => name), ['你', '云朵', '跳跳公主']);
  assert.equal(calls[0].context.activities[0].action, 'spin');
  assert.deepEqual(calls[1].context.activities, []);
  assert.equal(calls[1].context.messages.at(-1).name, '云朵');
  assert.deepEqual(actions, [['yunduo', 'wave'], ['tiaotiao', 'wave']]);
  assert.equal(result.activities.length, 1);
});

test('gates concurrent rounds and does not include expired or non-member activities', async () => {
  let now = 100_000;
  let resolve;
  const group = new PetGroup(catalog, { clock: () => now, reply: (_pet, context) => {
    assert.deepEqual(context.activities, []);
    return new Promise((release) => { resolve = release; });
  } });
  group.recordAction('tiaotiao', 'spin');
  now += 11 * 60_000;
  group.recordAction('tiaotiao', 'wave');
  const reply = group.send('只有云朵参加', ['yunduo']);
  await assert.rejects(group.send('重叠消息', ['yunduo']), /本轮/);
  assert.throws(() => group.clear(), /本轮/);
  resolve({ text: '收到', action: null });
  await reply;
  assert.equal(group.clear().messages.length, 0);
});

test('model receives the role and the other character action in its group request', async () => {
  const result = await modelReply(catalog.yunduo, {
    roster: ['云朵', '跳跳公主'], messages: [{ role: 'user', name: '你', text: '刚才跳跳做了什么？' }],
    activities: [{ name: '跳跳公主', action: 'spin', label: '半转身' }],
  }, {
    baseUrl: 'https://example.test/v1', apiKey: 'fake-test-key', model: 'fixture',
    fetchImpl: async (_url, request) => {
      const body = JSON.parse(request.body);
      assert.match(body.instructions, /朵朵/);
      assert.match(body.instructions, /不替用户或其他桌宠说话/);
      assert.equal(JSON.parse(body.input).activities[0].action, 'spin');
      return { ok: true, json: async () => ({ output_text: '{"text":"跳跳刚做了个半转身。","action":"wave"}' }) };
    },
  });
  assert.deepEqual(result, { text: '跳跳刚做了个半转身。', action: 'wave' });
});

test('Dawanji downloads its own installer and rejects an invalid digest', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pet-stage-update-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const bytes = Buffer.from('installer test fixture');
  const asset = { name: 'DawanjiDesktop-0.2.0-win-x64.exe', size: bytes.length,
    browser_download_url: 'https://github.com/fixture/pet-stage/releases/download/v0.2.0/DawanjiDesktop-0.2.0-win-x64.exe',
    digest: `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}` };
  const release = { tag_name: 'v0.2.0', assets: [asset], prerelease: false, draft: false };
  const fetchImpl = async (url) => url.startsWith('https://api.github.com/')
    ? new Response(JSON.stringify([release]), { headers: { 'Content-Type': 'application/json' } })
    : new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
  const found = await checkProgramUpdate({ repo: 'fixture/pet-stage', currentVersion: '0.1.0', platform: 'win32', arch: 'x64', fetchImpl });
  assert.equal(found.updateAvailable, true);
  assert.equal(found.asset.name, asset.name);
  assert.equal(releaseAsset({ ...found, asset: { ...asset, name: 'yunduo-desktop-pet-0.2.0-win-x64.exe' } }, 'win32', 'x64'), null);
  const file = await downloadProgramUpdate({ result: found, root, mirror: 'direct', fetchImpl });
  assert.deepEqual(await fs.readFile(file), bytes);
  await assert.rejects(downloadProgramUpdate({ result: { ...found, asset: { ...asset, digest: `sha256:${'0'.repeat(64)}` } }, root, mirror: 'direct', fetchImpl }), /校验失败/);
});

test('shared GitHub repository keeps Dawanji releases separate from Yunduo', async () => {
  const repo = 'KindLittleTurtle/yunduo-desktop-pet';
  const asset = { name: 'DawanjiDesktop-1.0.0-win-arm64.exe', size: 1200 };
  const releases = [
    { tag_name: 'v2.1.0', assets: [] },
    { tag_name: 'dawanji-v1.0.0', assets: [asset] },
    { tag_name: 'dawanji-v1.1.0', draft: true, assets: [] },
  ];
  const fetchImpl = async () => Response.json(releases);
  const result = await checkProgramUpdate({ repo, currentVersion: '0.1.1', platform: 'win32', arch: 'arm64', fetchImpl });
  assert.equal(result.latestVersion, '1.0.0');
  assert.equal(result.asset.name, asset.name);
  assert.equal(result.releaseUrl, `https://github.com/${repo}/releases/tag/dawanji-v1.0.0`);
});

test('editable built-in role packs are initialized once without replacing custom data', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dawanji-test-profile-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const old = path.join(root, 'previous');
  const current = path.join(root, 'current');
  await fs.mkdir(path.join(old, 'roles', 'yunduo'), { recursive: true });
  await fs.mkdir(current);
  await fs.writeFile(path.join(old, 'roles', 'yunduo', 'schedules.json'), '[{"id":"fixture"}]');
  await fs.writeFile(path.join(current, 'settings.json'), '{"keep":true}');
  migrateProfile(old, current);
  assert.equal(await fs.readFile(path.join(current, 'settings.json'), 'utf8'), '{"keep":true}');
  assert.equal(await fs.readFile(path.join(current, 'roles', 'yunduo', 'schedules.json'), 'utf8'), '[{"id":"fixture"}]');
  const library = path.join(current, 'characters');
  seedCharacterLibrary(library);
  const first = discoverCharacters(library);
  assert.deepEqual(first.errors, []);
  for (const [id, role] of Object.entries(first.catalog)) {
    assert.equal(Object.keys(role.actions).length, Object.keys(catalog[id].actions).length);
    assert.match(role.actions.idle.strip, /\/characters\//);
  }
  const config = path.join(library, 'yunduo', 'character.json');
  const data = JSON.parse(await fs.readFile(config, 'utf8'));
  await fs.writeFile(config, JSON.stringify({ ...data, name: '改过的云朵' }));
  await fs.rename(path.join(library, 'tiaotiao'), path.join(library, '.moved-tiaotiao'));
  seedCharacterLibrary(library);
  const second = discoverCharacters(library);
  assert.equal(second.catalog.yunduo.name, '改过的云朵');
  assert.equal(second.catalog.tiaotiao, undefined);
});
