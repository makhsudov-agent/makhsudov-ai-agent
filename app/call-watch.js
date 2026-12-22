'use strict';
/**
 * Qo'ng'iroq kuzatuvchisi (main jarayon). Oyna yashirin yoki treyda bo'lganda renderer taymerlari sekinlashadi,
 * shuning uchun kiruvchi qo'ng'iroqni shu modul sezadi: tizim bildirishnomasini chiqaradi va rendererga holatni yuboradi.
 * Elektronsiz sinaladi: barcha tashqi amallar parametr orqali beriladi.
 */
const FAST_MS = 2500;
const SLOW_MS = 12000; // bot to'xtagan, hisob ulanmagan yoki eski versiya

function createCallWatch({ ask, send, ring, quiet, timer = setTimeout, clear = clearTimeout }) {
  let key = '';
  let ringing = '';
  let handle = null;
  let stopped = true;

  async function tick() {
    let r = null;
    try { r = await ask(); } catch { r = null; }
    if (stopped) return SLOW_MS;
    const ok = !!r && r.ok !== false && 'call' in r;
    const call = ok ? r.call : null;
    const nextKey = call ? `${call.id}|${call.phase}` : '';
    if (nextKey !== key) {
      key = nextKey;
      send(ok ? r : { ok: false, call: null });
    }
    const incoming = call && call.phase === 'incoming' ? String(call.id) : '';
    if (incoming !== ringing) {
      if (ringing) quiet();
      ringing = incoming;
      if (incoming) ring(call);
    }
    return ok ? FAST_MS : SLOW_MS;
  }

  async function loop() {
    const wait = await tick();
    if (stopped) return;
    handle = timer(loop, wait);
    handle?.unref?.();
  }

  return {
    tick,
    start() { if (!stopped) return; stopped = false; loop(); },
    stop() { stopped = true; if (handle) clear(handle); handle = null; if (ringing) quiet(); ringing = ''; key = ''; },
  };
}

/** Matnli eksport (suhbat tarixi): faqat shu uch format, nom xavfsizlanadi, hajm cheklangan. */
const TEXT_FORMATS = { txt: 'Matn', html: 'Veb sahifa', json: 'JSON' };
const MAX_TEXT = 40 * 1024 * 1024;
function textExport({ text, name, format } = {}) {
  const ext = Object.prototype.hasOwnProperty.call(TEXT_FORMATS, format) ? format : 'txt';
  const body = String(text ?? '');
  if (!body) throw new Error('Saqlanadigan matn bo\'sh');
  const buffer = Buffer.from(body, 'utf8');
  if (buffer.length > MAX_TEXT) throw new Error('Fayl juda katta (40 MB dan oshdi)');
  const base = String(name || 'suhbat').replace(/[\x00-\x1f<>:"/\\|?*]/g, '_').replace(/[. ]+$/, '').trim().slice(0, 100) || 'suhbat';
  return { buffer, file: `${base}.${ext}`, filter: { name: TEXT_FORMATS[ext], extensions: [ext] } };
}

module.exports = { createCallWatch, textExport, FAST_MS, SLOW_MS };
