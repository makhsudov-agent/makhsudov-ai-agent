/**
 * Hisoblar, Telegram orqali kirish, Mini App va kompyuterdagi agent bilan aloqa.
 *
 * Hisob = Telegram foydalanuvchisi. Server hech kimning bot tokenini bilmaydi: Mini App ochilganda Telegram
 * yuborgan initData Telegram'ning Ed25519 imzosi bilan tekshiriladi ("Validating data for Third-Party Use":
 * `<bot_id>:WebAppData\n` + kalitlar alifbo tartibida, `hash` va `signature`siz). Imzo Telegram serverida
 * qo'yiladi, uni soxtalashtirib bo'lmaydi.
 *
 * Kirish (dasturda, "Telegram orqali kirish"):
 *   1. dastur  POST /api/login/start {botId}          -> bir martalik kalit (nonce), 10 daqiqa
 *   2. dastur foydalanuvchining O'Z botidan "Kirish" tugmasini yuboradi: /app?login=<nonce>
 *   3. Mini App POST /api/login/confirm {nonce, initData} -> imzo tekshiriladi, hisob topiladi yoki yaratiladi
 *   4. dastur  GET  /api/login/poll?nonce=...           -> sessiya (kalit avtomatik qo'yiladi), bir marta
 * Mini App botning menyu tugmasidan ochilsa (/app?i=<instanceId>): imzo o'sha o'rnatma ro'yxatdan o'tkazgan
 * bot_id bilan tekshiriladi va foydalanuvchi o'rnatma egasi bo'lishi shart.
 *
 * Kompyuterdagi agent (x-instance-key bilan) POST /api/instance/sync: holatini yuboradi, navbatdagi buyruqlarni,
 * hisob profili va xotirasini oladi. Agent serverni tinimsiz so'ramaydi: u /api/instance/ws ga WebSocket ochib
 * qo'yadi (Durable Object, uxlab turadi, tekin), Mini App buyruq berganda server unga «uyg'on» deydi va agent
 * darhol sync qiladi. WebSocket bo'lmasa agent 60 soniyada bir so'raydi.
 * AI kalitlari va bot tokeni hech qachon bu yerga kelmaydi: har kim o'z kalitlari bilan o'z kompyuterida ishlaydi.
 *
 * Tekin tarif tejami (D1: kuniga 100k yozish): holat faqat o'zgarganda yoziladi, "tirik" belgisi 2 daqiqada bir,
 * Mini App kuzatuvi 45 soniyada bir.
 */
import { ASSETS } from './assets.generated.js';
import { LIVE_ACTIONS } from './live-actions.generated.js';

const TG_PUBKEY_PROD = 'e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOGIN_TTL = 10 * 60000;
const MAX_AUTH_FUTURE_SEC = 60; // small clock-skew allowance, not future-dated login tokens
const PAIR_TTL = 10 * 60000;
const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_TTL = 30 * 86400000;
const MOBILE_SESSION_TTL = 365 * 86400000; // telefon ilovasi: har oy qayta ulanish shart emas
const WATCH_MS = 90000;
const SEEN_EVERY = 120000;
const ONLINE_MS = 3 * 60000;
const TICKET_MS = 10 * 60000;
const MAX_FACTS = 300;
const FACT_LEN = 400;
const TOMBSTONE_MS = 90 * 86400000;
const MAX_STATE = 48 * 1024;
const MAX_BODY = 192 * 1024;
const COMMAND_KINDS = new Set(['task', 'chat', 'cancel', 'clear_queue', 'new_session', 'mode', 'engine', 'settings', 'call']);
const AGENT_KEYS = ['kibriddin', 'reception', 'peter', 'mark', 'jackson', 'tester', 'abbos-marketing'];

const enc = new TextEncoder();
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').slice(0, n);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
// Client-provided timestamps are untrusted. Never persist a future fact time;
// invalid/missing values use the server's receive time instead.
const timeNotFuture = (value, now) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(n, now) : now;
};
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const loginSchema = new WeakMap();
async function ensureLoginBinding(db) {
  if (loginSchema.has(db)) return loginSchema.get(db);
  const ready = (async () => {
    try { await db.prepare('ALTER TABLE logins ADD COLUMN binding TEXT').run(); }
    catch (e) { if (!/duplicate column/i.test(String(e && e.message || e))) throw e; }
  })();
  loginSchema.set(db, ready);
  return ready;
}
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function hmacHex(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(String(key)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
const hexToBytes = (h) => new Uint8Array(String(h).match(/../g).map((x) => parseInt(x, 16)));
function b64urlToBytes(s) {
  const b = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const randomToken = (n = 32) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function safeEq(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const SEC = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'strict-transport-security': 'max-age=31536000' };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...SEC } });
// Mini App Telegram ichida (web.telegram.org da iframe) ochiladi: faqat Telegram ramkaga ola oladi
const APP_CSP = "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self'; img-src 'self' data: https://t.me https://*.telegram.org; connect-src 'self'; frame-ancestors https://web.telegram.org https://*.telegram.org; base-uri 'none'; form-action 'none'";
const asset = (body, type) => new Response(body, { status: 200, headers: { 'content-type': type, 'content-security-policy': APP_CSP, ...SEC, 'cache-control': 'no-cache' } });

async function readBody(req, max = MAX_BODY) {
  if (num(req.headers.get('content-length')) > max) throw new Error('katta');
  const t = await req.text(); if (t.length > max) throw new Error('katta');
  return t ? JSON.parse(t) : {};
}
const ipOf = (req) => req.headers.get('cf-connecting-ip') || 'nomalum';
async function limited(db, k, max, windowMs, now) {
  const row = await db.prepare('SELECT n, until FROM limits WHERE k = ?').bind(k).first();
  if (row && row.until > now) {
    if (row.n >= max) return true;
    await db.prepare('UPDATE limits SET n = n + 1 WHERE k = ?').bind(k).run();
    return false;
  }
  await db.prepare('INSERT INTO limits (k, n, until) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = 1, until = excluded.until').bind(k, now + windowMs).run();
  return false;
}

/** Bazaga yozmaydigan yumshoq cheklov (bitta Worker nusxasi ichida). */
const soft = new Map();
function softLimited(k, max, windowMs, now) {
  const r = soft.get(k);
  if (!r || r.until < now) { soft.set(k, { n: 1, until: now + windowMs }); if (soft.size > 5000) soft.clear(); return false; }
  r.n++;
  return r.n > max;
}

// ---------------------------------------------------------------- Telegram imzosi

let keyCache = { hex: '', key: null };
async function tgKey(env) {
  const h = String(env.TG_PUBKEY || TG_PUBKEY_PROD).toLowerCase();
  if (keyCache.hex === h && keyCache.key) return keyCache.key;
  let key;
  try { key = await crypto.subtle.importKey('raw', hexToBytes(h), { name: 'Ed25519' }, false, ['verify']); }
  catch { key = await crypto.subtle.importKey('raw', hexToBytes(h), { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' }, false, ['verify']); }
  keyCache = { hex: h, key };
  return key;
}

/** initData ni Telegram imzosi bilan tekshiradi. { ok, user, reason }. */
export async function verifyInitData(initData, botId, env, { now = Date.now(), maxAgeSec = 86400 } = {}) {
  if (!initData || !/^\d{3,15}$/.test(String(botId || ''))) return { ok: false, reason: 'initData yoki bot yo\'q' };
  let params;
  try { params = new URLSearchParams(String(initData)); } catch { return { ok: false, reason: 'initData buzilgan' }; }
  const sig = params.get('signature');
  if (!sig) return { ok: false, reason: 'imzo yo\'q (Telegram ilovasini yangilang)' };
  const pairs = [];
  for (const [k, v] of params) if (k !== 'hash' && k !== 'signature') pairs.push(`${k}=${v}`);
  pairs.sort();
  const dcs = `${botId}:WebAppData\n${pairs.join('\n')}`;
  let ok = false;
  try { ok = await crypto.subtle.verify({ name: 'Ed25519' }, await tgKey(env), b64urlToBytes(sig), enc.encode(dcs)); }
  catch { try { ok = await crypto.subtle.verify({ name: 'NODE-ED25519' }, await tgKey(env), b64urlToBytes(sig), enc.encode(dcs)); } catch { ok = false; } }
  if (!ok) return { ok: false, reason: 'imzo mos emas' };
  const age = Math.floor(now / 1000) - num(params.get('auth_date'));
  if (!(age >= -MAX_AUTH_FUTURE_SEC && age <= maxAgeSec)) return { ok: false, reason: 'kirish muddati o\'tgan, Mini App\'ni qayta oching' };
  const user = parse(params.get('user'), null);
  if (!user || !/^\d{1,15}$/.test(String(user.id))) return { ok: false, reason: 'foydalanuvchi yo\'q' };
  return { ok: true, user: { id: String(user.id), first_name: str(user.first_name, 64), last_name: str(user.last_name, 64), username: str(user.username, 64) } };
}

// ---------------------------------------------------------------- hisob, profil, xotira

function cleanProfile(p) {
  if (!p || typeof p !== 'object') return {};
  const out = {};
  for (const k of ['first_name', 'last_name', 'platform_name', 'founder_name', 'owner_title', 'team_name']) if (p[k] != null) out[k] = str(p[k], 60).trim();
  if (p.agents && typeof p.agents === 'object') {
    out.agents = {};
    for (const k of AGENT_KEYS) { const n = p.agents[k] && (typeof p.agents[k] === 'string' ? p.agents[k] : p.agents[k].name); if (n) out.agents[k] = { name: str(n, 40).trim() }; }
  }
  return out;
}

function cleanFact(f, now) {
  if (!f || typeof f !== 'object') return null;
  const id = str(f.id, 40).replace(/[^\w-]/g, '');
  if (!id) return null;
  const updated = timeNotFuture(f.updated, now);
  const created = Math.min(timeNotFuture(f.created, now), updated);
  const out = { id, text: str(f.text, FACT_LEN).replace(/\s+/g, ' ').trim(), kind: f.kind === 'rule' ? 'rule' : 'fact', source: str(f.source, 20), created, updated };
  if (f.deleted) out.deleted = true;
  if (!out.deleted && out.text.length < 2) return null;
  return out;
}

/** Ikki ro'yxatni birlashtiradi: har bir yozuvning eng yangisi qoladi; o'chirilganlar 90 kun eslab qolinadi. */
export function mergeFacts(a, b, now = Date.now()) {
  const map = new Map();
  for (const f of [...(a || []), ...(b || [])]) {
    const c = cleanFact(f, now); if (!c) continue;
    const old = map.get(c.id);
    if (!old || c.updated > old.updated || (c.updated === old.updated && (c.deleted || !old.deleted))) map.set(c.id, c);
  }
  const live = [...map.values()].filter((f) => !f.deleted).sort((x, y) => y.updated - x.updated).slice(0, MAX_FACTS);
  const dead = [...map.values()].filter((f) => f.deleted && now - f.updated < TOMBSTONE_MS).slice(0, 500);
  return [...live, ...dead];
}

async function getAccount(db, tgId) {
  return db.prepare('SELECT * FROM accounts WHERE tg_id = ?').bind(String(tgId)).first();
}
function publicAccount(a, { withMemory = true } = {}) {
  if (!a) return null;
  const memory = parse(a.memory, []);
  return {
    tgId: a.tg_id, firstName: a.first_name || '', lastName: a.last_name || '', username: a.username || '',
    profile: parse(a.profile, {}), profileAt: num(a.profile_at),
    ...(withMemory ? { memory: memory.filter((f) => !f.deleted) } : {}), memoryAt: num(a.memory_at),
    facts: memory.filter((f) => !f.deleted).length, createdAt: num(a.created_at),
  };
}
/** Hisobni topadi yoki yaratadi. { account, isNew }. */
async function upsertAccount(db, user, now) {
  const a = await getAccount(db, user.id);
  if (a) {
    await db.prepare('UPDATE accounts SET username = ?, last_login = ? WHERE tg_id = ?').bind(user.username || a.username || '', now, user.id).run();
    return { account: { ...a, username: user.username || a.username, last_login: now }, isNew: false };
  }
  const profile = { first_name: user.first_name, last_name: user.last_name, founder_name: user.first_name };
  await db.prepare('INSERT INTO accounts (tg_id, first_name, last_name, username, profile, profile_at, memory, memory_at, created_at, last_login) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?)')
    .bind(user.id, user.first_name, user.last_name, user.username, JSON.stringify(profile), '[]', now, now).run();
  return { account: await getAccount(db, user.id), isNew: true };
}

async function newSession(db, tgId, kind, now) {
  const token = randomToken(32);
  await db.prepare('INSERT INTO sessions (token_hash, tg_id, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256(token), String(tgId), kind, now, now + (kind === 'mobile' ? MOBILE_SESSION_TTL : SESSION_TTL)).run();
  return token;
}
async function sessionOf(req, db, now) {
  const t = String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!t || t.length < 20 || t.length > 100) return null;
  const s = await db.prepare('SELECT tg_id, kind, expires_at FROM sessions WHERE token_hash = ?').bind(await sha256(t)).first();
  if (!s || s.expires_at < now) return null;
  return { tgId: String(s.tg_id), kind: s.kind, tokenHash: await sha256(t) };
}

async function instanceAuth(req, db, id) {
  const key = String(req.headers.get('x-instance-key') || '');
  if (!/^[0-9a-f]{64}$/.test(key) || !UUID.test(String(id || ''))) return { ok: false, status: 401 };
  const keyHash = await sha256(key);
  const inst = await db.prepare('SELECT id, key_hash FROM instances WHERE id = ?').bind(String(id).toLowerCase()).first();
  if (inst && !safeEq(inst.key_hash, keyHash)) return { ok: false, status: 403 };
  return { ok: true, exists: !!inst, keyHash };
}

// ---------------------------------------------------------------- Telegram Live admin approval
// Faqat action + sanitized target + payload hash admin'ga boradi. Xabar/media/token lokal qoladi.
const liveTarget = (v) => str(v, 80).replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim();
const liveSecret = (env) => String(env.HUB_SECRET || env.ADMIN_TOKEN || '');
async function liveToken(env, id, expiresAt, action, payloadHash) {
  const secret = liveSecret(env);
  if (!secret) return '';
  const binding = `live:${id}:${expiresAt}:${action}:${payloadHash}`;
  return `${expiresAt}.${id}.${await hmacHex(secret, binding)}`;
}
async function liveTokenOk(env, id, expiresAt, token, action, payloadHash, now, allowExpired = false) {
  const secret = liveSecret(env);
  if (!secret || (!allowExpired && Number(expiresAt) <= now)) return false;
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || Number(parts[0]) !== Number(expiresAt) || parts[1] !== id) return false;
  const binding = `live:${id}:${expiresAt}:${action}:${payloadHash}`;
  return safeEq(parts[2], await hmacHex(secret, binding));
}
async function liveAuth(req, db, id, { register = false, now = Date.now(), product = '' } = {}) {
  const auth = await instanceAuth(req, db, id);
  if (!auth.ok) return auth;
  if (auth.exists) return auth;
  if (!register) return { ok: false, status: 403 };
  if (await limited(db, 'live-reg:' + ipOf(req), 20, 3600000, now)) return { ok: false, status: 429 };
  const instanceId = String(id).toLowerCase();
  await db.prepare('INSERT INTO instances (id, key_hash, first_seen, last_seen, product) VALUES (?, ?, ?, ?, ?)')
    .bind(instanceId, auth.keyHash, now, now, str(product, 60)).run();
  return { ...auth, exists: true };
}

async function liveRequest(req, env, now) {
  if (req.method !== 'POST') return json(405, { ok: false });
  let b; try { b = await readBody(req, 16384); } catch { return json(400, { ok: false, error: 'json yoki hajm xatosi' }); }
  const id = String(b.id || '').toLowerCase();
  if (!UUID.test(id)) return json(400, { ok: false, error: 'request id' });
  const instanceId = String(b.instanceId || '').toLowerCase();
  if (!UUID.test(instanceId)) return json(400, { ok: false, error: 'instance id' });
  const auth = await liveAuth(req, env.DB, instanceId, { register: true, now, product: b.product });
  if (!auth.ok) return json(auth.status || 403, { ok: false, error: 'o\'rnatma kaliti' });
  if (await limited(env.DB, 'live-request:' + instanceId, 60, 60000, now)) return json(429, { ok: false, error: 'juda ko\'p Live so\'rovi' });
  const action = str(b.action, 40);
  if (!LIVE_ACTIONS.has(action)) return json(400, { ok: false, error: 'noma\'lum action' });
  const payloadHash = str(b.payloadHash, 64).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(payloadHash)) return json(400, { ok: false, error: 'payload hash' });
  const old = await env.DB.prepare('SELECT id FROM live_requests WHERE id = ?').bind(id).first();
  if (old) return json(409, { ok: false, error: 'request mavjud' });
  const ttl = Math.max(60000, Math.min(900000, num(b.ttlMs, 300000)));
  const expiresAt = now + ttl;
  await env.DB.prepare(
    'INSERT INTO live_requests (id, instance_id, action, target, payload_hash, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, \'pending\', ?, ?)',
  ).bind(id, instanceId, action, liveTarget(b.target), payloadHash, now, expiresAt).run();
  return json(201, { ok: true, id, status: 'pending', expiresAt });
}

async function livePoll(req, env, url, now) {
  if (req.method !== 'GET') return json(405, { ok: false });
  const id = String(url.searchParams.get('instanceId') || '').toLowerCase();
  const auth = await liveAuth(req, env.DB, id);
  if (!auth.ok) return json(auth.status || 403, { ok: false, error: 'o\'rnatma kaliti' });
  if (softLimited('live-poll:' + id, 240, 60000, now)) return json(429, { ok: false, error: 'juda tez', poll: 10 });
  const rows = await env.DB.prepare(
    "SELECT * FROM live_requests WHERE instance_id = ? AND status IN ('approved', 'denied') AND consumed_at IS NULL AND expires_at >= ? ORDER BY created_at LIMIT 10",
  ).bind(id, now).all();
  const requests = [];
  for (const r of rows.results || []) {
    if (r.status === 'denied') {
      const claimed = await env.DB.prepare(
        "UPDATE live_requests SET consumed_at = ? WHERE id = ? AND status = 'denied' AND consumed_at IS NULL",
      ).bind(now, r.id).run();
      if (Number(claimed?.meta?.changes || 0) !== 1) continue;
      requests.push({ id: r.id, action: r.action, target: r.target, payloadHash: r.payload_hash, status: 'denied', expiresAt: r.expires_at });
      continue;
    }
    const token = await liveToken(env, r.id, r.expires_at, r.action, r.payload_hash);
    if (!token) continue;
    requests.push({ id: r.id, action: r.action, target: r.target, payloadHash: r.payload_hash, status: 'approved', token, expiresAt: r.expires_at });
  }
  return json(200, { ok: true, requests });
}

async function liveConsume(req, env, now) {
  if (req.method !== 'POST') return json(405, { ok: false });
  let b; try { b = await readBody(req, 16384); } catch { return json(400, { ok: false, error: 'json' }); }
  const id = String(b.id || '').toLowerCase();
  const instanceId = String(b.instanceId || '').toLowerCase();
  const action = String(b.action || '');
  const payloadHash = String(b.payloadHash || '').toLowerCase();
  const auth = await liveAuth(req, env.DB, instanceId);
  if (!auth.ok) return json(auth.status || 403, { ok: false, error: 'o\'rnatma kaliti' });
  if (await limited(env.DB, 'live-consume:' + instanceId, 240, 60000, now)) return json(429, { ok: false, error: 'juda ko\'p consume urinishlari' });
  const r = await env.DB.prepare('SELECT * FROM live_requests WHERE id = ? AND instance_id = ?').bind(id, instanceId).first();
  if (!r || r.status !== 'approved' || r.consumed_at) return json(403, { ok: false, error: 'so\'rov yaroqsiz yoki ishlatilgan' });
  if (action !== r.action || payloadHash !== r.payload_hash) return json(403, { ok: false, error: 'action yoki payload hash' });
  if (!(await liveTokenOk(env, id, r.expires_at, b.token, r.action, r.payload_hash, now))) return json(403, { ok: false, error: 'token' });
  // D1 conditional update: parallel consume'lardan faqat biri approved + unconsumed
  // holatni o'zgartira oladi. Handler consume javobidan keyin chaqiriladi.
  const claimed = await env.DB.prepare(
    "UPDATE live_requests SET status = 'consuming', consumed_at = ?, result = 'executing' WHERE id = ? AND instance_id = ? AND status = 'approved' AND consumed_at IS NULL",
  ).bind(now, id, instanceId).run();
  if (Number(claimed?.meta?.changes || 0) !== 1) return json(403, { ok: false, error: 'so\'rov allaqachon bandlangan' });
  return json(200, { ok: true });
}

async function liveResult(req, env, now) {
  if (req.method !== 'POST') return json(405, { ok: false });
  let b; try { b = await readBody(req, 16384); } catch { return json(400, { ok: false, error: 'json' }); }
  const id = String(b.id || '').toLowerCase();
  const instanceId = String(b.instanceId || '').toLowerCase();
  const action = String(b.action || '');
  const payloadHash = String(b.payloadHash || '').toLowerCase();
  const auth = await liveAuth(req, env.DB, instanceId);
  if (!auth.ok) return json(auth.status || 403, { ok: false, error: 'o\'rnatma kaliti' });
  if (await limited(env.DB, 'live-result:' + instanceId, 240, 60000, now)) return json(429, { ok: false, error: 'juda ko\'p result urinishlari' });
  const r = await env.DB.prepare('SELECT * FROM live_requests WHERE id = ? AND instance_id = ?').bind(id, instanceId).first();
  // Faqat consume bilan bandlangan so'rovning natijasi yoziladi; xato natijasi ham ruxsat etiladi.
  // Amal TTL'dan keyin tugasa ham reservation'ni yopish uchun token imzosi yetarli.
  if (!r || r.status !== 'consuming' || !r.consumed_at) return json(403, { ok: false, error: 'so\'rov bandlanmagan' });
  if (action !== r.action || payloadHash !== r.payload_hash) return json(403, { ok: false, error: 'action yoki payload hash' });
  if (!(await liveTokenOk(env, id, r.expires_at, b.token, r.action, r.payload_hash, now, true))) return json(403, { ok: false, error: 'token' });
  const requestedKind = String(b.kind || 'action_failed');
  const kind = ['executed', 'action_failed', 'cancelled', 'expired', 'validation', 'privacy', 'flood', 'blocked', 'sidecar'].includes(requestedKind) ? requestedKind : 'action_failed';
  const status = kind === 'executed' ? 'done' : kind === 'cancelled' ? 'cancelled' : kind === 'expired' ? 'expired' : 'error';
  const saved = await env.DB.prepare(
    'UPDATE live_requests SET status = ?, result = ? WHERE id = ? AND instance_id = ? AND status = \'consuming\' AND consumed_at IS NOT NULL',
  ).bind(status, kind, id, instanceId).run();
  if (Number(saved?.meta?.changes || 0) !== 1) return json(403, { ok: false, error: 'so\'rov natijasi saqlanmadi' });
  return json(200, { ok: true });
}

// WebSocket ulangan va 12 daqiqa ichida sync bo'lgan (har 10 daqiqada keladi) yoki oxirgi 3 daqiqada ko'ringan
const isOnline = (l, now) => (num(l.ws) === 1 && now - num(l.seen_at) < 12 * 60000) || now - num(l.seen_at) < ONLINE_MS;
function linkView(l, now) {
  const st = parse(l.state, null);
  return {
    id: l.instance_id, online: isOnline(l, now), seenAt: num(l.seen_at), stateAt: num(l.state_at),
    product: st && st.brand ? str(st.brand.product, 60) : '', computer: st ? str(st.computer, 60) : '', bot: st ? str(st.botUsername, 40) : '',
  };
}

// ---------------------------------------------------------------- WebSocket "uyg'otish" (Durable Object)

async function wsTicket(env, id, now) {
  const secret = env.HUB_SECRET || env.ADMIN_TOKEN;
  // Fallback kalit yo'q: sozlanmagan server chipta bermasin, begona chipta yasay olmasin.
  if (!secret) return null;
  const exp = now + TICKET_MS;
  return `${exp}.${await hmacHex(secret, `ws:${id}:${exp}`)}`;
}
async function ticketOk(env, id, t, now) {
  const secret = env.HUB_SECRET || env.ADMIN_TOKEN;
  if (!secret) return false;
  const [exp, sig] = String(t || '').split('.');
  if (!(num(exp) > now && num(exp) <= now + TICKET_MS + 60000) || !/^[0-9a-f]{64}$/.test(sig || '')) return false;
  return safeEq(sig, await hmacHex(secret, `ws:${id}:${exp}`));
}
/** Kompyuterdagi agentga «uyg'on» signali. Ulangan soketlar soni (null: WebSocket yo'q). */
export async function wake(env, id, reason) {
  if (!env.HUB) return null;
  try {
    const r = await env.HUB.get(env.HUB.idFromName(id)).fetch('https://hub/wake', { method: 'POST', body: JSON.stringify({ reason: str(reason, 20) }) });
    const j = await r.json();
    return num(j.sockets);
  } catch { return null; }
}

/** Hisobga bog'langan hamma kompyuterlarni uyg'otadi (profil yoki xotira o'zgardi). */
async function wakeAll(env, tgId, reason) {
  if (!env.HUB) return;
  const rows = await env.DB.prepare('SELECT instance_id FROM links WHERE tg_id = ?').bind(String(tgId)).all();
  await Promise.all((rows.results || []).slice(0, 10).map((r) => wake(env, r.instance_id, reason)));
}

/**
 * Har bir o'rnatma uchun bitta Durable Object. Faqat WebSocket'ni ushlab turadi (hibernation: uxlab turganda pul
 * olinmaydi, "ping"ga o'zi "pong" qaytaradi) va kerak bo'lganda «uyg'on» xabarini yuboradi. Ma'lumot saqlamaydi.
 */
export class InstanceHub {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async setWs(id, on) {
    if (!id || !this.env.DB) return;
    try { await this.env.DB.prepare('UPDATE links SET ws = ?, seen_at = ? WHERE instance_id = ?').bind(on ? 1 : 0, Date.now(), id).run(); } catch { /* keyingi sync tuzatadi */ }
  }
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/wake') {
      let reason = 'cmd';
      try { reason = str((await req.json()).reason, 20) || 'cmd'; } catch { /* */ }
      const socks = this.ctx.getWebSockets();
      for (const ws of socks) { try { ws.send(JSON.stringify({ t: 'wake', reason, at: Date.now() })); } catch { /* yopilgan */ } }
      return new Response(JSON.stringify({ sockets: socks.length }), { headers: { 'content-type': 'application/json' } });
    }
    if (url.pathname === '/connect') {
      if (req.headers.get('upgrade') !== 'websocket' || typeof WebSocketPair === 'undefined') return new Response('websocket kerak', { status: 426 });
      const id = str(url.searchParams.get('i'), 40);
      for (const old of this.ctx.getWebSockets()) { try { old.close(4000, 'yangi ulanish'); } catch { /* */ } }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      try { server.serializeAttachment({ i: id }); } catch { /* */ }
      try { this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); } catch { /* eski runtime */ }
      await this.setWs(id, true);
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response('topilmadi', { status: 404 });
  }
  async webSocketMessage(ws, msg) { if (msg === 'ping') { try { ws.send('pong'); } catch { /* */ } } }
  async webSocketClose(ws, code) {
    let id = ''; try { id = (ws.deserializeAttachment() || {}).i || ''; } catch { /* */ }
    try { ws.close(code === 1005 ? 1000 : code, 'yopildi'); } catch { /* */ }
    if (this.ctx.getWebSockets().filter((w) => w !== ws).length === 0) await this.setWs(id, false);
  }
  async webSocketError(ws) { return this.webSocketClose(ws, 1011); }
}

// ---------------------------------------------------------------- yo'llar

async function loginStart(req, env, now) {
  const db = env.DB;
  await ensureLoginBinding(db);
  if (await limited(db, 'login:' + ipOf(req), 30, 3600000, now)) return json(429, { ok: false, error: 'juda ko\'p urinish, keyinroq' });
  let b; try { b = await readBody(req, 4096); } catch { return json(400, { ok: false, error: 'json emas' }); }
  const botId = String(b.botId || '');
  const ownerId = String(b.ownerId || '');
  const instanceId = String(b.instanceId || '').toLowerCase();
  if (!/^\d{3,15}$/.test(botId) || !/^\d{1,15}$/.test(ownerId) || !UUID.test(instanceId)) return json(400, { ok: false, error: 'bot_id, ownerId yoki instanceId noto\'g\'ri' });
  const auth = await instanceAuth(req, db, instanceId);
  if (!auth.ok) return json(auth.status || 401, { ok: false, error: 'Desktop instance kaliti noto‘g‘ri' });
  if (!auth.exists) return json(403, { ok: false, error: 'Faqat linked desktop instance login boshlay oladi' });
  const link = await db.prepare('SELECT * FROM links WHERE instance_id = ?').bind(instanceId).first();
  if (!link || String(link.owner_tg || '') !== ownerId || String(link.bot_id || '') !== botId) return json(403, { ok: false, error: 'Desktop instance egasi yoki bot mos emas' });
  const binding = JSON.stringify({ ownerTg: ownerId, instanceId, instanceKeyHash: auth.keyHash });
  const nonce = randomToken(24);
  await db.prepare('DELETE FROM logins WHERE expires_at < ?').bind(now).run();
  await db.prepare('INSERT INTO logins (nonce_hash, bot_id, status, binding, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').bind(await sha256(nonce), botId, 'wait', binding, now, now + LOGIN_TTL).run();
  const origin = new URL(req.url).origin;
  return json(200, { ok: true, nonce, url: `${origin}/app?login=${nonce}`, expiresAt: now + LOGIN_TTL });
}

async function loginConfirm(req, env, now) {
  const db = env.DB;
  await ensureLoginBinding(db);
  if (await limited(db, 'confirm:' + ipOf(req), 60, 3600000, now)) return json(429, { ok: false, error: 'juda ko\'p urinish' });
  let b; try { b = await readBody(req, 16384); } catch { return json(400, { ok: false, error: 'json emas' }); }
  if (b.confirm !== true) return json(400, { ok: false, error: 'Kirish uchun explicit tasdiq kerak' });
  const row = await db.prepare('SELECT * FROM logins WHERE nonce_hash = ?').bind(await sha256(String(b.nonce || ''))).first();
  if (!row || row.expires_at < now) return json(410, { ok: false, error: 'Kirish kaliti eskirgan. Dasturda «Telegram orqali kirish»ni qayta bosing.' });
  if (row.status !== 'wait') return json(409, { ok: false, error: 'Bu kalit allaqachon ishlatilgan' });
  const v = await verifyInitData(b.initData, row.bot_id, env, { now, maxAgeSec: 3600 });
  if (!v.ok) return json(403, { ok: false, error: 'Telegram tasdig\'i o\'tmadi: ' + v.reason });
  const binding = parse(row.binding, {});
  if (!binding.ownerTg || String(v.user.id) !== String(binding.ownerTg)) return json(403, { ok: false, error: 'Telegram foydalanuvchisi login egasi emas' });
  const { account, isNew } = await upsertAccount(db, v.user, now);
  const desktop = await newSession(db, v.user.id, 'app', now);
  const mini = await newSession(db, v.user.id, 'mini', now);
  await db.prepare('UPDATE logins SET status = ?, tg_id = ?, session = ? WHERE nonce_hash = ?').bind(isNew ? 'new' : 'ok', v.user.id, desktop, row.nonce_hash).run();
  return json(200, { ok: true, session: mini, isNew, account: publicAccount(account) });
}

async function loginPoll(req, env, url, now) {
  const db = env.DB;
  await ensureLoginBinding(db);
  if (await limited(db, 'loginpoll:' + ipOf(req), 120, 60000, now)) return json(429, { ok: false, error: 'juda ko\'p urinish, bir daqiqa kuting' });
  const instanceId = String(url.searchParams.get('instanceId') || '').toLowerCase();
  const auth = await instanceAuth(req, db, instanceId);
  if (!auth.ok) return json(auth.status || 401, { ok: false, status: 'unauthorized', error: 'Desktop instance proof’i kerak' });
  if (!auth.exists) return json(401, { ok: false, status: 'unauthorized', error: 'Desktop instance proof’i kerak' });
  const row = await db.prepare('SELECT * FROM logins WHERE nonce_hash = ?').bind(await sha256(String(url.searchParams.get('nonce') || ''))).first();
  if (!row || row.expires_at < now) return json(410, { ok: false, status: 'expired' });
  const binding = parse(row.binding, {});
  const link = await db.prepare('SELECT * FROM links WHERE instance_id = ?').bind(instanceId).first();
  if (!link || binding.instanceId !== instanceId || binding.instanceKeyHash !== auth.keyHash
    || String(binding.ownerTg || '') !== String(link.owner_tg || '')
    || (link.tg_id && row.tg_id && String(link.tg_id) !== String(row.tg_id))) return json(403, { ok: false, status: 'forbidden', error: 'Login poll boshqa desktop instance’ga tegishli' });
  if (row.status === 'wait') return json(200, { ok: true, status: 'wait' });
  if (!row.session) return json(410, { ok: false, status: 'used' });
  // Ikki parallel poll bir sessiyani ikki marta ololmasin: atomar da'vo va binding check.
  const claimed = await db.prepare('UPDATE logins SET session = NULL, status = ? WHERE nonce_hash = ? AND status <> ? AND session IS NOT NULL AND binding = ?')
    .bind('used', row.nonce_hash, 'used', row.binding).run();
  if (Number(claimed && claimed.meta && claimed.meta.changes != null ? claimed.meta.changes : 1) !== 1) {
    return json(409, { ok: false, status: 'used', error: 'Bu kalit allaqachon ishlatilgan' });
  }
  const a = await getAccount(db, row.tg_id);
  return json(200, { ok: true, status: 'ok', isNew: row.status === 'new', session: row.session, account: publicAccount(a) });
}

/** Telefon (Android) ilovasini ulash kodi: 10 belgi, 10 daqiqa, bir marta. Jadval o'zgarmaydi: `logins` (bot_id='pair'). */
const pairCode = () => { const b = crypto.getRandomValues(new Uint8Array(10)); return [...b].map((x) => PAIR_ALPHABET[x % PAIR_ALPHABET.length]).join(''); };
const normPair = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function pairCreate(db, s, now) {
  if (await limited(db, 'paircreate:' + s.tgId, 10, 3600000, now)) return json(429, { ok: false, error: 'juda ko\'p kod so\'raldi, keyinroq urinib ko\'ring' });
  const code = pairCode();
  await db.prepare('DELETE FROM logins WHERE expires_at < ?').bind(now).run();
  await db.prepare('INSERT INTO logins (nonce_hash, bot_id, status, tg_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256('pair:' + code), 'pair', 'pair', s.tgId, now, now + PAIR_TTL).run();
  return json(200, { ok: true, code: `${code.slice(0, 5)}-${code.slice(5)}`, expiresAt: now + PAIR_TTL });
}

async function pairRedeem(req, env, now) {
  const db = env.DB;
  if (await limited(db, 'pairredeem:' + ipOf(req), 20, 3600000, now)) return json(429, { ok: false, error: 'juda ko\'p urinish, keyinroq' });
  let b; try { b = await readBody(req, 2048); } catch { return json(400, { ok: false, error: 'json emas' }); }
  const code = normPair(b.code);
  if (code.length !== 10) return json(400, { ok: false, error: 'Kod 10 ta belgidan iborat (masalan ABCDE-FGHJK)' });
  const row = await db.prepare('SELECT * FROM logins WHERE nonce_hash = ?').bind(await sha256('pair:' + code)).first();
  if (!row || row.bot_id !== 'pair' || row.expires_at < now) return json(410, { ok: false, error: 'Kod eskirgan yoki noto\'g\'ri. Telegramdagi boshqaruvdan yangi kod oling.' });
  // atomar da'vo: kod faqat bir marta ishlaydi
  const claimed = await db.prepare('UPDATE logins SET status = ? WHERE nonce_hash = ? AND status = ?').bind('used', row.nonce_hash, 'pair').run();
  if (Number(claimed && claimed.meta && claimed.meta.changes != null ? claimed.meta.changes : 1) !== 1) return json(409, { ok: false, error: 'Bu kod allaqachon ishlatilgan' });
  const acc = await getAccount(db, row.tg_id);
  if (!acc) return json(404, { ok: false, error: 'Hisob topilmadi' });
  const session = await newSession(db, row.tg_id, 'mobile', now);
  const links = await db.prepare('SELECT * FROM links WHERE tg_id = ? ORDER BY state_at DESC').bind(String(row.tg_id)).all();
  return json(200, { ok: true, session, account: publicAccount(acc), instances: (links.results || []).map((l) => linkView(l, now)) });
}

// ---------------------------------------------------------------- telefon: umumiy kirish boti orqali avtomatik ulanish
// Ilova «Telegram orqali kirish»ni bosadi -> Telegramda kirish boti ochiladi (t.me/<bot>?start=m_<nonce>) -> foydalanuvchi
// «Ha, bu menman» deydi -> bot foydalanuvchi ID'sini Telegram'ning o'zidan oladi (soxtalashtirib bo'lmaydi) -> ilova
// poll orqali sessiyani oladi. Kompyuter o'chiq bo'lsa ham ishlaydi: hammasi bulutda. Bot tokeni faqat Worker maxfiy kaliti.
const tgBase = (env) => String(env.TG_API_BASE || 'https://api.telegram.org').replace(/\/+$/, '');
async function tgCall(env, method, body) {
  try {
    const r = await fetch(`${tgBase(env)}/bot${env.LOGIN_BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    return await r.json();
  } catch { return null; }
}
const hookSecret = async (env) => (await sha256('mk-login-hook:' + String(env.LOGIN_BOT_TOKEN))).slice(0, 48);
let botNameCache = { token: '', name: '' };
async function loginBotName(env) {
  if (!env.LOGIN_BOT_TOKEN) return '';
  const fixed = String(env.LOGIN_BOT_USERNAME || '').replace(/^@/, '');
  if (/^[A-Za-z0-9_]{4,40}$/.test(fixed)) return fixed;
  if (botNameCache.token === env.LOGIN_BOT_TOKEN && botNameCache.name) return botNameCache.name;
  const me = await tgCall(env, 'getMe');
  const name = me && me.ok && me.result && /^[A-Za-z0-9_]{4,40}$/.test(String(me.result.username || '')) ? me.result.username : '';
  if (name) botNameCache = { token: env.LOGIN_BOT_TOKEN, name };
  return name;
}
const mobileKey = (nonce) => sha256('mobile:' + nonce);
const checkCode = async (nonce) => (await sha256('check:' + nonce)).slice(0, 4).toUpperCase();

async function mobileConfig(env) {
  return json(200, { ok: true, bot: (await loginBotName(env)) || null });
}

async function mobileStart(req, env, now) {
  const db = env.DB;
  await ensureLoginBinding(db);
  if (await limited(db, 'mstart:' + ipOf(req), 30, 3600000, now)) return json(429, { ok: false, error: 'juda ko\'p urinish, keyinroq' });
  let b; try { b = await readBody(req, 4096); } catch { return json(400, { ok: false, error: 'json emas' }); }
  const deviceId = str(b.deviceId, 80).trim();
  const deviceKey = String(b.deviceKey || '');
  if (deviceId.length < 8 || deviceKey.length < 16 || deviceKey.length > 256) return json(400, { ok: false, error: 'deviceId va deviceKey kerak' });
  const bot = await loginBotName(env);
  if (!bot) return json(503, { ok: false, error: 'Kirish boti hali sozlanmagan. Kod bilan ulaning.' });
  const binding = { deviceId, deviceKeyHash: await sha256('mobile-device:' + deviceKey) };
  const existing = await sessionOf(req, db, now);
  if (existing) { binding.ownerTg = existing.tgId; binding.authenticated = true; }
  const nonce = randomToken(24);
  await db.prepare('DELETE FROM logins WHERE expires_at < ?').bind(now).run();
  await db.prepare('INSERT INTO logins (nonce_hash, bot_id, status, binding, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').bind(await mobileKey(nonce), 'mobile', 'wait', JSON.stringify(binding), now, now + LOGIN_TTL).run();
  return json(200, { ok: true, nonce, bot, check: await checkCode(nonce), url: `https://t.me/${bot}?start=m_${nonce}`, tgUrl: `tg://resolve?domain=${bot}&start=m_${nonce}`, expiresAt: now + LOGIN_TTL });
}

async function mobilePoll(req, env, url, now) {
  const db = env.DB;
  await ensureLoginBinding(db);
  if (await limited(db, 'mpoll:' + ipOf(req), 240, 60000, now)) return json(429, { ok: false, status: 'slow', error: 'juda tez, biroz kuting' });
  const row = await db.prepare('SELECT * FROM logins WHERE nonce_hash = ?').bind(await mobileKey(String(url.searchParams.get('nonce') || ''))).first();
  if (!row || row.bot_id !== 'mobile' || row.expires_at < now) return json(410, { ok: false, status: 'expired' });
  const binding = parse(row.binding, {});
  const deviceId = String(url.searchParams.get('deviceId') || '');
  const deviceKey = String(req.headers.get('x-device-key') || '');
  if (!binding.deviceId || !binding.deviceKeyHash || binding.deviceId !== deviceId || deviceKey.length < 16
    || binding.deviceKeyHash !== await sha256('mobile-device:' + deviceKey)) return json(403, { ok: false, status: 'forbidden', error: 'Mobile device proof’i mos emas' });
  if (!binding.authenticated) {
    const proof = String(url.searchParams.get('proof') || req.headers.get('x-mobile-proof') || '');
    if (!binding.pollHash || !proof || binding.pollHash !== await sha256('mobile-poll:' + proof)) return json(403, { ok: false, status: 'forbidden', error: 'Telegram’dagi private poll proof’i kerak' });
  }
  if (binding.ownerTg && row.tg_id && String(binding.ownerTg) !== String(row.tg_id)) return json(403, { ok: false, status: 'forbidden', error: 'Mobile account mos emas' });
  if (row.status === 'wait' || row.status === 'busy') return json(200, { ok: true, status: 'wait' });
  if (row.status === 'denied') return json(403, { ok: false, status: 'denied', error: 'Kirish rad etildi' });
  if (!row.session) return json(410, { ok: false, status: 'used' });
  const claimed = await db.prepare('UPDATE logins SET session = NULL, status = ? WHERE nonce_hash = ? AND status <> ? AND session IS NOT NULL AND binding = ?').bind('used', row.nonce_hash, 'used', row.binding).run();
  if (Number(claimed && claimed.meta && claimed.meta.changes != null ? claimed.meta.changes : 1) !== 1) return json(409, { ok: false, status: 'used', error: 'Bu kalit allaqachon ishlatilgan' });
  const acc = await getAccount(db, row.tg_id);
  const links = await db.prepare('SELECT * FROM links WHERE tg_id = ? ORDER BY state_at DESC').bind(String(row.tg_id)).all();
  return json(200, { ok: true, status: 'ok', isNew: row.status === 'new', session: row.session, account: publicAccount(acc), instances: (links.results || []).map((l) => linkView(l, now)) });
}

const backBtn = (url) => ({ inline_keyboard: [[{ text: '📱 Ilovaga qaytish', url: `${new URL(url).origin}/open` }]] });

async function mobileHook(req, env, now) {
  if (!env.LOGIN_BOT_TOKEN) return json(404, { ok: false });
  if (!safeEq(req.headers.get('x-telegram-bot-api-secret-token') || '', await hookSecret(env))) return json(403, { ok: false });
  let u; try { u = await readBody(req, 65536); } catch { return json(200, { ok: true }); }
  const db = env.DB;
  const say = (chat, text, extra = {}) => tgCall(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });

  const m = u.message;
  if (m && m.chat && m.chat.type === 'private' && m.from && /^\d{1,15}$/.test(String(m.from.id))) {
    if (await limited(db, 'mhook:' + m.from.id, 30, 3600000, now)) return json(200, { ok: true });
    const mt = /^\/start(?:@\w+)?\s+m_([A-Za-z0-9_-]{20,40})\s*$/.exec(String(m.text || ''));
    if (!mt) {
      await say(m.chat.id, 'Salom! Men <b>Makhsudov AI Agent</b> ilovasiga kirish botiman.\nTelefondagi ilovada «Telegram orqali kirish» tugmasini bossangiz, shu yerga avtomatik kelasiz.');
      return json(200, { ok: true });
    }
    const nonce = mt[1];
    const row = await db.prepare('SELECT * FROM logins WHERE nonce_hash = ?').bind(await mobileKey(nonce)).first();
    if (!row || row.bot_id !== 'mobile' || row.expires_at < now) { await say(m.chat.id, '⌛ Kirish kaliti eskirgan. Ilovada «Telegram orqali kirish»ni qayta bosing.'); return json(200, { ok: true }); }
    if (row.status !== 'wait') { await say(m.chat.id, 'Bu kirish so\'rovi allaqachon ishlatilgan. Ilovada qayta boshlang.'); return json(200, { ok: true }); }
    const binding = parse(row.binding, {});
    if (!binding.deviceId || !binding.deviceKeyHash) { await say(m.chat.id, '⌛ Mobile device proof’i yo‘q. Ilovada qayta boshlang.'); return json(200, { ok: true }); }
    if ((binding.ownerTg && String(binding.ownerTg) !== String(m.from.id)) || (binding.chatId && String(binding.chatId) !== String(m.chat.id))) {
      await say(m.chat.id, '⛔ Bu pairing so‘rovi boshqa Telegram foydalanuvchisi yoki chat’ga tegishli.'); return json(200, { ok: true });
    }
    binding.ownerTg = String(m.from.id);
    binding.chatId = String(m.chat.id);
    await db.prepare('UPDATE logins SET binding = ? WHERE nonce_hash = ? AND status = ?').bind(JSON.stringify(binding), row.nonce_hash, 'wait').run();
    await say(m.chat.id, `📱 Telefondagi <b>Makhsudov AI Agent</b> ilovasi hisobingizga kirmoqchi.\n\nIlovada ko'rinayotgan kod: <b>${await checkCode(nonce)}</b>\n\nKod bir xil bo'lsa va ilovani o'zingiz ochgan bo'lsangiz, tasdiqlang. Boshqa birov yuborgan havola bo'lsa, <b>rad eting</b>.`, {
      reply_markup: { inline_keyboard: [[{ text: '✅ Ha, bu menman', callback_data: 'mc:' + nonce }, { text: '✖️ Rad etish', callback_data: 'mx:' + nonce }]] },
    });
    return json(200, { ok: true });
  }

  const cb = u.callback_query;
  if (cb && cb.from && /^\d{1,15}$/.test(String(cb.from.id)) && /^m[cx]:[A-Za-z0-9_-]{20,40}$/.test(String(cb.data || ''))) {
    const chat = cb.message && cb.message.chat && cb.message.chat.id;
    const msgId = cb.message && cb.message.message_id;
    const answer = (text) => tgCall(env, 'answerCallbackQuery', { callback_query_id: cb.id, text });
    const edit = (text, extra = {}) => (chat && msgId ? tgCall(env, 'editMessageText', { chat_id: chat, message_id: msgId, text, parse_mode: 'HTML', ...extra }) : null);
    if (await limited(db, 'mhook:' + cb.from.id, 30, 3600000, now)) { await answer('Juda ko\'p urinish'); return json(200, { ok: true }); }
    const accept = cb.data.startsWith('mc:');
    const nonce = cb.data.slice(3);
    const row = await db.prepare('SELECT * FROM logins WHERE nonce_hash = ?').bind(await mobileKey(nonce)).first();
    if (!row || row.bot_id !== 'mobile' || row.expires_at < now) { await answer('Kalit eskirgan'); await edit('⌛ Kirish kaliti eskirgan. Ilovada qayta boshlang.'); return json(200, { ok: true }); }
    // atomar da'vo: so'rov faqat bir marta tasdiqlanadi
    const binding = parse(row.binding, {});
    if (!binding.deviceId || !binding.deviceKeyHash || !binding.ownerTg || !binding.chatId
      || String(binding.ownerTg) !== String(cb.from.id) || String(binding.chatId) !== String(chat)) {
      await answer('Bu so‘rov boshqa foydalanuvchi yoki chat’ga tegishli'); return json(200, { ok: true });
    }
    const claimed = await db.prepare('UPDATE logins SET status = ? WHERE nonce_hash = ? AND status = ?').bind(accept ? 'busy' : 'denied', row.nonce_hash, 'wait').run();
    if (Number(claimed && claimed.meta && claimed.meta.changes != null ? claimed.meta.changes : 1) !== 1) { await answer('Allaqachon bajarilgan'); return json(200, { ok: true }); }
    if (!accept) { await answer('Rad etildi'); await edit('✖️ Kirish rad etildi.'); return json(200, { ok: true }); }
    if (!binding.authenticated) {
      const pollSecret = randomToken(32);
      binding.pollHash = await sha256('mobile-poll:' + pollSecret);
      await db.prepare('UPDATE logins SET binding = ? WHERE nonce_hash = ?').bind(JSON.stringify(binding), row.nonce_hash).run();
      const proofUrl = `${new URL(req.url).origin}/open?nonce=${encodeURIComponent(nonce)}&proof=${encodeURIComponent(pollSecret)}`;
      await say(chat, `🔑 Telefonni ulash proof’i: <code>${pollSecret}</code>\n\nFaqat sizing Telegram chat’ingizda ko'rinadi. Ilovada shu proof’ni kiriting yoki pastdagi tugmani bosing.`, {
        reply_markup: { inline_keyboard: [[{ text: '🔑 Ilovaga ulash', url: proofUrl }]] },
      });
    }
    const user = { id: String(cb.from.id), first_name: str(cb.from.first_name, 64), last_name: str(cb.from.last_name, 64), username: str(cb.from.username, 64) };
    const { account, isNew } = await upsertAccount(db, user, now);
    // Bu odam egasi bo'lgan kompyuterlar hisobga ulanadi (Mini App'dagi kabi, lekin menyu tugmasisiz)
    await db.prepare('UPDATE links SET tg_id = ?, linked_at = ? WHERE owner_tg = ? AND (tg_id IS NULL OR tg_id <> ?)').bind(user.id, now, user.id, user.id).run();
    const session = await newSession(db, user.id, 'mobile', now);
    await db.prepare('UPDATE logins SET status = ?, tg_id = ?, session = ? WHERE nonce_hash = ?').bind(isNew ? 'new' : 'ok', user.id, session, row.nonce_hash).run();
    await answer('Ulandi ✅');
    await edit(`✅ <b>${str(account.first_name || user.first_name || 'Hisob', 40).replace(/[<>&]/g, '')}</b>, telefon ulandi.\nIlovaga qayting, u o'zi ochiladi.`, { reply_markup: backBtn(req.url) });
    return json(200, { ok: true });
  }
  return json(200, { ok: true });
}

/** Admin (ADMIN_TOKEN) bir marta chaqiradi: Telegram webhook'ni shu serverga yo'naltiradi. */
async function mobileSetup(req, env) {
  const t = String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!env.ADMIN_TOKEN || !safeEq(t, env.ADMIN_TOKEN)) return json(401, { ok: false, error: 'admin kaliti kerak' });
  if (!env.LOGIN_BOT_TOKEN) return json(409, { ok: false, error: 'LOGIN_BOT_TOKEN sozlanmagan: npx wrangler secret put LOGIN_BOT_TOKEN' });
  const hook = `${new URL(req.url).origin}/api/tg/hook`;
  const r = await tgCall(env, 'setWebhook', { url: hook, secret_token: await hookSecret(env), allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  const bot = await loginBotName(env);
  return json(r && r.ok ? 200 : 502, { ok: !!(r && r.ok), bot: bot || null, webhook: hook, telegram: r && r.description ? r.description : undefined });
}

/** Ilovaga qaytish sahifasi: botdagi tugma shu yerga olib keladi, u ilovani ochadi. */
function openPage(rawUrl = '') {
  let target = 'makhsudov://pair';
  try {
    const u = new URL(rawUrl);
    if (u.searchParams.get('nonce') && u.searchParams.get('proof')) target += `?nonce=${encodeURIComponent(u.searchParams.get('nonce'))}&proof=${encodeURIComponent(u.searchParams.get('proof'))}`;
  } catch { /* proof’siz oddiy ochilish */ }
  const attr = target.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const intent = `intent://pair${target.includes('?') ? target.slice(target.indexOf('?')) : ''}#Intent;scheme=makhsudov;package=uz.makhsudov.agents.mobile;end`;
  const intentAttr = intent.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = '<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + `<meta http-equiv="refresh" content="0;url=${attr}"><title>Makhsudov AI Agent</title></head>`
    + '<body><h2>Makhsudov AI Agent</h2><p>Ilova ochilmasa, tugmani bosing:</p>'
    + `<p><a href="${intentAttr}"><b>Ilovani ochish</b></a></p></body></html>`;
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; base-uri 'none'; form-action 'none'", ...SEC } });
}

async function appAuth(req, env, now) {
  const db = env.DB;
  if (await limited(db, 'appauth:' + ipOf(req), 120, 3600000, now)) return json(429, { ok: false, error: 'juda ko\'p urinish' });
  let b; try { b = await readBody(req, 16384); } catch { return json(400, { ok: false, error: 'json emas' }); }
  const id = String(b.i || '').toLowerCase();
  if (!UUID.test(id)) return json(400, { ok: false, error: 'Mini App\'ni botingizdagi menyu tugmasidan oching' });
  const link = await db.prepare('SELECT * FROM links WHERE instance_id = ?').bind(id).first();
  if (!link || !link.bot_id) return json(404, { ok: false, error: 'Kompyuterdagi agent hali ulanmagan. Dasturni ishga tushiring va bir daqiqadan keyin qayta oching.' });
  const v = await verifyInitData(b.initData, link.bot_id, env, { now });
  if (!v.ok) return json(403, { ok: false, error: 'Telegram tasdig\'i o\'tmadi: ' + v.reason });
  if (String(link.owner_tg || '') !== v.user.id) return json(403, { ok: false, error: 'Bu agent boshqa foydalanuvchiga tegishli' });
  const { account, isNew } = await upsertAccount(db, v.user, now);
  if (link.tg_id !== v.user.id) await db.prepare('UPDATE links SET tg_id = ?, linked_at = ? WHERE instance_id = ?').bind(v.user.id, now, id).run();
  return json(200, { ok: true, session: await newSession(db, v.user.id, 'mini', now), isNew, account: publicAccount(account) });
}

async function instanceSync(req, env, now) {
  const db = env.DB;
  let b; try { b = await readBody(req); } catch { return json(400, { ok: false, error: 'katta yoki json emas' }); }
  const id = String(b.instanceId || '').toLowerCase();
  const auth = await instanceAuth(req, db, id);
  if (!auth.ok) return json(auth.status, { ok: false, error: 'o\'rnatma kaliti' });
  if (softLimited('sync:' + id, 40, 60000, now)) return json(429, { ok: false, error: 'juda tez', poll: 10 });
  if (!auth.exists) {
    if (await limited(db, 'reg:' + ipOf(req), 20, 3600000, now)) return json(429, { ok: false, error: 'juda ko\'p yangi o\'rnatma' });
    await db.prepare('INSERT INTO instances (id, key_hash, first_seen, last_seen, product) VALUES (?, ?, ?, ?, ?)').bind(id, auth.keyHash, now, now, str(b.product, 60)).run();
  }

  const botId = /^\d{3,15}$/.test(String(b.botId || '')) ? String(b.botId) : null;
  const ownerTg = /^\d{1,15}$/.test(String(b.ownerTg || '')) ? String(b.ownerTg) : null;
  const stateJs = b.state && typeof b.state === 'object' ? JSON.stringify(b.state) : null;
  const state = stateJs && stateJs.length <= MAX_STATE ? stateJs : null;
  let link = await db.prepare('SELECT * FROM links WHERE instance_id = ?').bind(id).first();
  if (!link) {
    await db.prepare('INSERT INTO links (instance_id, bot_id, owner_tg, tg_id, state, state_at, seen_at, watch_until, linked_at) VALUES (?, ?, ?, NULL, ?, ?, ?, 0, NULL)')
      .bind(id, botId, ownerTg, state, state ? now : 0, b.bye ? 0 : now).run();
    link = { instance_id: id, bot_id: botId, owner_tg: ownerTg, tg_id: null, watch_until: 0, ws: 0 };
  } else {
    // bot yoki egasi o'zgarsa, eski hisob bilan bog'lanish uziladi (yangi egasi qayta kiradi)
    const changed = (botId && botId !== link.bot_id) || (ownerTg && ownerTg !== link.owner_tg);
    if (changed) {
      await db.prepare('UPDATE links SET bot_id = COALESCE(?, bot_id), owner_tg = COALESCE(?, owner_tg), tg_id = NULL, linked_at = NULL WHERE instance_id = ?').bind(botId, ownerTg, id).run();
      link = { ...link, bot_id: botId || link.bot_id, owner_tg: ownerTg || link.owner_tg, tg_id: null };
    }
    if (state) await db.prepare('UPDATE links SET state = ?, state_at = ?, seen_at = ? WHERE instance_id = ?').bind(state, now, b.bye ? 0 : now, id).run();
    else if (b.bye || now - num(link.seen_at) > SEEN_EVERY) await db.prepare('UPDATE links SET seen_at = ? WHERE instance_id = ?').bind(b.bye ? 0 : now, id).run();
  }
  // dasturda Telegram orqali kirilgan sessiya bilan bog'lash (kompyuter -> hisob)
  if (b.session && (!link.tg_id || b.relink)) {
    const s = await sessionOf(new Request('https://x', { headers: { authorization: 'Bearer ' + String(b.session) } }), db, now);
    if (s && (!link.owner_tg || link.owner_tg === s.tgId)) {
      if (link.tg_id !== s.tgId) await db.prepare('UPDATE links SET tg_id = ?, linked_at = ? WHERE instance_id = ?').bind(s.tgId, now, id).run();
      link.tg_id = s.tgId;
    }
  }

  // bajarilgan buyruqlar natijasi
  for (const r of (Array.isArray(b.results) ? b.results : []).slice(0, 50)) {
    await db.prepare('UPDATE commands SET status = ?, result = ?, done_at = ? WHERE id = ? AND instance_id = ?')
      .bind(r.ok === false ? 'error' : 'done', str(typeof r.result === 'string' ? r.result : JSON.stringify(r.result ?? ''), 4000), now, num(r.id), id).run();
  }

  const watched = num(link.watch_until) > now;
  const out = { ok: true, linked: !!link.tg_id, watched, commands: [], poll: env.HUB ? 600 : (link.tg_id ? 60 : 900) };
  const wsTicketValue = env.HUB ? await wsTicket(env, id, now) : null;
  if (wsTicketValue) out.ws = { url: '/api/instance/ws?i=' + id + '&t=' + encodeURIComponent(wsTicketValue) };
  if (link.tg_id) {
    if (watched) out.poll = 20;
    let a = await getAccount(db, link.tg_id);
    if (a) {
      // xotira: kompyuterdagi o'zgarishlar bilan birlashtiriladi (faqat o'zgarganda yoziladi)
      if (Array.isArray(b.memory) && b.memory.length) {
        const merged = mergeFacts(parse(a.memory, []), b.memory.slice(0, 800), now);
        const js = JSON.stringify(merged);
        if (js !== a.memory) { await db.prepare('UPDATE accounts SET memory = ?, memory_at = ? WHERE tg_id = ?').bind(js, now, a.tg_id).run(); a = { ...a, memory: js, memory_at: now }; }
      }
      // profil: qaysi biri yangi bo'lsa o'sha qoladi
      if (b.profile && num(b.profileAt) > num(a.profile_at)) {
        const p = JSON.stringify({ ...parse(a.profile, {}), ...cleanProfile(b.profile) });
        await db.prepare('UPDATE accounts SET profile = ?, profile_at = ? WHERE tg_id = ?').bind(p, num(b.profileAt), a.tg_id).run();
        a = { ...a, profile: p, profile_at: num(b.profileAt) };
      }
      out.account = { tgId: a.tg_id, firstName: a.first_name || '', lastName: a.last_name || '', username: a.username || '', profileAt: num(a.profile_at), memoryAt: num(a.memory_at) };
      if (num(a.profile_at) > num(b.knownProfileAt)) out.account.profile = parse(a.profile, {});
      if (num(a.memory_at) > num(b.knownMemoryAt)) out.account.memory = parse(a.memory, []);
    }
    const rows = await db.prepare('SELECT id, kind, payload, created_at FROM commands WHERE instance_id = ? AND status = ? ORDER BY id LIMIT 20').bind(id, 'new').all();
    for (const c of rows.results || []) {
      await db.prepare('UPDATE commands SET status = ? WHERE id = ?').bind('sent', c.id).run();
      out.commands.push({ id: c.id, kind: c.kind, payload: parse(c.payload, {}), createdAt: c.created_at });
    }
  }
  if (Math.random() < 0.02) await db.prepare('DELETE FROM commands WHERE instance_id = ? AND created_at < ?').bind(id, now - 7 * 86400000).run();
  return json(200, out);
}

async function instanceWs(req, env, url, now) {
  if (!env.HUB) return json(501, { ok: false, error: 'WebSocket yoqilmagan' });
  const id = String(url.searchParams.get('i') || '').toLowerCase();
  if (!UUID.test(id) || !(await ticketOk(env, id, url.searchParams.get('t'), now))) return json(403, { ok: false, error: 'chipta yaroqsiz' });
  if (req.headers.get('upgrade') !== 'websocket') return json(426, { ok: false, error: 'websocket kerak' });
  return env.HUB.get(env.HUB.idFromName(id)).fetch(new Request('https://hub/connect?i=' + id, req));
}

async function sessionApi(req, env, url, now) {
  const db = env.DB;
  const p = url.pathname;
  const s = await sessionOf(req, db, now);
  if (!s) return json(401, { ok: false, error: 'Kirish kerak' });
  if (softLimited('api:' + s.tgId, 240, 60000, now)) return json(429, { ok: false, error: 'juda tez' });
  const acc = await getAccount(db, s.tgId);
  if (!acc) return json(401, { ok: false, error: 'Hisob topilmadi' });
  const myLink = async (i) => {
    const id = String(i || '').toLowerCase();
    if (!UUID.test(id)) return null;
    const l = await db.prepare('SELECT * FROM links WHERE instance_id = ?').bind(id).first();
    return l && l.tg_id === s.tgId ? l : null;
  };

  if (req.method === 'GET' && p === '/api/me') {
    const links = await db.prepare('SELECT * FROM links WHERE tg_id = ? ORDER BY state_at DESC').bind(s.tgId).all();
    return json(200, { ok: true, account: publicAccount(acc), instances: (links.results || []).map((l) => linkView(l, now)) });
  }
  if (req.method === 'GET' && p === '/api/state') {
    const l = await myLink(url.searchParams.get('i'));
    if (!l) return json(404, { ok: false, error: 'Kompyuter topilmadi' });
    // kuzatuv: Mini App ochiq ekan, agent holatini tez-tez yuboradi (yozish 45 soniyada bir)
    if (num(l.watch_until) - now < WATCH_MS / 2) {
      await db.prepare('UPDATE links SET watch_until = ? WHERE instance_id = ?').bind(now + WATCH_MS, l.instance_id).run();
      if (num(l.watch_until) < now) await wake(env, l.instance_id, 'watch');
    }
    const cmds = await db.prepare('SELECT id, kind, payload, status, result, created_at, done_at FROM commands WHERE instance_id = ? ORDER BY id DESC LIMIT 15').bind(l.instance_id).all();
    return json(200, {
      ok: true, ...linkView(l, now), state: parse(l.state, null),
      commands: (cmds.results || []).map((c) => ({ id: c.id, kind: c.kind, payload: parse(c.payload, {}), status: c.status, result: c.result, createdAt: c.created_at, doneAt: c.done_at })),
    });
  }
  if (req.method !== 'POST') return json(404, { ok: false, error: 'topilmadi' });
  let b; try { b = await readBody(req, 32768); } catch { return json(400, { ok: false, error: 'json emas' }); }

  if (p === '/api/pair/create') return pairCreate(db, s, now);
  if (p === '/api/logout') { await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(s.tokenHash).run(); return json(200, { ok: true }); }
  if (p === '/api/command') {
    const l = await myLink(b.i);
    if (!l) return json(404, { ok: false, error: 'Kompyuter topilmadi' });
    const kind = String(b.kind || '');
    if (!COMMAND_KINDS.has(kind)) return json(400, { ok: false, error: 'noma\'lum buyruq' });
    const payload = JSON.stringify(b.payload && typeof b.payload === 'object' ? b.payload : {});
    if (payload.length > 12000) return json(413, { ok: false, error: 'matn juda uzun' });
    if (await limited(db, 'cmd:' + s.tgId, 30, 60000, now)) return json(429, { ok: false, error: 'juda ko\'p buyruq, bir daqiqa kuting' });
    const r = await db.prepare('INSERT INTO commands (instance_id, tg_id, kind, payload, status, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(l.instance_id, s.tgId, kind, payload, 'new', now).run();
    await db.prepare('UPDATE links SET watch_until = ? WHERE instance_id = ?').bind(now + WATCH_MS, l.instance_id).run();
    const sockets = await wake(env, l.instance_id, 'cmd');
    return json(200, { ok: true, id: r.meta && r.meta.last_row_id, delivered: sockets > 0, online: sockets > 0 || isOnline(l, now) });
  }
  if (p === '/api/profile') {
    const merged = { ...parse(acc.profile, {}), ...cleanProfile(b.profile) };
    await db.prepare('UPDATE accounts SET profile = ?, profile_at = ?, first_name = COALESCE(?, first_name), last_name = COALESCE(?, last_name) WHERE tg_id = ?')
      .bind(JSON.stringify(merged), now, merged.first_name || null, merged.last_name != null ? merged.last_name : null, s.tgId).run();
    await wakeAll(env, s.tgId, 'profile');
    return json(200, { ok: true, account: publicAccount(await getAccount(db, s.tgId)) });
  }
  if (p === '/api/memory') {
    const list = parse(acc.memory, []);
    const op = String(b.op || '');
    let change;
    if (op === 'add') {
      const text = str(b.text, FACT_LEN).replace(/\s+/g, ' ').trim();
      if (text.length < 2) return json(400, { ok: false, error: 'matn bo\'sh' });
      if (list.some((f) => !f.deleted && f.text.toLowerCase() === text.toLowerCase())) return json(200, { ok: true, duplicate: true, memory: list.filter((f) => !f.deleted) });
      change = { id: 'm' + now.toString(36) + randomToken(4).replace(/[^\w]/g, ''), text, kind: b.kind === 'rule' ? 'rule' : 'fact', source: 'app', created: now, updated: now };
    } else if (op === 'update' || op === 'delete') {
      const old = list.find((f) => f.id === String(b.id || ''));
      if (!old) return json(404, { ok: false, error: 'topilmadi' });
      change = op === 'delete' ? { ...old, deleted: true, updated: now } : { ...old, text: str(b.text, FACT_LEN).trim() || old.text, kind: b.kind === 'rule' ? 'rule' : (b.kind === 'fact' ? 'fact' : old.kind), updated: now };
    } else return json(400, { ok: false, error: 'op' });
    const merged = mergeFacts(list, [change], now);
    await db.prepare('UPDATE accounts SET memory = ?, memory_at = ? WHERE tg_id = ?').bind(JSON.stringify(merged), now, s.tgId).run();
    await wakeAll(env, s.tgId, 'memory');
    return json(200, { ok: true, memory: merged.filter((f) => !f.deleted) });
  }
  return json(404, { ok: false, error: 'topilmadi' });
}

/** Hisob va Mini App yo'llari. Tegishli bo'lmasa null. */
export async function accountsRoute(req, env, url, now) {
  const p = url.pathname;
  if (req.method === 'GET' && (p === '/app' || p === '/app/')) return asset(ASSETS['app.html'], 'text/html; charset=utf-8');
  if (req.method === 'GET' && p === '/app/app.js') return asset(ASSETS['app.js'], 'text/javascript; charset=utf-8');
  if (req.method === 'GET' && p === '/app/app.css') return asset(ASSETS['app.css'], 'text/css; charset=utf-8');
  if (p === '/api/login/start') return req.method === 'POST' ? loginStart(req, env, now) : json(405, { ok: false });
  if (p === '/api/login/confirm') return req.method === 'POST' ? loginConfirm(req, env, now) : json(405, { ok: false });
  if (p === '/api/login/poll') return req.method === 'GET' ? loginPoll(req, env, url, now) : json(405, { ok: false });
  if (p === '/api/pair/redeem') return req.method === 'POST' ? pairRedeem(req, env, now) : json(405, { ok: false });
  if (p === '/api/mobile/config') return req.method === 'GET' ? mobileConfig(env) : json(405, { ok: false });
  if (p === '/api/mobile/start') return req.method === 'POST' ? mobileStart(req, env, now) : json(405, { ok: false });
  if (p === '/api/mobile/poll') return req.method === 'GET' ? mobilePoll(req, env, url, now) : json(405, { ok: false });
  if (p === '/api/mobile/setup') return req.method === 'POST' ? mobileSetup(req, env) : json(405, { ok: false });
  if (p === '/api/tg/hook') return req.method === 'POST' ? mobileHook(req, env, now) : json(405, { ok: false });
  if (p === '/open') return req.method === 'GET' ? openPage(req.url) : json(405, { ok: false });
  if (p === '/api/app/auth') return req.method === 'POST' ? appAuth(req, env, now) : json(405, { ok: false });
  if (p === '/api/live/request') return liveRequest(req, env, now);
  if (p === '/api/live/poll') return livePoll(req, env, url, now);
  if (p === '/api/live/consume') return liveConsume(req, env, now);
  if (p === '/api/live/result') return liveResult(req, env, now);
  if (p === '/api/instance/sync') return req.method === 'POST' ? instanceSync(req, env, now) : json(405, { ok: false });
  if (p === '/api/instance/ws') return req.method === 'GET' ? instanceWs(req, env, url, now) : json(405, { ok: false });
  if (['/api/me', '/api/state', '/api/logout', '/api/command', '/api/profile', '/api/memory', '/api/pair/create'].includes(p)) return sessionApi(req, env, url, now);
  return null;
}
