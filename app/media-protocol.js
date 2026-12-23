'use strict';
/**
 * tgmedia://m/<kalit>: Telegram media keshidan oqim (Range bilan). Fayl hali yuklanayotgan bo'lsa ham ko'rsatiladi:
 * oqim kerakli baytlar kelishini kutadi. Faqat kesh papkasidagi, kaliti 32 belgili fayllar beriladi.
 */
const fs = require('fs');
const path = require('path');

const SCHEME = 'tgmedia';
const KEY = /^[0-9a-f]{32}$/;
const CHUNK = 256 * 1024;
const PRIVILEGES = { scheme: SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } };

const cacheDir = (dataDir) => path.resolve(path.join(dataDir, 'tmp', 'account-media'));

/** Kesh yozuvi: {file, size, mime, name}. Noto'g'ri kalit, havola (symlink) yoki buzilgan meta bo'lsa null. */
function cached(dataDir, key) {
  if (!KEY.test(String(key || ''))) return null;
  const file = path.join(cacheDir(dataDir), `${key}.bin`);
  try {
    const stat = fs.lstatSync(file);
    const meta = JSON.parse(fs.readFileSync(path.join(cacheDir(dataDir), `${key}.json`), 'utf8'));
    if (!stat.isFile() || stat.isSymbolicLink() || !(Number(meta.size) > 0)) return null;
    return { file, have: stat.size, size: Number(meta.size), mime: String(meta.mime || ''), name: String(meta.name || 'telegram-media') };
  } catch { return null; }
}

function safeType(mime) {
  const type = String(mime).toLowerCase();
  if (type === 'video/quicktime' || type === 'video/x-m4v') return 'video/mp4';
  if (type === 'image/svg+xml') return 'application/octet-stream';
  return /^(image|video|audio)\/[a-z0-9.+-]+$/.test(type) ? type : 'application/octet-stream';
}

/** "bytes=a-b" -> [a, b]; sarlavha yo'q bo'lsa null; noto'g'ri bo'lsa false. */
function parseRange(header, size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m || (!m[1] && !m[2])) return false;
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start > end || start >= size) return false;
  return [start, end];
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Fayl bo'lagi oqimi: baytlar hali kelmagan bo'lsa o'sishini kutadi, `stallMs` davomida o'smasa to'xtaydi. */
function growingStream(file, start, end, { stallMs = 45000, tickMs = 120 } = {}) {
  let at = start;
  let handle = null;
  let closed = false;
  const close = async () => { closed = true; const h = handle; handle = null; if (h) await h.close().catch(() => {}); };
  return new ReadableStream({
    async pull(controller) {
      try {
        if (!handle) handle = await fs.promises.open(file, 'r');
        let waited = 0;
        let grown = 0;
        while (!closed) {
          const want = Math.min(CHUNK, end - at + 1);
          const { bytesRead, buffer } = await handle.read(Buffer.allocUnsafe(want), 0, want, at);
          if (bytesRead > 0) {
            at += bytesRead;
            controller.enqueue(new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead));
            if (at > end) { await close(); controller.close(); }
            return;
          }
          const { size } = await handle.stat(); // fayl o'syapti, faqat bu joyga hali yetmagan: xato emas
          if (size > grown) { grown = size; waited = 0; }
          if (waited >= stallMs) throw new Error('media kelmayapti');
          await pause(tickMs);
          waited += tickMs;
        }
      } catch (e) {
        const gone = closed;
        await close();
        if (!gone) controller.error(e);
      }
    },
    cancel: close,
  }, { highWaterMark: 1 });
}

function respond(request, dataDir, options) {
  let key = '';
  try { const u = new URL(request.url); if (u.host === 'm') key = u.pathname.slice(1); } catch { /* noto'g'ri manzil: 404 */ }
  const entry = request.method === 'GET' ? cached(dataDir, key) : null;
  if (!entry) return new Response(null, { status: 404 });
  const range = parseRange(request.headers.get('range'), entry.size);
  if (range === false) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${entry.size}` } });
  const [start, end] = range || [0, entry.size - 1];
  const headers = { 'Content-Type': safeType(entry.mime), 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  // Sahifa kodi faqat stikerni o'qiy oladi (harakatlantirish uchun); boshqa media img/video orqali ko'rinadi, xolos
  if (entry.mime === 'application/x-tgsticker') headers['Access-Control-Allow-Origin'] = '*';
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${entry.size}`;
  return new Response(growingStream(entry.file, start, end, options), { status: range ? 206 : 200, headers });
}

const saveName = (name) => {
  const clean = path.basename(String(name || '')).replace(/[\x00-\x1f<>:"/\\|?*]/g, '_').replace(/[. ]+$/, '').trim();
  return clean.length > 120 ? clean.slice(0, 100) + path.extname(clean).slice(0, 12) : clean || 'telegram-media';
};

module.exports = { SCHEME, PRIVILEGES, cacheDir, cached, parseRange, safeType, growingStream, respond, saveName };
