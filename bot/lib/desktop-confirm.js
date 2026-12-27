'use strict';

/** Qisqa TTL'li, bir martalik desktop/sidecar confirmation proof'lar. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_TTL_MS = 120000;
const MAX_TTL_MS = 300000;

function canonical(value) {
  if (value === undefined) return null;
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key]);
    return out;
  }
  return value;
}

function hashJson(value) {
  return crypto.createHash('sha256').update(JSON.stringify(canonical(value)), 'utf8').digest('hex');
}

function hashRawJson(raw) {
  return crypto.createHash('sha256').update(String(raw || ''), 'utf8').digest('hex');
}

function stringValue(value) {
  return value == null ? '' : String(value);
}

/** Panel request'i uchun main-process binding'i. Main va bot aynan shu funksiyani ishlatadi. */
function bindingForEndpoint(endpoint, body = {}) {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const account = stringValue(input.accountId || input.account || 'primary');
  let action = '';
  if (endpoint === '/api/live') action = `live:${stringValue(input.action || '')}`;
  else if (endpoint === '/api/calls') action = `calls:${stringValue(input.action || 'state')}`;
  else if (endpoint === '/api/accounts') action = `accounts:${stringValue(input.action || 'list')}`;
  else if (endpoint === '/api/account') {
    action = input.action === 'tools' ? `tools:${stringValue(input.tool || '')}` : `account:${stringValue(input.action || '')}`;
  } else action = `endpoint:${stringValue(endpoint)}`;
  const peer = stringValue(input.peer ?? input.user_id ?? input.accountId ?? input.account ?? '');
  return { account, peer, action, hash: hashJson(input) };
}

/** Sidecar'ga yuborilgan aniq body uchun binding. Raw JSON hashi cross-language farqsiz. */
function bindingForSidecar(pathname, body = {}, accountId = 'primary') {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  let action = stringValue(input.action || '');
  if (pathname === '/send') action = 'send';
  else if (pathname === '/edit') action = 'edit';
  else if (pathname === '/call') action = 'call';
  else if (pathname === '/hangup') action = 'hangup';
  else if (pathname === '/desk') action = stringValue(input.action || 'state');
  else if (pathname === '/live') action = stringValue(input.action || '');
  else if (pathname === '/tools') action = stringValue(input.action || '');
  else action = pathname.replace(/^\//, '');
  const peer = stringValue(input.peer ?? input.user_id ?? '');
  return { account: stringValue(accountId || 'primary'), peer, action };
}

function requiresSidecarConfirmation(pathname, body = {}) {
  const input = body && typeof body === 'object' ? body : {};
  if (pathname === '/send' || pathname === '/edit' || pathname === '/call' || pathname === '/hangup' || pathname === '/tools') return true;
  if (pathname === '/live') return !['stories', 'story_views'].includes(stringValue(input.action || '').toLowerCase());
  if (pathname === '/desk') return !['state', 'history', 'devices', 'frame'].includes(stringValue(input.action || 'state').toLowerCase());
  return false;
}

function encode(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decode(value) {
  return JSON.parse(Buffer.from(String(value || ''), 'base64url').toString('utf8'));
}

function signature(key, encoded) {
  return crypto.createHmac('sha256', String(key || '')).update(encoded, 'utf8').digest('base64url');
}

function safeSignatureEqual(a, b) {
  try {
    const left = Buffer.from(String(a || ''));
    const right = Buffer.from(String(b || ''));
    return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
  } catch { return false; }
}

function createProof({ key, binding, hash = '', ttlMs = DEFAULT_TTL_MS, now = Date.now(), nonce = '' } = {}) {
  if (!key) throw new Error('confirmation key kerak');
  const ttl = Math.max(1000, Math.min(MAX_TTL_MS, Number(ttlMs) || DEFAULT_TTL_MS));
  const issued = Number(now);
  const payload = {
    v: 1,
    nonce: String(nonce || crypto.randomBytes(24).toString('hex')),
    iat: issued,
    exp: issued + ttl,
    account: stringValue(binding?.account || 'primary'),
    peer: stringValue(binding?.peer || ''),
    action: stringValue(binding?.action || ''),
    hash: String(hash || binding?.hash || ''),
  };
  const encoded = encode(payload);
  return `${encoded}.${signature(key, encoded)}`;
}

function createEndpointProof(endpoint, body, key, options = {}) {
  const binding = bindingForEndpoint(endpoint, body);
  return createProof({ key, binding, hash: binding.hash, ...options });
}

function createSidecarProof(pathname, body, accountId, key, rawJson, options = {}) {
  const binding = bindingForSidecar(pathname, body, accountId);
  return createProof({ key, binding, hash: hashRawJson(rawJson), ...options });
}

function verifyProof(token, { key, binding, now = Date.now() } = {}) {
  try {
    const value = String(token || '');
    if (!key || value.length > 8192) return null;
    const parts = value.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    if (!safeSignatureEqual(parts[1], signature(key, parts[0]))) return null;
    const payload = decode(parts[0]);
    if (!payload || payload.v !== 1 || !/^[0-9a-f]{48,128}$/i.test(String(payload.nonce || ''))) return null;
    const exp = Number(payload.exp);
    const iat = Number(payload.iat);
    if (!Number.isFinite(exp) || !Number.isFinite(iat) || exp <= Number(now) || iat > Number(now) + 5000 || exp - iat > MAX_TTL_MS) return null;
    for (const field of ['account', 'peer', 'action']) {
      if (stringValue(payload[field]) !== stringValue(binding?.[field])) return null;
    }
    if (stringValue(payload.hash) !== stringValue(binding?.hash)) return null;
    return payload;
  } catch { return null; }
}

/** Disk-based atomic replay guard: marker O_CREAT|O_EXCL bilan bir marta yaratiladi. */
class ReplayStore {
  constructor(directory) { this.directory = String(directory || ''); }
  marker(nonce) {
    const hash = crypto.createHash('sha256').update(String(nonce || '')).digest('hex');
    return path.join(this.directory, `${hash}.used`);
  }
  prune(now = Date.now()) {
    if (!this.directory) return;
    let names = [];
    try { names = fs.readdirSync(this.directory); } catch { return; }
    for (const name of names) {
      if (!name.endsWith('.used')) continue;
      const file = path.join(this.directory, name);
      try {
        const exp = Number(fs.readFileSync(file, 'utf8'));
        if (Number.isFinite(exp) && exp <= Number(now)) fs.unlinkSync(file);
      } catch { /* concurrent cleanup */ }
    }
  }
  consume(nonce, expiresAt, now = Date.now()) {
    if (!this.directory || !nonce) return false;
    const exp = Number(expiresAt);
    if (!Number.isFinite(exp) || exp <= Number(now)) return false;
    this.prune(now);
    const marker = this.marker(nonce);
    try {
      fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
      const fd = fs.openSync(marker, 'wx', 0o600);
      try { fs.writeFileSync(fd, String(exp), 'utf8'); } finally { fs.closeSync(fd); }
      return true;
    } catch (error) {
      if (error.code !== 'EEXIST') return false;
      // Eski marker expired bo'lsa cleanup qilib bir marta qayta urinib ko'ramiz.
      try {
        const old = Number(fs.readFileSync(marker, 'utf8'));
        if (Number.isFinite(old) && old <= Number(now)) {
          fs.unlinkSync(marker);
          const fd = fs.openSync(marker, 'wx', 0o600);
          try { fs.writeFileSync(fd, String(exp), 'utf8'); } finally { fs.closeSync(fd); }
          return true;
        }
      } catch { /* another process won the race */ }
      return false;
    }
  }
}

module.exports = {
  DEFAULT_TTL_MS,
  MAX_TTL_MS,
  canonical,
  hashJson,
  hashRawJson,
  bindingForEndpoint,
  bindingForSidecar,
  requiresSidecarConfirmation,
  createProof,
  createEndpointProof,
  createSidecarProof,
  verifyProof,
  ReplayStore,
};
