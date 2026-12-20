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
const LIVE_FILE = path.join(DATA, 'live-requests.json');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIVE_ACTIONS = new Set(require('../../shared/live-actions.json').actions);
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function writeJson(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 2)); fs.renameSync(t, f); }
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

const liveRows = () => readJson(LIVE_FILE, []);
const saveLiveRows = (rows) => writeJson(LIVE_FILE, rows);
const liveTarget = (v) => str(v, 80).replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim();
const liveView = (r) => ({
  id: r.id, instanceId: r.instanceId, action: str(r.action, 40), target: str(r.target, 80),
  status: str(r.status, 14), createdAt: num(r.createdAt), expiresAt: num(r.expiresAt),
  decidedAt: num(r.decidedAt), consumedAt: num(r.consumedAt), result: str(r.result, 40),
});
function liveToken(secret, id, expiresAt, action, payloadHash) {
  const binding = `live:${id}:${expiresAt}:${action}:${payloadHash}`;
  return `${expiresAt}.${id}.${crypto.createHmac('sha256', secret).update(binding).digest('hex')}`;
}
function liveTokenOk(secret, id, expiresAt, token, action, payloadHash, now, allowExpired = false) {
  if (!secret || (!allowExpired && Number(expiresAt) <= now)) return false;
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || Number(parts[0]) !== Number(expiresAt) || parts[1] !== id) return false;
  const binding = `live:${id}:${expiresAt}:${action}:${payloadHash}`;
  return safeEq(parts[2], crypto.createHmac('sha256', secret).update(binding).digest('hex'));
}
async function liveAuth(req, id, { register = false, now = Date.now(), product = '' } = {}) {
  if (!UUID.test(String(id || ''))) return { ok: false, status: 401 };
  const key = String(req.headers['x-instance-key'] || '');
  if (!/^[0-9a-f]{64}$/i.test(key)) return { ok: false, status: 401 };
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');
  const instanceId = String(id).toLowerCase();
  const file = path.join(INST_DIR, `${instanceId}.json`);
  const inst = readJson(file, null);
  if (inst) {
    if (inst.instanceKeyHash) {
      if (!safeEq(inst.instanceKeyHash, keyHash)) return { ok: false, status: 403 };
    } else {
      // Eski instance: keyingi hisobot bilan key hash saqlanadi; hozircha faqat mos license dovol.
      const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const lic = licenses().find((l) => safeEq(l.key, bearer));
      if (!lic || inst.license !== lic.key) return { ok: false, status: 403 };
      inst.instanceKeyHash = keyHash; inst.lastSeen = now; writeJson(file, inst);
    }
    return { ok: true, instance: inst };
  }
  if (!register) return { ok: false, status: 403 };
  const fresh = { instanceId, instanceKeyHash: keyHash, firstSeen: now, lastSeen: now, product: str(product, 60), days: {} };
  writeJson(file, fresh);
  return { ok: true, instance: fresh };
}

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
/** Mijozning mahalliy sanasi (hisobotdagi kunlar shu sana bilan keladi). tz yo'q (eski mijoz) bo'lsa UTC. */
const instDayKey = (inst, t) => (Number.isFinite(inst.tz) ? new Date(t - inst.tz * 60000).toISOString().slice(0, 10) : dayKey(t));

function licenses() { return readJson(LICENSES, []); }
function addLicense(name, plan = 'standart') {
  const list = licenses();
  const key = 'mk_' + crypto.randomBytes(18).toString('base64url');
  const lic = { key, name: String(name || 'Mijoz').slice(0, 80), plan: String(plan).slice(0, 30), active: true, createdAt: Date.now() };
  list.push(lic); writeJson(LICENSES, list);
  return lic;
}

/** Hisobotni tekshiradi va o'rnatma fayliga birlashtiradi. */
function ingest(lic, r, instanceKey = '') {
  if (!r || r.v !== 1 || !/^[0-9a-f-]{36}$/i.test(String(r.instanceId || ''))) throw new Error('noto\'g\'ri hisobot');
  const f = path.join(INST_DIR, `${r.instanceId}.json`);
  const inst = readJson(f, { instanceId: r.instanceId, firstSeen: Date.now(), days: {} });
  if (inst.license && inst.license !== lic.key) throw new Error('o\'rnatma boshqa litsenziyaga tegishli');
  const instanceKeyHash = /^[0-9a-f]{64}$/i.test(String(instanceKey || '')) ? crypto.createHash('sha256').update(instanceKey).digest('hex') : '';
  Object.assign(inst, {
    ...(instanceKeyHash ? { instanceKeyHash } : {}),
    license: lic.key, lastSeen: Date.now(), app: String(r.app || '').slice(0, 20), platform: String(r.platform || '').slice(0, 60),
    node: String(r.node || '').slice(0, 20), owner: String(r.owner || '').slice(0, 60), team: String(r.team || '').slice(0, 60), since: num(r.since),
    product: str(r.product, 60), providers: {},
  });
  const tz = Number(r.tz);
  if (r.tz !== undefined && r.tz !== null && Number.isFinite(tz) && Math.abs(tz) <= 840) inst.tz = Math.round(tz);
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
  const live = liveRows();
  const range = (inst, n) => {
    const out = { jobs: 0, done: 0, failed: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, messages: 0, llmCalls: 0 };
    for (let i = 0; i < n; i++) { const d = inst.days[instDayKey(inst, now - i * 86400000)]; if (d) for (const k of Object.keys(out)) out[k] += num(d[k]); }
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
        live: live.filter((r) => r.instanceId === x.instanceId).slice(0, 10).map(liveView),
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
  return { now, brand: BRAND, notice: readJson(META, {}).notice || null, feed: feed.slice(0, 60), customers, series, liveRequests: live.map(liveView), totals: { customers: lics.length, instances: insts.length, online: insts.filter((x) => now - x.lastSeen < 7 * 3600 * 1000).length } };
}

function createServer({ token = process.env.ADMIN_TOKEN, log = console } = {}) {
  if (!token || token.length < 16) throw new Error('ADMIN_TOKEN kamida 16 belgi bo\'lishi kerak');
  const cookieSig = crypto.createHmac('sha256', token).update('mk-admin').digest('hex');
  const hits = new Map(); // litsenziya -> [vaqtlar] (soatiga 60 tadan ko'p hisobot rad etiladi)
  const liveHits = new Map(); // instance -> Live poll urinishlari
  const liveWriteHits = new Map(); // instance + endpoint -> request/consume/result rate limit
  const liveWriteLimited = (key, max = 60, windowMs = 60000) => {
    const now = Date.now();
    const times = (liveWriteHits.get(key) || []).filter((t) => now - t < windowMs);
    if (times.length >= max) return true;
    times.push(now); liveWriteHits.set(key, times);
    return false;
  };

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
  const liveRequest = async (req, res) => {
    let b; try { b = await readBody(req); } catch { return send(res, 400, { ok: false, error: 'json' }); }
    const id = String(b.id || '').toLowerCase();
    const instanceId = String(b.instanceId || '').toLowerCase();
    if (!UUID.test(id) || !UUID.test(instanceId)) return send(res, 400, { ok: false, error: 'id' });
    const auth = await liveAuth(req, instanceId, { register: true, product: b.product });
    if (!auth.ok) return send(res, auth.status || 403, { ok: false, error: 'instance key' });
    if (liveWriteLimited(instanceId + ':request', 60)) return send(res, 429, { ok: false, error: 'juda ko\'p Live so\'rovi' });
    if (!LIVE_ACTIONS.has(String(b.action || ''))) return send(res, 400, { ok: false, error: 'action' });
    const payloadHash = String(b.payloadHash || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(payloadHash)) return send(res, 400, { ok: false, error: 'payload hash' });
    const rows = liveRows();
    if (rows.some((r) => r.id === id)) return send(res, 409, { ok: false, error: 'request mavjud' });
    const expiresAt = Date.now() + Math.max(60000, Math.min(900000, num(b.ttlMs, 300000)));
    rows.push({ id, instanceId, action: str(b.action, 40), target: liveTarget(b.target), payloadHash, status: 'pending', createdAt: Date.now(), expiresAt });
    saveLiveRows(rows);
    return send(res, 201, { ok: true, id, status: 'pending', expiresAt });
  };
  const livePoll = async (req, res, url) => {
    const instanceId = String(url.searchParams.get('instanceId') || '').toLowerCase();
    const auth = await liveAuth(req, instanceId);
    if (!auth.ok) return send(res, auth.status || 403, { ok: false, error: 'instance key' });
    const now = Date.now();
    const times = (liveHits.get(instanceId) || []).filter((t) => now - t < 60000);
    if (times.length >= 240) return send(res, 429, { ok: false, error: 'juda tez' });
    times.push(now); liveHits.set(instanceId, times);
    const rows = liveRows();
    const requests = [];
    let dirty = false;
    for (const r of rows.filter((x) => x.instanceId === instanceId && ['approved', 'denied'].includes(x.status) && !x.consumedAt && x.expiresAt >= now).slice(0, 10)) {
      if (r.status === 'denied') {
        // Rad etilgan so'rov ham bir martalik delivery: parallel poll uni ikki marta ololmaydi.
        r.consumedAt = now; dirty = true;
        requests.push({ ...liveView(r), payloadHash: r.payloadHash });
      } else {
        requests.push({
          ...liveView(r), payloadHash: r.payloadHash,
          token: liveToken(token, r.id, r.expiresAt, r.action, r.payloadHash),
        });
      }
    }
    if (dirty) saveLiveRows(rows);
    return send(res, 200, { ok: true, requests });
  };
  const liveConsume = async (req, res) => {
    let b; try { b = await readBody(req); } catch { return send(res, 400, { ok: false, error: 'json' }); }
    const id = String(b.id || '').toLowerCase();
    const instanceId = String(b.instanceId || '').toLowerCase();
    const action = String(b.action || '');
    const payloadHash = String(b.payloadHash || '').toLowerCase();
    const auth = await liveAuth(req, instanceId);
    if (!auth.ok) return send(res, auth.status || 403, { ok: false, error: 'instance key' });
    if (liveWriteLimited(instanceId + ':consume', 240)) return send(res, 429, { ok: false, error: 'juda ko\'p consume urinishlari' });
    // Bu critical section await o'z ichiga olmaydi: bitta Node process'da parallel
    // consume ikkinchisi consumedAt/status tekshiruvida rad etiladi.
    const rows = liveRows(); const r = rows.find((x) => x.id === id && x.instanceId === instanceId);
    if (!r || r.status !== 'approved' || r.consumedAt) return send(res, 403, { ok: false, error: "so'rov yaroqsiz yoki ishlatilgan" });
    if (action !== r.action || payloadHash !== r.payloadHash) return send(res, 403, { ok: false, error: 'action yoki payload hash' });
    if (!liveTokenOk(token, id, r.expiresAt, b.token, r.action, r.payloadHash, Date.now())) return send(res, 403, { ok: false, error: 'token' });
    r.status = 'consuming'; r.consumedAt = Date.now(); r.result = 'executing'; saveLiveRows(rows);
    return send(res, 200, { ok: true });
  };
  const liveResult = async (req, res) => {
    let b; try { b = await readBody(req); } catch { return send(res, 400, { ok: false, error: 'json' }); }
    const id = String(b.id || '').toLowerCase();
    const instanceId = String(b.instanceId || '').toLowerCase();
    const action = String(b.action || '');
    const payloadHash = String(b.payloadHash || '').toLowerCase();
    const auth = await liveAuth(req, instanceId);
    if (!auth.ok) return send(res, auth.status || 403, { ok: false, error: 'instance key' });
    if (liveWriteLimited(instanceId + ':result', 240)) return send(res, 429, { ok: false, error: 'juda ko\'p result urinishlari' });
    const rows = liveRows(); const r = rows.find((x) => x.id === id && x.instanceId === instanceId);
    // Result consume'dan keyin reservation holatida qabul qilinadi; xato natijasi ham yoziladi.
    // Amal TTL'dan keyin tugasa ham, bandlangan reservation'ni yopish uchun token imzosi yetarli.
    if (!r || r.status !== 'consuming' || !r.consumedAt) return send(res, 403, { ok: false, error: "so'rov bandlanmagan" });
    if (action !== r.action || payloadHash !== r.payloadHash) return send(res, 403, { ok: false, error: 'action yoki payload hash' });
    if (!liveTokenOk(token, id, r.expiresAt, b.token, r.action, r.payloadHash, Date.now(), true)) return send(res, 403, { ok: false, error: 'token' });
    const kind = ['executed', 'action_failed', 'cancelled', 'expired', 'validation', 'privacy', 'flood', 'blocked', 'sidecar'].includes(String(b.kind || '')) ? String(b.kind) : 'action_failed';
    r.status = kind === 'executed' ? 'done' : kind === 'cancelled' ? 'cancelled' : kind === 'expired' ? 'expired' : 'error';
    r.result = kind; saveLiveRows(rows);
    return send(res, 200, { ok: true });
  };
  const liveDecision = async (req, res) => {
    let b; try { b = await readBody(req); } catch { return send(res, 400, { ok: false, error: 'json' }); }
    const id = String(b.id || '').toLowerCase();
    const decision = b.decision === 'approved' ? 'approved' : b.decision === 'denied' ? 'denied' : '';
    if (!UUID.test(id) || !decision) return send(res, 400, { ok: false, error: 'id yoki decision' });
    const rows = liveRows(); const r = rows.find((x) => x.id === id);
    if (!r) return send(res, 404, { ok: false, error: "so'rov topilmadi" });
    if (!LIVE_ACTIONS.has(r.action)) return send(res, 400, { ok: false, error: 'noma\'lum Live action' });
    if (r.consumedAt || r.status !== 'pending') return send(res, 409, { ok: false, error: "so'rov yopilgan" });
    if (decision === 'approved' && r.expiresAt < Date.now()) return send(res, 410, { ok: false, error: "so'rov muddati o'tgan" });
    r.status = decision; r.decidedAt = Date.now(); saveLiveRows(rows);
    return send(res, 200, { ok: true, id, status: decision });
  };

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
        ingest(lic, await readBody(req), req.headers['x-instance-key']);
        const notice = readJson(META, {}).notice;
        return send(res, 200, { ok: true, ...(notice && notice.text ? { notice } : {}) });
      }
      if (req.method === 'GET' && url.pathname === '/' && url.searchParams.has('t')) {
        if (!safeEq(url.searchParams.get('t'), token)) return send(res, 401, 'Token noto\'g\'ri', 'text/plain; charset=utf-8');
        return send(res, 302, '', 'text/plain', { location: '/', 'set-cookie': `mk_admin=${cookieSig}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000` });
      }
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
      if (req.method === 'POST' && url.pathname === '/api/live/request') return liveRequest(req, res);
      if (req.method === 'GET' && url.pathname === '/api/live/poll') return livePoll(req, res, url);
      if (req.method === 'POST' && url.pathname === '/api/live/consume') return liveConsume(req, res);
      if (req.method === 'POST' && url.pathname === '/api/live/result') return liveResult(req, res);
      if (!authed(req)) return send(res, 401, url.pathname === '/' ? 'Kirish: /?t=ADMIN_TOKEN' : { error: 'unauthorized' }, url.pathname === '/' ? 'text/plain; charset=utf-8' : undefined);

      if (req.method === 'POST' && url.pathname === '/api/live-requests/decision') {
        if (!csrfOk(req)) return send(res, 403, { error: 'csrf' });
        return liveDecision(req, res);
      }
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
