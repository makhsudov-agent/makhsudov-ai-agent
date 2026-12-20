'use strict';
/**
 * Telegram Live uchun admin approval ko'prigi.
 *
 * Admin'ga xabar matni, media, kontakt yoki session yuborilmaydi:
 * request'da faqat action, sanitized target label va payloadning SHA-256 hashi bor.
 * Admin approval bir marta ishlatiladigan, TTL'li HMAC token bilan qaytariladi.
 * Token action + payloadHash bilan ham imzolanadi; consume action handler'dan
 * oldin atomar bandlaydi. Lokal desktop confirmation yo'li bu moduldan mustaqil qoladi.
 */
const crypto = require('crypto');
const { urlOk } = require('./telemetry');
const registry = require('../../shared/live-actions.json');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS = new Set(registry.actions);
const MAX_PENDING = 100;

function canonical(value) {
  if (value === undefined) return null;
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = canonical(value[k]);
    return out;
  }
  return value;
}
function hashPayload(value) {
  return crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}
function cleanTarget(value) {
  return String(value ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}
function clampTtl(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(60000, Math.min(900000, n)) : 300000;
}

/**
 * @param {object} opts
 * @param {object} opts.cfg bot/lib/config yoki shunga o'xshash sozlamalar
 * @param {string} opts.instanceId UUID
 * @param {string} opts.key 64 hex instance key (data/telemetry.json)
 * @param {function} opts.onStatus lokal UI/log uchun status callback
 */
function createLiveApproval({
  cfg = {}, instanceId = '', key = '', fetchImpl = fetch, log = console,
  onStatus = () => {}, now = () => Date.now(), pollMs = 5000,
} = {}) {
  const base = String(cfg.TELEMETRY_URL || '').replace(/\/+$/, '');
  const enabled = cfg.TELEMETRY === '1' && urlOk(base) && UUID.test(String(instanceId)) && /^[0-9a-f]{64}$/i.test(String(key || ''));
  const pending = new Map();
  let timer = null;
  let stopped = false;
  let polling = false;

  const status = (value) => { try { onStatus(value); } catch (e) { log.warn?.('live approval status xatosi:', e.message); } };

  async function api(path, method = 'GET', body = null) {
    const res = await fetchImpl(base + path, {
      method,
      headers: {
        'x-instance-key': String(key),
        ...(body == null ? {} : { 'content-type': 'application/json' }),
      },
      body: body == null ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => null);
    // Faqat explicit {ok:true} consume'ni tasdiqlaydi. HTTP 200 + buzilgan/
    // bo'sh JSON handler'ni fail-open qilmasligi kerak.
    if (!res.ok || !data || typeof data !== 'object' || data.ok !== true) {
      const e = new Error(data && data.error ? data.error : (res.ok ? 'Server javobi noto\'g\'ri' : `HTTP ${res.status}`));
      e.status = res.status;
      throw e;
    }
    return data;
  }

  /** Eskirgan va haddan oshgan lokal so'rovlarni xotiradan tozalamasdan oldin fail-closed qiladi. */
  function prune() {
    const t = now();
    for (const [id, p] of [...pending.entries()]) {
      if (!p.running && t >= p.expiresAt) {
        pending.delete(id);
        status({ id, status: 'expired', action: p.action });
      }
    }
    if (pending.size <= MAX_PENDING) return;
    const removable = [...pending.entries()]
      .filter(([, p]) => !p.running)
      .sort((a, b) => a[1].createdAt - b[1].createdAt);
    while (pending.size > MAX_PENDING && removable.length) {
      const [id, p] = removable.shift();
      pending.delete(id);
      status({ id, status: 'expired', action: p.action });
    }
  }

  /** So'rovni yaratadi; action handler faqat approved token kelganda bajariladi. */
  async function request({ action = '', target = '', payload = {}, handler = null, ttlMs = 300000 } = {}) {
    if (!enabled) return { ok: false, reason: 'admin_unavailable' };
    prune();
    if (!ACTIONS.has(action)) return { ok: false, error: 'Noma\'lum Live action' };
    if (typeof handler !== 'function') return { ok: false, error: 'Action handler kerak' };
    const id = crypto.randomUUID();
    const ttl = clampTtl(ttlMs);
    // Approval hash'i va handler payload'i bir xil snapshot'da bo'lsin:
    // so'rov yaratilgandan keyin caller obyektni o'zgartira olmaydi.
    const safePayload = canonical(payload);
    const entry = {
      id, action, target: cleanTarget(target), payload: safePayload, handler,
      payloadHash: hashPayload(safePayload), createdAt: now(), expiresAt: now() + ttl,
    };
    pending.set(id, entry);
    try {
      const d = await api('/api/live/request', 'POST', {
        id, instanceId, action, target: entry.target, payloadHash: entry.payloadHash, ttlMs: ttl,
      });
      const serverExpiry = Number(d.expiresAt);
      if (!Number.isFinite(serverExpiry) || serverExpiry <= now()) throw new Error('Server expiry noto\'g\'ri');
      entry.expiresAt = Math.min(entry.expiresAt, serverExpiry);
      status({ id, status: 'pending', action, target: entry.target });
      return { ok: true, pending: true, id, status: 'pending', expiresAt: entry.expiresAt };
    } catch (e) {
      pending.delete(id);
      status({ id, status: 'error', error: e.message });
      return { ok: false, error: e.message, status: e.status };
    }
  }

  /** Approved/denied so'rovlarni serverdan oladi va bir marta bajaradi. */
  async function poll() {
    if (!enabled || stopped || polling) return;
    prune();
    polling = true;
    try {
      const d = await api('/api/live/poll?instanceId=' + encodeURIComponent(instanceId));
      for (const item of (Array.isArray(d.requests) ? d.requests : []).slice(0, 10)) {
        const p = pending.get(item.id);
        if (!p || p.running) continue; // bot restart sonrasında eskirgan so'rov: fail-closed, avtomatik bajarilmaydi
        // Serverdan kelgan action/hash lokal so'rovga aynan mos bo'lmasa, hech narsa bajarmaymiz.
        if (String(item.action || '') !== p.action || String(item.payloadHash || '').toLowerCase() !== p.payloadHash) {
          pending.delete(item.id);
          status({ id: item.id, status: 'error', action: p.action, error: 'action yoki payload hash mos emas' });
          continue;
        }
        if (item.status === 'denied') {
          pending.delete(item.id);
          status({ id: item.id, status: 'denied', action: p.action });
          continue;
        }
        if (item.status !== 'approved') continue;
        const serverExpiry = Number(item.expiresAt);
        if (!item.token || !Number.isFinite(serverExpiry) || now() >= p.expiresAt || now() >= serverExpiry) {
          pending.delete(item.id);
          status({ id: item.id, status: 'expired', action: p.action });
          continue;
        }
        p.running = true;
        try {
          // Side effect oldin approval bir marta bandlanadi. Agar consume rad.etilsa handler chaqirilmaydi.
          await api('/api/live/consume', 'POST', {
            instanceId, id: item.id, token: item.token, action: p.action, payloadHash: p.payloadHash,
          });
        } catch (e) {
          pending.delete(item.id);
          status({ id: item.id, status: 'error', action: p.action, error: e.message });
          continue;
        }

        let handlerError = null;
        try {
          const result = await p.handler(p.payload, item);
          if (result && result.ok === false) throw new Error(result.error || 'Action bajarilmadi');
        } catch (e) { handlerError = e; }
        pending.delete(item.id);
        const resultBody = {
          instanceId, id: item.id, token: item.token, action: p.action, payloadHash: p.payloadHash,
          kind: handlerError ? 'action_failed' : 'executed',
        };
        if (handlerError) {
          status({ id: item.id, status: 'error', action: p.action, error: handlerError.message });
          try { await api('/api/live/result', 'POST', resultBody); }
          catch (e) { log.warn?.('Live result xatosi:', e.message); }
        } else {
          try {
            await api('/api/live/result', 'POST', resultBody);
            status({ id: item.id, status: 'done', action: p.action });
          } catch (e) {
            // Amal already bajarildi: result so'rovini retry qilib amalni takrorlamaymiz.
            log.warn?.('Live natija serverga yetib bormadi:', e.message);
            status({ id: item.id, status: 'done', action: p.action, warning: 'result serverda saqlanmadi' });
          }
        }
      }
    } catch (e) {
      status({ status: 'poll_error', error: e.message });
    } finally { polling = false; }
  }

  function start() {
    if (!enabled || timer) return;
    stopped = false;
    poll();
    timer = setInterval(poll, Math.max(1000, Number(pollMs) || 5000));
    timer.unref?.();
  }
  function stop() {
    stopped = true;
    if (timer) clearInterval(timer);
    timer = null;
    pending.clear();
  }

  return {
    enabled, request, poll, start, stop,
    pending: () => [...pending.values()].map((p) => ({ id: p.id, action: p.action, target: p.target, status: p.running ? 'running' : 'pending', expiresAt: p.expiresAt })),
  };
}

module.exports = { createLiveApproval, hashPayload, cleanTarget, ACTIONS, UUID };
