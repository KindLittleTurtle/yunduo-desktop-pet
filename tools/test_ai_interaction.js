const assert = require('assert');
const http = require('http');

const AI = require('../pets/yunduo/src/ai-interaction');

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

  const profile = { name: '云朵', summary: '温柔的小海豚玩偶' };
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
  const parsedChat = AI.parseChatResponse(JSON.stringify({
    text: '朵朵已经整理好啦。',
    action: 'wave',
    tool: { name: 'create_note', arguments: { filename: '待办', format: 'md', content: '- 喝水' } }
  }), { allowedActions: ['idle', 'pat', 'wave'] });
  assert.equal(parsedChat.tool.name, 'create_note');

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
