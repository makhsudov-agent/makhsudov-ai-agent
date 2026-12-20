'use strict';
/**
 * OpenBot integratsiyasi sinovi: soxta OpenBot avtomatlashtirish serveri (url/token fayllari, /v1/agents,
 * messages, deliveries, pending) va jobs.js dagi «openbot» dvigateli. Haqiqiy OpenBot'ga tegilmaydi.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-test-'));
const autoDir = path.join(tmp, 'automation');
fs.mkdirSync(autoDir, { recursive: true });
process.env.OPENBOT_AUTOMATION_DIR = autoDir;

const ob = require('../lib/openbot');
const { Jobs, treeKill } = require('../lib/jobs');

const TOKEN = 'test-token-' + Math.random().toString(36).slice(2);
const TOKEN2 = TOKEN + '-yangi';
let currentToken = TOKEN;
let agents = [{ id: 'agent-1', name: 'Kod yozuvchi' }];
const sent = [];
const deliveries = new Map();
let pendingCount = 0;
let failNextAuth = false;

function server() {
  return http.createServer((req, res) => {
    const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (failNextAuth) { failNextAuth = false; return reply(401, { error: 'stale token' }); }
    if (req.headers.authorization !== `Bearer ${currentToken}`) return reply(401, { error: 'bad token' });
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      if (req.method === 'GET' && u.pathname === '/v1/agents') return reply(200, agents);
      let m = /^\/v1\/agents\/([^/]+)\/messages$/.exec(u.pathname);
      if (req.method === 'POST' && m) {
        const body = JSON.parse(raw || '{}');
        sent.push({ agent: decodeURIComponent(m[1]), ...body });
        const id = 'd' + sent.length;
        const behaviour = /XATO/.test(body.text) ? 'fail' : /SEKIN/.test(body.text) ? 'slow' : 'ok';
        deliveries.set(id, { id, polls: 0, behaviour, text: body.text });
        return reply(200, { messageId: 'm' + sent.length, deliveries: [{ id, recipientAgentId: decodeURIComponent(m[1]), status: 'queued' }] });
      }
      m = /^\/v1\/agents\/([^/]+)\/deliveries\/([^/]+)$/.exec(u.pathname);
      if (req.method === 'GET' && m) {
        const d = deliveries.get(decodeURIComponent(m[2]));
        if (!d) return reply(404, { error: 'no delivery' });
        d.polls++;
        if (/ROTATE/.test(d.text) && d.polls === 1) {
          // OpenBot qayta ishga tushdi: yangi token faylga yoziladi, eski token endi 401
          currentToken = TOKEN2;
          fs.writeFileSync(path.join(autoDir, 'token'), TOKEN2 + '\n');
        }
        if (d.behaviour === 'slow') return reply(200, { id: d.id, status: 'running', answer: null, error: null });
        if (d.polls < 2) return reply(200, { id: d.id, status: 'running', answer: null, error: null });
        if (d.behaviour === 'fail') return reply(200, { id: d.id, status: 'failed', answer: null, error: 'provider limit' });
        return reply(200, { id: d.id, status: 'completed', answer: 'Tayyor.\nFILE: projects/demo/index.html', error: null });
      }
      m = /^\/v1\/agents\/([^/]+)\/pending$/.exec(u.pathname);
      if (req.method === 'GET' && m) return reply(200, { prompts: pendingCount ? [{ id: 'p1' }] : [], approvals: [], browserTakeovers: [] });
      return reply(404, { error: 'not found' });
    });
  });
}

function bareJobs(cfg, engine, limited = false) {
  const j = Object.create(Jobs.prototype);
  j.cfg = cfg;
  j.gateway = { engine: () => engine, enabled: () => false, canFailover: () => false, isLimited: () => limited };
  j.guide = null;
  j.emit = () => {};
  j.lines = [];
  j._line = (job, agent, text) => j.lines.push(text);
  return j;
}

(async () => {
  const srv = server();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  const cfg = { ROOT: tmp, PROJECTS_DIR: path.join(tmp, 'projects'), HEARTBEAT_MS: 50, OPENBOT_AUTOMATION_DIR: autoDir };
  try {
    // 1) Ulanish fayllari yo'q: aniq «not_running» xatosi
    assert.strictEqual(ob.connection(cfg), null);
    assert.strictEqual(ob.isConnected(cfg), false);
    const st0 = await ob.status(cfg);
    assert.strictEqual(st0.connected, false);
    assert.strictEqual(st0.code, 'not_running');
    await assert.rejects(ob.listAgents(cfg), (e) => e.code === 'not_running');
    console.log('OK ulanish yo\'q holati');

    // 2) Faqat lokal manzil qabul qilinadi
    fs.writeFileSync(path.join(autoDir, 'url'), 'http://evil.example.com:1234\n');
    fs.writeFileSync(path.join(autoDir, 'token'), TOKEN + '\n');
    assert.strictEqual(ob.connection(cfg), null, 'tashqi manzil rad etilishi kerak');
    fs.writeFileSync(path.join(autoDir, 'url'), url + '\n');
    assert.deepStrictEqual(ob.connection(cfg), { url, token: TOKEN });
    console.log('OK faqat 127.0.0.1/localhost');

    // 3) Agentlar va tanlash
    assert.deepStrictEqual(await ob.listAgents(cfg), agents);
    assert.strictEqual((await ob.resolveAgent(cfg)).id, 'agent-1', 'yagona agent avtomatik tanlanadi');
    agents = [{ id: 'agent-1', name: 'Kod yozuvchi' }, { id: 'agent-2', name: 'Sardor' }];
    await assert.rejects(ob.resolveAgent(cfg, ''), (e) => e.code === 'choose_agent' && e.agents.length === 2);
    assert.strictEqual((await ob.resolveAgent(cfg, 'sardor')).id, 'agent-2', 'ism bo\'yicha (katta-kichik harf farqsiz)');
    assert.strictEqual((await ob.resolveAgent(cfg, 'agent-1')).id, 'agent-1', 'ID bo\'yicha');
    await assert.rejects(ob.resolveAgent(cfg, 'yoq-agent'), (e) => e.code === 'not_found');
    const st1 = await ob.status({ ...cfg, OPENBOT_AGENT: 'Sardor' });
    assert.strictEqual(st1.reachable, true);
    assert.strictEqual(st1.agent.id, 'agent-2');
    assert(!JSON.stringify(st1).includes(TOKEN), 'holatda token bo\'lmasligi kerak');
    console.log('OK agent tanlash va holat (token sizmaydi)');

    // 4) runTask: yuborish, kutish, javob; odam kutilsa onWaiting
    pendingCount = 1;
    let waitedInfo = null;
    const out = await ob.runTask({ cfg, text: 'sayt yasa', agent: 'Sardor', pollMs: 20, clientMessageId: 'mk-1', onWaiting: (i) => { waitedInfo = i; } });
    pendingCount = 0;
    assert.strictEqual(out.status, 'completed');
    assert(/FILE: projects\/demo/.test(out.answer));
    assert.strictEqual(out.waitedForPerson, true);
    assert(waitedInfo && waitedInfo.count === 1);
    assert.strictEqual(sent[sent.length - 1].clientMessageId, 'mk-1');
    assert.strictEqual(sent[sent.length - 1].agent, 'agent-2');
    const r = ob.toResult(out);
    assert.strictEqual(r.is_error, false);
    assert.strictEqual(r.engine, 'openbot');
    console.log('OK runTask + odam kutishi + natija');

    // 5) 401: fayllar o'zgarmagan bo'lsa aniq xato; OpenBot qayta ishga tushib token yangilansa, qayta o'qib davom etadi
    failNextAuth = true;
    await assert.rejects(ob.listAgents(cfg), (e) => e.code === 'unreachable' && !e.message.includes(TOKEN));
    const rot = await ob.runTask({ cfg, text: 'ROTATE', agent: 'agent-1', pollMs: 20 });
    assert.strictEqual(rot.status, 'completed');
    assert.deepStrictEqual(ob.connection(cfg), { url, token: TOKEN2 });
    console.log('OK 401 va token yangilanishi');

    // 6) Xato, vaqt tugashi va bekor qilish
    const bad = await ob.runTask({ cfg, text: 'XATO', agent: 'agent-1', pollMs: 20 });
    assert.strictEqual(bad.status, 'failed');
    const br = ob.toResult(bad);
    assert.strictEqual(br.is_error, true);
    assert(/provider limit/.test(br.result));
    await assert.rejects(ob.runTask({ cfg, text: 'SEKIN', agent: 'agent-1', pollMs: 20, timeoutMs: 1000 }), (e) => e.code === 'timeout' && !!e.deliveryId);
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 80);
    await assert.rejects(ob.runTask({ cfg, text: 'SEKIN', agent: 'agent-1', pollMs: 20, signal: ctrl.signal }), (e) => e.code === 'cancelled');
    console.log('OK xato / timeout / bekor qilish');

    // 7) Prompt: mutlaq ishchi papka va FILE: formati
    const p = ob.buildOpenBotPrompt({ cfg, job: { kind: 'task' }, base: 'VAZIFA', mode: 'full' });
    assert(p.includes(cfg.PROJECTS_DIR) && p.includes('FILE:') && p.endsWith('VAZIFA'));
    const pc = ob.buildOpenBotPrompt({ cfg, job: { kind: 'chat' }, base: 'salom', mode: 'safe' });
    assert(!pc.includes(cfg.PROJECTS_DIR) && pc.includes('suhbatdosh'));
    console.log('OK prompt');

    // 8) jobs.js: dvigatel tanlash va _runOpenBot
    const chosen = bareJobs({ ...cfg, CLAUDE_READY: '1' }, 'openbot');
    assert.strictEqual(chosen._useOpenBot({}), true, '«openbot» tanlansa doim OpenBot');
    assert.strictEqual(chosen._useOpenBot({ openbotFailed: true }), false, 'yiqilgan bo\'lsa qayta tanlanmaydi');
    assert.strictEqual(bareJobs({ ...cfg, CLAUDE_READY: '1' }, 'auto')._useOpenBot({}), false, 'avto: Claude tayyor bo\'lsa Claude');
    assert.strictEqual(bareJobs({ ...cfg, CLAUDE_READY: '0' }, 'auto')._useOpenBot({}), true, 'avto: Claude yo\'q, OpenBot ulangan');
    assert.strictEqual(bareJobs({ ...cfg, CLAUDE_READY: '0' }, 'claude')._useOpenBot({}), false, '«claude» tanlansa OpenBot ishlatilmaydi');
    assert.strictEqual(bareJobs({ ...cfg, CLAUDE_READY: '1' }, 'auto', true)._useOpenBot({}), true, 'avto: Claude limiti tugagan bo\'lsa OpenBot');
    assert.strictEqual(bareJobs({ ...cfg, CLAUDE_READY: '1' }, 'auto', true)._useOpenBot({ viaGateway: true }), false, 'shlyuzga o\'tgan ish qaytmaydi');

    const j = bareJobs({ ...cfg, OPENBOT_AGENT: 'agent-1' }, 'openbot');
    let captured = null;
    let done = new Promise((resolve) => { j._finish = (job, args) => { captured = args; return Promise.resolve().then(resolve); }; });
    const job = { id: 7, kind: 'task', source: 'text', text: 'landing sahifa', memory: '', attachments: [], agents: { kibriddin: {} } };
    j._runOpenBot(job, 'full', 5000, () => {});
    await done;
    assert(captured.result && captured.result.is_error === false, JSON.stringify(captured));
    assert(/FILE: projects\/demo/.test(captured.result.result));
    assert(/^mk-7-/.test(sent[sent.length - 1].clientMessageId));
    assert(sent[sent.length - 1].text.includes('landing sahifa'));
    assert(j.lines.some((l) => /OpenBot/.test(l)));

    // bekor qilish: job.child.abort() (treeKill orqali)
    const j2 = bareJobs({ ...cfg, OPENBOT_AGENT: 'agent-1' }, 'openbot');
    captured = null;
    done = new Promise((resolve) => { j2._finish = (jb, args) => { captured = args; return Promise.resolve().then(resolve); }; });
    const job2 = { id: 8, kind: 'task', source: 'text', text: 'SEKIN ish', memory: '', attachments: [], agents: { kibriddin: {} } };
    j2._runOpenBot(job2, 'full', 60000, () => {});
    await new Promise((r) => setTimeout(r, 100));
    job2.cancelled = true;
    treeKill(job2.child);
    await done;
    assert.strictEqual(captured.result, null);
    assert(/to'xtatildi/.test(captured.stderr));
    console.log('OK jobs.js openbot dvigateli + bekor qilish');

    console.log('\nOpenBot integratsiyasi: hammasi OK');
  } finally {
    srv.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
