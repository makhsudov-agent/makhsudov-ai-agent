'use strict';
/**
 * Telegram Mini App: dashboard Telegram ichida, to'liq ekranda.
 *
 * Mini App faqat https manzilda ochiladi (Telegram talabi): MINIAPP_URL (server yoki o'z domeningiz) yoki
 * TUNNEL=cloudflared (lib/tunnel.js kompyuterdagi panelni vaqtinchalik https manzilga chiqaradi).
 *
 * Xavfsizlik:
 *  - /app sahifasining o'zida ma'lumot yo'q (statik fayllar).
 *  - Ma'lumot va amallar faqat sessiya tokeni bilan. Token faqat Telegram imzolagan initData tekshirilgandan
 *    keyin beriladi: HMAC-SHA256 (kalit = HMAC("WebAppData", bot_token)), auth_date 24 soatdan eski emas,
 *    foydalanuvchi = OWNER_ID. Begona odam havolani topsa ham hech narsa ko'rmaydi.
 *  - Token Authorization sarlavhasida yuboriladi (cookie emas): boshqa saytlar uni o'zi yubora olmaydi (CSRF yo'q).
 *  - Amallar ro'yxati qisqa: vazifa, to'xtatish, yangi suhbat, qo'ng'iroq, rejim.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'miniapp');
const FILES = { '/app': 'index.html', '/app/': 'index.html', '/app/app.js': 'app.js', '/app/app.css': 'app.css' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const SESSION_MS = 12 * 3600 * 1000;
const MAX_BODY = 64 * 1024;

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), 'hex'); const y = Buffer.from(String(b), 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

/**
 * Telegram WebApp initData tekshiruvi (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).
 * { ok, user, reason }.
 */
function verifyInitData(initData, botToken, { maxAgeSec = 86400, now = Date.now() } = {}) {
  if (!initData || !botToken) return { ok: false, reason: 'initData yoki token yo\'q' };
  let params;
  try { params = new URLSearchParams(String(initData)); } catch { return { ok: false, reason: 'initData buzilgan' }; }
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return { ok: false, reason: 'imzo yo\'q' };
  const pairs = [];
  for (const [k, v] of params) if (k !== 'hash') pairs.push(`${k}=${v}`);
  pairs.sort();
  const secret = crypto.createHmac('sha256', 'WebAppData').update(String(botToken)).digest();
  const calc = crypto.createHmac('sha256', secret).update(pairs.join('\n')).digest('hex');
  if (!safeEqualHex(calc, hash.toLowerCase())) return { ok: false, reason: 'imzo noto\'g\'ri' };
  const authDate = Number(params.get('auth_date')) || 0;
  if (!authDate || now / 1000 - authDate > maxAgeSec) return { ok: false, reason: 'initData eskirgan' };
  let user = null;
  try { user = JSON.parse(params.get('user') || 'null'); } catch { user = null; }
  if (!user || !Number.isFinite(Number(user.id))) return { ok: false, reason: 'foydalanuvchi yo\'q' };
  return { ok: true, user };
}

/** Mini App uchun qisqartirilgan holat: sirlarsiz, telefon ekraniga kerakli qismi. */
function slimSnapshot(s) {
  const job = (j) => (j ? {
    id: j.id, status: j.status, text: String(j.text || '').slice(0, 160), project: j.project || null,
    startedAt: j.startedAt || null, endedAt: j.endedAt || null, durationMs: j.durationMs || 0, costUsd: j.costUsd ?? null,
    // joriy ishda steps massiv, tarixda esa faqat soni (jobs._remember)
    steps: Array.isArray(j.steps) ? j.steps.slice(-6).map((st) => ({ agent: st.agent, status: st.status })) : [],
    stepCount: Array.isArray(j.steps) ? j.steps.length : Number(j.steps) || 0,
  } : null);
  return {
    now: Date.now(),
    current: job(s.current),
    queue: (s.queue || []).slice(0, 10).map((q) => ({ id: q.id, text: String(q.text || '').slice(0, 120) })),
    history: (s.history || []).slice(0, 15).map(job),
    mode: s.mode, modeText: s.modeText, fullUntil: s.fullUntil || 0, route: s.route, engine: s.engine,
    cost: s.cost, daily: s.daily,
    tokens: s.usage ? (() => { const d = s.usage.days[s.usage.days.length - 1] || {}; return { today: (d.tokensIn || 0) + (d.tokensOut || 0), total: s.usage.total.tokensIn + s.usage.total.tokensOut, messages: s.usage.total.messages }; })() : null,
    voice: s.voice ? { ok: s.voice.ok, provider: s.voice.provider, tts: s.voice.tts } : null,
    ai: s.ai ? { chain: (s.ai.chain || []).slice(0, 5) } : null,
    memory: s.memory ? { ok: s.memory.ok, notes: s.memory.notes } : null,
    call: s.call ? { enabled: !!s.call.enabled, active: !!s.call.active, ok: !!s.call.ok, reason: s.call.reason || '' } : null,
    projects: (s.projects || []).slice(0, 20).map((p) => ({ name: p.name, mtime: p.mtime || p.modified || 0 })),
    agents: (s.agents || []).map((a) => ({ key: a.key, name: a.name, icon: a.icon, role: a.role })),
    teamName: s.teamName, managerName: s.managerName,
    startedAt: s.startedAt,
  };
}

function createMiniApp({ ownerId, botToken, getSnapshot, actions, logger = console, now = () => Date.now() }) {
  const sessions = new Map(); // token -> muddati
  let fails = 0; let failWindow = 0;

  const send = (res, code, body, type = 'application/json; charset=utf-8', extra = {}) => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...extra });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const readJson = (req) => new Promise((resolve, reject) => {
    let buf = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { buf += d; if (buf.length > MAX_BODY) { req.destroy(); reject(new Error('katta')); } });
    req.on('end', () => { try { resolve(buf.trim() ? JSON.parse(buf) : {}); } catch { reject(new Error('json emas')); } });
    req.on('error', reject);
  });
  const sessionOk = (req) => {
    const auth = String(req.headers.authorization || '');
    if (!auth.startsWith('Bearer ')) return false;
    const exp = sessions.get(auth.slice(7).trim());
    if (!exp) return false;
    if (exp < now()) { sessions.delete(auth.slice(7).trim()); return false; }
    return true;
  };

  async function handle(req, res, url) {
    const p = url.pathname;
    if (req.method === 'GET' && FILES[p]) {
      const file = path.join(DIR, FILES[p]);
      let body; try { body = fs.readFileSync(file); } catch { return send(res, 404, 'Topilmadi', 'text/plain; charset=utf-8'); }
      return send(res, 200, body, TYPES[path.extname(file)], FILES[p] === 'index.html' ? {
        // Telegram skripti tashqaridan; boshqa hamma narsa faqat shu manzildan. Sahifa Telegram ichida (iframe) ochiladi.
        'content-security-policy': "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors https://web.telegram.org https://*.telegram.org 'self'",
      } : {});
    }

    if (req.method === 'POST' && p === '/app/auth') {
      if (now() - failWindow > 60000) { fails = 0; failWindow = now(); }
      if (fails > 30) return send(res, 429, { ok: false, error: 'Juda ko\'p urinish, 1 daqiqadan keyin' });
      let body; try { body = await readJson(req); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
      const v = verifyInitData(body.initData, botToken, { now: now() });
      if (!v.ok || Number(v.user.id) !== Number(ownerId)) {
        fails++;
        logger.warn?.(`Mini App: kirish rad etildi (${v.ok ? 'egasi emas, id=' + v.user.id : v.reason})`);
        return send(res, 403, { ok: false, error: v.ok ? 'Bu panel faqat egasi uchun' : 'Telegram orqali oching' });
      }
      const token = crypto.randomBytes(32).toString('hex');
      sessions.set(token, now() + SESSION_MS);
      for (const [t, exp] of sessions) if (exp < now()) sessions.delete(t);
      return send(res, 200, { ok: true, token, name: v.user.first_name || '' });
    }

    if (!p.startsWith('/app/api/')) return send(res, 404, { error: 'topilmadi' });
    if (!sessionOk(req)) return send(res, 401, { ok: false, error: 'Sessiya tugagan, Mini App\'ni qayta oching' });
    const route = p.slice('/app/api/'.length);

    if (req.method === 'GET' && route === 'state') return send(res, 200, slimSnapshot(getSnapshot()));
    if (req.method !== 'POST') return send(res, 405, { error: 'ruxsat yo\'q' });
    let body; try { body = await readJson(req); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    try {
      if (route === 'task') {
        const text = String(body.text || '').trim().slice(0, 4000);
        if (!text) return send(res, 400, { ok: false, error: 'Vazifa matni bo\'sh' });
        const r = await actions.submitTask({ text });
        return send(res, r.ok ? 200 : 409, r.ok ? { ok: true, id: r.job?.id } : { ok: false, error: r.detail || r.reason || 'qabul qilinmadi' });
      }
      if (route === 'cancel') return send(res, 200, { ok: true, ...actions.cancel() });
      if (route === 'new') return send(res, 200, { ok: true, ...actions.newSession() });
      if (route === 'call') { const r = await actions.triggerCall({}); return send(res, r.ok ? 200 : 409, r); }
      if (route === 'mode') {
        if (!['safe', 'full'].includes(body.mode)) return send(res, 400, { ok: false, error: 'rejim: safe yoki full' });
        return send(res, 200, { ok: true, result: actions.setMode(body.mode) });
      }
    } catch (e) {
      logger.warn?.('Mini App amal xatosi:', e.message);
      return send(res, 500, { ok: false, error: e.message });
    }
    return send(res, 404, { error: 'topilmadi' });
  }

  return { handle, sessions };
}

module.exports = { createMiniApp, verifyInitData, slimSnapshot };
