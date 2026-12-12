const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');

async function until(check, description) {
  const deadline = Date.now() + 9000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await pause(75);
  }
  throw new Error(`等待超时 ${description}`);
}

async function verify(control, pets, charactersDirectory, group, trayIcon, tray) {
  const panel = (source) => control.webContents.executeJavaScript(source);
  const cloud = pets.get('yunduo');
  const jump = pets.get('tiaotiao');
  await until(() => panel("document.querySelectorAll('.pet-card').length === 2"), '角色列表');
  assert.ok(control.getSize()[0] <= 520 && control.getSize()[1] <= 580);
  assert.ok(!trayIcon.isEmpty());
  const bitmap = trayIcon.toBitmap();
  const alpha = bitmap.filter((value, index) => index % 4 === 3);
  assert.ok(alpha.includes(0) && alpha.filter(value => value > 200).length > alpha.length / 3);
  assert.equal(tray.isDestroyed(), false);
  assert.ok(await panel("!document.querySelector('#consolePage').hidden && document.querySelector('#chatPage').hidden"));
  assert.ok(await panel("document.querySelector('#roleCommands').getBoundingClientRect().bottom <= innerHeight"));
  for (const pet of [cloud, jump]) {
    await until(() => pet.window.webContents.executeJavaScript("document.getElementById('stage').dataset.action === 'idle'"), pet.info.name);
  }
  if (process.argv.includes('--timed-walk')) {
    const start = Date.now();
    const pending = new Map([cloud, jump].map(pet => [pet, pet.window.getPosition()]));
    for (const pet of pending.keys()) await panel(`window.pets.modify('${pet.info.id}', { autonomous: false })`);
    while (pending.size && Date.now() - start < 550000) {
      await pause(500);
      for (const [pet, [x, y]] of pending) {
        const [nextX, nextY] = pet.window.getPosition();
        if (pet.walk || (x === nextX && y === nextY)) continue;
        const elapsed = Math.round((Date.now() - start) / 1000);
        const distance = Math.hypot(nextX - x, nextY - y);
        assert.ok(distance >= 39 && distance <= 201 && elapsed >= 238);
        assert.ok(group.activities.some(item => item.petId === pet.info.id));
        console.log(pet.info.name, { elapsed, x, y, nextX, nextY, distance });
        pending.delete(pet);
      }
    }
    assert.equal(pending.size, 0, '两只桌宠分别自动移动');
    return;
  }
  await panel("window.pets.demo('tiaotiao')");
  await until(() => group.activities.some(({ petId }) => petId === 'tiaotiao'), '跳跳的动作进入内部记录');
  assert.equal(await panel("Boolean(document.getElementById('activities'))"), false);
  assert.equal(await cloud.window.webContents.executeJavaScript("Boolean(document.getElementById('peer'))"), false);
  await until(() => jump.bubble?.isVisible(), '跳跳显示独立气泡');
  await jump.bubble.webContents.executeJavaScript("document.getElementById('speech').click(); true").catch((error) => {
    if (!/destroyed|closed|frame was disposed/i.test(error.message) || jump.bubble) throw error;
  });
  await until(() => jump.services.history().some(({ source }) => source === 'speech'), '点击气泡继续单聊');
  assert.equal(jump.services.history().filter(({ source }) => source === 'speech').length, 1);
  assert.equal(await panel("document.querySelectorAll('#messages .message').length"), 0);
  await panel("document.getElementById('openGroup').click(); document.querySelector('#groupMembers input').click(); document.getElementById('message').value = '草稿'");
  control.close();
  tray.emit('click');
  await until(() => panel("!document.getElementById('consolePage').hidden"), '托盘重开控制台');
  await panel("document.getElementById('openGroup').click()");
  assert.equal(await panel("document.getElementById('message').value"), '草稿');
  assert.equal(await panel("document.querySelectorAll('#groupMembers input:checked').length"), 1);
  await panel("document.querySelector('#groupMembers input').click()");
  await panel("document.getElementById('message').value = '你们都在吗？'; document.getElementById('composer').requestSubmit()");
  await until(() => panel("document.querySelectorAll('#messages .message').length === 3"), '两只桌宠完成群聊回复');
  assert.equal(await panel("document.querySelector('#messages').textContent.includes('刚刚')"), false);
  assert.equal(group.activities.length, 1, '聊天动作不应成为主动动作');
  await until(() => jump.window.webContents.executeJavaScript("document.getElementById('stage').dataset.action === 'cheer'"), '群聊动作进入跳跳画布');
  await panel("document.getElementById('openConsole').click()");
  await panel("document.querySelector('[data-pet-id=yunduo] .role-select').click(); document.querySelector('#roleSwitches [name=visible]').click()");
  await until(() => !cloud.window.isVisible(), '单独隐藏云朵');
  assert.equal(jump.window.isVisible(), true);
  await panel("document.querySelector('#roleSwitches [name=visible]').click()");
  await until(() => cloud.window.isVisible(), '重新显示云朵');

  const beforeWalk = cloud.window.getPosition();
  assert.equal(await panel("window.pets.walk('yunduo')"), true);
  await until(() => cloud.window.getPosition().some((coordinate, i) => coordinate !== beforeWalk[i]), '云朵移动第一帧');
  await panel("window.pets.modify('yunduo', { randomWalk: false })");
  const stoppedAt = cloud.window.getPosition();
  await pause(240);
  assert.deepEqual(cloud.window.getPosition(), stoppedAt);
  assert.equal(cloud.walk, null);
  assert.equal(await panel("window.pets.walk('tiaotiao')"), true);
  await until(() => jump.walk?.token, '移动请求');
  await panel("window.pets.modify('tiaotiao', { visible: false })");
  assert.equal(jump.walk, null);
  assert.equal(await panel("window.pets.walk('tiaotiao')"), false);
  await panel("window.pets.modify('tiaotiao', { visible: true })");

  const sample = path.join(charactersDirectory, 'sample');
  fs.mkdirSync(sample);
  fs.copyFileSync(path.join(__dirname, '../../pets/tiaotiao/ui/assets/avatar.webp'), path.join(sample, 'pose.webp'));
  fs.writeFileSync(path.join(sample, 'character.json'), JSON.stringify({ version: 1, name: '新角色', persona: '我是正在测试的第三只角色。' }));
  fs.writeFileSync(path.join(sample, 'actions.json'), JSON.stringify({ cell: { w: 128, h: 128 }, actions: [
    { id: 'idle', label: '待机', asset: 'pose.webp', frames: 1, duration: 1000 },
    { id: 'wave', label: '挥手', asset: 'pose.webp', frames: 1, duration: 1000 },
  ] }));
  await panel("document.getElementById('reloadCharacters').click()");
  await until(() => panel("document.querySelectorAll('.pet-card').length === 3"), '刷新加载数据角色');
  const added = pets.get('sample');
  await until(() => added.window.webContents.executeJavaScript("document.getElementById('stage').dataset.action === 'idle'"), '第三个角色绘制');
  await panel("document.getElementById('openGroup').click()");
  assert.equal(await panel("document.querySelectorAll('#groupMembers input:checked').length"), 3);
  await panel("document.getElementById('message').value = '第三位也一起聊吧'; document.getElementById('composer').requestSubmit()");
  await until(() => panel("document.querySelector('#messages').textContent.includes('新角色在这里')"), '数据角色参加群聊');
  console.log('OK: tray icon, compact console, group draft and members, speech, group actions, role visibility, character reload');
}

module.exports = { verify };
