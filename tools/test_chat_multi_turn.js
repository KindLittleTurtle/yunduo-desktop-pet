const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const { createRequire } = require('module');
const path = require('path');

async function main() {
  const petDir = path.resolve(__dirname, '..', 'pets', 'yunduo');
  const appRequire = createRequire(path.join(petDir, 'package.json'));
  const electronPath = appRequire('electron');
  const reportRoot = path.resolve(__dirname, '..', 'tmp', 'chat-multi');
  fs.mkdirSync(reportRoot, { recursive: true });
  const reportDir = fs.mkdtempSync(path.join(reportRoot, 'run-'));
  let requestCount = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      requestCount += 1;
      const payload = JSON.parse(body);
      const hasToolResult = String(payload.input || '').includes('工具执行结果');
      console.log(`request ${requestCount} toolResult=${hasToolResult}`);
      const text = hasToolResult
        ? '{"text":"测试剪贴板内容已经总结好了。","action":"wave","tool":null}'
        : '{"text":"朵朵先看看剪贴板。","action":"think","tool":{"name":"read_clipboard","arguments":{}}}';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: `resp_${requestCount}`,
        output: [{ content: [{ type: 'output_text', text }] }]
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const report = path.join(reportDir, 'report.json');
  const child = spawn(electronPath, [
    '.', '--test-chat-multi-turn', report, '--no-sandbox'
  ], {
    cwd: petDir,
    windowsHide: true,
    env: {
      ...process.env,
      YUNDUO_AI_BASE_URL: `http://127.0.0.1:${port}/v1`,
      YUNDUO_AI_KEY: 'test-key',
      YUNDUO_AI_MODEL: 'test-model',
      YUNDUO_CLIPBOARD_TEST_TEXT: '测试剪贴板内容：明天下午三点开会。'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`multi-turn test timeout requests=${requestCount}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
    }, 30000);
    child.on('exit', (status) => { clearTimeout(timer); resolve(status); });
  });
  await new Promise((resolve) => server.close(resolve));
  assert.equal(code, 0, stderr);
  const result = JSON.parse(fs.readFileSync(report, 'utf8'));
  fs.rmSync(reportDir, { recursive: true, force: true });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(requestCount, 2);
  assert.equal(result.result.toolResults[0].action, 'read_clipboard');
  console.log('OK: multi-turn AI executed a tool and fed the result into a second model turn');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
