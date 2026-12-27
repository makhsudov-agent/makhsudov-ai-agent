'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('../app/setup-tools');

const results = [];
async function test(name, fn) {
  try { await fn(); results.push([name, true]); console.log('OK   ' + name); }
  catch (e) { results.push([name, false]); console.log('XATO ' + name + '\n     -> ' + e.stack); }
}

(async () => {
  await test("Winget argumentlari silent va location bilan to'g'ri tuziladi", () => {
    const args = S.wingetInstallArgs('Test.Package', { location: 'D:\\AI Tools' });
    assert(args.includes('--silent'));
    assert(args.includes('--disable-interactivity'));
    assert.deepStrictEqual(args.slice(-2), ['--location', 'D:\\AI Tools']);
    assert(args.includes('Test.Package'));
  });

  await test("Yo'l shablonlari muhit o'zgarmaslaridan kengayadi", () => {
    const env = { LOCALAPPDATA: 'D:\\Local', APPDATA: 'D:\\Roaming', ProgramFiles: 'D:\\Program Files', SystemRoot: 'D:\\Windows' };
    const def = { paths: ['{local}\\Tool\\tool.exe', '{systemRoot}\\System32\\winget.exe'] };
    const paths = S.candidatePaths(def, env, 'D:\\Home');
    assert(paths.includes('D:\\Local\\Tool\\tool.exe'));
    assert(paths.includes('D:\\Windows\\System32\\winget.exe'));
  });

  await test('Haqiqiy executable tekshiruvi ishlaydi', async () => {
    const def = { commands: [{ bin: process.execPath, args: ['--version'] }], paths: [] };
    const r = S.checkTool(def);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert(r.path);
  });

  await test("Microsoft Store alias'i yolg'on pozitini bermaydi", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-tools-test-'));
    const script = path.join(dir, 'store-alias.js');
    fs.writeFileSync(script, "console.log('The requested operation requires the Microsoft Store'); process.exit(0);");
    const r = S.runCommand(process.execPath, [script]);
    assert.strictEqual(r.ok, false);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  await test("Yo'q vosita va vaqtinchalik kutish to'g'ri qaytaradi", async () => {
    const def = { commands: [{ bin: 'definitely-not-a-real-tool-12345', args: ['--version'] }], paths: [] };
    const r = await S.waitForTool(def, { timeoutMs: 15, intervalMs: 2 });
    assert.strictEqual(r.ok, false);
  });

  await test("Windows'da Winget absolu yo'l topiladi", () => {
    if (process.platform !== 'win32') return;
    assert(S.wingetPath(), 'winget.exe topilmadi');
  });

  await test('Elevated/PATH bo\'lmasa ham App Installer orqali Winget topiladi', () => {
    if (process.platform !== 'win32') return;
    const real = S.wingetPath();
    if (!real) return;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-winget-path-'));
    try {
      const env = { ...process.env, SystemRoot: dir, LOCALAPPDATA: path.join(dir, 'Local'), PATH: dir, Path: dir };
      let queried = false;
      const found = S.wingetPath(env, (command) => {
        if (command === 'where') return { status: 1, stdout: '' };
        if (/powershell\.exe$/i.test(command)) {
          queried = true;
          return { status: 0, stdout: real };
        }
        return { status: 1, stdout: '' };
      });
      assert.strictEqual(found, real);
      assert.ok(queried, 'App Installer so\'rovi yuborilmadi');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  const failed = results.filter(([, ok]) => !ok);
  console.log(`\nNATIJA: ${results.length - failed.length}/${results.length} o'tdi`);
  if (failed.length) process.exitCode = 1;
})();
