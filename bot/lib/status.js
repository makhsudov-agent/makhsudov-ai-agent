'use strict';
/** Telegramdagi bitta "holat xabari": editMessageText bilan yangilanadi (>= STATUS_EDIT_MS), spam yo'q. */
const { AGENTS } = require('./agents');
const { maskSecrets } = require('./security');
const { STYLE_INFO } = require('./workflow');

const fmtClock = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const modeLabel = (m) => (m === 'full' ? '⚡ to\'liq' : '🛡 xavfsiz');

function stepLine(s, now) {
  const a = AGENTS[s.agent];
  const mark = s.status === 'running' ? '⏳' : (s.status === 'done' ? '✅' : '⚠️');
  const secs = Math.round(((s.endedAt || now) - s.startedAt) / 1000);
  const what = maskSecrets(s.progress || s.desc || a?.role || '');
  return `${a?.icon || '🤖'} ${a?.name || s.agent} — ${what} ${mark} ${secs} s`;
}

const SIZE_TEXT = { kichik: 'Kichik ish: boshqaruvchi o\'zi bajaradi', orta: 'O\'rta ish: dasturchi va sinovchi', katta: 'Katta ish: to\'liq jamoa', hisob: 'Agent hisobi amali' };
/** Tanlangan ish yo'li: egasi nega shuncha agent ishlayotganini ko'rib turadi. */
function planLine(p) {
  const st = STYLE_INFO[p.style] || STYLE_INFO.auto;
  return `${st.icon} ${SIZE_TEXT[p.size] || p.size} (${st.name.toLowerCase()})`;
}
const fmtTokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} mln` : n >= 1000 ? `${Math.round(n / 1000)} ming` : String(n));

/** Ishlayotgan yoki navbatdagi ish uchun matn. */
function renderRunning(job, now = Date.now(), position = 0) {
  const mgr = AGENTS.kibriddin?.name || 'Sardor';
  if (job.status === 'queued') {
    return position > 0 ? `🕒 Navbatga qo'shildi (#${position})` : `📥 Qabul qildim. ${mgr} jamoani yig'yapti...${job.presentation ? ' Abbos Marketing ham ishlaydi.' : ' Abbos Marketing dam oladi.'}`;
  }
  const running = job.steps.some((s) => !s.endedAt);
  const lines = [
    ...(job.plan ? [planLine(job.plan)] : []),
    running ? `👔 ${mgr} — ishni boshqarmoqda` : (job.steps.length ? `👔 ${mgr} — natijani tekshirmoqda` : `🧠 ${mgr} — rejalashtirmoqda`),
    ...job.steps.slice(-12).map((s) => stepLine(s, now)),
    '',
    `⏱ ${fmtClock(now - (job.startedAt || now))} · ${modeLabel(job.mode)}${job.denied && job.denied.length ? ` · ⛔ ${job.denied.length} rad etildi` : ''}`,
  ];
  return lines.join('\n');
}

/** Tugagan ish uchun yakuniy ko'rinish. */
function renderFinal(job, outcome, now = Date.now()) {
  const head = {
    done: '✅ Tayyor',
    error: '⚠️ Xato bilan tugadi',
    failed: '❌ Bajarilmadi',
    cancelled: '🛑 Bekor qilindi',
    timeout: '⏱ Vaqt tugadi',
  }[outcome.status] || 'ℹ️ Tugadi';
  const bits = [fmtClock(outcome.durationMs)];
  if (outcome.costUsd != null) bits.push(`💲${outcome.costUsd.toFixed(2)}`);
  if (outcome.tokens) bits.push(`🪙 ${fmtTokens(outcome.tokens)} token`);
  if (outcome.files && outcome.files.length) bits.push(`📎 ${outcome.files.length} fayl`);
  if (outcome.denied && outcome.denied.length) bits.push(`⛔ ${outcome.denied.length} rad etildi`);
  const lines = [`${head} — ${bits.join(' · ')}`];
  if (job.steps.length) lines.push('', ...job.steps.slice(-12).map((s) => stepLine(s, now)));
  return lines.join('\n');
}

class LiveStatus {
  constructor({ tg, chatId, minMs = 2500, log = console }) {
    this.tg = tg; this.chatId = chatId; this.minMs = minMs; this.log = log;
    this.id = null; this.last = null; this.lastAt = 0; this.pending = null; this.timer = null; this.dead = false; this.closed = false;
  }

  async init(text, markup) {
    const r = await this.tg.sendMessage(this.chatId, text, { markup });
    this.id = r.lastId || null;
    this.last = text; this.lastAt = Date.now();
    return this.id;
  }

  update(text, markup) {
    if (this.dead || this.closed || !this.id) return;
    this.pending = { text, markup };
    if (this.timer) return;
    const wait = Math.max(0, this.lastAt + this.minMs - Date.now());
    this.timer = setTimeout(() => { this.timer = null; this._flush(); }, wait);
  }

  async _flush() {
    const p = this.pending; this.pending = null;
    if (!p || p.text === this.last || this.dead) return;
    this.lastAt = Date.now();
    try {
      const ok = await this.tg.editText(this.chatId, this.id, p.text, p.markup);
      if (ok) this.last = p.text; else this.dead = true;
    } catch (e) { this.log.warn?.('holat xabari yangilanmadi:', e.message); }
  }

  /** Oxirgi ko'rinish: kutilayotgan yangilanishlarni bekor qilib, darhol (limit hurmat qilingan holda) yozadi. */
  async finalize(text, markup = { inline_keyboard: [] }) {
    this.closed = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.pending = null;
    if (this.dead || !this.id) return;
    const wait = Math.max(0, this.lastAt + this.minMs - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      const ok = await this.tg.editText(this.chatId, this.id, text, markup);
      if (ok) this.last = text;
    } catch (e) { this.log.warn?.('yakuniy holat yozilmadi:', e.message); }
  }
}

module.exports = { LiveStatus, renderRunning, renderFinal, fmtClock, modeLabel };
