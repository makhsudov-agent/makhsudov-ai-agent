'use strict';
/**
 * Web-panel: faqat 127.0.0.1, token bilan, SSE orqali jonli. npm paketsiz (node:http).
 *
 * Xavfsizlik:
 *  - Host sarlavhasi tekshiriladi (DNS rebinding), faqat 127.0.0.1/localhost:PORT.
 *  - Kirish: Telegramdagi /panel havolasi (?t=TOKEN) -> HttpOnly SameSite=Strict cookie, token URL'dan olib tashlanadi.
 *  - POST: cookie + Origin == panel manzili + "x-panel: 1" sarlavhasi (CSRF).
 *  - Loyiha previewlari alohida kalit bilan va CSP "sandbox" bilan (panel cookie'siga/API'siga yetolmaydi).
 *  - Server rejimi (ixtiyoriy): PANEL_PUBLIC_URL=https://... bo'lsa, panel o'sha BITTA manzildan ham ochiladi, lekin faqat
 *    shu serverdagi reverse proxy (Caddy) orqali: ulanish 127.0.0.1 dan, Host aynan o'sha manzil, x-forwarded-proto=https.
 *    Origin faqat o'sha manzilning o'zi; cookie Secure; noto'g'ri token urinishlari cheklanadi. Boshqa hech qanday origin ochilmaydi.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { safeEqual, resolveInside, maskSecrets } = require('./security');
const { listProjects, fileTree, zipDir } = require('./projects');
const desktopConfirm = require('./desktop-confirm');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.pdf': 'application/pdf',
};
const MAX_PREVIEW_BYTES = 25 * 1024 * 1024;
const PIXEL_DIR = path.join(__dirname, 'pixel', 'assets');

function createPanel({ cfg, token, getSnapshot, actions, logger, extras = {} }) {
  const html = fs.readFileSync(path.join(__dirname, 'panel.html'), 'utf8');
  const cookieSig = crypto.createHmac('sha256', token).update('kb-panel-session').digest('hex');
  const previewKey = crypto.createHmac('sha256', token).update('kb-panel-preview').digest('hex').slice(0, 24);
  const clients = new Set();
  const desktopReplay = new desktopConfirm.ReplayStore(path.join(cfg.DATA_DIR || path.join(__dirname, '..', 'data'), 'desktop-confirm-main'));
  const desktopRequestConfirmed = (req, body, endpoint) => {
    try {
      const token = String(req.headers['x-desktop-confirm'] || '');
      if (!token || !cfg.DESKTOP_CONFIRM_TOKEN) return false;
      const binding = desktopConfirm.bindingForEndpoint(endpoint, body);
      const payload = desktopConfirm.verifyProof(token, { key: cfg.DESKTOP_CONFIRM_TOKEN, binding, now: Date.now() });
      return !!payload && desktopReplay.consume(payload.nonce, payload.exp, Date.now());
    } catch { return false; }
  };
  const unsubscribeActivity = extras.activity?.subscribe?.((event) => broadcast('activity', event)) || (() => {});
  let port = cfg.PANEL_PORT;
  let server = null;
  let stateTimer = null;
  let stateDirty = false;
  let lastStateAt = 0;

  const json = (res, code, obj) => {
    const body = JSON.stringify(obj);
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(body);
  };
  const text = (res, code, body, type = 'text/plain; charset=utf-8') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(body);
  };

  const hostOk = (req) => {
    const h = String(req.headers.host || '').toLowerCase();
    return h === `127.0.0.1:${port}` || h === `localhost:${port}`;
  };
  // Server rejimi: panelning o'z ommaviy manzili (bitta, https). Bo'sh bo'lsa hech narsa o'zgarmaydi.
  let pub = null;
  try {
    const u = cfg.PANEL_PUBLIC_URL ? new URL(cfg.PANEL_PUBLIC_URL) : null;
    if (u && u.protocol === 'https:' && !u.username && !u.password) pub = { host: u.host.toLowerCase(), origin: u.origin.toLowerCase() };
    else if (u) logger?.warn?.('PANEL_PUBLIC_URL faqat https bo\'lishi kerak: e\'tiborsiz qoldirildi');
  } catch { logger?.warn?.('PANEL_PUBLIC_URL noto\'g\'ri: e\'tiborsiz qoldirildi'); }
  const loopback = (req) => /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(String(req.socket?.remoteAddress || ''));
  const publicReq = (req) => !!pub && loopback(req)
    && String(req.headers.host || '').toLowerCase() === pub.host
    && String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
  // noto'g'ri token urinishlari (faqat ommaviy manzil): IP bo'yicha 15 daqiqada 10 ta
  const badLogins = new Map();
  const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'noma\'lum';
  const tooManyBad = (req) => (badLogins.get(clientIp(req)) || []).filter((t) => Date.now() - t < 15 * 60000).length >= 10;
  const noteBad = (req) => { const ip = clientIp(req); const l = (badLogins.get(ip) || []).filter((t) => Date.now() - t < 15 * 60000); l.push(Date.now()); badLogins.set(ip, l); if (badLogins.size > 5000) badLogins.clear(); };
  const viaProxy = (req) => ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded'].some((h) => req.headers[h] !== undefined);
  const parseCookies = (req) => {
    const out = {};
    for (const part of String(req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    return out;
  };
  const authed = (req) => {
    const auth = String(req.headers.authorization || '');
    if (auth.startsWith('Bearer ') && safeEqual(auth.slice(7).trim(), token)) return true;
    if (req.headers['x-panel-token'] && safeEqual(String(req.headers['x-panel-token']).trim(), token)) return true;
    // Desktop ilova ham Bearer token yuboradi (app/main.js PANEL_TOKEN ni .env dan o'qiydi).
    // Avval `x-desktop-app: 1` sarlavhasining o'zi tokensiz kirish berardi: lokal istalgan dastur agent hisobi
    // xabarlarini o'qiy olardi. Endi faqat token yoki imzolangan cookie.
    const c = parseCookies(req).kb_panel;
    return !!c && safeEqual(c, cookieSig);
  };
  const csrfOk = (req) => {
    if (req.headers['x-panel'] !== '1') return false;
    const origin = String(req.headers.origin || '').toLowerCase();
    // 1. Agar origin to'g'ri lokal manzil bo'lsa
    if (origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`) return true;
    // 1b. Server rejimi: faqat panelning o'z ommaviy manzili va faqat o'sha manzil orqali kelgan so'rov
    if (pub && origin === pub.origin && publicReq(req)) return true;
    // 2. Agar begona web origin bo'lsa (masalan http://evil.example.com), CSRF hujumi! Taqiqlanadi!
    if (origin && origin !== 'null' && origin !== 'file://') return false;
    // 3. Desktop ilova (Electron file:// yoki bo'sh origin) yoki to'g'ri Bearer token
    const auth = String(req.headers.authorization || '');
    if (auth.startsWith('Bearer ') && safeEqual(auth.slice(7).trim(), token)) return true;
    if (req.headers['x-desktop-app'] === '1' && (origin === 'file://' || origin === 'null' || !origin)) return true;
    return false;
  };
  const readBodyJson = (req, limit = 1024 * 1024) => new Promise((resolve, reject) => {
    let buf = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { buf += d; if (buf.length > limit) { req.destroy(); reject(new Error('payload_too_large')); } });
    req.on('end', () => {
      if (!buf.trim()) return resolve({});
      try { resolve(JSON.parse(buf)); } catch { reject(new Error('invalid_json')); }
    });
    req.on('error', reject);
  });

  function snapshot() {
    const s = getSnapshot();
    s.now = Date.now();
    s.previewKey = previewKey;
    return s;
  }

  function sendEvent(res, event, data) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
  function broadcast(event, data) {
    for (const res of clients) { try { sendEvent(res, event, data); } catch { clients.delete(res); } }
  }
  /** O'zgarishlarni to'plab, soniyasiga ko'pi bilan ~5 marta yuboradi. */
  function notify() {
    if (!clients.size) return;
    stateDirty = true;
    if (stateTimer) return;
    const wait = Math.max(0, lastStateAt + 200 - Date.now());
    stateTimer = setTimeout(() => {
      stateTimer = null;
      if (!stateDirty) return;
      stateDirty = false; lastStateAt = Date.now();
      try { broadcast('state', snapshot()); } catch (e) { logger?.warn?.('panel state xatosi:', e.message); }
    }, wait);
  }
  function pushLog(entry) {
    if (clients.size) broadcast('log', entry);
  }

  function serveFile(req, res, abs, extraHeaders = {}) {
    let st;
    try { st = fs.statSync(abs); } catch { return text(res, 404, 'Topilmadi'); }
    if (st.isDirectory()) {
      const idx = path.join(abs, 'index.html');
      if (fs.existsSync(idx)) return serveFile(req, res, idx, extraHeaders);
      return text(res, 404, 'Papka: index.html yo\'q');
    }
    if (st.size > MAX_PREVIEW_BYTES) return text(res, 413, 'Fayl juda katta');
    const type = MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extraHeaders });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(abs).pipe(res);
    return undefined;
  }

  async function handle(req, res) {
    let url;
    try { url = new URL(req.url, `http://127.0.0.1:${port}`); } catch { return text(res, 400, 'Noto\'g\'ri so\'rov'); }
    // Telegram Mini App (lib/miniapp.js): tunnel yoki server orqali tashqaridan faqat /app yo'llari ochiq,
    // ma'lumot Telegram imzosi tekshirilgandan keyin faqat egasiga beriladi.
    if (extras.miniapp && (url.pathname === '/app' || url.pathname.startsWith('/app/'))) return extras.miniapp.handle(req, res, url);
    // Qolgan hamma narsa faqat shu kompyuterdan: proksi/tunnel orqali kelgan so'rov (cf-*, x-forwarded-*) rad etiladi.
    const isPublic = publicReq(req);
    if (!isPublic && (!hostOk(req) || viaProxy(req))) return text(res, 403, 'Taqiqlangan');

    // Loyiha previewi: alohida kalit (cookie emas), CSP sandbox
    if (url.pathname.startsWith('/p/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return text(res, 405, 'Ruxsat yo\'q');
      const parts = url.pathname.split('/').slice(2); // [key, name, ...rest]
      if (!parts[0] || !safeEqual(parts[0], previewKey)) return text(res, 401, 'Kalit noto\'g\'ri');
      let name; let rest;
      try { name = decodeURIComponent(parts[1] || ''); rest = parts.slice(2).map(decodeURIComponent).join('/'); } catch { return text(res, 400, 'Noto\'g\'ri yo\'l'); }
      if (!name || name.startsWith('_') || name.startsWith('.') || /[\\/]/.test(name)) return text(res, 404, 'Topilmadi');
      const base = path.join(cfg.PROJECTS_DIR, name);
      if (!fs.existsSync(base)) return text(res, 404, 'Topilmadi');
      const abs = rest ? resolveInside(base, rest) : base;
      if (!abs) return text(res, 404, 'Topilmadi');
      return serveFile(req, res, abs, {
        'content-security-policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals',
        'referrer-policy': 'no-referrer',
      });
    }

    // Token almashinuvi: /?t=TOKEN -> cookie, token manzildan olib tashlanadi
    if (req.method === 'GET' && url.pathname === '/' && url.searchParams.has('t')) {
      if (isPublic && tooManyBad(req)) return text(res, 429, 'Juda ko\'p urinish. 15 daqiqadan keyin qayta urining.');
      if (!safeEqual(url.searchParams.get('t'), token)) { if (isPublic) noteBad(req); return text(res, 401, 'Token noto\'g\'ri'); }
      res.writeHead(302, {
        location: '/',
        'set-cookie': `kb_panel=${cookieSig}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${isPublic ? '; Secure' : ''}`,
        'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
      });
      return res.end();
    }

    if (!authed(req)) {
      if (url.pathname === '/' && req.method === 'GET') {
        return text(res, 401, '<!doctype html><meta charset="utf-8"><title>Kirish kerak</title><body style="font-family:system-ui;padding:2rem"><h2>Kirish kerak</h2><p>Telegramda botga <b>/panel</b> deb yozing va u yuborgan havola orqali kiring.</p></body>', 'text/html; charset=utf-8');
      }
      return json(res, 401, { error: 'unauthorized' });
    }

    // Pixel ofis aktivlari (MIT, Pixel Agents): faqat png/json, faqat bot/lib/pixel/assets ichidan
    if (req.method === 'GET' && url.pathname.startsWith('/pixel/')) {
      let rel; try { rel = decodeURIComponent(url.pathname.slice(7)); } catch { return text(res, 400, 'Noto\'g\'ri yo\'l'); }
      if (!/\.(png|json)$/i.test(rel)) return text(res, 404, 'Topilmadi');
      const abs = resolveInside(PIXEL_DIR, rel);
      if (!abs) return text(res, 404, 'Topilmadi');
      return serveFile(req, res, abs, { 'cache-control': 'private, max-age=3600' });
    }

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      return res.end(html);
    }

    if (req.method === 'GET' && url.pathname === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      res.write('retry: 3000\n\n');
      sendEvent(res, 'state', snapshot());
      sendEvent(res, 'logs', logger.tail(150));
      if (extras.activity) sendEvent(res, 'activity', { events: extras.activity.list({ limit: 100 }) });
      clients.add(res);
      const ka = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* yopilgan */ } }, 15000);
      req.on('close', () => { clearInterval(ka); clients.delete(res); });
      return undefined;
    }

    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, snapshot());
    if (req.method === 'GET' && url.pathname === '/api/logs') {
      const n = Math.min(500, Math.max(1, Number(url.searchParams.get('n')) || 150));
      return json(res, 200, logger.tail(n));
    }
    if (req.method === 'GET' && url.pathname === '/api/projects') return json(res, 200, listProjects(cfg.PROJECTS_DIR));
    if (req.method === 'GET' && url.pathname === '/api/settings') return json(res, 200, actions.getSettings ? actions.getSettings() : {});
    if (req.method === 'GET' && url.pathname === '/api/jarvis/mcp') return json(res, 200, actions.jarvisMcpTools ? actions.jarvisMcpTools() : []);
    if (req.method === 'GET' && url.pathname === '/api/upgrade-studio') {
      if (!actions.upgradeStudioStatus) return json(res, 501, { error: 'not_implemented' });
      try { return json(res, 200, await actions.upgradeStudioStatus({ deep: url.searchParams.get('deep') === '1' })); }
      catch (e) { return json(res, 500, { ok: false, error: maskSecrets(e.message) }); }
    }
    if (req.method === 'GET' && url.pathname === '/api/inbox') return json(res, 200, actions.getInbox ? actions.getInbox() : []);
    if (req.method === 'GET' && url.pathname === '/api/keys-status') {
      try { return json(res, 200, actions.keysStatus ? await actions.keysStatus(url.searchParams.has('force')) : []); } catch (e) { return json(res, 500, { error: e.message }); }
    }
    if (req.method === 'GET' && url.pathname === '/api/brain') { // 🧠 ikkinchi miya holati
      if (!actions.brainStatus) return json(res, 501, { error: 'not_implemented' });
      try { return json(res, 200, await actions.brainStatus({ force: url.searchParams.get('scan') === '1' })); } catch (e) { return json(res, 500, { ok: false, error: maskSecrets(e.message) }); }
    }
    if (req.method === 'GET' && url.pathname === '/api/openbot') { // 🤝 OpenBot holati (token qaytarilmaydi)
      if (!actions.openbotStatus) return json(res, 501, { error: 'not_implemented' });
      try { return json(res, 200, await actions.openbotStatus()); } catch (e) { return json(res, 500, { error: maskSecrets(e.message) }); }
    }
    if (req.method === 'GET' && url.pathname === '/api/call-status') return json(res, 200, actions.getCallStatus ? await actions.getCallStatus() : { ok: false });
    if (req.method === 'GET' && url.pathname === '/api/audit') return json(res, 200, extras.audit ? extras.audit.tail(Math.min(300, Number(url.searchParams.get('n')) || 100)) : []);
    if (req.method === 'GET' && url.pathname === '/api/activity') {
      const activity = extras.activity;
      const since = url.searchParams.get('since') || 0;
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('n')) || 100));
      return json(res, 200, { ok: true, events: activity ? activity.list({ since, limit }) : [] });
    }

    // CSV eksport (Excel uchun UTF-8 BOM bilan; formulalar kiritilmasligi uchun =,+,-,@ bilan boshlanuvchi katakchalar belgilanadi)
    let m = /^\/api\/export\/(history|audit)\.csv$/.exec(url.pathname);
    if (req.method === 'GET' && m) {
      const cell = (v) => { let s = String(v ?? '').replace(/\r?\n/g, ' '); if (/^[=+\-@]/.test(s)) s = '\'' + s; return `"${s.replace(/"/g, '""')}"`; };
      const iso = (t) => (t ? new Date(t).toISOString() : '');
      let rows;
      if (m[1] === 'history') {
        rows = [['id', 'boshlandi', 'turi', 'holat', 'davomiylik_s', 'xarajat_usd', 'loyiha', 'rejim', 'fayllar', 'rad_etilgan', 'vazifa']];
        for (const h of getSnapshot().history) rows.push([h.id, iso(h.startedAt || h.createdAt), h.kind || 'task', h.status, Math.round((h.durationMs || 0) / 1000), h.costUsd ?? '', h.project || '', h.mode || '', h.files || 0, h.denied || 0, maskSecrets(h.text || '')]);
      } else {
        rows = [['vaqt', 'tur', 'tafsilot']];
        for (const e of (extras.audit ? extras.audit.tail(300) : [])) rows.push([iso(e.t), e.type, e.detail]);
      }
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${m[1]}.csv"`, 'cache-control': 'no-store' });
      return res.end('﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n');
    }

    m = /^\/api\/project\/([^/]+)\/(tree|zip)$/.exec(url.pathname);
    if (req.method === 'GET' && m) {
      let name; try { name = decodeURIComponent(m[1]); } catch { return json(res, 400, { error: 'bad name' }); }
      if (!name || name.startsWith('_') || name.startsWith('.') || /[\\/]/.test(name)) return json(res, 404, { error: 'not found' });
      const dir = path.join(cfg.PROJECTS_DIR, name);
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return json(res, 404, { error: 'not found' });
      if (m[2] === 'tree') return json(res, 200, fileTree(dir, { depth: 4, limit: 300 }));
      try {
        const zip = await zipDir(dir, cfg.OUTBOX_DIR);
        const st = fs.statSync(zip);
        res.writeHead(200, { 'content-type': 'application/zip', 'content-length': st.size, 'content-disposition': `attachment; filename="${name.replace(/[^\w.-]/g, '_')}.zip"`, 'cache-control': 'no-store' });
        const stream = fs.createReadStream(zip);
        stream.on('close', () => { try { fs.unlinkSync(zip); } catch { /* yo'q */ } });
        return stream.pipe(res);
      } catch (e) { return json(res, 500, { error: maskSecrets(e.message) }); }
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      if (!csrfOk(req)) return json(res, 403, { error: 'csrf' });
      if (url.pathname === '/api/cancel') { // tana bo'sh: joriy ish; { id }: shu ish (ishlayotgan yoki navbatdagi)
        let body = {};
        try { body = await readBodyJson(req, 4096); } catch { body = {}; }
        const id = Number(body && body.id);
        if (Number.isInteger(id) && id > 0 && actions.cancelJob) return json(res, 200, { ok: true, ...actions.cancelJob(id) });
        return json(res, 200, { ok: true, ...actions.cancel() });
      }
      if (url.pathname === '/api/clear-queue') return json(res, 200, { ok: true, ...actions.clearQueue() });
      if (url.pathname === '/api/new-session') return json(res, 200, { ok: true, ...actions.newSession() });
      if (url.pathname === '/api/task') {
        try {
          const body = await readBodyJson(req);
          if (!actions.submitTask) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.submitTask(body);
          return json(res, out.ok ? 200 : 400, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/gemini-ask') {
        try {
          const body = await readBodyJson(req);
          if (!actions.askGemini) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.askGemini(body);
          return json(res, out.ok ? 200 : 500, out);
        } catch (e) { return json(res, 500, { error: e.message }); }
      }
      if (url.pathname === '/api/mode') {
        try {
          const body = await readBodyJson(req);
          if (!actions.setMode) return json(res, 501, { error: 'not_implemented' });
          const out = actions.setMode(body.mode);
          return json(res, 200, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/engine') {
        try {
          const body = await readBodyJson(req);
          if (!actions.setEngine) return json(res, 501, { error: 'not_implemented' });
          const out = actions.setEngine(body.engine);
          return json(res, 200, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/brain') { // 🧠 { action: import | distill | stop | search | add | edit | remove }
        if (!actions.brainAction) return json(res, 501, { error: 'not_implemented' });
        try { return json(res, 200, await actions.brainAction(await readBodyJson(req))); } catch (e) { return json(res, 400, { ok: false, error: maskSecrets(e.message) }); }
      }
      if (url.pathname === '/api/openbot') { // 🤝 OpenBot: { action: 'select', agent } yoki { action: 'test' }
        try {
          const body = await readBodyJson(req);
          if (body.action === 'select' && actions.setOpenBotAgent) return json(res, 200, await actions.setOpenBotAgent(String(body.agent || '')));
          if (body.action === 'test' && actions.testOpenBot) return json(res, 200, await actions.testOpenBot());
          return json(res, 400, { error: 'action: select yoki test' });
        } catch (e) { return json(res, 400, { ok: false, error: maskSecrets(e.message), code: e.code || null, agents: Array.isArray(e.agents) ? e.agents : undefined }); }
      }
      if (url.pathname === '/api/boss-action') {
        try {
          const body = await readBodyJson(req);
          const out = actions.bossAction ? await actions.bossAction(body) : { ok: true };
          return json(res, 200, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/settings') {
        try {
          const body = await readBodyJson(req);
          if (!actions.updateSettings) return json(res, 501, { error: 'not_implemented' });
          const out = actions.updateSettings(body);
          notify();
          return json(res, 200, { ok: true, settings: out });
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/reception-chat') {
        try {
          const body = await readBodyJson(req);
          if (!actions.askReception) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.askReception(body);
          return json(res, out.ok ? 200 : 500, out);
        } catch (e) { return json(res, 500, { error: e.message }); }
      }
      if (url.pathname === '/api/stt') {
        try {
          const body = await readBodyJson(req, 30 * 1024 * 1024);
          if (!actions.transcribeAudio) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.transcribeAudio(body);
          return json(res, out.ok ? 200 : 400, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/tts') {
        try {
          const body = await readBodyJson(req);
          if (!actions.synthesizeSpeech) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.synthesizeSpeech(body);
          return json(res, out.ok ? 200 : 500, out);
        } catch (e) { return json(res, 500, { error: e.message }); }
      }
      if (url.pathname === '/api/call-turn') {
        try {
          const body = await readBodyJson(req, 30 * 1024 * 1024);
          if (!actions.callTurn) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.callTurn(body);
          return json(res, out.ok ? 200 : 500, out);
        } catch (e) { return json(res, 500, { error: e.message }); }
      }
      if (url.pathname === '/api/call-trigger') {
        try {
          const body = await readBodyJson(req);
          if (!actions.triggerCall) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.triggerCall(body);
          return json(res, out.ok ? 200 : 500, out);
        } catch (e) { return json(res, 500, { error: e.message }); }
      }
      // Upgrade Studio: faqat whitelisted DTO va alohida chat/run yo'llari. Raw MCP tools/call renderer'ga berilmaydi.
      const studioRoute = {
        '/api/upgrade-studio/owner': 'upgradeStudioOwner',
        '/api/upgrade-studio/chat': 'upgradeStudioChat',
        '/api/upgrade-studio/run': 'upgradeStudioRun',
        '/api/upgrade-studio/reset': 'upgradeStudioReset',
      }[url.pathname];
      if (studioRoute) {
        try {
          const body = await readBodyJson(req, 64 * 1024);
          const fn = actions[studioRoute];
          if (!fn) return json(res, 501, { error: 'not_implemented' });
          const out = await fn(body);
          const status = out && out.ok ? 200 : out && out.code === 'owner_required' ? 403 : 400;
          return json(res, status, out || { ok: false, error: 'Upgrade Studio javobi bo\'sh' });
        } catch (e) { return json(res, 400, { ok: false, error: maskSecrets(e.message) }); }
      }
      if (url.pathname === '/api/job-result') { // tugagan ishning javobi (dasturdagi suhbat uchun)
        try { const body = await readBodyJson(req, 4096); return json(res, 200, actions.jobResult ? actions.jobResult(body) : { ok: false, error: 'not_implemented' }); }
        catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/chat-message') {
        try {
          const body = await readBodyJson(req);
          if (!actions.chatMessage) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.chatMessage(body);
          return json(res, out.ok ? 200 : 500, out);
        } catch (e) { return json(res, 500, { error: e.message }); }
      }
      if (url.pathname === '/api/live-request') {
        try {
          const body = await readBodyJson(req, 1024 * 1024);
          if (!actions.liveRequest) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.liveRequest(body);
          return json(res, out.ok ? 200 : 400, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/live') {
        try {
          const body = await readBodyJson(req, 1024 * 1024);
          if (!actions.live) return json(res, 501, { error: 'not_implemented' });
          const desktopConfirmed = desktopRequestConfirmed(req, body, url.pathname);
          const out = await actions.live(body, false, desktopConfirmed);
          return json(res, out.ok ? 200 : 400, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/calls') {
        try {
          const body = await readBodyJson(req, 64 * 1024);
          if (!actions.calls) return json(res, 501, { error: 'not_implemented' });
          const desktopConfirmed = desktopRequestConfirmed(req, body, url.pathname);
          const out = await actions.calls(body, desktopConfirmed);
          return json(res, out.ok ? 200 : 400, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/accounts') {
        try {
          const body = await readBodyJson(req);
          if (!actions.accounts) return json(res, 501, { error: 'not_implemented' });
          const desktopConfirmed = desktopRequestConfirmed(req, body, url.pathname);
          const out = await actions.accounts(body, desktopConfirmed);
          return json(res, out.ok ? 200 : 400, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/account') {
        try {
          const body = await readBodyJson(req);
          if (!actions.account) return json(res, 501, { error: 'not_implemented' });
          const desktopConfirmed = desktopRequestConfirmed(req, body, url.pathname);
          const out = await actions.account(body, desktopConfirmed);
          return json(res, out.ok ? 200 : 400, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      // MCP server (bot/mcp/server.js) uchun: hisobdan yuborish SO'ROVI (egasi Telegramda ✅ bosadi) va egasiga xabar
      if (url.pathname === '/api/account-send-request' || url.pathname === '/api/notify-owner') {
        try {
          const body = await readBodyJson(req, 64 * 1024);
          const fn = url.pathname === '/api/notify-owner' ? actions.notifyOwner : actions.accountSendRequest;
          if (!fn) return json(res, 501, { error: 'not_implemented' });
          const out = await fn(body);
          return json(res, out.ok ? 200 : 400, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/test-key') {
        try {
          const body = await readBodyJson(req);
          if (!actions.testKey) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.testKey(body);
          return json(res, out.ok ? 200 : 400, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/jarvis/learn') {
        try {
          const body = await readBodyJson(req);
          if (!actions.jarvisLearn) return json(res, 501, { error: 'not_implemented' });
          const out = await actions.jarvisLearn(body);
          return json(res, 200, { ok: true, result: out });
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (url.pathname === '/api/jarvis/memory') {
        try {
          const body = await readBodyJson(req);
          if (!actions.jarvisMemorySearch) return json(res, 501, { error: 'not_implemented' });
          const out = actions.jarvisMemorySearch(body);
          return json(res, 200, { ok: true, results: out });
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      return json(res, 404, { error: 'not found' });
    }

    return text(res, 404, 'Topilmadi');
  }

  function start() {
    return new Promise((resolve, reject) => {
      let tries = 0;
      server = http.createServer((req, res) => {
        handle(req, res).catch((e) => { logger?.warn?.('panel xatosi:', e.message); try { text(res, 500, 'Ichki xato'); } catch { /* yopilgan */ } });
      });
      const listen = () => server.listen(port, cfg.PANEL_HOST);
      server.on('error', (e) => {
        if (e.code === 'EADDRINUSE' && tries < 10) { tries++; port++; listen(); return; }
        reject(e);
      });
      server.on('listening', () => resolve(port));
      listen();
    });
  }

  function stop() {
    unsubscribeActivity();
    for (const res of clients) { try { res.end(); } catch { /* yopilgan */ } }
    clients.clear();
    if (stateTimer) clearTimeout(stateTimer);
    return new Promise((r) => { if (server) server.close(() => r()); else r(); });
  }

  return {
    start, stop, notify, pushLog,
    url: () => `http://127.0.0.1:${port}`,
    loginUrl: () => `http://127.0.0.1:${port}/?t=${token}`,
    publicLoginUrl: () => (pub ? `${pub.origin}/?t=${token}` : ''),
    previewKey, get port() { return port; }, get address() { return server?.address(); },
  };
}

module.exports = { createPanel };
