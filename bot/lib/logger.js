'use strict';
/** Kunlik aylanuvchi log fayli (7 kun), xotirada oxirgi qatorlar, sirlar maskalanadi. */
const fs = require('fs');
const path = require('path');
const { maskSecrets } = require('./security');

function createLogger({ dir, retentionDays = 7, ringSize = 600, quiet = false } = {}) {
  const ring = [];
  const listeners = new Set();
  let cleanedAt = 0;

  const pad = (n) => String(n).padStart(2, '0');
  const dayStamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  function fmt(a) {
    if (a instanceof Error) return a.stack || a.message;
    if (typeof a === 'string') return a;
    try { return JSON.stringify(a); } catch { return String(a); }
  }

  function cleanup() {
    if (!dir) return;
    try {
      const cutoff = Date.now() - retentionDays * 86400000;
      for (const f of fs.readdirSync(dir)) {
        if (!/^bot-\d{4}-\d{2}-\d{2}\.log$/.test(f)) continue;
        const p = path.join(dir, f);
        if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p);
      }
    } catch { /* e'tiborsiz */ }
  }

  function write(level, args) {
    const now = new Date();
    const msg = maskSecrets(args.map(fmt).join(' '));
    const line = `${now.toISOString()} [${level}] ${msg}`;
    ring.push({ t: now.getTime(), level, msg });
    if (ring.length > ringSize) ring.shift();
    if (!quiet) (level === 'error' ? console.error : console.log)(`${now.toTimeString().slice(0, 8)} ${msg}`);
    if (dir) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(path.join(dir, `bot-${dayStamp(now)}.log`), line + '\n');
        if (Date.now() - cleanedAt > 6 * 3600000) { cleanedAt = Date.now(); cleanup(); }
      } catch { /* log yozilmasa ham bot ishlayversin */ }
    }
    for (const l of listeners) { try { l({ t: now.getTime(), level, msg }); } catch { /* e'tiborsiz */ } }
  }

  return {
    info: (...a) => write('info', a),
    warn: (...a) => write('warn', a),
    error: (...a) => write('error', a),
    tail: (n = 20) => ring.slice(-Math.max(1, Math.min(n, ringSize))),
    onLine: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    cleanup,
    dayStamp,
  };
}

module.exports = { createLogger };
