import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const executable = process.argv[2];
if (!executable) throw new Error('Usage: node tools/test_packaged_dawanji.mjs <大湾鸡桌宠.exe>');
const screenshots = process.env.DAWANJI_UI_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, { recursive: true });
const output = fileURLToPath(new URL('../dist/', import.meta.url));
await mkdir(output, { recursive: true });
const testRoot = await mkdtemp(join(output, 'dawanji-product-'));
const profile = join(testRoot, 'profile');
const requests = [];
const bodies = [];

const model = createServer(async (request, response) => {
  let data = '';
  for await (const chunk of request) data += chunk;
  const body = JSON.parse(data);
  const input = Array.isArray(body.input) ? body.input[0].content[0].text : body.input;
  let context;
  try { context = JSON.parse(input); } catch { context = {}; }
  requests.push(context);
  bodies.push(body);
  let result = { text: '桌宠收到啦。', action: 'wave' };
  const latestUserMessage = context.history?.split('\n').filter((line) => line.startsWith('用户：')).at(-1) || '';
  if (context.event === 'chat' && latestUserMessage.includes('生成测试文档')) {
    if (context.history.includes('工具执行结果')) result.text = '**已完成办公测试**';
    else result.tool = { name: 'create_note', arguments: { filename: '集成测试文档', format: 'md', content: '大湾鸡桌宠写入通过' } };
  } else if (context.event === 'chat') {
    result.text = '我记住啦';
    result.memory = ['喜欢热可可'];
  }
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ output_text: JSON.stringify(result) }));
});

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

async function until(check, description) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(85);
  }
  throw new Error(`等待超时：${description}`);
}

const sockets = [];
let child;
try {
  const apiPort = await listen(model);
  const reserve = createTcpServer();
  const debugPort = await listen(reserve);
  await new Promise((done) => reserve.close(done));
  const launchOptions = {
    cwd: testRoot,
    env: { ...process.env, DAWANJI_USER_DATA: profile, DAWANJI_OFFICE_ROOT: testRoot, TEMP: testRoot },
    stdio: ['ignore', 'ignore', 'pipe'],
  };
  const platformArgs = process.platform === 'win32' ? ['--no-sandbox'] : [];
  child = spawn(resolve(executable), [`--remote-debugging-port=${debugPort}`, ...platformArgs], launchOptions);
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-2000); });

  async function targets() {
    if (child.exitCode !== null) throw new Error(`成品进程退出 ${child.exitCode}\n${stderr}`);
    try { return await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); }
    catch { return []; }
  }

  async function renderer(predicate, label) {
    const target = await until(async () => (await targets()).find(predicate), label);
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    sockets.push(socket);
    await once(socket, 'open');
    const pending = new Map();
    const exceptions = [];
    let sequence = 0;
    socket.addEventListener('message', ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.method === 'Runtime.exceptionThrown') {
        const details = msg.params.exceptionDetails;
        exceptions.push(details.exception?.description || details.text);
      }
      const reply = pending.get(msg.id);
      if (reply) reply.resolve(msg);
    });
    socket.addEventListener('close', () => {
      for (const request of pending.values()) request.reject(new Error(`${label} 调试连接已关闭`));
    });
    async function command(method, params) {
      if (socket.readyState !== WebSocket.OPEN) throw new Error(`${label} 窗口已关闭`);
      const id = ++sequence;
      let timeout;
      const reply = await new Promise((resolve, reject) => {
        timeout = setTimeout(() => reject(new Error(`${label} ${method} 超时`)), 15000);
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      }).finally(() => {
        clearTimeout(timeout);
        pending.delete(id);
      });
      if (reply.error || reply.result?.exceptionDetails) {
        throw new Error(reply.error?.message || reply.result.exceptionDetails.exception?.description || reply.result.exceptionDetails.text);
      }
      return reply.result;
    }
    const evaluate = async (expression) => (await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
    await command('Runtime.enable');
    evaluate.exceptions = exceptions;
    evaluate.focus = () => command('Page.bringToFront');
    evaluate.click = async (selector) => {
      const point = await evaluate(`(() => {
        const node = document.querySelector(${JSON.stringify(selector)});
        if (!node || node.disabled) return null;
        const rect = node.getBoundingClientRect();
        const x = rect.x + rect.width / 2;
        const y = rect.y + rect.height / 2;
        return node.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
      })()`);
      assert.ok(point, `控件不可点击 ${selector}`);
      await command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
      for (const type of ['mousePressed', 'mouseReleased']) {
        await command('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
      }
    };
    evaluate.type = async (selector, text) => {
      await evaluate.click(selector);
      assert.ok(await evaluate(`document.activeElement.matches(${JSON.stringify(selector)})`));
      await command('Input.insertText', { text });
      assert.equal(await evaluate('document.activeElement.value'), text);
    };
    evaluate.capture = async (filename) => {
      if (!screenshots) return;
      const image = await command('Page.captureScreenshot', { format: 'png', fromSurface: true });
      await writeFile(join(screenshots, filename), Buffer.from(image.data, 'base64'));
    };
    return evaluate;
  }

  const expectedId = { '云朵': 'yunduo', '跳跳公主': 'tiaotiao', '测试新角色': 'sample' };
  const view = (filename, title = '') => renderer((target) => {
    const url = new URL(target.url);
    if (!url.pathname.endsWith(`/${filename}.html`)) return false;
    const role = url.searchParams.get('role');
    return !title || (role ? role === expectedId[title] : target.title.includes(title));
  }, title ? `${title} · ${filename}` : filename);
  const panel = await view('index');
  const cloud = await view('pet', '云朵');
  const jump = await view('pet', '跳跳公主');
  await until(() => panel("document.querySelectorAll('.pet-card').length === 2"), '内置的两只角色');
  for (const pet of [cloud, jump]) await until(() => pet("document.querySelector('canvas')?.dataset.action === 'idle'"), '形象绘制');
  assert.match(await cloud("window.pets.init().then(x => x.pet.actions.idle.strip)"), /\/profile\/characters\/yunduo\//);
  assert.match(await jump("window.pets.init().then(x => x.pet.actions.idle.strip)"), /\/profile\/characters\/tiaotiao\//);
  assert.ok(JSON.parse(await readFile(join(profile, 'characters', 'yunduo', 'actions.json'), 'utf8')).actions.length === 16);
  assert.ok(JSON.parse(await readFile(join(profile, 'characters', 'tiaotiao', 'actions.json'), 'utf8')).actions.length === 24);
  assert.ok(await panel(`innerWidth <= 520 && innerHeight <= 580 &&
    !document.querySelector('#consolePage').hidden && document.querySelector('#chatPage').hidden &&
    document.querySelector('#roleCommands').getBoundingClientRect().bottom <= innerHeight &&
    document.querySelector('.app-header img').naturalWidth > 0`), '控制台首页、托盘资源及默认可见范围');
  await panel.capture('主界面.png');
  const initialPosition = await jump('[screenX, screenY]');
  await panel.click('#walkOnce');
  await until(async () => {
    const [x, y] = await jump('[screenX, screenY]');
    return Math.hypot(x - initialPosition[0], y - initialPosition[1]) > 30;
  }, '点击走一走触发真实移窗');
  await delay(1100);
  const currentPosition = await jump('[screenX, screenY]');
  console.log('CDP 跳跳移动', initialPosition, currentPosition);
  await panel.click('#roleSwitches input[name=randomWalk]');
  await until(() => panel("window.pets.init().then(s => !s.pets.find(p => p.id === 'tiaotiao').randomWalk)"), '关闭随机移动');
  await panel.click('#roleSwitches input[name=randomWalk]');
  console.log('CDP 首页', await panel('({ width: innerWidth, height: innerHeight, groupHidden: document.querySelector("#chatPage").hidden })'));
  await panel.click('#openSettings');
  assert.ok(await panel("document.querySelector('#settingsDialog').open && document.querySelector('#provider').getBoundingClientRect().bottom <= innerHeight"));
  await panel.capture('程序设置.png');
  await panel.click('#closeSettings');
  await panel.click('[data-pet-id=yunduo] .role-select');
  await panel.click('#openGroup');
  const chatState = () => panel(`({
    members: [...document.querySelectorAll('#groupMembers input:checked')].map(input => input.labels[0].textContent),
    draft: document.querySelector('#message').value,
    messages: [...document.querySelectorAll('#messages .text')].map(el => el.textContent),
  })`);
  const greeting = '跳跳、云朵，你们都在吗？';
  await panel.type('#message', greeting);
  await panel.click('#send');
  await until(() => panel("document.querySelectorAll('#messages .message.pet').length === 2"), '离线双角色回复');
  const replies = await chatState();
  assert.equal(replies.messages[0], greeting);
  assert.equal(replies.draft, '');
  console.log('CDP 离线群聊', replies);
  await panel.capture('离线双角色回复.png');
  await panel.click('#groupMembers input[aria-label="跳跳公主加入群聊"]');
  await panel.type('#message', '云朵，下午想去哪儿玩？');
  const before = await chatState();
  assert.deepEqual(before.members, ['云朵']);
  await panel.capture('重开前的草稿.png');
  const second = spawn(resolve(executable), platformArgs, launchOptions);
  try {
    await until(() => panel("!document.querySelector('#consolePage').hidden"), '再次启动唤回控制台');
    assert.equal(await panel("document.querySelector('.pet-card.active').dataset.petId"), 'yunduo');
    await panel.capture('唤回控制台.png');
  } finally {
    if (second.exitCode === null && second.signalCode === null) second.kill();
  }
  await panel.click('#openGroup');
  const after = await chatState();
  assert.deepEqual(after, before);
  console.log('CDP 重开后群聊状态逐项比对通过', after);
  await panel.capture('返回群聊.png');
  await panel.click('#clear');
  await until(() => panel("document.querySelectorAll('#messages .message').length === 0"), '清空测试对话');
  await panel.click('#groupMembers input[aria-label="跳跳公主加入群聊"]');
  await panel("document.getElementById('message').value = ''");
  await panel.click('#openConsole');

  await panel.click('#openSettings');
  await panel.type('[name=baseUrl]', `http://127.0.0.1:${apiPort}`);
  await panel.type('[name=model]', 'fixture');
  await panel.type('[name=apiKey]', 'local-test-key');
  await panel.click('#probeConnection');
  await until(() => panel("document.querySelector('#settingsStatus').textContent.includes('连接成功')"), '测试默认连接');
  await panel.click('[data-panel=capabilitiesPanel]');
  await panel.click('[name=supportsImages]');
  await panel.click('[name=supportsReasoning]');
  await panel.click('[name=webSearch]');
  await panel(`const fields = document.querySelector('#provider').elements;
    fields.reasoningEffort.value='high'; fields.contextTokens.value='32K'; fields.maxOutputTokens.value='2K';
    fields.maxOutputTokens.dispatchEvent(new Event('input',{bubbles:true}))`);
  await panel.click('#probeSearch');
  await until(() => panel("document.querySelector('#settingsStatus').textContent.includes('接受搜索工具')"), '搜索探测');
  assert.equal(bodies.at(-1).tools[0].type, 'web_search');
  await panel.click('#modelActions [type=submit]');
  await until(() => panel("document.querySelector('#settingsStatus').textContent.includes('已保存')"), '保存默认模型');
  await panel.capture('模型能力.png');
  await panel.click('#closeSettings');
  const savedModel = JSON.parse(await readFile(join(profile, 'settings.json'), 'utf8')).provider;
  assert.equal(savedModel.contextTokens, 32768);
  assert.equal(savedModel.maxOutputTokens, 2048);
  assert.equal(savedModel.reasoningEffort, 'high');
  assert.ok(savedModel.webSearch && savedModel.supportsImages);
  await panel.click('[data-tool=settings]');
  const settings = await view('ai-settings', '云朵');
  await until(() => settings("document.getElementById('useShared')?.checked"), '云朵跟随默认模型');
  assert.equal(await settings("document.querySelector('#reasoningEffort').value"), 'high');
  await settings.capture('角色模型.png');
  await settings.click('#useShared');
  await settings(`for (const [id, value] of Object.entries({userName:'小顾',contextTokens:'16K',maxOutputTokens:'1K',reasoningEffort:'medium'})) {
    document.getElementById(id).value = value;
  }`);
  await settings.click('#supportsImages');
  await settings.click('#supportsReasoning');
  await settings.click('#save');
  await until(() => settings("document.querySelector('#status').textContent.includes('已保存')"), '独立模型保存');
  const override = await settings('window.petApp.getAiSettings()');
  assert.equal(override.useShared, false);
  assert.equal(override.contextTokens, 16384);
  assert.equal(override.maxOutputTokens, 1024);
  assert.equal(override.reasoningEffort, 'medium');
  assert.equal(override.webSearch, false);
  assert.equal(override.supportsImages, true);
  await settings.capture('角色独立配置.png');
  requests.length = 0;
  bodies.length = 0;

  const attachment = join(testRoot, 'attachment.txt');
  await writeFile(attachment, '来自用户明确选取的附件', 'utf8');
  await panel.click('[data-tool=chat]');
  const chat = await view('chat', '云朵');
  await until(() => chat("Boolean(document.getElementById('messages'))"), '独立单聊页');
  assert.equal(await chat("document.getElementById('pathEntry').hidden"), true);
  await chat("document.getElementById('togglePath').click()");
  assert.equal(await chat("getComputedStyle(document.getElementById('filePath')).backgroundColor"), 'rgb(23, 27, 34)');
  await chat.capture('单聊与文件路径.png');
  await chat(`document.getElementById('filePath').value=${JSON.stringify(attachment)}; document.getElementById('readFile').click()`);
  await until(() => chat("document.querySelector('#attachments button')?.textContent.includes('attachment.txt')"), '路径折叠后保留附件');
  assert.equal(await chat("document.getElementById('pathEntry').hidden"), true);
  await chat("document.getElementById('input').value='请生成测试文档'; document.getElementById('send').click()");
  await until(() => chat("Boolean(document.querySelector('#messages .tool'))"), '办公结果渲染');
  const saved = await chat("window.petApp.getChatHistory().then(history=>history.at(-1).toolResults[0])");
  assert.equal(saved.ok, true);
  assert.equal(await readFile(saved.path, 'utf8'), '大湾鸡桌宠写入通过');
  assert.match(requests[0].history, /来自用户明确选取的附件/);
  assert.ok(requests[0].activities.some(item => item.name === '跳跳公主' && ['run','tiptoe','sidestep'].includes(item.action)));
  assert.equal(await chat("Boolean(document.querySelector('#activities'))"), false);
  assert.equal(bodies[0].max_output_tokens, 1024);
  assert.equal(bodies[0].reasoning.effort, 'medium');
  assert.equal(bodies[0].tools, undefined);
  await chat("window.petApp.sendChatMessage('夕阳红组合是谁？')");
  assert.match(bodies.at(-1).instructions, /发财和燃仔搭档/);
  await until(() => chat("Boolean(document.querySelector('#messages .assistant strong'))"), '办公回复 Markdown');
  await chat("window.petApp.sendChatMessage('我喜欢热可可')");
  assert.equal(await settings("window.petApp.getPreferences().then(x=>x[0]?.text)"), '喜欢热可可');

  await panel("window.pets.openTool('tiaotiao','chat')");
  const otherChat = await view('chat', '跳跳公主');
  assert.deepEqual(await otherChat('window.petApp.getChatHistory()'), [], '不同角色的单聊保持独立');
  await panel("window.pets.openTool('tiaotiao','schedule')");
  const schedule = await view('schedule', '跳跳公主');
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString();
  await schedule(`window.petApp.createSchedule({title:'每周练舞', scheduledAt:${JSON.stringify(nextWeek)}, repeat:'weekly', leadMinutes:15, action:'spin'})`);
  const savedSchedules = await schedule('window.petApp.listSchedules()');
  assert.ok(savedSchedules.some((item) => item.title === '每周练舞' && item.repeat === 'weekly' && item.action === 'spin'));
  assert.ok((await readdir(join(profile, 'roles', 'tiaotiao'))).includes('schedules.json'));
  await panel("window.pets.openTool('tiaotiao','gallery')");
  const gallery = await view('gallery', '跳跳公主');
  await until(() => gallery("document.querySelectorAll('#gallery button').length === 24"), '动作画廊');

  await panel("window.pets.demo('tiaotiao')");
  const bubble = await view('speech', '跳跳公主');
  await until(() => bubble("document.getElementById('speech')?.hidden === false && document.getElementById('speaker')?.textContent === '跳跳公主'"), '独立气泡显示角色名');
  await bubble.capture('跳跳公主气泡.png');
  await until(() => jump("document.querySelector('canvas').dataset.action !== 'idle'"), '跳跳绘制主动动作');
  await bubble("setTimeout(() => document.getElementById('speech').click(), 0); true");
  await until(() => otherChat("window.petApp.getChatHistory().then(rows => rows.some(item=>item.source==='speech'))"), '点击气泡继续跳跳单聊');

  await panel.focus();
  assert.equal(await cloud("Boolean(document.getElementById('peer'))"), false);
  assert.equal(await panel("Boolean(document.getElementById('activities'))"), false);
  assert.equal(await panel("document.querySelectorAll('#messages .message').length"), 0);
  await panel.click('#openGroup');
  assert.equal(await panel("document.querySelectorAll('#groupMembers input:checked').length"), 2);
  await panel.type('#message', '一起说说 GF 组合吧');
  await panel.click('#send');
  await until(() => panel("document.querySelectorAll('#messages .message').length === 3"), '群聊收到两条回复');
  const rounds = bodies.filter((body, i) => requests[i].roster);
  assert.equal(rounds.length, 2);
  assert.ok(rounds.every(body => body.instructions.includes('GF 组合指功夫和贵妃')));
  const inherited = rounds.find(body => body.reasoning?.effort === 'high');
  const overridden = rounds.find(body => body.reasoning?.effort === 'medium');
  assert.equal(inherited.tools[0].type, 'web_search');
  assert.equal(inherited.max_output_tokens, 2048);
  assert.equal(overridden.tools, undefined);
  assert.equal(overridden.max_output_tokens, 1024);
  console.log('CDP 群聊模型参数', rounds.map(body => [body.max_output_tokens, body.reasoning.effort, body.tools?.[0].type]));
  await panel.capture('群聊.png');
  await panel.click('#openConsole');
  assert.equal(await panel("document.querySelector('.pet-card.active').dataset.petId"), 'yunduo');
  assert.ok(requests.some((item) => item.roster?.length === 2 && item.activities.some((event) => event.petId === 'tiaotiao')));
  for (const [id, pet] of [['tiaotiao', jump], ['yunduo', cloud]]) {
    const actions = await pet('window.pets.init().then(state => Object.keys(state.pet.actions))');
    for (const action of actions) {
      const ok = await panel(`window.pets.play(${JSON.stringify(id)}, ${JSON.stringify(action)})`);
      assert.equal(ok, true);
      await until(() => pet(`document.querySelector('canvas').dataset.action === ${JSON.stringify(action)}`), `${id} 渲染 ${action}`);
    }
    console.log('CDP 已验证动作绘制', id, actions.length);
    await panel(`window.pets.play('${id}', 'idle')`);
  }
  await panel("window.pets.openTool('yunduo','scale')");
  const scale = await view('scale', '云朵');
  await until(() => scale("document.querySelectorAll('[data-scale]').length > 1"), '缩放面板');
  await scale("window.petApp.setScale(1.15)");
  await until(() => panel("window.pets.init().then(state => state.pets.find(p => p.id === 'yunduo').scale === 1.15)"), '缩放状态');
  await scale("window.petApp.setScale(1)");
  await panel("window.pets.modify('yunduo',{ alwaysOnTop: false, autonomous:false })");
  assert.ok(await panel("window.pets.init().then(state => state.pets.some(p => p.id === 'yunduo' && !p.alwaysOnTop && !p.autonomous))"));
  await panel("window.pets.modify('yunduo',{alwaysOnTop:true,autonomous:true})");
  await panel("window.pets.modify('tiaotiao',{visible:false})");
  assert.equal(await panel("window.pets.walk('tiaotiao')"), false);
  await panel("window.pets.modify('tiaotiao',{visible:true})");
  await panel("window.pets.openTool('yunduo','chat')");
  assert.equal((await targets()).filter(target => target.url.includes('chat.html?role=yunduo')).length, 1);
  await chat.focus();
  await chat.click('#clear');
  await until(() => chat('window.petApp.getChatHistory().then(items => items.length === 0)'), '云朵单独清空单聊');
  assert.ok(await otherChat('window.petApp.getChatHistory().then(items => items.length > 0)'));
  assert.equal(await panel("document.querySelectorAll('#messages .message').length"), 3);
  console.log('CDP 已验证缩放、置顶、自发动作、隐藏、聊天窗口复用与单聊独立清空');
  const sample = join(profile, 'characters', 'sample');
  await mkdir(sample);
  const avatar = await jump("window.pets.init().then(x => x.pet.avatar)");
  await copyFile(fileURLToPath(avatar), join(sample, 'pose.webp'));
  await writeFile(join(sample, 'character.json'), JSON.stringify({ version: 1, name: '测试新角色', persona: '我来试用共享框架。' }));
  await writeFile(join(sample, 'actions.json'), JSON.stringify({ cell: { w: 128, h: 128 }, actions: [
    { id: 'idle', label: '待机', asset: 'pose.webp', frames: 1, duration: 1000 },
    { id: 'wave', label: '挥手', asset: 'pose.webp', frames: 1, duration: 1000 },
  ] }));
  await panel('window.pets.reloadCharacters()');
  const addition = await view('pet', '测试新角色');
  await until(() => addition("document.querySelector('canvas')?.dataset.action === 'idle'"), '从三份数据加载新角色');
  await panel("window.pets.openTool('sample','chat')");
  const sampleChat = await view('chat', '测试新角色');
  assert.equal((await sampleChat('window.petApp.getAiSettings()')).characterName, '测试新角色');
  assert.deepEqual(panel.exceptions, [], '控制台未捕获的运行时异常');
  console.log('OK: packaged assets, shared tool windows, attachment, office file, role isolation, memory, schedule, gallery, proactive signal, group AI, new data-only character');
} finally {
  for (const socket of sockets) socket.close();
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  model.closeAllConnections();
  await new Promise((resolveClose) => model.close(resolveClose));
  await rm(testRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
