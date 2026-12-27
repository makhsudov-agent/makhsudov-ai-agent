'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseZip, openZipFile, readEntry, readEntryPrefix, entryInfo, ApkZipError } = require('./apk-zip');
const { parseManifest, parseBinaryXml, treeToXml, ManifestError, MAX_MANIFEST_BYTES } = require('./apk-manifest');

// Umumiy APK fayl hajmiga limit yo'q: ZIP64 random-access (fd) va streaming SHA-256 ishlatiladi.
// Faqat alohida entry preview (manifest/DEX/text/rasm) xotira xavfsizligi uchun chegaralanadi.
const MAX_APK_BYTES = null;
const MAX_SESSIONS = 16;
const MAX_DEX_BYTES = 32 * 1024 * 1024;
const MAX_DEX_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_ARSC_BYTES = 16 * 1024 * 1024;
const MAX_INSPECT_OUTPUT_BYTES = 96 * 1024 * 1024;
const MAX_TEXT_PREVIEW_BYTES = 1024 * 1024;
const MAX_IMAGE_PREVIEW_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES_PREVIEW = 10000;
const BINARY_PREVIEW_BYTES = 128;

class ApkReaderError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ApkReaderError';
    this.code = code;
  }
}

function fail(code, message) { throw new ApkReaderError(code, message); }
function u16(buffer, offset) {
  if (offset < 0 || offset + 2 > buffer.length) fail('DAMAGED_APK', 'Binary/header tuzilmasi kesilgan.');
  return buffer.readUInt16LE(offset);
}
function u32(buffer, offset) {
  if (offset < 0 || offset + 4 > buffer.length) fail('DAMAGED_APK', 'Binary/header tuzilmasi kesilgan.');
  return buffer.readUInt32LE(offset);
}
function u64(buffer, offset) {
  if (offset < 0 || offset + 8 > buffer.length) fail('DAMAGED_APK', 'Binary/header tuzilmasi kesilgan.');
  return buffer.readBigUInt64LE(offset);
}
function sha256(buffer) { return crypto.createHash('sha256').update(buffer).digest('hex'); }
function fileName(filePath) { return String(filePath || 'APK').split(/[\\/]/).pop() || 'APK'; }
function normalizedPath(filePath) {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function validateApkPath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) fail('INVALID_PATH', 'APK fayl yo‘li bo‘sh.');
  if (filePath.includes('\0') || filePath.length > 4096) fail('INVALID_PATH', 'APK fayl yo‘li noto‘g‘ri.');
  if (!path.isAbsolute(filePath)) fail('INVALID_PATH', 'Faqat to‘liq lokal fayl yo‘li ruxsat etiladi.');
  if (path.extname(filePath).toLowerCase() !== '.apk') fail('INVALID_EXTENSION', 'Faqat .apk fayllari qo‘llab-quvvatlanadi.');
  let stat;
  try { stat = fs.lstatSync(filePath); }
  catch { fail('FILE_NOT_FOUND', 'APK fayli topilmadi.'); }
  if (!stat.isFile() || stat.isSymbolicLink()) fail('UNSAFE_FILE', 'Fayl oddiy regular fayl bo‘lishi kerak.');
  if (stat.size <= 0) fail('EMPTY_FILE', 'APK fayli bo‘sh.');
  return stat;
}

function entryCategory(name) {
  if (name === 'AndroidManifest.xml') return 'manifest';
  if (/^classes(?:\d+)?\.dex$/i.test(name)) return 'dex';
  if (name === 'resources.arsc' || name.startsWith('res/')) return 'resources';
  if (name.startsWith('lib/')) return 'native';
  if (name.startsWith('assets/')) return 'assets';
  if (name.startsWith('META-INF/')) return 'signature';
  return 'other';
}

function parseDexHeader(buffer, name, expectedSize = null) {
  const totalSize = Number.isInteger(expectedSize) && expectedSize > 0 ? expectedSize : buffer.length;
  const result = { name, size: totalSize, valid: false };
  if (!Buffer.isBuffer(buffer) || buffer.length < 112) { result.error = 'DEX boshi juda qisqadir.'; return result; }
  const magic = buffer.subarray(0, 8).toString('latin1');
  if (!/^dex\n\d{3}\0$/.test(magic)) { result.error = 'DEX magic mos kelmadi.'; return result; }
  result.version = magic.slice(4, 7);
  result.fileSize = u32(buffer, 32);
  result.headerSize = u32(buffer, 36);
  const endian = u32(buffer, 40);
  if (result.headerSize < 112 || result.fileSize < result.headerSize || result.fileSize > totalSize || endian !== 0x12345678) {
    result.error = 'DEX header qiymatlari noto‘g‘ri.';
    return result;
  }
  const tables = [
    ['strings', 56, 60, 4], ['types', 64, 68, 4], ['protos', 72, 76, 12],
    ['fields', 80, 84, 8], ['methods', 88, 92, 8], ['classes', 96, 100, 32],
  ];
  for (const [key, countOffset, offsetOffset, itemSize] of tables) {
    const count = u32(buffer, countOffset);
    const offset = u32(buffer, offsetOffset);
    if (count > 10000000 || (count > 0 && (offset < result.headerSize || offset > result.fileSize || count > Math.floor((result.fileSize - offset) / itemSize)))) {
      result.error = `DEX ${key} jadvali noto‘g‘ri.`;
      return result;
    }
    result[key] = count;
  }
  result.dataSize = u32(buffer, 104);
  result.dataOffset = u32(buffer, 108);
  if (result.dataOffset > result.fileSize || result.dataSize > result.fileSize - result.dataOffset) {
    result.error = 'DEX data sektori noto‘g‘ri.';
    return result;
  }
  result.valid = true;
  return result;
}

function parseArscHeader(buffer) {
  const result = { valid: false };
  if (!Buffer.isBuffer(buffer) || buffer.length < 12 || u16(buffer, 0) !== 0x0002) {
    result.error = 'resources.arsc boshi noto‘g‘ri.';
    return result;
  }
  result.headerSize = u16(buffer, 2);
  result.size = u32(buffer, 4);
  result.packageCount = u32(buffer, 8);
  result.valid = result.headerSize >= 12 && result.size >= result.headerSize && result.size <= buffer.length && result.packageCount <= 100000;
  if (!result.valid) result.error = 'resources.arsc header qiymatlari noto‘g‘ri.';
  return result;
}

// APK Signing Block ID'lari. Bu nafaqat imzo fayllarini, balki v2/v3/v3.1
// bloklarini ham struktura sifatida taniydi; kriptografik tekshiruv bajarmaydi.
const SIGNING_BLOCK_IDS = new Map([
  [0x7109871a, 'v2'],
  [0xf05368c0, 'v3'],
  [0x1b93ad61, 'v3.1'],
]);

function parseApkSigningBlock(buffer, centralOffset) {
  const result = { present: false, valid: false, schemes: [], pairIds: [], pairs: [], cryptographicVerification: false };
  if (!Buffer.isBuffer(buffer) || !Number.isInteger(centralOffset) || centralOffset < 24 || centralOffset > buffer.length) return result;
  if (buffer.subarray(centralOffset - 16, centralOffset).toString('ascii') !== 'APK Sig Block 42') return result;
  result.present = true;
  try {
    const footerSize = u64(buffer, centralOffset - 24);
    if (footerSize < 24n || footerSize > BigInt(centralOffset)) {
      result.error = 'Signing block hajmi noto‘g‘ri.';
      return result;
    }
    const totalSize = footerSize + 8n;
    if (totalSize > BigInt(centralOffset)) {
      result.error = 'Signing block hajmi APK chegarasidan tashqarida.';
      return result;
    }
    const start = centralOffset - Number(totalSize);
    if (start < 0 || u64(buffer, start) !== footerSize) {
      result.error = 'Signing block boshi mos kelmadi.';
      return result;
    }
    const end = centralOffset - 24;
    let cursor = start + 8;
    while (cursor < end) {
      if (end - cursor < 8) { result.error = 'Signing block juftligi kesilgan.'; return result; }
      const length = u64(buffer, cursor);
      if (length < 4n || length > BigInt(end - cursor - 8)) {
        result.error = 'Signing block juftligi buzilgan.';
        return result;
      }
      const id = u32(buffer, cursor + 8);
      const scheme = SIGNING_BLOCK_IDS.get(id) || null;
      const pair = { id: `0x${id.toString(16).padStart(8, '0')}`, scheme, size: Number(length) };
      result.pairIds.push(pair.id);
      result.pairs.push(pair);
      if (scheme && !result.schemes.includes(scheme)) result.schemes.push(scheme);
      cursor += 8 + Number(length);
    }
    if (cursor !== end) { result.error = 'Signing block juftliklari tugallanmadi.'; return result; }
    result.valid = true;
  } catch (error) {
    result.error = error instanceof ApkReaderError ? error.message : 'Signing block o‘qilmadi.';
  }
  return result;
}

async function parseApkSigningBlockFromFile(zip) {
  const result = { present: false, valid: false, schemes: [], pairIds: [], pairs: [], cryptographicVerification: false };
  const centralOffset = zip.centralOffset;
  if (!Number.isSafeInteger(centralOffset) || centralOffset < 24) return result;
  const footer = await zip.readAt(centralOffset - 24, 24, 'Signing block footer');
  if (footer.subarray(8, 24).toString('ascii') !== 'APK Sig Block 42') return result;
  result.present = true;
  try {
    const footerSize = footer.readBigUInt64LE(0);
    if (footerSize < 24n || footerSize > BigInt(centralOffset) || footerSize > 64n * 1024n * 1024n) {
      result.error = 'Signing block hajmi noto‘g‘ri yoki juda katta.';
      return result;
    }
    const totalSize = Number(footerSize + 8n);
    const start = centralOffset - totalSize;
    if (start < 0) { result.error = 'Signing block APK chegarasidan tashqarida.'; return result; }
    const block = await zip.readAt(start, totalSize, 'APK Signing Block');
    if (block.readBigUInt64LE(0) !== footerSize) { result.error = 'Signing block boshi mos kelmadi.'; return result; }
    const end = totalSize - 24;
    let cursor = 8;
    while (cursor < end) {
      if (end - cursor < 8) { result.error = 'Signing block juftligi kesilgan.'; return result; }
      const length = block.readBigUInt64LE(cursor);
      if (length < 4n || length > BigInt(end - cursor - 8)) {
        result.error = 'Signing block juftligi buzilgan.';
        return result;
      }
      const id = block.readUInt32LE(cursor + 8);
      const scheme = SIGNING_BLOCK_IDS.get(id) || null;
      const pair = { id: `0x${id.toString(16).padStart(8, '0')}`, scheme, size: Number(length) };
      result.pairIds.push(pair.id);
      result.pairs.push(pair);
      if (scheme && !result.schemes.includes(scheme)) result.schemes.push(scheme);
      cursor += 8 + Number(length);
    }
    if (cursor !== end) { result.error = 'Signing block juftliklari tugallanmadi.'; return result; }
    result.valid = true;
  } catch (error) {
    result.error = error instanceof ApkReaderError ? error.message : 'Signing block o‘qilmadi.';
  }
  return result;
}

function inspectApkBuffer(buffer, sourceName) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) fail('DAMAGED_APK', 'APK buferi bo‘sh.');
  const zip = parseZip(buffer);
  if (!zip.byName.has('AndroidManifest.xml')) fail('MISSING_MANIFEST', 'APK ichidagi AndroidManifest.xml topilmadi.');
  const manifestBytes = readEntry(zip, 'AndroidManifest.xml', MAX_MANIFEST_BYTES);
  const manifest = parseManifest(manifestBytes);
  const entries = zip.entries.slice(0, MAX_ENTRIES_PREVIEW).map((entry) => ({ ...entryInfo(entry), category: entryCategory(entry.name) }));
  const warnings = [];
  if (zip.entries.length > MAX_ENTRIES_PREVIEW) warnings.push('Fayl ro‘yxati cheklangan holda ko‘rsatildi.');

  let inspectedOutput = manifestBytes.length;
  const dex = [];
  const dexEntries = zip.entries.filter((entry) => entryCategory(entry.name) === 'dex');
  let dexTotal = 0;
  for (const entry of dexEntries) {
    if (dex.length >= 16) { warnings.push('DEX fayllarining ro‘yxati 16 taga cheklandi.'); break; }
    if (entry.size > MAX_DEX_BYTES || dexTotal + entry.size > MAX_DEX_TOTAL_BYTES || inspectedOutput + entry.size > MAX_INSPECT_OUTPUT_BYTES) {
      dex.push({ name: entry.name, size: entry.size, valid: false, error: 'DEX hajmi preview limitidan katta.' });
      warnings.push(`${entry.name} DEX preview uchun limitdan katta.`);
      continue;
    }
    try {
      const data = readEntry(zip, entry.name, MAX_DEX_BYTES);
      dexTotal += data.length;
      inspectedOutput += data.length;
      dex.push(parseDexHeader(data, entry.name));
    } catch (error) {
      dex.push({ name: entry.name, size: entry.size, valid: false, error: error.message || 'DEX o‘qilmadi.' });
    }
  }

  let arsc = { present: false };
  const arscEntry = zip.byName.get('resources.arsc');
  if (arscEntry) {
    arsc = { present: true, size: arscEntry.size };
    if (arscEntry.size > MAX_ARSC_BYTES || inspectedOutput + arscEntry.size > MAX_INSPECT_OUTPUT_BYTES) {
      arsc.error = 'resources.arsc hajmi preview limitidan katta.';
    } else {
      try {
        const data = readEntry(zip, 'resources.arsc', MAX_ARSC_BYTES);
        inspectedOutput += data.length;
        arsc = { ...arsc, ...parseArscHeader(data) };
      } catch (error) { arsc.error = error.message || 'resources.arsc o‘qilmadi.'; }
    }
  }

  const abis = [...new Set(zip.entries.filter((entry) => entry.name.startsWith('lib/')).map((entry) => entry.name.split('/')[1]).filter(Boolean))];
  const signatureFiles = zip.entries.filter((entry) => /^META-INF\/.*\.(SF|RSA|DSA|EC)$/i.test(entry.name)).map(entryInfo);
  const signingBlock = parseApkSigningBlock(buffer, zip.centralOffset);
  if (signingBlock.present && !signingBlock.valid) warnings.push('APK Signing Block strukturasini to‘liq o‘qib bo‘lmadi.');
  if (!signatureFiles.length && !signingBlock.present) warnings.push('APK da tanilgan imzo fayllari topilmadi.');
  const totalUncompressed = zip.entries.reduce((sum, entry) => sum + entry.size, 0);
  const countCategory = (category) => zip.entries.filter((entry) => entryCategory(entry.name) === category).length;
  return {
    fileName: fileName(sourceName),
    size: buffer.length,
    sha256: sha256(buffer),
    manifest,
    entries,
    entryCount: zip.entries.length,
    totalUncompressed,
    abis,
    dex,
    resources: arsc,
    signature: {
      v1Files: signatureFiles,
      apkSigningBlock: signingBlock,
      cryptographicVerification: false,
      note: 'Imzo strukturasi aniqlanadi; kriptografik tasdiqlanmaydi.',
    },
    stats: {
      entries: zip.entries.length,
      dex: dexEntries.length,
      resources: countCategory('resources'),
      native: countCategory('native'),
      assets: countCategory('assets'),
    },
    warnings,
  };
}

async function inspectApkFile(filePath) {
  const before = validateApkPath(filePath);
  const zip = await openZipFile(filePath);
  try {
    if (!zip.byName.has('AndroidManifest.xml')) fail('MISSING_MANIFEST', 'APK ichidagi AndroidManifest.xml topilmadi.');
    const manifestBytes = await zip.readEntry('AndroidManifest.xml', MAX_MANIFEST_BYTES);
    const manifest = parseManifest(manifestBytes);
    const entries = zip.entries.slice(0, MAX_ENTRIES_PREVIEW).map((entry) => ({ ...entryInfo(entry), category: entryCategory(entry.name) }));
    const warnings = [];
    if (zip.entries.length > MAX_ENTRIES_PREVIEW) warnings.push(`Fayl ro‘yxati dastlabki ${MAX_ENTRIES_PREVIEW} taga cheklandi.`);

    let inspectedOutput = manifestBytes.length;
    const dex = [];
    const dexEntries = zip.entries.filter((entry) => entryCategory(entry.name) === 'dex');
    let dexTotal = 0;
    for (const entry of dexEntries) {
      if (dex.length >= 32) { warnings.push('DEX fayllarining ro‘yxati 32 taga cheklandi.'); break; }
      try {
        if (entry.size > MAX_DEX_BYTES || dexTotal + entry.size > MAX_DEX_TOTAL_BYTES || inspectedOutput + entry.size > MAX_INSPECT_OUTPUT_BYTES) {
          // Katta APK’da barcha DEX’larni RAM’ga olmasdan, 112 baytlik header orqali tekshiramiz.
          const prefix = await zip.readEntryPrefix(entry.name, 112);
          dex.push({ ...parseDexHeader(prefix.data, entry.name, entry.size), headerOnly: true });
        } else {
          const data = await zip.readEntry(entry.name, MAX_DEX_BYTES);
          dexTotal += data.length;
          inspectedOutput += data.length;
          dex.push(parseDexHeader(data, entry.name));
        }
      } catch (error) {
        dex.push({ name: entry.name, size: entry.size, valid: false, error: error.message || 'DEX o‘qilmadi.' });
      }
    }

    let arsc = { present: false };
    const arscEntry = zip.byName.get('resources.arsc');
    if (arscEntry) {
      arsc = { present: true, size: arscEntry.size };
      if (arscEntry.size > MAX_ARSC_BYTES || inspectedOutput + arscEntry.size > MAX_INSPECT_OUTPUT_BYTES) {
        arsc.error = 'resources.arsc hajmi preview limitidan katta.';
      } else {
        try {
          const data = await zip.readEntry('resources.arsc', MAX_ARSC_BYTES);
          inspectedOutput += data.length;
          arsc = { ...arsc, ...parseArscHeader(data) };
        } catch (error) { arsc.error = error.message || 'resources.arsc o‘qilmadi.'; }
      }
    }

    const abis = [...new Set(zip.entries.filter((entry) => entry.name.startsWith('lib/')).map((entry) => entry.name.split('/')[1]).filter(Boolean))];
    const signatureFiles = zip.entries.filter((entry) => /^META-INF\/.*\.(SF|RSA|DSA|EC)$/i.test(entry.name)).map(entryInfo);
    const signingBlock = await parseApkSigningBlockFromFile(zip);
    if (signingBlock.present && !signingBlock.valid) warnings.push('APK Signing Block strukturasini to‘liq o‘qib bo‘lmadi.');
    if (!signatureFiles.length && !signingBlock.present) warnings.push('APK da tanilgan imzo fayllari topilmadi.');
    const totalUncompressed = zip.entries.reduce((sum, entry) => sum + entry.size, 0);
    const countCategory = (category) => zip.entries.filter((entry) => entryCategory(entry.name) === category).length;
    const digest = await sha256File(filePath);
    const after = validateApkPath(filePath);
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
      fail('FILE_CHANGED', 'Fayl o‘qish paytida o‘zgardi. Qayta tanlang.');
    }
    return {
      fileName: fileName(filePath),
      sourcePath: path.resolve(filePath),
      size: after.size,
      isZip64: zip.isZip64,
      sha256: digest,
      manifest,
      entries,
      entryCount: zip.entries.length,
      totalUncompressed,
      abis,
      dex,
      resources: arsc,
      signature: {
        v1Files: signatureFiles,
        apkSigningBlock: signingBlock,
        cryptographicVerification: false,
        note: 'Imzo strukturasi aniqlanadi; kriptografik tasdiqlanmaydi.',
      },
      stats: {
        entries: zip.entries.length,
        dex: dexEntries.length,
        resources: countCategory('resources'),
        native: countCategory('native'),
        assets: countCategory('assets'),
      },
      warnings,
    };
  } finally {
    await zip.close();
  }
}

async function readApkBuffer(filePath) {
  const before = validateApkPath(filePath);
  let buffer;
  try { buffer = await fs.promises.readFile(filePath); }
  catch { fail('FILE_READ_ERROR', 'APK fayli o‘qib bo‘lmadi.'); }
  const after = validateApkPath(filePath);
  if (buffer.length !== after.size || before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
    fail('FILE_CHANGED', 'Fayl o‘qish paytida o‘zgardi. Qayta tanlang.');
  }
  return buffer;
}

function sessionListItem(session) {
  const summary = session.summary;
  return {
    id: session.id,
    fileName: summary.fileName,
    size: summary.size,
    sha256: summary.sha256,
    packageName: summary.manifest.packageName,
    versionName: summary.manifest.versionName || null,
    versionCode: summary.manifest.versionCode || null,
    entryCount: summary.entryCount,
    stats: summary.stats,
    resources: summary.resources,
    signature: {
      schemes: summary.signature.apkSigningBlock.schemes,
      v1Files: summary.signature.v1Files.length,
    },
    warnings: summary.warnings,
  };
}

async function binaryPreview(zip, entry) {
  const preview = typeof zip.readEntryPrefix === 'function'
    ? await zip.readEntryPrefix(entry.name, BINARY_PREVIEW_BYTES)
    : await readEntryPrefix(zip, entry.name, BINARY_PREVIEW_BYTES);
  const result = {
    name: entry.name,
    category: entryCategory(entry.name),
    size: entry.size,
    kind: 'binary',
    hex: preview.data.toString('hex'),
    previewBytes: preview.data.length,
    truncated: preview.truncated,
    complete: preview.complete,
    crcVerified: preview.crcVerified,
    previewSha256: sha256(preview.data),
  };
  if (preview.complete) result.sha256 = result.previewSha256;
  return result;
}

class ApkReaderService {
  constructor(options = {}) {
    this.sessions = new Map();
    this.maxSessions = Number.isInteger(options.maxSessions) && options.maxSessions > 0 ? options.maxSessions : MAX_SESSIONS;
  }

  requireSession(sessionId) {
    const session = this.sessions.get(String(sessionId || ''));
    if (!session) fail('SESSION_NOT_FOUND', 'APK sessiyasi topilmadi. Faylni qayta tanlang.');
    return session;
  }

  async open(filePath) {
    const summary = await inspectApkFile(filePath);
    const stat = validateApkPath(filePath);
    const existing = [...this.sessions.entries()].find(([, session]) => normalizedPath(session.filePath) === normalizedPath(filePath) && session.sha256 === summary.sha256);
    const id = existing ? existing[0] : crypto.randomUUID();
    this.sessions.delete(id);
    this.sessions.set(id, { id, filePath: path.resolve(filePath), stat, sha256: summary.sha256, summary });
    while (this.sessions.size > this.maxSessions) this.sessions.delete(this.sessions.keys().next().value);
    return { id, ...summary };
  }

  list() { return [...this.sessions.values()].map(sessionListItem); }

  get(sessionId) {
    const session = this.requireSession(sessionId);
    return { id: session.id, ...session.summary };
  }

  async entry(sessionId, entryName) {
    const session = this.requireSession(sessionId);
    if (typeof entryName !== 'string' || !entryName || entryName.length > 1024 || entryName.includes('\0')) {
      fail('INVALID_ENTRY', 'Fayl nomi noto‘g‘ri.');
    }
    const stat = validateApkPath(session.filePath);
    if (stat.size !== session.stat.size || stat.mtimeMs !== session.stat.mtimeMs) fail('FILE_CHANGED', 'APK fayli o‘zgardi. Faylni qayta oching.');

    const zip = await openZipFile(session.filePath);
    try {
      const entry = zip.byName.get(entryName);
      if (!entry) fail('ENTRY_NOT_FOUND', 'APK ichidagi fayl topilmadi.');
      const category = entryCategory(entryName);

      // Binary AXML ni matn deb o‘qish o‘rniga, avval tahlil qilingan XML ko‘rsatiladi.
      if (entryName === 'AndroidManifest.xml') {
        const data = await zip.readEntry(entryName, MAX_MANIFEST_BYTES);
        return {
          name: entryName,
          category,
          size: entry.size,
          kind: 'text',
          text: session.summary.manifest.xml,
          format: session.summary.manifest.format,
          normalized: session.summary.manifest.format === 'binary',
          sha256: sha256(data),
        };
      }

      const extension = path.extname(entryName).toLowerCase();
      const textExtensions = new Set(['.xml', '.json', '.txt', '.properties', '.mf', '.sf', '.html', '.js', '.css', '.md', '.yaml', '.yml']);
      const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
      if (textExtensions.has(extension)) {
        if (entry.size > MAX_TEXT_PREVIEW_BYTES) fail('ENTRY_TOO_LARGE', 'Matn preview uchun 1 MB limitdan katta.');
        const data = await zip.readEntry(entryName, MAX_TEXT_PREVIEW_BYTES);
        let text;
        let binaryXml = false;
        try {
          if (extension === '.xml' && data.length >= 8 && data.readUInt16LE(0) === 0x0003) {
            text = treeToXml(parseBinaryXml(data));
            binaryXml = true;
          } else text = new TextDecoder('utf-8', { fatal: true }).decode(data);
        } catch {
          return { ...(await binaryPreview(zip, entry)), warning: 'Fayl matn formatini o‘qib bo‘lmadi; bayt preview ko‘rsatildi.' };
        }
        return { name: entryName, category, size: entry.size, kind: 'text', text, format: binaryXml ? 'binary-xml' : 'text', normalized: binaryXml, sha256: sha256(data) };
      }
      if (imageExtensions.has(extension)) {
        if (entry.size > MAX_IMAGE_PREVIEW_BYTES) fail('ENTRY_TOO_LARGE', 'Rasm preview uchun 4 MB limitdan katta.');
        const data = await zip.readEntry(entryName, MAX_IMAGE_PREVIEW_BYTES);
        let mime = '';
        if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) mime = 'image/png';
        else if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) mime = 'image/jpeg';
        else if (data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP') mime = 'image/webp';
        else if (data.subarray(0, 6).toString('ascii') === 'GIF87a' || data.subarray(0, 6).toString('ascii') === 'GIF89a') mime = 'image/gif';
        if (!mime) fail('INVALID_IMAGE', 'Rasm formati tasdiqlanmadi.');
        return { name: entryName, category, size: entry.size, kind: 'image', mime, dataUrl: `data:${mime};base64,${data.toString('base64')}`, sha256: sha256(data) };
      }
      return await binaryPreview(zip, entry);
    } finally {
      await zip.close();
    }
  }

  close(sessionId) {
    return this.sessions.delete(String(sessionId || ''));
  }

  clear() { this.sessions.clear(); }
}

function publicError(error) {
  if (error instanceof ApkReaderError || error instanceof ApkZipError || error instanceof ManifestError) {
    return { ok: false, error: error.message, code: error.code };
  }
  return { ok: false, error: 'APK o‘qish jarayonida kutilmagan xato yuz berdi.' };
}

module.exports = {
  ApkReaderError,
  ApkReaderService,
  MAX_APK_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_DEX_BYTES,
  MAX_DEX_TOTAL_BYTES,
  MAX_ARSC_BYTES,
  MAX_TEXT_PREVIEW_BYTES,
  MAX_IMAGE_PREVIEW_BYTES,
  BINARY_PREVIEW_BYTES,
  validateApkPath,
  inspectApkBuffer,
  inspectApkFile,
  parseDexHeader,
  parseArscHeader,
  parseApkSigningBlock,
  parseApkSigningBlockFromFile,
  readApkBuffer,
  sha256File,
  publicError,
  entryCategory,
};
