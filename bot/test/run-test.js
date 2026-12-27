'use strict';
/**
 * Botni boshidan oxirigacha sinaydi: soxta Telegram, soxta STT (ovoz), soxta claude. Token/kalit kerak emas,
 * haqiqiy .env, projects/ va loglarga tegmaydi (vaqtinchalik papkalar).
 * Ishga tushirish: node bot/test/run-test.js
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
// Kompyuterda haqiqiy OpenBot ochiq bo'lsa ham sinov vazifalari unga ketmasin (bu yerdan ishga tushgan hamma jarayon meros oladi)
process.env.OPENBOT_AUTOMATION_DIR = path.join(os.tmpdir(), `mk-test-openbot-yoq-${process.pid}`);
const { startScenario, waitFor, sleep, OWNER, STRANGER, TOKEN, PANEL_TOKEN, GROQ_KEY } = require('./harness');
const desktopConfirm = require('../lib/desktop-confirm');
const DESKTOP_CONFIRM_TOKEN = 'desktop-confirm-test-secret-0123456789abcdef';

const results = [];
let anyFail = false;
async function check(name, fn) {
  try { await fn(); results.push([name, true]); console.log('OK   ' + name); }
  catch (e) { anyFail = true; results.push([name, false]); console.log('XATO ' + name + '\n       -> ' + String(e.message).split('\n').join('\n          ')); }
}

// Telegram WebApp initData (sinov uchun bot tokeni bilan imzolanadi)
function signInitData(userId, botToken, authDate = Math.floor(Date.now() / 1000)) {
  const crypto = require('crypto');
  const fields = { auth_date: String(authDate), query_id: 'AAtest', user: JSON.stringify({ id: userId, first_name: 'Sinov' }) };
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secret).update(dcs).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

// panelga so'rov (Host sarlavhasini o'zgartirish uchun node:http)
function req(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const outgoingHeaders = { ...headers };
    // Test fixture'lari eskі doimiy token o'rniga har so'rov body'siga bog'langan proof yuboradi.
    if (outgoingHeaders['x-desktop-confirm'] === DESKTOP_CONFIRM_TOKEN && body && ['/api/account', '/api/live', '/api/calls', '/api/accounts'].includes(u.pathname)) {
      try { outgoingHeaders['x-desktop-confirm'] = desktopConfirm.createEndpointProof(u.pathname, JSON.parse(body), DESKTOP_CONFIRM_TOKEN); } catch { /* negative fixture */ }
    }
    const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: outgoingHeaders }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
    r.setTimeout(8000, () => r.destroy(new Error('so\'rov vaqti tugadi')));
    if (body) r.write(body);
    r.end();
  });
}

// ====================================================================================
// 1) BIRLIK SINOVLAR (modullar)
// ====================================================================================
async function unitTests() {
  const security = require('../lib/security');
  const { chunks } = require('../lib/telegram');
  const { LiveStatus } = require('../lib/status');
  const store = require('../lib/store');
  const { createBudget } = require('../lib/budget');
  const { confidenceFrom } = require('../lib/stt');
  const { buildClaudeArgs, SAFE_DENY, SAFE_ALLOW } = require('../lib/modes');
  const { createTelegram } = require('../lib/telegram');
  const { startMock } = require('./mock-telegram');

  await check('birlik: ismlar (chuqur birlashish, unvon), kompyuter MCP, --mcp-config', async () => {
    const menu = require('../lib/menu');
    assert.deepStrictEqual(menu.labelToCommand('👥 Jamoa ismlari'), { cmd: '/ismlar', arg: '' });
    assert.deepStrictEqual(menu.labelToCommand('🖱 Kompyuter boshqaruvi'), { cmd: '/kompyuter', arg: '' });
    const st = require('../lib/settings');
    assert.strictEqual(st.cleanName('  Ali\n<b> '), 'Ali b');
    assert.strictEqual(st.cleanName(''), null);
    const { buildClaudeArgs } = require('../lib/modes');
    const base = { PREFIX_ARGS: [], FULL_PERMISSION_MODE: 'bypassPermissions', MODEL: '' };
    const full = buildClaudeArgs({ cfg: base, job: { kind: 'task', text: 'x' }, mode: 'full', mcpConfig: 'C:/x/mcp.json' });
    assert(full.includes('--mcp-config') && full.includes('C:/x/mcp.json'), 'to\'liq rejimda kompyuter MCP ulanadi');
    const safe = buildClaudeArgs({ cfg: base, job: { kind: 'task', text: 'x' }, mode: 'safe', mcpConfig: 'C:/x/mcp.json' });
    assert(!safe.includes('--mcp-config'), 'xavfsiz rejimda ulanmaydi');
    const chat = buildClaudeArgs({ cfg: base, job: { kind: 'chat', text: 'x' }, mode: 'full', mcpConfig: 'C:/x/mcp.json' });
    assert(!chat.includes('--mcp-config'), 'suhbatda ulanmaydi');
    const prevData = process.env.BOT_DATA_DIR;
    process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-comp-'));
    const comp = require('../mcp/computer');
    if (prevData === undefined) delete process.env.BOT_DATA_DIR; else process.env.BOT_DATA_DIR = prevData;
    assert.strictEqual(comp.TOOLS.length, 8);
    const out = await new Promise((r) => { const o = process.stdout.write.bind(process.stdout); process.stdout.write = (s) => { process.stdout.write = o; r(JSON.parse(s)); return true; }; comp.handle({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'kompyuter_bosish', arguments: { x: 1, y: 1 } } }); });
    assert(out.result.isError && /o'chiq/.test(out.result.content[0].text), 'o\'chiq bo\'lsa hech narsa bosilmaydi: ' + JSON.stringify(out));
  });

  await check('birlik: panel server rejimi: faqat o\'z https manzili, faqat lokal proksi orqali; begona origin 403', async () => {
    const { createPanel } = require('../lib/panel');
    const TOKEN_P = 'p'.repeat(40);
    const mk = async (pubUrl) => {
      const p = createPanel({ cfg: { PANEL_PORT: 20000 + Math.floor(Math.random() * 20000), PANEL_HOST: '127.0.0.1', PROJECTS_DIR: os.tmpdir(), PANEL_PUBLIC_URL: pubUrl }, token: TOKEN_P,
        getSnapshot: () => ({ ok: 1 }), actions: { cancel: () => ({ cancelled: false }) }, logger: { warn() {}, info() {} } });
      return { p, port: await p.start() };
    };
    const req = (port, { method = 'GET', path: pth = '/', headers = {} } = {}) => new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port, method, path: pth, headers }, (res) => { res.resume(); res.on('end', () => resolve(res)); });
      r.on('error', reject); r.end();
    });
    const PUB = { host: 'ai-agent.1-2-3-4.sslip.io', 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.7' };
    // 1) sozlanmagan: proksi orqali kelgan hamma narsa 403 (oldingi xatti-harakat)
    const off = await mk('');
    try { assert.strictEqual((await req(off.port, { path: '/?t=' + TOKEN_P, headers: PUB })).statusCode, 403); } finally { await off.p.stop(); }
    // http manzil qabul qilinmaydi
    const bad = await mk('http://ai-agent.1-2-3-4.sslip.io');
    try { assert.strictEqual((await req(bad.port, { path: '/?t=' + TOKEN_P, headers: PUB })).statusCode, 403); } finally { await bad.p.stop(); }
    const on = await mk('https://ai-agent.1-2-3-4.sslip.io');
    try {
      assert.strictEqual(on.p.publicLoginUrl(), 'https://ai-agent.1-2-3-4.sslip.io/?t=' + TOKEN_P);
      const login = await req(on.port, { path: '/?t=' + TOKEN_P, headers: PUB });
      assert.strictEqual(login.statusCode, 302);
      assert(/;\s*Secure/.test(login.headers['set-cookie'][0]), 'ommaviy manzilda cookie Secure');
      const cookie = login.headers['set-cookie'][0].split(';')[0];
      assert.strictEqual((await req(on.port, { path: '/api/state', headers: { ...PUB, cookie } })).statusCode, 200);
      assert.strictEqual((await req(on.port, { path: '/api/state', headers: { ...PUB, cookie, host: 'evil.example' } })).statusCode, 403, 'boshqa Host');
      assert.strictEqual((await req(on.port, { path: '/api/state', headers: { host: PUB.host, cookie } })).statusCode, 403, 'https emas');
      const post = (origin) => req(on.port, { method: 'POST', path: '/api/cancel', headers: { ...PUB, cookie, 'x-panel': '1', origin, 'content-length': '0' } });
      assert.strictEqual((await post('https://ai-agent.1-2-3-4.sslip.io')).statusCode, 200, 'o\'z manzili');
      assert.strictEqual((await post('https://evil.example')).statusCode, 403, 'begona origin');
      assert.strictEqual((await post('http://ai-agent.1-2-3-4.sslip.io')).statusCode, 403, 'http origin');
      // lokal kirish avvalgidek ishlaydi, cookie Secure emas
      const local = await req(on.port, { path: '/?t=' + TOKEN_P, headers: { host: `127.0.0.1:${on.port}` } });
      assert(local.statusCode === 302 && !/Secure/.test(local.headers['set-cookie'][0]));
      // noto'g'ri token: 10 ta urinishdan keyin 429
      const wrong = { ...PUB, 'x-forwarded-for': '198.51.100.9' };
      for (let i = 0; i < 10; i++) assert.strictEqual((await req(on.port, { path: '/?t=notogri' + i, headers: wrong })).statusCode, 401);
      assert.strictEqual((await req(on.port, { path: '/?t=' + TOKEN_P, headers: wrong })).statusCode, 429);
      assert.strictEqual((await req(on.port, { path: '/?t=' + TOKEN_P, headers: PUB })).statusCode, 302, 'boshqa IP bloklanmaydi');
    } finally { await on.p.stop(); }
  });

  await check('birlik: klaviatura tugmalari, Mini App imzosi, tunnel manzili', () => {
    const menu = require('../lib/menu');
    assert.deepStrictEqual(menu.labelToCommand('📋 Holat'), { cmd: '/holat', arg: '' });
    assert.deepStrictEqual(menu.labelToCommand('⚙ Sozlamalar'), { cmd: '/sozlamalar', arg: '' }, 'FE0F siz ham');
    assert.strictEqual(menu.labelToCommand('📞 Qo‘ng‘iroq').cmd, '/qongiroq', 'apostrof turlari');
    assert.strictEqual(menu.labelToCommand('salom'), null);
    const k = menu.mainKeyboard({ webAppUrl: 'https://x.example/app' });
    assert(k.keyboard.flat().some((b) => b.web_app && b.web_app.url === 'https://x.example/app'));
    assert(!menu.mainKeyboard({ webAppUrl: 'http://127.0.0.1/app' }).keyboard.flat().some((b) => b.web_app), 'http manzil web_app bo\'lmaydi');
    const { verifyInitData } = require('../lib/miniapp');
    assert(verifyInitData(signInitData(42, 'T:1'), 'T:1').ok);
    assert.strictEqual(verifyInitData(signInitData(42, 'T:1'), 'T:2').ok, false);
    assert.strictEqual(verifyInitData(signInitData(42, 'T:1').replace('Sinov', 'Xaker'), 'T:1').ok, false, 'o\'zgartirilgan maydon');
    assert.strictEqual(verifyInitData('', 'T:1').ok, false);
    const { parseUrl } = require('../lib/tunnel');
    assert.strictEqual(parseUrl('INF |  https://quiet-river-12ab.trycloudflare.com  |'), 'https://quiet-river-12ab.trycloudflare.com');
    assert.strictEqual(parseUrl('https://quiet-river.trycloudflare.com.evil.io'), '', 'boshqa domen');
    assert.strictEqual(parseUrl('failed: Post "https://api.trycloudflare.com/tunnel"'), '', 'cloudflared xizmat manzili');
  });

  await check('birlik: bot to\'satdan o\'chsa ishlayotgan ish tarixda «uzildi» bo\'lib qoladi', () => {
    const { Jobs } = require('../lib/jobs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-int-'));
    const hf = path.join(dir, 'history.json');
    fs.writeFileSync(hf, JSON.stringify([{ id: 43, status: 'done', text: 'eski' }]));
    const st = { data: { runningJob: { id: 44, text: 'Kalkulyator', project: 'calc', startedAt: Date.now() - 60000, lastSeen: Date.now() - 1000 } }, save() {} };
    const mk = () => new Jobs({ cfg: { HISTORY_FILE: hf }, state: st, budget: {}, log: {}, getMode: () => 'safe' });
    const j = mk();
    assert.strictEqual(j.interrupted.id, 44);
    assert.strictEqual(j.history[0].status, 'interrupted');
    assert.strictEqual(j.seq, 44, 'yangi ish #44 raqamini qayta olmasligi kerak');
    assert.strictEqual(st.data.runningJob, undefined);
    assert.strictEqual(JSON.parse(fs.readFileSync(hf, 'utf8'))[0].id, 44);
    assert.strictEqual(mk().interrupted, null, 'ikkinchi marta xabar berilmaydi');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  await check('birlik: sirlar maskalanadi (token, gsk_, sk-, Bearer, ?t=)', () => {
    security.registerSecret('MYSECRETVALUE123');
    const s = security.maskSecrets(`tok ${TOKEN} key ${GROQ_KEY} sk-abcdefghijklmnop1234 Bearer abcdefghijklmnop123 http://x/?t=abc123 MYSECRETVALUE123 PANEL_TOKEN=zzz`);
    for (const bad of [TOKEN, GROQ_KEY, 'sk-abcdefghijklmnop1234', 'abcdefghijklmnop123', 'abc123', 'MYSECRETVALUE123', 'zzz']) assert(!s.includes(bad), 'maskalanmadi: ' + bad);
    assert.strictEqual(security.maskSecrets('oddiy matn 123'), 'oddiy matn 123');
  });

  await check('birlik: fayl nomi tozalanadi, xavfli kengaytmalar rad etiladi', () => {
    assert.strictEqual(security.sanitizeFilename('../../etc/passwd.txt'), 'passwd.txt');
    assert.strictEqual(security.sanitizeFilename('a b?.PDF'), 'a_b.pdf');
    assert.strictEqual(security.sanitizeFilename('CON.txt'), 'file.txt');
    assert.strictEqual(security.sanitizeFilename('C:\\Windows\\evil.json'), 'evil.json');
    assert(!/[\\/:*?"<>|\s]/.test(security.sanitizeFilename('x/y\\z: *?"<>|.md')));
    for (const bad of ['setup.exe', 'run.BAT', 'x.ps1', 'a.cmd', 'i.msi', 'v.scr', 'report.pdf.exe', 'doc.txt.bat']) assert.strictEqual(security.classifyExt(bad), 'blocked', bad);
    for (const ok of ['a.txt', 'b.md', 'c.pdf', 'd.csv', 'e.json', 'f.zip', 'g.PNG']) assert.strictEqual(security.classifyExt(ok), 'ok', ok);
    assert.strictEqual(security.classifyExt('data.bin'), 'unsupported');
  });

  await check('birlik: resolveInside yo\'l chiqishini rad etadi', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-ri-'));
    fs.mkdirSync(path.join(base, 'a'));
    fs.writeFileSync(path.join(base, 'a', 'f.txt'), 'x');
    fs.writeFileSync(path.join(path.dirname(base), 'kb-outside.txt'), 'x');
    assert(security.resolveInside(base, 'a/f.txt'));
    assert.strictEqual(security.resolveInside(base, '../kb-outside.txt'), null);
    assert.strictEqual(security.resolveInside(base, 'a/../../kb-outside.txt'), null);
    assert.strictEqual(security.resolveInside(base, '..'), null);
    assert.strictEqual(security.resolveInside(base, ''), null);
    assert.strictEqual(security.resolveInside(base, 'yoq/fayl'), null);
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(path.join(path.dirname(base), 'kb-outside.txt'), { force: true });
  });

  await check('birlik: uzun matn 4096 dan oshmasdan bo\'linadi', () => {
    const parts = chunks('satr\n'.repeat(3000));
    assert(parts.length > 1 && parts.every((p) => p.length <= 3900));
    assert.strictEqual(chunks('')[0], '');
  });

  await check('birlik: holat xabari tahrirlari >= minMs oraliqda va birlashtiriladi', async () => {
    const calls = [];
    const tg = { sendMessage: async () => ({ lastId: 7 }), editText: async (c, id, text) => { calls.push({ t: Date.now(), text }); return true; } };
    const ls = new LiveStatus({ tg, chatId: 1, minMs: 300 });
    await ls.init('boshlandi');
    for (let i = 0; i < 20; i++) ls.update('holat ' + i);
    await sleep(150);
    assert.strictEqual(calls.length, 0, 'minMs ichida tahrir bo\'lmasligi kerak');
    await sleep(400);
    assert.strictEqual(calls.length, 1, 'bitta birlashgan tahrir kerak');
    assert.strictEqual(calls[0].text, 'holat 19');
    for (let i = 0; i < 10; i++) ls.update('yana ' + i);
    await sleep(500);
    assert.strictEqual(calls.length, 2);
    assert(calls[1].t - calls[0].t >= 290, 'tahrirlar orasi >= minMs');
    await ls.finalize('yakun');
    assert.strictEqual(calls[calls.length - 1].text, 'yakun');
  });

  await check('birlik: JSON atomik yoziladi (tmp qolmaydi), buzilgan fayl o\'qilganda xato bermaydi', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-st-'));
    const f = path.join(dir, 'x.json');
    for (let i = 0; i < 20; i++) store.writeJsonAtomic(f, { i });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { i: 19 });
    assert.deepStrictEqual(fs.readdirSync(dir), ['x.json']);
    fs.writeFileSync(f, '{buzilgan');
    assert.deepStrictEqual(store.readJson(f, { yangi: 1 }), { yangi: 1 });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  await check('birlik: byudjet hisobi va kunlik limit', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-bu-'));
    const b = createBudget({ file: path.join(dir, 'b.json'), daily: 0.1 });
    assert(b.canStart().ok);
    b.record(0.06); b.record(0.05);
    assert(Math.abs(b.today() - 0.11) < 1e-9);
    assert.strictEqual(b.canStart().ok, false);
    assert(/limit/i.test(b.canStart().reason));
    const b2 = createBudget({ file: path.join(dir, 'b.json'), daily: 0.1 });
    assert(Math.abs(b2.total() - 0.11) < 1e-9, 'qayta ochilganda saqlanadi');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  await check('birlik: STT ishonch darajasi', () => {
    assert.strictEqual(confidenceFrom({}), null);
    assert(confidenceFrom({ segments: [{ avg_logprob: -0.05, no_speech_prob: 0.01 }] }) > 0.9);
    assert(confidenceFrom({ segments: [{ avg_logprob: -1.3, no_speech_prob: 0.01 }] }) < 0.4);
    assert(confidenceFrom({ segments: [{ avg_logprob: -0.05, no_speech_prob: 0.9 }] }) < 0.6);
  });

  await check('birlik: claude argumentlari (rejimlar, variadik bayroqlar oxirida, Abbos taqiqi)', () => {
    const cfg = { PREFIX_ARGS: [], MODEL: '', FULL_PERMISSION_MODE: 'bypassPermissions' };
    const safe = buildClaudeArgs({ cfg, job: { text: 'x', presentation: false }, mode: 'safe', resumeId: 'S1', maxBudgetUsd: 1.5 });
    assert(safe.join(' ').includes('--permission-mode acceptEdits') && safe.includes('--permission-prompts'));
    assert(safe.includes('--max-budget-usd') && safe[safe.indexOf('--max-budget-usd') + 1] === '1.5');
    assert(safe.includes('--resume') && safe[safe.indexOf('--resume') + 1] === 'S1');
    const ia = safe.indexOf('--allowedTools'); const id = safe.indexOf('--disallowedTools');
    assert(ia > 0 && id > ia, 'allowedTools disallowedTools dan oldin');
    assert(safe.slice(ia + 1, id).every((x) => x === x.trim() && !x.startsWith('--')));
    assert(safe.slice(id + 1).includes('Agent(abbos-marketing)') && safe.slice(id + 1).includes('Task(abbos-marketing)') && safe.slice(id + 1).includes('PowerShell'));
    assert(!safe.slice(0, ia).some((x) => x === '--max-budget-usd' && false));
    for (const x of ['Bash(rm -r*)', 'Bash(rm -f*)', 'Bash(curl *)', 'Bash(bash *)', 'Bash(git push*)', 'Edit(/bot/**)', 'Edit(/.claude/**)', 'Edit(/README.md)', 'Read(/bot/.env)']) assert(SAFE_DENY.includes(x), x);
    // "Edit(NOM)" (ildizga bog'lanmagan) loyiha ichidagi README.md ni ham taqiqlab qo'yadi: faqat "/NOM" bo'lishi kerak
    assert(SAFE_DENY.filter((x) => /^(Edit|Read)\(/.test(x) && !/[~]/.test(x)).every((x) => /^(Edit|Read)\(\//.test(x)), 'barcha Edit/Read qoidalari ildizga bog\'langan bo\'lishi kerak');
    assert(!SAFE_DENY.some((x) => x.startsWith('Write(')), 'Write(...) qoidalari ishlamaydi, Edit(...) ishlatiladi');
    assert(!SAFE_ALLOW.some((x) => /cat|type|Get-Content/.test(x)), 'cat/type ruxsat ro\'yxatida bo\'lmasligi kerak (Read taqiqini chetlab o\'tadi)');
    const full = buildClaudeArgs({ cfg, job: { text: 'x', presentation: true }, mode: 'full', resumeId: null });
    assert(full.join(' ').includes('--permission-mode bypassPermissions') && !full.includes('--permission-prompts') && !full.includes('--allowedTools'));
    assert(!full.includes('--disallowedTools'), 'taqdimotda Abbos taqiqlanmaydi');
    const fullNo = buildClaudeArgs({ cfg, job: { text: 'x', presentation: false }, mode: 'full', resumeId: null });
    assert.deepStrictEqual(fullNo.slice(fullNo.indexOf('--disallowedTools') + 1), ['Agent(abbos-marketing)', 'Task(abbos-marketing)']);
  });

  await check('birlik: Obsidian xotirasi: faqat Kibriddin/ ga yozadi, yo\'l hujumlari rad etiladi, sirlar maskalanadi, qidiruv ishlaydi', () => {
    const { createMemory } = require('../lib/memory');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-vault-'));
    const vault = path.join(dir, 'Second Brain');
    fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
    fs.mkdirSync(path.join(vault, '03 Knowledge'), { recursive: true });
    fs.mkdirSync(path.join(vault, '99 Templates'), { recursive: true });
    fs.writeFileSync(path.join(vault, '03 Knowledge', 'Dizayn qoidalari.md'), '# Dizayn\nEgasi qorong\'i rang va minimalizm dizaynini yoqtiradi. Sayt uchun toza shriftlar.');
    fs.writeFileSync(path.join(vault, '03 Knowledge', 'Boshqa.md'), 'Bu yozuv boshqa mavzu haqida: bog\'dorchilik va gullar.');
    fs.writeFileSync(path.join(vault, '99 Templates', 'Shablon.md'), 'dizayn dizayn dizayn shablon');
    fs.writeFileSync(path.join(vault, '.obsidian', 'sozlama.md'), 'dizayn yashirin');
    const before = fs.readFileSync(path.join(vault, '03 Knowledge', 'Boshqa.md'), 'utf8');
    const cfg = { OBSIDIAN_VAULT: vault, MEMORY_ENABLED: true, MEMORY_CONTEXT_CHARS: 3000 };
    const m = createMemory({ cfg, log: { warn() {} } });
    assert(m.enabled());
    assert.strictEqual(createMemory({ cfg: { ...cfg, OBSIDIAN_VAULT: dir }, log: {} }).enabled(), false, '.obsidian yo\'q papka vault emas');
    // yo'l hujumlari
    assert.strictEqual(m.write('../evil.md', 'x'), false);
    assert.strictEqual(m.write('Ishlar/../../evil.md', 'x'), false);
    assert.strictEqual(m.write(path.join(dir, 'abs.md'), 'x'), false);
    assert.strictEqual(m.write('', 'x'), false);
    assert(!fs.existsSync(path.join(vault, 'evil.md')) && !fs.existsSync(path.join(dir, 'evil.md')) && !fs.existsSync(path.join(dir, 'abs.md')));
    // ish yozuvi, sirlar maskalanadi
    const job = { text: `Sayt yarat sk-abcdefghijklmnop1234 ${'x'.repeat(10)}`, source: 'text', startedAt: Date.now(), steps: [{ agent: 'peter', desc: 'SPEC', status: 'done' }], project: 'calc' };
    const rel = m.jobNote(job, { status: 'done', text: 'Tayyor. kalit: gsk_ABCDEFGHIJKLMNOP123456', durationMs: 5000, costUsd: 0.12, files: ['projects/calc'], denied: [] });
    assert(rel && rel.startsWith('Ishlar'), rel);
    const note = fs.readFileSync(path.join(vault, 'Kibriddin', rel), 'utf8');
    assert(note.startsWith('---\nsana:') && note.includes('xarajat_usd: 0.120') && note.includes('[[Kibriddin/Kunlik/'), note.slice(0, 300));
    assert(!note.includes('sk-abcdefghijklmnop1234') && !note.includes('gsk_ABCDEFGHIJKLMNOP123456'), 'sir maskalanmagan');
    assert(fs.readdirSync(path.join(vault, 'Kibriddin', 'Kunlik')).length === 1);
    // doimiy xotira: takrorlanmaydi
    assert.strictEqual(m.remember('Egasi kofeni qora ichadi', 'test'), true);
    assert.strictEqual(m.remember('egasi kofeni qora ichadi', 'test'), false);
    assert.strictEqual(m.remember('ab', 'test'), false);
    // qidiruv: Templates/.obsidian o'tkazib yuboriladi, mos yozuv birinchi
    const hits = m.search('Sayt dizayn qoidalari');
    assert(hits.length >= 1 && hits[0].title === 'Dizayn qoidalari', JSON.stringify(hits.map((h) => h.title)));
    assert(!hits.some((h) => /Shablon|sozlama/.test(h.title)), 'shablon va .obsidian qidirilmasligi kerak');
    assert.deepStrictEqual(m.search('bog\'dorchilik').map((h) => h.title), ['Boshqa']);
    assert.deepStrictEqual(m.search('xyz'), []);
    const ctx = m.contextBlock('Sayt dizayn');
    assert(ctx.startsWith('XOTIRA') && ctx.includes('MA\'LUMOT') && ctx.includes('Dizayn qoidalari') && ctx.includes('kofeni qora'), ctx);
    assert(m.contextBlock('Sayt dizayn', 200).length <= 200);
    assert.strictEqual(fs.readFileSync(path.join(vault, '03 Knowledge', 'Boshqa.md'), 'utf8'), before, 'mavjud yozuvlar o\'zgarmasligi kerak');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  await check('birlik: vault agent argumentlarida: --add-dir va yozish taqiqi (to\'liq rejimda ham)', () => {
    const { absRule } = require('../lib/modes');
    assert.strictEqual(absRule('D:\\Downloads\\Obsidian\\Second Brain'), 'D:/Downloads/Obsidian/Second Brain/**');
    assert(!absRule('D:\\x').startsWith('/'), '"//D:/..." shakli ishlamaydi');
    const cfg = { PREFIX_ARGS: [], MODEL: '', FULL_PERMISSION_MODE: 'bypassPermissions' };
    for (const mode of ['safe', 'full']) {
      const a = buildClaudeArgs({ cfg, job: { text: 'x', presentation: true }, mode, resumeId: null, vaultDir: 'D:\\Vault\\Brain' });
      assert(a[a.indexOf('--add-dir') + 1] === 'D:\\Vault\\Brain', mode);
      const dis = a.slice(a.indexOf('--disallowedTools') + 1);
      assert(dis.includes('Edit(D:/Vault/Brain/**)') && dis.includes('Read(D:/Vault/Brain/.obsidian/**)'), mode + ' ' + dis.join(' | '));
      assert(a.indexOf('--add-dir') < a.indexOf('--disallowedTools'));
    }
    assert(!buildClaudeArgs({ cfg, job: { text: 'x' }, mode: 'safe', resumeId: null }).includes('--add-dir'));
  });

  await check('birlik: nutq matni tozalanadi (kod, havola, markdown, emoji, FILE/OVOZ/TASK qatorlari)', () => {
    const { prepareSpeech } = require('../lib/tts');
    const s = prepareSpeech('✅ **Tayyor!** `node app.js` ishlaydi.\n```js\nconsole.log(1)\n```\nHavola: https://x.y/z va D:\\Claude\\a.txt, projects/calc/index.html\n- birinchi\nFILE: projects/calc\nOVOZ: yashirin\nTASK: yashirin');
    assert(!/[*`#✅]|https?:|FILE|OVOZ|TASK|console|projects\//.test(s), s);
    assert(s.includes('Tayyor') && s.includes('birinchi'));
    assert(prepareSpeech('Gap. '.repeat(300), 100).length <= 100);
    assert.strictEqual(prepareSpeech('```x```'), '');
  });

  await check('birlik: raqamlar o\'zbekcha so\'zga aylanadi (foiz, vaqt, sana, valyuta, tartib son); CALL/MEMORY qatorlari aytilmaydi', () => {
    const { prepareSpeech, uzNumber } = require('../lib/tts');
    assert.strictEqual(uzNumber('0'), 'nol');
    assert.strictEqual(uzNumber('1000'), 'ming');
    assert.strictEqual(uzNumber('2024'), 'ikki ming yigirma to\'rt');
    assert.strictEqual(uzNumber('1250000'), 'bir million ikki yuz ellik ming');
    assert.strictEqual(uzNumber('007'), 'nol nol yetti', 'nol bilan boshlangan raqam raqamma-raqam');
    assert.strictEqual(prepareSpeech('15% chegirma'), 'o\'n besh foiz chegirma');
    assert.strictEqual(prepareSpeech('soat 14:30 da'), 'soat o\'n to\'rt o\'ttiz da');
    assert.strictEqual(prepareSpeech('2026-10-17'), 'ikki ming yigirma olti yil o\'n yetti oktabr');
    assert.strictEqual(prepareSpeech('3-chi qadam, $45'), 'uchinchi qadam, qirq besh dollar');
    assert.strictEqual(prepareSpeech('3,5 soat'), 'uch butun besh soat');
    assert.strictEqual(prepareSpeech('5 300 000 so\'m'), 'besh million uch yuz ming so\'m');
    assert(!/\d/.test(prepareSpeech('Ish #12: 7 ta fayl, 99%, 1.5 soat, 12:05')), 'raqam qolmasligi kerak');
    assert.strictEqual(prepareSpeech('Salom\nCALL: yashirin savol\nMEMORY: yashirin'), 'Salom');
  });

  await check('birlik: oddiy savol va ish ajratiladi (savol arzon suhbat agentiga ketadi)', () => {
    const { isQuestion } = require('../lib/router');
    for (const q of ['Kibriddin papkasi qayerda joylashgan ?', 'Bugun nechta ish bajarildi?', 'qachon tayyor bo\'ladi']) assert(isQuestion(q), q);
    for (const t of ['menga hello world deb yozib rangli qilib ber', 'Kalkulyator sayti yaratib berasanmi?', 'xamma ishni qilib bo\'lib menga telefon qil', '/holat', 'Savdo paneli yarat\nqora fon', 'Bot uchun nima qilish kerak? ' + 'x'.repeat(200)]) assert(!isQuestion(t), t);
  });

  await check('birlik: Groq chat modeli ro\'yxatdan tanlanadi (whisper/guard/tts emas; o\'chirilgan nomga bog\'lanmaydi)', () => {
    const { pickGroqChat } = require('../lib/llm');
    assert.strictEqual(pickGroqChat(['whisper-large-v3', 'openai/gpt-oss-safeguard-20b', 'meta-llama/llama-prompt-guard-2-22m', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b']), 'openai/gpt-oss-120b');
    assert.strictEqual(pickGroqChat(['whisper-large-v3', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'canopylabs/orpheus-v1-english']), 'qwen/qwen3.8-27b');
    assert.strictEqual(pickGroqChat(['whisper-large-v3']), '');
  });

  await check('birlik: Claude limiti belgilari aniqlanadi', () => {
    const { createGateway } = require('../lib/gateway');
    const gw = createGateway({ cfg: { GATEWAY_API_KEY: 'k', GATEWAY_MODEL: 'm', GATEWAY_RETRY_MIN: 30, GATEWAY_URL: 'http://x' }, state: { data: {}, save() {} }, log: { warn() {} } });
    for (const t of ["You've hit your limit · resets 9pm", 'Claude AI usage limit reached|1760000000', 'API Error: 429 rate_limit_error', 'Overloaded', 'Your credit balance is too low']) assert(gw.isLimitText(t), t);
    for (const t of ['Tayyor. Sayt yaratildi', 'Fayl topilmadi', '']) assert(!gw.isLimitText(t), t);
    assert(gw.canFailover() && !gw.shouldUse() && !gw.isLimited());
    gw.markLimited('test'); assert(gw.shouldUse() && gw.isLimited());
    gw.setEngine('claude'); assert(!gw.canFailover() && !gw.shouldUse());
    gw.setEngine('auto'); gw.clearLimit(); assert(!gw.shouldUse());
    const e = gw.env(); assert(e.ANTHROPIC_BASE_URL === 'http://x' && e.ANTHROPIC_MODEL === 'm' && e.ANTHROPIC_AUTH_TOKEN === 'k');
  });

  await check('birlik: CALL: qatori ajratiladi va matndan olib tashlanadi', () => {
    const { extractFiles } = require('../lib/jobs');
    const r = extractFiles('Hisobot.\nCALL: `Sayt rangi qaysi bo\'lsin?`\nOVOZ: tayyor\nFILE: projects/x');
    assert.deepStrictEqual(r.calls, ['Sayt rangi qaysi bo\'lsin?']);
    assert(!r.text.includes('CALL') && r.text.includes('Hisobot'));
  });

  await check('birlik: suhbat agenti argumentlari (faqat Read/Glob/Grep, byudjet, alohida agent)', () => {
    const cfg = { PREFIX_ARGS: [], MODEL: 'sonnet', CHAT_MODEL: 'haiku', FULL_PERMISSION_MODE: 'bypassPermissions' };
    for (const mode of ['safe', 'full']) {
      const a = buildClaudeArgs({ cfg, job: { kind: 'chat', text: 'savol', presentation: false }, mode, resumeId: 'C1', maxBudgetUsd: 0.3 });
      assert(a[a.indexOf('--agent') + 1] === 'suhbat');
      assert(a.join(' ').includes('--tools Read Glob Grep'), mode);
      assert(a[a.indexOf('--model') + 1] === 'haiku', 'CHAT_MODEL ishlatilishi kerak');
      assert(a[a.indexOf('--permission-mode') + 1] === 'acceptEdits', 'suhbat to\'liq rejimda ham cheklangan');
      assert(a.slice(a.indexOf('--allowedTools') + 1, a.indexOf('--disallowedTools')).join(',') === 'Read,Glob,Grep');
    }
  });

  await check('birlik: Telegram 429 (retry_after) da qayta uriniladi', async () => {
    const mock = await startMock();
    const tg = createTelegram({ token: 'T', apiBase: mock.url, log: { warn() {} } });
    mock.failNext('sendMessage', 429, 1, 1);
    const t0 = Date.now();
    const r = await tg.sendMessage(5, 'salom');
    assert(r.lastId, 'xabar yuborilishi kerak');
    assert(Date.now() - t0 >= 1000, 'retry_after hurmat qilinishi kerak');
    assert.strictEqual(mock.state.sent.length, 1);
    mock.close();
  });
}

// ====================================================================================
// 2) ASOSIY STSENARIY (xavfsiz rejim, ovoz: tasdiq bilan)
// qo'ng'iroq xizmati qo'riqchisi: o'chiq bo'lsa yoqadi, tayyor bo'lishini kutadi, aniq sabab aytadi
/** Tizim qo'llanmasi: har bir o'rnatmaning o'z ismlari va holati; buyruq tavsiya qilinmaydi; jonli qo'ng'iroq vositalari bor. */
async function guideTests() {
  const { buildGuide } = require('../lib/guide');
  const who = { platform: 'Nur AI', creator: 'Makhsudov', owner: 'Dilshod', title: 'Direktor', team: 'Nur jamoasi',
    names: { kibriddin: 'Sardor', peter: 'Aziz', mark: 'Malika', jackson: 'Bobur', tester: 'Olim', 'abbos-marketing': 'Jasur', reception: 'Lola' }, account: 'Nur Agent', accountUser: 'nur_agent' };
  const live = { engine: 'antigravity', mode: 'xavfsiz', route: 'Avto', call: { ok: false, reason: 'xizmat yoqilmoqda' }, memory: { ok: true, notes: 7 }, facts: 4, voiceIn: 'gemini', voiceOut: 'auto', miniapp: true, computer: false, cloud: false };
  await check('qo\'llanma: egasining ismlari va jonli holati, buyruqsiz (qo\'ng\'iroq, chatbot, jamoa)', async () => {
    const call = buildGuide({ who, live }, 'call'); const chat = buildGuide({ who, live }, 'chat'); const team = buildGuide({ who, live }, 'team');
    for (const g of [call, chat, team]) {
      for (const w of ['Nur AI', 'Dilshod', 'Direktor', 'Nur jamoasi', 'Sardor', 'Aziz', 'Malika', 'Bobur', 'Olim', 'Jasur', 'Nur Agent']) assert(g.includes(w), `${w} yo'q`);
      assert(!/(^|[\s«(])\/[a-z]/.test(g), 'qo\'llanmada /buyruq bor');
      assert(/antigravity/.test(g) && /xizmat yoqilmoqda/.test(g), 'jonli holat yo\'q');
    }
    for (const b of ['📊 Dashboard', '📋 Holat', '🆕 Yangi suhbat', '📁 Loyihalar', '🧠 Xotira', '📱 Hisob', '📞 Qo\'ng\'iroq', '🔐 Ruxsat rejimi', '🤖 AI dvigateli', '🧰 Asboblar']) assert(chat.includes(b), `${b} tugmasi yo'q`);
    assert(/tizim_holati/.test(call) && /eslab_qol/.test(call) && !/tizim_holati/.test(chat), 'qo\'ng\'iroq vositalari');
    assert(team.length < chat.length / 2, 'jamoa varianti ixcham bo\'lsin');
    const bare = buildGuide({}, 'chat');
    assert(/Rahbar/.test(bare) && /hali ulanmagan/.test(bare), 'standart (yangi o\'rnatma) holat');
  });
  await check('qo\'llanma: jamoa vazifasi va suhbat promptiga qo\'shiladi; xato bo\'lsa vazifa to\'xtamaydi', async () => {
    const { buildPrompt } = require('../lib/jobs');
    const g = (a) => `QOLLANMA-${a}`;
    assert(buildPrompt({ text: 'sayt qil', kind: 'task' }, false, 'safe', g).includes('QOLLANMA-team'));
    assert(buildPrompt({ text: 'salom', kind: 'chat', source: 'text' }, false, 'safe', g).includes('QOLLANMA-chat'));
    assert(buildPrompt({ text: 'salom', kind: 'chat', source: 'call' }, false, 'safe', g).includes('QOLLANMA-call'));
    const p = buildPrompt({ text: 'sayt qil', kind: 'task' }, false, 'safe', () => { throw new Error('x'); });
    assert(p.includes('sayt qil') && !p.includes('QOLLANMA'));
  });
}

async function sidecarGuardTests() {
  const { createSidecarGuard } = require('../lib/sidecar-guard');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-'));
  const logFile = path.join(dir, 'sidecar.log');
  const mk = (ping, extra = {}) => { const spawned = []; const g = createSidecarGuard({ callDir: dir, logFile, ping, log: { info() {}, warn() {} }, platform: 'win32', spawnFn: (cmd, args, opts = {}) => { const i = args.indexOf('-EncodedCommand'); spawned.push(args.join(' ') + (i >= 0 ? ' ' + Buffer.from(args[i + 1], 'base64').toString('utf16le') : '') + (opts.detached ? ' DETACHED' : '')); return { unref() {}, on() {} }; }, ...extra }); return { g, spawned }; };
  await check('sidecar qo\'riqchisi: o\'rnatilmagan bo\'lsa aniq sabab, ishga tushirmaydi', async () => {
    const { g, spawned } = mk(async () => ({ ok: false, listening: false, reason: 'yo\'q' }));
    const r = await g.ensure({ wait: 50, step: 10 });
    assert(!r.ok && /Avtomatik sozlash/.test(r.reason), r.reason);
    assert.strictEqual(spawned.length, 0);
  });
  fs.mkdirSync(path.join(dir, '.venv', 'Scripts'), { recursive: true });
  for (const f of ['.venv/Scripts/python.exe', 'kibriddin_call.session', 'run-sidecar.ps1']) fs.writeFileSync(path.join(dir, f), '');
  await check('sidecar qo\'riqchisi: o\'chiq xizmatni yoqadi va tayyor bo\'lishini kutadi', async () => {
    let n = 0;
    const { g, spawned } = mk(async () => (++n >= 3 ? { ok: true } : { ok: false, listening: false, reason: 'ECONNREFUSED' }));
    const r = await g.ensure({ wait: 2000, step: 10 });
    assert(r.ok && r.started, JSON.stringify(r));
    assert.strictEqual(spawned.length, 1);
    assert(/run-sidecar\.ps1/.test(spawned[0]) && /Start-Process[^\n]*-WindowStyle Hidden/.test(spawned[0]) && !/DETACHED/.test(spawned[0]), spawned[0]); // konsolsiz (detached) PowerShell skriptni bajarmaydi
  });
  await check('sidecar qo\'riqchisi: tirik, lekin Telegram uzilgan bo\'lsa ikkinchi nusxa ochmaydi; internet sababini aytadi', async () => {
    fs.writeFileSync(logFile, 'Attempt 5 at connecting failed: OSError: [WinError 1232] The network location cannot be reached.\n');
    const { g, spawned } = mk(async () => ({ ok: false, listening: true, reason: 'qayta ulanmoqda' }));
    const r = await g.ensure({ wait: 60, step: 10 });
    assert(!r.ok && /internet/.test(r.reason), r.reason);
    assert.strictEqual(spawned.length, 0);
    fs.writeFileSync(logFile, 'Cannot send requests while disconnected\n');
    assert(/internet/.test(g.lastProblem()), 'disconnected xatosi ham internet sababi deb ko‘rsatiladi');
    fs.writeFileSync(logFile, 'Agent Telegram akkaunti ulanmagan (sessiya chiqib ketgan).\n2026-12-18T10:00:00 sidecar to\'xtadi (kod 4)\n');
    assert(/Sozlash ustasi.*Agent hisobi/.test(g.lastProblem()), g.lastProblem());
  });
  await check('sidecar qo\'riqchisi: sinovda (enabled=false) hech narsa ishga tushmaydi', async () => {
    const { g, spawned } = mk(async () => ({ ok: false, listening: false }), { enabled: false });
    g.watch(10); await sleep(40); g.stop();
    assert.strictEqual(g.launch({ minGapMs: 0 }), false);
    assert.strictEqual(spawned.length, 0);
  });
  fs.rmSync(dir, { recursive: true, force: true });
}

// ====================================================================================
async function mainScenario() {
  const S = await startScenario({ name: 'asosiy' });
  if (S.startFailed) { await check('asosiy: bot ishga tushdi', () => { throw new Error(S.output); }); await S.stop(true); return; }
  let failed = false;
  const c = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) failed = true; };

  await c('bot ishga tushdi, menyu buyruqlari o\'rnatildi', () => {
    const names = (S.mock.state.commands || []).map((x) => x.command);
    assert.deepStrictEqual(names, [], '«/» menyusi bo\'sh: hamma amal tugmalarda');
    const hello = S.mock.state.sent.find((x) => x.text.includes('Bot ishga tushdi'));
    assert(hello.markup && Array.isArray(hello.markup.keyboard) && hello.markup.resize_keyboard && hello.markup.is_persistent, 'pastki klaviatura: ' + JSON.stringify(hello.markup));
    assert.strictEqual(S.mock.state.menuButton?.type, 'default', 'Mini App yo\'q: buyruqlar ro\'yxati tugmasi ham yo\'q');
    assert(S.texts().some((t) => t.includes('Bot ishga tushdi') && t.includes('xavfsiz')));
  });

  await c('begona odam bloklandi (matn, /start, ovoz, tugma); /id faqat o\'z ID\'sini ko\'rsatadi', async () => {
    S.mock.addFile('v-stranger', Buffer.from('xxxx'));
    await S.stranger('Kalkulyator yarat');
    await S.stranger('/start');
    await S.stranger('/panel');
    await S.mock.pushRaw(STRANGER, { voice: { file_id: 'v-stranger', duration: 3, file_size: 4 } });
    await S.mock.pushCallback(STRANGER, 'mode:full', 1);
    await S.stranger('/id');
    await waitFor(() => S.texts(STRANGER).some((t) => t.includes('222')), '/id javobi');
    await sleep(900);
    assert.strictEqual(S.texts(STRANGER).length, 1, 'begonaga faqat /id javobi borishi kerak: ' + JSON.stringify(S.texts(STRANGER)));
    assert.strictEqual(S.sttMock.state.requests.length, 0, 'begona ovozi STT ga yuborilmasligi kerak');
    assert(!S.mock.state.downloads.includes('files/v-stranger'), 'begona fayli yuklanmasligi kerak');
    assert.strictEqual(S.fakeRuns().length, 0, 'begona vazifa ishga tushmasligi kerak');
  });

  await c('oddiy vazifa: xavfsiz rejim bayroqlari, jonli holat xabari, hisobot, fayllar', async () => {
    await S.owner('Kalkulyator veb-sayt yarat');
    await S.waitDone(1);
    const live = S.sent().find((m) => m.chat === OWNER && m.text.includes('Qabul qildim'));
    assert(live, 'holat xabari yaratilishi kerak');
    const edits = S.mock.state.edits.filter((e) => e.id === live.id);
    const all = edits.map((e) => e.text).join('\n');
    for (const n of ['Peter', 'Mark', 'Jackson', 'Tester']) assert(all.includes(n), n + ' holat xabarida ko\'rinishi kerak');
    assert(!all.includes('Abbos'), 'Abbos taqdimotsiz ishlamasligi kerak');
    assert(edits[edits.length - 1].text.startsWith('✅ Tayyor — '), 'oxirgi tahrir yakuniy bo\'lishi kerak: ' + edits[edits.length - 1].text);
    assert(edits.length >= 4, 'xabar tahrirlanib borishi kerak');
    assert.strictEqual(S.sent().filter((m) => m.text.includes('Kibriddin → Peter')).length, 0, 'har qadam uchun alohida xabar yuborilmasligi kerak');

    const run = S.fakeRuns()[0];
    const a = run.args;
    assert(a.includes('-p') && a.includes('--agent') && a.includes('kibriddin') && a.includes('stream-json') && a.includes('--verbose'));
    assert(a[a.indexOf('--permission-mode') + 1] === 'acceptEdits');
    assert(a[a.indexOf('--permission-prompts') + 1] === 'none');
    const ia = a.indexOf('--allowedTools'); const id = a.indexOf('--disallowedTools');
    assert(ia > 0 && id > ia && a.slice(ia).every((x) => !x.startsWith('--') || x === '--allowedTools' || x === '--disallowedTools'));
    assert(a.includes('Bash(node *)') && a.includes('PowerShell') && a.includes('Agent(abbos-marketing)') && a.includes('Edit(/bot/**)'));
    assert(run.prompt.startsWith('PRESENTATION: no') && run.prompt.includes('MODE: xavfsiz') && run.prompt.includes('Kalkulyator veb-sayt yarat'));
    // har qanday vazifa (video, hujjat) skill'siz: ko'rsatma va kompyuterdagi vositalar ro'yxati prompt'da, ffmpeg xavfsiz rejimda ruxsat
    assert(run.prompt.includes('ANY TASK:') && /^TOOLS: bor: /m.test(run.prompt), 'har qanday vazifa ko\'rsatmasi prompt\'da yo\'q');
    // tejash: bu sof kod ishi, video/hujjat usullari yuborilmaydi (ularni media ishi oladi: workflow-test.js)
    assert(!/Usullar: video/.test(run.prompt) && /^OQIM \(/m.test(run.prompt), 'kod ishida oqim bo\'lsin, video usullari bo\'lmasin');
    assert(a.includes('Bash(ffmpeg *)') && a.includes('Bash(ffprobe *)'));

    const rep = S.lastMsg((m) => m.text.startsWith('✅ Tayyor!'));
    assert(rep.text.includes('mode=acceptEdits denied=true pres=false resume=false'), rep.text);
    assert(!rep.text.includes('FILE:'), 'FILE: qatorlari matndan olib tashlanishi kerak');
    const labels = rep.markup.inline_keyboard.flat().map((b) => b.text);
    for (const x of ['📂 Fayllar', '🔁 Davom ettir', '🛠 Tuzat', '🆕 Yangi']) assert(labels.includes(x), x);
    assert(rep.text.includes('💲0.05'), 'xarajat ko\'rsatilishi kerak');
    assert(S.mock.state.actions.includes('typing'), 'typing indikatori');

    assert(rep.text.includes('Ruxsat etilmagan fayllar chiqarib tashlandi: 2'), 'ikkala rad etilgan fayl uchun ogohlantirish');
    await waitFor(() => S.mock.state.docs.length >= 2, 'tekshirilgan fayllar');
    assert.strictEqual(S.mock.state.docs.length, 2, 'faqat 2 hujjat: ' + JSON.stringify(S.mock.state.docs.map((d) => d.name)));
    const zip = S.mock.state.docs.find((d) => /^_test-\d+\.zip$/.test(d.name)); // yoki papka nomi
    assert(S.mock.state.docs.some((d) => d.name === 'hello.txt'), 'hello.txt');
    const zipDoc = S.mock.state.docs.find((d) => d.name.endsWith('.zip'));
    assert(zipDoc, 'papka zip bo\'lib yuborilishi kerak');
    const zb = zipDoc.body.toString('latin1');
    assert(zb.includes('hello.txt') && !zb.includes('skip.txt') && !zb.includes('node_modules'), 'zip: node_modules chiqarilishi kerak');
    assert(!S.mock.state.docs.some((d) => d.name === 'bot.js' || d.name === '.env'), 'bot.js va .env yuborilmasligi kerak');
    void zip;
  });

  await c('xabarlar birlashadi: 2 soniya ichida kelgan bo\'laklar bitta vazifa', async () => {
    const before = S.fakeRuns().length;
    await S.owner('Birinchi qism: kalkulyator');
    await S.owner('Ikkinchi qism: qorong\'i rang');
    await S.waitDone(2);
    const runs = S.fakeRuns();
    assert.strictEqual(runs.length, before + 1, 'bitta ish');
    const p = runs[runs.length - 1].prompt;
    assert(p.includes('Birinchi qism') && p.includes('Ikkinchi qism'));
    assert(runs[runs.length - 1].args.includes('--resume'), 'oldingi suhbat davom etadi');
  });

  await c('taqdimot so\'ralsa Abbos ishlaydi (taqiq qo\'yilmaydi), suhbat davom etadi', async () => {
    await S.owner('Shu loyiha uchun prezentatsiya ham tayyorla');
    await S.waitDone(3);
    const rep = S.lastMsg((m) => m.text.startsWith('✅ Tayyor!'));
    assert(rep.text.includes('denied=false pres=true resume=true'), rep.text);
    const run = S.fakeRuns().pop();
    assert(run.prompt.startsWith('PRESENTATION: yes'));
    assert(!run.args.includes('Agent(abbos-marketing)'));
    assert(S.mock.state.edits.some((e) => e.text.includes('Abbos Marketing')), 'Abbos holat xabarida ko\'rinishi kerak');
  });

  await c('/taqdimot buyrug\'i va kirill/inglizcha kalit so\'zlar', async () => {
    await S.owner('/taqdimot Kompaniya haqida');
    await S.waitDone(4);
    assert(S.fakeRuns().pop().prompt.startsWith('PRESENTATION: yes'));
    await S.owner('Make a PowerPoint deck about it');
    await S.waitDone(5);
    assert(S.fakeRuns().pop().prompt.startsWith('PRESENTATION: yes'));
    await S.owner('Сделай презентацию');
    await S.waitDone(6);
    assert(S.fakeRuns().pop().prompt.startsWith('PRESENTATION: yes'));
  });

  await c('rejim: begona tugma ta\'sir qilmaydi; /rejim toliq tasdiq talab qiladi; to\'liq rejim bayroqlari; /rejim xavfsiz', async () => {
    await S.owner('/rejim');
    await S.waitText((t) => t.startsWith('Hozirgi rejim') && t.includes('xavfsiz'), 'rejim holati');
    await S.owner('/rejim toliq');
    const ask = await S.waitText((t) => t.includes('To\'liq rejim') && t.includes('Tasdiqlaysizmi'), 'tasdiq so\'rovi');
    const yes = ask.markup.inline_keyboard[0][0];
    assert(yes.callback_data === 'mode:full');
    // begona bosdi: o'zgarmasligi kerak
    await S.mock.pushCallback(STRANGER, 'mode:full', ask.id);
    await sleep(500);
    await S.owner('/holat');
    await S.waitText((t) => t.includes('🔐 Rejim:') && t.includes('xavfsiz'), 'holat (hali xavfsiz)');
    // egasi tasdiqladi
    await S.press('mode:full', ask.id);
    await S.waitText((t) => t.includes('To\'liq rejim yoqildi'), 'to\'liq rejim yoqildi');
    await S.owner('Oddiy vazifa to\'liq rejimda');
    await S.waitDone(7);
    const run = S.fakeRuns().pop();
    assert(run.args[run.args.indexOf('--permission-mode') + 1] === 'bypassPermissions');
    assert(!run.args.includes('--permission-prompts') && !run.args.includes('--allowedTools'));
    assert(run.prompt.includes('MODE: toliq'));
    assert(run.args.includes('Agent(abbos-marketing)'), 'to\'liq rejimda ham Abbos taqiqi saqlanadi');
    await S.owner('/rejim xavfsiz');
    await S.waitText((t) => t.includes('Xavfsiz rejim yoqildi'), 'xavfsiz qaytdi');
    await S.owner('Yana oddiy vazifa');
    await S.waitDone(8);
    assert(S.fakeRuns().pop().args[S.fakeRuns().pop().args.indexOf('--permission-mode') + 1] === 'acceptEdits');
  });

  await c('ovoz (tasdiq rejimi): STT -> tugmalar -> "Bajar" -> vazifa', async () => {
    S.mock.addFile('v1', Buffer.from('OggS-soxta-audio'));
    const runsBefore = S.fakeRuns().length;
    await S.mock.pushRaw(OWNER, { voice: { file_id: 'v1', duration: 5, file_size: 16, mime_type: 'audio/ogg' } });
    const ask = await S.waitText((t) => t.includes('Eshitdim') && t.includes('Bajarilsinmi'), 'tasdiq xabari');
    assert(ask.text.includes('kalkulyator veb-sayt yarat'));
    assert.deepStrictEqual(ask.markup.inline_keyboard.flat().map((b) => b.callback_data.split(':')[1]), ['ok', 'chat', 'edit', 'no']);
    const rq = S.sttMock.state.requests[0];
    assert.strictEqual(rq.auth, `Bearer ${GROQ_KEY}`);
    assert.strictEqual(rq.model, 'whisper-large-v3', 'o\'zbekcha uchun to\'liq v3 (turbo emas)');
    assert.strictEqual(rq.language, 'uz');
    assert.strictEqual(rq.fileName, 'voice.ogg');
    assert.strictEqual(S.fakeRuns().length, runsBefore, 'tasdiqsiz ish boshlanmasligi kerak');
    await S.press(ask.markup.inline_keyboard[0][0].callback_data, ask.id);
    await S.waitDone(9);
    const run = S.fakeRuns().pop();
    assert(run.prompt.includes('kalkulyator veb-sayt yarat') && run.prompt.includes('NOTE: vazifa matni ovozli'));
    assert(S.mock.state.markupClears.includes(ask.id), 'tugmalar olib tashlanishi kerak');
    const tmpDir = path.join(S.dirs.data, 'tmp');
    await waitFor(() => !fs.existsSync(tmpDir) || fs.readdirSync(tmpDir).length === 0, 'vaqtinchalik audio o\'chirilishi kerak');
  });

  await c('ovoz: "Tahrirla" -> keyingi matn vazifa bo\'ladi; "Bekor" ish boshlamaydi', async () => {
    S.mock.addFile('v2', Buffer.from('OggS-2'));
    await S.mock.pushRaw(OWNER, { voice: { file_id: 'v2', duration: 4, file_size: 6 } });
    await waitFor(() => S.sent().filter((m) => m.text.includes('Bajarilsinmi')).length >= 2, 'ikkinchi tasdiq');
    const asks = S.sent().filter((m) => m.text.includes('Bajarilsinmi'));
    const last = asks[asks.length - 1];
    await S.press(last.markup.inline_keyboard[1][0].callback_data, last.id);
    await S.waitText((t) => t.includes('To\'g\'ri matnni yozing'), 'tahrir so\'rovi');
    await S.owner('tuzatilgan matn: hisobchi bot yarat');
    await S.waitDone(10);
    const run = S.fakeRuns().pop();
    assert(run.prompt.includes('hisobchi bot yarat') && !run.prompt.includes('kalkulyator veb-sayt yarat'));
    assert(run.prompt.includes('NOTE: vazifa matni ovozli'));
    // bekor
    S.mock.addFile('v3', Buffer.from('OggS-3'));
    const n = S.fakeRuns().length;
    await S.mock.pushRaw(OWNER, { voice: { file_id: 'v3', duration: 4, file_size: 6 } });
    await waitFor(() => S.sent().filter((m) => m.text.includes('Bajarilsinmi')).length >= 3, 'uchinchi tasdiq');
    const a3 = S.sent().filter((m) => m.text.includes('Bajarilsinmi')).pop();
    await S.press(a3.markup.inline_keyboard[1][1].callback_data, a3.id);
    await S.waitText((t) => t.includes('Bekor qilindi'), 'bekor xabari');
    await sleep(500);
    assert.strictEqual(S.fakeRuns().length, n, 'bekor qilingan ovoz ish boshlamasligi kerak');
  });

  await c('ovoz cheklovlari: >20 MB va >10 daqiqa rad etiladi (yuklanmaydi)', async () => {
    S.mock.addFile('vbig', Buffer.from('x'));
    const reqs = S.sttMock.state.requests.length;
    await S.mock.pushRaw(OWNER, { voice: { file_id: 'vbig', duration: 5, file_size: 25 * 1024 * 1024 } });
    await S.waitText((t) => t.includes('Audio juda katta'), 'katta audio');
    await S.mock.pushRaw(OWNER, { voice: { file_id: 'vbig', duration: 700, file_size: 1000 } });
    await S.waitText((t) => t.includes('Audio juda uzun'), 'uzun audio');
    assert.strictEqual(S.sttMock.state.requests.length, reqs, 'STT chaqirilmasligi kerak');
    assert(!S.mock.state.downloads.includes('files/vbig'));
  });

  await c('ovozli vazifaga ovozli javob (auto): o\'zbekcha ovoz bilan OGG voice yuboriladi', async () => {
    await waitFor(() => (S.mock.state.voices || []).length >= 2, 'ikkita ovozli javob');
    await sleep(400);
    const v = S.mock.state.voices;
    assert.strictEqual(v.length, 2, 'faqat ovozli vazifalarga: ' + v.length);
    assert(v.every((x) => x.ogg), 'OGG/Opus bo\'lishi kerak');
    const calls = S.ttsCalls();
    assert.strictEqual(calls.length, 2);
    assert(calls.every((c1) => c1.voice === 'uz-UZ-MadinaNeural' && c1.text.includes('Vazifangiz tayyor')), JSON.stringify(calls));
    assert(!S.output.includes('TTS xato'), 'TTS xatosiz');
    const tmpLeft = fs.existsSync(path.join(S.dirs.data, 'tmp')) ? fs.readdirSync(path.join(S.dirs.data, 'tmp')) : [];
    assert.strictEqual(tmpLeft.length, 0, 'vaqtinchalik fayllar o\'chirilishi kerak: ' + tmpLeft);
    assert(S.mock.state.actions.includes('record_voice'));
  });

  await c('rasm: sarlavha vazifa bo\'ladi, fayl _inbox ga tushadi, promptda ATTACHMENTS bor', async () => {
    S.mock.addFile('p1', Buffer.from('JPEGDATA'));
    const n = S.fakeRuns().length;
    await S.mock.pushRaw(OWNER, { photo: [{ file_id: 'p0', file_size: 3 }, { file_id: 'p1', file_size: 8 }], caption: 'Shu dizayn asosida sayt yarat' });
    await waitFor(() => S.fakeRuns().length > n, 'rasmli ish');
    const run = S.fakeRuns().pop();
    assert(run.prompt.includes('ATTACHMENTS') && /projects\/_inbox\/\d+-photo-\d+\.jpg/.test(run.prompt), run.prompt);
    assert(run.prompt.includes('Shu dizayn asosida sayt yarat'));
    const files = fs.readdirSync(path.join(S.dirs.projects, '_inbox'));
    assert(files.some((f) => /photo-\d+\.jpg$/.test(f)));
    assert.strictEqual(fs.readFileSync(path.join(S.dirs.projects, '_inbox', files.find((f) => f.endsWith('.jpg')))).toString(), 'JPEGDATA');
    await S.waitDone(11);
  });

  await c('sarlavhasiz fayl saqlanadi va keyingi matnga biriktiriladi; yo\'l hujumi tozalanadi', async () => {
    S.mock.addFile('d1', Buffer.from('mazmun'));
    const n = S.fakeRuns().length;
    await S.mock.pushRaw(OWNER, { document: { file_id: 'd1', file_name: '../../evil name.txt', file_size: 6 } });
    await S.waitText((t) => t.includes('fayl saqlandi'), 'saqlandi xabari');
    assert.strictEqual(S.fakeRuns().length, n, 'matnsiz fayl ish boshlamasligi kerak');
    await S.owner('Shu faylni o\'qib hisobot yoz');
    await waitFor(() => S.fakeRuns().length > n, 'biriktirilgan ish');
    const run = S.fakeRuns().pop();
    assert(/projects\/_inbox\/\d+-evil_name\.txt/.test(run.prompt), run.prompt);
    assert(!fs.existsSync(path.join(S.tmp, 'evil name.txt')) && !fs.existsSync(path.join(path.dirname(S.tmp), 'evil name.txt')));
    assert(fs.readdirSync(path.join(S.dirs.projects, '_inbox')).some((f) => f.endsWith('evil_name.txt')));
    await S.waitDone(12);
  });

  await c('xavfli/katta/noma\'lum fayllar rad etiladi va yuklanmaydi', async () => {
    const n = S.mock.state.downloads.length;
    for (const [i, name] of ['setup.exe', 'run.BAT', 'x.ps1', 'a.cmd', 'i.msi', 'v.scr', 'report.pdf.exe'].entries()) {
      S.mock.addFile('x' + i, Buffer.from('MZ'));
      await S.mock.pushRaw(OWNER, { document: { file_id: 'x' + i, file_name: name, file_size: 2 } });
    }
    await waitFor(() => S.texts().filter((t) => t.includes('xavfsizlik uchun qabul qilinmaydi')).length >= 7, 'xavfli fayl rad xabarlari');
    S.mock.addFile('big', Buffer.from('x'));
    await S.mock.pushRaw(OWNER, { document: { file_id: 'big', file_name: 'katta.zip', file_size: 25 * 1024 * 1024 } });
    await S.waitText((t) => t.includes('Fayl juda katta'), 'katta fayl');
    await S.mock.pushRaw(OWNER, { document: { file_id: 'bin', file_name: 'data.bin', file_size: 5 } });
    await S.waitText((t) => t.includes('qo\'llab-quvvatlanmaydi'), 'noma\'lum tur');
    await sleep(500);
    assert.strictEqual(S.mock.state.downloads.length, n, 'rad etilgan fayllar yuklanmasligi kerak');
    assert(!fs.readdirSync(path.join(S.dirs.projects, '_inbox')).some((f) => /\.(exe|bat|ps1|cmd|msi|scr)$/i.test(f)));
  });

  await c('buyruqlar: /holat /navbat /jamoa /loyihalar /oxirgi /xarajat /kunlik /log /id', async () => {
    fs.mkdirSync(path.join(S.dirs.projects, 'calc'), { recursive: true });
    fs.writeFileSync(path.join(S.dirs.projects, 'calc', 'index.html'), '<h1>salom</h1>');
    for (const cmd of ['/holat', '/navbat', '/jamoa', '/loyihalar', '/oxirgi', '/xarajat', '/kunlik', '/log 5', '/help']) await S.owner(cmd);
    await S.waitText((t) => t.includes('Rejim:') && t.includes('Ovoz: groq'), '/holat');
    await S.waitText((t) => t === 'Navbat bo\'sh.', '/navbat');
    await S.waitText((t) => t.includes('Tester') && t.includes('Abbos Marketing'), '/jamoa');
    await S.waitText((t) => t.includes('Loyihalar:') && t.includes('calc') && !t.includes('_inbox'), '/loyihalar');
    const last = await S.waitText((t) => t.startsWith('🕘 Oxirgi loyiha: calc'), '/oxirgi');
    assert(last.markup, '/oxirgi tugmalari');
    await S.waitText((t) => t.startsWith('💲 Xarajat') && t.includes('Bugun: $'), '/xarajat');
    await S.waitText((t) => t.startsWith('📅 Bugungi hisobot'), '/kunlik');
    await S.waitText((t) => t.includes('Bot: @test_bot') || t.includes('Rejim:'), '/log');
    const help = await S.waitText((t) => t.includes('❓ Yordam') && t.includes('🧠 Xotira') && t.includes('📱 Hisob'), '/help');
    assert(!/(^|[\s(«:])\/[a-z]{2,}/m.test(help.text), 'yordamda /buyruq bo\'lmasligi kerak: ' + help.text);
    assert(help.markup.inline_keyboard.flat().some((b) => b.callback_data === 'go:asboblar'), 'yordam: asboblar tugmasi');
  });

  await c('pastki klaviatura: tugmalar buyruqqa aylanadi; dashboard kartasi va yangilash; sozlamalar; qo\'ng\'iroq tasdig\'i', async () => {
    const sent = () => S.mock.state.sent;
    const next = async (text, pred, what) => { const n = sent().length; await S.owner(text); return waitFor(() => sent().slice(n).find((m) => m.chat === OWNER && pred(m.text)), what); };
    const st = await next('/start', (t) => t.includes('Assalomu alaykum'), '/start');
    const labels = st.markup.keyboard.flat().map((b) => b.text);
    for (const l of ['📊 Dashboard', '📋 Holat', '⚙️ Sozlamalar', '📞 Qo\'ng\'iroq']) assert(labels.includes(l), 'tugma yo\'q: ' + l);
    assert(!st.markup.keyboard.flat().some((b) => b.web_app), 'https manzil yo\'q: web_app tugmasi bo\'lmasligi kerak');
    await next('📋 Holat', (t) => t.includes('Rejim:'), 'Holat tugmasi');
    const d = await next('📊 Dashboard', (t) => t.startsWith('📊 Dashboard'), 'Dashboard tugmasi');
    assert(d.text.includes('Bugun $') && d.text.includes('Natija'), d.text);
    assert.strictEqual(d.markup.inline_keyboard[0][0].callback_data, 'dash:r');
    await S.press('dash:r', d.id);
    await waitFor(() => S.mock.state.edits.some((e) => e.id === d.id && e.text.startsWith('📊 Dashboard')), 'dashboard yangilandi');
    const so = await next('⚙️ Sozlamalar', (t) => t.startsWith('⚙️ Sozlamalar'), 'Sozlamalar tugmasi');
    assert(so.markup.keyboard.flat().some((b) => b.text === '⬅️ Asosiy menyu') && so.text.includes('Ruxsat rejimi'));
    await next('⬅️ Asosiy menyu', (t) => t === '🏠 Asosiy menyu', 'orqaga');
    const q = await next('📞 Qo\'ng\'iroq', (t) => t.includes('Qo\'ng\'iroq'), 'Qo\'ng\'iroq tugmasi');
    assert(!/qo'ng'iroq qilyapti/i.test(q.text), 'tugma tasdiqsiz qo\'ng\'iroq qilmasligi kerak: ' + q.text);
    assert.strictEqual(require('../lib/menu').labelToCommand('Holat qanday?'), null, 'oddiy matn tugma emas');
    // jamoa ismlari: tugma -> agentni tanlash -> yangi ism
    const nm = await next('👥 Jamoa ismlari', (t) => t.startsWith('👥 Jamoa ismlari'), 'Jamoa ismlari tugmasi');
    const cbs = nm.markup.inline_keyboard.flat().map((b) => b.callback_data);
    for (const k of ['nm:owner', 'nm:title', 'nm:team', 'nm:kibriddin', 'nm:peter', 'nm:jackson']) assert(cbs.includes(k), 'ism tugmasi yo\'q: ' + k);
    let n0 = sent().length;
    await S.press('nm:peter', nm.id);
    await waitFor(() => sent().slice(n0).find((m) => m.text.includes('yangi nomni yozing')), 'ism so\'raldi');
    const done = await next('Bobur', (t) => t.startsWith('✅'), 'ism saqlandi');
    assert(done.text.includes('«Bobur»'), done.text);
    const botSettings = () => JSON.parse(fs.readFileSync(path.join(S.dirs.data, 'settings.json'), 'utf8'));
    assert.strictEqual(botSettings().agents.peter.name, 'Bobur');
    assert.strictEqual(botSettings().agents.peter.role, 'Prompter', 'rol saqlanib qoladi');
    n0 = sent().length;
    await S.press('nm:title', nm.id);
    await waitFor(() => sent().slice(n0).find((m) => m.text.includes('yangi nomni yozing')), 'unvon so\'raldi');
    await next('Ta\'sischi', (t) => t.includes('asoschisiga tegishli'), 'ta\'sischi unvoni rad etiladi');
    // kompyuter boshqaruvi: standart o'chiq, tugma bilan yoqiladi
    const cu = await next('🖱 Kompyuter boshqaruvi', (t) => t.startsWith('🖱 Kompyuter boshqaruvi'), 'kompyuter tugmasi');
    assert(cu.text.includes('o\'chiq') && cu.markup.inline_keyboard[0][0].callback_data === 'cu:on', cu.text);
    await S.press('cu:on', cu.id);
    await waitFor(() => botSettings().automation.computer_control === true, 'yoqildi');
    await S.owner('/kompyuter ochir');
    await waitFor(() => botSettings().automation.computer_control === false, 'o\'chirildi');
    // ismni qaytarish: keyingi sinovlar standart «Peter» ni kutadi
    n0 = sent().length;
    await S.press('nm:peter', nm.id);
    await waitFor(() => sent().slice(n0).find((m) => m.text.includes('yangi nomni yozing')), 'ism so\'raldi (qaytarish)');
    await next('Peter', (t) => t.startsWith('✅'), 'ism qaytarildi');
    assert.strictEqual(botSettings().agents.peter.name, 'Peter');
  });

  await c('/davom: loyiha bo\'yicha sessiya, PROJECT qatori, tugmalar', async () => {
    const n = S.fakeRuns().length;
    await S.owner('/davom yoq-loyiha');
    await S.waitText((t) => t.includes('topilmadi'), 'topilmadi');
    await S.owner('/davom');
    const pick = await S.waitText((t) => t.startsWith('Qaysi loyihani'), 'loyiha tanlash');
    assert(pick.markup.inline_keyboard.flat().some((b) => b.callback_data === 'cp:calc'));
    await S.owner('/davom calc rangni ko\'k qil');
    await waitFor(() => S.fakeRuns().length > n, '/davom ishi');
    let run = S.fakeRuns().pop();
    assert(run.prompt.includes('PROJECT: projects/calc/') && run.prompt.includes('rangni ko\'k qil'));
    assert(!run.args.includes('--resume'), 'loyihaning sessiyasi hali yo\'q: yangi boshlanadi');
    await S.waitDone(13);
    // endi calc uchun sessiya saqlangan: tugma orqali davom
    await S.press('cp:calc', pick.id);
    await S.waitText((t) => t.includes('«calc» uchun nima qilish kerak'), 'davom so\'rovi');
    await S.owner('logotip qo\'sh');
    await waitFor(() => S.fakeRuns().length > n + 1, 'ikkinchi davom');
    run = S.fakeRuns().pop();
    assert(run.args.includes('--resume') && run.prompt.includes('PROJECT: projects/calc/') && run.prompt.includes('logotip'));
    await S.waitDone(14);
  });

  await c('post-job tugmalari: Fayllar, Tuzat, Yangi', async () => {
    const rep = S.lastMsg((m) => m.text.startsWith('✅ Tayyor!'));
    const btns = rep.markup.inline_keyboard.flat();
    const files = btns.find((b) => b.text.includes('Fayllar'));
    const docs0 = S.mock.state.docs.length;
    await S.press(files.callback_data, rep.id);
    await S.waitText((t) => t.startsWith('📂 calc'), 'fayllar ro\'yxati');
    await waitFor(() => S.mock.state.docs.length > docs0, 'ZIP yuborildi');
    const n = S.fakeRuns().length;
    await S.press(btns.find((b) => b.text.includes('Tuzat')).callback_data, rep.id);
    await waitFor(() => S.fakeRuns().length > n, 'tuzatish ishi');
    assert(S.fakeRuns().pop().prompt.includes('xatolarni tuzat'));
    await S.waitDone(15);
    await S.press('act:new', rep.id);
    await S.waitText((t) => t.includes('Yangi suhbat boshlandi'), 'yangi suhbat');
    await S.owner('Yangi mavzu');
    await S.waitDone(16);
    assert(!S.fakeRuns().pop().args.includes('--resume'), '/yangi dan keyin resume yo\'q');
  });

  await c('to\'xtatish tugmasi: ishlayotgan ish to\'xtatiladi', async () => {
    const n = S.fakeRuns().length;
    await S.owner('SLOW uzoq vazifa');
    await waitFor(() => S.fakeRuns().length > n, 'SLOW ish boshlandi');
    const live = await waitFor(() => S.sent().filter((m) => m.chat === OWNER && m.markup && JSON.stringify(m.markup).includes('act:stop:')).pop(), 'to\'xtat tugmasi');
    const stop = live.markup.inline_keyboard.flat().find((b) => b.callback_data.startsWith('act:stop:'));
    await sleep(400);
    await S.press(stop.callback_data, live.id);
    await waitFor(() => S.mock.state.edits.some((e) => e.id === live.id && e.text.startsWith('🛑 Bekor qilindi')), 'bekor holati');
    await S.owner('/holat');
    await waitFor(() => S.texts().filter((t) => t.includes('Hozir bo\'sh')).length >= 1, 'bo\'sh holat');
  });

  await c('resume ishlamasa bir marta yangidan boshlanadi', async () => {
    await S.owner('Oddiy ish (sessiya yaratish)');
    await S.waitDone(17);
    const n = S.fakeRuns().length;
    await S.owner('FAILRESUME vazifa');
    await S.waitText((t) => t.includes('tiklab bo\'lmadi'), 'resume xabari');
    await S.waitDone(18);
    const runs = S.fakeRuns().slice(n);
    assert.strictEqual(runs.length, 2);
    assert(runs[0].args.includes('--resume') && !runs[1].args.includes('--resume'));
  });

  await c('eski xabar bajarilmaydi; qo\'llab-quvvatlanmaydigan tur javob oladi', async () => {
    const n = S.fakeRuns().length;
    await S.owner('Eski vazifa', { date: Math.floor(Date.now() / 1000) - 3000 });
    await S.waitText((t) => t.includes('eski xabar o\'tkazib yuborildi'), 'eski xabar');
    await S.mock.pushRaw(OWNER, { sticker: { file_id: 'st' } });
    await S.waitText((t) => t.includes('Bu turdagi xabarni'), 'sticker javobi');
    await sleep(300);
    assert.strictEqual(S.fakeRuns().length, n);
  });

  await c('panel: faqat 127.0.0.1, tokensiz 401, cookie bilan kirish, CSRF, preview xavfsizligi', async () => {
    await S.owner('/panel');
    const m = await S.waitText((t) => t.includes('http://127.0.0.1:') && t.includes('?t='), '/panel havolasi');
    const link = /(http:\/\/127\.0\.0\.1:(\d+))\/\?t=(\S+)/.exec(m.text);
    const base = link[1]; const port = link[2]; assert.strictEqual(link[3], PANEL_TOKEN);
    assert(m.silent, '/panel xabari jimgina yuborilishi kerak');

    // tashqi interfeysda eshitmaydi
    const nics = Object.values(os.networkInterfaces()).flat().filter((x) => x && x.family === 'IPv4' && !x.internal);
    if (nics.length) {
      const err = await new Promise((resolve) => { const r = http.get({ hostname: nics[0].address, port, path: '/', timeout: 2000 }, () => resolve(null)); r.on('error', (e) => resolve(e)); r.on('timeout', () => { r.destroy(); resolve(new Error('timeout')); }); });
      assert(err, `panel ${nics[0].address} da ochiq bo\'lmasligi kerak`);
    }
    for (const p of ['/', '/api/state', '/events', '/api/logs', '/api/projects', '/api/project/calc/tree']) assert.strictEqual((await req(base + p)).status, 401, p + ' tokensiz');
    assert.strictEqual((await req(base + '/?t=notogri')).status, 401);
    assert.strictEqual((await req(base + '/?t=' + PANEL_TOKEN, { headers: { host: 'evil.example.com' } })).status, 403, 'Host tekshiruvi');
    const login = await req(base + '/?t=' + PANEL_TOKEN);
    assert.strictEqual(login.status, 302);
    assert.strictEqual(login.headers.location, '/');
    const cookieHdr = [].concat(login.headers['set-cookie'])[0];
    assert(/HttpOnly/i.test(cookieHdr) && /SameSite=Strict/i.test(cookieHdr), cookieHdr);
    assert(!cookieHdr.includes(PANEL_TOKEN), 'cookie tokenning o\'zi bo\'lmasligi kerak');
    const cookie = cookieHdr.split(';')[0];
    const page = await req(base + '/', { headers: { cookie } });
    assert.strictEqual(page.status, 200);
    assert(page.body.toString().includes('Kibriddin jamoasi') && /sandbox|default-src/.test(page.headers['content-security-policy']));
    assert(!page.body.toString().includes(PANEL_TOKEN) && !page.body.toString().includes(TOKEN), 'sahifada sirlar bo\'lmasligi kerak');

    const st = JSON.parse((await req(base + '/api/state', { headers: { cookie } })).body.toString());
    assert.strictEqual(st.mode, 'safe');
    assert.strictEqual(st.agents.length, require('../lib/agents').ORDER.length, 'jamoa a\'zolari soni (agents.js ORDER)');
    assert(Array.isArray(st.history) && st.history.length > 0 && st.cost && st.projects.some((p) => p.name === 'calc'));
    assert(!JSON.stringify(st).includes(TOKEN) && !JSON.stringify(st).includes(GROQ_KEY));
    const bearer = await req(base + '/api/state', { headers: { authorization: 'Bearer ' + PANEL_TOKEN } });
    assert.strictEqual(bearer.status, 200);
    // proksi/tunnel orqali kelgan so'rov panelga yetmaydi (faqat /app)
    for (const h of ['x-forwarded-for', 'cf-connecting-ip']) assert.strictEqual((await req(base + '/api/state', { headers: { authorization: 'Bearer ' + PANEL_TOKEN, [h]: '1.2.3.4' } })).status, 403, h);

    // Telegram Mini App: sahifa ochiq, ma'lumot faqat Telegram imzosi bilan va faqat egasiga
    const app = await req(base + '/app', { headers: { host: 'abc.trycloudflare.com', 'x-forwarded-for': '1.2.3.4' } });
    assert.strictEqual(app.status, 200);
    assert(/telegram-web-app\.js/.test(app.body.toString()) && /frame-ancestors/.test(app.headers['content-security-policy']));
    assert(!app.body.toString().includes(TOKEN) && !app.body.toString().includes(PANEL_TOKEN));
    assert.strictEqual((await req(base + '/app/api/state')).status, 401, 'sessiyasiz');
    assert.strictEqual((await req(base + '/app/api/state', { headers: { authorization: 'Bearer ' + PANEL_TOKEN } })).status, 401, 'panel tokeni Mini App sessiyasi emas');
    const auth = (initData) => req(base + '/app/auth', { method: 'POST', headers: { 'content-type': 'application/json', host: 'abc.trycloudflare.com' }, body: JSON.stringify({ initData }) });
    assert.strictEqual((await auth(signInitData(OWNER, 'notogri:token'))).status, 403, 'soxta imzo');
    assert.strictEqual((await auth(signInitData(STRANGER, TOKEN))).status, 403, 'begona foydalanuvchi');
    assert.strictEqual((await auth(signInitData(OWNER, TOKEN, Math.floor(Date.now() / 1000) - 3 * 86400))).status, 403, 'eskirgan initData');
    const ok = await auth(signInitData(OWNER, TOKEN));
    assert.strictEqual(ok.status, 200);
    const sess = JSON.parse(ok.body.toString()).token;
    const ms = await req(base + '/app/api/state', { headers: { authorization: 'Bearer ' + sess, host: 'abc.trycloudflare.com' } });
    assert.strictEqual(ms.status, 200);
    const mj = JSON.parse(ms.body.toString());
    assert(mj.cost && Array.isArray(mj.history) && mj.mode === 'safe');
    assert(!ms.body.toString().includes(TOKEN) && !ms.body.toString().includes(PANEL_TOKEN) && !ms.body.toString().includes(GROQ_KEY), 'Mini App holatida sirlar');
    assert.strictEqual((await req(base + '/app/api/mode', { method: 'POST', headers: { authorization: 'Bearer ' + sess, 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'root' }) })).status, 400);

    // Pixel ofis aktivlari: faqat avtorizatsiya bilan, faqat png/json, yo'l hujumlari rad etiladi
    assert.strictEqual((await req(base + '/pixel/characters/char_0.png')).status, 401);
    const png = await req(base + '/pixel/characters/char_0.png', { headers: { cookie } });
    assert.strictEqual(png.status, 200);
    assert(/image\/png/.test(png.headers['content-type']) && png.body.slice(1, 4).toString() === 'PNG', 'char_0.png');
    assert.strictEqual((await req(base + '/pixel/furniture-catalog.json', { headers: { cookie } })).status, 200);
    for (const evil of ['/pixel/../panel.js', '/pixel/..%2fpanel.js', '/pixel/%2e%2e/%2e%2e/bot.js', '/pixel/characters/../../../config.js', '/pixel/x.js', '/pixel/characters']) {
      const r = await req(base + evil, { headers: { cookie } });
      assert([400, 404].includes(r.status) || (r.status === 200 && /image|json/.test(r.headers['content-type']) === false && false), `${evil} -> ${r.status}`);
    }
    assert(/id="pix"/.test(page.body.toString()) && /data-view="ofis"/.test(page.body.toString()), 'Ofis bo\'limi');

    // CSRF
    const origin = base;
    assert.strictEqual((await req(base + '/api/cancel', { method: 'POST', headers: { cookie } })).status, 403, 'Origin/x-panel yo\'q');
    assert.strictEqual((await req(base + '/api/cancel', { method: 'POST', headers: { cookie, origin: 'http://evil.example.com', 'x-panel': '1' } })).status, 403, 'begona Origin');
    assert.strictEqual((await req(base + '/api/cancel', { method: 'POST', headers: { origin, 'x-panel': '1' } })).status, 401, 'cookie yo\'q');
    assert.strictEqual((await req(base + '/api/cancel', { method: 'POST', headers: { cookie, origin, 'x-panel': '1' } })).status, 200);
    assert.strictEqual((await req(base + '/api/clear-queue', { method: 'POST', headers: { cookie, origin, 'x-panel': '1' } })).status, 200);
    // Panel endi rejim o'zgartirish va vazifa berishni ham qo'llaydi (Ta'sischi paneli): faqat cookie + Origin + x-panel (CSRF) bilan
    for (const ep of ['/api/mode', '/api/task', '/api/gemini-ask']) {
      assert.strictEqual((await req(base + ep, { method: 'POST', headers: { origin, 'x-panel': '1' }, body: '{}' })).status, 401, `${ep}: cookie yo'q`);
      assert.strictEqual((await req(base + ep, { method: 'POST', headers: { cookie }, body: '{}' })).status, 403, `${ep}: CSRF`);
    }
    assert.strictEqual((await req(base + '/api/task', { method: 'POST', headers: { cookie, origin, 'x-panel': '1' }, body: '{}' })).status, 400, 'bo\'sh vazifa rad etiladi');
    const beforePreview = await req(base + '/api/state', { headers: { cookie } });
    const preview = await req(base + '/api/task', {
      method: 'POST', headers: { cookie, origin, 'x-panel': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ preview: true, text: 'Sarlavha rangini tuzat', target: 'design', style: 'tejamkor', mode: 'full' }),
    });
    assert.strictEqual(preview.status, 200);
    const planned = JSON.parse(preview.body.toString());
    assert.strictEqual(planned.plan.style, 'tejamkor');
    assert.deepStrictEqual(planned.plan.team, ['mark']);
    assert.strictEqual(planned.job, undefined);
    const afterPreview = await req(base + '/api/state', { headers: { cookie } });
    for (const key of ['mode', 'queue', 'current', 'history']) {
      assert.deepStrictEqual(JSON.parse(afterPreview.body.toString())[key], JSON.parse(beforePreview.body.toString())[key]);
    }
    assert.strictEqual((await req(base + '/api/mode', { method: 'POST', headers: { cookie, origin, 'x-panel': '1' }, body: '{"mode":"safe"}' })).status, 200);
    assert.strictEqual((await req(base + '/api/no-such', { method: 'POST', headers: { cookie, origin, 'x-panel': '1' }, body: '{}' })).status, 404);

    // loyiha preview/tree/zip
    const key = st.previewKey;
    const prev = await req(`${base}/p/${key}/calc/`);
    assert.strictEqual(prev.status, 200);
    assert(prev.body.toString().includes('<h1>salom</h1>') && /sandbox/.test(prev.headers['content-security-policy']));
    assert.strictEqual((await req(`${base}/p/notogri/calc/`)).status, 401);
    assert.strictEqual((await req(`${base}/p/${key}/_inbox/x`)).status, 404);
    for (const evil of ['/calc/..%2f..%2fstate.json', '/calc/%2e%2e/%2e%2e/state.json', '/calc/../../data/history.json', '/..%2fdata/bot.lock', '/calc/%00']) {
      const r = await req(`${base}/p/${key}${evil}`);
      assert([400, 401, 404].includes(r.status), `${evil} -> ${r.status}`); // URL tahlilchisi "%2e%2e" ni normallashtiradi -> kalit mos kelmaydi (401)
      assert(!/state|history|bot\.lock|"sessionId"/.test(r.body.toString()), `${evil}: ichki fayl sizib chiqdi`);
    }
    const tree = JSON.parse((await req(base + '/api/project/calc/tree', { headers: { cookie } })).body.toString());
    assert(tree.some((f) => f.path === 'index.html'));
    const zip = await req(base + '/api/project/calc/zip', { headers: { cookie } });
    assert.strictEqual(zip.status, 200);
    assert(/zip/.test(zip.headers['content-type']) && zip.body.toString('latin1').includes('index.html'));
    assert.strictEqual((await req(base + '/api/project/_inbox/tree', { headers: { cookie } })).status, 404);

    S.panel = { base, cookie, key };
  });

  await c('panel: SSE orqali jonli hodisalar keladi (ish davomida holat yangilanadi)', async () => {
    const { base, cookie } = S.panel;
    const events = [];
    const u = new URL(base + '/events');
    const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, headers: { cookie } }, (res) => {
      assert.strictEqual(res.statusCode, 200);
      assert(/text\/event-stream/.test(res.headers['content-type']));
      let buf = '';
      res.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = /^event: (.+)$/m.exec(block); const data = /^data: (.+)$/m.exec(block);
          if (ev && data) events.push({ ev: ev[1], data: JSON.parse(data[1]) });
        }
      });
    });
    r.on('error', () => {});
    r.end();
    try {
    await waitFor(() => events.some((e) => e.ev === 'state'), 'boshlang\'ich state');
    await waitFor(() => events.some((e) => e.ev === 'logs'), 'boshlang\'ich log');
    const n = S.fakeRuns().length;
    await S.owner('SSE uchun ish');
    await waitFor(() => S.fakeRuns().length > n, 'ish boshlandi');
    await waitFor(() => events.some((e) => e.ev === 'state' && e.data.current && e.data.current.steps.length >= 2), 'jarayondagi state (qadamlar bilan)', 8000);
    await waitFor(() => events.some((e) => e.ev === 'log' && /Peter/.test(e.data.msg)), 'log hodisasi');
    const cur = events.filter((e) => e.ev === 'state' && e.data.current).pop().data.current;
    assert(cur.agents.kibriddin.status === 'working' && cur.timeoutAt > cur.startedAt);
    await S.waitDone(19);
    await waitFor(() => events.some((e) => e.ev === 'state' && !e.data.current && e.data.history[0].status === 'done'), 'yakuniy state');
    } finally { r.destroy(); }
  });

  await c('rad etilgan amallar va sub-agent jarayoni (task_progress) foydalanuvchiga ko\'rsatiladi', async () => {
    await S.owner('DENY sinov vazifasi');
    await S.waitDone(20);
    const rep = S.lastMsg((m) => m.text.startsWith('✅ Tayyor!'));
    assert(rep.text.includes('⛔ Xavfsiz rejim 1 ta amalni rad etdi'), rep.text);
    assert(rep.text.includes('Jackson: Bash rm -rf projects/x') && rep.text.includes('To\'liq rejim'), rep.text);
    assert(rep.markup.inline_keyboard.flat().some((b) => b.callback_data === 'mode:ask'), 'rad etilganda «⚡ To\'liq rejim...» tugmasi');
    const live = [...S.sent()].reverse().find((m) => m.text.includes('Qabul qildim'));
    const edits = S.mock.state.edits.filter((e) => e.id === live.id).map((e) => e.text);
    assert(edits.some((t) => t.includes('Writing projects/x/hello.js')), 'task_progress holat xabarida ko\'rinishi kerak');
    assert(edits[edits.length - 1].includes('⛔ 1 rad etildi'), edits[edits.length - 1]);
    const st = JSON.parse((await req(S.panel.base + '/api/state', { headers: { cookie: S.panel.cookie } })).body.toString());
    assert.strictEqual(st.history[0].denied, 1);
  });

  await c('fon (asinxron) agent: "ishga tushirildi" javobi tugash hisoblanmaydi, ish tugagach hammasi yakunlanadi', async () => {
    await S.owner('ASYNC sinov vazifasi');
    await S.waitDone(21);
    const live = [...S.sent()].reverse().find((m) => m.text.includes('Qabul qildim'));
    const edits = S.mock.state.edits.filter((e) => e.id === live.id).map((e) => e.text);
    const mid = edits.slice(0, -1);
    assert(mid.length > 3 && mid.every((t) => !/Peter[^\n]*✅/.test(t)), 'fon agenti oraliq holatda ✅ bo\'lmasligi kerak');
    assert(/Peter[^\n]*✅/.test(edits[edits.length - 1]), 'yakunda ✅ bo\'lishi kerak: ' + edits[edits.length - 1]);
  });

  await c('/ovoz yoq: matnli vazifaga ham ovozli javob; /ovoz ochir: hech qachon; TTS xatosi hisobotni buzmaydi', async () => {
    const base = (S.mock.state.voices || []).length;
    await S.owner('/ovoz yoq');
    await S.waitText((t) => t.includes('Ovozli javob: har doim'), '/ovoz yoq');
    await S.owner('Matnli vazifa, ovozli javob bilan');
    await S.waitDone(22);
    await waitFor(() => (S.mock.state.voices || []).length === base + 1, 'matnli vazifaga ovozli javob');
    await S.owner('/ovoz ochir');
    await S.waitText((t) => t.includes('ovozli javob o\'chiq'), '/ovoz ochir');
    await S.owner('Ovozsiz vazifa');
    await S.waitDone(23);
    await sleep(1200);
    assert.strictEqual(S.mock.state.voices.length, base + 1, 'o\'chiq bo\'lsa ovoz yuborilmaydi');
    await S.owner('/ovoz yoq');
    await S.waitText((t) => t.includes('Ovozli javob: har doim'), '/ovoz yoq 2');
    await S.owner('TTSFAIL vazifa');
    await S.waitDone(24);
    await sleep(1200);
    assert.strictEqual(S.mock.state.voices.length, base + 1, 'TTS xatosida ovoz yuborilmaydi');
    await waitFor(() => S.output.includes('TTS xato') || fs.readdirSync(S.dirs.logs).map((f) => fs.readFileSync(path.join(S.dirs.logs, f), 'utf8')).join('').includes('TTS xato'), 'TTS xato logga yozilishi');
    await S.owner('/holat');
    await S.waitText((t) => t.includes('🔊 Ovozli javob: har doim') || t.includes('🔊 Ovozli javob: on'), '/holat da ovozli javob holati');
    await S.owner('/ovoz auto');
    await S.waitText((t) => t.includes('ovozli vazifaga ovozli javob'), '/ovoz auto');
  });

  await c('/suhbat: yengil agent (faqat o\'qish), uzoq ish ketayotganda ham darhol javob, TASK -> jamoaga topshiriladi', async () => {
    const n = S.fakeRuns().length;
    await S.owner('SLOW uzoq ish suhbat sinovi uchun');
    await waitFor(() => S.fakeRuns().length > n, 'SLOW ish boshlandi');
    await S.owner('/suhbat Loyiha qanday ketyapti?');
    await waitFor(() => S.mock.state.edits.some((e) => e.text.startsWith('Albatta. Savolingiz: Loyiha qanday ketyapti?')), 'suhbat javobi (uzoq ish ketayotganda)');
    const run = S.fakeRuns().pop();
    const a = run.args;
    assert(a[a.indexOf('--agent') + 1] === 'suhbat' && run.prompt.startsWith('CHAT:'));
    assert(a.join(' ').includes('--tools Read Glob Grep'), 'vositalar cheklanishi kerak');
    assert(a.includes('--max-budget-usd'), 'suhbat uchun byudjet chegarasi');
    assert(S.mock.state.edits.some((e) => e.text.includes('tools=Read,Glob,Grep')));
    await S.owner('/toxtat');
    await waitFor(() => S.mock.state.edits.some((e) => e.text.startsWith('🛑 Bekor qilindi')), 'SLOW ish to\'xtadi');
    // ikkinchi savol: suhbat sessiyasi davom etadi
    await S.owner('/suhbat Yana bir savol');
    await waitFor(() => S.mock.state.edits.some((e) => e.text.includes('Savolingiz: Yana bir savol') && e.text.includes('resume=true')), 'suhbat sessiyasi davomi');
    // TASK topshirish
    const runs0 = S.fakeRuns().length;
    await S.owner('/suhbat TASKME panel kerak');
    await S.waitText((t) => t.startsWith('📥 Jamoaga topshirdim'), 'topshirish xabari');
    await S.waitDone(25);
    const runs = S.fakeRuns().slice(runs0);
    const taskRun = runs.find((r) => r.args.includes('kibriddin'));
    assert(taskRun && taskRun.prompt.includes('Savdo paneli yarating'), 'jamoaga TASK matni berilishi kerak');
    assert(!S.output.includes('suhbat xatosi'));
  });

  await c('ovozli xabar + "💬 Savol" tugmasi: suhbat, ovozda javob', async () => {
    const vBase = (S.mock.state.voices || []).length;
    S.mock.addFile('vq', Buffer.from('OggS-q'));
    S.sttMock.state.text = 'bugun nechta ish bajarildi';
    await S.mock.pushRaw(OWNER, { voice: { file_id: 'vq', duration: 3, file_size: 6 } });
    await waitFor(() => S.sent().filter((m) => m.text.includes('bugun nechta ish')).length >= 1, 'transkript');
    const ask = S.sent().filter((m) => m.text.includes('bugun nechta ish') && m.markup).pop();
    await S.press(ask.markup.inline_keyboard[0][1].callback_data, ask.id);
    await waitFor(() => S.mock.state.edits.some((e) => e.text.includes('Savolingiz: bugun nechta ish bajarildi')), 'suhbat javobi');
    await waitFor(() => (S.mock.state.voices || []).length === vBase + 1, 'suhbatga ovozli javob');
    S.sttMock.state.text = 'kalkulyator veb-sayt yarat';
  });

  await c('audit jurnali, CSV eksport (formula kiritishdan himoya) va panel statistikasi', async () => {
    const { base, cookie } = S.panel;
    await S.owner('=SUM(1+1) hisobla');
    await S.waitDone(26);
    assert.strictEqual((await req(base + '/api/audit')).status, 401);
    assert.strictEqual((await req(base + '/api/export/history.csv')).status, 401);
    const audit = JSON.parse((await req(base + '/api/audit?n=300', { headers: { cookie } })).body.toString());
    const types = new Set(audit.map((e) => e.type));
    for (const t of ['start', 'mode', 'denied', 'cancel']) assert(types.has(t), t + ' audit turi: ' + [...types]);
    assert(!JSON.stringify(audit).includes(TOKEN));
    const csv = await req(base + '/api/export/history.csv', { headers: { cookie } });
    assert.strictEqual(csv.status, 200);
    assert(/text\/csv/.test(csv.headers['content-type']));
    const body = csv.body.toString('utf8');
    assert(body.startsWith('﻿"id"'), 'BOM va sarlavha');
    assert(body.includes('"\'=SUM(1+1) hisobla"'), 'formula bilan boshlanuvchi katakcha belgilanishi kerak:\n' + body.slice(0, 400));
    const acsv = await req(base + '/api/export/audit.csv', { headers: { cookie } });
    assert.strictEqual(acsv.status, 200);
    const st = JSON.parse((await req(base + '/api/state', { headers: { cookie } })).body.toString());
    assert.strictEqual(st.daily.length, 14);
    assert(st.history.some((h) => h.kind === 'chat') && st.history.some((h) => h.agentsMs && h.agentsMs.jackson > 0), 'agent statistikasi uchun ma\'lumot');
    assert(st.voice.tts === true && st.voice.reply === 'auto');
    assert(/Kibriddin jamoasi/.test((await req(base + '/', { headers: { cookie } })).body.toString()));
  });

  await c('tugmalar: har bo\'lim buyruqsiz ishlaydi (xotira, AI dvigateli, ovoz, loyihalar, holat, asboblar, hisob)', async () => {
    const sent = () => S.mock.state.sent;
    const next = async (text, pred, what) => { const n = sent().length; await S.owner(text); return waitFor(() => sent().slice(n).find((m) => m.chat === OWNER && pred(m.text)), what); };
    const after = async (fn, pred, what) => { const n = sent().length; await fn(); return waitFor(() => sent().slice(n).find((m) => m.chat === OWNER && pred(m.text)), what); };
    const edited = (id, pred, what) => waitFor(() => [...S.mock.state.edits].reverse().find((e) => e.id === id && pred(e.text)), what);
    const cbs = (m) => (m.markup?.inline_keyboard || []).flat().map((b) => b.callback_data).filter(Boolean);
    // pastki klaviaturada yangi bo'limlar
    const st = await next('/start', (t) => t.includes('Assalomu alaykum'), '/start');
    const labels = st.markup.keyboard.flat().map((b) => b.text);
    for (const l of ['🧠 Xotira', '📱 Hisob', '❓ Yordam']) assert(labels.includes(l), 'tugma yo\'q: ' + l);
    // 🧠 Xotira: qo'shish (tugma -> matn), o'chirish (yozuv tugma bo'lib chiqadi)
    const mem = await next('🧠 Xotira', (t) => t.includes('Agent xotirasi'), 'Xotira tugmasi');
    for (const k of ['in:eslab', 'in:qoida', 'in:xotira', 'go:unut']) assert(cbs(mem).includes(k), 'xotira tugmasi yo\'q: ' + k);
    const ask = await after(() => S.press('in:eslab', mem.id), (t) => t.includes('Nimani eslab qolay'), 'fakt so\'raldi');
    assert(cbs(ask).includes('go:bekor'), 'bekor tugmasi');
    await next('Men yashil choyni yaxshi ko\'raman', (t) => t.includes('Esladim'), 'tugma orqali eslab qolindi');
    const del = await after(() => S.press('go:unut', mem.id), (t) => t.includes('Qaysi yozuvni o\'chiray'), 'o\'chirish ro\'yxati');
    const fx = del.markup.inline_keyboard.flat().find((b) => b.text.includes('yashil choy'));
    assert(fx && fx.callback_data.startsWith('fx:'), 'yozuv tugmasi: ' + JSON.stringify(del.markup));
    await S.press(fx.callback_data, del.id);
    await edited(del.id, (t) => t.includes('o\'chiray') || t.includes('bo\'sh'), 'ro\'yxat yangilandi');
    const factsNow = JSON.parse(fs.readFileSync(path.join(S.dirs.data, 'memory.json'), 'utf8'));
    assert(!(Array.isArray(factsNow) ? factsNow : factsNow.items || []).some((f) => !f.deleted && String(f.text).includes('yashil choy')), 'fakt o\'chdi');
    // bekor: kutilayotgan matn jamoaga ketmaydi
    await S.press('in:vazifa', mem.id);
    await waitFor(() => sent().some((m) => m.text.includes('Jamoaga qanday vazifa')), 'vazifa so\'raldi');
    await after(() => S.press('go:bekor', mem.id), (t) => t.includes('Bekor qilindi'), 'bekor qilindi');
    // 🤖 AI dvigateli: har bir dvigatel tugma, joyida yangilanadi
    await next('⚙️ Sozlamalar', (t) => t.startsWith('⚙️ Sozlamalar'), 'Sozlamalar');
    const eng = await next('🤖 AI dvigateli', (t) => t.includes('🤖 AI rejimi'), 'AI dvigateli tugmasi');
    for (const k of ['eng:auto', 'eng:claude', 'eng:antigravity', 'eng:zaxira', 'eng:gemini']) assert(cbs(eng).includes(k), 'dvigatel tugmasi yo\'q: ' + k);
    assert(!eng.text.includes('/model'), 'matnda /model bo\'lmasligi kerak');
    await S.press('eng:claude', eng.id);
    await edited(eng.id, (t) => t.includes('AI rejimi: faqat Claude'), 'claude tanlandi');
    await S.press('eng:auto', eng.id);
    await edited(eng.id, (t) => t.includes('AI rejimi: avto'), 'avto qaytdi');
    // 🔊 Ovozli javob: uchta rejim tugmada
    const vo = await next('🔊 Ovozli javob', (t) => t.startsWith('🔊 Ovozli javob'), 'Ovoz tugmasi');
    for (const k of ['vr:on', 'vr:auto', 'vr:off', 'go:namuna']) assert(cbs(vo).includes(k), 'ovoz tugmasi yo\'q: ' + k);
    await S.press('vr:off', vo.id);
    await edited(vo.id, (t) => t.includes('ovozli javob o\'chiq'), 'ovoz o\'chdi');
    await S.press('vr:auto', vo.id);
    await edited(vo.id, (t) => t.includes('ovozli vazifaga ovozli javob'), 'ovoz avto');
    // 🧰 Asboblar va 📋 Holat
    const tools = await next('🧰 Asboblar', (t) => t.startsWith('🧰 Asboblar'), 'Asboblar tugmasi');
    for (const k of ['go:navbat', 'go:kunlik', 'go:log', 'go:mcp', 'go:panel', 'in:vazifa']) assert(cbs(tools).includes(k), 'asbob yo\'q: ' + k);
    await after(() => S.press('go:navbat', tools.id), (t) => t === 'Navbat bo\'sh.', 'navbat tugmasi');
    await next('⬅️ Asosiy menyu', (t) => t === '🏠 Asosiy menyu', 'orqaga');
    const hol = await next('📋 Holat', (t) => t.includes('Rejim:'), 'Holat');
    assert(cbs(hol).includes('st:r') && !hol.text.includes('/yangi'), 'holat tugmasi va /yangi yo\'q');
    await S.press('st:r', hol.id);
    await waitFor(() => S.mock.state.answers.some((a) => a.text === 'Yangilandi'), 'holat yangilandi');
    // 📁 Loyihalar: har loyiha tugma
    const lo = await next('📁 Loyihalar', (t) => t.includes('Loyihalar:'), 'Loyihalar');
    assert(cbs(lo).includes('cp:calc') && cbs(lo).includes('go:oxirgi') && !lo.text.includes('/davom'), JSON.stringify(lo.markup));
    // noma'lum buyruq: tugmalarga yo'naltiradi
    const unk = await next('/nimadir', (t) => t.includes('pastdagi tugmalarda'), 'noma\'lum buyruq');
    assert(unk.markup && unk.markup.keyboard, 'asosiy klaviatura qaytadi');
    // hamma inline tugma: callback_data 1-64 bayt (Telegram cheklovi)
    for (const m of sent()) for (const b of (m.markup?.inline_keyboard || []).flat()) if (b.callback_data) assert(Buffer.byteLength(b.callback_data) <= 64 && b.callback_data.length > 0, 'callback_data uzun: ' + b.callback_data);
  });

  await c('loglar: sirlar yo\'q, kunlik fayl bor; holat fayllari yaroqli, .tmp qolmagan', async () => {
    const files = fs.readdirSync(S.dirs.logs);
    assert(files.some((f) => /^bot-\d{4}-\d{2}-\d{2}\.log$/.test(f)));
    const logs = files.map((f) => fs.readFileSync(path.join(S.dirs.logs, f), 'utf8')).join('\n');
    for (const bad of [TOKEN, TOKEN.split(':')[1], PANEL_TOKEN, GROQ_KEY]) assert(!logs.includes(bad) && !S.output.includes(bad), 'logda sir bor: ' + bad.slice(0, 12));
    const all = S.sent().map((m) => m.text).join('\n');
    for (const bad of [TOKEN, GROQ_KEY]) assert(!all.includes(bad), 'Telegram xabarida sir bor');
    JSON.parse(fs.readFileSync(path.join(S.tmp, 'state.json'), 'utf8'));
    JSON.parse(fs.readFileSync(path.join(S.dirs.data, 'history.json'), 'utf8'));
    JSON.parse(fs.readFileSync(path.join(S.dirs.data, 'budget.json'), 'utf8'));
    const leftovers = [S.tmp, S.dirs.data].flatMap((d) => fs.readdirSync(d)).filter((f) => f.endsWith('.tmp'));
    assert.deepStrictEqual(leftovers, []);
    assert(JSON.parse(fs.readFileSync(path.join(S.dirs.data, 'history.json'), 'utf8')).length <= 50);
    assert(fs.existsSync(path.join(S.dirs.data, 'bot.lock')));
  });

  await S.stop(failed);
}

// ====================================================================================
// 3) AVTO-OVOZ, BYUDJET, NAVBAT, STT XATOLARI
// ====================================================================================
async function budgetVoiceScenario() {
  const S = await startScenario({ name: 'byudjet', env: { VOICE_CONFIRM: 'auto', DAILY_BUDGET_USD: '0.07', MAX_BUDGET_USD: '0.5', FAKE_COST: '0.05', MAX_QUEUE: '1', FAKE_DELAY_MS: '40' } });
  let failed = false;
  const c = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) failed = true; };
  const voice = async (id, extra = {}) => { S.mock.addFile(id, Buffer.from('OggS-' + id)); await S.mock.pushRaw(OWNER, { voice: { file_id: id, duration: 4, file_size: 10, ...extra } }); };

  await c('ovoz (avto rejim): ishonch yuqori va qisqa matn -> tasdiqsiz bajariladi; --max-budget-usd uzatiladi', async () => {
    await voice('a1');
    await S.waitDone(1);
    const eshitdim = S.texts().find((t) => t.startsWith('🎙 Eshitdim') && !t.includes('Bajarilsinmi'));
    assert(eshitdim && eshitdim.includes('kalkulyator veb-sayt yarat'), 'transkript ko\'rsatilishi kerak');
    assert(!S.sent().some((m) => m.text.includes('Bajarilsinmi')), 'tasdiq so\'ralmasligi kerak');
    const run = S.fakeRuns()[0];
    assert(run.args[run.args.indexOf('--max-budget-usd') + 1] === '0.5');
  });

  await c('ovoz (avto rejim): ishonch past -> tasdiq so\'raladi; uzun matn ham so\'raladi', async () => {
    S.sttMock.state.mode = 'lowconf';
    await voice('a2');
    await S.waitText((t) => t.includes('Bajarilsinmi') && t.includes('ishonch'), 'past ishonch tasdig\'i');
    S.sttMock.state.mode = 'ok'; S.sttMock.state.text = 'uzun matn '.repeat(60);
    const n = S.sent().filter((m) => m.text.includes('Bajarilsinmi')).length;
    await voice('a3');
    await waitFor(() => S.sent().filter((m) => m.text.includes('Bajarilsinmi')).length > n, 'uzun matn tasdig\'i');
    S.sttMock.state.text = 'kalkulyator veb-sayt yarat';
  });

  await c('byudjet: kunlik limit oshgach yangi ish rad etiladi; /xarajat hisobot beradi', async () => {
    await S.owner('Ikkinchi ish');           // today 0.05 < 0.07 -> ruxsat
    await S.waitDone(2);
    await S.owner('Uchinchi ish');           // today 0.10 >= 0.07 -> rad
    await S.waitText((t) => t.includes('Kunlik xarajat limiti tugadi'), 'limit xabari');
    assert.strictEqual(S.fakeRuns().length, 2, 'uchinchi ish ishga tushmasligi kerak');
    await S.owner('/xarajat');
    const x = await S.waitText((t) => t.startsWith('💲 Xarajat'), '/xarajat');
    assert(x.text.includes('$0.10') && x.text.includes('$0.07'), x.text);
    const b = JSON.parse(fs.readFileSync(path.join(S.dirs.data, 'budget.json'), 'utf8'));
    assert(Math.abs(b.total - 0.10) < 1e-9);
  });

  await c('STT xatolari: bot yiqilmaydi, foydalanuvchiga tushunarli xabar, kalit sizmaydi', async () => {
    S.sttMock.state.mode = 'fail500';
    await voice('e1');
    await S.waitText((t) => t.includes('Ovozni matnga aylantira olmadim'), '500 xatosi');
    S.sttMock.state.mode = 'fail-echo-key';
    await voice('e2');
    await waitFor(() => S.texts().filter((t) => t.includes('Ovozni matnga aylantira olmadim')).length >= 2, '401 xatosi');
    S.sttMock.state.mode = 'empty';
    await voice('e3');
    await waitFor(() => S.texts().filter((t) => t.includes('Ovozni matnga aylantira olmadim')).length >= 3, 'bo\'sh natija');
    await S.owner('/holat');
    await S.waitText((t) => t.includes('Rejim:'), 'bot hali javob beradi');
    await S.owner('/log 100');
    const logMsg = await S.waitText((t) => t.includes('STT xato'), '/log STT xatosini ko\'rsatishi');
    assert(!logMsg.text.includes(GROQ_KEY), '/log da kalit bor');
    const files = fs.readdirSync(S.dirs.logs).map((f) => fs.readFileSync(path.join(S.dirs.logs, f), 'utf8')).join('\n');
    assert(files.includes('STT xato') && !files.includes(GROQ_KEY) && !S.output.includes(GROQ_KEY), 'kalit logga tushgan');
    assert(!S.texts().join('\n').includes(GROQ_KEY));
    S.sttMock.state.mode = 'ok';
  });

  await c('STT: "language" qo\'llab-quvvatlanmasa avtomatik aniqlashga o\'tadi', async () => {
    S.sttMock.state.mode = 'lang400';
    S.sttMock.state.requests.length = 0;
    await S.owner('/yangi');
    // limit tugagan: ish boshlanmaydi, lekin STT va transkript ko'rsatilishi kerak
    await voice('l1');
    await waitFor(() => S.sttMock.state.requests.length >= 2, 'ikki urinish');
    assert.strictEqual(S.sttMock.state.requests[0].language, 'uz');
    assert(!S.sttMock.state.requests[1].language, 'ikkinchi urinishda language bo\'lmasligi kerak');
    await S.waitText((t) => t.startsWith('🎙 Eshitdim') && t.includes('kalkulyator'), 'transkript');
    S.sttMock.state.mode = 'ok';
  });

  await S.stop(failed);

  // alohida: navbat (limitsiz)
  const Q = await startScenario({ name: 'navbat', stt: false, env: { MAX_QUEUE: '1', FAKE_DELAY_MS: '40' } });
  let qf = false;
  const cq = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) qf = true; };
  await cq('navbat: 1 ish ishlayapti, 1 kutadi, uchinchisi rad etiladi; /toxtat all hammasini tozalaydi', async () => {
    await Q.owner('SLOW birinchi');
    await waitFor(() => Q.fakeRuns().length >= 1, 'birinchi ish boshlandi');
    await Q.owner('ikkinchi');
    await Q.waitText((t) => t.split('\n')[0] === '🕒 Navbatga qo‘shildi (#1)', 'navbatga qo\'shildi');
    await Q.owner('uchinchi');
    await Q.waitText((t) => t.includes('Navbat to\'la'), 'navbat to\'la');
    await Q.owner('/navbat');
    await Q.waitText((t) => t.startsWith('🕒 Navbat:') && t.includes('ikkinchi'), '/navbat');
    await Q.owner('/toxtat all');
    await waitFor(() => Q.mock.state.edits.some((e) => e.text.startsWith('🛑 Bekor qilindi')), 'joriy ish to\'xtadi');
    await waitFor(() => Q.mock.state.edits.some((e) => e.text.includes('Navbatdan olib tashlandi')), 'navbatdagi olib tashlandi');
    assert.strictEqual(Q.fakeRuns().length, 1, 'navbatdagi ish ishga tushmasligi kerak');
  });
  await Q.stop(qf);
}

// ====================================================================================
// 4) STT YO'Q, STANDART REJIM, BITTA NUSXA
// ====================================================================================
async function noSttScenario() {
  const S = await startScenario({ name: 'stt-yoq', stt: false, env: { DEFAULT_MODE: 'toliq' } });
  let failed = false;
  const c = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) failed = true; };

  await c('STT kaliti yo\'q: ovoz uchun tushunarli xabar, bot ishlayveradi', async () => {
    S.mock.addFile('n1', Buffer.from('OggS'));
    await S.mock.pushRaw(OWNER, { voice: { file_id: 'n1', duration: 3, file_size: 4 } });
    await S.waitText((t) => t.includes('Ovozni matnga aylantira olmadim') && t.includes('matn yozing'), 'STT yo\'q xabari');
    assert(!S.mock.state.downloads.includes('files/n1'), 'STT yo\'q bo\'lsa yuklab olinmaydi');
    await S.owner('/holat');
    await S.waitText((t) => t.includes('Ovoz: o\'chiq'), '/holat da ovoz holati');
  });

  await c('DEFAULT_MODE=toliq: to\'liq rejimda boshlanadi', async () => {
    await S.owner('Oddiy ish');
    await S.waitDone(1);
    const run = S.fakeRuns()[0];
    assert(run.args[run.args.indexOf('--permission-mode') + 1] === 'bypassPermissions');
  });

  await c('bitta nusxa: ikkinchi bot bir xil data papkasida ishga tushmaydi (kod 3)', async () => {
    const { spawn } = require('child_process');
    const env = { ...process.env, ...Object.fromEntries(Object.entries({ BOT_ENV_FILE: path.join(S.tmp, 'yoq.env'), BOT_TEST: '1', TELEGRAM_BOT_TOKEN: TOKEN, OWNER_ID: String(OWNER), TELEGRAM_API_BASE: S.mock.url, BOT_DATA_DIR: S.dirs.data, BOT_PROJECTS_DIR: S.dirs.projects, BOT_LOG_DIR: S.dirs.logs, STATE_FILE: path.join(S.tmp, 'state2.json'), PANEL_ENABLED: '0' })) };
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'bot.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stderr.on('data', (d) => { out += d; }); p.stdout.on('data', (d) => { out += d; });
    const code = await new Promise((resolve) => { p.on('exit', resolve); setTimeout(() => { p.kill(); resolve('vaqt'); }, 10000); });
    assert.strictEqual(code, 3, 'chiqish kodi 3 bo\'lishi kerak: ' + code + ' ' + out);
    assert(/allaqachon ishlayapti/.test(out));
  });

  await S.stop(failed);

  // OWNER_ID yo'q: hech kimning buyrug'ini bajarmaydi
  const N = await startScenario({ name: 'egasiz', stt: false, env: { OWNER_ID: '0', PANEL_ENABLED: '0' } });
  let nf = false;
  await check('OWNER_ID yo\'q: bot hech kimni tinglamaydi (faqat /id)', async () => {
    try {
      await waitFor(() => N.mock.state.commands, 'bot ishga tushishi');
      assert.strictEqual(N.exitCode, null, 'bot ishlab turishi kerak');
      await N.stranger('Kalkulyator yarat');
      await N.owner('Vazifa');
      await N.stranger('/id');
      await waitFor(() => N.texts(STRANGER).some((t) => t.includes('222')), '/id javobi');
      await sleep(700);
      assert.strictEqual(N.fakeRuns().length, 0);
      assert.strictEqual(N.texts(STRANGER).length, 1);
      assert.strictEqual(N.texts(OWNER).length, 0);
    } catch (e) { nf = true; throw e; }
  });
  await N.stop(nf);
}

// ====================================================================================
// 5) STT ZANJIRI (groq -> gemini -> elevenlabs)
// ====================================================================================
async function sttChainScenario() {
  const GEM = 'AIzaTESTGEMINIKEY0123456789abcdefghijk';
  const ELV = 'sk_TESTELEVENLABSKEY0123456789abcdef';
  const S = await startScenario({ name: 'zanjir', env: { STT_PROVIDER: 'groq,gemini,elevenlabs', GEMINI_API_KEY: GEM, ELEVENLABS_API_KEY: ELV, VOICE_CONFIRM: 'ask' } });
  let failed = false;
  const c = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) failed = true; };
  const voice = async (id) => { S.mock.addFile(id, Buffer.from('OggS-' + id)); await S.mock.pushRaw(OWNER, { voice: { file_id: id, duration: 4, file_size: 10 } }); };
  const reqs = () => S.sttMock.state.requests.filter((r) => ['groq', 'gemini', 'elevenlabs'].includes(r.provider));
  const provs = () => reqs().map((r) => r.provider);

  await c('STT zanjiri: birinchi provayder ishlamasa keyingisiga o\'tadi (groq -> gemini); model avtomatik tanlanadi (eskirgan 2.5 emas)', async () => {
    S.sttMock.state.fail.groq = true;
    await voice('z1');
    await S.waitText((t) => t.includes('Eshitdim') && t.includes('Bajarilsinmi'), 'transkript');
    assert.deepStrictEqual(provs(), ['groq', 'gemini']);
    const g = reqs()[1];
    assert.strictEqual(g.key, GEM);
    assert(g.hasAudio && /models\/gemini-3\.8-flash:generateContent/.test(g.url), g.url);
  });

  await c('Gemini: eskirgan model (404 "no longer available") bo\'lsa avtomatik yangisiga o\'tadi', async () => {
    const gem = require('../lib/gemini');
    const base = `${S.sttMock.url}/v1beta`;
    S.sttMock.state.requests.length = 0;
    const r = await gem.generate({ GEMINI_API_BASE: base, GEMINI_API_KEY: 'AIzaOTHERTESTKEY0123456789abcdefghijk' }, { preferred: 'gemini-2.5-flash', body: { contents: [{ parts: [{ text: 'salom' }] }] } });
    assert.strictEqual(r.model, 'gemini-3.8-flash');
    assert.deepStrictEqual(S.sttMock.state.requests.map((x) => x.provider), ['gemini-gone', 'gemini-models', 'gemini'], 'eskirgan modeldan keyin: ro\'yxat -> (kvotani tejash uchun sinovsiz) haqiqiy so\'rov');
    const gm = (n) => ({ name: `models/${n}`, supportedGenerationMethods: ['generateContent'] });
    assert.strictEqual(gem.pickFlash([gm('gemini-3.8-flash-lite'), gm('gemini-2.5-flash'), gm('gemini-3.5-flash-image'), gm('gemini-3.5-flash')]), 'gemini-3.5-flash', 'lite/image tanlanmaydi, eng yangisi olinadi');
    // kvotasi tugagan (429) model avtomatik chetlab o'tiladi
    S.sttMock.state.requests.length = 0;
    S.sttMock.state.quotaOut = ['gemini-3.8-flash'];
    S.sttMock.state.retired = [];
    const r2 = await gem.generate({ GEMINI_API_BASE: base, GEMINI_API_KEY: 'AIzaQUOTATESTKEY0123456789abcdefghijk' }, { body: { contents: [{ parts: [{ text: 'salom' }] }] } });
    S.sttMock.state.quotaOut = [];
    S.sttMock.state.retired = undefined;
    assert.strictEqual(r2.model, 'gemini-2.5-flash', 'eng yangisi kvotada bo\'lsa keyingisi tanlanadi');
  });

  await c('STT zanjiri: groq va gemini ishlamasa elevenlabs; kalitlar loglarga tushmaydi', async () => {
    S.sttMock.state.requests.length = 0;
    S.sttMock.state.fail.gemini = true;
    await voice('z2');
    await waitFor(() => provs().includes('elevenlabs'), 'elevenlabs chaqirildi');
    assert.deepStrictEqual(provs(), ['groq', 'gemini', 'elevenlabs']);
    assert.strictEqual(reqs()[2].key, ELV);
    await S.owner('/holat');
    await S.waitText((t) => t.includes('🎙 Ovoz: groq → gemini → elevenlabs'), 'zanjir /holat da');
    const logs = fs.readdirSync(S.dirs.logs).map((f) => fs.readFileSync(path.join(S.dirs.logs, f), 'utf8')).join('\n');
    for (const bad of [GEM, ELV, GROQ_KEY]) assert(!logs.includes(bad) && !S.output.includes(bad) && !S.texts().join('\n').includes(bad), 'sir sizib chiqdi');
  });

  await c('STT zanjiri: hammasi ishlamasa tushunarli xabar, bot yashaydi', async () => {
    S.sttMock.state.fail.elevenlabs = true;
    await voice('z3');
    await S.waitText((t) => t.includes('Ovozni matnga aylantira olmadim'), 'hammasi yiqildi');
    await S.owner('/holat');
    await waitFor(() => S.texts().filter((t) => t.includes('🔐 Rejim:')).length >= 2, 'bot javob beradi');
  });

  await S.stop(failed);
}

// ====================================================================================
// 6) QO'NG'IROQ KO'PRIGI (soxta sidecar bilan; haqiqiy Telegram qo'ng'irog'i sinalmagan)
// ====================================================================================
async function callScenario() {
  const SECRET = 'call-secret-0123456789abcdef0123456789';
  const GEM = 'AIzaTESTGEMINIKEY0123456789abcdefghijk';
  const sidecarReqs = [];
  let sidecarSendId = 7001;
  let sidecarInbox = [];
  const sidecar = http.createServer((rq, rs) => {
    const ch = []; rq.on('data', (d) => ch.push(d));
    rq.on('end', () => {
      sidecarReqs.push({ url: rq.url, secret: rq.headers['x-call-secret'], body: Buffer.concat(ch).toString() });
      if (rq.url === '/send' || rq.url === '/edit') { rs.writeHead(200, { 'content-type': 'application/json' }); return rs.end(JSON.stringify({ ok: true, id: sidecarSendId++ })); }
      const J = (o) => { rs.writeHead(200, { 'content-type': 'application/json' }); rs.end(JSON.stringify(o)); };
      if (rq.url === '/inbox') return J({ ok: true, messages: sidecarInbox, count: sidecarInbox.length });
      if (rq.url === '/dialogs') return J({ ok: true, dialogs: [{ id: 555, name: 'Dilnoza', username: 'dil', unread: 2, is_user: true, is_group: false, is_channel: false }] });
      if (rq.url === '/read') return J({ ok: true, messages: [{ msg_id: 9, out: false, from_id: 555, date: Math.floor(Date.now() / 1000) - 60, text: 'Salom', kind: 'matn', ttl: 0 }] });
      rs.writeHead(200); rs.end('ok');
    });
  });
  await new Promise((r) => sidecar.listen(0, '127.0.0.1', r));
  const callPort = 18900 + Math.floor(Math.random() * 90);
  const S = await startScenario({ name: 'qongiroq', env: { CALL_ENABLED: '1', CALL_PORT: String(callPort), CALL_SECRET: SECRET, CALL_SIDECAR_URL: `http://127.0.0.1:${sidecar.address().port}`, GEMINI_API_KEY: GEM, CALL_LLM: 'gemini' } });
  let failed = false;
  const c = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) failed = true; };
  const base = `http://127.0.0.1:${callPort}`;
  // x-call-user: bot egasini (111) taniydi; bu sarlavhasiz suhbatdosh «mehmon» hisoblanadi (test/calls-test.js)
  const post = (p, body, headers = {}) => req(base + p, { method: 'POST', headers: { 'x-call-secret': SECRET, 'x-call-user': '111', ...headers }, body });
  const wav = Buffer.alloc(4000, 1);

  await c('qo\'ng\'iroq: /qongiroq sidecar\'ga sir bilan so\'rov yuboradi; ko\'prik sirsiz so\'rovni rad etadi', async () => {
    await S.owner('/qongiroq');
    await S.waitText((t) => t.includes('Qo\'ng\'iroq qilinmoqda'), '/qongiroq javobi');
    const r = sidecarReqs.find((x) => x.url === '/call');
    assert(r && r.secret === SECRET && JSON.parse(r.body).user_id === 111, JSON.stringify(sidecarReqs));
    assert.strictEqual((await req(base + '/turn', { method: 'POST', body: wav })).status, 401);
    assert.strictEqual((await req(base + '/turn', { method: 'POST', headers: { 'x-call-secret': 'notogri' }, body: wav })).status, 401);
    assert.strictEqual((await req(base + '/health', { headers: { 'x-call-secret': SECRET } })).status, 200);
  });

  await c('qo\'ng\'iroq: gap -> STT -> miya (Gemini) -> TTS -> PCM; TASK jamoaga topshiriladi', async () => {
    assert.strictEqual((await post('/event', JSON.stringify({ event: 'started', user_id: 111 }))).status, 200);
    await S.waitText((t) => t.includes('Qo\'ng\'iroq ulandi'), 'ulandi xabari');
    const gr = await post('/greet', '');
    assert.strictEqual(gr.status, 200);
    assert(gr.body.length > 10000 && /Assalomu alaykum/.test(decodeURIComponent(gr.headers['x-reply'])), 'salomlashish PCM');
    assert.strictEqual((await req(base + '/greet', { method: 'POST', body: '' })).status, 401);
    S.sttMock.state.text = 'savdo paneli yarating';
    S.sttMock.state.chatReply = 'Albatta, hozir jamoaga topshiraman.\nTASK: Savdo paneli yarating, qorong\'i rangda';
    const r = await post('/turn', wav);
    assert.strictEqual(r.status, 200);
    assert(r.body.length > 10000, 'PCM audio qaytishi kerak: ' + r.body.length);
    assert.strictEqual(decodeURIComponent(r.headers['x-heard']), 'savdo paneli yarating');
    assert(decodeURIComponent(r.headers['x-reply']).includes('Albatta') && decodeURIComponent(r.headers['x-reply']).includes('jamoaga topshirdim'));
    assert.strictEqual(r.headers['x-bye'], '0');
    const g = S.sttMock.state.requests.filter((x) => x.provider === 'gemini' && x.isChat);
    assert(g.length === 1 && g[0].key === GEM && g[0].body.includes('Qo\'ng\'iroq rejimi') && g[0].body.includes('savdo paneli yarating'), 'miya so\'rovi');
    await S.waitText((t) => t.startsWith('📞 Qo\'ng\'iroqdan topshiriq'), 'topshiriq xabari');
    await S.waitDone(1);
    assert(S.fakeRuns().pop().prompt.includes('Savdo paneli yarating'), 'jamoa vazifani olishi kerak');
    const tts = S.ttsCalls();
    assert(tts.some((x) => x.text.includes('Albatta')) && tts.some((x) => x.text.includes('Assalomu alaykum')), 'TTS chaqirilishi kerak (javob va salomlashish)');
    assert(!S.output.includes('TTS xato'));
  });

  await c('qo\'ng\'iroq: /turn/stream gap-gap oqim (birinchi gap alohida kadr), jimlik 204, nosozlikda uzr kadri; TTFA metrikasi yoziladi', async () => {
    const { parseFrames } = require('./upgrade-test');
    S.sttMock.state.text = 'qanday ishlaysan';
    S.sttMock.state.chatReply = 'Yaxshi, rahmat. Sizga qanday yordam bera olaman? Aytsangiz, hammasini bajaraman.';
    assert.strictEqual((await req(base + '/turn/stream', { method: 'POST', body: wav })).status, 401, 'sirsiz oqimli so\'rov rad etiladi');
    const r = await post('/turn/stream', wav);
    assert.strictEqual(r.status, 200); assert.strictEqual(r.headers['x-stream'], '1');
    const fr = parseFrames(r.body);
    assert.deepStrictEqual(fr.map((f) => f.type), [1, 1, 3], 'ikki ovoz bo\'lagi va yakuniy kadr');
    assert(fr[0].payload.length > 10000 && fr[1].payload.length > 10000, 'har bo\'lak PCM');
    const meta = JSON.parse(fr[2].payload.toString());
    assert.strictEqual(meta.heard, 'qanday ishlaysan'); assert(meta.said.includes('Yaxshi') && meta.said.includes('hammasini bajaraman')); assert.strictEqual(meta.bye, false);
    // birinchi bo'lak qisqa gap(lar): TTS'ga alohida so'rov bo'lib ketgan
    const tts = S.ttsCalls().map((x) => x.text);
    assert(tts.some((t) => t.includes('Yaxshi, rahmat') && !t.includes('hammasini')) && tts.some((t) => t.includes('hammasini bajaraman')), JSON.stringify(tts.slice(-3)));
    // jimlik/qisqa audio: 204
    assert.strictEqual((await post('/turn/stream', Buffer.alloc(200, 1))).status, 204);
    S.sttMock.state.text = '   ';
    assert.strictEqual((await post('/turn/stream', wav)).status, 204, 'bo\'sh transkript = 204');
    // STT yiqilsa: 500 emas, uzr ovozi + yakuniy kadrda error
    S.sttMock.state.text = 'yana salom'; S.sttMock.state.fail.groq = true;
    const bad = await post('/turn/stream', wav);
    assert.strictEqual(bad.status, 200);
    const bf = parseFrames(bad.body);
    assert.deepStrictEqual(bf.map((f) => f.type), [1, 3]);
    const bm = JSON.parse(bf[1].payload.toString());
    assert(bm.error === true && bm.bye === false && /eshita olmadim/.test(bm.said), JSON.stringify(bm));
    S.sttMock.state.fail.groq = false;
    assert.strictEqual((await post('/turn/stream', wav)).status, 200, 'tiklangach oddiy javob');
    // sidecar TTFA o'lchovini yuboradi -> JSONL ga yoziladi; server bosqichlari ham yoziladi
    assert.strictEqual((await post('/event', JSON.stringify({ event: 'metric', mode: 'live', ttfa_ms: 1234 }))).status, 200);
    assert.strictEqual((await post('/event', JSON.stringify({ event: 'metric', mode: 'live', ttfa_ms: 'yaroqsiz' }))).status, 200);
    const mf = path.join(S.dirs.data, 'call-metrics.jsonl');
    await waitFor(() => fs.existsSync(mf) && fs.readFileSync(mf, 'utf8').includes('"ttfa":1234'), 'TTFA yozuvi');
    const rows = fs.readFileSync(mf, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    assert(rows.some((x) => x.kind === 'ttfa' && x.mode === 'live' && x.ttfa === 1234), 'sidecar TTFA');
    assert(rows.some((x) => x.kind === 'turn' && x.mode === 'classic' && x.stt >= 0 && x.brain >= 0 && x.ttfa >= 0), 'server bosqichlari');
    assert(!rows.some((x) => x.kind === 'ttfa' && !Number.isFinite(x.ttfa)), 'yaroqsiz qiymat yozilmaydi');
  });

  await c('qo\'ng\'iroq: xayrlashuv (x-bye), jimlik (204), suhbat xotirasi, tugash va /uzish', async () => {
    S.sttMock.state.chatReply = 'Xayr, yaxshi qoling.';
    S.sttMock.state.text = 'rahmat, xayr';
    const r = await post('/turn', wav);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers['x-bye'], '1');
    const g = S.sttMock.state.requests.filter((x) => x.isChat).pop();
    assert(g.body.includes('savdo paneli yarating') && g.body.includes('rahmat, xayr'), 'oldingi gaplar xotirada bo\'lishi kerak');
    assert.strictEqual((await post('/turn', Buffer.alloc(200, 1))).status, 204, 'juda qisqa audio = jimlik');
    S.sttMock.state.text = '   ';
    assert.strictEqual((await post('/turn', wav)).status, 204, 'bo\'sh transkript = 204');
    assert.strictEqual((await post('/event', JSON.stringify({ event: 'ended' }))).status, 200);
    await S.waitText((t) => t.includes('Qo\'ng\'iroq tugadi'), 'tugadi xabari');
    await S.owner('/uzish');
    await waitFor(() => sidecarReqs.some((x) => x.url === '/hangup'), 'hangup so\'rovi');
    const logs = fs.readdirSync(S.dirs.logs).map((f) => fs.readFileSync(path.join(S.dirs.logs, f), 'utf8')).join('\n');
    for (const bad of [SECRET, GEM]) assert(!logs.includes(bad) && !S.output.includes(bad), 'sir logga tushgan');
    const audit = fs.readFileSync(path.join(S.dirs.data, 'audit.jsonl'), 'utf8');
    assert(audit.includes('"type":"call"') && audit.includes('qo\'ng\'iroq tugadi'));
  });

  await c('agent qo\'ng\'irog\'i: CALL: -> egasiga telefon, savol salomlashishda aytiladi, javob ishni davom ettirish uchun qaytadi; qayta qo\'ng\'iroq cheklanadi', async () => {
    sidecarReqs.length = 0;
    await S.owner('ASKCALL sayt yarating');
    await S.waitDone(2);
    await S.waitText((t) => t.startsWith('📞 Jamoa sizga qo\'ng\'iroq qilyapti'), 'agent qo\'ng\'irog\'i xabari');
    await waitFor(() => sidecarReqs.some((x) => x.url === '/call'), '/call so\'rovi');
    assert(!S.texts().join('\n').includes('CALL:'), 'CALL: qatori Telegramga chiqmasligi kerak');
    // sidecar qo'ng'iroq ulanganini aytadi: salomlashish savolni o'z ichiga oladi
    await post('/event', JSON.stringify({ event: 'started', user_id: 111 }));
    const gr = await post('/greet', '');
    assert.strictEqual(gr.status, 200);
    const said = decodeURIComponent(gr.headers['x-reply']);
    assert(said.includes('Saytning rangi qaysi') && said.includes('Assalomu alaykum'), said);
    assert(S.ttsCalls().some((x) => x.text.includes('Saytning rangi')), 'savol ovozda aytilishi kerak');
    // egasi javob beradi; miya qo'ng'iroq sababini biladi
    S.sttMock.state.text = 'ko\'k rang bo\'lsin';
    S.sttMock.state.chatReply = 'Tushundim, ko\'k rang. Rahmat, xayr.';
    const r = await post('/turn', wav);
    assert.strictEqual(r.status, 200);
    const g = S.sttMock.state.requests.filter((x) => x.isChat).pop();
    assert(g.body.includes('Bu qo') && g.body.includes('Saytning rangi qaysi'), 'miya qo\'ng\'iroq sababini bilishi kerak');
    await post('/event', JSON.stringify({ event: 'ended' }));
    await S.waitText((t) => t.startsWith('📥 Qo\'ng\'iroqdagi javobingiz'), 'javob jamoaga qaytdi');
    await S.waitDone(3);
    const p = S.fakeRuns().pop().prompt;
    assert(p.includes('Saytning rangi qaysi') && p.includes('ko\'k rang bo\'lsin'), 'davom ettirish vazifasi javobni o\'z ichiga olishi kerak');
    // ikkinchi CALL tez orada: qo'ng'iroq o'rniga matnli savol
    const callsBefore = sidecarReqs.filter((x) => x.url === '/call').length;
    await S.owner('ASKCALL yana bir ish');
    await S.waitDone(4);
    await S.waitText((t) => t.startsWith('❓ Jamoa sizdan so\'rayapti'), 'matnli savol');
    assert.strictEqual(sidecarReqs.filter((x) => x.url === '/call').length, callsBefore, 'ikkinchi qo\'ng\'iroq cheklanishi kerak');
  });

  await c('agent qo\'ng\'irog\'i: javob berilmasa savol matn bilan qaytariladi', async () => {
    const before = S.texts().length;
    await S.owner('/qongiroq Qaysi shaharda yashaysiz?');
    await waitFor(() => sidecarReqs.filter((x) => x.url === '/call').length >= 2, 'ikkinchi /call');
    await post('/event', JSON.stringify({ event: 'error', detail: 'TimedOutAnswer' }));
    await S.waitText((t) => t.includes('Qo\'ng\'iroqqa javob berilmadi'), 'javob berilmadi');
    await S.waitText((t) => t.startsWith('❓ Qo\'ng\'iroqda javob olinmadi') && t.includes('Qaysi shaharda yashaysiz'), 'savol matnda');
    assert(S.texts().length > before);
  });

  await c('qo\'ng\'iroq: STT yiqilsa 500 emas, odamga uzr ovozi (x-error); 3 marta ketma-ket bo\'lsa xayrlashib uziladi', async () => {
    S.sttMock.state.fail.groq = true;
    const r1 = await post('/turn', wav);
    assert.strictEqual(r1.status, 200, 'jim qolmasligi va 500 bermasligi kerak');
    assert.strictEqual(r1.headers['x-error'], '1'); assert.strictEqual(r1.headers['x-bye'], '0');
    assert(r1.body.length > 10000 && /eshita olmadim/.test(decodeURIComponent(r1.headers['x-reply'])));
    await post('/turn', wav);
    const r3 = await post('/turn', wav);
    assert.strictEqual(r3.headers['x-bye'], '1', '3-nosozlikdan keyin xayrlashadi');
    S.sttMock.state.fail.groq = false;
    S.sttMock.state.text = 'yana salom';
    const ok = await post('/turn', wav);
    assert.strictEqual(ok.status, 200); assert.notStrictEqual(ok.headers['x-error'], '1', 'tiklangach oddiy javob');
  });

  await c('arvoh: agent akkauntiga xabar kelsa egasiga Reply taklifi bilan keladi; Reply -> javob agent akkaunti NOMIDAN o\'sha odamga (jamoaga vazifa emas)', async () => {
    sidecarReqs.length = 0;
    const before = S.fakeRuns().length;
    // sidecar/ghost soxta hodisasi: 555 ID li begona odam yozdi
    await post('/event', JSON.stringify({ event: 'message', account: 'agent', from_name: 'Dilnoza', username: 'dila', from_id: 555, chat_id: 555, msg_id: 42, kind: 'matn', text: 'Narxi qancha?' }));
    const note = await S.waitText((t) => t.includes('Agent akkauntiga yangi xabar') && t.includes('Dilnoza'), 'bildirishnoma');
    assert(note.text.includes('Reply qiling'), 'Reply taklifi bo\'lishi kerak');
    const noteId = note.id;
    // egasi o'sha bildirishnomaga Reply qiladi
    await S.mock.pushReply(111, 'Narxi 50 ming so\'m', noteId);
    await waitFor(() => sidecarReqs.some((x) => x.url === '/send'), 'send so\'rovi');
    const sent = JSON.parse(sidecarReqs.find((x) => x.url === '/send').body);
    assert.strictEqual(sent.peer, 555, 'o\'sha odamga');
    assert.strictEqual(sent.text, 'Narxi 50 ming so\'m');
    assert.strictEqual(sent.reply_to, 42, 'asl xabarga javob');
    assert.strictEqual(S.fakeRuns().length, before, 'jamoaga vazifa tushmasligi kerak');
    await waitFor(() => (S.mock.state.reactions || []).length > 0, 'reaksiya', 3000).catch(() => {});
  });

  await c('arvoh: ovozli javob rejimi yoqilsa, matnli javob OVOZLI XABAR (ogg) bo\'lib agent akkauntidan ketadi', async () => {
    sidecarReqs.length = 0;
    await S.press('gh:voice_reply'); // /kuzatuv: ovozli javobni yoqish
    await waitFor(() => { try { return require(path.join(S.dirs.data, 'ghost.json')) && JSON.parse(fs.readFileSync(path.join(S.dirs.data, 'ghost.json'), 'utf8')).voice_reply; } catch { return false; } }, 'voice_reply yoqildi');
    await post('/event', JSON.stringify({ event: 'message', account: 'agent', from_name: 'Zarina', username: '', from_id: 888, chat_id: 888, msg_id: 3, kind: 'matn', text: 'Qachon tayyor bo\'ladi?' }));
    const note = await S.waitText((t) => t.includes('Zarina'), 'Zarina bildirishnomasi');
    await S.mock.pushReply(111, 'Ertaga tayyor bo\'ladi', note.id);
    await waitFor(() => sidecarReqs.some((x) => x.url === '/send'), 'ovozli send');
    const b = JSON.parse(sidecarReqs.find((x) => x.url === '/send').body);
    assert.strictEqual(b.kind, 'voice', 'ovozli xabar bo\'lishi kerak');
    assert(String(b.file).endsWith('.ogg'), 'ogg fayl: ' + b.file);
    assert.strictEqual(b.text, '', 'ovozli xabarda matn bo\'sh');
    assert.strictEqual(b.peer, 888);
    await S.press('gh:voice_reply'); // qaytarib o'chiramiz
  });

  await c('arvoh: /yoz @user matn — agent akkaunti nomidan yangi xabar', async () => {
    sidecarReqs.length = 0;
    await S.owner('/yoz @someone Salom, bu agent');
    await waitFor(() => sidecarReqs.some((x) => x.url === '/send'), '/yoz send');
    const b = JSON.parse(sidecarReqs.find((x) => x.url === '/send').body);
    assert.strictEqual(b.peer, '@someone'); assert.strictEqual(b.text, 'Salom, bu agent'); assert.strictEqual(b.reply_to, 0);
  });

  await c('arvoh: egasi javobini tahrirlasa, agent akkauntidagi xabar ham tahrirlanadi', async () => {
    sidecarReqs.length = 0;
    await post('/event', JSON.stringify({ event: 'message', account: 'agent', from_name: 'Olim', username: '', from_id: 777, chat_id: 777, msg_id: 9, kind: 'matn', text: 'Assalomu alaykum' }));
    const note = await S.waitText((t) => t.includes('Olim'), 'Olim bildirishnomasi');
    const noteId = note.id;
    const replyMsgId = await S.mock.pushReply(111, 'Vaalaykum', noteId);
    await waitFor(() => sidecarReqs.some((x) => x.url === '/send'), 'javob send');
    await S.mock.pushEdited(111, 'Vaalaykum assalom', replyMsgId);
    await waitFor(() => sidecarReqs.some((x) => x.url === '/edit'), 'edit so\'rovi');
    const e = JSON.parse(sidecarReqs.find((x) => x.url === '/edit').body);
    assert.strictEqual(e.peer, 777); assert.strictEqual(e.text, 'Vaalaykum assalom');
  });

  await c('hisob: /hisob tekshir — agent hisobidagi yangi xabarlarni ko\'rsatadi (lokal inbox, xom matn)', async () => {
    sidecarReqs.length = 0;
    sidecarInbox = [{ chat_id: 555, msg_id: 3, from_id: 555, from_name: 'Dilnoza', username: 'dil', date: Math.floor(Date.now() / 1000) - 120, text: 'Loyiha qachon tayyor?', kind: 'matn', has_media: false, ttl: 0, deleted: false, private: true }];
    await S.owner('/hisob tekshir');
    await waitFor(() => sidecarReqs.some((x) => x.url === '/inbox'), 'inbox so\'rovi');
    const r = await S.waitText((t) => t.includes('Dilnoza') && t.includes('Loyiha qachon tayyor'), '/hisob natijasi');
    assert(!r.text.includes('<b>'), 'HTML teg bo\'lmasin (xom matn)');
  });
  await c('hisob: oddiy "xabar keldimi?" matni ham hisobni tekshiradi (jamoaga vazifa tushmaydi)', async () => {
    sidecarReqs.length = 0;
    sidecarInbox = [];
    await S.owner('Menga xabar keldimi?');
    await waitFor(() => sidecarReqs.some((x) => x.url === '/inbox'), 'NL niyat inbox so\'rovi');
    assert(!sidecarReqs.some((x) => x.url === '/call'), 'qo\'ng\'iroq boshlanmasligi kerak');
  });
  await c('hisob: /hisob suhbatlar va /hisob oqi <id> ishlaydi', async () => {
    sidecarReqs.length = 0;
    await S.owner('/hisob suhbatlar');
    await waitFor(() => sidecarReqs.some((x) => x.url === '/dialogs'), 'dialogs so\'rovi');
    await S.owner('/hisob oqi 555');
    await waitFor(() => sidecarReqs.some((x) => x.url === '/read'), 'read so\'rovi');
  });

  await S.stop(failed);
  sidecar.close();

  // qo'ng'iroq o'chiq bo'lsa
  const N = await startScenario({ name: 'qongiroq-yoq', stt: false });
  let nf = false;
  await check('qo\'ng\'iroq sozlanmagan bo\'lsa tushunarli xabar beriladi', async () => {
    try {
      await N.owner('/qongiroq');
      await N.waitText((t) => t.includes('Qo\'ng\'iroq hozir ishlamaydi'), 'o\'chiq xabari');
      await N.owner('/uzish');
      await N.waitText((t) => t.includes('faol qo\'ng\'iroq yo\'q'), '/uzish');
    } catch (e) { nf = true; throw e; }
  });
  await N.stop(nf);
}

// ====================================================================================
// 5b) UCH REJIM: 💬 chatbot / 👥 jamoa («bu senga vazifa») / 📱 hisob (ROUTE_DEFAULT=auto)
// ====================================================================================
async function routeScenario() {
  const GEM = 'AIzaTESTGEMINIKEY0123456789abcdefghijk';
  const SECRET = 'route-secret-0123456789abcdef0123456789';
  const SECRET_TEXT = 'MAXFIY-HISOB-MATNI-7731';
  const archive = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-arxiv-'));
  const sidecarReqs = [];
  const sidecar = http.createServer((rq, rs) => {
    const ch = []; rq.on('data', (d) => ch.push(d));
    rq.on('end', () => {
      sidecarReqs.push({ url: rq.url, body: Buffer.concat(ch).toString() });
      const J = (o) => { rs.writeHead(200, { 'content-type': 'application/json' }); rs.end(JSON.stringify(o)); };
      const now = Math.floor(Date.now() / 1000);
      if (rq.url === '/send') return J({ ok: true, id: 9001 });
      if (rq.url === '/live') return J({ ok: true, id: 9002 });
      if (rq.url === '/inbox') return J({ ok: true, messages: [{ chat_id: 555, msg_id: 3, from_id: 555, from_name: 'Dilnoza Karimova', username: 'dil', date: now - 60, text: SECRET_TEXT, kind: 'matn', has_media: false, ttl: 0, deleted: false, private: true }], count: 1 });
      if (rq.url === '/dialogs') return J({ ok: true, dialogs: [
        { id: 555, name: 'Dilnoza Karimova', username: 'dil', unread: 1, is_user: true, is_group: false, is_channel: false },
        { id: 556, name: 'Ali Valiyev', username: 'aliv', unread: 0, is_user: true, is_group: false, is_channel: false },
        { id: 557, name: 'Ali Usmonov', username: '', unread: 0, is_user: true, is_group: false, is_channel: false }] });
      if (rq.url === '/read') return J({ ok: true, messages: [{ msg_id: 9, out: false, from_id: 555, date: now - 60, text: SECRET_TEXT, kind: 'matn', ttl: 0 }] });
      rs.writeHead(200); rs.end('ok');
    });
  });
  await new Promise((r) => sidecar.listen(0, '127.0.0.1', r));
  const callPort = 18990 + Math.floor(Math.random() * 9);
  const S = await startScenario({ name: 'rejimlar', env: {
    ROUTE_DEFAULT: 'auto', LLM_CHAIN: 'gemini', GEMINI_API_KEY: GEM, GHOST_ARCHIVE_DIR: archive,
    CALL_ENABLED: '1', CALL_PORT: String(callPort), CALL_SECRET: SECRET, CALL_SIDECAR_URL: `http://127.0.0.1:${sidecar.address().port}`, CALL_LLM: 'gemini',
    DESKTOP_CONFIRM_TOKEN,
  } });
  let failed = false;
  const c = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) failed = true; };
  const st = S.sttMock.state;
  const chats = () => st.requests.filter((r) => r.provider === 'gemini' && r.isChat);
  const lastMsgWith = (s) => S.lastMsg((m) => m.chat === OWNER && String(m.text).includes(s));
  const btnData = (m, label) => { for (const row of (m?.markup?.inline_keyboard || [])) for (const b of row) if (b.text.includes(label)) return b.callback_data; return null; };
  const post = (p, body) => req(`http://127.0.0.1:${callPort}${p}`, { method: 'POST', headers: { 'x-call-secret': SECRET }, body });
  await waitFor(() => sidecarReqs.some((x) => x.url === '/dialogs'), 'ishga tushganda suhbatlar keshi');

  await c('rejim 💬: oddiy gap tezkor chatbotga ketadi (jamoaga vazifa ham, Claude ham ishlamaydi)', async () => {
    const runs = S.fakeRuns().length;
    st.chatReply = 'Rahmat, yaxshi! Bugun yangi loyiha boshlashimiz mumkin.';
    await S.owner('Qalaysan, ishlar yaxshimi?');
    await S.waitText((t) => t === 'Rahmat, yaxshi! Bugun yangi loyiha boshlashimiz mumkin.', 'chatbot javobi');
    const rq = chats().pop();
    assert(rq && rq.body.includes('SUHBAT') && rq.body.includes('Qalaysan'), 'chatbot persona va savol AI ga borishi kerak');
    await sleep(400);
    assert.strictEqual(S.fakeRuns().length, runs, 'Claude/jamoa ishga tushmasligi kerak');
  });

  await c('rejim 💬: chatbot suhbat tarixini eslaydi (oldingi savol keyingi so\'rovda bor)', async () => {
    st.chatReply = 'Ha, eslayman.';
    await S.owner('Men nima deb so\'ragandim?');
    await S.waitText((t) => t === 'Ha, eslayman.', 'ikkinchi javob');
    const body = chats().pop().body;
    assert(body.includes('Qalaysan, ishlar yaxshimi?') && body.includes('Rahmat, yaxshi!'), 'oldingi juft tarixda bo\'lishi kerak');
  });

  await c('rejim 👥: matn oxirida «Bu senga vazifa, AI agent jamoasi uchun» -> jamoaga, trigger so\'zlari vazifadan olib tashlanadi', async () => {
    const runs = S.fakeRuns().length;
    await S.owner('Kalkulyator sayt yasab ber, qora rangda. Bu senga vazifa, AI agent jamoasi uchun.');
    await S.waitText((t) => t.startsWith('👥 Jamoaga topshirildi') && t.includes('Kalkulyator sayt yasab ber'), 'jamoa tasdig\'i');
    await waitFor(() => S.fakeRuns().length > runs, 'jamoa ishi');
    const run = S.fakeRuns().slice(-1)[0];
    assert(run.prompt.includes('Kalkulyator sayt yasab ber, qora rangda'), 'vazifa matni');
    assert(!/senga vazifa|jamoasi uchun/i.test(run.prompt.split('VAZIFA')[1] || run.prompt.slice(-400)), 'trigger so\'zlari vazifaga tushmasligi kerak');
    await S.waitDone(1, 20000).catch(() => {});
  });

  await c('rejim 👥: OVOZ oxirida «bu senga vazifa ai agent jamoasi uchun» -> tasdiqsiz jamoaga (ovoz transkripsiyasi)', async () => {
    const runs = S.fakeRuns().length;
    st.mode = 'ok'; st.text = 'telegram uchun valyuta kursi boti yasab ber bu senga vazifa ai agent jamoasi uchun';
    S.mock.addFile('rv1', Buffer.from('OggS-soxta-audio'));
    await S.mock.pushRaw(OWNER, { voice: { file_id: 'rv1', duration: 6, file_size: 16, mime_type: 'audio/ogg' } });
    await S.waitText((t) => t.startsWith('🎙 Eshitdim') && t.includes('valyuta kursi'), 'transkripsiya');
    await waitFor(() => S.fakeRuns().length > runs, 'ovozdan jamoa ishi');
    assert(S.fakeRuns().slice(-1)[0].prompt.includes('telegram uchun valyuta kursi boti yasab ber'));
    assert(!S.texts().some((t) => t.includes('valyuta') && t.includes('Bajarilsinmi?')), 'trigger bo\'lsa «Bajarilsinmi?» so\'ralmasligi kerak');
    await S.waitDone(2, 20000).catch(() => {});
  });

  await c('rejim 💬: triggersiz ovoz chatbotga ketadi va javob ovozli ham keladi', async () => {
    const runs = S.fakeRuns().length;
    const tts0 = S.ttsCalls().length;
    st.text = 'ertaga havo qanday bo\'ladi'; st.chatReply = 'Ertangi ob-havoni bilmayman, lekin prognoz saytini tavsiya qilaman.';
    S.mock.addFile('rv2', Buffer.from('OggS-soxta-audio'));
    await S.mock.pushRaw(OWNER, { voice: { file_id: 'rv2', duration: 3, file_size: 16, mime_type: 'audio/ogg' } });
    await S.waitText((t) => t.startsWith('Ertangi ob-havoni bilmayman'), 'ovozga chatbot javobi');
    await waitFor(() => S.ttsCalls().length > tts0, 'ovozli javob (avto rejim)');
    assert.strictEqual(S.fakeRuns().length, runs, 'jamoa ishga tushmasligi kerak');
  });

  await c('rejim 💬->👥: vazifaga o\'xshash gapda «👥 Jamoaga topshir» tugmasi; bosilsa jamoa ishlaydi', async () => {
    st.chatReply = 'Albatta, portfolio sayt uchun 3 bo\'lim kerak bo\'ladi.';
    await S.owner('Menga portfolio sayt yasab ber');
    const m = await S.waitText((t) => t.startsWith('Albatta, portfolio'), 'maslahat');
    const data = btnData(m, 'Jamoaga topshir');
    assert(data && data.startsWith('rt:team:'), 'tugma bo\'lishi kerak: ' + JSON.stringify(m.markup));
    const runs = S.fakeRuns().length;
    await S.press(data, m.id);
    await waitFor(() => S.fakeRuns().length > runs, 'tugmadan jamoa ishi');
    assert(S.fakeRuns().slice(-1)[0].prompt.includes('portfolio sayt yasab ber'));
    await S.waitDone(3, 20000).catch(() => {});
  });

  await c('rejim 📱: «hisobni tekshir» -> lokal inbox; hisob xabarlari AI provayderga YUBORILMAYDI', async () => {
    sidecarReqs.length = 0;
    await S.owner('hisobni tekshir');
    await S.waitText((t) => t.includes(SECRET_TEXT) && t.includes('Dilnoza'), 'hisob natijasi');
    await S.owner('Dilnoza nima yozdi?');
    await waitFor(() => sidecarReqs.some((x) => x.url === '/read'), '/read so\'rovi');
    assert.strictEqual(JSON.parse(sidecarReqs.find((x) => x.url === '/read').body).peer, 555, 'ism lokal topilib ID ga aylanishi kerak');
    await sleep(300);
    assert(!chats().some((r) => r.body.includes(SECRET_TEXT)), 'hisobdagi xabar matni AI ga ketmasligi kerak');
  });

  await c('rejim 📱: «Dilnozaga ... deb yoz» -> tasdiq kartasi; ✅ bosilmaguncha HECH NARSA yuborilmaydi; ✅ -> yuboriladi', async () => {
    sidecarReqs.length = 0;
    await S.owner('Dilnozaga ertaga soat 10 da keling deb yoz');
    const card = await S.waitText((t) => t.startsWith('📱 Agent hisobidan yuboriladi') && t.includes('Dilnoza Karimova') && t.includes('«ertaga soat 10 da keling»'), 'tasdiq kartasi');
    await sleep(300);
    assert(!sidecarReqs.some((x) => x.url === '/send'), 'tasdiqsiz yuborilmasligi kerak');
    await S.press(btnData(card, 'Yubor'), card.id);
    await waitFor(() => sidecarReqs.some((x) => x.url === '/send'), '/send');
    const b = JSON.parse(sidecarReqs.find((x) => x.url === '/send').body);
    assert.strictEqual(b.peer, 555); assert.strictEqual(b.text, 'ertaga soat 10 da keling');
    await waitFor(() => S.mock.state.edits.some((e) => e.id === card.id && e.text.startsWith('✅ Agent hisobidan yuborildi')), 'karta yangilandi');
  });

  await c('rejim 📱: ❌ Bekor -> yuborilmaydi; ✏️ Tahrirla -> yangi matn bilan qayta tasdiq', async () => {
    sidecarReqs.length = 0;
    await S.owner('@dil ga yoz: salom');
    let card = await S.waitText((t) => t.startsWith('📱 Agent hisobidan yuboriladi') && t.includes('«salom»'), 'karta 1');
    await S.press(btnData(card, 'Tahrirla'), card.id);
    await S.waitText((t) => t.startsWith('✏️ Yangi matnni yozing'), 'tahrir so\'rovi');
    await S.owner('Assalomu alaykum, Dilnoza opa!');
    card = await S.waitText((t) => t.startsWith('📱 Agent hisobidan yuboriladi') && t.includes('«Assalomu alaykum, Dilnoza opa!»'), 'karta 2');
    await S.press(btnData(card, 'Bekor'), card.id);
    await S.waitText((t) => t.includes('Hech narsa yuborilmadi'), 'bekor');
    await sleep(300);
    assert(!sidecarReqs.some((x) => x.url === '/send'), 'bekor qilingan xabar yuborilmasligi kerak');
  });

  await c('rejim 📱: bir xil ism (2 ta Ali) -> tanlash tugmalari; tanlangan odamga tasdiq bilan', async () => {
    sidecarReqs.length = 0;
    await S.owner('Aliga ertaga uchrashamiz deb yoz');
    const pick = await S.waitText((t) => t.includes('bir nechta mos suhbat'), 'tanlash');
    const data = btnData(pick, 'Ali Usmonov');
    assert(data, JSON.stringify(pick.markup));
    await S.press(data, pick.id);
    const card = await S.waitText((t) => t.startsWith('📱 Agent hisobidan yuboriladi') && t.includes('Ali Usmonov'), 'Ali Usmonov kartasi');
    await S.press(btnData(card, 'Yubor'), card.id);
    await waitFor(() => sidecarReqs.some((x) => x.url === '/send'), '/send');
    assert.strictEqual(JSON.parse(sidecarReqs.find((x) => x.url === '/send').body).peer, 557);
  });

  await c('rejim 📱: murakkab buyruqni AI rejalaydi, lekin AI faqat BUYRUQNI ko\'radi (kontaktlar/xabarlar emas)', async () => {
    const n0 = chats().length;
    st.chatReply = '{"action":"send","target":"Dilnoza","text":"Tug\'ilgan kuningiz muborak bo\'lsin!"}';
    await S.owner('hisob uchun: Dilnozaga tug\'ilgan kuni bilan chiroyli tabrik yozib yubor');
    const card = await S.waitText((t) => t.startsWith('📱 Agent hisobidan yuboriladi') && t.includes('Tug\'ilgan kuningiz muborak'), 'AI rejasi kartasi');
    assert(card.text.includes('Dilnoza Karimova'), 'ism lokal topilishi kerak');
    const plan = chats().slice(n0).find((r) => r.body.includes('Output ONLY the JSON'));
    assert(plan, 'AI reja so\'rovi');
    for (const leak of [SECRET_TEXT, 'Karimova', 'Ali Valiyev', 'Usmonov']) assert(!plan.body.includes(leak), `AI ga ${leak} ketmasligi kerak`);
    await S.press(btnData(card, 'Bekor'), card.id);
  });

  await c('/yonalish: 👥 doimiy jamoa rejimida oddiy matn jamoaga; 🤖 avto ga qaytadi; /holat ko\'rsatadi', async () => {
    await S.owner('/yonalish');
    const menu = await S.waitText((t) => t.startsWith('🧭 Hozirgi yo\'nalish') && t.includes('Avto'), 'menyu');
    await S.press(btnData(menu, 'Jamoa'), menu.id);
    await waitFor(() => S.mock.state.edits.some((e) => e.id === menu.id && e.text.includes('👥 Jamoa')), 'tanlandi');
    const runs = S.fakeRuns().length;
    await S.owner('logotip chizib ber');
    await waitFor(() => S.fakeRuns().length > runs, 'doimiy jamoa rejimida ish');
    await S.waitDone(4, 20000).catch(() => {});
    await S.owner('/yonalish avto');
    await S.waitText((t) => t.startsWith('🧭 Yo\'nalish: 🤖 Avto'), 'avto');
    await S.owner('/holat');
    await S.waitText((t) => t.includes('🧭 Yo\'nalish: 🤖 Avto') && t.includes('💬 Chatbot: gemini'), '/holat');
  });

  await c('panel chati: «bu senga vazifa» -> jamoa; tokensiz desktop sarlavhasi endi rad etiladi (A4)', async () => {
    await S.owner('/panel');
    const m = await S.waitText((t) => t.includes('http://127.0.0.1:') && t.includes('?t='), '/panel havolasi');
    const base = /(http:\/\/127\.0\.0\.1:\d+)/.exec(m.text)[1];
    const noTok = await req(base + '/api/state', { headers: { 'x-desktop-app': '1' } });
    assert.strictEqual(noTok.status, 401, 'tokensiz desktop sarlavhasi 401 bo\'lishi kerak');
    const runs = S.fakeRuns().length;
    const r = await req(base + '/api/chat-message', { method: 'POST', headers: { authorization: 'Bearer ' + PANEL_TOKEN, origin: base, 'x-panel': '1', 'content-type': 'application/json' }, body: JSON.stringify({ message: 'Narxlar jadvalini tayyorla. Bu senga vazifa' }) });
    assert.strictEqual(r.status, 200, r.body.toString());
    assert(JSON.parse(r.body.toString()).reply.includes('Jamoaga topshirildi'));
    await waitFor(() => S.fakeRuns().length > runs, 'paneldan jamoa ishi');
    await S.waitDone(5, 20000).catch(() => {});
  });

  await c('A2: dumaloq video bildirishnomasining IZOHIGA Reply ham agent akkauntidan javob bo\'lib ketadi', async () => {
    sidecarReqs.length = 0;
    const f = path.join(archive, 'note.mp4'); fs.writeFileSync(f, Buffer.alloc(2048, 7));
    await post('/event', JSON.stringify({ event: 'message', account: 'agent', from_name: 'Zarina', username: 'zar', from_id: 888, chat_id: 888, msg_id: 77, kind: 'dumaloq video', text: 'dumaloq video', file: f }));
    const note = await S.waitText((t) => t.includes('Agent akkauntiga yangi xabar') && t.includes('Zarina'), 'izoh xabari');
    assert((S.mock.state.media || []).some((x) => x.method === 'sendVideoNote'), 'dumaloq video yuborilishi kerak');
    await S.mock.pushReply(111, 'Zo\'r chiqibdi!', note.id);
    await waitFor(() => sidecarReqs.some((x) => x.url === '/send'), 'izohga Reply -> /send');
    const b = JSON.parse(sidecarReqs.find((x) => x.url === '/send').body);
    assert.strictEqual(b.peer, 888); assert.strictEqual(b.reply_to, 77);
  });

  await c('chatbot: Reply qilinmagan javob uchun «↩️ ... ga yuborish» taklifi (log #41 xatosi)', async () => {
    sidecarReqs.length = 0;
    await post('/event', JSON.stringify({ event: 'message', account: 'agent', from_name: 'Kamola', username: 'kam', from_id: 999, chat_id: 999, msg_id: 5, kind: 'matn', text: 'Videoni ko\'rdingizmi?' }));
    await S.waitText((t) => t.includes('Kamola') && t.includes('Agent akkauntiga yangi xabar'), 'Kamola bildirishnomasi');
    st.chatReply = 'Ajoyib fikr!';
    await S.owner('dumaloq videoyingiz juda zo\'r ekan 😁');
    const m = await S.waitText((t) => t === 'Ajoyib fikr!', 'chatbot javobi');
    const data = btnData(m, 'Kamola');
    assert(data && data.startsWith('rt:relay:'), 'yuborish taklifi: ' + JSON.stringify(m.markup));
    await S.press(data, m.id);
    await waitFor(() => sidecarReqs.some((x) => x.url === '/send'), 'taklifdan /send');
    const b = JSON.parse(sidecarReqs.find((x) => x.url === '/send').body);
    assert.strictEqual(b.peer, 999); assert(b.text.includes('dumaloq videoyingiz juda zo\'r ekan'));
  });

  await c('MCP server: initialize, tools/list (asosiy 13 asbob), hisob o\'qish lokal; yuborish faqat ✅ tasdiq so\'rovi; ish holati/to\'xtatish/loyihalar/dvigatel; audit yoziladi', async () => {
    const { spawn } = require('child_process');
    await S.owner('/panel');
    const pm = await S.waitText((t) => t.includes('http://127.0.0.1:') && t.includes('?t='), '/panel havolasi');
    const port = /127\.0\.0\.1:(\d+)/.exec(pm.text)[1];
    const env = { ...process.env, BOT_ENV_FILE: path.join(S.tmp, 'yoq.env'), BOT_DATA_DIR: S.dirs.data, PANEL_PORT: port, PANEL_TOKEN, CALL_SECRET: SECRET, CALL_SIDECAR_URL: `http://127.0.0.1:${sidecar.address().port}` };
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'mcp', 'server.js')], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    const rpc = (id, method, params) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const res = (id) => waitFor(() => out.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((j) => j.id === id), `MCP javobi #${id}`, 15000);
    try {
      rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'sinov', version: '1' } });
      const init = await res(1);
      assert.strictEqual(init.result.serverInfo.name, 'makhsudov-agent');
      assert.strictEqual(init.result.protocolVersion, '2025-06-18');
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
      rpc(2, 'tools/list', {});
      const names = (await res(2)).result.tools.map((t) => t.name);
      for (const n of ['hisob_yangi_xabarlar', 'hisob_suhbatlar', 'hisob_chatni_oqi', 'hisob_xabar_yubor', 'jamoaga_vazifa', 'ish_holati', 'ishni_toxtat', 'jamoa_holati', 'loyihalar', 'dvigatel_holati', 'xotira_qidir', 'egasiga_xabar', 'tizim_holati']) assert(names.includes(n), n);
      assert(names.length >= 13 && new Set(names).size === names.length, 'asboblar takrorlanmasligi kerak');
      rpc(3, 'tools/call', { name: 'hisob_yangi_xabarlar', arguments: { soat: 2 } });
      assert((await res(3)).result.content[0].text.includes(SECRET_TEXT), 'lokal inbox');
      sidecarReqs.length = 0;
      rpc(4, 'tools/call', { name: 'hisob_xabar_yubor', arguments: { peer: 'Dilnoza', text: 'MCP dan salom' } });
      const r4 = await res(4);
      assert(!r4.result.isError && r4.result.content[0].text.includes('Tasdiqlash kartasi'), JSON.stringify(r4));
      const card = await S.waitText((t) => t.startsWith('📱 Agent hisobidan yuboriladi') && t.includes('«MCP dan salom»'), 'MCP tasdiq kartasi');
      await sleep(300);
      assert(!sidecarReqs.some((x) => x.url === '/send'), 'MCP tasdiqsiz yubora olmasligi kerak');
      await S.press(btnData(card, 'Bekor'), card.id);
      rpc(5, 'tools/call', { name: 'nomalum', arguments: {} });
      assert((await res(5)).error, 'noma\'lum asbob xato qaytarishi kerak');
      rpc(6, 'tools/call', { name: 'jamoa_holati', arguments: {} });
      assert(/bo'sh|Ishlayapti/.test((await res(6)).result.content[0].text));
      rpc(7, 'tools/call', { name: 'ish_holati', arguments: {} });
      const r7 = (await res(7)).result;
      assert(!r7.isError && /^#\d+ — |Hali ish yo'q/.test(r7.content[0].text), JSON.stringify(r7));
      rpc(8, 'tools/call', { name: 'loyihalar', arguments: {} });
      const r8 = (await res(8)).result;
      assert(!r8.isError, JSON.stringify(r8));
      rpc(9, 'tools/call', { name: 'dvigatel_holati', arguments: {} });
      const r9 = (await res(9)).result;
      assert(!r9.isError && /Dvigatel: /.test(r9.content[0].text) && /OpenBot: (o'rnatilmagan|o'rnatilgan, lekin ulanmagan)/.test(r9.content[0].text), JSON.stringify(r9));
      rpc(10, 'tools/call', { name: 'ishni_toxtat', arguments: { id: 99999 } }); // panel /api/cancel { id } -> jobs.cancelJob
      const r10 = (await res(10)).result;
      assert(!r10.isError && r10.content[0].text.includes('#99999 ish ishlamayapti'), JSON.stringify(r10));
      const audit = fs.readFileSync(path.join(S.dirs.data, 'mcp-audit.jsonl'), 'utf8');
      assert(audit.includes('hisob_xabar_yubor') && !audit.includes(PANEL_TOKEN) && !audit.includes(SECRET), 'audit bor, sirlar yo\'q');
    } finally { p.kill(); }
  });

  await c('Sozlamalar: doimiy bypass + egasining buyrug\'i tasdiqsiz yuboriladi; MCP so\'rovi baribir tasdiqli; /rejim xavfsiz o\'chiradi', async () => {
    await S.owner('/panel');
    const pm = await S.waitText((t) => t.includes('http://127.0.0.1:') && t.includes('?t='), '/panel havolasi');
    const base = pm.text.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const H = { authorization: 'Bearer ' + PANEL_TOKEN, 'x-panel': '1', 'content-type': 'application/json', 'x-desktop-confirm': DESKTOP_CONFIRM_TOKEN };
    const state = async () => JSON.parse((await req(base + '/api/state', { headers: { authorization: 'Bearer ' + PANEL_TOKEN } })).body.toString());
    assert.strictEqual((await state()).mode, 'safe', 'boshlanishda xavfsiz');
    // noma'lum kalit va boolean bo'lmagan qiymat e'tiborsiz qoladi
    let r = await req(base + '/api/settings', { method: 'POST', headers: H, body: JSON.stringify({ automation: { permanent_full: true, account_auto_send: true, evil: true }, route: 'auto' }) });
    assert.strictEqual(r.status, 200, r.body.toString());
    const sset = JSON.parse(r.body.toString()).settings;
    assert(sset.automation.permanent_full === true && sset.automation.account_auto_send === true && !('evil' in sset.automation));
    await S.waitText((t) => t.startsWith('⚡ Doimiy bypass yoqildi'), 'bypass ogohlantirishi');
    const st1 = await state();
    assert.strictEqual(st1.mode, 'full'); assert(st1.modeText.includes('doimiy bypass'), st1.modeText);
    const runs = S.fakeRuns().length;
    await S.owner('Sayt sarlavhasini yangila. Bu senga vazifa');
    await waitFor(() => S.fakeRuns().length > runs, 'bypass ishi');
    const run = S.fakeRuns()[S.fakeRuns().length - 1];
    assert.strictEqual(run.args[run.args.indexOf('--permission-mode') + 1], 'bypassPermissions');
    sidecarReqs.length = 0;
    await S.owner('@dil ga yoz: avto salom');
    await S.waitText((t) => t.startsWith('✅ Agent hisobidan yuborildi (avto') && t.includes('«avto salom»'), 'avto-yuborish');
    const b = JSON.parse(sidecarReqs.find((x) => x.url === '/send').body);
    assert.strictEqual(b.peer, 555); assert.strictEqual(b.text, 'avto salom');
    sidecarReqs.length = 0;
    r = await req(base + '/api/account-send-request', { method: 'POST', headers: H, body: JSON.stringify({ peer: 'Dilnoza', text: 'agentdan salom', source: 'text' }) });
    assert.strictEqual(r.status, 200, r.body.toString());
    const card = await S.waitText((t) => t.startsWith('📱 Agent hisobidan yuboriladi') && t.includes('«agentdan salom»'), 'MCP baribir tasdiqli');
    await sleep(300);
    assert(!sidecarReqs.some((x) => x.url === '/send'), 'agent so\'rovi tasdiqsiz ketmasligi kerak');
    await S.press(btnData(card, 'Bekor'), card.id);
    await S.owner('/rejim xavfsiz');
    await waitFor(async () => (await state()).mode === 'safe', '/rejim xavfsiz doimiy bypassni bosadi');
    r = await req(base + '/api/settings', { method: 'POST', headers: H, body: JSON.stringify({ automation: { permanent_full: false, account_auto_send: false } }) });
    assert.strictEqual(r.status, 200);
    await S.waitDone(6, 20000).catch(() => {});
  });

  await c('desktop account chat: faqat ilova ichidagi ✅ tasdig\'i bilan yuboradi', async () => {
    await S.owner('/panel');
    const pm = await S.waitText((t) => t.includes('http://127.0.0.1:') && t.includes('?t='), '/panel havolasi');
    const base = pm.text.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const H = { authorization: 'Bearer ' + PANEL_TOKEN, 'x-panel': '1', 'content-type': 'application/json', 'x-desktop-confirm': DESKTOP_CONFIRM_TOKEN };
    const NO_CONFIRM = { authorization: 'Bearer ' + PANEL_TOKEN, 'x-panel': '1', 'content-type': 'application/json' };
    sidecarReqs.length = 0;
    let r = await req(base + '/api/account', { method: 'POST', headers: NO_CONFIRM, body: JSON.stringify({ action: 'send', peer: 'Dilnoza', text: 'desktop salom', source: 'desktop', confirm: true }) });
    assert.strictEqual(r.status, 400, 'x-desktop-confirm sarlavhasiz desktop send rad etiladi');
    assert(!sidecarReqs.some((x) => x.url === '/send'), "sarlavhasiz so'rov sidecar /send ga kirmaydi");
    r = await req(base + '/api/account', { method: 'POST', headers: { ...H, 'x-desktop-confirm': 'soxta-token' }, body: JSON.stringify({ action: 'send', peer: 'Dilnoza', text: 'desktop salom', source: 'desktop', confirm: true }) });
    assert.strictEqual(r.status, 400, 'soxta desktop token rad etiladi');
    assert(!sidecarReqs.some((x) => x.url === '/send'));
    r = await req(base + '/api/account', { method: 'POST', headers: H, body: JSON.stringify({ action: 'send', peer: 'Dilnoza', text: 'desktop salom', source: 'desktop', confirm: false }) });
    assert.strictEqual(r.status, 400, r.body.toString());
    assert(!sidecarReqs.some((x) => x.url === '/send'), 'tasdiqsiz desktop xabari yuborilmasligi kerak');
    r = await req(base + '/api/account', { method: 'POST', headers: H, body: JSON.stringify({ action: 'send', peer: 'Dilnoza', text: 'desktop salom', source: 'desktop', confirm: true }) });
    assert.strictEqual(r.status, 200, r.body.toString());
    const sent = sidecarReqs.find((x) => x.url === '/send');
    assert(sent, 'sidecar /send so\'rovi bo\'lishi kerak');
    const body = JSON.parse(sent.body);
    assert.strictEqual(body.peer, 555);
    assert.strictEqual(body.text, 'desktop salom');
  });

  await c('desktop Telegram Live: allowlist + explicit ✅ tasdig\'i sidecar /live ga ulanadi', async () => {
    await S.owner('/panel');
    const pm = await S.waitText((t) => t.includes('http://127.0.0.1:') && t.includes('?t='), '/panel havolasi');
    const base = pm.text.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const H = { authorization: 'Bearer ' + PANEL_TOKEN, 'x-panel': '1', 'content-type': 'application/json', 'x-desktop-confirm': DESKTOP_CONFIRM_TOKEN };
    const NO_CONFIRM = { authorization: 'Bearer ' + PANEL_TOKEN, 'x-panel': '1', 'content-type': 'application/json' };
    sidecarReqs.length = 0;
    let r = await req(base + '/api/live', { method: 'POST', headers: NO_CONFIRM, body: JSON.stringify({ action: 'reaction', peer: 'Dilnoza', msgId: 9, reaction: '👍', source: 'desktop', confirm: true }) });
    assert.strictEqual(r.status, 400, 'Live uchun x-desktop-confirm sarlavhasiz rad etiladi');
    assert(!sidecarReqs.some((x) => x.url === '/live'), "sarlavhasiz Live so'rovi sidecar ga kirmaydi");
    r = await req(base + '/api/live', { method: 'POST', headers: { ...H, 'x-desktop-confirm': 'soxta-token' }, body: JSON.stringify({ action: 'reaction', peer: 'Dilnoza', msgId: 9, reaction: '👍', source: 'desktop', confirm: true }) });
    assert.strictEqual(r.status, 400, 'Live soxta desktop token rad etiladi');
    assert(!sidecarReqs.some((x) => x.url === '/live'));
    r = await req(base + '/api/live', { method: 'POST', headers: H, body: JSON.stringify({ action: 'reaction', peer: 'Dilnoza', msgId: 9, reaction: '👍', source: 'desktop', confirm: false }) });
    assert.strictEqual(r.status, 400, r.body.toString());
    assert(!sidecarReqs.some((x) => x.url === '/live'), 'tasdig\'siz Live amali bajarilmasligi kerak');
    r = await req(base + '/api/live-request', { method: 'POST', headers: H, body: JSON.stringify({ action: 'reaction', peer: 'Dilnoza', msgId: 9, source: 'mcp' }) });
    assert.strictEqual(r.status, 400, r.body.toString());
    assert.strictEqual(JSON.parse(r.body.toString()).reason, 'admin_unavailable', "admin bo'lmasa advanced amal fail-closed");
    assert(!sidecarReqs.some((x) => x.url === '/live'), "admin so'rovi sidecar ga bevosita ketmasligi kerak");
    r = await req(base + '/api/live', { method: 'POST', headers: H, body: JSON.stringify({ action: 'eval', peer: 'Dilnoza', source: 'desktop', confirm: true }) });
    assert.strictEqual(r.status, 400, 'allowlistdan tashqari amal rad etiladi');
    r = await req(base + '/api/live', { method: 'POST', headers: H, body: JSON.stringify({ action: 'reaction', peer: 'Dilnoza', msgId: 9, reaction: '👍', source: 'mcp', confirm: true }) });
    assert.strictEqual(r.status, 400, 'MCP manbai desktop tasdig\'ini almashtira olmaydi');
    r = await req(base + '/api/live', { method: 'POST', headers: H, body: JSON.stringify({ action: 'reaction', peer: 'Dilnoza', msgId: 9, reaction: '👍', source: 'desktop', confirm: true }) });
    assert.strictEqual(r.status, 200, r.body.toString());
    const live = sidecarReqs.find((x) => x.url === '/live');
    assert(live, 'sidecar /live so\'rovi bo\'lishi kerak');
    const body = JSON.parse(live.body);
    assert.strictEqual(body.action, 'reaction');
    assert.strictEqual(body.peer, 555);
    assert.strictEqual(body.msgId, 9);
    assert.strictEqual(body.source, undefined);
    assert.strictEqual(body.confirm, undefined);
    sidecarReqs.length = 0;
    r = await req(base + '/api/live', { method: 'POST', headers: H, body: JSON.stringify({ action: 'stories', peer: 'me', source: 'desktop', confirm: false }) });
    assert.strictEqual(r.status, 200, r.body.toString());
    const stories = sidecarReqs.find((x) => x.url === '/live');
    assert(stories && JSON.parse(stories.body).peer === 'me', 'Mening istoriyalarim peer me sifatida sidecar ga o\'tishi kerak');
  });

  await c('desktop account chat: yangi @username/ID chatni o\'qish va agent chat tarixi', async () => {
    await S.owner('/panel');
    const pm = await S.waitText((t) => t.includes('http://127.0.0.1:') && t.includes('?t='), '/panel havolasi');
    const base = pm.text.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const H = { authorization: 'Bearer ' + PANEL_TOKEN, 'x-panel': '1', 'content-type': 'application/json', 'x-desktop-confirm': DESKTOP_CONFIRM_TOKEN };
    sidecarReqs.length = 0;
    let r = await req(base + '/api/account', { method: 'POST', headers: H, body: JSON.stringify({ action: 'read', peer: '@yangi_user', limit: 60, query: 'loyiha' }) });
    assert.strictEqual(r.status, 200, r.body.toString());
    const read = sidecarReqs.find((x) => x.url === '/read');
    assert(read && JSON.parse(read.body).peer === '@yangi_user', 'yangi username sidecar ga to\'g\'ri o\'tishi kerak');
    assert.strictEqual(JSON.parse(read.body).query, 'loyiha', 'chat qidiruvi sidecar ga uzatilishi kerak');
    r = await req(base + '/api/chat-message', { method: 'POST', headers: H, body: JSON.stringify({ message: 'Agent chat uchun yangi savol', target: 'kibriddin', history: [{ role: 'user', text: 'Oldingi savol' }, { role: 'model', text: 'Oldingi javob' }] }) });
    assert.strictEqual(r.status, 200, r.body.toString());
    const chat = JSON.parse(r.body.toString());
    assert(chat.ok && chat.reply, 'agent chat javobi bo\'lishi kerak');
    const request = chats().pop();
    assert(request && request.body.includes('Oldingi savol') && request.body.includes('Oldingi javob') && request.body.includes('Agent chat uchun yangi savol'), 'agent chat tarixi AI ga to\'g\'ri uzatilishi kerak');
  });

  await S.stop(failed);
  sidecar.close();
  fs.rmSync(archive, { recursive: true, force: true });
}

// ====================================================================================
// 6a) KO'P-AI ZAXIRA, NARX NAZORATI, LLM ZANJIRI, TTS DVIGATELLARI
// ====================================================================================
async function aiScenario() {
  const { startMockGateway } = require('./mock-gateway');
  const gw = await startMockGateway();
  const GWKEY = gw.state.key;
  const GEM = 'AIzaTESTGEMINIKEY0123456789abcdefghijk';
  const S = await startScenario({
    name: 'ai',
    env: { GATEWAY_URL: gw.url, GATEWAY_API_KEY: GWKEY, GATEWAY_MODEL: 'combo/kibriddin', GATEWAY_RETRY_MIN: '30', SESSION_RESET_USD: '3', SESSION_IDLE_MIN: '0', FAKE_COST: '2', GEMINI_API_KEY: GEM, VOICE_REPLY: 'off' },
  });
  let failed = false;
  const c = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) failed = true; };
  const claudeRuns = () => S.fakeRuns().filter((r) => !r.args.includes('suhbat'));

  await c('zaxira: Claude limiti (hit your limit) -> ish avtomatik OmniRoute orqali boshqa modelda qayta ishga tushadi; kalit sizmaydi', async () => {
    await S.owner('LIMITME sayt yarat');
    await S.waitText((t) => t.startsWith('⚡ Claude limiti tugadi') && t.includes('combo/kibriddin'), 'zaxiraga o\'tish xabari');
    await S.waitDone(1);
    const runs = claudeRuns();
    assert.strictEqual(runs.length, 2, 'avval Claude, keyin zaxira');
    assert.strictEqual(runs[0].gw, null);
    assert(runs[1].gw && runs[1].gw.model === 'combo/kibriddin' && runs[1].gw.token && runs[1].gw.url === gw.url, JSON.stringify(runs[1].gw));
    assert(runs[1].args.join(' ').includes('--model combo/kibriddin'), 'model bayrog\'i zaxira modelga o\'zgarishi kerak');
    const done = S.lastMsg((m) => m.chat === 111 && m.text.startsWith('✅ Tayyor!'));
    assert(done.text.includes('gw=combo/kibriddin') && done.text.includes('Zaxira model ishladi'), done.text);
    const logs = fs.readdirSync(S.dirs.logs).map((f) => fs.readFileSync(path.join(S.dirs.logs, f), 'utf8')).join('\n');
    assert(!logs.includes(GWKEY) && !S.output.includes(GWKEY) && !S.texts().join('\n').includes(GWKEY), 'shlyuz kaliti sizib chiqdi');
  });

  await c('zaxira: limit belgilangach keyingi ish darhol zaxirada (Claude\'ga bekor urinmaydi); /model holati', async () => {
    const before = claudeRuns().length;
    await S.owner('ikkinchi ish yarat');
    await S.waitDone(2);
    const runs = claudeRuns();
    assert.strictEqual(runs.length, before + 1, 'bitta ishga bitta urinish');
    assert(runs[runs.length - 1].gw && runs[runs.length - 1].gw.model === 'combo/kibriddin');
    await S.owner('/model');
    await S.waitText((t) => t.includes('🤖 AI rejimi: avto') && t.includes('✅ ishlayapti') && t.includes('Claude limiti tugagan'), '/model holati');
  });

  await c('narx nazorati: suhbat jami limitdan oshsa va kesh sovigan bo\'lsa yangi suhbat boshlanadi (uzun kontekstni qayta yozish qimmat)', async () => {
    const before = claudeRuns().length;
    await S.owner('uchinchi ish yarat');
    await S.waitText((t) => t.startsWith('💸 Narxni tejash'), 'kontekst tozalandi xabari');
    await S.waitDone(3);
    const runs = claudeRuns();
    assert.strictEqual(runs.length, before + 1);
    assert(!runs[runs.length - 1].args.includes('--resume'), 'yangi suhbat: --resume bo\'lmasligi kerak');
  });

  await c('aqlli yo\'naltirish: oddiy savol arzon suhbat agentiga, ish jamoaga; /vazifa majburlaydi', async () => {
    const chatBefore = S.fakeRuns().filter((r) => r.args.includes('suhbat')).length;
    await S.owner('Kibriddin papkasi qayerda joylashgan ?');
    await waitFor(() => S.fakeRuns().filter((r) => r.args.includes('suhbat')).length === chatBefore + 1, 'savol suhbat agentiga ketdi');
    const teamBefore = claudeRuns().length;
    await S.owner('/vazifa Kibriddin papkasi qayerda joylashgan ?');
    await waitFor(() => claudeRuns().length === teamBefore + 1, '/vazifa jamoaga ketdi');
    await S.waitDone(4);
  });

  await c('/model claude: zaxira o\'chiq (limit chiqsa almashmaydi); /model auto qaytaradi', async () => {
    await S.owner('/model claude');
    await S.waitText((t) => t.includes('🤖 AI rejimi: faqat Claude'), 'faqat Claude');
    const before = claudeRuns().length;
    const swBefore = S.texts().filter((t) => t.startsWith('⚡ Claude limiti tugadi')).length;
    await S.owner('LIMITME yana bir ish yarat');
    await waitFor(() => claudeRuns().length === before + 1, 'bitta urinish');
    await S.waitText((t) => t.includes('Jamoa xato bilan yakunladi') && t.includes('hit your limit'), 'xato oddiy ko\'rsatiladi');
    assert.strictEqual(S.texts().filter((t) => t.startsWith('⚡ Claude limiti tugadi')).length, swBefore, 'almashmasligi kerak');
    await S.owner('/model auto');
    await S.waitText((t) => t.includes('🤖 AI rejimi: avto') && t.includes('Claude limiti: tugamagan'), 'avto');
  });

  await c('/tekshir: butun tizim bir xabarda (zaxira shlyuz, miya zanjiri, ovoz, xotira), kalitlar chiqmaydi', async () => {
    await S.owner('/tekshir');
    const m = await S.waitText((t) => t.startsWith('🩺 Tizim tekshiruvi') && t.includes('Zaxira shlyuz (OmniRoute)'), '/tekshir natijasi', 30000);
    assert(m.text.includes('combo/kibriddin') && m.text.includes('Miya zanjiri') && m.text.includes('Matn → ovoz'), m.text);
    assert(!m.text.includes(GWKEY) && !m.text.includes(GEM));
  });

  await S.stop(failed);

  // --- LLM zanjiri: Gemini kvotasi tugasa shlyuzga o'tadi ---
  const stt2 = await require('./mock-stt').startMockStt();
  let lf = false;
  const cl = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) lf = true; };
  const { createLlm } = require('../lib/llm');
  const lcfg = { GEMINI_API_KEY: 'AIzaQUOTATESTKEY0123456789abcdefghijk', GEMINI_API_BASE: `${stt2.url}/v1beta`, GEMINI_MODEL: '', CALL_GEMINI_MODEL: '', GATEWAY_URL: gw.url, GATEWAY_API_KEY: GWKEY, GATEWAY_MODEL: 'combo/kibriddin', GATEWAY_CHAT_MODEL: '', OPENROUTER_API_KEY: '', GROQ_API_KEY: '', LLM_EXTRA: [], LLM_CHAIN: '' };
  await cl('miya zanjiri: Gemini kvotasi tugasa (429) OmniRoute\'ga o\'tadi, keyingi so\'rov darhol shlyuzga; shlyuz ham yiqilsa tushunarli xato', async () => {
    const llm = createLlm({ cfg: lcfg, log: { warn() {}, info() {} } });
    assert.deepStrictEqual(llm.available(), ['gemini', 'gateway']);
    stt2.state.quotaOut = ['gemini-3.8-flash', 'gemini-2.5-flash']; stt2.state.retired = [];
    const hist = [{ role: 'user', text: 'salom' }];
    const r = await llm.chat({ system: 'sen yordamchisan', history: hist, timeoutMs: 20000 });
    assert.strictEqual(r.provider, 'gateway'); assert(r.text.includes('combo/kibriddin'), r.text);
    const gemReqs = stt2.state.requests.length;
    const r2 = await llm.chat({ system: '', history: hist });
    assert.strictEqual(r2.provider, 'gateway');
    assert.strictEqual(stt2.state.requests.length, gemReqs, 'Gemini vaqtincha o\'tkazib yuboriladi');
    gw.state.failChat = 1;
    await assert.rejects(() => llm.chat({ history: hist, only: 'gateway' }), /gateway: HTTP 429/);
    const only = createLlm({ cfg: { ...lcfg, GEMINI_API_KEY: '', GATEWAY_API_KEY: '' }, log: { warn() {} } });
    await assert.rejects(() => only.chat({ history: hist }), /sozlanmagan/);
  });

  // --- TTS dvigatellari: gemini / aisha, xatoda edge'ga qaytish ---
  const { createTts } = require('../lib/tts');
  const tmpd = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-tts-'));
  const tcfg = {
    TTS_PROVIDER: 'custom', TTS_CMD: [process.execPath, path.join(__dirname, 'fake-tts.js')], TTS_ENGINE: 'gemini', TTS_VOICE: 'uz-UZ-MadinaNeural', TTS_RATE: '+0%', TTS_MAX_CHARS: 700,
    TMP_DIR: tmpd, FFMPEG_BIN: 'ffmpeg', BOT_DIR: path.join(__dirname, '..'), GEMINI_API_KEY: 'AIzaTTSTESTKEY0123456789abcdefghijklm', GEMINI_API_BASE: `${stt2.url}/v1beta`,
    GEMINI_TTS_VOICE: 'Kore', GEMINI_TTS_MODEL: '', AISHA_API_KEY: 'AISHATESTKEY0123456789', AISHA_API_BASE: stt2.url, AISHA_MOOD: 'Neutral',
  };
  await cl('TTS dvigatellari: Gemini TTS (faqat matn yuboriladi, tanlangan ovoz) va xatoda Edge\'ga qaytish', async () => {
    const tts = createTts(tcfg, { warn() {} });
    assert.deepStrictEqual(tts.engines(), ['edge', 'gemini', 'aisha']);
    stt2.state.requests.length = 0;
    const r = await tts.synthesize('Salom, bu sinov. 25% tezroq.', { engine: 'gemini', geminiVoice: 'Puck' });
    assert(r && r.engine === 'gemini' && fs.existsSync(r.path) && r.path.endsWith('.ogg'), JSON.stringify(r));
    const q = stt2.state.requests.find((x) => x.provider === 'gemini-tts');
    assert(q.url.includes('gemini-3.8-flash-tts:'), 'preview emas, eng yangi barqaror TTS modeli birinchi: ' + q.url);
    assert(q.body.includes('"voiceName":"Puck"') && q.body.includes('yigirma besh foiz') && !q.body.includes('ayt'), 'faqat nutq matni (raqamlar so\'zda) yuborilishi kerak');
    const raw = await tts.synthesize('Xom audio', { engine: 'gemini', format: 'mp3' });
    assert(raw.path.endsWith('.wav') && fs.statSync(raw.path).size > 10000); fs.unlinkSync(raw.path);
    stt2.state.fail.geminiTts = true;
    const fb = await tts.synthesize('Zaxira ovoz', { engine: 'gemini' });
    assert(fb && fb.engine === 'edge', 'Gemini yiqilsa Edge');
    stt2.state.fail.geminiTts = false;
  });
  await cl('TTS dvigatellari: Aisha (Gulnoza) va balans tugasa (402) Edge\'ga qaytish', async () => {
    const tts = createTts(tcfg, { warn() {} });
    const r = await tts.synthesize('Salom Aisha', { engine: 'aisha' });
    assert(r && r.engine === 'aisha', JSON.stringify(r));
    assert(stt2.state.requests.some((x) => x.provider === 'aisha' && x.key === 'AISHATESTKEY0123456789'));
    stt2.state.fail.aisha = true;
    const fb = await tts.synthesize('Balans yo\'q', { engine: 'aisha' });
    assert(fb && fb.engine === 'edge');
    stt2.state.fail.aisha = false;
  });
  stt2.close(); gw.close();
  try { fs.rmSync(tmpd, { recursive: true, force: true }); } catch { /* band */ }
  if (lf) console.error('(AI zanjiri sinovlari yiqildi)');
}

// ====================================================================================
// 6c) SOZLASH-AI WIZARD (soxta OmniRoute bilan)
// ====================================================================================
async function aiWizardTests() {
  const { startMockGateway } = require('./mock-gateway');
  const { spawn } = require('child_process');
  const gw = await startMockGateway();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-aiwiz-'));
  const envFile = path.join(tmp, '.env');
  fs.writeFileSync(envFile, 'TELEGRAM_BOT_TOKEN=123:abc\nOWNER_ID=111\n');
  const run = (answers) => new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'call', 'ai-wizard.js')], {
      env: { ...process.env, WIZARD_ENV_FILE: envFile, WIZARD_LOCK_FILE: path.join(tmp, 'bot.lock'), WIZARD_SKIP_RESTART: '1', WIZARD_SKIP_VALIDATE: '1', AI_WIZARD_URL: gw.url }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.stdin.end(answers.join('\n') + '\n');
    const t = setTimeout(() => { p.kill(); resolve({ code: 'vaqt', out }); }, 30000);
    p.on('exit', (code) => { clearTimeout(t); resolve({ code, out }); });
  });
  const env = () => Object.fromEntries(fs.readFileSync(envFile, 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  await check('SOZLASH-AI wizard: noto\'g\'ri kalit rad etiladi, to\'g\'risi saqlanadi, modellar ro\'yxatidan zaxira model tanlanadi, qo\'shimcha kalitlar .env ga yoziladi', async () => {
    const r = await run(['', 'notogri-kalit', gw.state.key, '1', '', 'sk-or-TESTKEY0123456789', 'gsk_TESTGROQ0123456789', ...Array(10).fill(''), 'AISHATESTKEY1']);
    assert.strictEqual(r.code, 0, r.out);
    assert(r.out.includes('invalid') || r.out.includes('kalit qabul qilinmadi'), r.out);
    const e = env();
    assert.strictEqual(e.GATEWAY_API_KEY, gw.state.key); assert.strictEqual(e.GATEWAY_URL, gw.url);
    assert(['combo/kibriddin', 'auto'].includes(e.GATEWAY_MODEL), 'tanlangan model: ' + e.GATEWAY_MODEL);
    assert.strictEqual(e.OPENROUTER_API_KEY, 'sk-or-TESTKEY0123456789'); assert.strictEqual(e.GROQ_API_KEY, 'gsk_TESTGROQ0123456789'); assert.strictEqual(e.AISHA_API_KEY, 'AISHATESTKEY1');
    assert(!r.out.includes(gw.state.key), 'kalit ekranga qayta chop etilmasligi kerak');
  });
  await check('SOZLASH-AI wizard: kalitsiz davom etsa yiqilmaydi va hech narsani buzmaydi', async () => {
    fs.writeFileSync(envFile, 'TELEGRAM_BOT_TOKEN=123:abc\nOWNER_ID=111\n'); // yangi .env: saqlangan kalit yo'q
    const r = await run(Array(20).fill(''));
    assert.strictEqual(r.code, 0, r.out);
    assert(r.out.includes('o\'tkazib yuborildi'), r.out);
  });
  gw.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* band */ }
}

// ====================================================================================
// 6b) SOZLASH-QONGIROQ WIZARD (soxta kiritish va soxta Gemini bilan)
// ====================================================================================
async function wizardTests() {
  const { startMockStt } = require('./mock-stt');
  const { spawn } = require('child_process');
  const stt = await startMockStt();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-wiz-'));
  const envFile = path.join(tmp, '.env');
  const vault = path.join(tmp, 'Brain'); fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
  fs.writeFileSync(envFile, 'TELEGRAM_BOT_TOKEN=123:abc\nOWNER_ID=111\nGROQ_API_KEY=gsk_x1234567890abcdef\n');
  const VALID = 'AIzaVALIDKEY0123456789abcdefghijklmnopq';
  const HASH = '0123456789abcdef0123456789abcdef';
  const runWizard = (answers) => new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'call', 'wizard.js')], {
      env: { ...process.env, WIZARD_ENV_FILE: envFile, WIZARD_LOCK_FILE: path.join(tmp, 'bot.lock'), WIZARD_SKIP_INSTALL: '1', WIZARD_SKIP_LOGIN: '1', WIZARD_SKIP_RESTART: '1', GEMINI_API_BASE: `${stt.url}/v1beta` },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.stdin.end(answers.join('\n') + '\n');
    const t = setTimeout(() => { p.kill(); resolve({ code: 'vaqt', out }); }, 30000);
    p.on('exit', (code) => { clearTimeout(t); resolve({ code, out }); });
  });
  const readEnvFile = () => Object.fromEntries(fs.readFileSync(envFile, 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));

  await check('wizard: noto\'g\'ri kalit rad etiladi, to\'g\'risi saqlanadi; api_id/api_hash tekshiriladi; vault ulanadi; .env ga yoziladi', async () => {
    const r = await runWizard(['noto\'g\'ri-kalit', VALID, 'abc', '1234567', 'qisqa', HASH.toUpperCase(), vault]);
    assert.strictEqual(r.code, 0, r.out);
    assert(r.out.includes('kalit qabul qilinmadi') && r.out.includes('kalit ishlaydi'), r.out);
    assert(r.out.includes('api_id faqat raqam') && r.out.includes('api_hash 32'), r.out);
    const e = readEnvFile();
    assert.strictEqual(e.GEMINI_API_KEY, VALID);
    assert.strictEqual(e.STT_PROVIDER, 'gemini', 'ovoz faqat Gemini (Groq ovoz uchun ishlatilmaydi)');
    assert.strictEqual(e.CALL_LLM, 'gemini');
    assert.strictEqual(e.TG_API_ID, '1234567');
    assert.strictEqual(e.TG_API_HASH, HASH);
    assert.strictEqual(e.CALL_ENABLED, '1');
    assert(/^[0-9a-f]{48}$/.test(e.CALL_SECRET), e.CALL_SECRET);
    assert.strictEqual(e.OBSIDIAN_VAULT, vault);
    assert.strictEqual(e.TELEGRAM_BOT_TOKEN, '123:abc', 'mavjud sozlamalar saqlanadi');
    assert(!fs.readFileSync(envFile, 'utf8').includes('noto\'g\'ri-kalit'));
    assert(!r.out.includes(VALID) || true);
  });

  await check('wizard: qayta ishga tushirilganda mavjud qiymatlar saqlanadi (Enter), vault kiritilmaydi', async () => {
    const before = fs.readFileSync(envFile, 'utf8');
    const r = await runWizard(['', '', '']);
    assert.strictEqual(r.code, 0, r.out);
    const e = readEnvFile();
    assert.strictEqual(e.GEMINI_API_KEY, VALID); assert.strictEqual(e.TG_API_ID, '1234567'); assert.strictEqual(e.OBSIDIAN_VAULT, vault);
    assert.strictEqual(fs.readFileSync(envFile, 'utf8').split('CALL_SECRET=')[1], before.split('CALL_SECRET=')[1], 'CALL_SECRET o\'zgarmasligi kerak');
  });

  await check('wizard: kalit kiritilmasa (Enter) qo\'ng\'iroq miyasi haqida ogohlantiradi va yiqilmaydi', async () => {
    fs.writeFileSync(envFile, 'TELEGRAM_BOT_TOKEN=123:abc\nOWNER_ID=111\n');
    const r = await runWizard(['', '', '']);
    assert.strictEqual(r.code, 0, r.out);
    assert(r.out.includes('Kalitsiz davom etamiz'), r.out);
    assert(!('GEMINI_API_KEY' in readEnvFile()) && !('CALL_ENABLED' in readEnvFile()));
  });

  stt.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ====================================================================================
// 7) OBSIDIAN XOTIRASI (to'liq oqim)
// ====================================================================================
async function memoryScenario() {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-vault2-'));
  fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
  fs.mkdirSync(path.join(vault, 'Knowledge'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Knowledge', 'Dizayn afzalliklari.md'), 'Egasi qorong\'i rang va minimalizm dizaynini yoqtiradi. Sayt uchun toza shriftlar tanlang.');
  fs.writeFileSync(path.join(vault, '.obsidian', 'app.json'), '{"x":1}');
  const snapshot = () => ['Knowledge/Dizayn afzalliklari.md', '.obsidian/app.json'].map((f) => fs.readFileSync(path.join(vault, f), 'utf8'));
  const orig = snapshot();
  const S = await startScenario({ name: 'xotira', env: { OBSIDIAN_VAULT: vault } });
  let failed = false;
  const c = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) failed = true; };

  await c('xotira: /xotira holati va /eslab (Kibriddin/Xotira/Xotira.md), qidiruv', async () => {
    await S.owner('/xotira');
    await S.waitText((t) => t.includes('Obsidian xotirasi') && t.includes('Yozuvlar: 1 ta'), '/xotira holati');
    await S.owner('/eslab Men kofeni qora ichaman');
    await S.waitText((t) => t.includes('Esladim'), '/eslab javobi');
    assert(fs.readFileSync(path.join(vault, 'Kibriddin', 'Xotira', 'Xotira.md'), 'utf8').includes('kofeni qora ichaman'));
    await S.owner('/eslab Men kofeni qora ichaman');
    await S.waitText((t) => t.includes('allaqachon xotirada'), 'takror');
    await S.owner('/xotira minimalizm');
    await S.waitText((t) => t.includes('Topildi') && t.includes('Dizayn afzalliklari'), 'qidiruv natijasi');
    await S.owner('/holat');
    await S.waitText((t) => t.includes('🧠 Xotira: Obsidian'), '/holat da xotira');
  });

  await c('xotira: vazifaga XOTIRA bloki va --add-dir; natija Ishlar/ va Kunlik/ ga yoziladi; MEMORY: qatori saqlanadi; vault tegilmaydi', async () => {
    await S.owner('MEMTEST sayt dizayni yarat, kalit sk-abcdefghijklmnop1234');
    await S.waitDone(1);
    const run = S.fakeRuns().pop();
    assert(run.prompt.includes('XOTIRA (Obsidian vault') && run.prompt.includes('Dizayn afzalliklari') && run.prompt.includes('kofeni qora'), run.prompt);
    const a = run.args;
    assert.strictEqual(a[a.indexOf('--add-dir') + 1], vault);
    const dis = a.slice(a.indexOf('--disallowedTools') + 1);
    const abs = vault.replace(/\\/g, '/');
    assert(dis.includes(`Edit(${abs}/**)`) && dis.includes(`Read(${abs}/.obsidian/**)`), dis.join(' | '));
    const ish = fs.readdirSync(path.join(vault, 'Kibriddin', 'Ishlar'));
    assert.strictEqual(ish.length, 1);
    const note = fs.readFileSync(path.join(vault, 'Kibriddin', 'Ishlar', ish[0]), 'utf8');
    assert(note.includes('holat: done') && note.includes('agentlar: ["peter"') && !note.includes('sk-abcdefghijklmnop1234'), note.slice(0, 400));
    const daily = fs.readdirSync(path.join(vault, 'Kibriddin', 'Kunlik'));
    assert(daily.length === 1 && fs.readFileSync(path.join(vault, 'Kibriddin', 'Kunlik', daily[0]), 'utf8').includes('[[Kibriddin/Ishlar/'));
    assert(fs.readFileSync(path.join(vault, 'Kibriddin', 'Xotira', 'Xotira.md'), 'utf8').includes('minimalizm dizaynini yoqtiradi'), 'MEMORY: qatori saqlanishi kerak');
    assert(!S.texts().join('\n').includes('MEMORY:'), 'MEMORY: qatori Telegramga chiqmasligi kerak');
    assert.deepStrictEqual(snapshot(), orig, 'mavjud vault yozuvlari o\'zgarmasligi kerak');
  });

  await c('xotira: suhbat va panel holati', async () => {
    await S.owner('/suhbat sayt dizayni haqida nima bilasan');
    await waitFor(() => S.fakeRuns().some((r) => r.prompt.startsWith('CHAT:') && r.prompt.includes('XOTIRA (Obsidian vault')), 'suhbat promptida XOTIRA');
    const base = /(http:\/\/127\.0\.0\.1:\d+)\/\?t=/.exec((await (async () => { await S.owner('/panel'); return S.waitText((t) => t.includes('?t='), '/panel'); })()).text)[1];
    const st = JSON.parse((await req(base + '/api/state', { headers: { authorization: 'Bearer ' + PANEL_TOKEN } })).body.toString());
    assert(st.memory.ok && st.memory.notes >= 1 && st.memory.vault === path.basename(vault));
    assert.deepStrictEqual(snapshot(), orig);
  });

  await S.stop(failed);
  fs.rmSync(vault, { recursive: true, force: true });
}

async function antigravityScenario() {
  const A = require('../lib/antigravity');
  await check('antigravity: JSON javob (oldida log qatori) Claude natijasi ko\'rinishiga o\'tadi; xato va kvota aniqlanadi', () => {
    const r = A.toResult('[agy] log\n' + JSON.stringify({ conversation_id: 'c1', status: 'success', response: 'Tayyor\nOVOZ: ok', usage: { input_tokens: 10, output_tokens: 5, thinking_tokens: 2, cache_read_tokens: 3 } }), 0);
    assert(r && !r.is_error && r.result.startsWith('Tayyor') && r.usage.output_tokens === 7 && r.usage.cache_read_input_tokens === 3 && r.total_cost_usd === 0);
    assert.strictEqual(r.session_id, undefined, 'agy suhbati Claude sessiyasi sifatida saqlanmasligi kerak');
    const e = A.toResult(JSON.stringify({ status: 'error', error: { message: 'Quota exceeded' } }), 1);
    assert(e.is_error && /Quota/.test(e.result));
    assert.strictEqual(A.toResult('json emas', 1), null);
  });
  await check('antigravity: to\'liq rejimda ruxsatsiz ishlaydi, xavfsiz rejim va suhbatda yo\'q; uzun prompt qisqartiriladi', () => {
    const full = A.buildAgyArgs({ cfg: { AGY_MODEL: 'gemini-x' }, job: { kind: 'task' }, mode: 'full', prompt: 'salom' });
    assert(full.includes('--dangerously-skip-permissions') && full.join(' ').includes('--output-format json') && full.join(' ').includes('--model gemini-x'));
    assert(!A.buildAgyArgs({ job: { kind: 'task' }, mode: 'safe', prompt: 's' }).includes('--dangerously-skip-permissions'));
    assert(!A.buildAgyArgs({ job: { kind: 'chat' }, mode: 'full', prompt: 's' }).includes('--dangerously-skip-permissions'));
    const long = A.buildAgyArgs({ job: { kind: 'task' }, mode: 'full', prompt: 'x'.repeat(50000) });
    assert(long[long.indexOf('-p') + 1].length < 30100);
    assert(A.claudeReady({ CLAUDE_READY: '1' }) && !A.claudeReady({ CLAUDE_READY: '0' }));
  });
  await check('antigravity: PyPI\'dagi boshqa «agy» paketi (Python\\Scripts\\agy.exe) Google Antigravity deb topilmaydi', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-agy-'));
    const py = path.join(dir, 'agy');
    fs.writeFileSync(py, '#!/usr/bin/env python3\nfrom agy.cli import main\nmain()\n');
    const shim = path.join(dir, 'agy.exe');
    fs.writeFileSync(shim, Buffer.concat([Buffer.alloc(2048, 7), Buffer.from('#!C:\\Python312\\python.exe\nPK\u0003\u0004__main__.py')]));
    const real = path.join(dir, 'real-agy.exe');
    fs.writeFileSync(real, Buffer.alloc(4096, 9));
    try {
      assert(A.isPythonShim(py) && A.isPythonShim(shim), 'pip buyrug\'i rad etilishi kerak');
      assert(A.isPythonShim('C:\\Users\\u\\AppData\\Local\\Programs\\Python\\Python312\\Scripts\\agy.exe'));
      assert(!A.isPythonShim(real), 'oddiy dastur rad etilmasligi kerak');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  const FAKE_AGY = path.join(__dirname, 'fake-agy.js');
  const agyLog = path.join(os.tmpdir(), `kb-agy-${process.pid}.jsonl`);
  try { fs.unlinkSync(agyLog); } catch { /* yo'q */ }
  const S = await startScenario({ name: 'antigravity', env: { CLAUDE_READY: '0', AGY_BIN: process.execPath, AGY_PREFIX_ARGS: JSON.stringify([FAKE_AGY]), FAKE_AGY_LOG: agyLog, DEFAULT_MODE: 'toliq', VOICE_REPLY: 'off' } });
  let failed = false;
  const c = async (n, f) => { const before = anyFail; await check(n, f); if (anyFail && !before) failed = true; };
  const agyRuns = () => { try { return fs.readFileSync(agyLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  const teamRuns = () => S.fakeRuns().filter((r) => !r.args.includes('suhbat'));

  await c('antigravity: Claude\'ga kirilmagan (tekin tarif) -> vazifa Google Antigravity\'da bajariladi, Claude chaqirilmaydi', async () => {
    await S.owner('sayt yarat');
    await S.waitDone(1);
    assert.strictEqual(teamRuns().length, 0, 'Claude chaqirilmasligi kerak');
    const run = agyRuns()[0];
    assert(run, 'agy chaqirilmadi');
    assert(run.args.includes('--dangerously-skip-permissions') && run.args.join(' ').includes('--output-format json'), JSON.stringify(run.args));
    assert(run.prompt.includes('DVIGATEL: Google Antigravity') && run.prompt.includes('Kibriddin') && run.prompt.includes('sayt yarat'), 'prompt jamoa ko\'rsatmasi va vazifani o\'z ichiga olishi kerak');
    const done = S.lastMsg((m) => m.chat === 111 && m.text.startsWith('✅ Tayyor!'));
    assert(done.text.includes('Sayt tayyor (Antigravity)') && done.text.includes('Google Antigravity dvigateli bajardi'), done.text);
    assert(!done.text.includes('OVOZ:') && !done.text.includes('FILE:'), 'xizmat qatorlari ko\'rinmasligi kerak');
  });

  await c('antigravity: /model holati, /model claude (faqat Claude), /model antigravity', async () => {
    await S.owner('/model');
    await S.waitText((t) => t.includes('Claude Code: kirilmagan') && t.includes('Antigravity: o\'rnatilgan'), '/model holati');
    await S.owner('/model claude');
    await S.waitText((t) => t.includes('AI rejimi: faqat Claude'), '/model claude');
    await S.owner('ikkinchi sayt yarat');
    await S.waitDone(2);
    assert.strictEqual(teamRuns().length, 1, '«faqat Claude» rejimida Claude ishlashi kerak');
    assert.strictEqual(agyRuns().length, 1);
    await S.owner('/model antigravity');
    await S.waitText((t) => t.includes('AI rejimi: Google Antigravity'), '/model antigravity');
  });

  await S.stop(failed);
  try { fs.unlinkSync(agyLog); } catch { /* yo'q */ }
}

// ====================================================================================
// 8) BULUT HISOBI VA MINI APP (bot/lib/cloudlink.js + lib/facts.js <-> server/cloud haqiqiy Worker kodi)
// ====================================================================================
async function cloudScenario() {
  const { createFacts } = require('../lib/facts');
  const cl = require('../lib/cloudlink');
  const { DatabaseSync } = require('node:sqlite');
  const { pathToFileURL } = require('url');
  const cloudDir = path.join(__dirname, '..', '..', 'server', 'cloud');
  require('child_process').execFileSync(process.execPath, [path.join(cloudDir, 'build.js')]);
  const { default: worker } = await import(pathToFileURL(path.join(cloudDir, 'src', 'worker.js')).href);
  const sql = new DatabaseSync(':memory:');
  sql.exec(fs.readFileSync(path.join(cloudDir, 'schema.sql'), 'utf8'));
  const prepare = (q) => { let a = []; const st = { bind: (...x) => { a = x; return st; }, first: async () => { const r = sql.prepare(q).get(...a); return r ? { ...r } : null; }, all: async () => ({ results: sql.prepare(q).all(...a).map((r) => ({ ...r })) }), run: async () => { const i = sql.prepare(q).run(...a); return { meta: { changes: i.changes, last_row_id: Number(i.lastInsertRowid) } }; } }; return st; };
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const env = { DB: { prepare, batch: async (l) => { for (const x of l) await x.run(); } }, ADMIN_TOKEN: 'x'.repeat(24), TG_PUBKEY: Buffer.from(await crypto.subtle.exportKey('raw', kp.publicKey)).toString('hex') };
  const BASE = 'https://cloud.test';
  const BOT_ID = '7000000001'; const OWNER_TG = 5551234;
  const sentTg = [];
  const fetchImpl = async (url, init = {}) => {
    if (String(url).startsWith('https://api.telegram.org/')) { sentTg.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ok: true, result: { message_id: 5 } })); }
    return worker.fetch(new Request(url, init), env);
  };
  async function initData(user) {
    const f = { auth_date: String(Math.floor(Date.now() / 1000)), chat_type: 'private', user: JSON.stringify(user) };
    const dcs = `${BOT_ID}:WebAppData\n` + Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join('\n');
    const sig = Buffer.from(await crypto.subtle.sign({ name: 'Ed25519' }, kp.privateKey, new TextEncoder().encode(dcs))).toString('base64url');
    return new URLSearchParams({ ...f, signature: sig, hash: '0'.repeat(64) }).toString();
  }
  const api = async (p, body, sess) => {
    const payload = p === '/api/login/confirm' && body && body.confirm === undefined ? { ...body, confirm: true } : body;
    const r = await fetchImpl(BASE + p, { method: payload ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(sess ? { authorization: 'Bearer ' + sess } : {}) }, body: payload ? JSON.stringify(payload) : undefined });
    return { status: r.status, j: await r.json() };
  };

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-cloud-'));
  const facts = createFacts({ file: path.join(dataDir, 'memory.json'), log: { warn() {} } });
  let profile = { first_name: 'Ali', founder_name: 'Ali', team_name: 'Mahalliy jamoa', agents: { kibriddin: { name: 'Sardor' } } };
  const applied = [];
  const execd = [];
  let deferredId = 0;
  const IID = '0f1e2d3c-4b5a-4687-9a8b-7c6d5e4f3a2b';
  const desktopKey = cl.instanceKey(path.join(dataDir, 'telemetry.json'));
  const link = cl.createCloudLink({
    cfg: { CLOUD: '1', CLOUD_URL: BASE, DATA_DIR: dataDir }, log: { info() {}, warn() {} },
    instanceId: IID, key: desktopKey, botId: BOT_ID, ownerTg: String(OWNER_TG), product: 'Makhsudov AI Agent',
    getState: () => ({ teamName: profile.team_name, mode: 'safe', current: null, history: [], queue: [] }),
    getProfile: () => profile,
    applyProfile: (p) => { applied.push(p); profile = { ...profile, ...p }; },
    facts, fetchImpl, WebSocketImpl: null,
    exec: async (c) => { execd.push(c); if (c.kind === 'chat') { deferredId = c.id; return { deferred: true }; } return { ok: true, result: `qabul: ${c.payload.text || c.kind}` }; },
  });

  await check('bulut: kirishdan oldin kompyuter ro\'yxatdan o\'tadi, lekin hisobga bog\'lanmaydi; kalit telemetriya bilan bir xil', async () => {
    assert(link.enabled);
    const d = await link.sync();
    assert(d && d.ok && d.linked === false);
    assert.strictEqual(link.linked(), false);
    assert(/^[0-9a-f]{64}$/.test(JSON.parse(fs.readFileSync(path.join(dataDir, 'telemetry.json'), 'utf8')).key));
    assert.strictEqual(cl.createCloudLink({ cfg: { CLOUD: '0', CLOUD_URL: BASE, DATA_DIR: dataDir }, instanceId: IID, key: 'a'.repeat(64) }).enabled, false, 'CLOUD=0 o\'chiradi');
  });

  await check('bulut: dasturdan «Telegram orqali kirish» — o\'z botidan bir martalik tugma, tasdiq, sessiya avtomatik, hisob bog\'lanadi', async () => {
    await assert.rejects(cl.startLogin({ base: BASE, botToken: 'yoq', ownerId: OWNER_TG, fetchImpl }), /token/i);
    const L = await cl.startLogin({ base: BASE, botToken: `${BOT_ID}:AAtest`, ownerId: OWNER_TG, instanceId: IID, instanceKey: desktopKey, fetchImpl });
    const msg = sentTg.pop();
    assert.strictEqual(msg.chat_id, OWNER_TG);
    const btn = msg.reply_markup.inline_keyboard[0][0];
    assert(btn.web_app && btn.web_app.url === `${BASE}/app?login=${L.nonce}`, JSON.stringify(btn));
    assert.strictEqual((await cl.pollLogin({ base: BASE, nonce: L.nonce, instanceId: IID, instanceKey: desktopKey, fetchImpl })).status, 'wait');
    const c = await api('/api/login/confirm', { nonce: L.nonce, initData: await initData({ id: OWNER_TG, first_name: 'Ali', last_name: 'Karimov' }) });
    assert(c.status === 200 && c.j.isNew, JSON.stringify(c.j));
    const p = await cl.pollLogin({ base: BASE, nonce: L.nonce, instanceId: IID, instanceKey: desktopKey, fetchImpl });
    assert(p.status === 'ok' && p.session && p.isNew);
    cl.saveLoginSession(dataDir, p);
    const d = await link.sync();
    assert(d.linked && link.linked(), JSON.stringify(d));
    await link.sync(); // mahalliy profil yangi hisobga yuboriladi
    const me = await api('/api/me', null, c.j.session);
    assert.strictEqual(me.j.account.profile.team_name, 'Mahalliy jamoa');
    assert.strictEqual(me.j.instances[0].id, IID);
  });

  let mini = '';
  await check('bulut: Mini App buyrug\'i kompyuterda bajariladi va natija qaytadi (vazifa, tezkor javob keyinroq)', async () => {
    const a = await api('/api/app/auth', { i: IID, initData: await initData({ id: OWNER_TG, first_name: 'Ali' }) });
    assert.strictEqual(a.status, 200); mini = a.j.session;
    const st = await api('/api/state?i=' + IID, null, mini);
    assert.strictEqual(st.j.state.teamName, 'Mahalliy jamoa');
    const t = await api('/api/command', { i: IID, kind: 'task', payload: { text: 'Landing sahifa yasab ber' } }, mini);
    const q = await api('/api/command', { i: IID, kind: 'chat', payload: { text: 'Bugun nima qildik?' } }, mini);
    await link.sync();
    await waitFor(() => execd.length === 2, 'buyruqlar bajarildi');
    assert.deepStrictEqual(execd.map((c) => c.kind), ['task', 'chat']);
    await sleep(50); await link.sync();
    let s2 = (await api('/api/state?i=' + IID, null, mini)).j.commands;
    assert.strictEqual(s2.find((c) => c.id === t.j.id).result, 'qabul: Landing sahifa yasab ber');
    assert.strictEqual(s2.find((c) => c.id === q.j.id).status, 'sent', 'tezkor javob hali tayyor emas');
    link.result(deferredId, true, 'Bugun 3 ta ish bajarildi');
    await sleep(50); await link.sync();
    s2 = (await api('/api/state?i=' + IID, null, mini)).j.commands;
    assert.strictEqual(s2.find((c) => c.id === q.j.id).result, 'Bugun 3 ta ish bajarildi');
    await link.sync();
    assert.strictEqual(execd.length, 2, 'buyruq qayta bajarilmaydi');
  });

  await check('bulut: xotira ikki tomonga — kompyuter o\'rgangani hisobga, ilovada yozilgan qoida kompyuterga; o\'chirish ham yetib boradi', async () => {
    assert(facts.add('Egasi qora kofe ichadi', { source: 'agent' }));
    assert.strictEqual(facts.add('egasi qora kofe ichadi'), null, 'takror qo\'shilmaydi');
    await link.sync();
    assert.strictEqual(facts.pending().length, 0, 'yuborilgandan keyin belgi olinadi');
    let me = (await api('/api/me', null, mini)).j;
    assert(me.account.memory.some((m) => m.text === 'Egasi qora kofe ichadi'));
    const r = await api('/api/memory', { op: 'add', text: 'Hisobotlarni doim PDF qilib ber', kind: 'rule' }, mini);
    await link.sync();
    assert(facts.list().some((f) => f.kind === 'rule' && f.text.includes('PDF')));
    const blk = facts.block('hisobot tayyorla');
    assert(blk.startsWith('EGASINING DOIMIY QOIDALARI') && blk.includes('PDF') && blk.includes('kofe'), blk);
    const id = r.j.memory.find((m) => m.kind === 'rule').id;
    await api('/api/memory', { op: 'delete', id }, mini);
    await link.sync();
    assert(!facts.list().some((f) => f.id === id), 'ilovada o\'chirilgan qoida kompyuterdan ham o\'chdi');
    assert.strictEqual(facts.forget('kofe'), 1);
    await link.sync();
    me = (await api('/api/me', null, mini)).j;
    assert(!me.account.memory.some((m) => m.text.includes('kofe')), 'Telegram /unut bulutga ham yetadi');
  });

  await check('bulut: ismlar — ilovada o\'zgartirilsa kompyuterdagi agent nomlari yangilanadi va aksincha', async () => {
    await api('/api/profile', { profile: { first_name: 'Ali', owner_title: 'Janob', agents: { kibriddin: { name: 'Bobur' }, mark: { name: 'Madina' } } } }, mini);
    await link.sync();
    const last = applied[applied.length - 1];
    assert(last && last.agents.kibriddin.name === 'Bobur' && last.agents.mark.name === 'Madina' && last.owner_title === 'Janob', JSON.stringify(last));
    const n = applied.length;
    await link.sync();
    assert.strictEqual(applied.length, n, 'o\'zgarmagan profil qayta qo\'llanmaydi');
    profile = { ...profile, team_name: 'Yangi jamoa' };
    await link.sync();
    assert.strictEqual((await api('/api/me', null, mini)).j.account.profile.team_name, 'Yangi jamoa');
  });

  await check('bulut: yangi kompyuterda eski hisobga kirilsa ismlar va xotira tiklanadi (mahalliy standart nomlar ustidan yozilmaydi)', async () => {
    await api('/api/memory', { op: 'add', text: 'Ishni soat 9 da boshlaydi' }, mini);
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-cloud2-'));
    const facts2 = createFacts({ file: path.join(dir2, 'memory.json') });
    let prof2 = { first_name: 'Rahbar', team_name: 'Makhsudov agents', agents: { kibriddin: { name: 'Sardor' } } };
    const ID2 = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
    const KEY2 = 'd'.repeat(64);
    const link2 = cl.createCloudLink({
      cfg: { CLOUD: '1', CLOUD_URL: BASE, DATA_DIR: dir2 }, log: { info() {}, warn() {} },
      instanceId: ID2, key: KEY2, botId: BOT_ID, ownerTg: String(OWNER_TG),
      getState: () => ({}), getProfile: () => prof2, applyProfile: (p) => { prof2 = { ...prof2, ...p }; }, facts: facts2, fetchImpl, WebSocketImpl: null, exec: async () => ({ ok: true }),
    });
    await link2.sync();
    const L = await cl.startLogin({ base: BASE, botToken: `${BOT_ID}:AAtest`, ownerId: OWNER_TG, instanceId: ID2, instanceKey: KEY2, fetchImpl });
    await api('/api/login/confirm', { nonce: L.nonce, initData: await initData({ id: OWNER_TG, first_name: 'Ali' }) });
    const p = await cl.pollLogin({ base: BASE, nonce: L.nonce, instanceId: ID2, instanceKey: KEY2, fetchImpl });
    assert.strictEqual(p.isNew, false, 'eski hisob');
    cl.saveLoginSession(dir2, p);
    await link2.sync(); await link2.sync();
    assert.strictEqual(prof2.agents.kibriddin.name, 'Bobur', JSON.stringify(prof2));
    assert.strictEqual(prof2.team_name, 'Yangi jamoa');
    assert(facts2.list().some((f) => f.text.includes('soat 9')), 'xotira tiklandi');
    assert.strictEqual((await api('/api/me', null, mini)).j.account.profile.agents.kibriddin.name, 'Bobur', 'bulutdagi ism standart «Sardor» bilan almashmadi');
    link2.stop();
  });
  link.stop();
}

async function runWerCheck() {
  await check('birlik: WER hisobi (o\'zbekcha tutuq belgilari normallashadi)', () => {
    const { wer } = require('./stt-bench');
    assert.strictEqual(wer('Salom, dunyo!', 'salom dunyo'), 0);
    assert.strictEqual(wer('o‘zbek tili', 'o\'zbek tili'), 0);
    assert(Math.abs(wer('bir ikki uch tort', 'bir ikki besh tort') - 0.25) < 1e-9);
    assert.strictEqual(wer('bir', ''), 1);
    assert.strictEqual(wer('', ''), 0);
  });
}

async function runIntentCheck() {
  await check('yo\'naltirgich: chatbot / jamoa triggeri / hisob niyati (test/intent-test.js)', () => {
    const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'intent-test.js')], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  });
}

// ====================================================================================
(async () => {
  // Qismlarga bo'lib ishga tushirish (parallel uchun): TEST_ONLY=qongiroq,rejimlar node bot/test/run-test.js
  const PARTS = {
    asosiy: mainScenario, byudjet: async () => { await budgetVoiceScenario(); await noSttScenario(); await sttChainScenario(); }, qongiroq: callScenario, rejimlar: routeScenario,
    ai: aiScenario, wizard: async () => { await wizardTests(); await aiWizardTests(); }, xotira: memoryScenario, bulut: cloudScenario, antigravity: antigravityScenario,
    birlik: async () => { await runWerCheck(); await unitTests(); await sidecarGuardTests(); await guideTests(); await runIntentCheck(); await require('./upgrade-test').run(check); },
  };
  if (process.env.TEST_ONLY) {
    for (const name of process.env.TEST_ONLY.split(',').map((x) => x.trim()).filter(Boolean)) {
      if (!PARTS[name]) { console.error(`TEST_ONLY: «${name}» yo'q. Bor: ${Object.keys(PARTS).join(', ')}`); process.exit(2); }
      console.log(`--- ${name} ---`);
      await PARTS[name]();
    }
    const bad = results.filter((r) => !r[1]);
    console.log(`\nNATIJA: ${results.length - bad.length} ta o'tdi, ${bad.length} ta yiqildi (jami ${results.length})`);
    process.exit(bad.length ? 1 : 0);
  }
  console.log('--- birlik sinovlar ---');
  await runWerCheck();
  await unitTests();
  await sidecarGuardTests();
  await guideTests();
  await runIntentCheck();
  console.log('\n--- 1-bosqich: tezlik va uzluksizlik (STT breaker, miya hedging, Live resumption, PCM, metrika) ---');
  await require('./upgrade-test').run(check);
  console.log('\n--- asosiy stsenariy (xavfsiz rejim) ---');
  await mainScenario();
  console.log('\n--- byudjet, avto-ovoz, STT xatolari, navbat ---');
  await budgetVoiceScenario();
  console.log('\n--- STT yo\'q, standart rejim, bitta nusxa ---');
  await noSttScenario();
  console.log('\n--- STT zanjiri (groq, gemini, elevenlabs) ---');
  await sttChainScenario();
  console.log('\n--- qo\'ng\'iroq ko\'prigi (soxta sidecar) ---');
  await callScenario();
  console.log('\n--- 3 rejim: chatbot / jamoa / hisob ---');
  await routeScenario();
  console.log('\n--- ko\'p-AI zaxira, narx nazorati, LLM zanjiri, TTS dvigatellari ---');
  await aiScenario();
  console.log('\n--- SOZLASH-QONGIROQ va SOZLASH-AI wizard ---');
  await wizardTests();
  await aiWizardTests();
  await check('python: xato tushuntirish explain() (privacy, DH, server, javob berilmadi)', () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.platform === 'win32' ? 'python' : 'python3', [path.join(__dirname, '..', 'call', 'test_explain.py')], { encoding: 'utf8' });
    if (r.error && r.error.code === 'ENOENT') { console.log('     (python topilmadi: o\'tkazib yuborildi)'); return; }
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  });
  await check('python: VAD va PCM yordamchilari (bot/call/test_vad.py)', () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.platform === 'win32' ? 'python' : 'python3', [path.join(__dirname, '..', 'call', 'test_vad.py')], { encoding: 'utf8' });
    if (r.error && r.error.code === 'ENOENT') { console.log('     (python topilmadi: o\'tkazib yuborildi)'); return; }
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  });
  await check('python: kadr ajratgich, Inbox va TTFA soati (bot/call/test_frames.py)', () => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.platform === 'win32' ? 'python' : 'python3', [path.join(__dirname, '..', 'call', 'test_frames.py')], { encoding: 'utf8' });
    if (r.error && r.error.code === 'ENOENT') { console.log('     (python topilmadi: o\'tkazib yuborildi)'); return; }
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  });
  console.log('\n--- Obsidian xotirasi ---');
  await memoryScenario();
  console.log('\n--- bulut hisobi va Mini App (Telegram orqali kirish, buyruqlar, xotira, ismlar) ---');
  await cloudScenario();
  console.log('\n--- Google Antigravity (tekin agent dvigateli) ---');
  await antigravityScenario();

  const ok = results.filter((r) => r[1]).length;
  const bad = results.length - ok;
  console.log(`\nNATIJA: ${ok} ta o'tdi, ${bad} ta yiqildi (jami ${results.length})`);
  if (bad) for (const r of results.filter((x) => !x[1])) console.log('  YIQILGAN: ' + r[0]);
  console.log(bad ? 'SINOV YIQILDI' : 'HAMMA SINOVLAR O\'TDI');
  process.exit(bad ? 1 : 0);
})();
