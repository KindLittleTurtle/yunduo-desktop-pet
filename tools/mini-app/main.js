// 最小 Electron 探针：与桌宠代码无关，用来区分"环境问题"和"代码问题"。
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, 'mini-result.txt');
const w = (s) => { try { fs.appendFileSync(out, s + '\n'); } catch {} };
w('module-loaded electron=' + (process.versions.electron || 'none') + ' node=' + process.versions.node);
process.on('uncaughtException', (e) => { w('uncaught ' + e.stack); app.exit(3); });
app.whenReady().then(() => {
  w('app-ready');
  const win = new BrowserWindow({ width: 240, height: 160, show: true });
  win.loadURL('data:text/html,<h1 style="font:20px sans-serif">ok</h1>');
  win.webContents.once('did-finish-load', () => { w('page-loaded'); setTimeout(() => app.exit(0), 700); });
});
