/*
 * Telegram account player — pure queue/source logic.
 * This file is shared by the renderer and the Node unit tests. It never
 * touches Telegram, the network, credentials or DOM state by itself.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AccountPlayerCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  let sequence = 0;

  function hashString(value) {
    let hash = 2166136261;
    const text = String(value || '');
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  /** Only sources that can represent Telegram audio/video are accepted. */
  function safeSource(value) {
    const source = String(value || '').trim();
    if (!source || /[\r\n\0]/.test(source)) return '';
    if (/^data:(?:audio|video)\//i.test(source)) return source;
    if (/^blob:/i.test(source) || /^tgmedia:/i.test(source) || /^https:\/\//i.test(source)) return source;
    return '';
  }

  function safeArtwork(value) {
    const source = String(value || '').trim();
    if (/^data:image\/(?:jpeg|png|webp);base64,/i.test(source) || /^https:\/\//i.test(source)) return source;
    return '';
  }

  function normalizeItem(item) {
    if (!item || typeof item !== 'object') throw new Error("Audio item obyekt bo'lishi kerak");
    const src = safeSource(item.src);
    const load = typeof item.load === 'function' ? item.load : null;
    if (!src && !load) throw new Error("Audio manbasi yoki lazy yuklovchi kerak");
    const rawId = item.id ?? item.msgId ?? item.messageId ?? '';
    const id = String(rawId || `track-${hashString(src || load.toString())}-${++sequence}`);
    const duration = Number(item.duration);
    return {
      id,
      src,
      load,
      title: String(item.title || item.name || 'Telegram audio').slice(0, 180),
      subtitle: String(item.subtitle || item.artist || '').slice(0, 180),
      kind: String(item.kind || 'audio').slice(0, 40),
      mime: String(item.mime || '').slice(0, 120),
      artwork: safeArtwork(item.artwork),
      duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    };
  }

  class PlayerQueue {
    constructor({ random = Math.random } = {}) {
      this.items = [];
      this.index = -1;
      this.shuffle = false;
      this.repeat = 'off';
      this.random = typeof random === 'function' ? random : Math.random;
    }

    set(items, startId = '') {
      const seen = new Set();
      this.items = (Array.isArray(items) ? items : []).map(normalizeItem).filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
      this.index = this.items.findIndex((item) => item.id === String(startId));
      if (this.index < 0) this.index = this.items.length ? 0 : -1;
      return this.current();
    }

    add(item) {
      const normalized = normalizeItem(item);
      const existing = this.items.findIndex((row) => row.id === normalized.id);
      if (existing >= 0) this.items[existing] = normalized;
      else this.items.push(normalized);
      if (this.index < 0) this.index = existing >= 0 ? existing : this.items.length - 1;
      return this.items[existing >= 0 ? existing : this.items.length - 1];
    }

    remove(id) {
      const key = String(id);
      const at = this.items.findIndex((item) => item.id === key);
      if (at < 0) return false;
      const removingCurrent = at === this.index;
      this.items.splice(at, 1);
      if (!this.items.length) this.index = -1;
      else if (removingCurrent) this.index = Math.min(at, this.items.length - 1);
      else if (at < this.index) this.index -= 1;
      return true;
    }

    current() { return this.index >= 0 ? this.items[this.index] || null : null; }

    next(auto = false) {
      if (!this.items.length) return null;
      if (auto && this.repeat === 'one' && this.current()) return this.current();
      if (this.shuffle && this.items.length > 1) {
        let next = this.index;
        for (let attempt = 0; attempt < 12 && next === this.index; attempt += 1) {
          next = Math.floor(this.random() * this.items.length);
        }
        if (next === this.index) next = (this.index + 1) % this.items.length;
        this.index = next;
        return this.current();
      }
      if (this.index < 0) this.index = 0;
      else if (this.index + 1 < this.items.length) this.index += 1;
      else if (this.repeat === 'all' || !auto) this.index = 0;
      else return null;
      return this.current();
    }

    previous() {
      if (!this.items.length) return null;
      this.index = this.index <= 0 ? this.items.length - 1 : this.index - 1;
      return this.current();
    }

    setShuffle(value) { this.shuffle = value === true; return this.shuffle; }
    setRepeat(value) {
      this.repeat = ['off', 'all', 'one'].includes(value) ? value : 'off';
      return this.repeat;
    }
  }

  function formatTime(value) {
    const seconds = Math.max(0, Math.floor(Number(value) || 0));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const rest = seconds % 60;
    const mm = String(minutes).padStart(2, '0');
    const ss = String(rest).padStart(2, '0');
    return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  return { PlayerQueue, normalizeItem, safeSource, safeArtwork, formatTime, hashString };
});
