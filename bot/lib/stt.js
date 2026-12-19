'use strict';
/**
 * Ovozni matnga aylantirish (STT). npm paketsiz, fetch + FormData + Blob.
 * Provayderlar: groq (standart), openai, local (whisper.cpp + ffmpeg).
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const geminiApi = require('./gemini');

class SttError extends Error {
  constructor(message, { status } = {}) {
    super(message);
    this.name = 'SttError';
    this.status = status;
  }
}

function confidenceFrom(json) {
  const segs = Array.isArray(json?.segments) ? json.segments : [];
  let sum = 0; let n = 0; let maxNoSpeech = 0;
  for (const s of segs) {
    if (typeof s.avg_logprob === 'number') { sum += Math.exp(s.avg_logprob); n++; }
    if (typeof s.no_speech_prob === 'number') maxNoSpeech = Math.max(maxNoSpeech, s.no_speech_prob);
  }
  if (!n) return null;
  let c = sum / n;
  if (maxNoSpeech > 0.6) c *= 0.5;
  return Math.max(0, Math.min(1, c));
}

const LONG_MS = 120000; // ovozli xabar uchun; qo'ng'iroqda cfg.CALL_STT_TIMEOUT_MS bilan qisqartiriladi

async function openaiCompat({ base, key, model, language, filePath, mime, fileName, label, timeoutMs = LONG_MS }) {
  const buf = fs.readFileSync(filePath);
  const verbose = !/^gpt-4o/i.test(model);

  async function attempt(lang) {
    const form = new FormData();
    form.append('file', new Blob([buf], { type: mime || 'audio/ogg' }), fileName);
    form.append('model', model);
    form.append('response_format', verbose ? 'verbose_json' : 'json');
    form.append('temperature', '0');
    if (lang) form.append('language', lang);
    let res;
    try {
      res = await fetch(`${base}/audio/transcriptions`, {
        method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new SttError(`${label}: tarmoq xatosi (${e.name === 'TimeoutError' ? 'vaqt tugadi' : e.message})`);
    }
    const raw = await res.text();
    let json = null;
    try { json = JSON.parse(raw); } catch { /* matn bo'lishi mumkin */ }
    if (!res.ok) throw new SttError(`${label}: HTTP ${res.status}: ${(json?.error?.message || raw).slice(0, 200)}`, { status: res.status });
    return json || { text: raw };
  }

  let json;
  try {
    json = await attempt(language);
    if (language && !String(json.text || '').trim()) json = await attempt(''); // avtomatik aniqlashga o'tish
  } catch (e) {
    if (language && e instanceof SttError && e.status === 400 && /language/i.test(e.message)) json = await attempt('');
    else throw e;
  }
  const text = String(json.text || '').trim();
  if (!text) throw new SttError(`${label}: bo'sh natija`);
  return { text, confidence: confidenceFrom(json), language: json.language || language || null };
}

/** Gemini (Google AI Studio bepul kaliti): audioni matnga aylantirish. */
async function gemini({ cfg, model, filePath, mime, language, timeoutMs = LONG_MS }) {
  const data = fs.readFileSync(filePath).toString('base64');
  const lang = language === 'uz' ? 'o\'zbek tilida (lotin yozuvida)' : `${language || 'asl'} tilida`;
  const body = {
    contents: [{ parts: [
      { inline_data: { mime_type: mime || 'audio/ogg', data } },
      { text: `Bu audioni ${lang} so'zma-so'z matnga aylantir. Faqat aytilgan gapni yoz: izoh, tarjima, qo'shimcha so'z yoki belgi qo'shma. Gap tushunarsiz yoki bo'sh bo'lsa, faqat [tushunarsiz] deb yoz.` },
    ] }],
    generationConfig: { temperature: 0, thinkingConfig: { thinkingBudget: 0 } },
  };
  let json;
  try { ({ json } = await geminiApi.generate(cfg, { preferred: model, body, timeoutMs, quick429: true })); }
  catch (e) {
    if (e.status) throw new SttError(`gemini: ${e.message.replace(/^gemini /, '')}`, { status: e.status });
    throw new SttError(`gemini: tarmoq xatosi (${e.name === 'TimeoutError' ? 'vaqt tugadi' : e.message})`);
  }
  const text = (json?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join(' ').trim();
  if (!text || /^\[tushunarsiz\]$/i.test(text)) throw new SttError('gemini: bo\'sh yoki tushunarsiz');
  return { text, confidence: null, language: language || null };
}

/** ElevenLabs Scribe (bepul tarifda cheklangan). */
async function elevenlabs({ base, key, model, filePath, mime, fileName, language, timeoutMs = LONG_MS }) {
  const form = new FormData();
  form.append('file', new Blob([fs.readFileSync(filePath)], { type: mime || 'audio/ogg' }), fileName);
  form.append('model_id', model);
  if (language) form.append('language_code', language === 'uz' ? 'uzb' : language);
  let res;
  try { res = await fetch(`${base}/speech-to-text`, { method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e) { throw new SttError(`elevenlabs: tarmoq xatosi (${e.name === 'TimeoutError' ? 'vaqt tugadi' : e.message})`); }
  const raw = await res.text();
  let json = null; try { json = JSON.parse(raw); } catch { /* matn */ }
  if (!res.ok) throw new SttError(`elevenlabs: HTTP ${res.status}: ${JSON.stringify(json?.detail || raw).slice(0, 200)}`, { status: res.status });
  const text = String(json?.text || '').trim();
  if (!text) throw new SttError('elevenlabs: bo\'sh natija');
  const p = typeof json.language_probability === 'number' ? json.language_probability : null;
  return { text, confidence: p, language: json.language_code || language || null };
}

function run(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { windowsHide: true, maxBuffer: 1 << 24, timeout: 300000, ...opts }, (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(stdout)));
  });
}

function createStt(cfg, log = console) {
  // STT_PROVIDER vergul bilan zanjir bo'lishi mumkin: "groq,gemini" - birinchisi ishlamasa keyingisi sinaladi
  const chain = String(cfg.STT_PROVIDER).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const provider = chain.join(',');
  // Circuit breaker: provayder -> { fails (ketma-ket), openUntil, lastError, lastOk }. Och provayder o'tkazib yuboriladi (qo'ng'iroqda har gapda bekor kutmaslik uchun).
  const health = new Map();
  const NOW = () => Date.now();
  // Jimlik/shovqin natijasi provayderning nosozligi emas: breaker'ni ochmaydi
  const benign = (e) => /bo'sh|tushunarsiz/i.test(String(e?.message || ''));

  function noteFail(p, e) {
    const h = health.get(p) || { fails: 0, openUntil: 0, lastError: '', lastOk: 0 };
    h.fails++; h.lastError = String(e?.message || e).slice(0, 140);
    let ms = 0;
    if (e?.status === 429) ms = 10 * 60000;                                  // kvota tugagan
    else if ([401, 403, 404].includes(e?.status)) ms = 30 * 60000;           // kalit/model muammosi o'z-o'zidan tuzalmaydi
    else if (h.fails >= 2) ms = Math.min(5 * 60000, 30000 * 2 ** (h.fails - 2)); // tarmoq/5xx/vaqt: 30 s, 1 daq, 2 daq, 4 daq, 5 daq
    if (ms) h.openUntil = NOW() + ms;
    health.set(p, h);
  }
  const noteOk = (p) => health.set(p, { fails: 0, openUntil: 0, lastError: '', lastOk: NOW() });
  const isOpen = (p) => (health.get(p)?.openUntil || 0) > NOW();

  function providerStatus(p) {
    if (p === 'groq') return cfg.GROQ_API_KEY ? { ok: true, provider: p } : { ok: false, provider: p, reason: 'GROQ_API_KEY yo\'q' };
    if (p === 'openai') return cfg.OPENAI_API_KEY ? { ok: true, provider: p } : { ok: false, provider: p, reason: 'OPENAI_API_KEY yo\'q' };
    if (p === 'gemini') return cfg.GEMINI_API_KEY ? { ok: true, provider: p } : { ok: false, provider: p, reason: 'GEMINI_API_KEY yo\'q' };
    if (p === 'elevenlabs') return cfg.ELEVENLABS_API_KEY ? { ok: true, provider: p } : { ok: false, provider: p, reason: 'ELEVENLABS_API_KEY yo\'q' };
    if (p === 'local') return cfg.WHISPER_BIN && cfg.WHISPER_MODEL ? { ok: true, provider: p } : { ok: false, provider: p, reason: 'WHISPER_BIN/WHISPER_MODEL yo\'q' };
    return { ok: false, provider: p, reason: `noma'lum STT_PROVIDER: ${p}` };
  }

  function status() {
    const all = chain.map(providerStatus);
    const ready = all.filter((s) => s.ok);
    if (ready.length) return { ok: true, provider: ready.map((s) => s.provider).join(' → ') };
    return { ok: false, provider, reason: all.map((s) => s.reason).join('; ') || 'STT_PROVIDER bo\'sh' };
  }

  async function local(filePath) {
    const wav = path.join(cfg.TMP_DIR, `stt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`);
    fs.mkdirSync(cfg.TMP_DIR, { recursive: true });
    try {
      await run(cfg.FFMPEG_BIN, ['-y', '-i', filePath, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
      const out = await run(cfg.WHISPER_BIN, ['-m', cfg.WHISPER_MODEL, '-f', wav, '-l', cfg.STT_LANGUAGE || 'auto', '-nt', '-np']);
      const text = String(out).replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!text) throw new SttError('local: bo\'sh natija');
      return { text, confidence: null, language: cfg.STT_LANGUAGE || null };
    } catch (e) {
      if (e instanceof SttError) throw e;
      throw new SttError(`local: ${e.code === 'ENOENT' ? 'ffmpeg/whisper topilmadi' : (e.message || '').split('\n')[0]}`);
    } finally {
      try { fs.unlinkSync(wav); } catch { /* yo'q */ }
    }
  }

  /** { text, confidence|null, provider, language } yoki SttError tashlaydi. */
  async function one(p, filePath, { mime, fileName, timeoutMs }) {
    const language = cfg.STT_LANGUAGE;
    // STT_MODEL faqat birinchi provayder uchun; zanjirda har biri o'z standart modelini ishlatadi
    const model = (def) => (chain.length === 1 && cfg.STT_MODEL) || def;
    if (p === 'groq') return openaiCompat({ base: cfg.GROQ_API_BASE, key: cfg.GROQ_API_KEY, model: model(language === 'uz' ? 'whisper-large-v3' : 'whisper-large-v3-turbo'), language, filePath, mime, fileName, label: 'groq', timeoutMs }); // o'zbekcha uchun to'liq v3 aniqroq
    if (p === 'openai') return openaiCompat({ base: cfg.OPENAI_API_BASE, key: cfg.OPENAI_API_KEY, model: model('whisper-1'), language, filePath, mime, fileName, label: 'openai', timeoutMs });
    if (p === 'gemini') return gemini({ cfg, model: (chain.length === 1 && cfg.STT_MODEL) || cfg.GEMINI_MODEL, filePath, mime, language, timeoutMs });
    if (p === 'elevenlabs') return elevenlabs({ base: cfg.ELEVENLABS_API_BASE, key: cfg.ELEVENLABS_API_KEY, model: model('scribe_v1'), filePath, mime, fileName, language, timeoutMs });
    return local(filePath);
  }

  /**
   * Zanjirdagi tayyor provayderlarni ketma-ket sinaydi; birinchi muvaffaqiyatlisi qaytariladi.
   * timeoutMs: bitta provayderga ajratilgan vaqt (qo'ng'iroqda qisqa: sekin provayder suhbatni to'xtatmasin, keyingisiga o'tiladi).
   */
  async function transcribe(filePath, { mime, fileName = 'voice.ogg', only, timeoutMs = LONG_MS } = {}) {
    const st = status();
    if (!st.ok) throw new SttError(st.reason);
    let list = (only ? [only] : chain).filter((p) => providerStatus(p).ok);
    // breaker ochiq (kvota/kalit/ketma-ket nosozlik) provayder vaqtincha o'tkazib yuboriladi, lekin hammasi ochiq bo'lsa baribir sinaladi
    const fresh = list.filter((p) => !isOpen(p));
    if (fresh.length && !only) list = fresh;
    let lastErr;
    for (const p of list) {
      try { const r = { ...(await one(p, filePath, { mime, fileName, timeoutMs })), provider: p }; noteOk(p); return r; }
      catch (e) {
        lastErr = e; log.warn?.(`STT (${p}) xato:`, e.message);
        if (benign(e)) noteOk(p); else noteFail(p, e);
      }
    }
    throw lastErr || new SttError('STT ishlamadi');
  }

  /** /tekshir uchun: zanjirdagi har provayderning holati. */
  function healthReport() {
    return chain.map((p) => {
      const h = health.get(p) || {};
      return { provider: p, configured: providerStatus(p).ok, fails: h.fails || 0, skippedMs: Math.max(0, (h.openUntil || 0) - NOW()), lastError: h.lastError || '' };
    });
  }

  return { status, transcribe, provider, chain, providerStatus, healthReport };
}

module.exports = { createStt, SttError, confidenceFrom };
