'use strict';
/**
 * MCP server (bot/mcp/server.js) sinovi: sozlamalarni topish, panel kalitini zaxira .env dan olish (401 da),
 * yangi asboblar (ish_holati, ishni_toxtat, loyihalar, dvigatel_holati) va JSON-RPC javoblari.
 * Haqiqiy bot/panelga tegmaydi: soxta panel 127.0.0.1 da tasodifiy portda ko'tariladi.
 */
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const GOOD = 'mcp-test-good-token';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-mcp-'));

function mockPanel() {
  const calls = [];
  const flags = { oldBot: false, ownerRequired: false }; // eski bot va owner gate holatlarini sinash
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.headers.authorization !== `Bearer ${GOOD}`) return send(401, { error: 'unauthorized' });
      if (req.method === 'POST' && req.headers['x-panel'] !== '1') return send(403, { error: 'csrf' });
      const data = body ? JSON.parse(body) : {};
      calls.push({ method: req.method, url: req.url, data });
      if (req.method === 'GET' && req.url === '/api/state') {
        return send(200, {
          mode: 'safe', engine: 'auto',
          current: { id: 4, text: 'joriy ish', status: 'running', steps: [{ agent: 'peter', status: 'done', desc: 'reja tuzildi' }] },
          queue: [{ id: 5, text: 'navbatdagi ish', status: 'queued' }],
          history: [{ id: 3, status: 'done', text: 'eski ish', project: 'demo', durationMs: 65000, costUsd: 0.12, files: 3 }],
          cost: { today: 0.5 }, ai: { chain: ['gemini'] }, voice: { ok: false }, memory: { ok: false },
          openbot: { installed: true, connected: true, agent: 'Yordamchi' },
        });
      }
      if (req.method === 'POST' && req.url === '/api/cancel') {
        if (flags.oldBot) return send(200, { ok: true });
        if (!data.id) return send(200, { ok: true, current: true, cleared: 0 });
        if (data.id === 5) return send(200, { ok: true, queued: true });
        return send(200, { ok: true, none: true });
      }
      if (req.method === 'GET' && req.url === '/api/projects') return send(200, [{ name: 'demo', mtime: Date.now() - 120000 }]);
      if (req.method === 'GET' && req.url === '/api/project/demo/tree') return send(200, [{ path: 'css', dir: true, size: 0 }, { path: 'index.html', dir: false, size: 2048 }]);
      if (req.method === 'GET' && req.url.startsWith('/api/project/')) return send(404, { error: 'not found' });
      if (req.method === 'GET' && req.url === '/api/openbot') {
        if (flags.oldBot) return send(404, { error: 'not found' });
        return send(200, { engine: 'openbot', installed: true, connected: true, reachable: true, agents: [{ id: 'a1', name: 'Yordamchi' }], agent: { id: 'a1', name: 'Yordamchi' }, steps: [] });
      }
      if (req.method === 'POST' && req.url === '/api/task') return send(200, { ok: true, job: { id: 9, status: 'queued' } });
      if (req.method === 'GET' && req.url === '/api/upgrade-studio') return send(200, { ok: true, owner: { configured: true, verified: true }, engines: [{ id: 'fake', name: 'Fake AI', installed: true, ready: true }], providers: [], capabilities: { plugins: [], skills: [] }, history: [] });
      if (req.method === 'POST' && req.url === '/api/upgrade-studio/owner') return send(200, { ok: true, verified: true });
      if (req.method === 'POST' && req.url === '/api/upgrade-studio/chat') {
        if (flags.ownerRequired) return send(403, { ok: false, error: 'owner required', code: 'owner_required' });
        return send(200, { ok: true, reply: `studio:${data.message}` });
      }
      if (req.method === 'POST' && req.url === '/api/upgrade-studio/run') return send(200, { ok: true, reply: `upgrade:${data.message}` });
      return send(404, { error: 'not found' });
    });
  });
  return { srv, calls, flags };
}

(async () => {
  const { srv, calls, flags } = mockPanel();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    // 1) Sozlamalarni topish (config.js yuklanishidan oldin ishlaydi)
    const mod = path.join(__dirname, '..', 'mcp', 'server.js');
    // discoverRuntime ni config yuklamasdan sinash uchun: alohida env obyektlari bilan
    const ud = path.join(tmp, 'ud');
    fs.mkdirSync(ud, { recursive: true });
    const noSource = path.join(tmp, 'yoq', '.env');

    // Asosiy sinov muhiti: o'z .env da ESKI kalit, o'rnatilgan dastur .env da TO'G'RI kalit (401 dan keyin olinishi kerak)
    const appData = path.join(tmp, 'appdata');
    const installed = path.join(appData, 'Makhsudov AI Agent');
    fs.mkdirSync(installed, { recursive: true });
    fs.writeFileSync(path.join(installed, '.env'), `PANEL_TOKEN=${GOOD}\n`);
    const ownEnv = path.join(tmp, 'own.env');
    fs.writeFileSync(ownEnv, `PANEL_TOKEN=eski-kalit\nPANEL_PORT=${port}\nCALL_SIDECAR_URL=http://127.0.0.1:1\nCALL_SECRET=x\n`);
    for (const k of ['PANEL_TOKEN', 'PANEL_PORT', 'CALL_SIDECAR_URL', 'CALL_SECRET', 'BOT_DATA_DIR', 'BOT_PROJECTS_DIR']) delete process.env[k];
    process.env.BOT_ENV_FILE = ownEnv;
    process.env.BOT_DATA_DIR = path.join(tmp, 'data');
    process.env.BOT_PROJECTS_DIR = path.join(tmp, 'projects');
    process.env.OPENBOT_AUTOMATION_DIR = path.join(tmp, 'openbot-yoq'); // haqiqiy OpenBot'ga ulanmasin
    process.env.APPDATA = appData;
    process.env.XDG_CONFIG_HOME = appData;

    const { TOOLS, handle, SERVER, discoverRuntime, installedUserData } = require(mod);
    assert(/^5\./.test(SERVER.version));

    let env = {};
    assert.strictEqual(discoverRuntime(['--env-file', ownEnv, '--data-dir', tmp], env, { sourceEnv: noSource, userData: ud }), 'args');
    assert.strictEqual(env.BOT_ENV_FILE, path.resolve(ownEnv));
    assert.strictEqual(env.BOT_DATA_DIR, path.resolve(tmp));
    env = { BOT_ENV_FILE: ownEnv };
    assert.strictEqual(discoverRuntime([], env, { sourceEnv: noSource, userData: ud }), 'env');
    env = {};
    assert.strictEqual(discoverRuntime([], env, { sourceEnv: ownEnv, userData: ud }), 'source');
    assert.strictEqual(env.BOT_ENV_FILE, undefined, 'manba kodda env o\'zgarmaydi');
    env = {};
    assert.strictEqual(discoverRuntime([], env, { sourceEnv: noSource, userData: ud }), 'none');
    fs.writeFileSync(path.join(ud, '.env'), 'PANEL_PORT=8787\n');
    env = {};
    assert.strictEqual(discoverRuntime([], env, { sourceEnv: noSource, userData: ud }), 'installed');
    assert.strictEqual(env.BOT_ENV_FILE, path.join(ud, '.env'));
    assert.strictEqual(env.BOT_DATA_DIR, path.join(ud, 'data'));
    assert.strictEqual(env.BOT_PROJECTS_DIR, path.join(ud, 'workspace', 'projects'));
    assert.strictEqual(installedUserData({ platform: 'win32', env: { APPDATA: 'C:\\U\\R' }, home: 'C:\\U' }), path.join('C:\\U\\R', 'Makhsudov AI Agent'));
    assert.strictEqual(installedUserData({ platform: 'darwin', env: {}, home: '/Users/a' }), path.join('/Users/a', 'Library', 'Application Support', 'Makhsudov AI Agent'));
    assert.strictEqual(installedUserData({ platform: 'linux', env: {}, home: '/home/a' }), path.join('/home/a', '.config', 'Makhsudov AI Agent'));
    console.log('OK sozlamalarni topish (--env-file, BOT_ENV_FILE, manba kod, o\'rnatilgan dastur)');

    const tool = (name) => TOOLS.find((t) => t.name === name);
    const names = TOOLS.map((t) => t.name);
    for (const n of ['ish_holati', 'ishni_toxtat', 'loyihalar', 'dvigatel_holati', 'jamoaga_vazifa', 'tizim_holati']) assert(names.includes(n), n);
    assert.strictEqual(new Set(names).size, names.length, 'asbob nomlari takrorlanmaydi');
    for (const t of TOOLS) {
      assert(/^[a-z_]+$/.test(t.name) && t.description && t.inputSchema && t.inputSchema.type === 'object', t.name);
      assert(t.annotations && typeof t.annotations.readOnlyHint === 'boolean', t.name);
    }
    assert.strictEqual(tool('ishni_toxtat').annotations.destructiveHint, true);

    // 2) 401 → keyingi ma'lum .env dagi kalit (o'rnatilgan dastur)
    const st = await tool('jamoa_holati').run({});
    assert(/Ishlayapti #4/.test(st) && /Navbatda: 1 ta/.test(st) && /#3 bajarildi/.test(st), st);
    console.log('OK eski kalit rad etilsa o\'rnatilgan dastur kaliti ishlatiladi');

    // 3) ish_holati
    assert(/#4 — ishlayapti \(joriy\)/.test(await tool('ish_holati').run({})));
    assert(/#5 — navbatda \(navbatda 1-o'rinda\)/.test(await tool('ish_holati').run({ id: 5 })));
    const h3 = await tool('ish_holati').run({ id: 3 });
    assert(/#3 — bajarildi \(tugagan\)/.test(h3) && /Loyiha: demo/.test(h3) && /1 daq 5s/.test(h3) && /\$0\.12/.test(h3) && /Fayllar: 3/.test(h3), h3);
    assert(/topilmadi/.test(await tool('ish_holati').run({ id: 77 })));

    // 4) ishni_toxtat
    assert.strictEqual(await tool('ishni_toxtat').run({}), 'Joriy ish to\'xtatildi.');
    assert(/navbatdan olib tashlandi/.test(await tool('ishni_toxtat').run({ id: 5 })));
    assert(/navbatda yo'q/.test(await tool('ishni_toxtat').run({ id: 6 })));
    let cancels = calls.filter((c) => c.url === '/api/cancel');
    assert.deepStrictEqual(cancels.map((c) => c.data.id || 0), [0, 5], 'yo\'q ish uchun to\'xtatish so\'rovi yuborilmaydi');
    // Eski bot id ni bilmaydi va joriy ishni to'xtatadi: navbatdagi ish uchun so'rov yuborilmaydi, joriy ish uchun yuboriladi
    flags.oldBot = true;
    assert(/eski versiyada/.test(await tool('ishni_toxtat').run({ id: 5 })));
    assert.strictEqual(calls.filter((c) => c.url === '/api/cancel').length, 2, 'eski botda joriy ish tasodifan to\'xtatilmaydi');
    assert.strictEqual(await tool('ishni_toxtat').run({ id: 4 }), '#4 ish to\'xtatildi.');
    cancels = calls.filter((c) => c.url === '/api/cancel');
    assert.deepStrictEqual(cancels.map((c) => c.data.id || 0), [0, 5, 4]);
    const oldEng = await tool('dvigatel_holati').run({});
    assert(/Dvigatel: Avto/.test(oldEng) && /eski versiyada/.test(oldEng) && /OpenBot: (o'rnatilmagan|o'rnatilgan, lekin ulanmagan)/.test(oldEng), oldEng);
    flags.oldBot = false;
    console.log('OK ish_holati va ishni_toxtat (eski bot bilan ham xavfsiz)');

    // 5) loyihalar
    assert(/• demo — 2 daq oldin/.test(await tool('loyihalar').run({})));
    const tree = await tool('loyihalar').run({ nom: 'demo' });
    assert(/📁 css\//.test(tree) && /index\.html \(2 KB\)/.test(tree), tree);
    assert(/topilmadi/.test(await tool('loyihalar').run({ nom: 'yoq' })));
    assert(/noto'g'ri/.test(await tool('loyihalar').run({ nom: '../sir' })));
    assert(!calls.some((c) => c.url.includes('..')), 'yo\'l chiqib ketmaydi');
    console.log('OK loyihalar');

    // 6) dvigatel va tizim holati
    const eng = await tool('dvigatel_holati').run({});
    assert(/Dvigatel: OpenBot agenti/.test(eng) && /1 ta agent/.test(eng) && /Yordamchi/.test(eng), eng);
    const sys = await tool('tizim_holati').run({});
    assert(/Bot va panel ishlayapti/.test(sys) && /OpenBot: ulangan \(Yordamchi\)/.test(sys) && /Agent hisobi/.test(sys) && /MCP server 5\./.test(sys), sys);
    console.log('OK dvigatel_holati va tizim_holati');

    // 6b) Upgrade Studio MCP tools: owner gate, separately chat va explicit confirm
    const studioStatus = await tool('studio_holatin').run({});
    assert(/ega tasdiqlangan/.test(studioStatus) && /Fake AI/.test(studioStatus), studioStatus);
    assert.strictEqual(await tool('studio_chat').run({ message: 'salom' }), 'studio:salom');
    assert.strictEqual(await tool('studio_upgrade').run({ message: 'x', engine: 'fake', confirm: false }), 'Upgrade uchun confirm: true yuborilishi shart.');
    assert.strictEqual(await tool('studio_upgrade').run({ message: 'x', engine: 'fake', confirm: true }), 'upgrade:x');
    assert.strictEqual(await tool('studio_egani_boshqarish').run({ action: 'start' }), 'Kod egasining Telegramiga yuborildi (5 minut).');
    flags.ownerRequired = true;
    await assert.rejects(() => tool('studio_chat').run({ message: 'x' }), /owner required/);
    flags.ownerRequired = false;
    console.log('OK Upgrade Studio MCP tools');

    // 7) JSON-RPC: initialize, tools/list, tools/call (xato), noma'lum usul
    const out = [];
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = (s) => { out.push(JSON.parse(String(s))); return true; };
    try {
      await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
      await handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
      await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'jamoaga_vazifa', arguments: { matn: 'landing sahifa' } } });
      await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'jamoaga_vazifa', arguments: {} } });
      await handle({ jsonrpc: '2.0', id: 5, method: 'nimadir' });
      await handle({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'yoq' } });
      await handle({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'studio_chat', arguments: { message: 'maxfiy-studio-xabar' } } });
    } finally { process.stdout.write = write; }
    assert.strictEqual(out.length, 7, 'bildirishnomaga javob yo\'q');
    assert.strictEqual(out[0].result.protocolVersion, '2025-03-26');
    assert(out[0].result.instructions.includes('ish_holati'));
    assert.strictEqual(out[1].result.tools.length, TOOLS.length);
    assert(out[1].result.tools.every((t) => !('run' in t)));
    assert(/Vazifa #9 navbatga qo'yildi/.test(out[2].result.content[0].text));
    assert.strictEqual(out[3].result.isError, true);
    assert.strictEqual(out[4].error.code, -32601);
    assert.strictEqual(out[5].error.code, -32602);
    assert(out[6].result.content[0].text.includes('studio:maxfiy-studio-xabar'));
    const auditFile = path.join(tmp, 'data', 'mcp-audit.jsonl');
    const auditText = fs.readFileSync(auditFile, 'utf8');
    assert(auditText.includes('jamoaga_vazifa') && !auditText.includes(GOOD), 'audit yoziladi, kalit yozilmaydi');
    assert(!auditText.includes('maxfiy-studio-xabar'), 'Studio chat matni auditga yozilmaydi');
    console.log('OK JSON-RPC va audit');

    console.log('\nMCP server: hammasi OK');
  } finally {
    srv.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
