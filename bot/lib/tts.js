'use strict';
/**
 * Matn -> o'zbekcha nutq (TTS). Asosiy: edge-tts (uz-UZ-MadinaNeural / SardorNeural), loyihaga xos Python venv'da.
 * Natija Telegram "voice" uchun OGG/Opus. Ishlamasa null qaytaradi (bot matn bilan davom etadi).
 */
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');

// ---- raqamlarni o'zbekcha so'zga aylantirish (ovoz raqamni noto'g'ri yoki tushunarsiz o'qimasligi uchun) ----
const ONES = ['nol', 'bir', 'ikki', 'uch', 'to\'rt', 'besh', 'olti', 'yetti', 'sakkiz', 'to\'qqiz'];
const TENS = ['', 'o\'n', 'yigirma', 'o\'ttiz', 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', 'to\'qson'];
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

function below1000(n) {
  const h = Math.floor(n / 100); const r = n % 100; const t = Math.floor(r / 10); const o = r % 10;
  const p = [];
  if (h) p.push(h === 1 ? 'yuz' : `${ONES[h]} yuz`);
  if (t) p.push(TENS[t]);
  if (o) p.push(ONES[o]);
  return p.join(' ');
}

/** 0..999 999 999 999 oralig'ida so'z bilan; boshqa hollarda raqamma-raqam. */
function uzNumber(digits) {
  const s = String(digits);
  if (!/^\d+$/.test(s)) return s;
  if ((s.length > 1 && s[0] === '0') || s.length > 12) return s.split('').map((d) => ONES[Number(d)]).join(' ');
  let n = Number(s);
  if (n === 0) return 'nol';
  const parts = [];
  for (const [size, name] of [[1e9, 'milliard'], [1e6, 'million'], [1e3, 'ming']]) {
    const k = Math.floor(n / size);
    if (k) { parts.push(size === 1e3 && k === 1 ? 'ming' : `${below1000(k)} ${name}`); n %= size; }
  }
  if (n) parts.push(below1000(n));
  return parts.join(' ');
}

const ordinal = (w) => `${w}${/[aeiouo]$/.test(w) ? 'nchi' : 'inchi'}`;

/** Matndagi raqam, foiz, vaqt, sana, valyutani o'zbekcha so'z ko'rinishiga keltiradi. */
function spokenNumbers(s) {
  let t = s;
  t = t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => (Number(mo) >= 1 && Number(mo) <= 12 ? `${uzNumber(y)} yil ${uzNumber(String(Number(d)))} ${MONTHS[Number(mo) - 1]}` : m));
  t = t.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (m, h, mi) => `${uzNumber(String(Number(h)))}${Number(mi) ? ` ${uzNumber(String(Number(mi)))}` : ''}`);
  t = t.replace(/\b(\d+)\s?-?\s?(?:inchi|nchi|chi)\b/g, (m, n) => ordinal(uzNumber(n)));
  t = t.replace(/\$\s?(\d+(?:[.,]\d+)*)/g, '$1 dollar').replace(/(\d)\s?\$/g, '$1 dollar');
  t = t.replace(/\b\d{1,3}(?:,\d{3}){2,}\b/g, (m) => m.replace(/,/g, '')).replace(/\b\d{1,3}(?: \d{3})+\b/g, (m) => m.replace(/ /g, ''));
  t = t.replace(/(\d+)[.,](\d+)(?![.,]?\d)/g, (m, a, b) => `${uzNumber(a)} butun ${uzNumber(b)}`);
  t = t.replace(/(\d)\s?%/g, '$1 foiz');
  t = t.replace(/\d+/g, (m) => uzNumber(m));
  return t;
}

/** Nutq uchun matnni tozalaydi: kod, havola, markdown, emoji, FILE/OVOZ qatorlari olib tashlanadi; raqamlar so'zga aylanadi. */
function prepareSpeech(text, maxChars = 700) {
  let s = String(text || '');
  s = s.replace(/```[\s\S]*?```/g, ' ');
  s = s.replace(/`([^`]+)`/g, '$1');
  s = s.replace(/^[ \t]*(FILE|OVOZ|TASK|CALL|MEMORY):.*$/gim, ' ');
  s = s.replace(/https?:\/\/\S+/g, ' ');
  s = s.replace(/[A-Za-z]:\\[^\s]+/g, ' ').replace(/\b[\w.-]+\/[\w./-]+/g, ' ');
  s = s.replace(/[*_#>|~]+/g, ' ');
  s = s.replace(/^\s*[-•]\s+/gm, ' ');
  s = s.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ');
  s = s.replace(/[—–]/g, ', ').replace(/[→⇒]/g, ', ').replace(/\.{3,}|…/g, '.').replace(/[()[\]{}<>]/g, ', ');
  s = spokenNumbers(s);
  s = s.replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').replace(/(,\s*){2,}/g, ', ').trim();
  if (s.length > maxChars) {
    const cut = s.slice(0, maxChars);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    s = (end > maxChars * 0.5 ? cut.slice(0, end + 1) : cut).trim();
  }
  return s;
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 1 << 22, timeout: 60000, ...opts }, (err, stdout, stderr) => {
      if (err) { err.stderr = String(stderr || '').slice(-400); reject(err); } else resolve(stdout);
    });
  });
}

function createTts(cfg, log = console) {
  const enabled = cfg.TTS_PROVIDER === 'edge' || cfg.TTS_PROVIDER === 'custom';

  function command() {
    if (cfg.TTS_CMD.length) return cfg.TTS_CMD; // sinov/almashtirish: [bin, ...prefixArgs]
    const py = cfg.TTS_PYTHON;
    return fs.existsSync(py) ? [py, '-m', 'edge_tts'] : null;
  }

  function status() {
    if (!enabled) return { ok: false, reason: 'TTS o\'chiq (TTS_PROVIDER=off)' };
    if (!command() && !cfg.GEMINI_API_KEY && !cfg.AISHA_API_KEY) return { ok: false, reason: 'edge-tts topilmadi (bot/tts/.venv yo\'q) va Gemini/Aisha kaliti yo\'q' };
    return { ok: true, provider: cfg.TTS_PROVIDER, voice: cfg.TTS_VOICE, engine: cfg.TTS_ENGINE };
  }

  // ---- doimiy xizmat (bot/tts/daemon.py): Python har gapda qayta yuklanmaydi, ~2 soniya tez ----
  let daemon = null; let daemonDead = false; let seq = 0;
  const waiting = new Map();

  function failAll(msg) { for (const [, w] of waiting) { clearTimeout(w.timer); w.reject(new Error(msg)); } waiting.clear(); }

  // RAM: Python xizmati 10 daqiqa ishlatilmasa o'zi yopiladi va kerak bo'lganda qayta yoqiladi
  let lastUse = Date.now();
  const idleTimer = setInterval(() => { if (daemon && Date.now() - lastUse > 10 * 60000) stopDaemon(); }, 60000);
  idleTimer.unref?.();
  function stopDaemon() { if (daemon) { const d0 = daemon; daemon = null; try { d0.stdin.end(); d0.kill(); } catch { /* yopilgan */ } } }

  function startDaemon() {
    lastUse = Date.now();
    if (daemon || daemonDead || cfg.TTS_CMD.length || !fs.existsSync(cfg.TTS_PYTHON)) return daemon;
    const script = path.join(cfg.BOT_DIR, 'tts', 'daemon.py');
    if (!fs.existsSync(script)) { daemonDead = true; return null; }
    try {
      const child = spawn(cfg.TTS_PYTHON, ['-X', 'utf8', script], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      let buf = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          let msg; try { msg = JSON.parse(line); } catch { continue; }
          const w = waiting.get(msg.id);
          if (!w) continue;
          waiting.delete(msg.id); clearTimeout(w.timer);
          if (msg.ok) w.resolve(); else w.reject(new Error(msg.error || 'edge-tts xatosi'));
        }
      });
      child.stdin.on('error', () => {});
      child.on('error', () => { daemon = null; daemonDead = true; failAll('TTS xizmati ishga tushmadi'); });
      child.on('exit', () => { if (daemon === child) daemon = null; failAll('TTS xizmati to\'xtadi'); });
      daemon = child;
    } catch { daemonDead = true; }
    return daemon;
  }

  function viaDaemon({ text, voice, rate, out }) {
    const d = startDaemon();
    if (!d || !d.stdin.writable) return Promise.reject(new Error('xizmat yo\'q'));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error('TTS vaqti tugadi')); }, 50000);
      waiting.set(id, { resolve, reject, timer });
      // ASCII-xavfsiz JSON: o'zbekcha belgilar (oʻ, gʻ) har qanday kodlashda buzilmaydi
      const json = JSON.stringify({ id, text, voice, rate, out }).replace(/[\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
      d.stdin.write(`${json}\n`);
    });
  }

  function close() { daemonDead = true; clearInterval(idleTimer); stopDaemon(); }
  function warmup() { if (status().ok) startDaemon(); }

  async function viaCli({ text, voice, rate, mp3, txt }) {
    fs.writeFileSync(txt, text, 'utf8');
    const [bin, ...pre] = command();
    await run(bin, [...pre, '--voice', voice, `--rate=${rate}`, '--file', txt, '--write-media', mp3]);
  }

  async function durationOf(file) {
    const err = await new Promise((resolve) => execFile(cfg.FFMPEG_BIN, ['-i', file, '-f', 'null', '-'], { windowsHide: true, timeout: 20000, maxBuffer: 1 << 22 }, (e, so, se) => resolve(String(se || ''))));
    const m = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/g;
    let last; let x; while ((x = m.exec(err)) !== null) last = x;
    return last ? Math.round(Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3])) : 0;
  }

  const badEngine = new Map(); // dvigatel -> qadar vaqt

  // ---- Edge (standart) ----
  async function edgeToFile({ speech, voice, rate, out, txt }) {
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) { // Microsoft kanali ba'zan uziladi: 1 marta qayta urinish
      try {
        if (!cfg.TTS_CMD.length && !daemonDead && attempt === 0) {
          try { await viaDaemon({ text: speech, voice, rate, out }); return; }
          catch (e) { log.warn?.('TTS xizmati xato, oddiy usulga o\'tildi:', e.message); }
        }
        await viaCli({ text: speech, voice, rate, mp3: out, txt }); return;
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }

  // ---- Gemini TTS (bepul kalit; faqat matn yuboriladi: ko'rsatma matni ba'zi modellarda ovoz chiqib o'qiladi) ----
  let gTtsModels = { at: 0, list: [] };
  async function geminiTtsModels() {
    if (cfg.GEMINI_TTS_MODEL) return [cfg.GEMINI_TTS_MODEL];
    if (gTtsModels.list.length && Date.now() - gTtsModels.at < 24 * 3600 * 1000) return gTtsModels.list;
    const res = await fetch(`${cfg.GEMINI_API_BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': cfg.GEMINI_API_KEY }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`models HTTP ${res.status}`);
    const j = await res.json();
    const ver = (n) => Number((/gemini-(\d+(?:\.\d+)?)/.exec(n) || [])[1] || 0);
    const list = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => String(m.name).replace(/^models\//, '')).filter((n) => /^gemini-[\d.]+-flash(-lite)?-tts(-preview)?$/.test(n))
      .sort((a, b) => (/lite/.test(a) - /lite/.test(b)) || (/preview/.test(a) - /preview/.test(b)) || ver(b) - ver(a));
    if (!list.length) throw new Error('Gemini TTS modeli topilmadi');
    gTtsModels = { at: Date.now(), list };
    return list;
  }

  async function geminiToFile({ speech, voiceName, out }) {
    let lastErr = new Error('Gemini TTS: javob olinmadi');
    for (const model of await geminiTtsModels()) {
      const body = { contents: [{ parts: [{ text: speech }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } } };
      const res = await fetch(`${cfg.GEMINI_API_BASE}/models/${model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.GEMINI_API_KEY }, body: JSON.stringify(body), signal: AbortSignal.timeout(45000),
      });
      const raw = await res.text();
      let j = null; try { j = JSON.parse(raw); } catch { /* matn */ }
      if (!res.ok) { lastErr = new Error(`Gemini TTS ${model} HTTP ${res.status}: ${String(j?.error?.message || raw).slice(0, 120)}`); if ([404, 429, 400].includes(res.status)) continue; throw lastErr; }
      const part = (j?.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData || p.inline_data);
      const inl = part && (part.inlineData || part.inline_data);
      if (!inl?.data) { lastErr = new Error(`Gemini TTS ${model}: audio qaytmadi`); continue; }
      const buf = Buffer.from(inl.data, 'base64');
      const mime = String(inl.mimeType || inl.mime_type || '');
      if (/wav/i.test(mime) || buf.slice(0, 4).toString() === 'RIFF') fs.writeFileSync(out, buf);
      else fs.writeFileSync(out, pcmToWav(buf, Number((/rate=(\d+)/i.exec(mime) || [])[1]) || 24000)); // xom L16 PCM
      return;
    }
    throw lastErr;
  }

  // ---- Aisha (o'zbek tiliga xos «Gulnoza», pullik: 1 so'm/belgi) ----
  async function aishaToFile({ speech, out }) {
    const form = new FormData();
    form.append('transcript', speech.slice(0, 1000)); form.append('language', 'uz'); form.append('model', 'Gulnoza'); form.append('mood', cfg.AISHA_MOOD);
    const res = await fetch(`${cfg.AISHA_API_BASE}/api/v1/tts/post/`, { method: 'POST', headers: { 'X-Api-Key': cfg.AISHA_API_KEY }, body: form, signal: AbortSignal.timeout(40000) });
    if (res.status === 402) throw new Error('Aisha: balans yetarli emas');
    if (!res.ok) throw new Error(`Aisha HTTP ${res.status}`);
    const j = await res.json().catch(() => ({}));
    if (!j.audio_path) throw new Error('Aisha: audio manzili yo\'q');
    const url = /^https?:/i.test(j.audio_path) ? j.audio_path : `${cfg.AISHA_API_BASE}${j.audio_path}`;
    const a = await fetch(url, { signal: AbortSignal.timeout(40000) });
    if (!a.ok) throw new Error(`Aisha audio HTTP ${a.status}`);
    fs.writeFileSync(out, Buffer.from(await a.arrayBuffer()));
  }

  /** Qaysi dvigatellar ishlatilishi mumkin (kalit/muhit bo'yicha). */
  function engines() {
    const list = [];
    if (command()) list.push('edge');
    if (cfg.GEMINI_API_KEY) list.push('gemini');
    if (cfg.AISHA_API_KEY) list.push('aisha');
    return list;
  }

  /**
   * { path, durationSec, text, engine } yoki null. Standart: OGG/Opus (Telegram ovozli xabari). format:'mp3' - qayta kodlamasdan
   * asl audio (qo'ng'iroq uchun: tezroq, sifati buzilmaydi; kengaytma mp3 yoki wav bo'lishi mumkin).
   * engine: edge | gemini | aisha (standart cfg.TTS_ENGINE); tanlangani yiqilsa edge'ga qaytadi. Vaqtinchalik fayl chaqiruvchida o'chiriladi.
   */
  async function synthesize(text, { voice = cfg.TTS_VOICE, rate = cfg.TTS_RATE, format = 'ogg', engine = cfg.TTS_ENGINE, geminiVoice = cfg.GEMINI_TTS_VOICE } = {}) {
    const st = status();
    if (!st.ok) { log.warn?.('TTS mavjud emas:', st.reason); return null; }
    const speech = prepareSpeech(text, cfg.TTS_MAX_CHARS);
    if (!speech) return null;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    fs.mkdirSync(cfg.TMP_DIR, { recursive: true });
    const txt = path.join(cfg.TMP_DIR, `tts-${id}.txt`);
    const mp3 = path.join(cfg.TMP_DIR, `tts-${id}.mp3`);
    const wav = path.join(cfg.TMP_DIR, `tts-${id}.wav`);
    const ogg = path.join(cfg.TMP_DIR, `tts-${id}.ogg`);
    let src = null; let used = null; let keep = false;
    try {
      const avail = engines();
      let order = [...new Set([engine, 'edge', ...avail])].filter((e) => avail.includes(e));
      const live = order.filter((e) => (badEngine.get(e) || 0) < Date.now()); // kaliti noto'g'ri/balansi yo'q dvigatel 30 daqiqa o'tkazib yuboriladi
      if (live.length) order = live;
      let lastErr = null;
      for (const eng of order) {
        try {
          if (eng === 'gemini') { await geminiToFile({ speech, voiceName: geminiVoice, out: wav }); src = wav; }
          else if (eng === 'aisha') { await aishaToFile({ speech, out: wav }); src = wav; }
          else { await edgeToFile({ speech, voice, rate, out: mp3, txt }); src = mp3; }
          if (!fs.existsSync(src) || fs.statSync(src).size < 500) throw new Error('bo\'sh audio');
          used = eng; break;
        } catch (e) {
          lastErr = e; src = null;
          if (/HTTP (40[123]|429)|balans|invalid_api_key/i.test(e.message) && eng !== 'edge') badEngine.set(eng, Date.now() + (/429/.test(e.message) ? 5 : 30) * 60000);
          log.warn?.(`TTS (${eng}) xato${order.length > 1 ? ', keyingisiga o\'tiladi' : ''}: ${e.message}`);
        }
      }
      if (!src) throw lastErr || new Error('TTS dvigateli yo\'q');
      if (format === 'mp3') { keep = true; return { path: src, durationSec: 0, text: speech, engine: used }; }
      await run(cfg.FFMPEG_BIN, ['-y', '-loglevel', 'error', '-i', src, '-c:a', 'libopus', '-b:a', '32k', '-ar', '48000', '-ac', '1', ogg]);
      let durationSec = 0;
      try { durationSec = await durationOf(ogg); } catch { /* davomiylik majburiy emas */ }
      return { path: ogg, durationSec, text: speech, engine: used };
    } catch (e) {
      log.warn?.('TTS xato:', e.message, e.stderr || '');
      try { fs.unlinkSync(ogg); } catch { /* yo'q */ }
      return null;
    } finally {
      for (const f of [txt, mp3, wav]) { if (keep && f === src) continue; try { fs.unlinkSync(f); } catch { /* yo'q */ } }
    }
  }

  return { status, synthesize, prepareSpeech, close, warmup, engines };
}

/** Xom 16-bit mono PCM -> WAV. */
function pcmToWav(pcm, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

module.exports = { createTts, prepareSpeech, uzNumber, spokenNumbers, pcmToWav };
