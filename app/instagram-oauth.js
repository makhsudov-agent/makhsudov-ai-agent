'use strict';
/**
 * Rasmiy Meta OAuth oynasi (Electron main process).
 *
 * Login faqat Meta'ning rasmiy sahifasida (instagram.com / facebook.com) ochiladi.
 * Alohida, preload'siz va sandbox'langan BrowserWindow ishlatiladi; foydalanuvchi
 * paroli ilovaga umuman tegmaydi. Redirect URL'dan code/state/error o'qilgach
 * oyna yopiladi va code main process ichida token'ga almashtiriladi.
 */
const crypto = require('crypto');
const { parseOAuthRedirect } = require('./instagram-service');

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const ALLOWED_AUTH_PROTOCOLS = new Set(['https:']);

function randomOAuthState() {
  return crypto.randomBytes(24).toString('hex');
}

function targetFromEventArgs(event, second) {
  if (typeof second === 'string') return second;
  if (second && typeof second === 'object' && typeof second.url === 'string') return second.url;
  if (event && typeof event.url === 'string') return event.url;
  return '';
}

/**
 * OAuth oynasini ochadi va foydalanuvchi Meta loginini tugatgach redirect URL'dan
 * code/state (yoki error/canceled) bilan resolve bo'ladi. Token bu yerda olinmaydi.
 */
function runInstagramOAuthWindow({
  BrowserWindow,
  parent = null,
  authorizeUrl,
  redirectUri,
  title = 'Instagram · Meta OAuth',
  timeoutMs = DEFAULT_TIMEOUT_MS,
  partition = 'persist:instagram-oauth',
}) {
  return new Promise((resolve) => {
    if (typeof BrowserWindow !== 'function') {
      resolve({ ok: false, error: 'OAuth oynasini ochib bo‘lmadi (BrowserWindow mavjud emas)' });
      return;
    }
    let settled = false;
    let timer = null;
    let win = null;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try { if (win && !win.isDestroyed()) win.destroy(); } catch { /* yopilgan bo'lishi mumkin */ }
      resolve(value);
    };

    try {
      win = new BrowserWindow({
        parent: parent && !parent.isDestroyed() ? parent : undefined,
        modal: Boolean(parent && !parent.isDestroyed()),
        width: 560,
        height: 760,
        minWidth: 420,
        minHeight: 560,
        show: false,
        autoHideMenuBar: true,
        backgroundColor: '#12141a',
        title,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
          allowRunningInsecureContent: false,
          partition,
        },
      });
    } catch (error) {
      resolve({ ok: false, error: `OAuth oynasi ochilmadi: ${String(error?.message || error).slice(0, 160)}` });
      return;
    }

    if (typeof win.setMenuBarVisibility === 'function') win.setMenuBarVisibility(false);
    if (typeof win.once === 'function') win.once('ready-to-show', () => { try { if (!win.isDestroyed()) win.show(); } catch { /* e'tiborsiz */ } });

    const check = (event, second) => {
      if (settled) return false;
      const target = targetFromEventArgs(event, second);
      if (!target) return false;
      const parsed = parseOAuthRedirect(redirectUri, target);
      if (!parsed.matched) return false;
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      if (parsed.error) {
        finish({
          ok: false,
          canceled: parsed.error === 'access_denied',
          error: parsed.error === 'access_denied'
            ? 'OAuth ruxsat berilmadi (access_denied)'
            : (parsed.errorDescription || parsed.error),
        });
      } else if (!parsed.code) {
        finish({ ok: false, error: 'Meta javobida authorization code topilmadi' });
      } else {
        finish({ ok: true, code: parsed.code, state: parsed.state });
      }
      return true;
    };

    const contents = win.webContents;
    contents.on('will-redirect', (event, second) => { check(event, second); });
    contents.on('will-navigate', (event, second) => { check(event, second); });
    contents.on('did-navigate', (event, second) => {
      if (check(null, targetFromEventArgs(event, second))) return;
      const target = targetFromEventArgs(event, second);
      let protocol = '';
      try { protocol = new URL(target).protocol; } catch { protocol = ''; }
      if (protocol && !ALLOWED_AUTH_PROTOCOLS.has(protocol)) {
        finish({ ok: false, error: 'OAuth oynasida ruxsat etilmagan havola ochildi' });
      }
    });

    if (typeof contents.setWindowOpenHandler === 'function') {
      contents.setWindowOpenHandler(({ url }) => {
        let allowed = false;
        try { allowed = ALLOWED_AUTH_PROTOCOLS.has(new URL(String(url)).protocol); } catch { allowed = false; }
        if (allowed && !settled) {
          try { win.loadURL(String(url)).catch(() => {}); } catch { /* e'tiborsiz */ }
        }
        return { action: 'deny' };
      });
    }

    win.on('closed', () => {
      finish({ ok: false, canceled: true, error: 'OAuth oynasi yopildi' });
    });

    timer = setTimeout(() => {
      finish({ ok: false, error: 'OAuth vaqti tugadi (5 daqiqa). Qayta urinib ko‘ring.' });
    }, Number(timeoutMs) > 0 ? Number(timeoutMs) : DEFAULT_TIMEOUT_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();

    try {
      const loaded = win.loadURL(authorizeUrl);
      if (loaded && typeof loaded.catch === 'function') {
        loaded.catch((error) => finish({ ok: false, error: `OAuth sahifasi ochilmadi: ${String(error?.message || error).slice(0, 160)}` }));
      }
    } catch (error) {
      finish({ ok: false, error: `OAuth sahifasi ochilmadi: ${String(error?.message || error).slice(0, 160)}` });
    }
  });
}

module.exports = {
  randomOAuthState,
  runInstagramOAuthWindow,
  DEFAULT_TIMEOUT_MS,
};
