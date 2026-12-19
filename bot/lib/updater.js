'use strict';
/**
 * Dasturning joriy va remote update manifestini tekshirish.
 * Manifest faqat HTTPS orqali olinadi; EXE yuklanishidan oldin SHA-256 tekshiriladi.
 * Bu modul desktop (app/main.js) va Telegram bot (bot/bot.js) uchun umumiy.
 */
const fs = require('fs');
const crypto = require('crypto');

const MAX_MANIFEST_BYTES = 64 * 1024;
const SHA256_RE = /^[0-9a-f]{64}$/i;
const DEFAULT_MANIFEST_URL = 'https://github.com/makhsudov-agent/makhsudov-ai-agent/releases/latest/download/update-manifest.json';

function str(v, n = 300) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').slice(0, n);
}

/** Semver-ga yaqin/version: 3.2.1, v3.2.1, 3.2.1-beta.1. Noto'g'ri qiymat null. */
function parseVersion(v) {
  const m = str(v, 80).trim().match(/^v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return {
    core: [Number(m[1]), Number(m[2]), Number(m[3] || 0)],
    pre: m[4] ? m[4].split('.') : [],
  };
}

/** -1 = a eski, 0 = teng, 1 = a yangi; noto'g'ri versiyada null. */
function compareVersions(a, b) {
  const x = parseVersion(a); const y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) {
    if (x.core[i] !== y.core[i]) return x.core[i] > y.core[i] ? 1 : -1;
  }
  if (!x.pre.length && !y.pre.length) return 0;
  if (!x.pre.length) return 1;
  if (!y.pre.length) return -1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]; const q = y.pre[i];
    if (p == null) return -1;
    if (q == null) return 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p); const qn = /^\d+$/.test(q);
    if (pn && qn) return Number(p) > Number(q) ? 1 : -1;
    if (pn !== qn) return pn ? -1 : 1;
    return p > q ? 1 : -1;
  }
  return 0;
}

function isNewerVersion(latest, current) {
  return compareVersions(latest, current) === 1;
}

function httpsUrl(v, { exe = false } = {}) {
  const s = str(v, 2000).trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || (exe && !/\.exe$/i.test(u.pathname))) return '';
    return u.toString();
  } catch { return ''; }
}

/** Remote JSON ni faqat kerak bo'lgan, xavfsiz maydonlarga cheklaydi. */
function cleanManifest(raw, currentVersion) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Update manifesti tuzilmasi noto‘g‘ri');
  const latestVersion = str(raw.latestVersion, 80).trim();
  if (!parseVersion(latestVersion)) throw new Error('Update manifestida yaroqli latestVersion yo‘q');
  const downloadUrl = httpsUrl(raw.downloadUrl, { exe: true });
  const releasesUrl = httpsUrl(raw.releasesUrl);
  if (str(raw.downloadUrl, 2000).trim() && !downloadUrl) throw new Error('Update EXE manzili HTTPS .exe bo‘lmaydi');
  if (str(raw.releasesUrl, 2000).trim() && !releasesUrl) throw new Error('Release manzili HTTPS bo‘lmaydi');
  const sha256 = SHA256_RE.test(str(raw.sha256, 80)) ? str(raw.sha256, 80).toLowerCase() : '';
  const assetBytes = Number.isFinite(Number(raw.assetBytes)) && Number(raw.assetBytes) >= 0 ? Math.floor(Number(raw.assetBytes)) : 0;
  return {
    latestVersion,
    currentVersion: str(currentVersion || raw.currentVersion, 80).trim(),
    releaseName: str(raw.releaseName, 160) || `Makhsudov AI Agent ${latestVersion}`,
    releaseDate: str(raw.releaseDate, 40),
    minAppVersion: str(raw.minAppVersion, 40),
    downloadUrl,
    releasesUrl,
    manifestUrl: httpsUrl(raw.manifestUrl),
    assetSize: str(raw.assetSize, 40),
    assetBytes,
    sha256,
    urgent: raw.urgent === true,
    changelog: (Array.isArray(raw.changelog) ? raw.changelog : []).slice(0, 20).map((x) => str(x, 300)).filter(Boolean),
  };
}

/** Cloud /api/update/manifest yoki to'g'ridan-to'g'ri HTTPS manifest manzili. */
async function fetchManifest({ baseUrl = '', manifestUrl = '', currentVersion = '', fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  const base = str(baseUrl, 2000).replace(/\/+$/, '');
  const url = str(manifestUrl, 2000).trim() || (base ? `${base}/api/update/manifest` : '');
  if (!httpsUrl(url)) throw new Error('Update manifest manzili HTTPS bo‘lmaydi yoki sozlanmagan');
  let res;
  try { res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) }); }
  catch { throw new Error('Update serveriga ulanib bo‘lmayapti'); }
  if (!res.ok) throw new Error(`Update manifesti HTTP ${res.status} qaytardi`);
  const declared = Number(res.headers && res.headers.get ? res.headers.get('content-length') : 0);
  if (declared > MAX_MANIFEST_BYTES) throw new Error('Update manifesti haddan tashqari katta');
  const text = await res.text();
  if (text.length > MAX_MANIFEST_BYTES) throw new Error('Update manifesti haddan tashqari katta');
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('Update manifesti JSON emas'); }
  return { ...cleanManifest(raw, currentVersion), manifestUrl: url, updateSource: 'remote' };
}

/** Yuklangan faylning SHA-256 ini manifest bilan solishtiradi. */
async function verifyFileSha256(file, expected) {
  if (!SHA256_RE.test(str(expected, 80))) return false;
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  const actual = hash.digest('hex');
  const a = Buffer.from(actual, 'hex'); const b = Buffer.from(str(expected, 80).toLowerCase(), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Manifest manba ketma-ketligi: birinchi muvaffaqiyatli remote manifest qaytadi. */
async function fetchManifestWithFallback({ candidates = [], currentVersion = '', fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  const seen = new Set();
  let lastError = '';
  for (const candidate of candidates) {
    const options = { ...(typeof candidate === 'string' ? { manifestUrl: candidate } : candidate), currentVersion, fetchImpl, timeoutMs };
    const key = JSON.stringify([options.manifestUrl || '', options.baseUrl || '']);
    if (seen.has(key)) continue;
    seen.add(key);
    try { return await fetchManifest(options); }
    catch (e) { lastError = e.message; }
  }
  throw new Error(lastError || 'Update manifesti sozlanmagan');
}

module.exports = { MAX_MANIFEST_BYTES, SHA256_RE, DEFAULT_MANIFEST_URL, str, parseVersion, compareVersions, isNewerVersion, httpsUrl, cleanManifest, fetchManifest, fetchManifestWithFallback, verifyFileSha256 };
