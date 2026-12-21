'use strict';
/**
 * Ish oqimi (lib/workflow.js), tejamkor ishga tushirish (lib/claude-flags.js) va prompt hajmi.
 * Tarmoq va haqiqiy AI ishlatilmaydi:  node bot/test/workflow-test.js
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-flow-'));
process.env.BOT_DATA_DIR = TMP;
const wf = require('../lib/workflow');
const flags = require('../lib/claude-flags');
const { buildClaudeArgs } = require('../lib/modes');
const { buildPrompt, tokensOf, Jobs } = require('../lib/jobs');
const st = require('../lib/settings');

let pass = 0; let fail = 0;
async function check(name, fn) {
  try { await fn(); pass++; console.log('PASS  ' + name); } catch (e) { fail++; console.log('FAIL  ' + name + '\n      ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n      ')); }
}
const plan = (text, style, extra = {}) => wf.plan({ text, ...extra }, style);
const CFG = { PREFIX_ARGS: [], MODEL: '', FULL_PERMISSION_MODE: 'bypassPermissions' };
const ALL = { supported: new Set(['--effort', '--strict-mcp-config', '--settings', '--setting-sources', '--no-chrome', '--disable-slash-commands', '--tools']), settingsFile: 'C:/d/claude-clean.json', userSource: false };

(async () => {
  await check('hajm: mayda tuzatish kichik, oddiy sayt orta, platforma katta', () => {
    for (const [t, size] of [
      ['Saytdagi sarlavha rangini ko\'k qilib o\'zgartir', 'kichik'],
      ['Botdagi salomlashish matnini tuzat', 'kichik'],
      ['Choyxona uchun landing sahifa yasab ber, menyu va manzil bo\'lsin', 'orta'],
      ['Kalkulyator dasturi yoz', 'orta'],
      ['Menga oddiy bir sahifali sayt qilib ber', 'kichik'],
      ['Noldan CRM tizimi yarat: login, mijozlar bazasi va hisobotlar', 'katta'],
      ['Onlayn do\'kon qil, to\'lov tizimi ham bo\'lsin', 'katta'],
      ['Shu matnni ingliz tiliga tarjima qil', 'kichik'],
      ['Oylik xarajatlar uchun Excel jadval tayyorla', 'kichik'],
    ]) assert.strictEqual(plan(t).size, size, `${t} -> ${plan(t).size} (${plan(t).why})`);
  });

  await check('hajm: ko\'p talabli matn katta bo\'ladi (bandlar va «va yana»)', () => {
    const list = 'Sayt qil:\n- bosh sahifa\n- narxlar\n- galereya\n- aloqa formasi\n- savollar\n- blog';
    assert.strictEqual(plan(list).size, 'katta');
    assert.strictEqual(wf.demands(list), 6);
    assert(wf.demands('sayt qil va yana logotip qo\'y va yana narxlar qo\'sh') >= 3);
    assert.strictEqual(wf.demands('kalkulyator yoz'), 1);
  });

  await check('tur: hisob, media, hujjat, tahlil, kompyuter, kod', () => {
    for (const [t, kind] of [
      ['Agent hisobini tekshir, kim yozdi?', 'hisob'], ['Rasmlardan 30 soniyalik reels montaj qil', 'media'], ['Ijara shartnomasini Word hujjatida yoz', 'hujjat'],
      ['Raqobatchilar narxini taqqosla', 'tahlil'], ['Ekranni ko\'r va brauzerni och', 'kompyuter'], ['Telegram bot yoz', 'kod'], ['Salom', 'umumiy'],
    ]) assert.strictEqual(plan(t).kind, kind, `${t} -> ${plan(t).kind}`);
    assert.deepStrictEqual(plan('Agent hisobini tekshir').team, ['akkaunt']);
    // «sayt» so'zi bor joyda so'z ichidagi moslik adashtirmasin
    assert.strictEqual(plan('Robototexnika haqida maqola yoz').kind, 'tahlil');
  });

  await check('uslub: tejamkor bir pog\'ona kichraytiradi, puxta kattalashtiradi', () => {
    const t = 'Choyxona uchun landing sahifa yasab ber';
    assert.strictEqual(plan(t, 'auto').size, 'orta');
    assert.strictEqual(plan(t, 'tejamkor').size, 'kichik');
    assert.strictEqual(plan(t, 'puxta').size, 'katta');
    assert.strictEqual(plan('Shu matnni tarjima qil', 'puxta').size, 'orta');
    assert.strictEqual(plan(t, 'yolgon').style, 'auto');
    assert.deepStrictEqual(plan('Noldan CRM yarat').team, ['peter', 'mark', 'jackson', 'tester']);
    assert(plan('Loyiha taqdimoti', 'auto', { presentation: true }).team.includes('abbos-marketing'));
  });

  await check('oqim matni: kichikda subagent yo\'q, sifat mezoni ish turiga mos, davomida qisqaradi', () => {
    const small = wf.flowBlock(plan('Botdagi matnni tuzat'));
    assert(/Subagent chaqirma/.test(small) && /USTUN/.test(small) && /360 px/.test(small));
    const doc = wf.flowBlock(plan('Excel jadval tayyorla'));
    assert(/yig'indilar/.test(doc) && !/360 px/.test(doc));
    const big = plan('Noldan CRM yarat');
    assert(/TEJAMKORLIK/.test(wf.flowBlock(big)) && !/TEJAMKORLIK/.test(wf.flowBlock(big, { resumed: true })));
    assert(/ketma-ket/.test(wf.flowBlock(big, { solo: true })) && !/`peter`/.test(wf.flowBlock(big, { solo: true })));
  });

  await check('prompt: davom etayotgan ishda qo\'llanma va usullar takrorlanmaydi', () => {
    const guide = () => 'QOLLANMA '.repeat(300);
    const mk = (text) => ({ kind: 'task', text });
    const first = buildPrompt(mk('Choyxona uchun sayt yasa'), false, 'safe', guide);
    const next = buildPrompt(mk('Choyxona uchun sayt yasa'), true, 'safe', guide);
    assert(first.includes('QOLLANMA') && !next.includes('QOLLANMA'));
    assert(next.length < first.length * 0.4, `${next.length} / ${first.length}`);
    assert(!/Usullar: video/.test(first), 'kod ishiga video usullari kerak emas');
    assert(/Usullar: video/.test(buildPrompt(mk('Rasmlardan reels montaj qil'), false, 'safe', guide)));
    assert(next.includes('Choyxona uchun sayt yasa') && /TEAM:/.test(next));
    const chat = { kind: 'chat', source: 'text', text: 'salom' };
    assert(buildPrompt(chat, false, 'safe', guide).includes('QOLLANMA') && !buildPrompt(chat, true, 'safe', guide).includes('QOLLANMA'));
  });

  await check('bayroqlar: faqat claude bilganlari qo\'shiladi; eski versiyada hech narsa o\'zgarmaydi', () => {
    const job = { kind: 'task', text: 'x', presentation: true };
    const before = buildClaudeArgs({ cfg: CFG, job, mode: 'full' });
    const old = buildClaudeArgs({ cfg: CFG, job, mode: 'full', flags: flags.NONE, work: { clean: true }, effort: 'high' });
    assert.deepStrictEqual(old, before);
    const a = buildClaudeArgs({ cfg: CFG, job, mode: 'full', flags: ALL, work: { clean: true, skills: false }, effort: 'medium' });
    const s = a.join(' ');
    assert(s.includes('--effort medium') && s.includes('--strict-mcp-config') && s.includes('--settings C:/d/claude-clean.json') && s.includes('--disable-slash-commands') && s.includes('--setting-sources project,local'), s);
    assert(a.indexOf('--tools') > a.indexOf('--effort') && a.slice(a.indexOf('--tools')).includes('Agent') && a.includes('PowerShell'));
  });

  await check('bayroqlar: o\'chirilgan rejim, shaxsiy ko\'nikmalar, xavfsiz rejim, suhbat', () => {
    const job = { kind: 'task', text: 'x', presentation: true };
    const off = buildClaudeArgs({ cfg: CFG, job, mode: 'full', flags: ALL, work: { clean: false }, effort: 'high' });
    assert(off.includes('--effort') && !off.includes('--strict-mcp-config') && !off.includes('--tools'));
    const own = buildClaudeArgs({ cfg: CFG, job, mode: 'full', flags: ALL, work: { clean: true, skills: true } });
    assert(own.includes('Skill') && !own.includes('--disable-slash-commands') && !own.includes('--setting-sources') && own.includes('--settings'));
    const safe = buildClaudeArgs({ cfg: CFG, job, mode: 'safe', flags: ALL, work: { clean: true } });
    const tools = safe.slice(safe.indexOf('--tools') + 1, safe.indexOf('--allowedTools'));
    assert(!tools.includes('PowerShell') && tools.includes('Bash'));
    const chat = buildClaudeArgs({ cfg: CFG, job: { kind: 'chat', text: 'x' }, mode: 'full', flags: ALL, work: { clean: true, skills: true }, effort: 'low' });
    assert(chat.join(' ').includes('--tools Read Glob Grep --allowedTools') && chat.includes('--disable-slash-commands') && !chat.includes('Skill'));
    // kompyuter boshqaruvi MCP'si toza rejimda ham ulanadi
    const mcp = buildClaudeArgs({ cfg: CFG, job, mode: 'full', flags: ALL, work: { clean: true }, mcpConfig: 'C:/x/mcp.json' });
    assert(mcp.includes('--mcp-config') && mcp.includes('--strict-mcp-config'));
  });

  await check('--help o\'qilishi: bir marta so\'raladi, sozlama fayli yoziladi, soxta claude\'ga yuborilmaydi', async () => {
    const help = 'Options:\n  --effort <level>   Effort\n  --strict-mcp-config   Only use\n  --settings <file-or-json>  x\n  --no-chrome  y\n  --tools <tools...>  z\n  --setting-sources <sources>  q';
    let calls = 0;
    const spawnEngine = () => { calls++; const c = new EventEmitter(); c.stdout = new PassThrough(); setImmediate(() => { c.stdout.end(help); setImmediate(() => c.emit('close', 0)); }); return c; };
    const f = flags.createClaudeFlags({ cfg: { CLAUDE_BIN: 'claude', PREFIX_ARGS: [], DATA_DIR: TMP }, spawnEngine, home: TMP });
    const [r, r2] = await Promise.all([f.load(), f.load()]);
    await f.load();
    assert.strictEqual(calls, 1); assert.strictEqual(r, r2);
    assert(r.supported.has('--effort') && r.supported.has('--tools') && !r.supported.has('--disable-slash-commands'));
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(r.settingsFile, 'utf8')), { disableAllHooks: true });
    const fake = flags.createClaudeFlags({ cfg: { CLAUDE_BIN: 'node', PREFIX_ARGS: ['x.js'], DATA_DIR: TMP }, spawnEngine: () => { throw new Error('chaqirilmasligi kerak'); } });
    assert.strictEqual((await fake.load()).supported.size, 0);
    const broken = flags.createClaudeFlags({ cfg: { CLAUDE_BIN: 'yoq', PREFIX_ARGS: [], DATA_DIR: TMP }, spawnEngine: () => { throw new Error('topilmadi'); }, log: {}, home: TMP });
    assert.strictEqual((await broken.load()).supported.size, 0);
  });

  await check('shaxsiy ~/.claude: kirish usuli yoki CLAUDE.md bo\'lsa saqlanadi', () => {
    const prev = process.env.CLAUDE_CONFIG_DIR; delete process.env.CLAUDE_CONFIG_DIR;
    const home = fs.mkdtempSync(path.join(TMP, 'h-')); const dir = path.join(home, '.claude'); fs.mkdirSync(dir);
    assert.strictEqual(flags.needsUserSource(home), false, 'sozlama fayli yo\'q');
    fs.writeFileSync(path.join(dir, 'settings.json'), '{"autoUpdatesChannel":"latest"}');
    assert.strictEqual(flags.needsUserSource(home), false);
    fs.writeFileSync(path.join(dir, 'settings.json'), '{"env":{"ANTHROPIC_BASE_URL":"x"}}');
    assert.strictEqual(flags.needsUserSource(home), true);
    fs.writeFileSync(path.join(dir, 'settings.json'), '{buzuq');
    assert.strictEqual(flags.needsUserSource(home), true, 'o\'qib bo\'lmasa xavfsiz tomoni');
    fs.writeFileSync(path.join(dir, 'settings.json'), '{}'); fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'qoida');
    assert.strictEqual(flags.needsUserSource(home), true);
    if (prev !== undefined) process.env.CLAUDE_CONFIG_DIR = prev;
  });

  await check('sozlama: faqat ma\'lum qiymatlar saqlanadi', () => {
    st.initSettings(path.join(TMP, 'settings.json'));
    const base = { style: 'auto', clean: true, skills: false, model: '', models: {} };
    assert.deepStrictEqual(st.getSettings().work, base);
    st.updateSettings({ work: { style: 'puxta', clean: 'ha', yangi: 1 } });
    assert.deepStrictEqual(st.getSettings().work, { ...base, style: 'puxta' });
    st.updateSettings({ work: { style: 'boshqa', skills: true } });
    assert.deepStrictEqual(st.getSettings().work, { ...base, style: 'puxta', skills: true });
    st.updateSettings({ team_name: 'Jamoa' });
    assert.strictEqual(st.getSettings().work.style, 'puxta');
    st.updateSettings({ work: { style: 'auto', skills: false } });
    // model: faqat ma'lum nomlar; yordamchilar modeli bir-biriga qo'shiladi, '' avtoga qaytaradi
    st.updateSettings({ work: { model: 'gpt-99', models: { jackson: 'opus', begona: 'opus', mark: 'x' } } });
    assert.strictEqual(st.getSettings().work.model, ''); assert.deepStrictEqual(st.getSettings().work.models, { jackson: 'opus' });
    st.updateSettings({ work: { model: 'sonnet', models: { tester: 'haiku' } } });
    assert.deepStrictEqual(st.getSettings().work, { ...base, model: 'sonnet', models: { jackson: 'opus', tester: 'haiku' } });
    st.updateSettings({ work: { model: '', models: { jackson: '', tester: '' } } });
    assert.strictEqual(st.getSettings().work.model, ''); assert(!Object.values(st.getSettings().work.models).some(Boolean));
  });

  await check('agent dam olishda va o\'z modeli bilan: jamoadan chiqadi, model ko\'rsatmasi promptga tushadi', () => {
    const job = { text: 'Noldan CRM tizimi yarat: login, mijozlar bazasi va hisobotlar', off: ['mark'], models: { jackson: 'opus', mark: 'haiku' } };
    const p = wf.plan(job, 'auto');
    assert(!p.team.includes('mark') && p.team.includes('jackson')); assert.deepStrictEqual(p.off, ['mark']); assert.deepStrictEqual(p.models, { jackson: 'opus' });
    const text = [].concat(wf.flowBlock(p, job)).join('\n');
    assert(/DAM OLISHDA: mark/.test(text) && /AGENT MODELI:[^\n]*jackson[^\n]*opus/.test(text));
    // hech kim o'chirilmagan bo'lsa ortiqcha qator yo'q
    assert(!/DAM OLISHDA|AGENT MODELI/.test([].concat(wf.flowBlock(wf.plan({ text: job.text }, 'auto'), { text: job.text })).join('\n')));
  });

  await check('boshqaruvchi modeli: --model faqat Claude jamoa ishida, suhbat va zaxira shlyuzga tegmaydi', () => {
    const model = (o) => { const a = buildClaudeArgs({ cfg: { ...CFG, MODEL: 'env-model', ...(o.cfg || {}) }, job: { text: 'x', ...o.job }, mode: 'safe', work: { model: 'opus' }, flags: null }); const i = a.indexOf('--model'); return i < 0 ? '' : a[i + 1]; };
    assert.strictEqual(model({ job: {} }), 'opus');
    assert.strictEqual(model({ job: { viaGateway: true } }), 'env-model');
    assert.strictEqual(model({ job: { kind: 'chat' }, cfg: { CHAT_MODEL: 'haiku' } }), 'haiku');
  });

  await check('ilova chati: savol suhbatga, ish jamoaga boradi', () => {
    for (const t of ['Choyxona uchun landing sahifa yasab ber', 'Botdagi xatoni tuzat', 'Excel jadval tayyorla']) assert.strictEqual(wf.wants(t), 'task', t);
    for (const t of ['Salom, qalaysan?', 'Sun\'iy intellekt nima?', 'Sayt qanday yasaladi?', 'Bugun nima ishlar qilindi?']) assert.notStrictEqual(wf.wants(t), 'task', t);
  });

  await check('navbat: reja ishga yoziladi, shu ish uchun uslub tanlasa bo\'ladi, token hisoblanadi', () => {
    const cfg = { HISTORY_FILE: path.join(TMP, 'h.json'), MAX_QUEUE: 5, DATA_DIR: TMP, PREFIX_ARGS: ['x'], CLAUDE_BIN: 'node', SESSION_RESET_USD: 0 };
    const state = { data: { sessions: {}, chatSessionId: 'C1', chatTurns: 3, chatLast: Date.now() }, save() {} };
    const jobs = new Jobs({ cfg, state, budget: { canStart: () => ({ ok: true }) }, log: {}, getMode: () => 'safe' });
    jobs._pump = async () => {}; jobs._pumpChat = async () => {};
    const r = jobs.enqueue({ text: 'Choyxona uchun landing sahifa yasab ber', style: 'puxta' });
    const s = jobs.serialize(r.job);
    assert.strictEqual(s.plan.size, 'katta'); assert.strictEqual(s.plan.style, 'puxta');
    assert.strictEqual(jobs.enqueue({ text: 'Kalkulyator yoz', style: 'x' }).job.plan.style, 'auto');
    // suhbat sessiyasi: uzaysa yoki sovisa yangidan boshlanadi
    assert.strictEqual(jobs._resumeId({ kind: 'chat' }), 'C1');
    state.data.chatTurns = 25; assert.strictEqual(jobs._resumeId({ kind: 'chat' }), null);
    state.data.chatSessionId = 'C2'; state.data.chatTurns = 1; state.data.chatLast = Date.now() - 7 * 3600000;
    assert.strictEqual(jobs._resumeId({ kind: 'chat' }), null);
    assert.strictEqual(tokensOf({ usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 } }), 135);
    assert.strictEqual(tokensOf({ usage: { input_tokens: 1 }, modelUsage: { a: { inputTokens: 5, outputTokens: 5 }, b: { cacheReadInputTokens: 30 } } }), 40);
    assert.strictEqual(tokensOf(null), null); assert.strictEqual(tokensOf({ usage: {} }), null);
  });

  await check('Telegram: «Ish uslubi» tugmasi bor, holat xabarida yo\'l va token ko\'rinadi', () => {
    const menu = require('../lib/menu');
    assert.deepStrictEqual(menu.labelToCommand('🎯 Ish uslubi'), { cmd: '/uslub', arg: '' });
    assert(menu.SETTINGS.flat().includes('🎯 Ish uslubi') && menu.SETTINGS.flat().every((x) => menu.labelToCommand(x)));
    const { renderRunning, renderFinal } = require('../lib/status');
    const job = { status: 'running', steps: [], startedAt: Date.now(), mode: 'safe', plan: plan('Botdagi matnni tuzat') };
    assert(/Kichik ish/.test(renderRunning(job)));
    assert(/42 ming token/.test(renderFinal(job, { status: 'done', durationMs: 1000, tokens: 42100, files: [], denied: [] })));
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* Windows band */ }
  console.log(`\n${pass} o'tdi, ${fail} yiqildi`);
  process.exit(fail ? 1 : 0);
})();
