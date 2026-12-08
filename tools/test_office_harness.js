const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const H = require('../pets/yunduo/src/office-harness');

async function main() {
  assert.equal(H.safeBaseName('a/b:c*?.md'), 'abc');
  assert.equal(H.safeBaseName('CON', '草稿'), '草稿-CON');
  assert.equal(H.dateStamp(new Date(2026, 11, 8)), '2026-12-08');
  assert.match(H.sanitizeCsv('name,value\n=SUM(A1),ok'), /'=SUM\(A1\)/);
  assert.equal(H.ALLOWED_APPS.darwin.notepad.command, '/usr/bin/open');
  assert.equal(H.ALLOWED_APPS.linux.explorer.command, 'xdg-open');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yunduo-office-'));
  const now = new Date(2026, 11, 8, 10, 0, 0);
  try {
    const note = await H.executeOfficeTool({
      name: 'create_note',
      arguments: {
        filename: '今日待办',
        format: 'md',
        content: '- 回复邮件\n- 整理会议纪要'
      }
    }, { desktopRoot: root, now });
    assert.ok(fs.existsSync(note.path));
    assert.match(fs.readFileSync(note.path, 'utf8'), /回复邮件/);

    const csv = await H.executeOfficeTool({
      name: 'create_csv',
      arguments: {
        filename: '清单',
        content: '项目,状态\n=HYPERLINK("bad"),完成'
      }
    }, { desktopRoot: root, now });
    const csvText = fs.readFileSync(csv.path, 'utf8');
    assert.ok(csvText.includes("'=HYPERLINK"));

    const duplicate = await H.executeOfficeTool({
      name: 'create_note',
      arguments: { filename: '今日待办', format: 'txt', content: '副本' }
    }, { desktopRoot: root, now });
    assert.notEqual(note.path, duplicate.path);

    let opened = '';
    const folder = await H.executeOfficeTool({ name: 'open_output_folder', arguments: {} }, {
      desktopRoot: root,
      now,
      openPath: async (value) => { opened = value; }
    });
    assert.equal(opened, folder.path);

    await assert.rejects(
      H.executeOfficeTool({ name: 'open_app', arguments: { app: 'cmd' } }, { desktopRoot: root }),
      /只允许/
    );
    await assert.rejects(
      H.executeOfficeTool({ name: 'open_url', arguments: { url: 'file:///bad' } }, { desktopRoot: root }),
      /HTTPS/
    );

    console.log('OK: office harness sandbox, files, CSV safety and allowlists');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
