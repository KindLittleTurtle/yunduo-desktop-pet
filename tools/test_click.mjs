// 交互自检：连上桌宠渲染进程，模拟「单击 / 双击」，读取 window.__state() 判断动作
// 用法：node test_click.mjs <port>
const port = process.argv[2] || '9333';

async function targets() {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  return res.json();
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const pending = new Map();
    ws.onopen = () => resolve({
      send(method, params = {}) {
        return new Promise((res2, rej2) => {
          const mid = ++id;
          pending.set(mid, { res2, rej2 });
          ws.send(JSON.stringify({ id: mid, method, params }));
        });
      },
      close() { try { ws.close(); } catch {} }
    });
    ws.onerror = (e) => reject(new Error('ws error'));
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res2, rej2 } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej2(new Error(msg.error.message)) : res2(msg.result);
      }
    };
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let list = await targets();
  let page = list.find((t) => t.type === 'page' && t.url.includes('index.html')) || list.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target: ' + JSON.stringify(list.map((t) => t.url)));
  const c = await connect(page.webSocketDebuggerUrl);
  await c.send('Runtime.enable');

  const evalJs = async (expr) => {
    const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    return r.result && r.result.value;
  };
  const state = async () => await evalJs('JSON.stringify(window.__state && window.__state())');

  const box = await evalJs('JSON.stringify((()=>{const r=document.querySelector("canvas").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})())');
  const b = JSON.parse(box);
  const cx = Math.round(b.x + b.w / 2), cy = Math.round(b.y + b.h * 0.55);

  const click = async () => {
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(30);
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', buttons: 0, clickCount: 1 });
  };

  console.log('before', await state());
  await click();
  await sleep(120);
  console.log('single', await state());
  await sleep(700);
  await click();
  await sleep(60);
  await click();
  await sleep(160);
  console.log('double', await state());
  await sleep(1400);
  console.log('after-jump', await state());
  c.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
