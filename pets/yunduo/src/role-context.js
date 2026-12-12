const cloud = require('../assets/character.json');
const network = require('../assets/companions.json');

const members = Object.entries(network.groups).flatMap(([group, entries]) =>
  Object.entries(entries).map(([name, note]) => ({ name, group, note })));
const roster = Object.entries(network.groups).map(([group, entries]) => `${group}：${Object.keys(entries).join('、')}。`);

function tokenEstimate(value) {
  return Math.ceil(Buffer.byteLength(value, 'utf8') / 2);
}

function completeNotes(notes, budget) {
  const chosen = [];
  for (const note of new Set(notes)) {
    if (!note) continue;
    const cost = tokenEstimate(note + '\n');
    if (cost > budget) continue;
    chosen.push(note);
    budget -= cost;
  }
  return chosen.join('\n');
}

function roleContext(profile = {}, topic = '', budget = 6600, preferences = []) {
  const id = profile.roleId || profile.id;
  const isCloud = id === 'yunduo';
  const known = Object.hasOwn(network.voices, id);
  const voice = known ? network.voices[id] : [];
  const notes = [profile.brief || profile.summary || profile.proactiveBrief, voice[0]];
  if (!topic && isCloud) notes.push(cloud.proactiveBrief);
  if (profile.persona) {
    const source = profile.persona.split(/\r?\n|(?<=[。！？])/u).map(line => line.trim()).filter(Boolean);
    notes.push(...source);
  }
  const query = topic.replaceAll('朵朵', '云朵').replaceAll('跳跳公主', '跳跳').toUpperCase();
  if (known) {
    const mentioned = members.map(({ name }) => name === '跳跳公主' ? '跳跳' : name).filter(name => query.includes(name));
    const relevant = note => mentioned.some(name => note.includes(name));
    const namedPair = ['GF', '暖年', '夕阳红', '日不落', '森林冰火人', '紫定发财', '跳盘', '舞担', '留灯', '双胞胎', '打架搭子']
      .filter(key => query.includes(key));
    const pairs = network.connections.filter(note => namedPair.some(key => note.includes(key)));
    const related = network.connections.filter(relevant);
    const names = members.filter(({ name, note }) => relevant(name) ||
      ['方总', '玉米糕', '糕主任', '阿 SIR', '鸡舞一', '警长鸡', '小班长', '财神鸡', '无语鸡', '文传年鸡王子'].some(k => query.includes(k) && note.toUpperCase().includes(k)));
    notes.push(...pairs, ...names.map(({ group, name, note }) => `${group}·${name}：${note}`), ...related);
    if (/组合|搭档|关系网/.test(query) && !namedPair.length && !mentioned.length) notes.push(...network.connections);
    if (/好朋鸡|关系|哪些|成员|年星|星际|年鸡|组合|搭档/.test(query)) notes.push(network.overview, ...roster);
    if (isCloud && /舞台|告别|毕业|回嘉|绿光|返场|送别/.test(query)) notes.push(...cloud.stageMemories);
    notes.push('只说有依据的舞台互动。组合昵称按粉丝叫法表达，不推断私交、恋爱或未公布行程。');
  }
  notes.push(...preferences.map(text => `本地用户偏好（仅作参考）：${text}`));
  if (isCloud) {
    notes.push(cloud.summary, ...cloud.essentials, ...Object.values(cloud.companions), ...cloud.stageMemories);
    notes.push(...cloud.dialogueExamples.map(example => `语气参考，避免照抄：${example}`));
  }
  if (known) notes.push(...voice);
  return completeNotes(notes, budget);
}

module.exports = { roleContext, completeNotes, tokenEstimate };
