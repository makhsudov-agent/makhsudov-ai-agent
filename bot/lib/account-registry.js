'use strict';
/**
 * Telegram account registry.
 *
 * Renderer faqat accountId yuboradi. sidecarUrl/secret/session renderer'dan
 * qabul qilinmaydi: ular trusted main-process registry'da saqlanadi.
 * Primary account eski CALL_* sozlamalari bilan backward compatible.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createDpapiStore } = require('./dpapi-store');

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const PRIMARY = 'primary';
const SETTING_DEFAULTS = {
  auto_reply: 'confirm', auto_call: false, call_mode: 'known', ai_context: false,
  voice_reply: false, groups: false, max_replies_minute: 5, reply_cooldown_ms: 30000,
  max_mb: 20, keep_days: 30, auto_reply_rules: [], auto_reply_blocked: [],
};
const BOOL_SETTINGS = new Set(['auto_call', 'ai_context', 'voice_reply', 'groups']);

function cleanSettings(value = {}) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const out = { ...SETTING_DEFAULTS };
  out.auto_reply = ['off', 'confirm', 'auto'].includes(String(input.auto_reply || '').toLowerCase()) ? String(input.auto_reply).toLowerCase() : 'confirm';
  out.call_mode = String(input.call_mode || 'known').toLowerCase() === 'all' ? 'all' : 'known';
  for (const key of BOOL_SETTINGS) out[key] = input[key] === undefined ? out[key] : input[key] === true;
  for (const [key, min, max] of [['max_replies_minute', 1, 20], ['reply_cooldown_ms', 0, 300000], ['max_mb', 1, 50], ['keep_days', 1, 365]]) {
    const number = Number(input[key]);
    out[key] = Number.isFinite(number) && input[key] !== undefined && input[key] !== '' ? Math.max(min, Math.min(max, number)) : out[key];
  }
  out.auto_reply_rules = Array.isArray(input.auto_reply_rules) ? input.auto_reply_rules.slice(0, 100).map((rule, index) => ({
    id: String(rule?.id || `rule-${index + 1}`).slice(0, 80),
    peer: String(rule?.peer || '').trim().slice(0, 80),
    keywords: Array.isArray(rule?.keywords) ? rule.keywords.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 20).map((x) => x.slice(0, 100)) : [],
    text: String(rule?.text || '').slice(0, 1000),
    mode: ['off', 'confirm', 'auto'].includes(String(rule?.mode || '').toLowerCase()) ? String(rule.mode).toLowerCase() : 'confirm',
    enabled: rule?.enabled !== false,
  })).filter((rule) => (!rule.peer || /^\d{5,15}$/.test(rule.peer)) && (rule.peer || rule.keywords.length)) : [];
  out.auto_reply_blocked = Array.isArray(input.auto_reply_blocked) ? [...new Set(input.auto_reply_blocked.map((x) => String(x || '').trim()).filter((x) => /^\d{5,15}$/.test(x)))].slice(0, 500) : [];
  return out;
}

function cleanId(value) {
  const id = String(value || '').trim();
  return ID_RE.test(id) ? id : '';
}
function cleanName(value, fallback = 'Telegram hisobi') {
  return String(value || fallback).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback;
}
function sessionBase(value) {
  return String(value || '').trim().replace(/\.session$/i, '');
}
function sameSession(a, b) {
  const left = path.resolve(String(a || ''));
  const right = path.resolve(String(b || ''));
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}
function localUrl(value) {
  try {
    const u = new URL(String(value || ''));
    if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(u.hostname) || !u.port) return '';
    if (u.username || u.password || u.pathname !== '/' || u.search || u.hash) return '';
    return `http://${u.hostname}:${u.port}`;
  } catch { return ''; }
}
function publicAccount(account, hasSession = false) {
  if (!account) return null;
  return {
    id: account.id, name: account.name, primary: !!account.primary,
    enabled: account.enabled !== false, ownerId: Number(account.ownerId) || 0,
    ghostEnabled: account.ghostEnabled === true,
    settings: cleanSettings(account.settings),
    hasSession: !!hasSession, configured: !!account.configured,
  };
}

function createAccountRegistry({ dataDir, cfg = {}, filePath = '', now = Date.now, random = crypto, secureStore } = {}) {
  if (!dataDir) throw new Error('dataDir kerak');
  const file = filePath || path.join(dataDir, 'telegram-accounts.json');
  const store = secureStore === undefined ? createDpapiStore() : secureStore;
  const canProtect = !!(store && store.available !== false && typeof store.protect === 'function' && typeof store.unprotect === 'function');
  // Electron main process va bot process alohida ishlaydi. Cache ishlatmaymiz:
  // registry faylini har so'rovda qayta o'qiymiz: yangi
  // account main'dan yaratilsa ham bot uni darhol ko'radi.

  function primary() {
    const explicit = sessionBase(cfg.CALL_SESSION || '');
    const runtime = path.join(dataDir, 'call', 'kibriddin_call');
    const source = path.join(__dirname, '..', 'call', 'kibriddin_call');
    const session = explicit || (fs.existsSync(`${source}.session`) ? source : runtime);
    return {
      id: PRIMARY, name: cleanName(cfg.ACCOUNT_NAME, 'Agent hisobi'), primary: true, enabled: true,
      session, sidecarUrl: localUrl(cfg.CALL_SIDECAR_URL) || 'http://127.0.0.1:8791',
      secret: String(cfg.CALL_SECRET || ''), ownerId: Number(cfg.OWNER_ID) || 0,
      configured: !!(cfg.TG_API_ID && cfg.TG_API_HASH),
    };
  }

  function read() {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    if (!raw.trim()) return [];
    let value;
    try { value = JSON.parse(raw); }
    catch { throw new Error("Account registry JSON o'qib bo'lmadi; fayl o'chirilmadi"); }
    if (value && value.encrypted === true) {
      if (!canProtect || typeof value.data !== 'string') {
        throw new Error("Encrypted account registry DPAPI/secure store bilan ochib bo'lmadi");
      }
      try { value = JSON.parse(store.unprotect(value.data)); }
      catch { throw new Error("Account registry maxfiylikni ochib bo'lmadi; accountlar saqlanmoqda"); }
    }
    const rows = Array.isArray(value) ? value : value?.accounts;
    return Array.isArray(rows) ? rows.filter((row) => row && cleanId(row.id) && row.id !== PRIMARY).map((row) => ({
      id: cleanId(row.id), name: cleanName(row.name), primary: false,
      session: sessionBase(row.session), sidecarUrl: localUrl(row.sidecarUrl),
      secret: String(row.secret || ''), ownerId: Number(row.ownerId) || 0,
      enabled: row.enabled !== false, configured: row.configured !== false,
      ghostEnabled: row.ghostEnabled === true,
      settings: cleanSettings(row.settings),
      createdAt: Number(row.createdAt) || now(),
    })).filter((row) => row.session && row.sidecarUrl && row.secret) : [];
  }

  function write(rows) {
    const value = Array.isArray(rows) ? rows : read();
    const payload = JSON.stringify({ version: 2, accounts: value });
    let envelope;
    if (canProtect) {
      let encrypted;
      try { encrypted = store.protect(payload); }
      catch { throw new Error("Account registry DPAPI/secure store bilan saqlanmadi; plaintext fallback ishlatilmadi"); }
      envelope = { version: 2, encrypted: true, data: encrypted };
    } else {
      // Non-Windows development fallback. Windows never silently falls back
      // when DPAPI is configured but fails.
      envelope = { version: 1, accounts: value };
    }
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
    try { fs.chmodSync(file, 0o600); } catch { /* Windows'ta best effort */ }
  }

  function hasSession(account) {
    if (!account?.session) return false;
    try { return fs.existsSync(`${account.session}.session`); } catch { return false; }
  }

  function list() {
    const first = primary();
    return [publicAccount(first, hasSession(first)), ...read().map((row) => publicAccount(row, hasSession(row)))];
  }

  function get(id = PRIMARY) {
    if (id === undefined || id === null || id === '') return primary();
    const key = cleanId(id);
    if (!key) return null;
    if (key === PRIMARY) return primary();
    return read().find((row) => row.id === key) || null;
  }

  function resolve(body = {}) {
    const raw = body && typeof body === 'object' ? (body.accountId ?? body.account) : PRIMARY;
    if (raw !== undefined && raw !== null && raw !== '' && typeof raw !== 'string' && typeof raw !== 'number') {
      const error = new Error('accountId noto\'g\'ri formatda');
      error.code = 'invalid_account';
      throw error;
    }
    const id = raw === undefined || raw === null || raw === '' ? PRIMARY : cleanId(raw);
    if (!id) {
      const error = new Error('accountId noto\'g\'ri formatda');
      error.code = 'invalid_account';
      throw error;
    }
    const account = get(id);
    if (!account) {
      const error = new Error(`Noma'lum Telegram account: ${id}`);
      error.code = 'unknown_account';
      throw error;
    }
    return account;
  }

  function allocatePort() {
    const used = new Set([8791, Number(String(primary().sidecarUrl).split(':').pop()) || 0, ...read().map((row) => Number(String(row.sidecarUrl).split(':').pop()) || 0)]);
    for (let port = 8801; port <= 8899; port += 1) if (!used.has(port)) return port;
    throw new Error('Boshlab bo\'ladigan account port topilmadi');
  }

  function add({ id = '', name = '', session = '', sidecarUrl = '', secret = '', ownerId = 0 } = {}) {
    const key = cleanId(id) || `acc-${now().toString(36)}-${random.randomBytes(3).toString('hex')}`;
    if (get(key)) throw new Error('Bu account ID allaqachon mavjud');
    const base = sessionBase(session);
    if (!path.isAbsolute(base) || base.includes('..')) throw new Error('Session yo\'li absolute va xavfsiz bo\'lishi kerak');
    const url = localUrl(sidecarUrl) || `http://127.0.0.1:${allocatePort()}`;
    if (read().some((row) => row.sidecarUrl === url || sameSession(row.session, base))) throw new Error('Bu session yoki port allaqachon band');
    const row = {
      id: key, name: cleanName(name, key), primary: false, session: base, sidecarUrl: url,
      secret: String(secret || random.randomBytes(32).toString('hex')), ownerId: Number(ownerId) || 0,
      enabled: true, configured: true, settings: cleanSettings(), createdAt: now(),
    };
    if (row.secret.length < 16) throw new Error('Sidecar secret yetarli emas');
    const rows = read();
    rows.push(row);
    write(rows);
    return row;
  }

  function create({ name = '', ownerId = 0 } = {}) {
    const id = `acc-${now().toString(36)}-${random.randomBytes(3).toString('hex')}`;
    const session = path.join(dataDir, 'accounts', id, 'session');
    fs.mkdirSync(path.dirname(session), { recursive: true, mode: 0o700 });
    return add({ id, name, session, ownerId });
  }

  function update(id, patch = {}) {
    const key = cleanId(id);
    if (!key || key === PRIMARY) throw new Error('Primary account registry orqali o\'zgartirilmaydi');
    const rows = read();
    const row = rows.find((item) => item.id === key);
    if (!row) throw new Error('Account topilmadi');
    if (patch.name !== undefined) row.name = cleanName(patch.name, row.name);
    if (patch.enabled !== undefined) row.enabled = !!patch.enabled;
    if (patch.ownerId !== undefined) row.ownerId = Math.max(0, Number(patch.ownerId) || 0);
    if (patch.ghostEnabled !== undefined) row.ghostEnabled = patch.ghostEnabled === true;
    if (patch.settings !== undefined) row.settings = cleanSettings({ ...row.settings, ...patch.settings });
    write(rows);
    return row;
  }

  function remove(id) {
    const key = cleanId(id);
    if (!key || key === PRIMARY) throw new Error('Primary account o\'chirildishi mumkin emas');
    const rows = read();
    const index = rows.findIndex((row) => row.id === key);
    if (index < 0) throw new Error('Account topilmadi');
    const [row] = rows.splice(index, 1);
    write(rows);
    return row;
  }

  return { PRIMARY, file, primary, list, get, resolve, create, add, update, remove, hasSession, publicAccount };
}

module.exports = { createAccountRegistry, cleanId, cleanSettings, localUrl, sessionBase };
