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
  assert.equal(group.recentActions('yunduo')[0].action, 'spin');
  assert.deepEqual(group.recentActions('tiaotiao'), []);
  now += 11 * 60_000;
  assert.deepEqual(group.recentActions('yunduo'), []);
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

const { chooseWalk } = require('./walk');
const { buildChatPrompt, modelSettings, tokenEstimate } = require('./ai-runtime');

test('walk stays inside the current screen, follows an allowed action, and changes direction', () => {
  const area = { x: -1600, y: -50, width: 1600, height: 900 };
  const bounds = { x: -192, y: 642, width: 192, height: 208 };
  const input = { bounds, area, actions: catalog.tiaotiao.actions, random: () => 0 };
  const redirected = chooseWalk({ ...input, suggestion: { move: 'right', action: 'tiptoe', distance: 500 } });
  assert.deepEqual(redirected, { direction: 'left', action: 'tiptoe', dx: -200, dy: 0 });
  assert.equal(chooseWalk({ ...input, recent: ['left', 'left'] }).direction, 'up');
  assert.equal(chooseWalk({ ...input, suggestion: { move: 'stay' } }), null);
  assert.equal(chooseWalk({ ...input, actions: { idle: {} } }), null);
  assert.equal(chooseWalk({ ...input, area: bounds }), null);
  assert.equal(chooseWalk({ ...input, actions: catalog.yunduo.actions }).action, 'run');
});

test('role notes retain the right point of view and whole relationship facts even with a small budget', () => {
  for (const pet of [catalog.yunduo, catalog.tiaotiao]) {
    const limits = modelSettings({ contextTokens: 4096, maxOutputTokens: 512 });
    const result = buildChatPrompt(pet.profile, { role: pet }, Object.keys(pet.actions), [
      { role: 'user', text: 'GF 组合是谁？' },
    ], limits);
    assert.match(result.instructions, /GF 组合指功夫和贵妃。/);
    assert.doesNotMatch(result.instructions, /资料来源|待确认的公开信息|\uFFFD/);
    assert.ok(tokenEstimate(result.instructions + result.input) + result.maxOutputTokens <= limits.contextTokens);
  }
});

test('group uses the model budget, selected effort, search permissions and the current role synopsis', async () => {
  const requests = [];
  const config = {
    baseUrl: 'https://example.test/v1', model: 'fixture', apiKey: 'fixture',
    limits: modelSettings({ contextTokens: 8192, maxOutputTokens: '2K', supportsReasoning: true, reasoningEffort: 'high', webSearch: true }),
    fetchImpl: async (url, request) => {
      requests.push(JSON.parse(request.body));
      return Response.json({ output_text: '{"text":"收到啦。","action":"wave"}' });
    },
  };
  const question = '夕阳红组合是哪两只？';
  const messages = Array.from({length: 12}, () => ({ role: 'pet', text: '旧消息'.repeat(390) }));
  messages.push({ role: 'user', text: question }, { role: 'pet', text: '我也想知道。' });
  await modelReply(catalog.yunduo, { messages, activities: [], roster: ['跳跳', '云朵'] }, config);
  const [body] = requests;
  assert.match(body.instructions, /发财和燃仔搭档，粉丝称夕阳红组合/);
  assert.equal(body.reasoning.effort, 'high');
  assert.equal(body.tools[0].type, 'web_search');
  assert.equal(body.max_output_tokens, 2048);
  assert.equal(JSON.parse(body.input).messages.at(-2).text, question);
  assert.ok(tokenEstimate(body.input + body.instructions) + body.max_output_tokens <= 8192);
  await modelReply(catalog.tiaotiao, { event: 'idle' }, config, 'proactive');
  assert.equal(requests[1].tools, undefined);
  assert.equal(requests[1].reasoning, undefined);
});

test('action tags use the selected character action list', () => {
  assert.deepEqual(parseReply('好呀【半转身】', catalog.tiaotiao), { text: '好呀', action: 'spin' });
  assert.deepEqual(parseReply('好呀[action:spin]', catalog.yunduo), { text: '好呀', action: null });
  assert.deepEqual(parseReply('嗨[action:wave]', catalog.yunduo), { text: '嗨', action: 'wave' });
});

test('group and activity use the role nickname without modifying its identity', async () => {
  const group = new PetGroup(catalog, { displayName: pet => pet.id === 'yunduo' ? '小云' : pet.name });
  group.recordAction('yunduo', 'wave');
  const round = await group.send('你好', ['yunduo']);
  assert.equal(round.messages.at(-1).name, '小云');
  assert.equal(round.activities[0].name, '小云');
  assert.equal(catalog.yunduo.name, '云朵');
});
