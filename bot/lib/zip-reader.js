'use strict';
/**
 * ZIP o'qish (npm kutubxonasiz, faqat o'qish). AI xizmatlarining eksport arxivlari uchun (lib/brain-import.js).
 * Arxiv diskka ochilmaydi: kerakli fayl oqim bilan o'qiladi, shuning uchun yo'l orqali chiqib ketish (zip slip) bo'lmaydi
 * va katta arxiv xotirani to'ldirmaydi. Shifrlangan yozuvlar rad etiladi. ZIP64 qo'llanadi.
 */
const fs = require('fs');
const zlib = require('zlib');
const { Transform } = require('stream');

const EOCD = 0x06054b50, EOCD64 = 0x06064b50, LOC64 = 0x07064b50, CEN = 0x02014b50, LOC = 0x04034b50;
const MAX_ENTRIES = 200000;
const MAX_CENTRAL = 64 * 1024 * 1024;

function readAt(fd, pos, len) {
  const b = Buffer.alloc(len);
  let got = 0;
  while (got < len) { const n = fs.readSync(fd, b, got, len - got, pos + got); if (!n) break; got += n; }
  return got === len ? b : b.subarray(0, got);
}

/** { entries: [{name,size,csize,method,offset,encrypted}] } — faqat ro'yxat o'qiladi. */
function listZip(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const total = fs.fstatSync(fd).size;
    if (total < 22) throw new Error('ZIP buzilgan');
    const tailLen = Math.min(total, 65557);
    const tail = readAt(fd, total - tailLen, tailLen);
    let e = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === EOCD) { e = i; break; }
    if (e < 0) throw new Error('ZIP emas yoki to\'liq yuklanmagan');
    let count = tail.readUInt16LE(e + 10); let size = tail.readUInt32LE(e + 12); let start = tail.readUInt32LE(e + 16);
    if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) {
      const l = e - 20;
      if (l >= 0 && tail.readUInt32LE(l) === LOC64) {
        const h = readAt(fd, Number(tail.readBigUInt64LE(l + 8)), 56);
        if (h.length === 56 && h.readUInt32LE(0) === EOCD64) { count = Number(h.readBigUInt64LE(32)); size = Number(h.readBigUInt64LE(40)); start = Number(h.readBigUInt64LE(48)); }
      }
    }
    if (count > MAX_ENTRIES || size > MAX_CENTRAL || start + size > total) throw new Error('ZIP ro\'yxati noto\'g\'ri');
    const cd = readAt(fd, start, size);
    const entries = [];
    let p = 0;
    while (p + 46 <= cd.length && cd.readUInt32LE(p) === CEN) {
      const flags = cd.readUInt16LE(p + 8);
      const n = cd.readUInt16LE(p + 28); const x = cd.readUInt16LE(p + 30); const c = cd.readUInt16LE(p + 32);
      const ent = { name: cd.toString('utf8', p + 46, p + 46 + n), method: cd.readUInt16LE(p + 10), csize: cd.readUInt32LE(p + 20), size: cd.readUInt32LE(p + 24), offset: cd.readUInt32LE(p + 42), encrypted: !!(flags & 1) };
      let q = p + 46 + n; const qe = q + x;
      while (q + 4 <= qe) {
        const id = cd.readUInt16LE(q); const len = cd.readUInt16LE(q + 2); let v = q + 4;
        if (id === 1) {
          if (ent.size === 0xffffffff && v + 8 <= qe) { ent.size = Number(cd.readBigUInt64LE(v)); v += 8; }
          if (ent.csize === 0xffffffff && v + 8 <= qe) { ent.csize = Number(cd.readBigUInt64LE(v)); v += 8; }
          if (ent.offset === 0xffffffff && v + 8 <= qe) ent.offset = Number(cd.readBigUInt64LE(v));
        }
        q += 4 + len;
      }
      if (!ent.name.endsWith('/')) entries.push(ent);
      p += 46 + n + x + c;
    }
    return { entries };
  } finally { fs.closeSync(fd); }
}

/** Bitta yozuvning ochilgan oqimi. maxBytes dan oshsa xato (zip bomba himoyasi). */
function entryStream(file, ent, { maxBytes = 2 * 1024 ** 3 } = {}) {
  if (ent.encrypted) throw new Error('Arxiv parol bilan yopilgan');
  if (ent.method !== 0 && ent.method !== 8) throw new Error('ZIP siqish turi qo\'llanmaydi');
  const fd = fs.openSync(file, 'r');
  let head;
  try { head = readAt(fd, ent.offset, 30); } finally { fs.closeSync(fd); }
  if (head.length < 30 || head.readUInt32LE(0) !== LOC) throw new Error('ZIP yozuvi buzilgan');
  const start = ent.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  let seen = 0;
  const guard = new Transform({
    transform(c, _e, cb) { seen += c.length; if (seen > maxBytes) cb(new Error('Fayl juda katta')); else cb(null, c); },
  });
  if (!ent.csize) { guard.end(); return guard; }
  const src = fs.createReadStream(file, { start, end: start + ent.csize - 1 });
  src.on('error', (e) => guard.destroy(e));
  if (ent.method === 0) return src.pipe(guard);
  const inf = zlib.createInflateRaw();
  inf.on('error', (e) => guard.destroy(e));
  return src.pipe(inf).pipe(guard);
}

async function streamText(stream, maxBytes = 64 * 1024 * 1024) {
  const parts = []; let n = 0;
  for await (const c of stream) { n += c.length; if (n > maxBytes) { stream.destroy(); throw new Error('Fayl juda katta'); } parts.push(c); }
  return Buffer.concat(parts).toString('utf8');
}

/**
 * Katta JSON massivini elementma-element o'qiydi: butun fayl xotiraga yuklanmaydi (ChatGPT eksporti yuzlab MB bo'ladi).
 * Ildiz obyekt bo'lsa, u bitta element sifatida beriladi. Buzilgan element tashlab ketiladi (skipped sanaladi).
 */
async function streamJsonItems(stream, onItem, { maxItem = 128 * 1024 * 1024 } = {}) {
  let depth = 0; let inStr = false; let esc = false; let root = 0; let parts = []; let size = 0; let count = 0; let skipped = 0; let drop = false;
  const flush = async () => {
    if (!drop) { let j; try { j = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { skipped++; j = undefined; } if (j !== undefined) { count++; await onItem(j, count); } }
    else skipped++;
    parts = []; size = 0; drop = false;
  };
  for await (const c of stream) {
    let from = depth > (root === 91 ? 1 : 0) ? 0 : -1;
    for (let i = 0; i < c.length; i++) {
      const b = c[i];
      if (inStr) { if (esc) esc = false; else if (b === 92) esc = true; else if (b === 34) inStr = false; continue; }
      if (b === 34) { inStr = true; continue; }
      if (b === 123 || b === 91) {
        if (!root) { root = b; depth = 1; if (b === 123) from = i; continue; }
        if (depth === 1 && root === 91) from = i;
        depth++;
      } else if (b === 125 || b === 93) {
        depth--;
        if ((root === 91 && depth === 1) || (root === 123 && depth === 0)) { if (!drop) parts.push(Buffer.from(c.subarray(from, i + 1))); from = -1; await flush(); }
      }
    }
    if (from >= 0) { size += c.length - from; if (size > maxItem) { drop = true; parts = []; } else if (!drop) parts.push(Buffer.from(c.subarray(from))); }
  }
  if (!root) throw new Error('JSON topilmadi');
  return { count, skipped };
}

module.exports = { listZip, entryStream, streamText, streamJsonItems };
