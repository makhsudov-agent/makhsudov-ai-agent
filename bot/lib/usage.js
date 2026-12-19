'use strict';
/**
 * Foydalanish statistikasi (shu o'rnatma uchun): kunlik ishlar, xarajat, tokenlar, AI provayderlar, xabarlar.
 * Faqat sonlar saqlanadi: xabar matni, fayl nomi, kalit yoki kontakt hech qachon yozilmaydi.
 * data/usage.json, 120 kun. Sotuvchining admin serveriga yuborish alohida va faqat ruxsat bilan (lib/telemetry.js).
 */
const crypto = require('crypto');
const { readJson, writeJsonAtomic } = require('./store');

const KEEP_DAYS = 120;
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const emptyDay = () => ({ jobs: 0, done: 0, failed: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, cacheRead: 0, messages: 0, voice: 0, llm: {} });

/** "https://api.groq.com/openai/v1" -> "groq" */
function providerOf(base) {
  try {
    const h = new URL(base).hostname.replace(/^(api|www|router|generativelanguage|inference)\./, '');
    return h.split('.').slice(-2, -1)[0] || h;
  } catch { return 'boshqa'; }
}

function createUsage({ file, now = () => Date.now(), log = console }) {
  const data = readJson(file, null) || {};
  if (!data.instanceId) data.instanceId = crypto.randomUUID();
  if (!data.createdAt) data.createdAt = now();
  data.days = data.days || {};
  let dirty = true; let timer = null;

  function save() {
    if (!dirty) return;
    const cut = dayKey(now() - KEEP_DAYS * 86400000);
    for (const k of Object.keys(data.days)) if (k < cut) delete data.days[k];
    try { writeJsonAtomic(file, data); dirty = false; } catch (e) { log.warn?.('usage yozilmadi:', e.message); }
  }
  function touch() {
    dirty = true;
    if (!timer) { timer = setTimeout(() => { timer = null; save(); }, 2000); timer.unref?.(); }
  }
  const day = () => { const k = dayKey(now()); return (data.days[k] = data.days[k] || emptyDay()); };

  return {
    instanceId: () => data.instanceId,

    /** Jamoa ishi tugaganda (Claude Code natijasi). usage = result.usage (input_tokens, output_tokens, cache_read_input_tokens). */
    recordJob({ status, costUsd, usage } = {}) {
      const d = day();
      d.jobs++;
      if (status === 'done') d.done++; else if (status !== 'cancelled') d.failed++;
      d.costUsd = +(d.costUsd + num(costUsd)).toFixed(6);
      if (usage) {
        d.tokensIn += num(usage.input_tokens) + num(usage.cache_creation_input_tokens);
        d.tokensOut += num(usage.output_tokens);
        d.cacheRead += num(usage.cache_read_input_tokens);
      }
      touch();
    },

    /** Yengil AI chaqiruvi (chatbot, qo'ng'iroq miyasi, tasnif): provayder bo'yicha. */
    recordLlm({ base, provider, model, usage, ok = true } = {}) {
      const d = day();
      const p = provider || providerOf(base);
      const r = (d.llm[p] = d.llm[p] || { calls: 0, errors: 0, tokensIn: 0, tokensOut: 0, model: '' });
      r.calls++;
      if (!ok) r.errors++;
      if (model) r.model = String(model).slice(0, 80);
      if (usage) { r.tokensIn += num(usage.prompt_tokens ?? usage.input_tokens); r.tokensOut += num(usage.completion_tokens ?? usage.output_tokens); }
      touch();
    },

    /** Egasidan kelgan xabar (matn yoki ovoz). */
    recordMessage({ voice = false } = {}) { const d = day(); d.messages++; if (voice) d.voice++; touch(); },

    /** Oxirgi n kun: kunlar ro'yxati va jami (grafik va admin hisobot uchun). */
    summary(n = 30) {
      const days = [];
      const total = emptyDay();
      for (let i = n - 1; i >= 0; i--) {
        const k = dayKey(now() - i * 86400000);
        const d = data.days[k] || emptyDay();
        days.push({ date: k, ...d, llm: undefined, llmCalls: Object.values(d.llm).reduce((a, r) => a + r.calls, 0) });
        for (const f of ['jobs', 'done', 'failed', 'costUsd', 'tokensIn', 'tokensOut', 'cacheRead', 'messages', 'voice']) total[f] += d[f];
        for (const [p, r] of Object.entries(d.llm)) {
          const t = (total.llm[p] = total.llm[p] || { calls: 0, errors: 0, tokensIn: 0, tokensOut: 0 });
          t.calls += r.calls; t.errors += r.errors; t.tokensIn += r.tokensIn; t.tokensOut += r.tokensOut;
        }
      }
      total.costUsd = +total.costUsd.toFixed(4);
      return { instanceId: data.instanceId, since: data.createdAt, days, total };
    },
    flush: save,
  };
}

module.exports = { createUsage, providerOf, dayKey };
