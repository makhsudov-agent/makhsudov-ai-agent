'use strict';
/**
 * Bulut hisobi va doim ishlaydigan Mini App bilan aloqa (server: server/cloud, src/accounts.js).
 *
 *  - Hisob = egasining Telegram'i. Kirish: botdagi «Boshqaruv» tugmasi (Mini App) yoki dasturdagi «Telegram orqali
 *    kirish» (bir martalik kalit, dastur sessiyani o'zi oladi). Yangi kompyuterda kirsangiz eski ismlar va xotira tiklanadi.
 *  - Bu modul kompyuterdagi agentning holatini bulutga yuboradi (Mini App darhol ko'rsatadi), Mini App buyruqlarini
 *    oladi va bajaradi, xotira (lib/facts.js) va profilni (ismlar, agent nomlari) ikki tomonga sinxronlaydi.
 *  - Serverni tinimsiz so'ramaydi: WebSocket ochib qo'yadi (server uxlab turadi), buyruq kelsa «uyg'on» signali
 *    keladi. WebSocket bo'lmasa 60 soniyada bir so'raydi. Mini App ochiq bo'lsa holat 3 soniyada o'zgarishga qarab ketadi.
 *  - AI kalitlari, bot tokeni, fayllar va yozishmalar HECH QACHON yuborilmaydi.
 *
 * Holat fayli: data/cloud.json (sessiya va sinxron belgilar, faqat shu kompyuterda).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const hash = (v) => crypto.createHash('sha256').update(JSON.stringify(v ?? null)).digest('hex').slice(0, 32);
const str = (v, n) => String(v ?? '').slice(0, n);

function readJson(file, d) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return d; } }
function writeJson(file, v) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(v, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch { /* keyingi safar */ }
}

/** O'rnatma kaliti: telemetriya bilan bir xil (data/telemetry.json), bo'lmasa yaratiladi. */
function instanceKey(keyFile) {
  let st = readJson(keyFile, null);
  if (!st || !/^[0-9a-f]{64}$/.test(String(st.key || ''))) {
    st = { ...(st || {}), key: crypto.randomBytes(32).toString('hex'), lastNotice: (st && st.lastNotice) || '' };
    writeJson(keyFile, st);
  }
  return st.key;
}

// ---------------------------------------------------------------- dastur uchun: Telegram orqali kirish

/**
 * Kirishni boshlaydi: bulutdan bir martalik kalit oladi va egasiga o'z botidan «🔑 Kirish» tugmasini yuboradi.
 * Tugma Mini App'ni ochadi, Telegram foydalanuvchini tasdiqlaydi, dastur pollLogin bilan sessiyani o'zi oladi.
 */
async function startLogin({ base, botToken, ownerId, product = 'Makhsudov AI Agent', instanceId, instanceKey, fetchImpl = fetch }) {
  const botId = String(botToken || '').split(':')[0];
  if (!/^\d{3,15}$/.test(botId)) throw new Error('Bot tokeni kiritilmagan');
  if (!/^\d{1,15}$/.test(String(ownerId || ''))) throw new Error('Telegram ID aniqlanmagan: avval Telegramda botingizni oching va «Start» (Boshlash) tugmasini bosing');
  if (!/^[0-9a-f-]{36}$/i.test(String(instanceId || '')) || !/^[0-9a-f]{64}$/i.test(String(instanceKey || ''))) throw new Error('Linked desktop instance kaliti kerak');
  const r = await fetchImpl(base.replace(/\/+$/, '') + '/api/login/start', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': instanceKey }, body: JSON.stringify({ botId, ownerId: String(ownerId), instanceId }), signal: AbortSignal.timeout(15000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.nonce) throw new Error(d.error || `Server javob bermadi (HTTP ${r.status})`);
  const tg = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      chat_id: Number(ownerId),
      text: `🔑 ${product}: hisobingizga kirish\n\nPastdagi tugmani bosing. Telegram sizni tasdiqlaydi va kompyuterdagi dastur hisobingizga o'zi kiradi. Yangi bo'lsangiz hisob yaratiladi.\n\nKalit 10 daqiqa amal qiladi va faqat bir marta ishlaydi. Bu tugmani hech kimga yubormang.`,
      reply_markup: { inline_keyboard: [[{ text: '🔑 Kirish', web_app: { url: d.url } }]] },
    }),
  });
  const tj = await tg.json().catch(() => ({}));
  if (!tj.ok) throw new Error(tj.description ? `Telegram: ${tj.description}` : 'Botdan xabar yuborilmadi');
  return { nonce: d.nonce, expiresAt: d.expiresAt, messageId: tj.result && tj.result.message_id };
}

/** { status: 'wait'|'ok'|'expired'|'used', session?, isNew?, account? } */
async function pollLogin({ base, nonce, instanceId, instanceKey, fetchImpl = fetch }) {
  if (!/^[0-9a-f-]{36}$/i.test(String(instanceId || '')) || !/^[0-9a-f]{64}$/i.test(String(instanceKey || ''))) throw new Error('Linked desktop instance kaliti kerak');
  const r = await fetchImpl(base.replace(/\/+$/, '') + '/api/login/poll?nonce=' + encodeURIComponent(nonce) + '&instanceId=' + encodeURIComponent(instanceId), {
    headers: { 'x-instance-key': instanceKey }, signal: AbortSignal.timeout(15000),
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 410) return { status: d.status || 'expired' };
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}

/** Dastur kirgan sessiyani bot o'qiydigan faylga yozadi (bot keyingi sync'da hisobga bog'lanadi). */
function saveLoginSession(dataDir, { session, account }) {
  const file = path.join(dataDir, 'cloud.json');
  const st = readJson(file, {});
  st.session = session; st.relink = true;
  if (account) { st.tgId = account.tgId; st.firstName = account.firstName; }
  writeJson(file, st);
  return file;
}

// ---------------------------------------------------------------- bot uchun: doimiy aloqa

function createCloudLink({
  cfg, log = console, instanceId, key, botId, ownerTg, product = '', getState, getProfile, applyProfile, facts, exec,
  onLinked, fetchImpl = fetch, WebSocketImpl = globalThis.WebSocket, now = () => Date.now(),
}) {
  const base = String(cfg.CLOUD_URL || '').replace(/\/+$/, '');
  const enabled = cfg.CLOUD !== '0' && /^https:\/\//.test(base) && /^[0-9a-f-]{36}$/i.test(String(instanceId || '')) && /^[0-9a-f]{64}$/.test(String(key || ''));
  const file = path.join(cfg.DATA_DIR, 'cloud.json');
  const st = { session: '', tgId: '', firstName: '', linked: false, knownProfileAt: 0, knownMemoryAt: 0, profileHash: '', profileAt: 0, ...readJson(file, {}) };
  const save = () => writeJson(file, st);
  const results = [];
  let timer = null; let fastTimer = null; let ws = null; let wsUrl = ''; let wsRetry = 0; let wsPing = null;
  let busy = false; let again = false; let stopped = false;
  let watched = false; let lastStateHash = ''; let lastStateAt = 0; let lastOk = 0; let failures = 0;
  const seen = new Set();

  const appUrl = () => `${base}/app?i=${instanceId}`;

  function currentState() {
    try { return getState() || null; } catch (e) { log.warn?.('bulut: holat olinmadi:', e.message); return null; }
  }

  async function sync(reason = '') {
    if (!enabled || stopped) return null;
    if (busy) { again = true; return null; }
    busy = true;
    const t0 = now();
    try {
      const fresh = readJson(file, {});
      if (fresh.session && fresh.session !== st.session) { st.session = fresh.session; st.relink = true; }
      if (fresh.relink) st.relink = true;
      const body = { instanceId, botId, ownerTg, product, knownProfileAt: st.knownProfileAt, knownMemoryAt: st.knownMemoryAt };
      // holat: o'zgarganda, kuzatilayotganda yoki 5 daqiqada bir (Mini App oxirgi holatni darhol ko'rsatsin)
      const state = currentState();
      const sh = hash(state && { ...state, now: 0 });
      if (state && (sh !== lastStateHash || t0 - lastStateAt > 5 * 60000)) body.state = state;
      if (st.session && (!st.linked || st.relink)) { body.session = st.session; body.relink = !!st.relink; }
      let mem = [];
      if (st.linked && facts) { mem = facts.pending(); if (mem.length) body.memory = mem; }
      if (st.linked && getProfile) {
        const prof = getProfile();
        const ph = hash(prof);
        if (ph !== st.profileHash) { st.profileAt = t0; st.profileHash = ph; save(); }
        if (st.profileAt > st.knownProfileAt) { body.profile = prof; body.profileAt = st.profileAt; }
      }
      const sending = results.splice(0, results.length);
      if (sending.length) body.results = sending;

      const res = await fetchImpl(base + '/api/instance/sync', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': key },
        body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) {
        results.unshift(...sending);
        throw new Error(d.error || `HTTP ${res.status}`);
      }
      failures = 0; lastOk = now();
      if (body.state) { lastStateHash = sh; lastStateAt = t0; }
      if (mem.length) facts.markSent(mem);
      const wasLinked = st.linked;
      st.linked = !!d.linked;
      if (d.linked) st.relink = false;
      if (d.account) {
        st.tgId = d.account.tgId; st.firstName = d.account.firstName || st.firstName;
        if (d.account.profile && applyProfile) {
          try { applyProfile(d.account.profile); } catch (e) { log.warn?.('bulut: profil qo\'llanmadi:', e.message); }
          st.profileHash = hash(getProfile ? getProfile() : d.account.profile);
          st.profileAt = Math.max(st.profileAt, Number(d.account.profileAt) || 0);
        }
        if (body.profile) st.profileAt = Math.max(st.profileAt, Number(d.account.profileAt) || 0);
        st.knownProfileAt = Number(d.account.profileAt) || st.knownProfileAt;
        if (Array.isArray(d.account.memory) && facts) facts.merge(d.account.memory);
        st.knownMemoryAt = Number(d.account.memoryAt) || st.knownMemoryAt;
      }
      save();
      if (st.linked && !wasLinked) { log.info?.(`Bulut hisobi ulandi: ${st.firstName || st.tgId}`); try { onLinked?.(st); } catch { /* */ } }
      setWatched(!!d.watched);
      if (d.ws && d.ws.url && WebSocketImpl) { wsUrl = base.replace(/^http/, 'ws') + d.ws.url; ensureWs(); }
      for (const c of d.commands || []) runCommand(c);
      schedule(pollDelay(d));
      return d;
    } catch (e) {
      failures++;
      if (failures <= 3 || failures % 20 === 0) log.warn?.(`Bulut bilan aloqa yo'q (${failures}): ${e.message}`);
      schedule(Math.min(30 * 2 ** Math.min(failures, 5), 900) * 1000);
      return null;
    } finally {
      busy = false;
      if (again) { again = false; setTimeout(() => sync('again'), 300).unref?.(); }
    }
  }

  function pollDelay(d) {
    const wsOpen = ws && ws.readyState === 1;
    let sec = Number(d.poll) || 60;
    if (!wsOpen) sec = Math.min(sec, st.linked ? 60 : 900);
    if (watched) sec = Math.min(sec, 20);
    return Math.max(2, sec) * 1000;
  }
  function schedule(ms) {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(() => sync('timer'), ms);
    timer.unref?.();
  }
  /** Mini App ochiq: holat o'zgarsa 3 soniya ichida yuboriladi. */
  function setWatched(on) {
    if (on === watched) return;
    watched = on;
    clearInterval(fastTimer); fastTimer = null;
    if (on) {
      fastTimer = setInterval(() => {
        const s = currentState();
        if (s && hash({ ...s, now: 0 }) !== lastStateHash) sync('state');
      }, 3000);
      fastTimer.unref?.();
    }
  }

  async function runCommand(c) {
    if (!c || seen.has(c.id)) return;
    seen.add(c.id);
    if (seen.size > 500) seen.delete(seen.values().next().value);
    log.info?.(`Mini App buyrug'i #${c.id}: ${c.kind}`);
    let out;
    try { out = await exec(c); } catch (e) { out = { ok: false, result: e.message }; }
    if (out && out.deferred) return; // natija keyin result() bilan keladi
    result(c.id, !(out && out.ok === false), out && out.result != null ? out.result : 'Bajarildi');
  }
  /** Buyruq natijasini yuborish (keyinroq ham chaqirish mumkin: masalan uzoq ish tugaganda). */
  function result(id, ok, text) {
    results.push({ id, ok: ok !== false, result: str(text, 3900) });
    setTimeout(() => sync('result'), 400).unref?.();
  }

  // ---- WebSocket: server faqat «uyg'on» deydi, ma'lumot sync orqali olinadi
  function ensureWs() {
    if (!WebSocketImpl || !wsUrl || stopped) return;
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    let sock;
    try { sock = new WebSocketImpl(wsUrl); } catch (e) { log.warn?.('bulut WebSocket ochilmadi:', e.message); return; }
    ws = sock;
    sock.onopen = () => {
      wsRetry = 0;
      clearInterval(wsPing);
      wsPing = setInterval(() => { try { if (sock.readyState === 1) sock.send('ping'); } catch { /* */ } }, 30000);
      wsPing.unref?.();
      schedule(600000);
    };
    sock.onmessage = (ev) => {
      const data = typeof ev.data === 'string' ? ev.data : '';
      if (data === 'pong') return;
      let m = null; try { m = JSON.parse(data); } catch { return; }
      if (m && m.t === 'wake') sync('wake:' + (m.reason || ''));
    };
    sock.onclose = () => {
      clearInterval(wsPing);
      if (ws === sock) ws = null;
      if (stopped) return;
      wsRetry++;
      // chipta 10 daqiqa amal qiladi: qayta ulanishdan oldin sync yangi chipta beradi
      const wait = Math.min(5000 * 2 ** Math.min(wsRetry, 6), 300000);
      setTimeout(() => { if (!stopped) sync('reconnect'); }, wait).unref?.();
    };
    sock.onerror = () => { /* onclose keladi */ };
  }

  function start() {
    if (!enabled) { log.info?.('Bulut hisobi o\'chiq (CLOUD=0 yoki manzil yo\'q)'); return; }
    setTimeout(() => sync('start'), 2500).unref?.();
  }
  function stop() {
    stopped = true;
    clearTimeout(timer); clearInterval(fastTimer); clearInterval(wsPing);
    try { ws && ws.close(1000, 'stop'); } catch { /* */ }
  }

  return {
    enabled, start, stop, sync, result, appUrl,
    linked: () => !!st.linked,
    account: () => ({ tgId: st.tgId, firstName: st.firstName, linked: !!st.linked }),
    status: () => ({ enabled, linked: !!st.linked, ws: !!(ws && ws.readyState === 1), watched, lastOk, failures, account: st.firstName || st.tgId || '' }),
    notify: () => { if (watched) sync('notify'); },
  };
}

module.exports = { createCloudLink, startLogin, pollLogin, saveLoginSession, instanceKey };
