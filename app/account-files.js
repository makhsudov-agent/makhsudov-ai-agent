'use strict';

/** Desktop Telegram attachment staging with an main-process ownership registry. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_ACCOUNT_FILE_BYTES = 50 * 1024 * 1024;
const COPY_BYTES = 50 * 1024 * 1024; // bundan katta fayl nusxalanmaydi: o'z joyidan o'qiladi
const MAX_ACCOUNT_AUDIO_BYTES = 20 * 1024 * 1024;
const MAX_ACCOUNT_MEDIA_BYTES = 20 * 1024 * 1024;
const stagedFiles = new Map();

function relayDirectory(dataDir) {
  return path.resolve(path.join(dataDir, 'tmp', 'relay'));
}
function keyFor(file) {
  const absolute = path.resolve(String(file || ''));
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute;
}
function relayTarget(dataDir, prefix, extension) {
  const relay = relayDirectory(dataDir);
  fs.mkdirSync(relay, { recursive: true });
  return path.join(relay, `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${extension}`);
}
function registerStaged(file, dataDir) {
  const lexical = path.resolve(file);
  const real = fs.realpathSync(lexical);
  const relayReal = fs.realpathSync(relayDirectory(dataDir));
  if (path.dirname(real) !== relayReal) throw new Error("Fayl relay'ning bevosita ichidan tashqarida");
  stagedFiles.set(keyFor(lexical), { real, relayReal });
}
function authorizedFile(file, dataDir, { allowMissing = false } = {}) {
  const lexical = path.resolve(String(file || ''));
  const entry = stagedFiles.get(keyFor(lexical));
  if (!entry) throw new Error("Fayl ruxsat etilmagan yoki bu sessiyada staged emas");
  const relayReal = fs.realpathSync(relayDirectory(dataDir));
  if (entry.relayReal !== relayReal) throw new Error("Fayl ruxsat context'i o'zgardi");
  let stat;
  try { stat = fs.lstatSync(lexical); }
  catch (e) {
    if (allowMissing && e.code === 'ENOENT') return { target: lexical, real: entry.real, stat: null, entry };
    throw new Error('Fayl topilmadi');
  }
  // lstat final symlink'ni, nlink>1 esa hard-link almashtirishni rad etadi.
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1) throw new Error('Fayl xavfsiz emas (symlink/hard-link)');
  const real = fs.realpathSync(lexical);
  if (real !== entry.real || path.dirname(real) !== relayReal) throw new Error("Fayl yo'li o'zgardi");
  return { target: lexical, real, stat, entry };
}

function stageAccountFile(source, dataDir) {
  const input = path.resolve(String(source || ''));
  const stat = fs.statSync(input);
  if (!stat.isFile()) throw new Error('Faqat oddiy faylni tanlash mumkin');
  if (stat.size > MAX_ACCOUNT_FILE_BYTES) throw new Error('Fayl 50 MB dan oshmasligi kerak');
  const target = relayTarget(dataDir, 'desktop', path.extname(input).slice(0, 16));
  try {
    fs.copyFileSync(input, target, fs.constants.COPYFILE_EXCL);
    registerStaged(target, dataDir);
  } catch (e) {
    fs.rmSync(target, { force: true });
    throw e;
  }
  return { file: target, name: path.basename(input), size: stat.size };
}

/**
 * Suhbatga yuboriladigan fayl, hajmi cheklanmagan. Kichigi nusxalanadi; kattasi uchun relay'ga faqat havola (.tgref) yoziladi:
 * disk ikki marta band bo'lmaydi va yuborish darhol boshlanadi. Asl fayl hech qachon o'chirilmaydi.
 */
async function stageAccountUpload(source, dataDir) {
  const input = path.resolve(String(source || ''));
  const stat = await fs.promises.stat(input);
  if (stat.isDirectory()) throw new Error('Papkani yuborib bo\'lmaydi. Avval ZIP qiling.');
  if (!stat.isFile()) throw new Error('Faqat oddiy faylni tanlash mumkin');
  if (!stat.size) throw new Error('Fayl bo\'sh');
  const heavy = stat.size > COPY_BYTES;
  const target = relayTarget(dataDir, 'desktop', heavy ? '.tgref' : path.extname(input).slice(0, 16));
  try {
    if (heavy) await fs.promises.writeFile(target, JSON.stringify({ path: await fs.promises.realpath(input), size: stat.size, mtime: stat.mtimeMs }), { flag: 'wx' });
    else await fs.promises.copyFile(input, target, fs.constants.COPYFILE_EXCL);
    registerStaged(target, dataDir);
  } catch (e) {
    fs.rmSync(target, { force: true });
    throw e;
  }
  return { file: target, name: path.basename(input), size: stat.size };
}

/** Ilova yopilib qolganda yuborilmay qolgan nusxalar (faqat o'zimiz yaratgan nomlar, 2 kundan eski). */
function sweepRelay(dataDir, maxAge = 48 * 3600000) {
  let removed = 0;
  let names = [];
  try { names = fs.readdirSync(relayDirectory(dataDir)); } catch { return 0; }
  for (const name of names) {
    if (!/^(desktop|studio|voice)-\d{13}-[a-z0-9]{1,6}(\.[^.\\/]*)?$/.test(name)) continue;
    const file = path.join(relayDirectory(dataDir), name);
    try {
      const stat = fs.lstatSync(file);
      if (stat.isFile() && Date.now() - stat.mtimeMs > (name.endsWith('.tgref') ? Math.max(maxAge, 8 * 86400000) : maxAge) && !stagedFiles.has(keyFor(file))) { fs.rmSync(file); removed += 1; }
    } catch { /* band yoki allaqachon yo'q */ }
  }
  return removed;
}

/** Saqlash uchun band bo'lmagan nom: "kino.mkv", "kino (2).mkv"... (chala .qism fayli ham hisobga olinadi). */
function freePath(folder, name, taken = new Set()) {
  const ext = path.extname(name), base = path.basename(name, ext);
  for (let i = 1; i < 10000; i += 1) {
    const file = path.join(folder, i === 1 ? name : `${base} (${i})${ext}`);
    if (!taken.has(file) && !fs.existsSync(file) && !fs.existsSync(`${file}.qism`)) return file;
  }
  throw new Error('Papkada shu nomli fayllar juda ko\'p');
}

/** Python yuklovchisi faqat shu yerda yozilgan belgi (token) ko'rsatgan joyga yozadi: sahifa yo'l bera olmaydi. */
function saveTarget(file, dataDir) {
  const folder = path.join(relayDirectory(dataDir), 'saves');
  fs.mkdirSync(folder, { recursive: true });
  const token = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(path.join(folder, `${token}.json`), JSON.stringify({ path: path.resolve(file) }), { flag: 'wx' });
  return token;
}

function releaseAccountFile(file, dataDir) {
  const checked = authorizedFile(file, dataDir, { allowMissing: true });
  if (checked.stat) fs.rmSync(checked.target);
  stagedFiles.delete(keyFor(checked.target));
  return { ok: true };
}

function validImageBuffer(kind, buffer) {
  if (kind === 'png') return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (kind === 'jpeg') return buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  if (kind === 'webp') return buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

function validAudioBuffer(kind, buffer) {
  if (kind === 'webm') return buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (kind === 'ogg') return buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === 'OggS';
  if (kind === 'wav') return buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE';
  if (kind === 'mp4') return buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  if (kind === 'mp3') return buffer.length >= 3 && (buffer.subarray(0, 3).toString('ascii') === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0));
  return false;
}

const AUDIO_TYPES = {
  'audio/webm': { extension: '.webm', kind: 'webm' },
  'audio/ogg': { extension: '.ogg', kind: 'ogg' },
  'audio/wav': { extension: '.wav', kind: 'wav' },
  'audio/mp4': { extension: '.m4a', kind: 'mp4' },
  'audio/mpeg': { extension: '.mp3', kind: 'mp3' },
  'video/webm': { extension: '.webm', kind: 'webm', round: true }, // dumaloq video xabar
};
const MEDIA_TYPES = {
  'image/png': { extension: '.png', kind: 'png', image: true },
  'image/jpeg': { extension: '.jpg', kind: 'jpeg', image: true },
  'image/webp': { extension: '.webp', kind: 'webp', image: true },
  'audio/ogg': { extension: '.ogg', kind: 'ogg' },
  'audio/webm': { extension: '.webm', kind: 'webm' },
  'audio/wav': { extension: '.wav', kind: 'wav' },
  'audio/mp4': { extension: '.m4a', kind: 'mp4' },
  'audio/mpeg': { extension: '.mp3', kind: 'mp3' },
  'video/mp4': { extension: '.mp4', kind: 'mp4' },
  'video/webm': { extension: '.webm', kind: 'webm' },
  'video/quicktime': { extension: '.mov', kind: 'mp4' },
};

function decodeBase64DataUrl(dataUrl) {
  // MediaRecorder turini «audio/webm;codecs=opus» deb beradi: parametr tashlab yuboriladi
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;codecs=[a-z0-9.,"' -]+)?;base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(String(dataUrl || ''));
  if (!match) throw new Error('Data URL formati noto\'g\'ri');
  return { mime: match[1].toLowerCase(), buffer: Buffer.from(match[2], 'base64') };
}

/** Mikrofon/recorded audio ni relay'ga xavfsiz ownership bilan saqlaydi. */
function stageAccountAudio(dataUrl, dataDir) {
  const { mime, buffer } = decodeBase64DataUrl(dataUrl);
  const type = AUDIO_TYPES[mime];
  if (!type) throw new Error('Faqat WebM, OGG, WAV, M4A yoki MP3 audio ruxsat etilgan');
  if (!buffer.length || buffer.length > MAX_ACCOUNT_AUDIO_BYTES) throw new Error('Audio 20 MB dan oshmasligi kerak');
  if (!validAudioBuffer(type.kind, buffer)) throw new Error('Audio formati yoki magic byte noto\'g\'ri');
  const target = relayTarget(dataDir, 'voice', type.extension);
  try {
    fs.writeFileSync(target, buffer, { flag: 'wx' });
    registerStaged(target, dataDir);
  } catch (e) {
    fs.rmSync(target, { force: true });
    throw e;
  }
  return { file: target, name: path.basename(target), size: buffer.length, mime, kind: type.round ? 'video_note' : 'voice' };
}

/** Faqat preview/download uchun ruxsat etilgan media formatlarini decode qiladi. */
function decodeAccountMedia(dataUrl) {
  const { mime, buffer } = decodeBase64DataUrl(dataUrl);
  const type = MEDIA_TYPES[mime];
  if (!type) throw new Error('Faqat xavfsiz rasm, audio yoki video format ruxsat etilgan');
  if (!buffer.length || buffer.length > MAX_ACCOUNT_MEDIA_BYTES) throw new Error('Media 20 MB dan oshmasligi kerak');
  if (type.image && !validImageBuffer(type.kind, buffer)) throw new Error('Rasm formati noto\'g\'ri');
  if (!type.image && !validAudioBuffer(type.kind, buffer)) throw new Error('Media formati yoki magic byte noto\'g\'ri');
  return { mime, buffer, extension: type.extension };
}

/** Canvas'dan kelgan faqat PNG/JPEG/WebP data URL ni relay'ga saqlaydi. */
function stageAccountData(dataUrl, dataDir) {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(String(dataUrl || ''));
  if (!match) throw new Error('Faqat PNG, JPEG yoki WebP rasm ruxsat etilgan');
  const kind = match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > MAX_ACCOUNT_FILE_BYTES) throw new Error('Rasm hajmini tekshiring');
  if (!validImageBuffer(kind, buffer)) throw new Error("Rasm formati noto'g'ri");
  const extension = kind === 'jpeg' ? '.jpg' : `.${kind}`;
  const target = relayTarget(dataDir, 'studio', extension);
  try {
    fs.writeFileSync(target, buffer, { flag: 'wx' });
    registerStaged(target, dataDir);
  } catch (e) {
    fs.rmSync(target, { force: true });
    throw e;
  }
  return { file: target, name: path.basename(target), size: buffer.length };
}

/** Faqat registry'dagi usuario tanlagan faylni preview uchun data URL qiladi. */
function readAccountFile(file, dataDir) {
  const { real, stat } = authorizedFile(file, dataDir);
  if (real.endsWith('.tgref') || stat.size > MAX_ACCOUNT_FILE_BYTES) throw new Error('Fayl 50 MB dan oshmasligi kerak');
  const extension = path.extname(real).toLowerCase();
  const mimeByExtension = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
    '.ogg': 'audio/ogg', '.webm': 'application/octet-stream',
    '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg',
    '.mp4': 'video/mp4', '.mov': 'video/quicktime',
  };
  const mime = mimeByExtension[extension] || 'application/octet-stream';
  const buffer = fs.readFileSync(real);
  return { dataUrl: `data:${mime};base64,${buffer.toString('base64')}`, name: path.basename(real), size: stat.size };
}

module.exports = {
  MAX_ACCOUNT_FILE_BYTES, MAX_ACCOUNT_AUDIO_BYTES, MAX_ACCOUNT_MEDIA_BYTES,
  COPY_BYTES, stageAccountUpload, freePath, saveTarget, sweepRelay,
  relayDirectory, stageAccountFile, releaseAccountFile, stageAccountAudio,
  stageAccountData, readAccountFile, validImageBuffer, validAudioBuffer, decodeAccountMedia,
};
