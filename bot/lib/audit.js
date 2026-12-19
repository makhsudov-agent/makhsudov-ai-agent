'use strict';
/** Audit jurnali: muhim hodisalar (rejim o'zgarishi, to'xtatish, rad etilgan amallar...) JSONL faylga yoziladi. */
const fs = require('fs');
const path = require('path');
const { maskSecrets } = require('./security');

const MAX_BYTES = 1024 * 1024;

function createAudit({ file, log = console }) {
  const mem = [];

  function load() {
    try {
      for (const l of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-300)) { try { mem.push(JSON.parse(l)); } catch { /* buzilgan qator */ } }
    } catch { /* yangi */ }
  }
  load();

  function rotate() {
    try {
      if (fs.statSync(file).size > MAX_BYTES) {
        const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
        fs.writeFileSync(file, lines.slice(Math.floor(lines.length / 2)).join('\n') + '\n');
      }
    } catch { /* fayl yo'q */ }
  }

  /** type: mode | cancel | session | denied | panel | start | budget ... */
  function add(type, detail = '', extra = {}) {
    const e = { t: Date.now(), type, detail: maskSecrets(String(detail)).slice(0, 300), ...extra };
    mem.push(e);
    if (mem.length > 300) mem.shift();
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, JSON.stringify(e) + '\n');
      rotate();
    } catch (err) { log.warn?.('audit yozilmadi:', err.message); }
    return e;
  }

  return { add, tail: (n = 100) => mem.slice(-Math.max(1, Math.min(n, 300))).reverse() };
}

module.exports = { createAudit };
