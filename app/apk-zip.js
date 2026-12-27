'use strict';

const fs = require('fs');
const zlib = require('zlib');
const { Readable } = require('stream');

const MAX_ZIP_ENTRIES = 50000;
const MAX_CENTRAL_DIR_BYTES = 128 * 1024 * 1024;
const DEFAULT_MAX_ENTRY_BYTES = 16 * 1024 * 1024;

class ApkZipError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ApkZipError';
    this.code = code;
  }
}

function fail(code, message) { throw new ApkZipError(code, message); }
function need(buffer, offset, length, label = 'ZIP') {
  if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 || offset + length > buffer.length) {
    fail('DAMAGED_APK', `${label} tuzilmasi buzilgan.`);
  }
}
function u16(buffer, offset) { need(buffer, offset, 2); return buffer.readUInt16LE(offset); }
function u32(buffer, offset) { need(buffer, offset, 4); return buffer.readUInt32LE(offset); }

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function safeEntryName(raw) {
  const name = String(raw || '');
  if (!name || name.includes('\0') || /[\u0001-\u001f]/.test(name) || name.includes('\\')) {
    fail('UNSAFE_APK_ENTRY', 'APK ichidagi xavfsiz bo‘lmagan fayl nomi topildi.');
  }
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.split('/').includes('..')) {
    fail('UNSAFE_APK_ENTRY', 'APK ichidagi yo‘l xavfsiz emas.');
  }
  return name;
}

function findEndRecord(buffer) {
  if (buffer.length < 22) fail('DAMAGED_APK', 'Fayl buzilgan yoki APK emas.');
  const earliest = Math.max(0, buffer.length - 22 - 65535);
  for (let offset = buffer.length - 22; offset >= earliest; offset -= 1) {
    if (buffer.readUInt32LE(offset) !== 0x06054b50) continue;
    const commentLength = buffer.readUInt16LE(offset + 20);
    if (offset + 22 + commentLength === buffer.length) return offset;
  }
  fail('DAMAGED_APK', 'Fayl buzilgan yoki APK emas.');
}

/** Parse the ZIP central directory without extracting anything to disk. */
function parseZip(buffer) {
  if (!Buffer.isBuffer(buffer)) fail('DAMAGED_APK', 'Fayl o‘qilmadi.');
  const eocd = findEndRecord(buffer);
  const disk = u16(buffer, eocd + 4);
  const centralDisk = u16(buffer, eocd + 6);
  const diskEntries = u16(buffer, eocd + 8);
  const totalEntries = u16(buffer, eocd + 10);
  const centralSize = u32(buffer, eocd + 12);
  const centralOffset = u32(buffer, eocd + 16);
  if (disk !== 0 || centralDisk !== 0 || diskEntries !== totalEntries) fail('UNSUPPORTED_ZIP', 'Ko‘p qismli ZIP arxivlari qo‘llab-quvvatlanmaydi.');
  if (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) fail('UNSUPPORTED_ZIP', 'ZIP64 arxivlari hozircha qo‘llab-quvvatlanmaydi.');
  if (totalEntries > MAX_ZIP_ENTRIES) fail('TOO_MANY_ENTRIES', 'APK ichidagi fayllar soni juda ko‘p.');
  need(buffer, centralOffset, centralSize, 'Markaz katalogi');
  if (centralOffset + centralSize > eocd) fail('DAMAGED_APK', 'ZIP katalogi noto‘g‘ri joylashgan.');

  const entries = [];
  const byName = new Map();
  let cursor = centralOffset;
  for (let index = 0; index < totalEntries; index += 1) {
    need(buffer, cursor, 46, 'Katalog yozuvi');
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) fail('DAMAGED_APK', 'ZIP katalog yozuvi buzilgan.');
    const flags = u16(buffer, cursor + 8);
    const method = u16(buffer, cursor + 10);
    const expectedCrc = u32(buffer, cursor + 16);
    const compressedSize = u32(buffer, cursor + 20);
    const size = u32(buffer, cursor + 24);
    const nameLength = u16(buffer, cursor + 28);
    const extraLength = u16(buffer, cursor + 30);
    const commentLength = u16(buffer, cursor + 32);
    const diskStart = u16(buffer, cursor + 34);
    const localOffset = u32(buffer, cursor + 42);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    need(buffer, cursor + 46, nameLength + extraLength + commentLength, 'Fayl nomlari');
    if (next > centralOffset + centralSize) fail('DAMAGED_APK', 'ZIP katalogi tugallanmagan.');
    if (diskStart !== 0 || compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) fail('UNSUPPORTED_ZIP', 'ZIP64 yoki ko‘p qismli arxiv qo‘llab-quvvatlanmaydi.');
    if (flags & 0x0001 || flags & 0x0040) fail('ENCRYPTED_APK', 'Shifrangan APK fayllari o‘qilmaydi.');
    if (method !== 0 && method !== 8) fail('UNSUPPORTED_ZIP', 'APK ichidagi noma’lum siqish usuliga duch keldik.');
    // APK entry names are UTF-8 in practice. Both headers must agree exactly.
    const name = safeEntryName(buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8'));
    if (byName.has(name)) fail('DAMAGED_APK', 'APK ichidagi fayl nomlari takrorlangan.');
    if (localOffset >= centralOffset) fail('DAMAGED_APK', 'Fayl ma’lumoti noto‘g‘ri joylashgan.');
    need(buffer, localOffset, 30, 'Fayl boshi');
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) fail('DAMAGED_APK', 'ZIP lokal boshi buzilgan.');
    const localNameLength = u16(buffer, localOffset + 26);
    const localExtraLength = u16(buffer, localOffset + 28);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    need(buffer, dataOffset, compressedSize, 'Siqilgan ma’lumot');
    if (dataOffset + compressedSize > centralOffset) fail('DAMAGED_APK', 'Fayl ma’lumoti katalog ustiga tushgan.');
    const localName = buffer.subarray(localOffset + 30, localOffset + 30 + localNameLength).toString('utf8');
    if (localName !== name) fail('DAMAGED_APK', 'ZIP fayl nomlari mos kelmadi.');
    const entry = { name, size, compressedSize, method, crc32: expectedCrc, flags, dataOffset };
    entries.push(entry);
    byName.set(name, entry);
    cursor = next;
  }
  if (cursor !== centralOffset + centralSize) fail('DAMAGED_APK', 'ZIP katalog hajmlari mos kelmadi.');
  return { buffer, entries, byName, centralOffset, eocdOffset: eocd };
}

function getEntry(zip, name) {
  const entry = typeof name === 'string' ? zip.byName.get(name) : name;
  if (!entry) fail('ENTRY_NOT_FOUND', 'APK ichidagi fayl topilmadi.');
  return entry;
}

function readEntry(zip, name, maxBytes = DEFAULT_MAX_ENTRY_BYTES) {
  const entry = getEntry(zip, name);
  if (!Number.isInteger(maxBytes) || maxBytes < 0) fail('INVALID_LIMIT', 'O‘qish chegarasi noto‘g‘ri.');
  if (entry.size > maxBytes) fail('ENTRY_TOO_LARGE', 'Bu faylning hajmi preview uchun juda katta.');
  const compressed = zip.buffer.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
  let data;
  try {
    if (entry.method === 0) {
      if (entry.compressedSize !== entry.size) fail('DAMAGED_APK', 'Siqilmagan fayl hajmlari mos kelmadi.');
      data = Buffer.from(compressed);
    } else {
      data = zlib.inflateRawSync(compressed, { maxOutputLength: Math.max(1, maxBytes + 1) });
    }
  } catch (error) {
    if (error instanceof ApkZipError) throw error;
    fail('DAMAGED_APK', 'APK ichidagi faylni ochib bo‘lmadi.');
  }
  if (data.length !== entry.size || data.length > maxBytes) fail('DAMAGED_APK', 'Fayl hajmi kutilgan natijaga mos kelmadi.');
  if (crc32(data) !== entry.crc32) fail('DAMAGED_APK', 'Fayl CRC tekshiruvi muvaffaqiyatli o‘tmadi.');
  return data;
}

/**
 * Faqat zarur bo'lgan bosh baytlarni o'qiydi. Katta deflate fayllar uchun
 * butun fayfni xotiraga yuklamasdan, preview cheklanishidan keyin stream to'xtatiladi.
 */
function readEntryPrefix(zip, name, prefixBytes = 128) {
  const entry = getEntry(zip, name);
  if (!Number.isInteger(prefixBytes) || prefixBytes < 0 || prefixBytes > 1024 * 1024) {
    fail('INVALID_LIMIT', 'Preview hajm chegarasi noto‘g‘ri.');
  }
  if (entry.size <= prefixBytes) {
    const data = readEntry(zip, name, Math.max(prefixBytes, entry.size));
    return Promise.resolve({ data, truncated: false, complete: true, crcVerified: true });
  }
  if (prefixBytes === 0) {
    return Promise.resolve({ data: Buffer.alloc(0), truncated: true, complete: false, crcVerified: false });
  }
  const compressed = zip.buffer.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
  if (entry.method === 0) {
    if (entry.compressedSize !== entry.size) fail('DAMAGED_APK', 'Siqilmagan fayl hajmlari mos kelmadi.');
    const data = Buffer.from(compressed.subarray(0, prefixBytes));
    return Promise.resolve({ data, truncated: true, complete: false, crcVerified: false });
  }

  return new Promise((resolve, reject) => {
    let input;
    let inflater;
    let settled = false;
    let total = 0;
    const chunks = [];
    const damaged = () => new ApkZipError('DAMAGED_APK', 'APK ichidagi faylni ochib bo‘lmadi.');
    const cleanup = () => {
      if (input) input.destroy();
      if (inflater) inflater.destroy();
    };
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error instanceof ApkZipError ? error : damaged());
      else resolve(value);
    };
    const result = (data, complete) => ({
      data,
      truncated: !complete,
      complete,
      crcVerified: complete ? crc32(data) === entry.crc32 : false,
    });
    try {
      let offset = 0;
      input = new Readable({
        read() {
          if (offset >= compressed.length) { this.push(null); return; }
          const end = Math.min(offset + 64 * 1024, compressed.length);
          this.push(compressed.subarray(offset, end));
          offset = end;
        },
      });
      inflater = zlib.createInflateRaw();
      inflater.on('data', (chunk) => {
        if (settled) return;
        try {
          const next = total + chunk.length;
          if (next > entry.size) { finish(damaged()); return; }
          const remaining = prefixBytes - total;
          if (chunk.length >= remaining) {
            chunks.push(chunk.subarray(0, remaining));
            total = prefixBytes;
            const data = Buffer.concat(chunks, total);
            const complete = total === entry.size;
            if (complete && crc32(data) !== entry.crc32) { finish(damaged()); return; }
            finish(null, result(data, complete));
          } else {
            chunks.push(chunk);
            total = next;
          }
        } catch (error) { finish(error); }
      });
      inflater.on('end', () => {
        if (settled) return;
        try {
          const data = Buffer.concat(chunks, total);
          if (data.length !== entry.size || crc32(data) !== entry.crc32) { finish(damaged()); return; }
          finish(null, result(data, true));
        } catch (error) { finish(error); }
      });
      inflater.on('error', (error) => finish(error));
      input.on('error', (error) => finish(error));
      input.pipe(inflater);
    } catch (error) { finish(error); }
  });
}

function safeEntryNumber(bigVal, label) {
  if (bigVal < 0n || bigVal > BigInt(Number.MAX_SAFE_INTEGER)) {
    fail('UNSUPPORTED_ZIP', `${label} qo‘llab-quvvatlanmaydigan darajada katta.`);
  }
  return Number(bigVal);
}

/**
 * Fayl hajmidan qat'i nazar random-access (fd) orqali ZIP/ZIP64 katalogini ochadi.
 * Butun APK xotiraga yuklanmaydi — 2 GB+ APK fayllar ham tez va kam RAM bilan o‘qiladi.
 */
async function openZipFile(filePath, options = {}) {
  const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0 ? options.maxEntries : MAX_ZIP_ENTRIES;
  const maxCentralBytes = Number.isInteger(options.maxCentralBytes) && options.maxCentralBytes > 0 ? options.maxCentralBytes : MAX_CENTRAL_DIR_BYTES;
  const fd = await fs.promises.open(filePath, 'r');
  let closed = false;
  const close = async () => { if (!closed) { closed = true; await fd.close().catch(() => {}); } };
  const readAt = async (offset, length, label = 'ZIP') => {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0) {
      fail('DAMAGED_APK', `${label} chegarasi noto‘g‘ri.`);
    }
    const buf = Buffer.allocUnsafe(length);
    if (length === 0) return buf;
    let total = 0;
    while (total < length) {
      const { bytesRead } = await fd.read(buf, total, length - total, offset + total);
      if (bytesRead <= 0) fail('DAMAGED_APK', `${label} tuzilmasi kesilgan.`);
      total += bytesRead;
    }
    return buf;
  };

  try {
    const stat = await fd.stat();
    const fileSize = stat.size;
    if (fileSize < 22) fail('DAMAGED_APK', 'Fayl buzilgan yoki APK emas.');
    const tailLen = Math.min(fileSize, 22 + 65535);
    const tailOffset = fileSize - tailLen;
    const tail = await readAt(tailOffset, tailLen, 'ZIP oxiri');
    let eocdInTail = -1;
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) !== 0x06054b50) continue;
      const commentLen = tail.readUInt16LE(i + 20);
      if (i + 22 + commentLen === tail.length) { eocdInTail = i; break; }
    }
    if (eocdInTail < 0) fail('DAMAGED_APK', 'Fayl buzilgan yoki APK emas.');
    const eocdOffset = tailOffset + eocdInTail;
    const disk = tail.readUInt16LE(eocdInTail + 4);
    const centralDisk = tail.readUInt16LE(eocdInTail + 6);
    const diskEntries = tail.readUInt16LE(eocdInTail + 8);
    let totalEntries = tail.readUInt16LE(eocdInTail + 10);
    let centralSize = tail.readUInt32LE(eocdInTail + 12);
    let centralOffset = tail.readUInt32LE(eocdInTail + 16);
    let isZip64 = false;

    if (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff || disk === 0xffff || centralDisk === 0xffff) {
      isZip64 = true;
      if (eocdInTail < 20 || tail.readUInt32LE(eocdInTail - 20) !== 0x07064b50) {
        fail('DAMAGED_APK', 'ZIP64 locator topilmadi.');
      }
      const z64LocatorDisk = tail.readUInt32LE(eocdInTail - 16);
      const z64Offset = safeEntryNumber(tail.readBigUInt64LE(eocdInTail - 12), 'ZIP64 offset');
      const totalDisks = tail.readUInt32LE(eocdInTail - 4);
      if (z64LocatorDisk !== 0 || totalDisks > 1) fail('UNSUPPORTED_ZIP', 'Ko‘p qismli ZIP64 arxivlari qo‘llab-quvvatlanmaydi.');
      const z64 = await readAt(z64Offset, 56, 'ZIP64 katalog boshi');
      if (z64.readUInt32LE(0) !== 0x06064b50) fail('DAMAGED_APK', 'ZIP64 EOCD imzosi noto‘g‘ri.');
      const z64Disk = z64.readUInt32LE(16);
      const z64CentralDisk = z64.readUInt32LE(20);
      const z64DiskEntries = z64.readBigUInt64LE(24);
      const z64TotalEntries = z64.readBigUInt64LE(32);
      if (z64Disk !== 0 || z64CentralDisk !== 0 || z64DiskEntries !== z64TotalEntries) {
        fail('UNSUPPORTED_ZIP', 'Ko‘p qismli ZIP64 arxivlari qo‘llab-quvvatlanmaydi.');
      }
      totalEntries = safeEntryNumber(z64TotalEntries, 'Entry soni');
      centralSize = safeEntryNumber(z64.readBigUInt64LE(40), 'Markaz katalog hajmi');
      centralOffset = safeEntryNumber(z64.readBigUInt64LE(48), 'Markaz katalog offseti');
    } else if (disk !== 0 || centralDisk !== 0 || diskEntries !== totalEntries) {
      fail('UNSUPPORTED_ZIP', 'Ko‘p qismli ZIP arxivlari qo‘llab-quvvatlanmaydi.');
    }

    if (totalEntries > maxEntries) fail('TOO_MANY_ENTRIES', `APK ichidagi fayllar soni ${maxEntries} tadan ko‘p.`);
    if (centralSize > maxCentralBytes || centralOffset + centralSize > eocdOffset) {
      fail('DAMAGED_APK', 'ZIP katalogi noto‘g‘ri joylashgan yoki juda katta.');
    }

    const centralBuf = await readAt(centralOffset, centralSize, 'Markaz katalogi');
    const entries = [];
    const byName = new Map();
    let cursor = 0;
    for (let index = 0; index < totalEntries; index += 1) {
      need(centralBuf, cursor, 46, 'Katalog yozuvi');
      if (centralBuf.readUInt32LE(cursor) !== 0x02014b50) fail('DAMAGED_APK', 'ZIP katalog yozuvi buzilgan.');
      const flags = centralBuf.readUInt16LE(cursor + 8);
      const method = centralBuf.readUInt16LE(cursor + 10);
      const expectedCrc = centralBuf.readUInt32LE(cursor + 16);
      let compressedSize = centralBuf.readUInt32LE(cursor + 20);
      let size = centralBuf.readUInt32LE(cursor + 24);
      const nameLength = centralBuf.readUInt16LE(cursor + 28);
      const extraLength = centralBuf.readUInt16LE(cursor + 30);
      const commentLength = centralBuf.readUInt16LE(cursor + 32);
      let diskStart = centralBuf.readUInt16LE(cursor + 34);
      let localOffset = centralBuf.readUInt32LE(cursor + 42);
      const next = cursor + 46 + nameLength + extraLength + commentLength;
      need(centralBuf, cursor + 46, nameLength + extraLength + commentLength, 'Fayl nomlari');
      if (next > centralBuf.length) fail('DAMAGED_APK', 'ZIP katalogi tugallanmagan.');

      // ZIP64 extra field (ID = 0x0001)
      let extraPos = cursor + 46 + nameLength;
      const extraEnd = extraPos + extraLength;
      while (extraPos + 4 <= extraEnd) {
        const fieldId = centralBuf.readUInt16LE(extraPos);
        const fieldLen = centralBuf.readUInt16LE(extraPos + 2);
        const fieldStart = extraPos + 4;
        const fieldEnd = Math.min(extraEnd, fieldStart + fieldLen);
        if (fieldId === 0x0001) {
          isZip64 = true;
          let p = fieldStart;
          if (size === 0xffffffff && p + 8 <= fieldEnd) { size = safeEntryNumber(centralBuf.readBigUInt64LE(p), 'Entry hajmi'); p += 8; }
          if (compressedSize === 0xffffffff && p + 8 <= fieldEnd) { compressedSize = safeEntryNumber(centralBuf.readBigUInt64LE(p), 'Siqilgan hajm'); p += 8; }
          if (localOffset === 0xffffffff && p + 8 <= fieldEnd) { localOffset = safeEntryNumber(centralBuf.readBigUInt64LE(p), 'Lokal offset'); p += 8; }
          if (diskStart === 0xffff && p + 4 <= fieldEnd) { diskStart = centralBuf.readUInt32LE(p); }
        }
        extraPos = fieldStart + fieldLen;
      }

      if (diskStart !== 0) fail('UNSUPPORTED_ZIP', 'Ko‘p qismli ZIP arxivlari qo‘llab-quvvatlanmaydi.');
      if (flags & 0x0001 || flags & 0x0040) fail('ENCRYPTED_APK', 'Shifrangan APK fayllari o‘qilmaydi.');
      if (method !== 0 && method !== 8) fail('UNSUPPORTED_ZIP', 'APK ichidagi noma’lum siqish usuliga duch keldik.');
      const name = safeEntryName(centralBuf.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8'));
      if (byName.has(name)) fail('DAMAGED_APK', 'APK ichidagi fayl nomlari takrorlangan.');
      if (localOffset >= centralOffset) fail('DAMAGED_APK', 'Fayl ma’lumoti noto‘g‘ri joylashgan.');
      const entry = { name, size, compressedSize, method, crc32: expectedCrc, flags, localOffset, dataOffset: -1 };
      entries.push(entry);
      byName.set(name, entry);
      cursor = next;
    }
    if (cursor !== centralSize) fail('DAMAGED_APK', 'ZIP katalog hajmlari mos kelmadi.');

    const resolveDataOffset = async (entry) => {
      if (entry.dataOffset >= 0) return entry.dataOffset;
      const localHeader = await readAt(entry.localOffset, 30, 'Fayl boshi');
      if (localHeader.readUInt32LE(0) !== 0x04034b50) fail('DAMAGED_APK', 'ZIP lokal boshi buzilgan.');
      const localNameLen = localHeader.readUInt16LE(26);
      const localExtraLen = localHeader.readUInt16LE(28);
      const localName = (await readAt(entry.localOffset + 30, localNameLen, 'Lokal fayl nomi')).toString('utf8');
      if (localName !== entry.name) fail('DAMAGED_APK', 'ZIP fayl nomlari mos kelmadi.');
      const dataOffset = entry.localOffset + 30 + localNameLen + localExtraLen;
      if (dataOffset + entry.compressedSize > centralOffset) fail('DAMAGED_APK', 'Fayl ma’lumoti katalog ustiga tushgan.');
      entry.dataOffset = dataOffset;
      return dataOffset;
    };

    const readZipEntry = async (name, maxBytes = DEFAULT_MAX_ENTRY_BYTES) => {
      const entry = getEntry({ byName }, name);
      if (!Number.isInteger(maxBytes) || maxBytes < 0) fail('INVALID_LIMIT', 'O‘qish chegarasi noto‘g‘ri.');
      if (entry.size > maxBytes) fail('ENTRY_TOO_LARGE', 'Bu faylning hajmi preview uchun juda katta.');
      const dataOffset = await resolveDataOffset(entry);
      const compressed = await readAt(dataOffset, entry.compressedSize, 'Siqilgan ma’lumot');
      let data;
      try {
        if (entry.method === 0) {
          if (entry.compressedSize !== entry.size) fail('DAMAGED_APK', 'Siqilmagan fayl hajmlari mos kelmadi.');
          data = compressed;
        } else {
          data = zlib.inflateRawSync(compressed, { maxOutputLength: Math.max(1, maxBytes + 1) });
        }
      } catch (error) {
        if (error instanceof ApkZipError) throw error;
        fail('DAMAGED_APK', 'APK ichidagi faylni ochib bo‘lmadi.');
      }
      if (data.length !== entry.size || data.length > maxBytes) fail('DAMAGED_APK', 'Fayl hajmi kutilgan natijaga mos kelmadi.');
      if (crc32(data) !== entry.crc32) fail('DAMAGED_APK', 'Fayl CRC tekshiruvi muvaffaqiyatli o‘tmadi.');
      return data;
    };

    const readZipEntryPrefix = async (name, prefixBytes = 128) => {
      const entry = getEntry({ byName }, name);
      if (!Number.isInteger(prefixBytes) || prefixBytes < 0 || prefixBytes > 1024 * 1024) {
        fail('INVALID_LIMIT', 'Preview hajm chegarasi noto‘g‘ri.');
      }
      if (entry.size <= prefixBytes) {
        const data = await readZipEntry(entry, Math.max(prefixBytes, entry.size));
        return { data, truncated: false, complete: true, crcVerified: true };
      }
      if (prefixBytes === 0) {
        return { data: Buffer.alloc(0), truncated: true, complete: false, crcVerified: false };
      }
      const dataOffset = await resolveDataOffset(entry);
      if (entry.method === 0) {
        if (entry.compressedSize !== entry.size) fail('DAMAGED_APK', 'Siqilmagan fayl hajmlari mos kelmadi.');
        const data = await readAt(dataOffset, prefixBytes, 'Preview qismi');
        return { data, truncated: true, complete: false, crcVerified: false };
      }
      return new Promise((resolve, reject) => {
        let settled = false;
        let total = 0;
        const chunks = [];
        const input = fs.createReadStream(filePath, {
          start: dataOffset,
          end: Math.max(dataOffset, dataOffset + entry.compressedSize - 1),
        });
        const inflater = zlib.createInflateRaw();
        const finish = (error, value) => {
          if (settled) return;
          settled = true;
          input.destroy();
          inflater.destroy();
          if (error) reject(error instanceof ApkZipError ? error : new ApkZipError('DAMAGED_APK', 'APK ichidagi faylni ochib bo‘lmadi.'));
          else resolve(value);
        };
        inflater.on('data', (chunk) => {
          if (settled) return;
          const next = total + chunk.length;
          if (next > entry.size) { finish(new ApkZipError('DAMAGED_APK', 'APK ichidagi faylni ochib bo‘lmadi.')); return; }
          const remaining = prefixBytes - total;
          if (chunk.length >= remaining) {
            chunks.push(chunk.subarray(0, remaining));
            const data = Buffer.concat(chunks, prefixBytes);
            const complete = prefixBytes === entry.size;
            if (complete && crc32(data) !== entry.crc32) { finish(new ApkZipError('DAMAGED_APK', 'CRC mos kelmadi.')); return; }
            finish(null, { data, truncated: !complete, complete, crcVerified: complete });
          } else {
            chunks.push(chunk);
            total = next;
          }
        });
        inflater.on('end', () => {
          if (settled) return;
          const data = Buffer.concat(chunks, total);
          if (data.length !== entry.size || crc32(data) !== entry.crc32) { finish(new ApkZipError('DAMAGED_APK', 'CRC mos kelmadi.')); return; }
          finish(null, { data, truncated: false, complete: true, crcVerified: true });
        });
        inflater.on('error', finish);
        input.on('error', finish);
        input.pipe(inflater);
      });
    };

    return {
      filePath,
      fileSize,
      isZip64,
      entries,
      byName,
      centralOffset,
      eocdOffset,
      readAt,
      readEntry: readZipEntry,
      readEntryPrefix: readZipEntryPrefix,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

function entryInfo(entry) {
  return {
    name: entry.name,
    size: entry.size,
    compressedSize: entry.compressedSize,
    method: entry.method === 0 ? 'stored' : 'deflate',
    crc32: entry.crc32.toString(16).padStart(8, '0'),
  };
}

module.exports = {
  ApkZipError,
  DEFAULT_MAX_ENTRY_BYTES,
  MAX_ZIP_ENTRIES,
  MAX_CENTRAL_DIR_BYTES,
  crc32,
  parseZip,
  openZipFile,
  readEntry,
  readEntryPrefix,
  getEntry,
  entryInfo,
  safeEntryName,
};
