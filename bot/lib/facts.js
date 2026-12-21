'use strict';
/**
 * Agentning standart xotirasi (Obsidian shart emas): egasi haqidagi faktlar va uning doimiy qoidalari.
 * Fayl: data/memory.json. Hisobga kirilgan bo'lsa bulut bilan sinxronlanadi (lib/cloudlink.js), shuning uchun
 * boshqa kompyuterda kirsangiz ham agent sizni taniydi. Mini App'dan ko'rish, qo'shish, tahrirlash, o'chirish mumkin.
 *
 * Yozuv: { id, text, kind: 'fact'|'rule', source, created, updated, deleted? }.
 *   rule  — egasining o'zi yozgan doimiy ko'rsatma ("doim PDF qilib ber"): har bir ishda bajariladi.
 *   fact  — egasi haqida ma'lumot (o'zi yozgan yoki agent suhbatdan o'rgangan).
 * local: true — boshqa AI'lardan import qilingan (lib/brain-import.js): faqat shu kompyuterda, bulutga yuborilmaydi.
 * O'chirilgan yozuv 90 kun "o'chirildi" belgisi bilan qoladi: boshqa kompyuter uni qayta tiklab qo'ymasin.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { maskSecrets } = require('./security');
const { terms, norm } = require('./brain-index');

const MAX_LIVE = 300;
const MAX_LOCAL = 500;
const MAX_LEN = 400;
const TOMBSTONE_MS = 90 * 86400000;

function createFacts({ file, log = console, now = () => Date.now() } = {}) {
  let items = [];
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(j.items)) items = j.items.filter((f) => f && f.id && typeof f.text === 'string');
  } catch { /* birinchi marta */ }

  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, items }, null, 1), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch (e) { log.warn?.('xotira saqlanmadi:', e.message); }
  }
  const clean = (t) => maskSecrets(String(t || '')).replace(/\s+/g, ' ').trim().slice(0, MAX_LEN);
  const live = () => items.filter((f) => !f.deleted);
  function trim() {
    const t = now();
    // Import qilinganlar alohida hisoblanadi: ular egasining o'zi yozgan qoida va faktlarini siqib chiqarmaydi
    const byNew = (l, max) => l.sort((a, b) => (b.kind === 'rule') - (a.kind === 'rule') || b.updated - a.updated).slice(0, max);
    const alive = [...byNew(live().filter((f) => !f.local), MAX_LIVE), ...byNew(live().filter((f) => f.local), MAX_LOCAL)];
    const dead = items.filter((f) => f.deleted && t - f.updated < TOMBSTONE_MS);
    items = [...alive, ...dead];
  }

  /** Yangi yozuv. Takror (yoki mavjudining bir qismi) bo'lsa null. */
  function add(text, { kind = 'fact', source = '', local = false } = {}) {
    const t = clean(text);
    if (t.length < 4) return null;
    const low = t.toLowerCase();
    if (live().some((f) => { const x = f.text.toLowerCase(); return x === low || x.includes(low); })) return null;
    const ts = now();
    const f = { id: 'l' + ts.toString(36) + crypto.randomBytes(3).toString('hex'), text: t, kind: kind === 'rule' ? 'rule' : 'fact', source: String(source || '').slice(0, 20), created: ts, updated: ts, ...(local ? { local: true } : { _d: 1 }) };
    items.push(f); trim(); save();
    return publicOf(f);
  }
  function update(id, { text, kind } = {}) {
    const f = items.find((x) => x.id === id && !x.deleted);
    if (!f) return null;
    if (text != null) { const t = clean(text); if (t.length < 2) return null; f.text = t; }
    if (kind === 'rule' || kind === 'fact') f.kind = kind;
    f.updated = Math.max(now(), f.updated + 1); if (!f.local) f._d = 1;
    save();
    return publicOf(f);
  }
  function remove(id) {
    const f = items.find((x) => x.id === id && !x.deleted);
    if (!f) return false;
    f.deleted = true; f.updated = Math.max(now(), f.updated + 1); if (!f.local) f._d = 1;
    save();
    return true;
  }
  /** Matn bo'yicha topib o'chirish (Telegram: «unut: ...»). */
  function forget(text) {
    const low = clean(text).toLowerCase();
    if (low.length < 3) return 0;
    let n = 0;
    for (const f of live()) if (f.text.toLowerCase().includes(low)) { remove(f.id); n++; }
    return n;
  }

  /** Bulutdan kelgan ro'yxat: har bir yozuvning eng yangisi qoladi. O'zgargan bo'lsa true. */
  function merge(remote) {
    const map = new Map(items.map((f) => [f.id, f]));
    let changed = false;
    for (const r of Array.isArray(remote) ? remote : []) {
      if (!r || !r.id || typeof r.text !== 'string') continue;
      const o = map.get(String(r.id));
      const ru = Number(r.updated) || 0;
      if (!o || ru > o.updated || (ru === o.updated && r.deleted && !o.deleted)) {
        map.set(String(r.id), { id: String(r.id), text: clean(r.text), kind: r.kind === 'rule' ? 'rule' : 'fact', source: String(r.source || '').slice(0, 20), created: Number(r.created) || ru, updated: ru, ...(r.deleted ? { deleted: true } : {}) });
        changed = true;
      }
    }
    if (changed) { items = [...map.values()]; trim(); save(); }
    return changed;
  }
  /** Bulutga hali yuborilmagan o'zgarishlar. */
  function pending() { return items.filter((f) => f._d && !f.local).map(publicOf); }
  /** Yuborildi: shu orada yana o'zgarmagan bo'lsa belgisi olinadi. */
  function markSent(sent) {
    let n = 0;
    for (const s of sent || []) { const f = items.find((x) => x.id === s.id); if (f && f._d && f.updated === s.updated) { delete f._d; n++; } }
    if (n) save();
  }
  function publicOf(f) { const { _d, ...rest } = f; return rest; }

  /**
   * Miyaga beriladigan blok: hamma qoidalar + faqat savolga aloqador faktlar (token tejaladi).
   * Aloqadori kam bo'lsa, egasining o'zi yozgan eng yangi faktlardan bir nechtasi qo'shiladi.
   * Qoidalarni egasining o'zi yozgan: ular ko'rsatma. Faktlar ma'lumot.
   */
  function block(query = '', maxChars = 1800) {
    const all = live();
    if (!all.length) return '';
    const rules = all.filter((f) => f.kind === 'rule').sort((a, b) => a.created - b.created);
    const ts = terms(query);
    const rest = all.filter((f) => f.kind !== 'rule').map((f) => {
      const low = norm(f.text).toLowerCase();
      return { f, s: ts.reduce((a, t) => a + (t.alts.some((w) => low.includes(w)) ? 1 : 0), 0) };
    });
    const hit = rest.filter((x) => x.s > 0).sort((a, b) => b.s - a.s || !!a.f.local - !!b.f.local || b.f.updated - a.f.updated).slice(0, 8);
    const own = rest.filter((x) => !x.s && !x.f.local).sort((a, b) => b.f.updated - a.f.updated).slice(0, ts.length ? Math.max(0, 6 - hit.length) : 3);
    const facts = [...hit, ...own].map((x) => x.f);
    let out = '';
    if (rules.length) out += `EGASINING DOIMIY QOIDALARI (o'zi yozgan, har bir ishda bajaring):\n${rules.map((r) => `- ${r.text}`).join('\n')}\n`;
    for (const [i, r] of facts.entries()) { const l = `${i ? '' : 'EGASI HAQIDA MA\'LUM FAKTLAR (ma\'lumot):\n'}- ${r.text}\n`; if (out.length + l.length > maxChars) break; out += l; }
    return out.slice(0, Math.max(maxChars, 1200));
  }

  return { add, update, remove, forget, merge, pending, markSent, block, list: () => live().map(publicOf), count: () => live().length, localCount: () => live().filter((f) => f.local).length, all: () => items.map(publicOf) };
}

module.exports = { createFacts };
