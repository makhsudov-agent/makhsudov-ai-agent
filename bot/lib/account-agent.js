'use strict';
/**
 * 📱 HISOB AGENTI — agent (Igf) Telegram hisobini egasi o'zi boshqargandek boshqaradi.
 *
 * Ikki bosqich:
 *   1. REJA  — avval qoidaviy tahlil (lib/intent.js, bepul, darhol). Tushunarsiz bo'lsa AI reja tuzadi.
 *   2. BAJARISH — bot.js da: o'qish amallari darhol, yuborish faqat egasi ✅ bosgandan keyin.
 *
 * MAXFIYLIK (asosiy qoida): AI faqat egasining botga yozgan BUYRUG'INI ko'radi. Hisobdagi xabarlar, ismlar va
 * kontaktlar AI provayderga hech qachon yuborilmaydi: ismni topish (resolveTarget) va natijani ko'rsatish lokal.
 */
const { detectAccount, stripCase, norm } = require('./intent');

const ACTIONS = ['check', 'dialogs', 'read', 'send', 'call', 'call_me', 'unknown'];

const PLAN_SYSTEM = `You turn the owner's instruction about HIS OWN Telegram account into exactly ONE JSON object. Output ONLY the JSON.
Schema: {"action":"check|dialogs|read|send|call|call_me|unknown","target":"","text":"","hours":24,"reply":""}
- check: show new incoming messages (hours = how far back, default 24).
- dialogs: list recent chats.
- read: show what a person wrote / open a chat with "target".
- send: send a message from his account to "target". If he gave the words, copy them exactly (drop "deb yoz", "de"). If he asked you to compose ("chiroyli tabrik yoz", "uzr so'ra"), write a short, natural, polite message in his language. Never invent facts, dates or promises he did not state. If he did not say what to write, leave "text" empty.
- call: he wants a call to ANOTHER person ("target"). The bot will check the owner's call permission before dialing.
- call_me: he wants a call to HIMSELF.
- unknown: anything else. Put one short Uzbek sentence in "reply".
- target: the person exactly as written (name, @username or numeric id), without suffixes -ga/-ka/-qa/-ning/-dan/-ni. Empty if none.`;

function parseJson(s) {
  const m = String(s || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

/** AI yoki qoidaviy natijani bir xil shaklga keltiradi. */
function normalize(j = {}) {
  const action = ACTIONS.includes(j.action) ? j.action : 'unknown';
  return {
    action,
    target: stripCase(String(j.target || '')).slice(0, 64),
    text: String(j.text || '').trim().slice(0, 3500),
    hours: Math.max(1, Math.min(24 * 30, Number(j.hours) || 24)),
    reply: String(j.reply || '').trim().slice(0, 300),
  };
}

function fromIntent(d) {
  if (!d) return null;
  if (d.kind === 'check') return normalize({ action: 'check' });
  if (d.kind === 'dialogs') return normalize({ action: 'dialogs' });
  if (d.kind === 'read') return normalize({ action: 'read', target: d.target });
  if (d.kind === 'send') return normalize({ action: 'send', target: d.target, text: d.text });
  if (d.kind === 'call') {
    return d.target
      ? normalize({ action: 'call', target: d.target })
      : normalize({ action: 'call_me' });
  }
  return null;
}

// ---------- ismni lokal topish ----------
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/**
 * resolveTarget(target, dialogs) -> { match: dialog|null, candidates: dialog[] }
 * dialogs: sidecar /dialogs natijasi ({ id, name, username, is_user, ... }). Hammasi lokal.
 */
function resolveTarget(target, dialogs = []) {
  const raw = norm(String(target || '')).trim();
  if (!raw) return { match: null, candidates: [] };
  if (['me', 'saved', 'saqlangan', 'saqlangan xabarlar'].includes(raw.toLowerCase())) {
    return { match: { id: 'me', name: 'Saqlangan xabarlar', username: '', is_saved: true }, candidates: [] };
  }
  if (/^-?\d{5,}$/.test(raw)) {
    const hit = dialogs.find((d) => String(d.id) === raw);
    return { match: hit || { id: Number(raw), name: raw, username: '' }, candidates: [] };
  }
  if (raw.startsWith('@')) {
    const u = raw.slice(1).toLowerCase();
    const hit = dialogs.find((d) => String(d.username || '').toLowerCase() === u);
    return { match: hit || { id: raw, name: raw, username: raw.slice(1) }, candidates: [] };
  }
  const w = stripCase(raw).toLowerCase();
  const scored = [];
  for (const d of dialogs) {
    const name = norm(String(d.name || '')).toLowerCase().trim();
    const user = String(d.username || '').toLowerCase();
    const toks = name.split(/\s+/).filter(Boolean);
    let s = 0;
    if (name === w) s = 100;
    else if (user && user === w) s = 95;
    else if (toks.includes(w)) s = 90;
    else if (name.startsWith(w) && w.length >= 3) s = 70;
    else if (w.length >= 4 && toks.some((x) => lev(x, w) <= 1)) s = 60;
    else if (w.length >= 4 && name.includes(w)) s = 50;
    if (s && d.is_user !== false) s += 3; // shaxsiy suhbat guruhdan ustun
    if (s) scored.push({ d, s });
  }
  scored.sort((a, b) => b.s - a.s);
  const candidates = scored.map((x) => x.d).slice(0, 5);
  const clear = scored.length === 1 || (scored.length > 1 && scored[0].s >= scored[1].s + 15);
  return { match: clear ? scored[0].d : null, candidates };
}

function createAccountAgent({ llm = null, log = console } = {}) {
  /**
   * plan(text, { contacts }) -> { action, target, text, hours, reply, via: 'rule'|'ai' }
   * AI'ga faqat egasining buyrug'i yuboriladi (contacts ham yuborilmaydi).
   */
  async function plan(text, { contacts = [] } = {}) {
    const src = norm(text).trim();
    const d = detectAccount(src, { contacts });
    const r1 = fromIntent(d);
    if (r1) return { ...r1, via: 'rule' };
    const inner = d && d.kind === 'agent' && d.text ? d.text : src; // "hisob uchun: ..." belgisi olib tashlangan
    const r2 = fromIntent(detectAccount(inner, { contacts }));
    if (r2) return { ...r2, via: 'rule' };
    if (!llm || !llm.available().length) {
      return { ...normalize({ action: 'unknown', reply: 'Buyruqni tushunish uchun AI miya sozlanmagan. Aniq buyruq yozing: «hisobni tekshir», «Ali ga salom deb yoz», «suhbatlarni ko\'rsat».' }), via: 'rule' };
    }
    const out = await llm.chat({ system: PLAN_SYSTEM, history: [{ role: 'user', text: inner.slice(0, 1500) }], maxTokens: 400, temperature: 0.2, timeoutMs: 20000 });
    const j = parseJson(out.text);
    if (!j) { log.warn?.('hisob agenti: AI JSON qaytarmadi'); return { ...normalize({ action: 'unknown', reply: 'Buyruqni aniq tushunmadim. Masalan: «Dilnozaga ertaga keling deb yoz».' }), via: 'ai' }; }
    return { ...normalize(j), via: 'ai', provider: out.provider };
  }

  return { plan };
}

module.exports = { createAccountAgent, resolveTarget, normalize, fromIntent, parseJson, PLAN_SYSTEM };
