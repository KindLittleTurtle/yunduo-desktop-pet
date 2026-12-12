const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

const ONE_MB = 1024 * 1024;
const IMAGE_MIMES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const TEXT_TYPES = new Set('.txt .md .markdown .csv .tsv .json .jsonl .log .yaml .yml .ini .toml .xml .html .css .js .mjs .ts .py .ps1 .java .rs .c .cpp .go .sql'.split(' '));

async function readAttachment(input, supportsImages) {
  const raw = String(input || '').trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
  if (!raw) throw new Error('请填写文件路径');
  const filename = /^file:/i.test(raw) ? fileURLToPath(raw) : raw;
  if (!path.isAbsolute(filename)) throw new Error('请输入文件的完整路径');
  const extension = path.extname(filename).toLowerCase();
  const mime = Object.hasOwn(IMAGE_MIMES, extension) && IMAGE_MIMES[extension];
  if (!mime && !TEXT_TYPES.has(extension)) throw new Error('请选择支持的文本、代码或图片文件');
  if (mime && !supportsImages) throw new Error('当前模型未启用图像输入');
  let handle;
  try {
    const stat = await fs.stat(filename);
    if (!stat.isFile()) throw new Error('请选择具体的普通文件');
    const limit = mime ? 8 * ONE_MB : ONE_MB;
    if (stat.size > limit) throw new Error(mime ? '图片不能超过 8 MB' : '文本文件不能超过 1 MB');
    handle = await fs.open(filename, 'r');
    const buffer = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > stat.size) throw new Error('文件读取时大小发生变化，请重试');
    const bytes = buffer.subarray(0, bytesRead);
    const name = path.basename(filename);
    if (mime) return { kind: 'image', name, dataUrl: `data:${mime};base64,${bytes.toString('base64')}` };
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (text.includes('\0')) throw new Error('文件不是 UTF-8 文本');
    return { kind: 'text', name, text };
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('没有找到该文件');
    if (error.code || error instanceof TypeError) throw new Error('无法读取该文件，请检查权限或文本编码');
    throw error;
  } finally {
    if (handle) await handle.close();
  }
}

function chatAttachments(value, supportsImages) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 3) throw new Error('每条消息最多发送 3 个附件');
  return value.map((item) => {
    const name = path.basename(String(item?.name || '附件')).slice(0, 120);
    if (item?.kind === 'text' && typeof item.text === 'string' && Buffer.byteLength(item.text) <= ONE_MB) {
      return { kind: 'text', name, text: item.text };
    }
    if (item?.kind === 'image' && supportsImages && typeof item.dataUrl === 'string'
      && item.dataUrl.length <= 8 * ONE_MB * 4 / 3 + 64
      && /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/.test(item.dataUrl)) {
      return { kind: 'image', name, dataUrl: item.dataUrl };
    }
    throw new Error('附件格式、大小或当前模型能力不符合要求');
  });
}

module.exports = { readAttachment, chatAttachments };
