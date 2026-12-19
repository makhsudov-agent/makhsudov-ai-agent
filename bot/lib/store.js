'use strict';
/** JSON fayllarni atomik yozish (tmp + rename) va oddiy holat ombori. */
const fs = require('fs');
const path = require('path');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function sleepSync(ms) { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* e'tiborsiz */ } }

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const body = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmp, body);
  for (let i = 0; i < 4; i++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (i === 3) {
        // Windows'da fayl band bo'lsa: oxirgi chora - to'g'ridan-to'g'ri yozish
        try { fs.writeFileSync(file, body); fs.unlinkSync(tmp); return; } catch (e2) { try { fs.unlinkSync(tmp); } catch { /* yo'q */ } throw e2; }
      }
      sleepSync(25 * (i + 1));
    }
  }
}

/** Bot holati: oxirgi suhbat, loyiha bo'yicha sessiyalar, rejim. */
function createState(file, log) {
  const defaults = { sessionId: null, sessions: {}, lastProject: null, mode: null, fullUntil: 0 };
  const data = { ...defaults, ...readJson(file, {}) };
  if (!data.sessions || typeof data.sessions !== 'object') data.sessions = {};
  return {
    data,
    save() {
      try { writeJsonAtomic(file, data); } catch (e) { (log || console).warn?.('state yozilmadi:', e.message); }
    },
  };
}

module.exports = { readJson, writeJsonAtomic, createState };
