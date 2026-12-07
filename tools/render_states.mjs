// Render every manifest row to PNG via headless Chrome, proving the sprite
// mapping the Electron renderer uses is correct.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve('pets/yunduo/assets');
const manifest = JSON.parse(readFileSync(`${root}/pet.json`, 'utf8'));
const sheet = readFileSync(`${root}/spritesheet.webp`).toString('base64');
const outDir = resolve('tmp/demo/states');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const { w, h } = manifest.cell;

for (const row of manifest.rows) {
  for (let f = 0; f < row.frames; f++) {
    const html = `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;background:#f7f7fa}canvas{display:block}</style>
<canvas id="c" width="${w}" height="${h}"></canvas>
<script>
const img = new Image();
img.onload = () => {
  const c = document.getElementById('c').getContext('2d');
  c.drawImage(img, ${f} * ${w}, ${row.row} * ${h}, ${w}, ${h}, 0, 0, ${w}, ${h});
  document.title = 'ready';
};
img.src = 'data:image/webp;base64,${sheet}';
</script>`;
    const file = `${outDir}/_${row.id}_${f}.html`;
    writeFileSync(file, html);
    const png = `${outDir}/${row.id}_${String(f).padStart(2, '0')}.png`;
    execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars',
      '--force-device-scale-factor=2', `--window-size=${w},${h}`,
      `--screenshot=${png}`, `file:///${file.replace(/\\/g, '/')}`,
    ], { stdio: 'ignore' });
    rmSync(file);
  }
  console.log(row.id, row.frames);
}
