const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { createRequire } = require('module');

const root = path.dirname(path.dirname(__filename));
const appDir = path.join(root, 'pets', 'yunduo');
const packageJson = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
const appRequire = createRequire(path.join(appDir, 'package.json'));
const packagerModule = appRequire('@electron/packager');
const packager = packagerModule.packager || packagerModule.default || packagerModule;
const electronVersion = appRequire('electron/package.json').version;
const arches = process.argv.slice(2).filter((item) => ['x64', 'arm64'].includes(item));
if (!arches.length) arches.push('x64', 'arm64');

async function main() {
  const outRoot = path.join(root, 'dist', 'macos-cross');
  fs.mkdirSync(outRoot, { recursive: true });
  for (const arch of arches) {
    const out = path.join(outRoot, arch);
    fs.mkdirSync(out, { recursive: true });
    const paths = await packager({
      dir: appDir,
      out,
      platform: 'darwin',
      arch,
      name: '云朵桌宠',
      executableName: '云朵桌宠',
      appBundleId: 'com.dsh.pet.yunduo',
      appCategoryType: 'public.app-category.entertainment',
      appVersion: packageJson.version,
      buildVersion: packageJson.version,
      electronVersion,
      icon: path.join(appDir, 'build', 'icon.icns'),
      asar: true,
      overwrite: true,
      prune: true,
      osxSign: false,
      ignore: [
        /^\/userdata($|\/)/,
        /^\/assets_v2($|\/)/,
        /^\/node_modules($|\/)/,
        /^\/diagnose\./,
        /^\/start(?:-no-gpu)?\.cmd$/,
        /^\/package-lock\.json$/
      ]
    });
    if (!paths || !paths.length) throw new Error(`packager did not return output for ${arch}`);
    const appBundleDir = paths[0];
    const zipPath = path.join(outRoot, `yunduo-desktop-pet-${packageJson.version}-mac-${arch}.zip`);
    try { fs.rmSync(zipPath, { force: true }); } catch {}
    const zip = spawnSync('zip', ['-qry', zipPath, path.basename(appBundleDir)], {
      cwd: path.dirname(appBundleDir),
      stdio: 'inherit'
    });
    if (zip.status !== 0) throw new Error(`zip failed for ${arch}: ${zip.status}`);
    console.log(`mac ${arch}: ${zipPath}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
