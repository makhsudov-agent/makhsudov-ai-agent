/**
 * Rasmiy Instagram Graph API uchun renderer'dan mustaqil desktop service.
 *
 * Access token faqat main process'da qoladi. Media Graph'ning vaqtinchalik
 * CDN havolasiga bog'liq bo'lmasin deb, ruxsat etilgan formatlar lokal media keshiga
 * oqimli yoziladi. Renderer hech qanday lokal fayl papkasi yoki token olmaydi.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const mediaProtocol = require('./media-protocol');

const DEFAULT_GRAPH_VERSION = 'v22.0';
// Katta video/rasmlar uchun oqimli yoziladi; cheksiz disk to'ldirishdan saqlanadi.
const MAX_ARCHIVE_BYTES = 500 * 1024 * 1024;
const MAX_ARCHIVE_TOTAL_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const KEY = /^[0-9a-f]{32}$/;
const PROFILE_FIELDS = 'id,username,name,biography,profile_picture_url,followers_count,follows_count,media_count';
const MEDIA_FIELDS = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count,children{id,media_type,media_url,thumbnail_url}';
const STORY_FIELDS = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp';
const COMMENT_FIELDS = 'id,text,timestamp,username,like_count,hidden,replies.limit(10){id,text,timestamp,username,like_count}';

// Instagram API with Instagram Login (Business Login) va Unified Login (Facebook Login for Business).
const AUTH_MODES = ['manual', 'instagram_login', 'unified_login'];
const INSTAGRAM_OAUTH_SCOPES = [
  'instagram_business_basic',
  'instagram_business_manage_comments',
  'instagram_business_content_publish',
  'instagram_business_manage_insights',
  'instagram_business_manage_messages',
];
const TOKEN_REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_MIN_REFRESH_AGE_MS = 24 * 60 * 60 * 1000;
const PRIVATE_REPLY_MAX_CHARS = 1000;
const MAX_MESSAGE_ARCHIVE_ROWS = 500;

const SUPPORTED = [
  'profile',
  'media:list',
  'media:carousel',
  'stories:list',
  'insights:account',
  'insights:media',
  'media:publish:url',
  'media:publish:reels',
  'media:publish:stories',
  'media:publish:carousel',
  'comments:list',
  'comments:create',
  'comments:reply',
  'comments:hide',
  'comments:delete',
  'messages:private_reply',
];
const LOCAL_SUPPORTED = [
  'media:archive',
  'media:archive:story',
  'media:archive:carousel',
  'media:archive:delete',
  'media:archive:reveal',
  'video:playback',
  'drafts:local',
  'appearance:local',
  'messages:outbox:local',
];
const UNSUPPORTED = [
  'direct_messages',
  'instagram_calls',
  'reels_specific_effects',
  'deleted_messages_recovery',
  'view_once_bypass',
  'ghost_read_receipts',
];

const PUBLISH_TYPES = new Set(['IMAGE', 'VIDEO', 'REELS', 'STORIES', 'CAROUSEL']);

// Main process ichida bir xil archive.json fayliga parallel yozishlarni navbatlaydi.
const archiveLocks = new Map();

function withArchiveLock(lockKey, task) {
  const prev = archiveLocks.get(lockKey) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  // tracked faqat navbatni saqlash uchun; xato next orqali chaqiruvchiga qaytadi.
  const tracked = next.catch(() => {}).finally(() => {
    if (archiveLocks.get(lockKey) === tracked) archiveLocks.delete(lockKey);
  });
  archiveLocks.set(lockKey, tracked);
  return next;
}

function text(value, max = 300) {
  return String(value ?? '').replace(/[\r\n\0]/g, ' ').trim().slice(0, max);
}

function multilineText(value, max = 2200) {
  return String(value ?? '').replace(/\r\n/g, '\n').replace(/\0/g, '').trim().slice(0, max);
}

function id(value, label = 'ID') {
  const clean = text(value, 160);
  if (!/^[A-Za-z0-9_.-]+$/.test(clean)) throw new Error(`${label} noto'g'ri formatda`);
  return clean;
}

function isPrivateIp(host) {
  const bare = String(host || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (!bare) return true;
  if (bare === 'localhost' || bare.endsWith('.localhost') || bare.endsWith('.local')) return true;
  const family = net.isIP(bare);
  if (family === 4) {
    const parts = bare.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    if (bare === '::' || bare === '::1') return true;
    if (bare.startsWith('fc') || bare.startsWith('fd')) return true;
    if (/^fe[89ab]/.test(bare)) return true;
    if (bare.startsWith('::ffff:')) return isPrivateIp(bare.slice(7));
    return false;
  }
  return false;
}

function httpsUrl(value, label = 'Havola') {
  let parsed;
  try { parsed = new URL(String(value || '')); }
  catch { throw new Error(`${label} noto'g'ri URL`); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error(`${label} faqat parolsiz HTTPS manzili bo'lishi kerak`);
  }
  return parsed.toString();
}

function publicHttpsUrl(value, label = 'Havola') {
  const safe = httpsUrl(value, label);
  const parsed = new URL(safe);
  if (isPrivateIp(parsed.hostname)) {
    throw new Error(`${label} ichki yoki lokal manzil bo'lishi mumkin emas`);
  }
  return safe;
}

function graphVersion(value) {
  const clean = text(value, 20) || DEFAULT_GRAPH_VERSION;
  if (!/^v\d+\.\d+$/.test(clean)) throw new Error('Instagram Graph versiyasi noto’g’ri (masalan: v22.0)');
  return clean;
}

function normalizeAuthMode(value) {
  const clean = text(value, 40).toLowerCase();
  return AUTH_MODES.includes(clean) ? clean : 'manual';
}

function oauthId(value, label) {
  const clean = text(value, 100);
  if (!clean || !/^[A-Za-z0-9_.-]+$/.test(clean)) throw new Error(`${label} noto'g'ri yoki bo'sh`);
  return clean;
}

function oauthRedirectUri(value) {
  return httpsUrl(text(value, 600), 'OAuth Redirect URI');
}

function oauthScopes(value) {
  const custom = text(value, 400).split(/[\s,]+/).map((part) => part.trim()).filter(Boolean);
  const list = custom.length ? custom : INSTAGRAM_OAUTH_SCOPES.slice();
  if (list.length > 15 || list.some((scope) => !/^[a-z][a-z0-9_]{2,63}$/.test(scope))) {
    throw new Error("Instagram OAuth scope ro'yxati noto'g'ri");
  }
  return [...new Set(list)];
}

function config(env = {}) {
  const authMode = normalizeAuthMode(env.INSTAGRAM_AUTH_MODE);
  return {
    token: text(env.INSTAGRAM_ACCESS_TOKEN, 4096),
    accountId: text(env.INSTAGRAM_BUSINESS_ACCOUNT_ID || env.INSTAGRAM_USER_ID, 160),
    appId: text(env.INSTAGRAM_APP_ID, 100),
    appSecret: text(env.INSTAGRAM_APP_SECRET, 200),
    graphVersion: graphVersion(env.INSTAGRAM_GRAPH_VERSION),
    authMode,
    host: authMode === 'instagram_login' ? 'graph.instagram.com' : 'graph.facebook.com',
    redirectUri: text(env.INSTAGRAM_OAUTH_REDIRECT_URI, 600),
    configId: text(env.INSTAGRAM_CONFIG_ID, 100),
    scopes: text(env.INSTAGRAM_OAUTH_SCOPES, 400),
    clientBusinessId: text(env.INSTAGRAM_CLIENT_BUSINESS_ID, 100),
    systemUserId: text(env.INSTAGRAM_SYSTEM_USER_ID, 100),
    tokenExpiresAt: text(env.INSTAGRAM_TOKEN_EXPIRES_AT, 40),
    tokenUpdatedAt: text(env.INSTAGRAM_TOKEN_UPDATED_AT, 40),
  };
}

function publicStatus(env = {}) {
  const rawVersion = text(env.INSTAGRAM_GRAPH_VERSION, 20) || DEFAULT_GRAPH_VERSION;
  let validVersion = DEFAULT_GRAPH_VERSION;
  let graphVersionValid = true;
  let graphVersionError = '';
  try { validVersion = graphVersion(rawVersion); }
  catch (error) {
    graphVersionValid = false;
    graphVersionError = error.message;
  }
  const token = text(env.INSTAGRAM_ACCESS_TOKEN, 4096);
  const accountId = text(env.INSTAGRAM_BUSINESS_ACCOUNT_ID || env.INSTAGRAM_USER_ID, 160);
  const appId = text(env.INSTAGRAM_APP_ID, 100);
  const appSecret = text(env.INSTAGRAM_APP_SECRET, 200);
  const authMode = normalizeAuthMode(env.INSTAGRAM_AUTH_MODE);
  const hasAuthMode = Boolean(text(env.INSTAGRAM_AUTH_MODE, 40));
  const redirectUri = text(env.INSTAGRAM_OAUTH_REDIRECT_URI, 600);
  const configId = text(env.INSTAGRAM_CONFIG_ID, 100);
  let scopes = INSTAGRAM_OAUTH_SCOPES.slice();
  let scopesValid = true;
  try { scopes = oauthScopes(env.INSTAGRAM_OAUTH_SCOPES); } catch { scopesValid = false; }
  let oauthReady = false;
  if (graphVersionValid && scopesValid && authMode !== 'manual' && appId && appSecret && redirectUri) {
    try {
      oauthId(appId, 'Meta App ID');
      oauthRedirectUri(redirectUri);
      if (authMode === 'unified_login') oauthId(configId, 'Unified Login Configuration ID (config_id)');
      oauthReady = true;
    } catch { /* noto'g'ri OAuth sozlamalari: oauthReady false qoladi */ }
  }
  const tokenExpiresAtRaw = text(env.INSTAGRAM_TOKEN_EXPIRES_AT, 40);
  const tokenUpdatedAtRaw = text(env.INSTAGRAM_TOKEN_UPDATED_AT, 40);
  const now = Date.now();
  const expiresMs = Date.parse(tokenExpiresAtRaw);
  const updatedMs = Date.parse(tokenUpdatedAtRaw);
  const tokenHasExpiry = Boolean(token && Number.isFinite(expiresMs));
  const tokenExpired = Boolean(tokenHasExpiry && expiresMs <= now);
  const tokenRefreshDue = Boolean(tokenHasExpiry && !tokenExpired && expiresMs - now <= TOKEN_REFRESH_WINDOW_MS);
  const clientBusinessId = text(env.INSTAGRAM_CLIENT_BUSINESS_ID, 100);
  const systemUserId = text(env.INSTAGRAM_SYSTEM_USER_ID, 100);
  const canRefresh = Boolean(token) && (
    authMode === 'instagram_login'
    || Boolean(authMode === 'unified_login' && appSecret && clientBusinessId && systemUserId)
  );
  return {
    configured: Boolean(token && accountId && graphVersionValid),
    hasToken: Boolean(token),
    hasAccountId: Boolean(accountId),
    hasAppId: Boolean(appId),
    hasAppSecret: Boolean(appSecret),
    accountId,
    graphVersion: graphVersionValid ? validVersion : rawVersion,
    graphVersionValid,
    graphVersionError,
    authMode,
    hasAuthMode,
    apiHost: authMode === 'instagram_login' ? 'graph.instagram.com' : 'graph.facebook.com',
    redirectUri,
    configId,
    hasConfigId: Boolean(configId),
    scopes,
    oauthReady,
    tokenExpiresAt: tokenHasExpiry ? new Date(expiresMs).toISOString() : '',
    tokenUpdatedAt: Number.isFinite(updatedMs) ? new Date(updatedMs).toISOString() : '',
    tokenExpired,
    tokenRefreshDue,
    canRefresh,
    supported: SUPPORTED,
    local: LOCAL_SUPPORTED,
    unsupported: UNSUPPORTED,
    archiveMaxBytes: MAX_ARCHIVE_BYTES,
    archiveMaxTotalBytes: MAX_ARCHIVE_TOTAL_BYTES,
  };
}

function buildOAuthAuthorizeUrl(env = {}, state = '') {
  const c = config(env);
  if (c.authMode === 'manual') {
    throw new Error('OAuth uchun Instagram Login yoki Unified Login rejimini tanlang');
  }
  const redirectUri = oauthRedirectUri(c.redirectUri);
  const appId = oauthId(c.appId, 'Meta App ID');
  const cleanState = text(state, 200);
  if (c.authMode === 'instagram_login') {
    const url = new URL('https://www.instagram.com/oauth/authorize');
    url.searchParams.set('client_id', appId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', oauthScopes(c.scopes).join(','));
    if (cleanState) url.searchParams.set('state', cleanState);
    return url.toString();
  }
  const configId = oauthId(c.configId, 'Unified Login Configuration ID (config_id)');
  if (!c.appSecret) throw new Error('Meta App Secret .env faylida sozlanmagan');
  const url = new URL('https://www.facebook.com/dialog/oauth');
  url.searchParams.set('client_id', appId);
  url.searchParams.set('config_id', configId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('display', 'popup');
  url.searchParams.set('prompt', 'login');
  if (cleanState) url.searchParams.set('state', cleanState);
  return url.toString();
}

function parseOAuthRedirect(redirectUri, targetUrl) {
  const empty = { matched: false, code: '', state: '', error: '', errorDescription: '' };
  let expected;
  let actual;
  try {
    expected = new URL(oauthRedirectUri(redirectUri));
    actual = new URL(String(targetUrl || ''));
  } catch { return empty; }
  if (expected.origin !== actual.origin) return empty;
  const normalizePath = (pathname) => pathname.replace(/\/+$/, '') || '/';
  if (normalizePath(expected.pathname) !== normalizePath(actual.pathname)) return empty;
  const params = actual.searchParams;
  const code = text(params.get('code') || '', 2048).replace(/#_$/, '');
  const error = text(params.get('error') || '', 120);
  const state = text(params.get('state') || '', 200);
  const errorDescription = text(params.get('error_description') || params.get('error_message') || '', 300);
  return {
    matched: Boolean(code || error || state),
    code,
    state,
    error,
    errorDescription,
  };
}

function oauthResultEnv(result = {}) {
  const updates = {};
  if (result.token) updates.INSTAGRAM_ACCESS_TOKEN = text(result.token, 4096);
  if (result.accountId) updates.INSTAGRAM_BUSINESS_ACCOUNT_ID = text(result.accountId, 160);
  if (AUTH_MODES.includes(result.mode) && result.mode !== 'manual') updates.INSTAGRAM_AUTH_MODE = result.mode;
  if ('tokenExpiresAt' in result) updates.INSTAGRAM_TOKEN_EXPIRES_AT = result.tokenExpiresAt ? text(result.tokenExpiresAt, 40) : '';
  if ('tokenUpdatedAt' in result) updates.INSTAGRAM_TOKEN_UPDATED_AT = result.tokenUpdatedAt ? text(result.tokenUpdatedAt, 40) : '';
  if (result.clientBusinessId) updates.INSTAGRAM_CLIENT_BUSINESS_ID = text(result.clientBusinessId, 100);
  if (result.systemUserId) updates.INSTAGRAM_SYSTEM_USER_ID = text(result.systemUserId, 100);
  return updates;
}

function refreshResultEnv(result = {}) {
  const updates = {};
  if (result.token) updates.INSTAGRAM_ACCESS_TOKEN = text(result.token, 4096);
  if ('tokenExpiresAt' in result) updates.INSTAGRAM_TOKEN_EXPIRES_AT = result.tokenExpiresAt ? text(result.tokenExpiresAt, 40) : '';
  if ('tokenUpdatedAt' in result) updates.INSTAGRAM_TOKEN_UPDATED_AT = result.tokenUpdatedAt ? text(result.tokenUpdatedAt, 40) : '';
  return updates;
}

function shouldAutoRefresh(status = {}, now = Date.now()) {
  if (!status || !status.hasToken || !status.canRefresh || !status.tokenRefreshDue || status.tokenExpired) return false;
  const updatedMs = Date.parse(status.tokenUpdatedAt || '');
  if (Number.isFinite(updatedMs) && now - updatedMs < TOKEN_MIN_REFRESH_AGE_MS) return false;
  return true;
}

function mimeFromUrl(value) {
  try {
    const ext = path.extname(new URL(value).pathname).toLowerCase();
    return ({
      '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
      '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
      '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
    })[ext] || '';
  } catch { return ''; }
}

function safeMime(value, source = '') {
  let mime = text(value, 100).toLowerCase().split(';')[0];
  if (!mime || mime === 'application/octet-stream') mime = mimeFromUrl(source);
  if (mime === 'image/jpg') mime = 'image/jpeg';
  if (mime === 'video/x-m4v' || mime === 'video/quicktime') mime = 'video/mp4';
  const safe = mediaProtocol.safeType(mime);
  if (!/^(image|video|audio)\//.test(safe) || safe === 'image/svg+xml') {
    throw new Error('Faqat rasm, video yoki audio formatlarga ruxsat berilgan');
  }
  return safe;
}

function extensionFor(mime) {
  return ({
    'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
    'video/mp4': '.mp4', 'video/webm': '.webm', 'audio/mpeg': '.mp3',
    'audio/mp4': '.m4a', 'audio/wav': '.wav', 'audio/ogg': '.ogg',
  })[mime] || '';
}

function archiveName(name, mime) {
  const base = mediaProtocol.saveName(text(name, 120) || `instagram${extensionFor(mime)}`);
  return path.extname(base) ? base : `${base}${extensionFor(mime)}`;
}

function publicError(error, secret = '') {
  let message = text(String(error?.message || error || 'Instagram API xatosi'), 400);
  const secrets = (Array.isArray(secret) ? secret : [secret]).map((value) => String(value || '').trim()).filter(Boolean);
  for (const value of secrets) message = message.split(value).join('[redacted]');
  return message
    .replace(/access_token=[^&\s]+/gi, 'access_token=[redacted]')
    .replace(/client_secret=[^&\s]+/gi, 'client_secret=[redacted]')
    .replace(/appsecret_proof=[^&\s]+/gi, 'appsecret_proof=[redacted]')
    .replace(/Bearer\s+[^\s,;]+/gi, 'Bearer [redacted]');
}

function apiErrorMessage(json, status) {
  if (!json || typeof json !== 'object') return `Instagram API xatosi (${status})`;
  if (json.error) {
    if (typeof json.error === 'string') return json.error;
    if (json.error.message) return String(json.error.message);
  }
  return String(json.error_message || json.error_description || json.message || `Instagram API xatosi (${status})`);
}

function nextCursorFrom(result) {
  let nextCursor = text(result?.paging?.cursors?.after, 512);
  if (!nextCursor && result?.paging?.next) {
    try { nextCursor = text(new URL(result.paging.next).searchParams.get('after'), 512); }
    catch { nextCursor = ''; }
  }
  return nextCursor;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractInsightValue(metric) {
  if (!metric || typeof metric !== 'object') return 0;
  if (metric.total_value && typeof metric.total_value.value === 'number') return metric.total_value.value;
  if (Array.isArray(metric.values) && metric.values.length) {
    const last = metric.values[metric.values.length - 1];
    if (typeof last?.value === 'number') return last.value;
    if (last?.value && typeof last.value === 'object') {
      return Object.values(last.value).reduce((sum, item) => sum + (Number(item) || 0), 0);
    }
  }
  return 0;
}

function normalizeInsights(result) {
  const rows = Array.isArray(result?.data) ? result.data : [];
  return rows.map((row) => ({
    name: text(row?.name, 80),
    title: text(row?.title || row?.name, 120),
    description: text(row?.description, 260),
    period: text(row?.period, 40),
    value: extractInsightValue(row),
  }));
}

class InstagramService {
  constructor({ dataDir, env = {}, fetchImpl = null, sleepImpl = null } = {}) {
    if (!dataDir) throw new Error('Instagram dataDir kerak');
    this.dataDir = path.resolve(dataDir);
    this.env = env && typeof env === 'object' ? env : {};
    this.fetch = fetchImpl || globalThis.fetch;
    this.sleep = sleepImpl || sleep;
    if (typeof this.fetch !== 'function') throw new Error('Fetch funksiyasi mavjud emas');
  }

  get archiveFile() { return path.join(this.dataDir, 'instagram', 'archive.json'); }
  get messagesFile() { return path.join(this.dataDir, 'instagram', 'messages.json'); }

  status() { return publicStatus(this.env); }

  async requestJson(url, { method = 'GET', headers = {}, body = null, timeout = 20000 } = {}) {
    const init = { method, headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeout) };
    if (body !== null && body !== undefined) {
      init.body = body;
      if (!init.headers['content-type']) init.headers['content-type'] = 'application/json';
    }
    let response;
    try { response = await this.fetch(url, init); }
    catch (error) { throw new Error(`Instagram API'ga ulanib bo'lmadi: ${publicError(error)}`); }
    const raw = await response.text();
    let json = {};
    try { json = raw ? JSON.parse(raw) : {}; }
    catch { throw new Error(`Instagram API noto'g'ri javob qaytardi (${response.status})`); }
    if (!response.ok || json.error || json.error_type || json.error_message) {
      throw new Error(apiErrorMessage(json, response.status));
    }
    return json;
  }

  async oauthRequest(url, options, secrets = []) {
    try { return await this.requestJson(url, options); }
    catch (error) { throw new Error(publicError(error, secrets)); }
  }

  async graph(endpoint, { method = 'GET', query = {}, body = null } = {}) {
    const c = config(this.env);
    if (!c.token) throw new Error("Instagram access token .env faylida sozlanmagan");
    if (!c.accountId) throw new Error('Instagram Business/Creator account ID sozlanmagan');
    const cleanEndpoint = String(endpoint || '').replace(/^\/+/, '');
    if (!cleanEndpoint || /[\r\n]/.test(cleanEndpoint)) throw new Error('Instagram API manzili noto’g‘ri');
    const url = new URL(`https://${c.host}/${c.graphVersion}/${cleanEndpoint}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    }
    // Instagram API with Instagram Login hujjatlarida access_token query parametri ishlatiladi.
    if (c.authMode === 'instagram_login') url.searchParams.set('access_token', c.token);
    const headers = { accept: 'application/json', authorization: `Bearer ${c.token}` };
    const init = { method, headers, signal: AbortSignal.timeout(20000) };
    if (body !== null) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let response;
    try { response = await this.fetch(url, init); }
    catch (error) { throw new Error(`Instagram API'ga ulanib bo'lmadi: ${publicError(error, [c.token, c.appSecret])}`); }
    const raw = await response.text();
    let json = {};
    try { json = raw ? JSON.parse(raw) : {}; }
    catch { throw new Error(`Instagram API noto'g'ri javob qaytardi (${response.status})`); }
    if (!response.ok || json.error) {
      const message = json?.error?.message || `Instagram API xatosi (${response.status})`;
      throw new Error(publicError(message, [c.token, c.appSecret]));
    }
    return json;
  }

  async verify() {
    const status = this.status();
    if (!status.graphVersionValid) throw new Error(status.graphVersionError);
    if (!status.configured) throw new Error('Access token va Business/Creator account ID kerak');
    const profile = await this.profile();
    return { status, profile };
  }

  oauthAuthorizeUrl({ state = '' } = {}) {
    return buildOAuthAuthorizeUrl(this.env, state);
  }

  async exchangeOAuthCode(code) {
    const c = config(this.env);
    const cleanCode = text(code, 2048).replace(/#_$/, '');
    if (!cleanCode) throw new Error('OAuth authorization code bo‘sh');
    const redirectUri = oauthRedirectUri(c.redirectUri);
    const appId = oauthId(c.appId, 'Meta App ID');
    if (!c.appSecret) throw new Error('Meta App Secret .env faylida sozlanmagan');
    const now = Date.now();
    const tokenUpdatedAt = new Date(now).toISOString();
    const secrets = [c.appSecret, cleanCode];
    const expiryFrom = (seconds) => {
      const value = Number(seconds);
      return Number.isFinite(value) && value > 0 ? new Date(now + value * 1000).toISOString() : '';
    };

    if (c.authMode === 'instagram_login') {
      const form = new URLSearchParams({
        client_id: appId,
        client_secret: c.appSecret,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        code: cleanCode,
      });
      const shortJson = await this.oauthRequest('https://api.instagram.com/oauth/access_token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      }, secrets);
      const first = Array.isArray(shortJson.data) ? shortJson.data[0] : (shortJson.data || shortJson);
      const shortToken = text(first?.access_token, 4096);
      if (!shortToken) throw new Error('Instagram OAuth qisqa muddatli token qaytarmadi');
      secrets.push(shortToken);
      const longUrl = new URL('https://graph.instagram.com/access_token');
      longUrl.searchParams.set('grant_type', 'ig_exchange_token');
      longUrl.searchParams.set('client_secret', c.appSecret);
      longUrl.searchParams.set('access_token', shortToken);
      const longJson = await this.oauthRequest(longUrl.toString(), {}, secrets);
      const token = text(longJson.access_token || shortToken, 4096);
      secrets.push(token);
      const meUrl = new URL(`https://graph.instagram.com/${c.graphVersion}/me`);
      meUrl.searchParams.set('fields', 'user_id,username');
      meUrl.searchParams.set('access_token', token);
      const meJson = await this.oauthRequest(meUrl.toString(), {}, secrets);
      const me = Array.isArray(meJson.data) ? meJson.data[0] : (meJson.data && typeof meJson.data === 'object' ? meJson.data : meJson);
      const accountId = text(me?.user_id || me?.id, 160);
      if (!accountId) throw new Error('Instagram akkaunt ID topilmadi (/me javobida user_id yo‘q)');
      const username = text(me?.username, 120);
      return {
        mode: 'instagram_login',
        token,
        accountId,
        username,
        accounts: [{ id: accountId, username }],
        permissions: text(first?.permissions, 500),
        expiresIn: Number(longJson.expires_in) > 0 ? Number(longJson.expires_in) : 0,
        tokenExpiresAt: expiryFrom(longJson.expires_in),
        tokenUpdatedAt,
      };
    }

    if (c.authMode === 'unified_login') {
      oauthId(c.configId, 'Unified Login Configuration ID (config_id)');
      const tokenUrl = new URL(`https://graph.facebook.com/${c.graphVersion}/oauth/access_token`);
      tokenUrl.searchParams.set('client_id', appId);
      tokenUrl.searchParams.set('client_secret', c.appSecret);
      tokenUrl.searchParams.set('redirect_uri', redirectUri);
      tokenUrl.searchParams.set('code', cleanCode);
      const tokenJson = await this.oauthRequest(tokenUrl.toString(), {}, secrets);
      const token = text(tokenJson.access_token, 4096);
      if (!token) throw new Error('Meta OAuth access token qaytarmadi');
      secrets.push(token);
      const base = `https://graph.facebook.com/${c.graphVersion}`;
      const meUrl = new URL(`${base}/me`);
      meUrl.searchParams.set('fields', 'client_business_id,id');
      meUrl.searchParams.set('access_token', token);
      const meJson = await this.oauthRequest(meUrl.toString(), {}, secrets);
      const clientBusinessId = text(meJson.client_business_id, 100);
      const systemUserId = text(meJson.id, 100);
      const accountsUrl = new URL(`${base}/me/assigned_instagram_accounts`);
      accountsUrl.searchParams.set('fields', 'id,username');
      accountsUrl.searchParams.set('limit', '50');
      accountsUrl.searchParams.set('access_token', token);
      const accountsJson = await this.oauthRequest(accountsUrl.toString(), {}, secrets);
      const accounts = (Array.isArray(accountsJson.data) ? accountsJson.data : [])
        .map((row) => ({ id: text(row?.id, 160), username: text(row?.username, 120) }))
        .filter((row) => row.id);
      if (!accounts.length) {
        throw new Error('Unified Login: ulangan biznes portfelida Instagram Professional akkaunt topilmadi. Konfiguratsiyaga Instagram akkaunt qo‘shilganini tekshiring.');
      }
      const preferred = accounts.find((row) => row.id === c.accountId) || accounts[0];
      return {
        mode: 'unified_login',
        token,
        accountId: preferred.id,
        username: preferred.username,
        accounts,
        clientBusinessId,
        systemUserId,
        expiresIn: Number(tokenJson.expires_in) > 0 ? Number(tokenJson.expires_in) : 0,
        tokenExpiresAt: expiryFrom(tokenJson.expires_in),
        tokenUpdatedAt,
      };
    }

    throw new Error('OAuth faqat Instagram Login yoki Unified Login rejimida ishlaydi');
  }

  async refreshAccessToken() {
    const c = config(this.env);
    if (!c.token) throw new Error('Instagram access token .env faylida sozlanmagan');
    const now = Date.now();
    const tokenUpdatedAt = new Date(now).toISOString();
    const secrets = [c.token, c.appSecret];
    const expiryFrom = (seconds) => {
      const value = Number(seconds);
      return Number.isFinite(value) && value > 0 ? new Date(now + value * 1000).toISOString() : '';
    };

    if (c.authMode === 'instagram_login') {
      const url = new URL('https://graph.instagram.com/refresh_access_token');
      url.searchParams.set('grant_type', 'ig_refresh_token');
      url.searchParams.set('access_token', c.token);
      const json = await this.oauthRequest(url.toString(), {}, secrets);
      const token = text(json.access_token, 4096);
      if (!token) throw new Error('Instagram token yangilash javobida access_token yo‘q');
      const seconds = Number(json.expires_in);
      return {
        mode: 'instagram_login',
        token,
        expiresIn: Number.isFinite(seconds) && seconds > 0 ? seconds : 0,
        tokenExpiresAt: expiryFrom(seconds),
        tokenUpdatedAt,
      };
    }

    if (c.authMode === 'unified_login') {
      const clientBusinessId = oauthId(c.clientBusinessId, 'Client business ID');
      const systemUserId = oauthId(c.systemUserId, 'System user ID');
      if (!c.appSecret) throw new Error('Meta App Secret .env faylida sozlanmagan');
      const proof = crypto.createHmac('sha256', c.appSecret).update(c.token).digest('hex');
      const url = new URL(`https://graph.facebook.com/${c.graphVersion}/${clientBusinessId}/system_user_access_tokens`);
      // Meta hujjatlarida `fetch_only=true` — mavjud tokenni o'qish (read-only), yangi token
      // yaratmaydi; `set_token_expires_in_60_days=true` esa "yangi token yaratilganda" 60 kunlik
      // muddat beradi. Shu sababli yangilashda `fetch_only` yuborilmaydi va yangi token olinadi.
      url.searchParams.set('set_token_expires_in_60_days', 'true');
      url.searchParams.set('system_user_id', systemUserId);
      url.searchParams.set('appsecret_proof', proof);
      url.searchParams.set('access_token', c.token);
      const json = await this.oauthRequest(url.toString(), { method: 'POST' }, [...secrets, proof]);
      const token = text(json.access_token, 4096);
      if (!token) throw new Error('Unified Login token yangilash javobida access_token yo‘q');
      const seconds = Number(json.expires_in);
      // Javobda expires_in bo'lmasa, so'ralgan 60 kunlik muddatga tayanamiz.
      const expiresIn = Number.isFinite(seconds) && seconds > 0 ? seconds : 60 * 24 * 60 * 60;
      return {
        mode: 'unified_login',
        token,
        expiresIn,
        tokenExpiresAt: expiryFrom(expiresIn),
        tokenUpdatedAt,
      };
    }

    throw new Error('Token yangilash faqat OAuth (Instagram Login yoki Unified Login) rejimlarida mavjud. Qo‘lda kiritilgan tokenni almashtirish uchun yangi token kiriting.');
  }

  async profile() {
    const c = config(this.env);
    return this.graph(`/${id(c.accountId, 'Instagram account ID')}`, { query: { fields: PROFILE_FIELDS } });
  }

  async listMedia({ limit = 12, after = '' } = {}) {
    const c = config(this.env);
    const count = Math.max(1, Math.min(50, Number(limit) || 12));
    const result = await this.graph(`/${id(c.accountId, 'Instagram account ID')}/media`, {
      query: { fields: MEDIA_FIELDS, limit: count, after: text(after, 512) },
    });
    return {
      data: Array.isArray(result.data) ? result.data : [],
      paging: result.paging && typeof result.paging === 'object' ? result.paging : {},
      nextCursor: nextCursorFrom(result),
    };
  }

  async listStories() {
    const c = config(this.env);
    const result = await this.graph(`/${id(c.accountId, 'Instagram account ID')}/stories`, {
      query: { fields: STORY_FIELDS, limit: 50 },
    });
    return {
      data: Array.isArray(result.data) ? result.data : [],
    };
  }

  async media(mediaId) {
    return this.graph(`/${id(mediaId, 'Media ID')}`, { query: { fields: MEDIA_FIELDS } });
  }

  async story(storyId) {
    return this.graph(`/${id(storyId, 'Story ID')}`, { query: { fields: STORY_FIELDS } });
  }

  async accountInsights({ period = 'day' } = {}) {
    const c = config(this.env);
    const cleanPeriod = ['day', 'week', 'days_28'].includes(String(period)) ? String(period) : 'day';
    const accountId = id(c.accountId, 'Instagram account ID');
    const metrics = [];
    const warnings = [];
    const groups = [
      { metric: 'reach', extra: {} },
      { metric: 'views,likes,comments,shares,saves,total_interactions,accounts_engaged,profile_views', extra: { metric_type: 'total_value' } },
    ];
    for (const group of groups) {
      try {
        const res = await this.graph(`/${accountId}/insights`, {
          query: { metric: group.metric, period: cleanPeriod, ...group.extra },
        });
        metrics.push(...normalizeInsights(res));
      } catch (error) {
        warnings.push(publicError(error, [c.token, c.appSecret]));
      }
    }
    if (!metrics.length && warnings.length) {
      throw new Error(`Statistika olinmadi (instagram_manage_insights ruxsatini tekshiring): ${warnings[0]}`);
    }
    return { period: cleanPeriod, metrics, warnings };
  }

  async mediaInsights(mediaId, { productType = '' } = {}) {
    const c = config(this.env);
    const cleanId = id(mediaId, 'Media ID');
    const isReel = String(productType || '').toUpperCase() === 'REELS';
    const metricSets = isReel
      ? [
          'views,reach,likes,comments,shares,saved,total_interactions,ig_reels_avg_watch_time,ig_reels_video_view_total_time',
          'views,reach,likes,comments,shares,saved,total_interactions',
          'reach,likes,comments,shares,saved,total_interactions',
        ]
      : [
          'views,reach,likes,comments,shares,saved,total_interactions',
          'reach,likes,comments,shares,saved,total_interactions',
        ];
    let lastError = null;
    for (const metric of metricSets) {
      try {
        const res = await this.graph(`/${cleanId}/insights`, { query: { metric } });
        return { mediaId: cleanId, metrics: normalizeInsights(res) };
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error(`Media statistikasi olinmadi: ${publicError(lastError, [c.token, c.appSecret])}`);
  }

  async commentsPage(mediaId, { after = '', limit = 50 } = {}) {
    const count = Math.max(1, Math.min(50, Number(limit) || 50));
    const result = await this.graph(`/${id(mediaId, 'Media ID')}/comments`, {
      query: { fields: COMMENT_FIELDS, limit: count, after: text(after, 512) },
    });
    return {
      items: Array.isArray(result.data) ? result.data : [],
      paging: result.paging && typeof result.paging === 'object' ? result.paging : {},
      nextCursor: nextCursorFrom(result),
    };
  }

  async comments(mediaId) {
    return (await this.commentsPage(mediaId)).items;
  }

  async comment(mediaId, message) {
    const clean = multilineText(message, 2200);
    if (!clean) throw new Error('Kommentari matni bo‘sh bo‘lmasin');
    return this.graph(`/${id(mediaId, 'Media ID')}/comments`, { method: 'POST', body: { message: clean } });
  }

  async replyComment(commentId, message) {
    const clean = multilineText(message, 2200);
    if (!clean) throw new Error('Javob matni bo‘sh bo‘lmasin');
    return this.graph(`/${id(commentId, 'Comment ID')}/replies`, { method: 'POST', body: { message: clean } });
  }

  async hideComment(commentId, hide = true) {
    return this.graph(`/${id(commentId, 'Comment ID')}`, {
      method: 'POST',
      body: { hide: Boolean(hide) },
    });
  }

  async deleteComment(commentId) {
    return this.graph(`/${id(commentId, 'Comment ID')}`, { method: 'DELETE' });
  }

  async waitForContainer(creationId, { maxAttempts = 20, intervalMs = 2000 } = {}) {
    const containerId = id(creationId, 'Container ID');
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const result = await this.graph(`/${containerId}`, { query: { fields: 'status_code,status' } });
      const code = String(result?.status_code || '').toUpperCase();
      if (!code || code === 'FINISHED' || code === 'PUBLISHED') return result;
      if (code === 'ERROR' || code === 'EXPIRED') {
        throw new Error(`Media qayta ishlanmadi (${code}${result?.status ? `: ${text(result.status, 180)}` : ''})`);
      }
      if (attempt < maxAttempts - 1) await this.sleep(intervalMs);
    }
    throw new Error('Media qayta ishlanishi vaqt chegarasidan oshdi. Birozdan keyin qayta urinib ko‘ring.');
  }

  /**
   * Faqat tashqi ochiq HTTPS URL dan publishing: lokal fayl Instagram serveriga uzatilmaydi.
   * Qo'llab-quvvatlanadi: IMAGE, VIDEO, REELS, STORIES, CAROUSEL (2-10 element).
   */
  async publish({
    type = 'IMAGE',
    url = '',
    caption = '',
    thumbnailUrl = '',
    coverUrl = '',
    thumbOffset = null,
    shareToFeed = true,
    storyMediaType = 'IMAGE',
    items = [],
    poll = true,
    maxPollAttempts = 20,
    pollIntervalMs = 2000,
  } = {}) {
    const c = config(this.env);
    const accountId = id(c.accountId, 'Instagram account ID');
    const mediaType = String(type || 'IMAGE').toUpperCase();
    if (!PUBLISH_TYPES.has(mediaType)) {
      throw new Error('Faqat IMAGE, VIDEO, REELS, STORIES yoki CAROUSEL publishing qo‘llab-quvvatlanadi');
    }
    const cleanCaption = multilineText(caption, 2200);
    const pollOpts = { maxAttempts: maxPollAttempts, intervalMs: pollIntervalMs };

    if (mediaType === 'CAROUSEL') {
      const list = Array.isArray(items) ? items.filter((item) => item && item.url) : [];
      if (list.length < 2 || list.length > 10) {
        throw new Error('Carousel uchun 2 tadan 10 tagacha media HTTPS havolasi kerak');
      }
      const childIds = [];
      for (let i = 0; i < list.length; i += 1) {
        const entry = list[i];
        const childType = String(entry.type || 'IMAGE').toUpperCase() === 'VIDEO' ? 'VIDEO' : 'IMAGE';
        const childBody = childType === 'VIDEO'
          ? { media_type: 'VIDEO', video_url: publicHttpsUrl(entry.url, `Slide ${i + 1} video havolasi`), is_carousel_item: true }
          : { image_url: publicHttpsUrl(entry.url, `Slide ${i + 1} rasm havolasi`), is_carousel_item: true };
        if (entry.thumbnailUrl) childBody.thumbnail_url = publicHttpsUrl(entry.thumbnailUrl, `Slide ${i + 1} thumbnail`);
        const child = await this.graph(`/${accountId}/media`, { method: 'POST', body: childBody });
        if (!child?.id) throw new Error(`Carousel slide ${i + 1} container ID qaytarmadi`);
        if (poll && childType === 'VIDEO') await this.waitForContainer(child.id, pollOpts);
        childIds.push(String(child.id));
      }
      const body = { media_type: 'CAROUSEL', children: childIds.join(',') };
      if (cleanCaption) body.caption = cleanCaption;
      const container = await this.graph(`/${accountId}/media`, { method: 'POST', body });
      if (!container?.id) throw new Error('Instagram publishing container ID qaytarmadi');
      if (poll) await this.waitForContainer(container.id, pollOpts);
      const published = await this.graph(`/${accountId}/media_publish`, {
        method: 'POST', body: { creation_id: String(container.id) },
      });
      return { container, published, children: childIds };
    }

    let body;
    let shouldPoll = false;
    if (mediaType === 'IMAGE') {
      body = { image_url: publicHttpsUrl(url, 'Rasm havolasi') };
      if (cleanCaption) body.caption = cleanCaption;
    } else if (mediaType === 'VIDEO') {
      body = { media_type: 'VIDEO', video_url: publicHttpsUrl(url, 'Video havolasi') };
      if (cleanCaption) body.caption = cleanCaption;
      if (thumbnailUrl) body.thumbnail_url = publicHttpsUrl(thumbnailUrl, 'Thumbnail havolasi');
      shouldPoll = true;
    } else if (mediaType === 'REELS') {
      body = {
        media_type: 'REELS',
        video_url: publicHttpsUrl(url, 'Reels video havolasi'),
        share_to_feed: shareToFeed !== false,
      };
      if (cleanCaption) body.caption = cleanCaption;
      const effectiveCover = coverUrl || thumbnailUrl;
      if (effectiveCover) body.cover_url = publicHttpsUrl(effectiveCover, 'Reels cover havolasi');
      if (thumbOffset !== null && thumbOffset !== undefined && thumbOffset !== '') {
        const ms = Number(thumbOffset);
        if (!Number.isFinite(ms) || ms < 0) throw new Error('Thumb offset 0 yoki musbat millisekund bo‘lsin');
        body.thumb_offset = Math.round(ms);
      }
      shouldPoll = true;
    } else if (mediaType === 'STORIES') {
      const isVideoStory = String(storyMediaType || 'IMAGE').toUpperCase() === 'VIDEO';
      body = isVideoStory
        ? { media_type: 'STORIES', video_url: publicHttpsUrl(url, 'Story video havolasi') }
        : { media_type: 'STORIES', image_url: publicHttpsUrl(url, 'Story rasm havolasi') };
      shouldPoll = isVideoStory;
    }

    const container = await this.graph(`/${accountId}/media`, { method: 'POST', body });
    if (!container?.id) throw new Error('Instagram publishing container ID qaytarmadi');
    if (poll && shouldPoll) await this.waitForContainer(container.id, pollOpts);
    const published = await this.graph(`/${accountId}/media_publish`, {
      method: 'POST', body: { creation_id: String(container.id) },
    });
    return { container, published };
  }

  readMessages() {
    try {
      const rows = JSON.parse(fs.readFileSync(this.messagesFile, 'utf8'));
      if (!Array.isArray(rows)) return [];
      return rows.filter((row) => row && typeof row === 'object' && typeof row.text === 'string');
    } catch { return []; }
  }

  writeMessages(rows) {
    fs.mkdirSync(path.dirname(this.messagesFile), { recursive: true });
    const temporary = `${this.messagesFile}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(rows.slice(-MAX_MESSAGE_ARCHIVE_ROWS), null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temporary, this.messagesFile);
  }

  publicMessage(row) {
    return {
      id: text(row.id, 200),
      recipientId: text(row.recipientId, 200),
      commentId: text(row.commentId, 200),
      mediaId: text(row.mediaId, 200),
      text: multilineText(row.text, PRIVATE_REPLY_MAX_CHARS),
      sentAt: text(row.sentAt, 40),
    };
  }

  /** Faqat shu dastur orqali yuborilgan Private Reply xabarlari (umumiy inbox emas). */
  messageArchive() {
    return this.readMessages().map((row) => this.publicMessage(row)).reverse();
  }

  /** Moslik uchun alias: mavjud IPC `service.messages()` deb chaqirsa ham ishlaydi. */
  messages() {
    return this.messageArchive();
  }

  /**
   * Rasmiy Messaging API: POST /<IG_ID>/messages
   * bitta kommentariyaga 7 kun ichida faqat bitta private reply yuboriladi.
   */
  async privateReply(commentId, message, { mediaId = '' } = {}) {
    const c = config(this.env);
    const cleanCommentId = id(commentId, 'Comment ID');
    const cleanText = multilineText(message, PRIVATE_REPLY_MAX_CHARS);
    if (!cleanText) throw new Error('Private Reply matni bo‘sh bo‘lmasin');
    const accountId = id(c.accountId, 'Instagram account ID');
    const cleanMediaId = mediaId ? id(mediaId, 'Media ID') : '';
    return withArchiveLock(this.messagesFile, async () => {
      const rows = this.readMessages();
      if (rows.some((row) => row.commentId === cleanCommentId)) {
        throw new Error('Bu kommentariyaga allaqachon private reply yuborilgan (Meta bir kommentariyaga bitta javob ruxsat beradi)');
      }
      const result = await this.graph(`/${accountId}/messages`, {
        method: 'POST',
        body: { recipient: { comment_id: cleanCommentId }, message: { text: cleanText } },
      });
      const row = {
        id: text(result?.message_id, 200),
        recipientId: text(result?.recipient_id, 200),
        commentId: cleanCommentId,
        mediaId: cleanMediaId,
        text: cleanText,
        sentAt: new Date().toISOString(),
      };
      rows.push(row);
      this.writeMessages(rows);
      return {
        messageId: row.id,
        recipientId: row.recipientId,
        item: this.publicMessage(row),
      };
    });
  }

  readArchive() {
    try {
      const rows = JSON.parse(fs.readFileSync(this.archiveFile, 'utf8'));
      if (!Array.isArray(rows)) return [];
      return rows.filter((row) => row && KEY.test(String(row.key || '')) && typeof row.id === 'string');
    } catch { return []; }
  }

  writeArchive(rows) {
    fs.mkdirSync(path.dirname(this.archiveFile), { recursive: true });
    const temporary = `${this.archiveFile}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(rows, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temporary, this.archiveFile);
  }

  publicArchive(row) {
    return {
      id: row.id,
      key: row.key,
      url: `igmedia://m/${row.key}`,
      mime: row.mime,
      name: row.name,
      size: Number(row.size) || 0,
      mediaType: row.mediaType || '',
      sourceType: row.sourceType || '',
      parentId: row.parentId || '',
      caption: row.caption || '',
      permalink: row.permalink || '',
      thumbnail: Boolean(row.thumbnail),
      savedAt: row.savedAt || '',
    };
  }

  existing(idValue, thumbnail) {
    return this.readArchive().find((row) => row.id === String(idValue) && Boolean(row.thumbnail) === Boolean(thumbnail));
  }

  async fetchPublicMedia(initialUrl) {
    let current = publicHttpsUrl(initialUrl, 'Media havolasi');
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      let response;
      try {
        response = await this.fetch(current, {
          headers: { accept: 'image/*,video/*,audio/*' },
          redirect: 'manual',
          signal: AbortSignal.timeout(30000),
        });
      } catch (error) {
        throw new Error(`Media yuklanmadi: ${publicError(error)}`);
      }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (hop === MAX_REDIRECTS) throw new Error('Media redirect soni juda ko‘p');
        const location = response.headers?.get?.('location');
        if (!location) throw new Error('Media redirect manzili bo‘sh');
        current = publicHttpsUrl(new URL(location, current).toString(), 'Redirect manzili');
        continue;
      }
      return { response, finalUrl: current };
    }
    throw new Error('Media yuklanmadi');
  }

  removeCachedFiles(key) {
    if (!KEY.test(String(key || ''))) return;
    const directory = mediaProtocol.cacheDir(this.dataDir);
    fs.rmSync(path.join(directory, `${key}.bin`), { force: true });
    fs.rmSync(path.join(directory, `${key}.json`), { force: true });
  }

  async archiveRemote({
    id: remoteId,
    url,
    name = 'instagram-media',
    mime = '',
    mediaType = '',
    sourceType = '',
    parentId = '',
    caption = '',
    permalink = '',
    thumbnail = false,
  } = {}) {
    const remote = id(remoteId, 'Media ID');
    const cleanParent = parentId ? id(parentId, 'Parent ID') : '';
    const existingRow = this.existing(remote, thumbnail);
    if (existingRow && mediaProtocol.cached(this.dataDir, existingRow.key)) return this.publicArchive(existingRow);

    // Tarmoqdan yuklash qulfdan tashqarida: boshqa arxiv amallarini bloklamaydi.
    const { response, finalUrl } = await this.fetchPublicMedia(url);
    if (!response.ok) throw new Error(`Media yuklanmadi (${response.status})`);
    const declaredValue = Number(response.headers.get('content-length') || 0);
    const declared = Number.isFinite(declaredValue) && declaredValue > 0 ? declaredValue : 0;
    if (declared > MAX_ARCHIVE_BYTES) throw new Error('Media 500 MB dan katta');
    const mimeType = safeMime(response.headers.get('content-type') || mime, finalUrl);
    const key = crypto.randomBytes(16).toString('hex');
    const directory = mediaProtocol.cacheDir(this.dataDir);
    const target = path.join(directory, `${key}.bin`);
    const metadata = path.join(directory, `${key}.json`);
    const part = `${target}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.part`;
    let handle = null;
    let renamed = false;
    let size = 0;

    try {
      fs.mkdirSync(directory, { recursive: true });
      handle = await fs.promises.open(part, 'wx', 0o600);
      const body = response.body;
      if (body && typeof body[Symbol.asyncIterator] === 'function') {
        for await (const chunk of body) {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += buffer.length;
          if (size > MAX_ARCHIVE_BYTES) throw new Error('Media 500 MB dan katta');
          await handle.writeFile(buffer);
        }
      } else if (typeof response.arrayBuffer === 'function') {
        const buffer = Buffer.from(await response.arrayBuffer());
        size = buffer.length;
        if (size > MAX_ARCHIVE_BYTES) throw new Error('Media 500 MB dan katta');
        await handle.writeFile(buffer);
      } else {
        throw new Error('Media oqimi mavjud emas');
      }
      if (!size) throw new Error('Media bo‘sh qaytdi');
      if (declared && size !== declared) throw new Error(`Media hajmi mos kelmadi (${size}/${declared} bayt)`);
      await handle.close();
      handle = null;

      return await withArchiveLock(this.archiveFile, async () => {
        const currentRows = this.readArchive();
        const duplicate = currentRows.find((item) => item.id === remote && Boolean(item.thumbnail) === Boolean(thumbnail));
        if (duplicate && mediaProtocol.cached(this.dataDir, duplicate.key)) {
          fs.rmSync(part, { force: true });
          return this.publicArchive(duplicate);
        }
        const replacedBytes = duplicate ? (Number(duplicate.size) || 0) : 0;
        const baseBytes = Math.max(0, currentRows.reduce((sum, item) => sum + (Number(item.size) || 0), 0) - replacedBytes);
        if (baseBytes + size > MAX_ARCHIVE_TOTAL_BYTES) {
          throw new Error('Instagram arxiv hajmi 2 GB dan oshadi. Eski lokal fayllarni o‘chiring.');
        }
        fs.renameSync(part, target);
        renamed = true;
        const row = {
          id: remote,
          key,
          mime: mimeType,
          name: archiveName(name, mimeType),
          size,
          mediaType: text(mediaType, 40),
          sourceType: text(sourceType, 40),
          parentId: cleanParent,
          caption: text(caption, 4000),
          permalink: permalink ? httpsUrl(permalink, 'Permalink') : '',
          thumbnail: Boolean(thumbnail),
          savedAt: new Date().toISOString(),
        };
        fs.writeFileSync(metadata, JSON.stringify({ size: row.size, mime: row.mime, name: row.name }), { encoding: 'utf8', mode: 0o600 });
        const nextRows = currentRows.filter((item) => !(item.id === row.id && Boolean(item.thumbnail) === row.thumbnail));
        nextRows.push(row);
        this.writeArchive(nextRows);
        if (duplicate && duplicate.key !== key) this.removeCachedFiles(duplicate.key);
        return this.publicArchive(row);
      });
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      fs.rmSync(part, { force: true });
      if (renamed) fs.rmSync(target, { force: true });
      fs.rmSync(metadata, { force: true });
      if (error?.code === 'ENOSPC') throw new Error('Diskda joy yetmadi. Media arxivga yozilmadi.');
      throw error;
    }
  }

  async archiveMedia(mediaId, { thumbnail = false, childId = '' } = {}) {
    const item = await this.media(mediaId);
    if (childId) {
      const targetChildId = id(childId, 'Child Media ID');
      const children = Array.isArray(item.children?.data) ? item.children.data : [];
      const child = children.find((entry) => String(entry.id) === targetChildId);
      if (!child) throw new Error('Carousel ichida bu slide topilmadi');
      const source = thumbnail ? (child.thumbnail_url || child.media_url) : child.media_url;
      if (!source) throw new Error('Bu slide uchun yuklanadigan manzil yo‘q');
      return this.archiveRemote({
        id: child.id,
        parentId: item.id,
        url: source,
        name: `instagram-${item.id}-${child.id}${thumbnail ? '-thumb' : ''}`,
        mime: thumbnail ? 'image/jpeg' : '',
        mediaType: child.media_type || 'IMAGE',
        sourceType: child.media_type || '',
        caption: item.caption,
        permalink: item.permalink,
        thumbnail: Boolean(thumbnail),
      });
    }
    const source = thumbnail ? (item.thumbnail_url || item.media_url) : item.media_url;
    if (!source) throw new Error('Bu media uchun yuklanadigan manzil yo‘q');
    const existing = this.existing(item.id, thumbnail);
    if (existing && mediaProtocol.cached(this.dataDir, existing.key)) return this.publicArchive(existing);
    return this.archiveRemote({
      id: item.id,
      url: source,
      name: `instagram-${item.id}${thumbnail ? '-thumb' : ''}`,
      mime: thumbnail ? 'image/jpeg' : '',
      mediaType: item.media_type,
      sourceType: item.media_product_type || item.media_type,
      caption: item.caption,
      permalink: item.permalink,
      thumbnail: Boolean(thumbnail),
    });
  }

  async archiveStory(storyId) {
    const targetId = id(storyId, 'Story ID');
    const item = await this.story(targetId);
    const source = item.media_url || item.thumbnail_url;
    if (!source) throw new Error('Bu story uchun yuklanadigan manzil yo‘q');
    return this.archiveRemote({
      id: item.id,
      url: source,
      name: `instagram-story-${item.id}`,
      mediaType: 'STORY',
      sourceType: item.media_type || '',
      caption: item.caption || 'Story',
      permalink: item.permalink || '',
      thumbnail: false,
    });
  }

  async archiveProfile() {
    const profile = await this.profile();
    if (!profile.profile_picture_url) return null;
    return this.archiveRemote({
      id: `profile-${profile.id}`,
      url: profile.profile_picture_url,
      name: 'instagram-profile',
      mediaType: 'PROFILE',
      sourceType: 'PROFILE',
      caption: profile.name || profile.username || '',
      thumbnail: true,
    });
  }

  archiveList() {
    return this.readArchive().map((row) => ({
      ...this.publicArchive(row),
      available: Boolean(mediaProtocol.cached(this.dataDir, row.key)),
    }));
  }

  /** Faqat lokal arxiv yozuvini va uning fayllarini o'chiradi; Instagram postini o'chirmaydi. */
  async deleteArchive(value) {
    const clean = String(value || '');
    if (!KEY.test(clean)) throw new Error('Media arxiv kaliti noto’g’ri formatda');
    return withArchiveLock(this.archiveFile, async () => {
      const rows = this.readArchive();
      if (!rows.some((row) => row.key === clean)) throw new Error('Media arxivda topilmadi');
      this.removeCachedFiles(clean);
      this.writeArchive(rows.filter((row) => row.key !== clean));
      return { key: clean, deleted: true };
    });
  }

  /** Faqat Instagram arxivida ro'yxatdan o'tgan kalitlargina ochiladi. */
  cached(key) {
    const clean = String(key || '');
    if (!KEY.test(clean) || !this.readArchive().some((row) => row.key === clean)) return null;
    return mediaProtocol.cached(this.dataDir, clean);
  }
}

module.exports = {
  DEFAULT_GRAPH_VERSION,
  MAX_ARCHIVE_BYTES,
  MAX_ARCHIVE_TOTAL_BYTES,
  AUTH_MODES,
  INSTAGRAM_OAUTH_SCOPES,
  SUPPORTED,
  LOCAL_SUPPORTED,
  UNSUPPORTED,
  InstagramService,
  publicStatus,
  publicError,
  config,
  normalizeAuthMode,
  oauthRedirectUri,
  oauthScopes,
  buildOAuthAuthorizeUrl,
  parseOAuthRedirect,
  oauthResultEnv,
  refreshResultEnv,
  shouldAutoRefresh,
  httpsUrl,
  publicHttpsUrl,
  isPrivateIp,
  safeMime,
  archiveName,
};
