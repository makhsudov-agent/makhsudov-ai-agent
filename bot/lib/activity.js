/**
 * Yagona lokal activity event ombori.
 * Faqat xavfsiz, qisqartirilgan previewlar saqlanadi: token/session/fayl yo'llari kirmaydi.
 * Desktop, web panel va Mini App uchun bir xil schema (schema: 1).
 */
const fs = require('fs');
const path = require('path');
const { maskSecrets } = require('./security');
const { readJson, writeJsonAtomic } = require('./store');

const TYPES = new Set(['telegram', 'call', 'system', 'job']);
const STATUSES = new Set(['info', 'pending', 'success', 'warning', 'error', 'cancelled']);
const DIRECTIONS = new Set(['in', 'out', '']);

function text(value, max = 500) {
  return maskSecrets(String(value ?? ''))
    .replace(/(?:[A-Za-z]:)?[\\/][^\s]*\.(?:session|env|key|pem)(?:\b|$)/gi, '[maxfiy-fayl]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function createActivity({ file, log = console, now = () => Date.now(), maxEvents = 400 } = {}) {
  if (!file) throw new Error('activity file kerak');
  const saved = readJson(file, {});
  let seq = Number.isFinite(Number(saved.seq)) ? Number(saved.seq) : 0;
  let events = Array.isArray(saved.events) ? saved.events.filter((e) => e && e.id && e.at).slice(-maxEvents) : [];
  const listeners = new Set();

  function persist() {
    try {
      writeJsonAtomic(file, { version: 1, seq, events });
      try { fs.chmodSync(file, 0o600); } catch { /* Windows'da qo'llab-quvvatlanmasligi mumkin */ }
    } catch (e) { log.warn?.('activity saqlanmadi:', e.message); }
  }

  function record(input = {}) {
    try {
      const ts = Number(now()) || Date.now();
      const type = TYPES.has(input.type) ? input.type : 'system';
      const status = STATUSES.has(input.status) ? input.status : 'info';
      const direction = DIRECTIONS.has(input.direction) ? input.direction : '';
      const event = {
        schema: 1,
        id: `${ts.toString(36)}-${++seq}`,
        ts,
        at: new Date(ts).toISOString(),
        type,
        action: text(input.action || 'update', 80) || 'update',
        status,
        title: text(input.title || input.action || 'Tizim amali', 180),
        detail: text(input.detail || '', 700),
        peer: text(input.peer ?? '', 80),
        direction,
      };
      events.push(event);
      if (events.length > maxEvents) events = events.slice(-maxEvents);
      persist();
      for (const fn of listeners) {
        try { fn(event); } catch (e) { log.warn?.('activity subscriber xatosi:', e.message); }
      }
      return event;
    } catch (e) {
      log.warn?.('activity event yozilmadi:', e.message);
      return null;
    }
  }

  function list({ since = 0, limit = 100 } = {}) {
    const from = typeof since === 'string' ? Date.parse(since) : Number(since) || 0;
    const n = Math.max(1, Math.min(500, Number(limit) || 100));
    return events.filter((e) => !from || Number(e.ts) >= from).slice(-n).reverse();
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function clear() {
    events = [];
    persist();
  }

  return { record, list, subscribe, clear, file: path.resolve(file) };
}

module.exports = { createActivity };
