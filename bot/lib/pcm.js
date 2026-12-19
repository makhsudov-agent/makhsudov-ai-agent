'use strict';
/**
 * PCM (16-bit signed little-endian, mono) uchun sof yordamchilar. Tashqi dastur (ffmpeg loudnorm) kerak emas:
 * balandlik xotirada, deterministik hisoblanadi (har gapga yangi jarayon ishga tushmaydi, qisqa audioni buzmaydi).
 */

const FULL = 32768;

/** Namunalar bo'yicha { rms, peak } (0..32768 shkalasida). "Jim" namunalar (< -50 dBFS) RMS ga kirmaydi: pauzalar balandlikni pasaytirmasin. */
function levels(buf) {
  const n = Math.floor(buf.length / 2);
  const floor = FULL * 10 ** (-50 / 20);
  let sum = 0; let cnt = 0; let peak = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.abs(buf.readInt16LE(i * 2));
    if (v > peak) peak = v;
    if (v >= floor) { sum += v * v; cnt++; }
  }
  return { rms: cnt ? Math.sqrt(sum / cnt) : 0, peak, active: cnt, total: n };
}

/**
 * Ovoz balandligini maqsadli RMS (dBFS) ga keltiradi. Kuchaytirish [minGainDb, maxGainDb] bilan cheklanadi
 * va cho'qqi `peak` (to'liq shkalaning ulushi) dan oshmaydi: kesilish (clipping) bo'lmaydi.
 * Yangi Buffer qaytaradi (kirish o'zgarmaydi). Jim yoki bo'sh audio o'zgarmaydi.
 */
function normalizePcm(buf, { targetDb = -17, peak = 0.89, maxGainDb = 12, minGainDb = -12 } = {}) {
  if (!buf || buf.length < 4) return buf;
  const lv = levels(buf);
  if (lv.rms < 1 || lv.active < 20) return Buffer.from(buf);
  const target = FULL * 10 ** (targetDb / 20);
  let gain = target / lv.rms;
  gain = Math.min(gain, 10 ** (maxGainDb / 20));
  gain = Math.max(gain, 10 ** (minGainDb / 20));
  gain = Math.min(gain, (peak * FULL) / Math.max(1, lv.peak)); // cho'qqi chegarasi
  if (Math.abs(gain - 1) < 0.02) return Buffer.from(buf);
  const out = Buffer.alloc(buf.length - (buf.length % 2));
  for (let i = 0; i < out.length; i += 2) {
    let v = Math.round(buf.readInt16LE(i) * gain);
    if (v > 32767) v = 32767; else if (v < -32768) v = -32768;
    out.writeInt16LE(v, i);
  }
  return out;
}

/** ms uzunlikdagi jimlik (48 kHz mono s16le standart). */
function silencePcm(ms, rate = 48000) {
  return Buffer.alloc(Math.max(0, Math.round((rate * ms) / 1000)) * 2);
}

/**
 * Javob matnini ovozlash guruhlariga bo'ladi. Birinchi guruh imkon qadar QISQA (bitta gap): u tez tayyor bo'lib, birinchi ovoz
 * ertaroq chiqadi. Qolgan gaplar ko'pi bilan (maxGroups - 1) guruhga bo'linadi va parallel ovozlanadi.
 */
function speechGroups(text, maxGroups = 3, minFirstChars = 18) {
  const t = String(text || '').trim();
  const sentences = t.split(/(?<=[.!?])\s+(?=\p{Lu})/u).map((s) => s.trim()).filter(Boolean);
  if (sentences.length <= 1) return t ? [t] : [];
  let first = sentences[0];
  let rest = sentences.slice(1);
  if (first.length < minFirstChars && rest.length) { first = `${first} ${rest[0]}`; rest = rest.slice(1); } // "Xo'p." kabi juda qisqa boshlanish alohida ovozlanmasin
  if (!rest.length) return [first];
  const groups = Math.max(1, Math.min(maxGroups - 1, rest.length));
  const per = Math.ceil(rest.length / groups);
  const out = [first];
  for (let i = 0; i < rest.length; i += per) out.push(rest.slice(i, i + per).join(' '));
  return out;
}

module.exports = { levels, normalizePcm, silencePcm, speechGroups, FULL };
