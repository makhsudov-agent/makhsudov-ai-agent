'use strict';
/** Avtomatik sozlash sinovi: navbat, bog'liqlik, kirish, o'tkazib yuborish, to'xtatish va xato matnlari. Hech narsa o'rnatilmaydi. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAutopilot, createSteps, explain } = require('./setup-autopilot');
const { createDeps, loginUrl } = require('./setup-deps');
const vaultLib = require('./vault');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const idle = async (a) => { for (let i = 0; i < 400 && a.isRunning(); i++) await sleep(5); assert.ok(!a.isRunning(), 'tugamadi'); await sleep(5); };
const by = (snap, id) => snap.steps.find((s) => s.id === id);

function fake(over = {}) {
  const log = []; let winget = 0; let peak = 0;
  const inst = (id) => async () => { winget++; peak = Math.max(peak, winget); log.push('install:' + id); await sleep(8); winget--; have.add(id); return { ok: true }; };
  const have = new Set(over.have || []);
  const engine = (k) => ({ bin: async () => have.has(k), ready: async () => have.has(k + 'Login'), install: async () => { log.push('install:' + k); have.add(k); return { ok: true }; }, login: async () => { log.push('login:' + k); await sleep(5); have.add(k + 'Login'); return { ok: true }; } });
  const deps = {
    tools: { check: async (id) => ({ ok: have.has(id) }), install: (id) => inst(id)() },
    agy: engine('agy'), claude: engine('claude'),
    python: { ready: async () => have.has('pyenv'), install: async () => { log.push('install:pyenv'); have.add('pyenv'); return { ok: true }; } },
    mcp: { linked: async () => have.has('mcp'), link: async () => { log.push('link:mcp'); have.add('mcp'); return { ok: true }; } },
    obsidian: { installed: async () => have.has('obsidian'), install: (s) => inst('obsidian')(s) },
    vault: { current: async () => (have.has('vault') ? 'C:\\V\\Miya' : ''), pick: async () => { log.push('pick:vault'); return { ok: true, path: 'C:\\V\\Miya', created: true }; } },
    ...(over.deps || {}),
  };
  return { deps, log, have, peak: () => peak };
}

const tests = {
  async 'toza kompyuter: hammasi tartib bilan o\'rnatiladi'() {
    const f = fake(); let last = null; let done = 0;
    const a = createAutopilot({ steps: createSteps(f.deps), emit: (s) => { last = s; }, onFinish: async () => { done++; } });
    assert.ok(a.start({ claude: true }).ok);
    assert.ok(!a.start().ok, 'ikki marta boshlanmasligi kerak');
    await idle(a);
    assert.strictEqual(last.percent, 100); assert.ok(last.ok); assert.strictEqual(done, 1);
    assert.ok(f.log.indexOf('install:agy') < f.log.indexOf('login:agy'));
    assert.ok(f.log.indexOf('login:agy') < f.log.indexOf('login:claude'), 'bir vaqtda bitta brauzer oynasi');
    assert.ok(f.log.indexOf('install:python') < f.log.indexOf('install:pyenv'));
    assert.strictEqual(f.peak(), 1, 'winget o\'rnatishlari navbat bilan');
  },
  async 'hammasi bor: hech narsa o\'rnatilmaydi'() {
    const f = fake({ have: ['agy', 'agyLogin', 'git', 'node', 'python', 'ffmpeg', 'pyenv', 'mcp', 'obsidian', 'vault'] });
    const a = createAutopilot({ steps: createSteps(f.deps) });
    a.start({ claude: false }); await idle(a);
    assert.deepStrictEqual(f.log, []); assert.ok(a.snapshot().ok);
    assert.ok(!by(a.snapshot(), 'claude'), 'Claude tanlanmagan: ro\'yxatda ko\'rinmaydi');
  },
  async 'xato bosqich bog\'liqlarini to\'sadi, «Qayta» davom ettiradi'() {
    let fail = true; const f = fake();
    f.deps.agy.install = async () => (fail ? { ok: false, error: 'jarayon kodi 1602' } : (f.have.add('agy'), { ok: true }));
    const a = createAutopilot({ steps: createSteps(f.deps) });
    a.start(); await idle(a);
    let s = a.snapshot();
    assert.strictEqual(by(s, 'agy').status, 'fail'); assert.match(by(s, 'agy').detail, /«Ha»/);
    assert.strictEqual(by(s, 'agyLogin').status, 'blocked'); assert.strictEqual(by(s, 'git').status, 'done');
    fail = false; assert.ok(a.retry('agy').ok); await idle(a);
    s = a.snapshot(); assert.ok(s.ok); assert.strictEqual(by(s, 'agyLogin').status, 'done');
  },
  async 'kirishni keyinga qoldirish va to\'xtatish'() {
    const hang = ({ signal }) => new Promise((r) => signal.addEventListener('abort', () => r({ ok: false, error: 'x' })));
    const f = fake(); f.deps.agy.login = hang;
    const a = createAutopilot({ steps: createSteps(f.deps) });
    a.start(); await sleep(60);
    assert.strictEqual(a.snapshot().ask.id, 'agyLogin'); a.skip('agyLogin'); await idle(a);
    assert.strictEqual(by(a.snapshot(), 'agyLogin').status, 'skip'); assert.ok(a.snapshot().ok);
    a.start(); await sleep(60); a.stop(); await idle(a);
    assert.strictEqual(by(a.snapshot(), 'agyLogin').status, 'fail');
    assert.ok(a.start().ok, 'to\'xtatgandan keyin qayta boshlanadi'); await sleep(60); a.skip('agyLogin'); await idle(a);
  },
  async 'xato matnlari oddiy tilda'() {
    assert.match(explain('jarayon kodi 2316632332'), /«Ha»/); // 0x8A15010C ishorasiz
    assert.match(explain('jarayon kodi -1978334964'), /«Ha»/); // xuddi shu, ishorali
    assert.match(explain('jarayon kodi 1618. Loglar'), /boshqa dastur/);
    assert.match(explain('getaddrinfo ENOTFOUND x'), /Internet/);
    assert.match(explain('jarayon kodi 7. Ichki terminal'), /kod 7/);
  },
  async 'kirish havolasi faqat rasmiy saytlardan'() {
    assert.strictEqual(loginUrl('open https://evil.example/x then'), '');
    assert.match(loginUrl('Open:\nhttps://accounts.google.com/o/oauth2/auth?a=1\n'), /^https:\/\/accounts\.google\.com/);
  },
  async "Winget avtomatik o'rnatish qatlami to'g'ri ishlaydi"() {
    if (process.platform !== 'win32') return;
    const S = require('./setup-tools');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-winget-install-'));
    try {
      const winget = path.join('C:', 'Tools', 'winget.exe');
      const git = path.join('C:', 'Tools', 'git.exe');
      const commands = [];
      const setupTools = {
        TOOL_DEFS: S.TOOL_DEFS,
        wingetPath: () => winget,
        wingetInstallArgs: S.wingetInstallArgs,
        refreshWindowsPath: () => true,
        checkToolAsync: async () => ({ ok: true, path: git, prefix: [], version: '2.0' }),
      };
      const deps = createDeps({
        run: (o) => { commands.push(o); setImmediate(() => o.onDone('done')); return { ok: true }; },
        kill: () => {}, readEnv: () => ({}), saveEnv: () => ({ ok: true }), botLib: () => ({}),
        setupTools, vaultLib, dataDir: dir, botDir: dir, mcpEntry: { command: 'node', args: [] },
        folders: { appData: dir, documents: dir, desktop: dir, downloads: dir },
      });
      const r = await deps.tools.install('git');
      assert.ok(r.ok, JSON.stringify(r));
      assert.strictEqual(commands.length, 1);
      assert.strictEqual(commands[0].command, winget);
      assert.deepStrictEqual(commands[0].args, S.wingetInstallArgs('Git.Git'));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  async 'haqiqiy buyruqlar qatlami: kirish, papka, MCP'() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-auto-'));
    try {
      const env = {}; const cmds = []; let signed = false; let killed = '';
      const mcpFile = path.join(dir, 'mcp.json'); const entry = { command: 'C:\\A b\\agent.exe', args: ['--mcp-server'] };
      const deps = createDeps({
        run: (o) => {
          cmds.push(o);
          if (o.id === 'login:agy') { o.onSafeOutput('Open https://accounts.google.com/o/oauth2/auth?x=1\n'); setTimeout(() => { signed = true; }, 20); return { ok: true }; }
          if (o.id === 'auto:mcp') { const i = o.args.indexOf('--'); fs.writeFileSync(mcpFile, JSON.stringify({ mcpServers: { [o.args[2]]: { command: o.args[i + 1], args: o.args.slice(i + 2), disabled: false } } })); }
          setImmediate(() => o.onDone('done')); return { ok: true };
        },
        kill: (id) => { killed = id; }, readEnv: () => env, saveEnv: (u) => { Object.assign(env, u); return { ok: true }; },
        botLib: () => ({ findAgyBin: () => 'C:\\agy.exe', findClaude: () => '', checkAgyReady: async () => signed, checkClaudeReady: async () => false }),
        setupTools: require('./setup-tools'), vaultLib, dataDir: dir, botDir: dir, mcpEntry: entry, mcpFile, loginPollMs: 10, loginLimitMs: 2000,
        folders: { appData: path.join(dir, 'AppData'), documents: path.join(dir, 'Docs'), desktop: path.join(dir, 'Desk'), downloads: path.join(dir, 'Down') },
      });
      assert.ok((await deps.agy.login({})).ok); assert.strictEqual(killed, 'login:agy', 'tasdiqdan keyin jarayon yopiladi');
      assert.ok(cmds[0].redactOutput, 'kirish chiqishi logga yozilmaydi');
      assert.ok(!(await deps.mcp.linked())); assert.ok((await deps.mcp.link()).ok); assert.ok(await deps.mcp.linked());
      const v = await deps.vault.pick();
      assert.ok(v.ok && v.created && fs.existsSync(path.join(v.path, '.obsidian'))); assert.strictEqual(env.OBSIDIAN_VAULT, v.path);
      assert.strictEqual(Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'AppData', 'obsidian', 'obsidian.json'), 'utf8')).vaults)[0].path, v.path);
      assert.strictEqual(vaultLib.registerVault(path.join(dir, 'AppData'), 'X'), false, 'mavjud Obsidian ro\'yxatiga tegilmaydi');
      const again = await deps.vault.pick(); assert.ok(!again.created && again.path === v.path);
      assert.ok(!(await deps.reopen()).ok, 'kutilayotgan kirish yo\'q');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
};
(async () => {
  let bad = 0;
  for (const [name, fn] of Object.entries(tests)) { try { await fn(); console.log('✅', name); } catch (e) { bad++; console.log('❌', name, '\n', e.stack); } }
  console.log(`${Object.keys(tests).length - bad}/${Object.keys(tests).length}`); process.exit(bad ? 1 : 0);
})();
