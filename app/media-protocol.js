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

const MAX_CACHED_BYTES = 2 * 1024 * 1024 * 1024;
const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

/** Kesh yozuvi: {file, size, mime, name}. Faqat bevosita kesh papkasidagi oddiy fayl. */
function cached(dataDir, key) {
  if (!KEY.test(String(key || ''))) return null;
  const dir = cacheDir(dataDir);
  const file = path.join(dir, `${key}.bin`);
  const metaFile = path.join(dir, `${key}.json`);
  try {
    const dirStat = fs.lstatSync(dir);
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return null;
    const root = fs.realpathSync(dir);
    const stat = fs.lstatSync(file);
    const metaStat = fs.lstatSync(metaFile);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || !metaStat.isFile() || metaStat.isSymbolicLink() || metaStat.nlink !== 1) return null;
    const real = fs.realpathSync(file);
    if (!samePath(path.dirname(real), root)) return null;
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    const size = Number(meta.size);
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_CACHED_BYTES || stat.size > size) return null;
    return { file: real, have: stat.size, size, mime: String(meta.mime || '').slice(0, 200), name: String(meta.name || 'telegram-media').slice(0, 255) };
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
  let allowed = true;
  try { allowed = typeof options?.allowKey !== 'function' || Boolean(options.allowKey(key)); }
  catch { allowed = false; }
  const entry = request.method === 'GET' && allowed ? cached(dataDir, key) : null;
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

const DOCUMENT_TYPES = {
  'application/pdf': { kind: 'pdf', max: 25 * 1024 * 1024 },
  'text/plain': { kind: 'text', max: 5 * 1024 * 1024 },
  'text/markdown': { kind: 'markdown', max: 5 * 1024 * 1024 },
  'text/x-markdown': { kind: 'markdown', max: 5 * 1024 * 1024 },
  'application/json': { kind: 'text', max: 5 * 1024 * 1024 },
  'text/csv': { kind: 'text', max: 5 * 1024 * 1024 },
};
const OFFICE_EXTENSIONS = new Set(['.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp']);
const OFFICE_TYPES = new Set([
  'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

function documentKind(mime, name = '') {
  const type = String(mime || '').toLowerCase().split(';')[0].trim();
  if (DOCUMENT_TYPES[type]) return DOCUMENT_TYPES[type].kind;
  if (OFFICE_TYPES.has(type)) return 'office';
  const extension = path.extname(String(name || '')).toLowerCase();
  if (extension === '.pdf') return 'pdf';
  if (['.txt', '.md', '.markdown', '.json', '.csv', '.log'].includes(extension)) return 'text';
  if (OFFICE_EXTENSIONS.has(extension)) return 'office';
  return '';
}

/** To'liq keshlangan, ruxsatsiz format bo'lmagan hujjatni trusted main process ichida o'qiydi.
 * Renderer hech qanday absolute fayl yo'lini olmaydi; PDF data URL, matn esa xavfsiz matn sifatida qaytadi. */
function readCachedDocument(dataDir, key) {
  const entry = cached(dataDir, key);
  if (!entry) {
    const error = new Error('Hujjat keshda topilmadi yoki xavfsiz emas');
    error.code = 'cache_invalid';
    throw error;
  }
  if (entry.have < entry.size) {
    const error = new Error('Hujjat hali to\'liq yuklanmadi');
    error.code = 'cache_incomplete';
    throw error;
  }
  const kind = documentKind(entry.mime, entry.name);
  const type = DOCUMENT_TYPES[entry.mime] || (kind === 'pdf' ? DOCUMENT_TYPES['application/pdf'] : kind === 'text' || kind === 'markdown' ? DOCUMENT_TYPES['text/plain'] : null);
  if (!type || kind === 'office') {
    const error = new Error(kind === 'office' ? 'Office hujjati uchun preview qo\'shilmagan; faylni saqlang' : 'Bu hujjat formatini ko\'rib bo\'lmaydi');
    error.code = kind === 'office' ? 'office_preview_unavailable' : 'document_type_blocked';
    throw error;
  }
  if (entry.size > type.max) {
    const error = new Error(`Hujjat ${Math.round(type.max / 1048576)} MB dan katta`);
    error.code = 'document_too_large';
    throw error;
  }
  let fd;
  try {
    fd = fs.openSync(entry.file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.size !== entry.size) {
      const error = new Error('Hujjat o\'zgargani uchun o\'qish to\'xtatildi');
      error.code = 'cache_changed';
      throw error;
    }
    const current = fs.lstatSync(entry.file);
    if (current.isSymbolicLink() || current.nlink !== 1 || (current.ino && opened.ino && current.ino !== opened.ino)) {
      const error = new Error('Hujjat yo\'li o\'zgargani uchun o\'qish to\'xtatildi');
      error.code = 'cache_changed';
      throw error;
    }
    const buffer = fs.readFileSync(fd);
    if (buffer.length !== entry.size || buffer.length > type.max) {
      const error = new Error('Hujjat hajmi o\'zgargan');
      error.code = 'cache_changed';
      throw error;
    }
    if (kind === 'pdf' && !buffer.subarray(0, 1024).includes(Buffer.from('%PDF-'))) {
      const error = new Error('PDF signature topilmadi');
      error.code = 'document_type_blocked';
      throw error;
    }
    const name = saveName(entry.name);
    if (kind === 'pdf') return { kind, name, size: buffer.length, mime: 'application/pdf', dataUrl: `data:application/pdf;base64,${buffer.toString('base64')}` };
    const text = buffer.toString('utf8');
    if (text.includes('\0')) {
      const error = new Error('Matn hujjatida binary belgi bor');
      error.code = 'document_type_blocked';
      throw error;
    }
    return { kind, name, size: buffer.length, mime: type === DOCUMENT_TYPES['text/plain'] ? 'text/plain' : entry.mime, text };
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* already closed */ } }
  }
}

module.exports = { SCHEME, PRIVILEGES, cacheDir, cached, parseRange, safeType, growingStream, respond, saveName, documentKind, readCachedDocument, DOCUMENT_TYPES };
