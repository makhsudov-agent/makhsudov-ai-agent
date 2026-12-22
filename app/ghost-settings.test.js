const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

function loadApi(dataDir) {
  const source = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
  const start = source.indexOf('const GHOST_KEYS = {');
  const end = source.indexOf('/** URL aynan ilovaning renderer/index.html', start);
  assert(start >= 0 && end > start, 'ghost settings source segment');
  const context = {
    fs, path, console,
    getRuntimeDirs: () => ({ dataDir }),
    ensureEnvFile: () => path.join(dataDir, '.env'),
    appendLog() {},
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end) + '\n globalThis.ghostApi = { readGhostSettings, saveGhostSettings };', context);
  return context.ghostApi;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-settings-'));
try {
  fs.writeFileSync(path.join(dir, '.env'), '');
  fs.writeFileSync(path.join(dir, 'ghost.json'), JSON.stringify({
    enabled: true,
    auto_reply: 'auto', max_replies_minute: 99, reply_cooldown_ms: -5,
    auto_reply_rules: [
      { id: 'ok', peer: '12345', keywords: ['salom'], text: 'Salom', mode: 'auto', enabled: true },
      { id: 'bad-peer', peer: '123', keywords: ['x'], text: 'x', mode: 'auto', enabled: true },
      { id: 'empty', peer: '', keywords: [], text: 'x', mode: 'auto', enabled: true },
    ],
    auto_reply_blocked: ['123', '12345', '12345'],
  }));
  const api = loadApi(dir);
  const initial = api.readGhostSettings();
  assert.strictEqual(initial.auto_reply, 'auto');
  assert.strictEqual(initial.max_replies_minute, 20);
  assert.strictEqual(initial.reply_cooldown_ms, 0);
  assert.strictEqual(initial.auto_reply_rules.length, 1, 'invalid peer/empty rules are rejected');
  assert.deepStrictEqual(Array.from(initial.auto_reply_blocked), ['12345']);

  api.saveGhostSettings({
    auto_reply: 'not-a-mode', max_replies_minute: 0, reply_cooldown_ms: 999999,
    auto_reply_rules: [{ id: 'new', peer: '54321', keywords: ['help'], text: 'Help', mode: 'auto', enabled: true }],
    auto_reply_blocked: ['123', '54321'],
  });
  const saved = api.readGhostSettings();
  assert.strictEqual(saved.auto_reply, 'confirm');
  assert.strictEqual(saved.max_replies_minute, 1);
  assert.strictEqual(saved.reply_cooldown_ms, 300000);
  assert.strictEqual(saved.enabled, true, 'unrelated boolean settings are preserved');
  assert.strictEqual(saved.auto_reply_rules.length, 1);
  assert.deepStrictEqual(Array.from(saved.auto_reply_blocked), ['54321']);
  console.log('ghost-settings.test.js: OK');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
