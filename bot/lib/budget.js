'use strict';
/** Xarajat hisobi: kunlik/haftalik/jami, kunlik limit. */
const { readJson, writeJsonAtomic } = require('./store');

function createBudget({ file, maxPerJob = 0, daily = 0, log = console }) {
  const data = readJson(file, { days: {}, total: 0, jobs: 0 });
  if (!data.days) data.days = {};

  const key = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const save = () => { try { writeJsonAtomic(file, data); } catch (e) { log.warn?.('budget yozilmadi:', e.message); } };

  function today() { return data.days[key()] || 0; }
  function week() {
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += data.days[key(new Date(Date.now() - i * 86400000))] || 0;
    return sum;
  }

  return {
    maxPerJob, daily,
    record(usd) {
      data.jobs = (data.jobs || 0) + 1;
      if (usd > 0) {
        data.days[key()] = (data.days[key()] || 0) + usd;
        data.total = (data.total || 0) + usd;
      }
      const cutoff = key(new Date(Date.now() - 120 * 86400000));
      for (const k of Object.keys(data.days)) if (k < cutoff) delete data.days[k];
      save();
    },
    today, week,
    /** Oxirgi n kun: [{ date, cost }] (eskidan yangiga). */
    series(n = 14) {
      const out = [];
      for (let i = n - 1; i >= 0; i--) { const k = key(new Date(Date.now() - i * 86400000)); out.push({ date: k, cost: data.days[k] || 0 }); }
      return out;
    },
    total: () => data.total || 0,
    jobs: () => data.jobs || 0,
    canStart() {
      if (daily > 0 && today() >= daily) {
        return { ok: false, reason: `Kunlik xarajat limiti tugadi: bugun $${today().toFixed(2)} / $${daily.toFixed(2)}` };
      }
      return { ok: true };
    },
    summary() {
      return { today: today(), week: week(), total: data.total || 0, daily, maxPerJob, jobs: data.jobs || 0 };
    },
  };
}

module.exports = { createBudget };
