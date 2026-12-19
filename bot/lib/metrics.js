'use strict';
/**
 * Qo'ng'iroq tezligi o'lchovlari. Eng muhimi TTFA (time to first audio): egasi gapini tugatgandan birinchi javob ovozigacha.
 *   - 'ttfa'  : sidecar o'lchaydi ({ mode: 'live' | 'classic', ttfa })
 *   - 'turn'  : oddiy rejimda server bosqichlari ({ stt, brain, ttsFirst, ttfa (serverda), total })
 * Xotirada oxirgi `max` yozuv, ixtiyoriy JSONL fayl (qayta ishga tushganda tiklanadi). p50/p95: eng yaqin-rang usuli.
 */
const fs = require('fs');
const path = require('path');

const FILE_MAX_BYTES = 256 * 1024;

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(sorted.length, rank) - 1];
}

function createMetrics({ file = '', max = 500, log = console } = {}) {
  const rows = [];

  if (file) {
    try {
      for (const l of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-max)) { try { rows.push(JSON.parse(l)); } catch { /* buzilgan qator */ } }
    } catch { /* yangi */ }
  }

  function rotate() {
    try {
      if (fs.statSync(file).size > FILE_MAX_BYTES) fs.writeFileSync(file, rows.slice(-Math.floor(max / 2)).map((r) => JSON.stringify(r)).join('\n') + '\n');
    } catch { /* fayl yo'q */ }
  }

  /** kind: 'ttfa' | 'turn'; data: { ...raqamlar (ms), mode }. Faqat chekli raqamlar saqlanadi. */
  function record(kind, data = {}) {
    const row = { t: Date.now(), kind };
    for (const [k, v] of Object.entries(data)) {
      if (k === 'mode') row.mode = String(v).slice(0, 12);
      else if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 10 * 60 * 1000) row[k] = Math.round(v);
    }
    rows.push(row);
    if (rows.length > max) rows.splice(0, rows.length - max);
    if (file) {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.appendFileSync(file, JSON.stringify(row) + '\n');
        rotate();
      } catch (e) { log.warn?.('metrika yozilmadi:', e.message); }
    }
    return row;
  }

  /** { [kind]: { n, [maydon]: { n, p50, p95 } } } oxirgi `last` ta yozuv bo'yicha (kind va mode bo'yicha). */
  function summary({ last = 100, mode = '' } = {}) {
    const out = {};
    const pool = rows.filter((r) => !mode || r.mode === mode).slice(-last);
    for (const r of pool) {
      const bucket = out[r.kind] || (out[r.kind] = { n: 0, _v: {} });
      bucket.n++;
      for (const [k, v] of Object.entries(r)) if (typeof v === 'number' && k !== 't') (bucket._v[k] || (bucket._v[k] = [])).push(v);
    }
    for (const b of Object.values(out)) {
      for (const [k, arr] of Object.entries(b._v)) { arr.sort((x, y) => x - y); b[k] = { n: arr.length, p50: percentile(arr, 50), p95: percentile(arr, 95) }; }
      delete b._v;
    }
    return out;
  }

  const sec = (ms) => `${(ms / 1000).toFixed(1)} s`;

  /** Odam o'qiydigan qisqa matn (yoki '' agar o'lchov yo'q). */
  function describe(opts = {}) {
    const s = summary(opts);
    const parts = [];
    for (const mode of ['live', 'classic']) {
      const m = summary({ ...opts, mode }).ttfa;
      if (m?.ttfa) parts.push(`${mode === 'live' ? 'Live' : 'oddiy'}: p50 ${sec(m.ttfa.p50)} · p95 ${sec(m.ttfa.p95)} (${m.ttfa.n} gap)`);
    }
    const t = s.turn;
    if (t && !parts.length && t.ttfa) parts.push(`oddiy (serverda): p50 ${sec(t.ttfa.p50)} · p95 ${sec(t.ttfa.p95)} (${t.n} gap)`);
    return parts.join('; ');
  }

  return { record, summary, describe, count: () => rows.length };
}

module.exports = { createMetrics, percentile };
