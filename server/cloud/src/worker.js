/**
 * Admin server (Cloudflare Workers + D1). Har kimning agent dasturi o'z kompyuterida ishlaydi;
 * bu server faqat statistikani qabul qiladi va admin (sotuvchi) uchun dashboard ko'rsatadi. 24/7, tekin.
 *
 *   POST /api/report        agent dasturidan hisobot (bot/lib/telemetry.js). Ro'yxatdan o'tish shart emas:
 *                           har bir o'rnatma o'z tasodifiy kaliti bilan keladi (x-instance-key), server uning
 *                           sha256 ini saqlaydi va keyingi hisobotlarni shu kalit bilan tekshiradi.
 *                           Ixtiyoriy: Authorization: Bearer <LICENSE_KEY> (mijoz nomi bilan ko'rinadi).
 *                           Javob: { ok, notice? } — admin hammaga yozgan xabar.
 *   GET  /                  ochiq holat sahifasi (ma'lumot ko'rsatmaydi)
 *   GET  /admin             admin dashboard (ADMIN_TOKEN bilan kirish, HttpOnly cookie)
 *   /admin/api/*            overview, litsenziyalar, hammaga xabar, o'rnatmani o'chirish
 *   /app, /api/login/*, /api/me ...  Telegram orqali kirish, hisoblar va Mini App (src/accounts.js)
 *
 * Saqlanadigan narsa: lib/telemetry.js yuborgan sonlar, vazifa holatlari, ruxsat bo'lsa vazifa nomi va ega ismi,
 * mamlakat (Cloudflare IP dan aniqlaydi; IP ning o'zi saqlanmaydi). Xabarlar, fayllar, kalitlar hech qachon kelmaydi.
 */
import { ASSETS } from './assets.generated.js';
import { LIVE_ACTIONS } from './live-actions.generated.js';
import { accountsRoute, wake } from './accounts.js';

export { InstanceHub } from './accounts.js';

const KEEP_DAYS = 180;
const ACTIVITY_KEEP = 60;
const MAX_BODY = 256 * 1024;
const MAX_INSTANCES = 10000;
const ONLINE_MS = 7 * 3600 * 1000;
const DAY = 86400000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const SEC = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'strict-transport-security': 'max-age=31536000' };
const json = (status, body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...SEC, ...extra } });
const page = (status, body, extra = {}) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, ...SEC, ...extra } });

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
function safeEq(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const brandOf = (env) => str(env.BRAND || 'Makhsudov AI Agent', 60);
const ipOf = (req) => req.headers.get('cf-connecting-ip') || 'nomalum';

/** Cheklov: k kaliti bo'yicha oynada max tadan ko'p bo'lsa false. */
async function overLimit(db, k, max, now) {
  const row = await db.prepare('SELECT n, until FROM limits WHERE k = ?').bind(k).first();
  return !!row && row.until > now && row.n >= max;
}
async function bump(db, k, windowMs, now) {
  const row = await db.prepare('SELECT n, until FROM limits WHERE k = ?').bind(k).first();
  if (row && row.until > now) await db.prepare('UPDATE limits SET n = n + 1 WHERE k = ?').bind(k).run();
  else await db.prepare('INSERT INTO limits (k, n, until) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = 1, until = excluded.until').bind(k, now + windowMs).run();
}

async function getMeta(db, k) {
  const row = await db.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first();
  return row ? parse(row.v, null) : null;
}

function cleanJob(j) {
  if (!j || typeof j !== 'object') return null;
  return {
    id: num(j.id), kind: str(j.kind, 12), status: str(j.status, 14), startedAt: num(j.startedAt), endedAt: num(j.endedAt),
    durationMs: num(j.durationMs), costUsd: num(j.costUsd), steps: num(j.steps), files: num(j.files),
    title: str(j.title, 140), project: str(j.project, 60), agent: str(j.agent, 30),
  };
}

// ---------------------------------------------------------------- hisobot qabul qilish
async function report(req, env, now) {
  const db = env.DB;
  if (num(req.headers.get('content-length')) > MAX_BODY) return json(413, { ok: false, error: 'katta' });
  const text = await req.text();
  if (text.length > MAX_BODY) return json(413, { ok: false, error: 'katta' });
  let r; try { r = JSON.parse(text); } catch { return json(400, { ok: false, error: 'json emas' }); }
  if (!r || r.v !== 1 || !UUID.test(String(r.instanceId || ''))) return json(400, { ok: false, error: 'noto\'g\'ri hisobot' });
  const key = String(req.headers.get('x-instance-key') || '');
  if (!/^[0-9a-f]{64}$/.test(key)) return json(401, { ok: false, error: 'o\'rnatma kaliti yo\'q' });
  const keyHash = await sha256(key);

  let lic = null;
  const bearer = String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (bearer) {
    lic = await db.prepare('SELECT key, active FROM licenses WHERE key = ?').bind(bearer).first();
    if (!lic || !lic.active) return json(403, { ok: false, error: 'litsenziya yaroqsiz' });
  }

  const id = String(r.instanceId).toLowerCase();
  const inst = await db.prepare('SELECT * FROM instances WHERE id = ?').bind(id).first();
  const hour = Math.floor(now / 3600000);
  let hits = 1;
  if (inst) {
    if (!safeEq(inst.key_hash, keyHash)) return json(403, { ok: false, error: 'o\'rnatma kaliti mos emas' });
    if (inst.license && lic && inst.license !== lic.key) return json(403, { ok: false, error: 'o\'rnatma boshqa litsenziyaga tegishli' });
    if (inst.hour === hour) {
      if (inst.hits >= 240) return json(429, { ok: false, error: 'juda ko\'p hisobot' });
      hits = inst.hits + 1;
    }
  } else {
    const k = 'reg:' + ipOf(req);
    if (await overLimit(db, k, 20, now)) return json(429, { ok: false, error: 'juda ko\'p yangi o\'rnatma' });
    const c = await db.prepare('SELECT COUNT(*) AS n FROM instances').first();
    if (num(c && c.n) >= MAX_INSTANCES) return json(503, { ok: false, error: 'joy qolmadi' });
    await bump(db, k, 3600000, now);
  }

  // faoliyat: yangi ishlar eskilari bilan birlashtiriladi (id bo'yicha), eng ko'pi 60 ta
  let activity = inst ? parse(inst.activity, null) : null;
  if (r.activity && typeof r.activity === 'object') {
    const a = r.activity;
    const old = (activity && Array.isArray(activity.recent)) ? activity.recent : [];
    const fresh = (Array.isArray(a.recent) ? a.recent : []).slice(0, 25).map(cleanJob).filter((j) => j && j.id);
    const ids = new Set(fresh.map((j) => j.id));
    activity = {
      at: now, shareTasks: !!a.shareTasks, mode: str(a.mode, 10), queue: num(a.queue), current: cleanJob(a.current),
      recent: [...fresh, ...old.filter((j) => !ids.has(j.id))].sort((x, y) => (y.endedAt || y.startedAt) - (x.endedAt || x.startedAt)).slice(0, ACTIVITY_KEEP),
    };
  }
  const providers = {};
  for (const [p, v] of Object.entries(r.providers && typeof r.providers === 'object' ? r.providers : {}).slice(0, 40)) {
    providers[str(p, 40)] = { calls: num(v && v.calls), errors: num(v && v.errors), tokensIn: num(v && v.tokensIn), tokensOut: num(v && v.tokensOut) };
  }
  const license = lic ? lic.key : (inst ? inst.license : null);
  const country = str(req.cf && req.cf.country, 4);

  const stmts = [db.prepare(
    `INSERT INTO instances (id, key_hash, license, first_seen, last_seen, app, platform, node, owner, team, product, country, since, providers, activity, hour, hits)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET license = excluded.license, last_seen = excluded.last_seen, app = excluded.app, platform = excluded.platform,
       node = excluded.node, owner = excluded.owner, team = excluded.team, product = excluded.product, country = excluded.country,
       since = excluded.since, providers = excluded.providers, activity = excluded.activity, hour = excluded.hour, hits = excluded.hits`,
  ).bind(id, keyHash, license, now, now, str(r.app, 20), str(r.platform, 60), str(r.node, 20), str(r.owner, 60), str(r.team, 60), str(r.product, 60),
    country, num(r.since), JSON.stringify(providers), activity ? JSON.stringify(activity) : null, hour, hits)];
  for (const d of (Array.isArray(r.days) ? r.days : []).slice(0, 40)) {
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(String(d.date))) continue;
    stmts.push(db.prepare(
      `INSERT INTO days (instance_id, date, jobs, done, failed, cost, tokens_in, tokens_out, cache_read, messages, voice, llm_calls)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(instance_id, date) DO UPDATE SET jobs = excluded.jobs, done = excluded.done, failed = excluded.failed, cost = excluded.cost,
         tokens_in = excluded.tokens_in, tokens_out = excluded.tokens_out, cache_read = excluded.cache_read, messages = excluded.messages,
         voice = excluded.voice, llm_calls = excluded.llm_calls`,
    ).bind(id, d.date, num(d.jobs), num(d.done), num(d.failed), num(d.costUsd), num(d.tokensIn), num(d.tokensOut), num(d.cacheRead), num(d.messages), num(d.voice), num(d.llmCalls)));
  }
  stmts.push(db.prepare('DELETE FROM days WHERE instance_id = ? AND date < ?').bind(id, dayKey(now - KEEP_DAYS * DAY)));
  await db.batch(stmts);

  const notice = await getMeta(db, 'notice');
  return json(200, { ok: true, ...(notice && notice.text ? { notice } : {}) });
}

// ---------------------------------------------------------------- admin ko'rinishi
async function overview(env, now) {
  const db = env.DB;
  const since = dayKey(now - 29 * DAY);
  const [lics, insts, days, notice, live] = await Promise.all([
    db.prepare('SELECT * FROM licenses ORDER BY created_at').all(),
    db.prepare('SELECT * FROM instances ORDER BY last_seen DESC').all(),
    db.prepare('SELECT * FROM days WHERE date >= ?').bind(since).all(),
    getMeta(db, 'notice'),
    db.prepare('SELECT * FROM live_requests ORDER BY created_at DESC LIMIT 50').all(),
  ]);
  const liveRows = live.results || [];
  const liveView = (r) => ({
    id: r.id, instanceId: r.instance_id, action: str(r.action, 40), target: str(r.target, 80),
    status: str(r.status, 14), createdAt: num(r.created_at), expiresAt: num(r.expires_at),
    decidedAt: num(r.decided_at), consumedAt: num(r.consumed_at), result: str(r.result, 40),
  });
  const byInst = new Map();
  for (const d of days.results) {
    if (!byInst.has(d.instance_id)) byInst.set(d.instance_id, new Map());
    byInst.get(d.instance_id).set(d.date, d);
  }
  const range = (id, n) => {
    const out = { jobs: 0, done: 0, failed: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, messages: 0, llmCalls: 0 };
    const m = byInst.get(id); if (!m) return out;
    for (let i = 0; i < n; i++) {
      const d = m.get(dayKey(now - i * DAY)); if (!d) continue;
      out.jobs += d.jobs; out.done += d.done; out.failed += d.failed; out.costUsd += d.cost; out.tokensIn += d.tokens_in;
      out.tokensOut += d.tokens_out; out.messages += d.messages; out.llmCalls += d.llm_calls;
    }
    out.costUsd = +out.costUsd.toFixed(4);
    return out;
  };
  const series = [];
  for (let i = 29; i >= 0; i--) {
    const k = dayKey(now - i * DAY);
    const row = { date: k, tokens: 0, costUsd: 0, jobs: 0, active: 0 };
    for (const m of byInst.values()) { const d = m.get(k); if (d) { row.tokens += d.tokens_in + d.tokens_out; row.costUsd += d.cost; row.jobs += d.jobs; if (d.jobs || d.messages) row.active++; } }
    row.costUsd = +row.costUsd.toFixed(4);
    series.push(row);
  }
  const view = (x) => {
    const a = parse(x.activity, null);
    return {
      id: x.id.slice(0, 8), idFull: x.id, owner: x.owner || '', team: x.team || '', app: x.app || '', platform: x.platform || '', country: x.country || '',
      firstSeen: x.first_seen, lastSeen: x.last_seen, online: now - x.last_seen < ONLINE_MS,
      today: range(x.id, 1), week: range(x.id, 7), month: range(x.id, 30), providers: parse(x.providers, {}), product: x.product || '',
      activity: a ? { ...a, recent: (a.recent || []).slice(0, 15) } : null, _activity: a,
      live: liveRows.filter((r) => r.instance_id === x.id).slice(0, 10).map(liveView),
    };
  };
  const all = insts.results.map(view);
  const licOf = new Map(insts.results.map((i) => [i.id, i.license]));
  const customers = lics.results.map((l) => ({
    key: l.key.slice(0, 7) + '…' + l.key.slice(-4), keyFull: l.key, name: l.name, plan: l.plan, active: !!l.active, createdAt: l.created_at,
    instances: all.filter((x) => licOf.get(x.idFull) === l.key),
  }));
  // litsenziyasiz o'rnatmalar: har biri alohida foydalanuvchi sifatida
  for (const x of all.filter((v) => !licOf.get(v.idFull))) {
    customers.push({ key: x.id, keyFull: '', name: x.owner || x.product || 'Foydalanuvchi ' + x.id, plan: 'litsenziyasiz', active: true, createdAt: x.firstSeen, instances: [x] });
  }
  const feed = [];
  for (const c of customers) for (const x of c.instances) {
    const a = x._activity; if (!a) continue;
    const who = x.owner || x.product || x.id;
    if (a.current) feed.push({ ...a.current, status: 'running', customer: c.name, who });
    for (const j of (a.recent || []).slice(0, 20)) feed.push({ ...j, customer: c.name, who });
  }
  for (const x of all) delete x._activity;
  feed.sort((a, b) => (b.status === 'running') - (a.status === 'running') || (b.endedAt || b.startedAt) - (a.endedAt || a.startedAt));
  return {
    now, brand: brandOf(env), notice: notice || null, feed: feed.slice(0, 60), customers, series,
    liveRequests: liveRows.map(liveView),
    totals: { customers: customers.length, instances: all.length, online: all.filter((x) => x.online).length },
  };
}

// ---------------------------------------------------------------- admin kirish
const COOKIE = 'mk_admin';
async function cookieSig(env) { return env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 16 ? hmac(env.ADMIN_TOKEN, 'mk-admin') : null; }
async function authed(req, env) {
  const sig = await cookieSig(env); if (!sig) return false;
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})`).exec(String(req.headers.get('cookie') || ''));
  return !!m && safeEq(m[1], sig);
}
function sameOrigin(req, url) {
  const o = req.headers.get('origin');
  if (!o) return true;
  try { return new URL(o).host === url.host; } catch { return false; }
}
const csrfOk = (req, url) => req.headers.get('x-admin') === '1' && sameOrigin(req, url);

function loginPage(env, msg = '') {
  const b = escHtml(brandOf(env));
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${b} · Admin</title><link rel="stylesheet" href="/admin/admin.css"></head>
<body class="login"><form class="loginbox" method="post" action="/admin/login">
<h1>${b} · Admin</h1><p class="muted">Admin kalitini kiriting. Kalit platforma egasining kompyuterida, <code>server/cloud/.admin-token.txt</code> faylida (24 belgi).</p>
<input type="text" name="username" value="admin" autocomplete="username" aria-hidden="true" tabindex="-1" style="position:absolute;left:-9999px;width:1px;height:1px">
<input type="password" name="token" required autocomplete="current-password" aria-label="Admin kaliti" autofocus>
<button type="submit">Kirish</button>${msg ? `<p class="err">${escHtml(msg)}</p>` : ''}</form></body></html>`;
}
function adminPage() {
  return ASSETS['index.html']
    .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="api-base" content="/admin">')
    .replace('href="/admin.css"', 'href="/admin/admin.css"')
    .replace('src="/admin.js"', 'src="/admin/admin.js"');
}
function publicPage(env) {
  const b = escHtml(brandOf(env));
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${b}</title><link rel="stylesheet" href="/admin/admin.css"></head>
<body class="login"><div class="loginbox"><h1>${b}</h1><p><i class="dot on"></i>Server ishlayapti.</p>
<p class="muted">Bu manzil ${b} dasturlari uchun. Dastur har kimning o'z kompyuterida ishlaydi.</p></div></body></html>`;
}

async function login(req, env, url, now) {
  const db = env.DB;
  if (!sameOrigin(req, url)) return page(403, loginPage(env, 'Ruxsat yo\'q'));
  const k = 'login:' + ipOf(req);
  if (await overLimit(db, k, 10, now)) return page(429, loginPage(env, 'Juda ko\'p urinish. 15 daqiqadan keyin qayta urining.'));
  const sig = await cookieSig(env);
  if (!sig) return page(503, loginPage(env, 'ADMIN_TOKEN sozlanmagan (npx wrangler secret put ADMIN_TOKEN)'));
  if (num(req.headers.get('content-length')) > 4096) return page(413, loginPage(env, 'Juda katta'));
  let token = '';
  try { token = String((await req.formData()).get('token') || ''); } catch { /* bo'sh */ }
  if (!safeEq(token, env.ADMIN_TOKEN)) {
    await bump(db, k, 15 * 60000, now);
    return page(401, loginPage(env, 'Kalit noto\'g\'ri'));
  }
  return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': `${COOKIE}=${sig}; HttpOnly; Secure; SameSite=Strict; Path=/admin; Max-Age=2592000`, ...SEC } });
}

async function readJson(req) {
  if (num(req.headers.get('content-length')) > 16384) throw new Error('katta');
  const t = await req.text(); if (t.length > 16384) throw new Error('katta');
  return JSON.parse(t || '{}');
}

async function adminApi(req, env, url, now) {
  const db = env.DB;
  const p = url.pathname;
  if (req.method === 'GET' && p === '/admin/api/overview') return json(200, await overview(env, now));
  if (req.method !== 'POST') return json(404, { error: 'topilmadi' });
  if (!csrfOk(req, url)) return json(403, { error: 'csrf' });
  let b; try { b = await readJson(req); } catch { return json(400, { ok: false, error: 'json emas' }); }
  if (p === '/admin/api/live-requests/decision') {
    const id = String(b.id || '').toLowerCase();
    if (!UUID.test(id)) return json(400, { ok: false, error: 'request id' });
    const decision = b.decision === 'approved' ? 'approved' : b.decision === 'denied' ? 'denied' : '';
    if (!decision) return json(400, { ok: false, error: 'decision' });
    const r = await db.prepare('SELECT * FROM live_requests WHERE id = ?').bind(id).first();
    if (!r) return json(404, { ok: false, error: 'so\'rov topilmadi' });
    if (!LIVE_ACTIONS.has(r.action)) return json(400, { ok: false, error: 'noma\'lum Live action' });
    if (r.consumed_at || r.status !== 'pending') return json(409, { ok: false, error: 'so\'rov allaqachon yopilgan' });
    if (decision === 'approved' && num(r.expires_at) < now) return json(410, { ok: false, error: 'so\'rov muddati o\'tgan' });
    // Faqat pending holatdagi so'rov qaror qabul qiladi; parallel Tasdiq/Rad
    // ikinci decision'ni o'chira olmaydi.
    const saved = await db.prepare(
      "UPDATE live_requests SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending' AND consumed_at IS NULL",
    ).bind(decision, now, id).run();
    if (Number(saved?.meta?.changes || 0) !== 1) return json(409, { ok: false, error: 'so\'rov holati o\'zgargan' });
    await wake(env, r.instance_id, 'live');
    return json(200, { ok: true, id, status: decision });
  }
  if (p === '/admin/api/licenses') {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    const key = 'mk_' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const lic = { key, name: str(b.name || 'Mijoz', 80).trim() || 'Mijoz', plan: str(b.plan || 'standart', 30), active: true, createdAt: now };
    await db.prepare('INSERT INTO licenses (key, name, plan, active, created_at) VALUES (?, ?, ?, 1, ?)').bind(lic.key, lic.name, lic.plan, now).run();
    return json(200, { ok: true, license: lic });
  }
  if (p === '/admin/api/licenses/toggle') {
    const l = await db.prepare('SELECT active FROM licenses WHERE key = ?').bind(String(b.key || '')).first();
    if (!l) return json(404, { ok: false, error: 'topilmadi' });
    await db.prepare('UPDATE licenses SET active = ? WHERE key = ?').bind(l.active ? 0 : 1, String(b.key)).run();
    return json(200, { ok: true, active: !l.active });
  }
  if (p === '/admin/api/notice') {
    const text = str(b.text, 500).trim();
    if (!text) { await db.prepare('DELETE FROM meta WHERE k = ?').bind('notice').run(); return json(200, { ok: true, notice: null }); }
    const notice = { id: String(now), text, at: now };
    await db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind('notice', JSON.stringify(notice)).run();
    return json(200, { ok: true, notice });
  }
  if (p === '/admin/api/instances/delete') {
    const id = String(b.id || '').toLowerCase();
    if (!UUID.test(id)) return json(400, { ok: false, error: 'id' });
    await db.batch([db.prepare('DELETE FROM days WHERE instance_id = ?').bind(id), db.prepare('DELETE FROM commands WHERE instance_id = ?').bind(id), db.prepare('DELETE FROM links WHERE instance_id = ?').bind(id), db.prepare('DELETE FROM instances WHERE id = ?').bind(id)]);
    return json(200, { ok: true });
  }
  return json(404, { error: 'topilmadi' });
}

async function route(req, env) {
  const url = new URL(req.url);
  const p = url.pathname;
  const now = Date.now();
  if (p === '/api/report') return req.method === 'POST' ? report(req, env, now) : json(405, { ok: false });
  if (req.method === 'GET' && p === '/health') return json(200, { ok: true });
  if (req.method === 'GET' && p === '/') return page(200, publicPage(env));
  if (req.method === 'GET' && p === '/admin/admin.css') return new Response(ASSETS['admin.css'], { headers: { 'content-type': 'text/css; charset=utf-8', ...SEC } });
  if (req.method === 'GET' && p === '/admin/admin.js') return new Response(ASSETS['admin.js'], { headers: { 'content-type': 'text/javascript; charset=utf-8', ...SEC } });
  if (p === '/admin/login') return req.method === 'POST' ? login(req, env, url, now) : Response.redirect(url.origin + '/admin', 303);
  if (p === '/admin/logout' && req.method === 'POST') {
    if (!sameOrigin(req, url)) return json(403, { error: 'csrf' });
    return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': `${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/admin; Max-Age=0`, ...SEC } });
  }
  if (p === '/admin' || p === '/admin/') {
    if (req.method !== 'GET') return json(405, { error: 'method' });
    return page(200, (await authed(req, env)) ? adminPage() : loginPage(env));
  }
  if (p.startsWith('/admin/api/')) {
    if (!(await authed(req, env))) return json(401, { error: 'unauthorized' });
    return adminApi(req, env, url, now);
  }
  if (req.method === 'GET' && p === '/api/update/manifest') {
    try { return json(200, JSON.parse(ASSETS['update-manifest.json'] || '{}')); }
    catch { return json(503, { ok: false, error: 'Update manifesti tayyor emas' }); }
  }
  const acc = await accountsRoute(req, env, url, now);
  if (acc) return acc;
  return json(404, { error: 'topilmadi' });
}

export default {
  async fetch(req, env) {
    try { return await route(req, env); } catch (e) {
      console.error('xato:', e && e.message);
      return json(500, { ok: false, error: 'ichki xato' });
    }
  },
};
