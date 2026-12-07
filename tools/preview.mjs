import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dolphinSvg } from './characters/dolphin.mjs';
import { pinocchioSvg } from './characters/pinocchio.mjs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const W = 192, H = 208;

const chars = { dolphin: dolphinSvg, pinocchio: pinocchioSvg };
const charName = process.argv[2] || 'dolphin';
const pose = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const out = process.argv[4] || `D:/dsh/桌宠/tools/preview-${charName}.png`;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;overflow:hidden}svg{display:block}
</style></head><body><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
${chars[charName](pose)}
</svg></body></html>`;

const htmlPath = out.replace(/\.png$/, '.html');
writeFileSync(htmlPath, html);
execFileSync(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars',
  '--force-device-scale-factor=3', `--window-size=${W},${H}`,
  '--default-background-color=00000000', `--screenshot=${out}`,
  'file:///' + htmlPath.replace(/\\/g, '/'),
], { stdio: 'ignore' });
console.log('wrote', out);