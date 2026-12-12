const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const MAX_CONTENT_CHARS = 200_000;
const ALLOWED_FORMATS = new Set(['md', 'txt', 'html']);
const ALLOWED_APPS = Object.freeze({
  win32: {
    notepad: { command: 'notepad.exe', args: [] },
    calculator: { command: 'calc.exe', args: [] },
    explorer: { command: 'explorer.exe', args: [] }
  },
  darwin: {
    notepad: { command: '/usr/bin/open', args: ['-a', 'TextEdit'] },
    calculator: { command: '/usr/bin/open', args: ['-a', 'Calculator'] },
    explorer: { command: '/usr/bin/open', args: ['.'] }
  },
  linux: {
    notepad: { command: 'gedit', args: [] },
    calculator: { command: 'gnome-calculator', args: [] },
    explorer: { command: 'xdg-open', args: ['.'] }
  }
});

function dateStamp(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function officeOutputDir(desktopRoot, now = new Date(), folder = '云朵办公') {
  return path.join(desktopRoot, folder, dateStamp(now));
}

function safeBaseName(value, fallback = '云朵草稿') {
  let name = String(value || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 60);
  if (!name) name = fallback;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) name = `${fallback}-${name}`;
  return name;
}

function uniqueFilePath(dir, baseName, extension) {
  let candidate = path.join(dir, `${baseName}.${extension}`);
  let index = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${baseName}-${index}.${extension}`);
    index += 1;
  }
  return candidate;
}

function sanitizeCsv(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.split(',').map((cell) => {
      const trimmed = cell.trim();
      return /^[=+\-@]/.test(trimmed) ? `'${cell}` : cell;
    }).join(','))
    .join('\r\n');
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function writeFileAtomic(target, content, bom = false) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temp, (bom ? '\ufeff' : '') + content, 'utf8');
  fs.renameSync(temp, target);
}

function validateContent(args) {
  const content = String(args.content || '');
  if (!content.trim()) throw new Error('文档内容为空');
  if (content.length > MAX_CONTENT_CHARS) throw new Error('文档内容过长');
  return content;
}

async function executeOfficeTool(tool, options = {}) {
  const args = tool && typeof tool.arguments === 'object' && tool.arguments ? tool.arguments : {};
  const desktopRoot = path.resolve(options.desktopRoot || process.env.USERPROFILE || '.');
  const outputDir = officeOutputDir(desktopRoot, options.now || new Date(), options.outputFolder);
  const name = tool && tool.name;

  if (name === 'create_note') {
    const format = String(args.format || 'md').toLowerCase();
    if (!ALLOWED_FORMATS.has(format)) throw new Error('只支持 md、txt、html 文档');
    const content = validateContent(args);
    const file = uniqueFilePath(outputDir, safeBaseName(args.filename, options.draftName), format);
    let body = content;
    let title = safeBaseName(args.filename);
    if (format === 'html') {
      body = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{max-width:860px;margin:40px auto;padding:0 24px;font-family:"Microsoft YaHei",sans-serif;line-height:1.75;color:#25222b}pre{white-space:pre-wrap;font:inherit}</style></head><body><pre>${escapeHtml(content)}</pre></body></html>`;
    }
    writeFileAtomic(file, body);
    return { ok: true, action: name, path: file, message: `已创建 ${path.basename(file)}` };
  }

  if (name === 'create_csv') {
    const content = sanitizeCsv(validateContent(args));
    const file = uniqueFilePath(outputDir, safeBaseName(args.filename, options.draftName || '云朵表格'), 'csv');
    writeFileAtomic(file, content, true);
    return { ok: true, action: name, path: file, message: `已创建 ${path.basename(file)}` };
  }

  if (name === 'open_output_folder') {
    fs.mkdirSync(outputDir, { recursive: true });
    if (args.file) {
      const file = path.resolve(outputDir, String(args.file));
      if (!file.startsWith(outputDir + path.sep) || !fs.existsSync(file)) throw new Error('文件不在办公目录中');
      if (options.showItemInFolder) await options.showItemInFolder(file);
      else if (options.openPath) await options.openPath(outputDir);
    } else if (options.openPath) {
      await options.openPath(outputDir);
    }
    return { ok: true, action: name, path: outputDir, message: '已打开办公目录' };
  }

  if (name === 'open_url') {
    const url = String(args.url || '');
    if (!/^https:\/\//i.test(url)) throw new Error('只允许打开 HTTPS 链接');
    if (!options.openUrl) throw new Error('当前环境不能打开链接');
    await options.openUrl(url);
    return { ok: true, action: name, url, message: '已在浏览器中打开链接' };
  }

  if (name === 'open_app') {
    const key = String(args.app || '').toLowerCase();
    const app = ALLOWED_APPS[options.platform || process.platform]?.[key];
    if (!app) throw new Error('只允许打开记事本、计算器或文件资源管理器');
    await new Promise((resolve, reject) => {
      const child = spawn(app.command, app.args, { detached: true, stdio: 'ignore', windowsHide: false });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    return { ok: true, action: name, message: `已打开 ${key}` };
  }

  if (name === 'create_reminder') {
    const minutes = Math.min(1440, Math.max(1, Number(args.minutes) || 1));
    const message = String(args.message || '').trim().slice(0, 120);
    if (!message) throw new Error('提醒内容为空');
    if (options.scheduleReminder) options.scheduleReminder(minutes, message);
    return { ok: true, action: name, message: `${minutes} 分钟后提醒：${message}` };
  }

  throw new Error(`不允许的办公工具：${name || '未命名'}`);
}

module.exports = {
  MAX_CONTENT_CHARS,
  ALLOWED_APPS,
  dateStamp,
  officeOutputDir,
  safeBaseName,
  sanitizeCsv,
  executeOfficeTool
};
