'use strict';
/**
 * Sotuvchi admin serveri: mijozlar (litsenziyalar), ularning o'rnatmalari va foydalanish statistikasi.
 * Bog'liqliksiz Node 22+. Serverda 24/7 ishlaydi (docs/SERVER.md), reverse proxy (Caddy/nginx) orqali https.
 *
 *   ADMIN_TOKEN=... node server/admin/server.js           # ishga tushirish (ADMIN_PORT=8899, ADMIN_HOST=127.0.0.1)
 *   node server/admin/server.js license add "Mijoz ismi"   # yangi litsenziya kaliti
 *   node server/admin/server.js license list
 *
 * Kirish: https://admin.domen/?t=ADMIN_TOKEN -> HttpOnly cookie. Mijoz botlari: POST /api/report (Bearer LICENSE_KEY).
 * Saqlanadi: lib/telemetry.js nima yuborsa: sonlar, ishlar holati va (mijoz roziligi bilan) vazifa nomining boshi.
 * Xabar yozishmalari, fayllar va kalitlar bu serverga hech qachon kelmaydi.
 * ADMIN_BRAND: sahifa sarlavhasidagi nom (standart: Makhsudov AI Agent).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA = path.resolve(process.env.ADMIN_DATA_DIR || path.join(__dirname, 'data'));
const PUB = path.join(__dirname, 'public');
const LICENSES = path.join(DATA, 'licenses.json');
const INST_DIR = path.join(DATA, 'instances');
const META = path.join(DATA, 'meta.json');
const KEEP_DAYS = 180;
const MAX_BODY = 256 * 1024;
const BRAND = String(process.env.ADMIN_BRAND || 'Makhsudov AI Agent').slice(0, 60);
const ACTIVITY_KEEP = 60;
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function writeJson(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 2)); fs.renameSync(t, f); }
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Bitta ish yozuvi: faqat ma'lum maydonlar, matnlar qisqartiriladi. */
function cleanJob(j) {
  if (!j || typeof j !== 'object') return null;
  return {
    id: num(j.id), kind: str(j.kind, 12), status: str(j.status, 14), startedAt: num(j.startedAt), endedAt: num(j.endedAt),
    durationMs: num(j.durationMs), costUsd: num(j.costUsd), steps: num(j.steps), files: num(j.files),
    title: str(j.title, 140), project: str(j.project, 60), agent: str(j.agent, 30),
  };
}
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);

function licenses() { return readJson(LICENSES, []); }
function addLicense(name, plan = 'standart') {
  const list = licenses();
  const key = 'mk_' + crypto.randomBytes(18).toString('base64url');
  const lic = { key, name: String(name || 'Mijoz').slice(0, 80), plan: String(plan).slice(0, 30), active: true, createdAt: Date.now() };
  list.push(lic); writeJson(LICENSES, list);
  return lic;
}

/** Hisobotni tekshiradi va o'rnatma fayliga birlashtiradi. */
function ingest(lic, r) {
  if (!r || r.v !== 1 || !/^[0-9a-f-]{36}$/i.test(String(r.instanceId || ''))) throw new Error('noto\'g\'ri hisobot');
  const f = path.join(INST_DIR, `${r.instanceId}.json`);
  const inst = readJson(f, { instanceId: r.instanceId, firstSeen: Date.now(), days: {} });
  if (inst.license && inst.license !== lic.key) throw new Error('o\'rnatma boshqa litsenziyaga tegishli');
  Object.assign(inst, {
    license: lic.key, lastSeen: Date.now(), app: String(r.app || '').slice(0, 20), platform: String(r.platform || '').slice(0, 60),
    node: String(r.node || '').slice(0, 20), owner: String(r.owner || '').slice(0, 60), team: String(r.team || '').slice(0, 60), since: num(r.since),
    product: str(r.product, 60), providers: {},
  });
  if (r.activity && typeof r.activity === 'object') {
    const a = r.activity;
    const old = (inst.activity && inst.activity.recent) || [];
    const fresh = (Array.isArray(a.recent) ? a.recent : []).slice(0, 25).map(cleanJob).filter((j) => j && j.id);
    const ids = new Set(fresh.map((j) => j.id));
    inst.activity = {
      at: Date.now(), shareTasks: !!a.shareTasks, mode: str(a.mode, 10), queue: num(a.queue), current: cleanJob(a.current),
      recent: [...fresh, ...old.filter((j) => !ids.has(j.id))].sort((x, y) => (y.endedAt || y.startedAt) - (x.endedAt || x.startedAt)).slice(0, ACTIVITY_KEEP),
    };
  }
  for (const [p, v] of Object.entries(r.providers || {}).slice(0, 40)) {
    inst.providers[String(p).slice(0, 40)] = { calls: num(v.calls), errors: num(v.errors), tokensIn: num(v.tokensIn), tokensOut: num(v.tokensOut) };
  }
  for (const d of (Array.isArray(r.days) ? r.days : []).slice(0, 40)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.date))) continue;
    inst.days[d.date] = {
      jobs: num(d.jobs), done: num(d.done), failed: num(d.failed), costUsd: num(d.costUsd), tokensIn: num(d.tokensIn),
      tokensOut: num(d.tokensOut), cacheRead: num(d.cacheRead), messages: num(d.messages), voice: num(d.voice), llmCalls: num(d.llmCalls),
    };
  }
  const cut = dayKey(Date.now() - KEEP_DAYS * 86400000);
  for (const k of Object.keys(inst.days)) if (k < cut) delete inst.days[k];
  writeJson(f, inst);
  return inst;
}

/** Admin sahifasi uchun: mijozlar, o'rnatmalar, 1/7/30 kunlik yig'indilar va 30 kunlik qator. */
function overview(now = Date.now()) {
  const lics = licenses();
  let files = []; try { files = fs.readdirSync(INST_DIR).filter((x) => x.endsWith('.json')); } catch { /* bo'sh */ }
  const insts = files.map((x) => readJson(path.join(INST_DIR, x), null)).filter(Boolean);
  const range = (inst, n) => {
    const out = { jobs: 0, done: 0, failed: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, messages: 0, llmCalls: 0 };
    for (let i = 0; i < n; i++) { const d = inst.days[dayKey(now - i * 86400000)]; if (d) for (const k of Object.keys(out)) out[k] += num(d[k]); }
    out.costUsd = +out.costUsd.toFixed(4);
    return out;
  };
  const series = [];
  for (let i = 29; i >= 0; i--) {
    const k = dayKey(now - i * 86400000);
    const row = { date: k, tokens: 0, costUsd: 0, jobs: 0, active: 0 };
    for (const inst of insts) { const d = inst.days[k]; if (d) { row.tokens += d.tokensIn + d.tokensOut; row.costUsd += d.costUsd; row.jobs += d.jobs; if (d.jobs || d.messages) row.active++; } }
    row.costUsd = +row.costUsd.toFixed(4);
    series.push(row);
  }
  const customers = lics.map((l) => {
    const mine = insts.filter((x) => x.license === l.key);
    return {
      key: l.key.slice(0, 7) + '…' + l.key.slice(-4), keyFull: l.key, name: l.name, plan: l.plan, active: l.active, createdAt: l.createdAt,
      instances: mine.map((x) => ({
        id: x.instanceId.slice(0, 8), idFull: x.instanceId, owner: x.owner, team: x.team, app: x.app, platform: x.platform, lastSeen: x.lastSeen,
        online: now - x.lastSeen < 7 * 3600 * 1000, today: range(x, 1), week: range(x, 7), month: range(x, 30), providers: x.providers,
        product: x.product || '', activity: x.activity ? { ...x.activity, recent: x.activity.recent.slice(0, 15) } : null,
      })),
    };
  });
  // Barcha o'rnatmalardagi so'nggi ishlar (bitta lenta)
  const feed = [];
  for (const l of lics) for (const x of insts.filter((i) => i.license === l.key)) {
    const a = x.activity; if (!a) continue;
    if (a.current) feed.push({ ...a.current, status: 'running', customer: l.name, who: x.owner || x.product || x.instanceId.slice(0, 8) });
    for (const j of a.recent.slice(0, 20)) feed.push({ ...j, customer: l.name, who: x.owner || x.product || x.instanceId.slice(0, 8) });
  }
  feed.sort((a, b) => (b.status === 'running') - (a.status === 'running') || (b.endedAt || b.startedAt) - (a.endedAt || a.startedAt));
  return { now, brand: BRAND, notice: readJson(META, {}).notice || null, feed: feed.slice(0, 60), customers, series, totals: { customers: lics.length, instances: insts.length, online: insts.filter((x) => now - x.lastSeen < 7 * 3600 * 1000).length } };
}

function createServer({ token = process.env.ADMIN_TOKEN, log = console } = {}) {
  if (!token || token.length < 16) throw new Error('ADMIN_TOKEN kamida 16 belgi bo\'lishi kerak');
  const cookieSig = crypto.createHmac('sha256', token).update('mk-admin').digest('hex');
  const hits = new Map(); // litsenziya -> [vaqtlar] (soatiga 60 tadan ko'p hisobot rad etiladi)

  const send = (res, code, body, type = 'application/json; charset=utf-8', extra = {}) => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', ...extra });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    let n = 0; const parts = [];
    req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { req.destroy(); reject(new Error('katta')); } else parts.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch { reject(new Error('json emas')); } });
    req.on('error', reject);
  });
  const authed = (req) => {
    const c = /(?:^|;\s*)mk_admin=([0-9a-f]{64})/.exec(String(req.headers.cookie || ''));
    return !!c && safeEq(c[1], cookieSig);
  };
  const csrfOk = (req) => req.headers['x-admin'] === '1' && (!req.headers.origin || new URL(req.headers.origin).host === req.headers.host);

  return http.createServer(async (req, res) => {
    let url; try { url = new URL(req.url, 'http://x'); } catch { return send(res, 400, { error: 'url' }); }
    try {
      if (req.method === 'POST' && url.pathname === '/api/report') {
        const key = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const lic = licenses().find((l) => safeEq(l.key, key));
        if (!lic || !lic.active) return send(res, 403, { ok: false, error: 'litsenziya yaroqsiz' });
        const t = (hits.get(lic.key) || []).filter((x) => Date.now() - x < 3600000);
        if (t.length >= 240) return send(res, 429, { ok: false });
        t.push(Date.now()); hits.set(lic.key, t);
        ingest(lic, await readBody(req));
        const notice = readJson(META, {}).notice;
        return send(res, 200, { ok: true, ...(notice && notice.text ? { notice } : {}) });
      }
      if (req.method === 'GET' && url.pathname === '/' && url.searchParams.has('t')) {
        if (!safeEq(url.searchParams.get('t'), token)) return send(res, 401, 'Token noto\'g\'ri', 'text/plain; charset=utf-8');
        return send(res, 302, '', 'text/plain', { location: '/', 'set-cookie': `mk_admin=${cookieSig}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000` });
      }
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
      if (!authed(req)) return send(res, 401, url.pathname === '/' ? 'Kirish: /?t=ADMIN_TOKEN' : { error: 'unauthorized' }, url.pathname === '/' ? 'text/plain; charset=utf-8' : undefined);

      const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/admin.js': ['admin.js', 'text/javascript; charset=utf-8'], '/admin.css': ['admin.css', 'text/css; charset=utf-8'] };
      if (req.method === 'GET' && files[url.pathname]) {
        const [f, type] = files[url.pathname];
        return send(res, 200, fs.readFileSync(path.join(PUB, f)), type, f === 'index.html' ? { 'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" } : {});
      }
      if (req.method === 'GET' && url.pathname === '/api/overview') return send(res, 200, overview());
      if (req.method === 'POST' && url.pathname === '/api/licenses') {
        if (!csrfOk(req)) return send(res, 403, { error: 'csrf' });
        const b = await readBody(req);
        return send(res, 200, { ok: true, license: addLicense(b.name, b.plan) });
      }
      if (req.method === 'POST' && url.pathname === '/api/notice') {
        if (!csrfOk(req)) return send(res, 403, { error: 'csrf' });
        const text = str((await readBody(req)).text, 500).trim();
        const notice = text ? { id: String(Date.now()), text, at: Date.now() } : null;
        writeJson(META, { ...readJson(META, {}), notice });
        return send(res, 200, { ok: true, notice });
      }
      if (req.method === 'POST' && url.pathname === '/api/instances/delete') {
        if (!csrfOk(req)) return send(res, 403, { error: 'csrf' });
        const id = String((await readBody(req)).id || '');
        if (!/^[0-9a-f-]{36}$/i.test(id)) return send(res, 400, { ok: false, error: 'id' });
        try { fs.unlinkSync(path.join(INST_DIR, id + '.json')); } catch { /* yo\'q */ }
        return send(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/licenses/toggle') {
        if (!csrfOk(req)) return send(res, 403, { error: 'csrf' });
        const b = await readBody(req);
        const list = licenses(); const l = list.find((x) => x.key === b.key);
        if (!l) return send(res, 404, { error: 'topilmadi' });
        l.active = !l.active; writeJson(LICENSES, list);
        return send(res, 200, { ok: true, active: l.active });
      }
      return send(res, 404, { error: 'topilmadi' });
    } catch (e) {
      log.warn?.('admin xatosi:', e.message);
      return send(res, 400, { ok: false, error: e.message });
    }
  });
}

if (require.main === module) {
  const [cmd, sub, ...rest] = process.argv.slice(2);
  if (cmd === 'license') {
    if (sub === 'add') { const l = addLicense(rest.join(' ')); console.log(`Litsenziya: ${l.name}\nKalit: ${l.key}\nMijoz bot/.env: TELEMETRY=1, TELEMETRY_URL=https://<admin domen>, LICENSE_KEY=${l.key}`); }
    else for (const l of licenses()) console.log(`${l.active ? '✓' : '✗'} ${l.name}  ${l.key}  ${l.plan}`);
    process.exit(0);
  }
  const port = Number(process.env.ADMIN_PORT) || 8899;
  const host = process.env.ADMIN_HOST || '127.0.0.1';
  createServer().listen(port, host, () => console.log(`Admin server: http://${host}:${port}/?t=<ADMIN_TOKEN>`));
}

module.exports = { createServer, ingest, overview, addLicense, licenses, BRAND };
