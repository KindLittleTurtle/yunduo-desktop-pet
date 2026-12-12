const fs = require('node:fs');
const path = require('node:path');

function copyMissing(source, destination) {
  if (!fs.existsSync(source)) return;
  const info = fs.lstatSync(source);
  if (info.isSymbolicLink()) return;
  if (info.isFile()) {
    if (fs.existsSync(destination)) return;
    fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
    return;
  }
  if (!info.isDirectory()) return;
  if (fs.existsSync(destination)) {
    const targetInfo = fs.lstatSync(destination);
    if (!targetInfo.isDirectory() || targetInfo.isSymbolicLink()) return;
  } else fs.mkdirSync(destination);
  for (const name of fs.readdirSync(source)) {
    if (!name.startsWith('.seed-')) copyMissing(path.join(source, name), path.join(destination, name));
  }
}

function migrateProfile(previous, current) {
  const marker = path.join(current, '.legacy-profile-copied');
  if (fs.existsSync(marker) || !fs.existsSync(previous) || !fs.lstatSync(previous).isDirectory()) return;
  for (const name of ['settings.json', 'characters', 'roles']) {
    copyMissing(path.join(previous, name), path.join(current, name));
  }
  fs.writeFileSync(marker, '', { flag: 'wx' });
}

module.exports = { migrateProfile };
