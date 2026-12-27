'use strict';
/**
 * Desktop ilova -> bot paneli so'rovlari (audit A12).
 *
 * Renderer tarmoqqa o'zi chiqmaydi (CSP: connect-src 'none') va PANEL_TOKEN ni ko'rmaydi.
 * U `desktopAPI.panelApi(...)` ni chaqiradi, main jarayon esa shu modul orqali so'rovni
 * 127.0.0.1:<PANEL_PORT> ga Bearer token bilan yuboradi. Faqat ilova ishlatadigan
 * yo'llar ruxsat etiladi: renderer buzilsa ham, masalan, MCP uchun mo'ljallangan
 * /api/account-send-request yoki /api/notify-owner ga yetolmaydi.
 * Elektronsiz, oddiy Node'da sinash mumkin.
 */
const http = require('http');
let desktopConfirmLib = null;
try { desktopConfirmLib = require('../bot/lib/desktop-confirm'); } catch { /* packaged main injeksiya qiladi */ }

const ALLOWED_ROUTES = {
  GET: [
    /^\/api\/state$/,
    /^\/api\/projects$/,
    /^\/api\/project\/[^/?#]+\/tree$/,
    /^\/api\/settings$/,
    /^\/api\/call-status$/,
    /^\/api\/keys-status$/,
    /^\/api\/audit(\?n=\d{1,3})?$/,
    /^\/api\/activity(\?n=\d{1,3})?$/,
    /^\/api\/logs(\?n=\d{1,3})?$/,
    /^\/api\/openbot$/,  // OpenBot holati (token qaytarilmaydi)
    /^\/api\/brain(\?scan=1)?$/, // ikkinchi miya: holat va topilgan manbalar
    /^\/api\/upgrade-studio(\?deep=1)?$/, // faqat owner gate orqali whitelisted Studio DTO
  ],
  POST: [
    /^\/api\/settings$/, // jamoa, avtomatlashtirish (doimiy bypass, avto-yuborish), yo'nalish
    /^\/api\/mode$/,     // vaqtinchalik to'liq / xavfsiz rejim
    /^\/api\/engine$/,   // AI dvigateli
    /^\/api\/openbot$/,  // OpenBot agentini tanlash / ulanish sinovi
    /^\/api\/brain$/,    // ikkinchi miya: import, xulosa, qidiruv, xotira yozuvlari
    /^\/api\/accounts$/, // Telegram multi-account ro'yxati va xavfsiz mahalliy boshqaruv
    /^\/api\/account$/,  // agent hisobini o'qish: tekshir / suhbatlar / o'qi (yubormaydi)
    /^\/api\/calls$/,    // qo'ng'iroq pulti: ovozli/video qo'ng'iroq (bot source=desktop + main siri bilan tekshiradi)
    /^\/api\/live$/,     // desktop Live amallari: bot source=desktop + confirm=true check qiladi
    /^\/api\/chat-message$/,
    /^\/api\/job-result$/, // tugagan ishning javobi va fayllari
    /^\/api\/task$/,
    /^\/api\/cancel$/,
    /^\/api\/new-session$/,
    /^\/api\/clear-queue$/,
    /^\/api\/stt$/,
    /^\/api\/tts$/,
    /^\/api\/call-turn$/,
    /^\/api\/call-trigger$/, // faqat egasining o'ziga qo'ng'iroq (bot OWNER_ID ga teradi)
    /^\/api\/test-key$/,
    /^\/api\/reception-chat$/,
    /^\/api\/gemini-ask$/,
    /^\/api\/boss-action$/,
    /^\/api\/upgrade-studio\/owner$/,
    /^\/api\/upgrade-studio\/chat$/,
    /^\/api\/upgrade-studio\/run$/,
    /^\/api\/upgrade-studio\/reset$/,
  ],
};

const MAX_REQUEST_BYTES = 32 * 1024 * 1024; // /api/stt va /api/call-turn audio yuboradi (panel chegarasi 30 MB)
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024; // /api/tts base64 audio qaytaradi
const IDLE_TIMEOUT_MS = 10 * 60 * 1000; // AI javoblari uzoq kutishi mumkin

/** Yo'l va metod ruxsat etilganmi. `..`, query, xorijiy host va boshqa shakllar rad etiladi. */
function isAllowedRoute(method, endpoint) {
  if (typeof method !== 'string' || typeof endpoint !== 'string') return false;
  const rules = ALLOWED_ROUTES[method.toUpperCase()];
  if (!rules) return false;
  if (endpoint.length > 512 || !endpoint.startsWith('/api/')) return false;
  if (/[\s\\]|\.\.|%2e|%2f|%5c/i.test(endpoint)) return false;
  return rules.some((re) => re.test(endpoint));
}

/**
 * Panelga so'rov. Hech qachon reject qilmaydi: xatoda { ok: false, error } qaytaradi
 * (renderer'dagi eski fetch asosidagi apiCall bilan bir xil shakl).
 */
function panelRequest({ port, token, desktopConfirmToken = '', createDesktopProof = null, method = 'GET', endpoint, body = null, host = '127.0.0.1' }) {
  return new Promise((resolve) => {
    method = String(method || 'GET').toUpperCase();
    if (!isAllowedRoute(method, endpoint)) {
      resolve({ ok: false, error: `Ruxsat etilmagan so'rov: ${method} ${String(endpoint).slice(0, 80)}` });
      return;
    }
    if (!token) {
      resolve({ ok: false, error: 'Panel tokeni topilmadi (bot/.env dagi PANEL_TOKEN)' });
      return;
    }
    const portNum = Number(port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      resolve({ ok: false, error: 'Panel porti noto\'g\'ri' });
      return;
    }

    let payload = null;
    if (method === 'POST') {
      try {
        payload = Buffer.from(JSON.stringify(body == null ? {} : body), 'utf8');
      } catch (e) {
        resolve({ ok: false, error: `So'rov tanasi JSON emas: ${e.message}` });
        return;
      }
      if (payload.length > MAX_REQUEST_BYTES) {
        resolve({ ok: false, error: 'So\'rov juda katta' });
        return;
      }
    }

    const headers = {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
      'x-panel': '1', // panel CSRF tekshiruvi (Origin yo'q + to'g'ri Bearer)
    };
    const desktopConfirmation = endpoint === '/api/live' || endpoint === '/api/calls'
      || (endpoint === '/api/accounts' && body?.source === 'desktop')
      || (endpoint === '/api/account' && body?.source === 'desktop' && body?.confirm === true);
    if (desktopConfirmToken && desktopConfirmation) {
      // Doimiy sirni sarlavhaga qo'shmaymiz: har so'rov uchun action/payload-bound proof yaratamiz.
      const create = createDesktopProof || (desktopConfirmLib && ((ep, b, key) => desktopConfirmLib.createEndpointProof(ep, b, key)));
      const proof = create ? create(endpoint, body || {}, desktopConfirmToken) : '';
      if (proof) headers['x-desktop-confirm'] = proof;
    }
    if (payload) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = payload.length;
    }

    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };

    const req = http.request({ host, port: portNum, path: endpoint, method, headers, timeout: IDLE_TIMEOUT_MS }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > MAX_RESPONSE_BYTES) {
          req.destroy(new Error('Panel javobi juda katta'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        try {
          done(JSON.parse(raw));
        } catch {
          done({ ok: false, error: `Panel javobi JSON emas (HTTP ${res.statusCode})` });
        }
      });
      res.on('error', (e) => done({ ok: false, error: e.message }));
    });
    req.on('timeout', () => req.destroy(new Error('Panel javob bermadi (vaqt tugadi)')));
    req.on('error', (e) => done({ ok: false, error: e.message }));
    if (payload) req.write(payload);
    req.end();
  });
}

module.exports = { isAllowedRoute, panelRequest, ALLOWED_ROUTES };
