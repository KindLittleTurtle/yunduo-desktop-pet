const assert = require('assert');
const http = require('http');

const AI = require('../pets/yunduo/src/ai-interaction');
const { modelSettings, userCall } = require('../pets/yunduo/src/model-settings');
const { chatAttachments } = require('../pets/yunduo/src/chat-attachments');
const profile = require('../pets/yunduo/assets/character.json');

async function main() {
  assert.equal(AI.normalizeBaseUrl('https://api.deepseek.com'), 'https://api.deepseek.com/responses');
  assert.equal(AI.normalizeBaseUrl('https://example.test/v1/responses/'), 'https://example.test/v1/responses');
  assert.throws(() => AI.normalizeBaseUrl('file:///tmp/api'));

  assert.equal(AI.categorizeProcess('chrome'), '浏览网页');
  assert.equal(AI.categorizeProcess('Code'), '写代码');
  assert.equal(AI.categorizeProcess('WeChat'), '聊天');

  const payload = {
    output: [
      { type: 'message', content: [{ type: 'output_text', text: '{"text":"辛苦啦，喝口水吧。","action":"pat"}' }] }
    ]
  };
  const raw = AI.outputTextFromPayload(payload);
  assert.match(raw, /辛苦啦/);
  const parsed = AI.parseInteraction(raw, {
    allowedActions: ['idle', 'pat', 'wave'],
    event: 'click'
  });
  assert.deepEqual(parsed, { text: '辛苦啦，喝口水吧。', action: 'pat' });
  assert.equal(
    AI.parseInteraction('{"text":"乱跳","action":"explode"}', {
      allowedActions: ['idle', 'wave'],
      event: 'manual'
    }).action,
    'wave'
  );

  const prompt = AI.buildPrompt(profile, {
    event: 'click',
    localTime: '13:30',
    idleSeconds: 10,
    appCategory: '写代码'
  }, ['idle', 'pat', 'wave']);
  assert.match(prompt.instructions, /不是客服/);
  assert.match(prompt.instructions, /write code|写代码|粗粒度/);
  const nickPrompt = AI.buildPrompt(profile, {
    event: 'click',
    localTime: '13:30',
    idleSeconds: 10,
    appCategory: '写代码',
    userName: '99'
  }, ['idle', 'pat', 'wave']);
  assert.match(nickPrompt.instructions, /99/);
  assert.match(nickPrompt.input, /"userName":"99"/);
  const chatPrompt = AI.buildChatPrompt(profile, {
    localTime: '13:30',
    idleSeconds: 5,
    appCategory: '写代码',
    userName: '99'
  }, ['idle', 'pat', 'wave'], [{ role: 'user', text: '帮我写待办' }]);
  assert.match(chatPrompt.instructions, /create_note/);
  assert.match(chatPrompt.input, /帮我写待办/);
  const small = modelSettings({ contextTokens: '4K', maxOutputTokens: 512 });
  const ask = text => AI.buildChatPrompt(profile, {}, ['idle', 'wave', 'jump'], [{ role: 'user', text }], small);
  assert.match(ask('你和好朋鸡跳过什么？夕阳红是谁？').instructions, /发财和燃仔搭档/);
  assert.match(ask('朵朵，告别那天穿的什么？').instructions, /白纱裙/);
  assert.match(ask('方总是谁？').instructions, /粉总：粉鸡/);
  assert.match(ask('跳跳和大盘有什么关系？').instructions, /跳跳和大盘是特别亲近的好朋鸡/);
  assert.doesNotMatch(ask('陪我歇一会儿').instructions, /资料来源|演员|\uFFFD/);
  const parsedChat = AI.parseChatResponse(JSON.stringify({
    text: '朵朵已经整理好啦。',
    action: 'wave',
    tool: { name: 'create_note', arguments: { filename: '待办', format: 'md', content: '- 喝水' } }
  }), { allowedActions: ['idle', 'pat', 'wave'] });
  assert.equal(parsedChat.tool.name, 'create_note');
  const broken = '{"text":"休息一下吧。","action":"wave","tool":{"name":"create_note"';
  assert.equal(AI.parseInteraction(broken).text, '休息一下吧。');
  assert.deepEqual(AI.parseChatResponse(broken, { allowedActions: ['wave'] }),
    { text: '休息一下吧。', action: null, tool: null, memory: [] });
  assert.equal(AI.parseInteraction('{"text":"还没').text, '朵朵在这里呀。');
  assert.throws(() => AI.parseChatResponse('{"text":"还没'), /不完整/);

  const requests = [];
  const image = 'data:image/png;base64,YQ==';
  const key = 'test-fixture-secret-without-prefix';
  const common = {
    apiKey: key, baseUrl: 'https://api.example.test/v1', model: 'fixture-model', profile,
    context: { userName: userCall({ userGender: 'female' }) }, allowedActions: ['idle', 'wave'],
  };
  const limits = modelSettings({ contextTokens: '32K', maxOutputTokens: '2K', supportsImages: true, supportsReasoning: true, reasoningEffort: 'high', webSearch: true });
  const long = `# 提纲\n\n${'云'.repeat(1800)}`;
  const response = await AI.createChatInteraction({ ...common, limits, history: [{ role: 'user', text: '看图',
    attachments: chatAttachments([{ kind: 'image', name: 'test.png', dataUrl: image }], true) }],
    fetchImpl: async (url, options) => {
      requests.push({ url, body: JSON.parse(options.body) });
      const status = requests.length === 1 ? 422 : requests.length === 2 ? 404 : 200;
      return { ok: status === 200, status, json: async () => ({ choices: [{ message: { content: JSON.stringify({ text: long, action: 'wave' }) } }] }) };
    },
  });
  assert.equal(requests[0].body.reasoning.effort, 'high');
  assert.equal(requests[0].body.tools[0].type, 'web_search');
  assert.equal(requests[0].body.input[0].content[1].image_url, image);
  assert.equal(requests[1].body.tools, undefined);
  assert.match(requests[2].url, /\/chat\/completions$/);
  assert.equal(requests[2].body.max_tokens, 2048);
  assert.equal(requests[2].body.messages[1].content[1].image_url.url, image);
  assert.equal(response.text, long);
  await assert.rejects(AI.createInteraction({ ...common, limits, fetchImpl: async () => ({
    ok: false, status: 401, json: async () => ({ error: { message: `Bearer ${key}，备份 sk-testingkey1234` } }),
  }) }), (error) => !error.message.includes(key) && !error.message.includes('sk-testingkey1234'));
  const budgeted = AI.buildChatPrompt(profile, common.context, ['idle'], [{ role: 'user', text: '云'.repeat(50000) }], modelSettings({ contextTokens: '4K' }));
  assert.ok(Buffer.byteLength(budgeted.instructions + budgeted.input) / 2 + budgeted.maxOutputTokens <= 4096);
  assert.equal(userCall({ userName: '橙子', userGender: 'male' }), '橙子');
  assert.throws(() => chatAttachments([{ kind: 'image', name: 'test.png', dataUrl: image }], false), /模型能力/);

  const fakeResponse = {
    id: 'resp_test',
    output: [{ content: [{ type: 'output_text', text: '{"text":"朵朵在这里！","action":"wave"}' }] }]
  };
  const fakeChatResponse = {
    id: 'resp_chat',
    output: [{ content: [{
      type: 'output_text',
      text: '{"text":"朵朵把待办写好啦。","action":"wave","tool":{"name":"create_note","arguments":{"filename":"会议待办","format":"md","content":"- 整理纪要"}}}'
    }] }]
  };
  const server = http.createServer((req, res) => {
    assert.equal(req.url, '/v1/responses');
    assert.equal(req.headers.authorization, 'Bearer test-key');
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const json = JSON.parse(body);
      assert.equal(json.model, 'test-model');
      assert.equal(json.input.includes('写代码'), true);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(json.input.includes('"event":"chat"') ? fakeChatResponse : fakeResponse));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const result = await AI.createInteraction({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: 'test-key',
      model: 'test-model',
      profile,
      context: {
        event: 'click',
        localTime: '13:30',
        idleSeconds: 10,
        appCategory: '写代码'
      },
      allowedActions: ['idle', 'pat', 'wave']
    });
    assert.equal(result.text, '朵朵在这里！');
    assert.equal(result.action, 'wave');
    assert.equal(result.requestId, 'resp_test');
    const chatResult = await AI.createChatInteraction({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: 'test-key',
      model: 'test-model',
      profile,
      context: { localTime: '13:30', idleSeconds: 10, appCategory: '写代码' },
      allowedActions: ['idle', 'pat', 'wave'],
      history: [{ role: 'user', text: '帮我写待办' }]
    });
    assert.equal(chatResult.text, '朵朵把待办写好啦。');
    assert.equal(chatResult.tool.name, 'create_note');
    assert.equal(chatResult.requestId, 'resp_chat');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('OK: AI prompt, response parsing, action whitelist and Responses-compatible HTTP');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
