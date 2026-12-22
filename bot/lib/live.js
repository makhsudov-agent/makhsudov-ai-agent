'use strict';
/**
 * Gemini Live ko'prigi: qo'ng'iroqdagi suhbat to'liq oqimda (xuddi Gemini Live rejimidek).
 *
 *   sidecar --(16 kHz PCM, ~100 ms bo'laklar)--> POST /live/audio --> [bu modul] --WebSocket--> Gemini Live (gemini-3.8-live)
 *   sidecar <--(GET /live/events, uzoq so'rov)-- audio bo'laklari (24 kHz PCM), "to'xtatildi" (barge-in), "gap tugadi", "uzish"
 *
 * Gemini o'zi: gapni eshitadi (server VAD), o'zbekchani tushunadi, o'zi javob beradi, gapini bo'lsangiz to'xtaydi.
 * Biz: audio tashiymiz, javob audiosini 2-3 bo'lakka bo'lib sidecar'ga beramiz (birinchi bo'lak ~1,4 s audio bo'lishi bilan),
 * transkriptlarni tarixga yozamiz, `jamoaga_topshir` va `qongiroqni_tugat` vositalarini bajaramiz.
 * Ishlamasa (kvota, ulanish, model yo'q) sidecar oddiy rejimga (VAD -> STT -> miya -> TTS) o'tadi.
 *
 * Uzluksizlik: Live ulanishi cheklangan umrga ega (goAway) va audio kontekst tez to'ladi. Shuning uchun:
 *   - sessionResumption: server vaqti-vaqti bilan "tiklash dastagi" (handle) yuboradi; ulanish uzilsa yoki goAway kelsa, shu dastak bilan
 *     YANGI soket ochiladi va suhbat to'xtamay davom etadi (sidecar hech narsani sezmaydi);
 *   - contextWindowCompression (slidingWindow): uzoq suhbatda eski kontekst siqiladi, sessiya to'lib qolmaydi.
 * Server bu maydonlarni rad etsa, ular siz qayta uriniladi (oddiy Live), va qayta ulanish o'chadi.
 */
const WS_BASE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const OUT_RATE = 24000;          // Gemini chiqish audiosi
const BYTES_PER_SEC = OUT_RATE * 2;
const FIRST_SEG_MS = 1400;       // birinchi bo'lak shuncha audio yig'ilishi bilan yuboriladi
const QUIET_MS = 320;            // chunk kelmay qolsa, yig'ilganini yuboramiz
const MAX_SEG_MS = 12000;
const CONNECT_MS = 12000;        // ulanish (setupComplete gacha) uchun vaqt
const MAX_RESUMES = 6;           // bitta qo'ng'iroqda eng ko'pi bilan shuncha tiklash

const TOOLS = [{
  functionDeclarations: [
    { name: 'jamoaga_topshir', description: 'Egasi biror KATTA ish (sayt, dastur, dizayn, taqdimot, tuzatish) so\'rasa, uni agentlar jamoasiga topshiradi. vazifa: egasining barcha talablari bilan to\'liq, aniq matn (o\'zbekcha).', parameters: { type: 'OBJECT', properties: { vazifa: { type: 'STRING', description: 'Vazifaning to\'liq matni' } }, required: ['vazifa'] } },
    { name: 'qongiroqni_tugat', description: 'Egasi xayrlashsa yoki suhbat tugasa, xayrlashib bo\'lgach qo\'ng\'iroqni tugatadi.', parameters: { type: 'OBJECT', properties: {} } },
    { name: 'tizim_holati', description: 'Hozirgi holat: jamoa nima qilyapti, navbat, oxirgi tugagan ishlar, ruxsat rejimi, AI dvigateli, bugungi xarajat. Egasi «nima qilyapsizlar», «ish qayerda», «holat qanday» desa chaqir.', parameters: { type: 'OBJECT', properties: {} } },
    { name: 'xotiradan_qidir', description: 'Egasi haqida eslab qolingan faktlar, qoidalar va Obsidian xotirasidan qidiradi. Egasi «eslaysanmi», «men nima degandim», «xotirada bormi» desa chaqir.', parameters: { type: 'OBJECT', properties: { soz: { type: 'STRING', description: 'Qidiruv so\'zi yoki mavzu' } }, required: ['soz'] } },
    { name: 'eslab_qol', description: 'Egasi «eslab qol», «buni unutma», «bundan keyin doim ...» desa: faktni yoki qoidani doimiy xotiraga yozadi. qoida=true: har bir ishda bajariladigan qoida.', parameters: { type: 'OBJECT', properties: { matn: { type: 'STRING', description: 'Eslab qolinadigan aniq matn' }, qoida: { type: 'BOOLEAN', description: 'Doimiy qoida bo\'lsa true' } }, required: ['matn'] } },
  ],
}];

/** Mehmon (egasidan boshqa odam) bilan suhbat: faqat qo'ng'iroqni tugatish vositasi. Xotira, holat va topshiriqlar berilmaydi. */
const GUEST_TOOLS = [{ functionDeclarations: TOOLS[0].functionDeclarations.filter((f) => f.name === 'qongiroqni_tugat').map((f) => ({ ...f, description: 'Suhbat tugasa yoki suhbatdosh xayrlashsa, xayrlashib bo\'lgach qo\'ng\'iroqni tugatadi.' })) }];

function frame(type, payload = Buffer.alloc(0)) {
  const h = Buffer.alloc(5); h[0] = type; h.writeUInt32BE(payload.length, 1);
  return Buffer.concat([h, payload]);
}

/** Setup xabari. optional=true: sessionResumption (+handle) va contextWindowCompression qo'shiladi. */
function buildSetup({ model, voice, instruction, silenceMs, optional, handle, guest = false, startSens = 'START_SENSITIVITY_LOW', endSens = 'END_SENSITIVITY_HIGH' }) {
  const setup = {
    model: `models/${model}`,
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
    systemInstruction: { parts: [{ text: instruction }] },
    tools: guest ? GUEST_TOOLS : TOOLS,
    // START LOW: telefon shovqini va aks-sado agentning gapini bo'lib qo'ymaydi (HIGH da ovoz o'z-o'zidan uzilib qolardi)
    realtimeInputConfig: { automaticActivityDetection: { disabled: false, startOfSpeechSensitivity: startSens, endOfSpeechSensitivity: endSens, prefixPaddingMs: 200, silenceDurationMs: silenceMs } },
    inputAudioTranscription: {}, outputAudioTranscription: {},
  };
  if (optional) {
    setup.sessionResumption = handle ? { handle } : {};
    setup.contextWindowCompression = { slidingWindow: {} };
  }
  return { setup };
}

function createLive({ cfg, log = console, onTask, onTurn, onTool = null, WebSocketImpl = null }) {
  const sessions = new Map();
  let modelCache = { at: 0, model: '' };
  let badUntil = 0;
  let optionalRejected = false; // server resumption/compression maydonlarini rad etgan bo'lsa, qayta urinmaymiz

  const WS = () => WebSocketImpl || globalThis.WebSocket;
  const available = () => cfg.CALL_LIVE !== false && !!cfg.GEMINI_API_KEY && typeof WS() === 'function' && Date.now() > badUntil;

  /** bidiGenerateContent'ni qo'llaydigan "live" modelini tanlaydi (kalit bilan mavjudlaridan). */
  async function pickModel() {
    if (cfg.CALL_LIVE_MODEL) return cfg.CALL_LIVE_MODEL;
    if (modelCache.model && Date.now() - modelCache.at < 3600000) return modelCache.model;
    let names = [];
    try {
      const res = await fetch(`${cfg.GEMINI_API_BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': cfg.GEMINI_API_KEY }, signal: AbortSignal.timeout(15000) });
      if (res.ok) names = ((await res.json()).models || []).filter((m) => (m.supportedGenerationMethods || []).some((x) => /bidiGenerateContent/i.test(x))).map((m) => String(m.name).replace(/^models\//, ''));
    } catch { /* quyida standart */ }
    const ok = names.filter((n) => /live|native-audio/.test(n) && !/transcribe|translate|robotics|lyria|extended|preview-09/.test(n));
    const ver = (n) => Number((/gemini-(\d+(?:\.\d+)?)/.exec(n) || [])[1] || 0);
    const rank = (n) => (/^gemini-[\d.]+-live$/.test(n) ? 0 : /native-audio-latest/.test(n) ? 1 : 2);
    const model = [...ok].sort((a, b) => rank(a) - rank(b) || ver(b) - ver(a))[0] || 'gemini-3.8-live';
    modelCache = { at: Date.now(), model };
    return model;
  }

  /**
   * Bitta WebSocket ulanishini ochadi va setupComplete gacha kutadi. Muvaffaqiyatda ws qaytaradi.
   * Keyingi xabarlar faqat sessiyaning JORIY soketidan (s.ws === ws) qabul qilinadi: almashtirilgan eski soket e'tiborga olinmaydi.
   */
  function connect(s) {
    return new Promise((resolve, reject) => {
      const ws = new (WS())(`${WS_BASE}?key=${encodeURIComponent(cfg.GEMINI_API_KEY)}`);
      let ready = false;
      let timer = null;
      const fail = (e) => { if (ready) return; clearTimeout(timer); try { ws.close(); } catch { /* yopilgan */ } reject(e); };
      timer = setTimeout(() => fail(new Error('Live ulanish vaqti tugadi')), CONNECT_MS);
      ws.onopen = () => {
        try { ws.send(JSON.stringify(buildSetup({ model: s.model, voice: s.voice, instruction: s.instruction, silenceMs: s.silenceMs, optional: s.optional, handle: s.handle, guest: s.guest, startSens: s.startSens, endSens: s.endSens }))); }
        catch (e) { fail(e); }
      };
      ws.onmessage = async (e) => {
        let m;
        try {
          let raw = e.data;
          if (typeof raw !== 'string') raw = Buffer.from(await raw.arrayBuffer()).toString('utf8');
          m = JSON.parse(raw);
        } catch (err) { log.warn?.('Live xabari o\'qilmadi:', err.message); return; }
        if (m.setupComplete && !ready) { ready = true; clearTimeout(timer); resolve(ws); return; }
        if (s.ws === ws) { try { handle(s, m); } catch (err) { log.warn?.('Live xabarini ishlashda xato:', err.message); } }
      };
      ws.onerror = (e) => { if (!ready) fail(new Error(e?.message || 'Live ulanish xatosi')); };
      ws.onclose = (e) => {
        if (!ready) { fail(new Error(`Live yopildi (${e?.code} ${e?.reason || ''})`.trim())); return; }
        if (s.ws !== ws) return; // biz almashtirgan yoki yopgan eski soket
        onDrop(s, e);
      };
    });
  }

  /** Yangi Live sessiyasi. { id, model, resumable } yoki xato tashlaydi (sidecar oddiy rejimga o'tadi). */
  async function start({ instruction, kickoff = '', voice = cfg.CALL_LIVE_VOICE || cfg.GEMINI_TTS_VOICE || 'Aoede', stream = false, guest = false }) {
    if (!available()) throw new Error('Live rejimi mavjud emas');
    const model = await pickModel();
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const s = {
      id, ws: null, model, voice, instruction, guest: guest !== false, silenceMs: Number(cfg.CALL_LIVE_SILENCE_MS) || 700,
      optional: !optionalRejected, handle: '', resumable: false, resumes: 0, reconnecting: false,
      closed: false, events: [], waiter: null, pending: [], pendingBytes: 0, lastChunk: 0, segIdx: 0, flushTimer: null,
      inTx: '', outTx: '', endAfterTurn: false, firstAudio: false, createdAt: Date.now(),
      // stream: sidecar o'zi jitter buferlaydi, ovoz yig'ilmasdan darhol uzatiladi (birinchi so'z 1,4 s kutmaydi)
      stream: !!stream,
      startSens: /^START_SENSITIVITY_(LOW|HIGH)$/.test(cfg.CALL_LIVE_START_SENS || '') ? cfg.CALL_LIVE_START_SENS : 'START_SENSITIVITY_LOW',
      endSens: /^END_SENSITIVITY_(LOW|HIGH)$/.test(cfg.CALL_LIVE_END_SENS || '') ? cfg.CALL_LIVE_END_SENS : 'END_SENSITIVITY_HIGH',
    };
    sessions.set(id, s);

    let ws;
    try {
      try { ws = await connect(s); }
      catch (e) {
        // server resumption/compression maydonlarini tanimasa (1007/1008 va h.k.), ularsiz bir marta qayta urinamiz
        if (!s.optional || !/1007|1008|invalid|unknown|unsupported|not supported/i.test(e.message)) throw e;
        log.warn?.(`Live: resumption/compression rad etildi (${e.message}), ularsiz qayta uriniladi`);
        s.optional = false;
        ws = await connect(s);
        optionalRejected = true; // ikkinchi urinish o'tdi: sabab aynan shu maydonlar edi
      }
    } catch (e) { badUntil = Date.now() + 10 * 60000; close(id); throw e; }
    s.ws = ws;

    if (kickoff) ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: kickoff }] }], turnComplete: true } }));
    return { id, model, resumable: s.optional };
  }

  function push(s, type, payload) {
    s.events.push(frame(type, payload));
    if (s.waiter) { const w = s.waiter; s.waiter = null; w(); }
  }

  /** Qayta tiklab bo'lmaydi: eski xatti-harakat (sidecar oddiy rejimga o'tadi). */
  function giveUp(s, text) {
    if (s.closed) return;
    s.closed = true;
    if (!s.firstAudio) badUntil = Date.now() + 10 * 60000;
    push(s, 5, Buffer.from(String(text).slice(0, 200)));
  }

  /**
   * Yangi soketni saqlangan dastak bilan ochadi va jorisiga almashtiradi (eskisi shundan keyin yopiladi: audio uzilmaydi).
   * true = suhbat davom etadi.
   */
  async function reconnect(s, why) {
    if (s.closed || s.reconnecting) return s.reconnecting;
    if (!s.optional || !s.handle || s.resumes >= MAX_RESUMES) return false;
    s.reconnecting = true;
    s.resumes++;
    try {
      const old = s.ws;
      const ws = await connect(s);
      if (s.closed) { try { ws.close(1000); } catch { /* yopilgan */ } return false; }
      s.ws = ws;
      try { old.close(1000); } catch { /* allaqachon yopiq */ }
      log.info?.(`Live qayta ulandi (${why}), #${s.resumes}`);
      return true;
    } catch (e) {
      log.warn?.(`Live qayta ulanmadi (${why}): ${e.message}`);
      return false;
    } finally { s.reconnecting = false; }
  }

  /** Jori soket kutilmaganda yopildi. */
  function onDrop(s, e) {
    if (s.closed) return;
    reconnect(s, `yopildi ${e?.code}`).then((ok) => { if (!ok) giveUp(s, `Live uzildi (${e?.code} ${String(e?.reason || '').slice(0, 120)})`); }, () => giveUp(s, 'Live uzildi'));
  }

  function flush(s, final = false) {
    clearTimeout(s.flushTimer); s.flushTimer = null;
    if (!s.pendingBytes) return;
    const seg = Buffer.concat(s.pending); s.pending = []; s.pendingBytes = 0; s.segIdx++;
    push(s, 1, seg);
    if (!final && s.segIdx === 1) schedule(s);
  }

  /** Yig'ilgan audio qachon yuborilishini hal qiladi (birinchi bo'lak tez, keyingilari to'liqroq). */
  function schedule(s) {
    clearTimeout(s.flushTimer);
    s.flushTimer = setTimeout(() => {
      const since = Date.now() - s.lastChunk;
      const ms = (s.pendingBytes / BYTES_PER_SEC) * 1000;
      if (s.segIdx === 0 ? (ms >= FIRST_SEG_MS || since >= QUIET_MS) : (since >= QUIET_MS || ms >= MAX_SEG_MS)) flush(s);
      else schedule(s);
    }, 90);
  }

  function handle(s, m) {
    if (m.sessionResumptionUpdate) { // tiklash dastagi: eng so'nggi yaroqlisi saqlanadi
      const u = m.sessionResumptionUpdate;
      s.resumable = u.resumable !== false;
      if (u.newHandle && s.resumable) s.handle = String(u.newHandle);
      return;
    }
    if (m.toolCall) {
      // Vositalar: topshiriq va uzish darhol; holat/xotira kabi so'rovlar bot ichida bajariladi (eng ko'pi 6 s)
      const run = async (fc) => {
        if (s.guest && fc.name !== 'qongiroqni_tugat') return 'bu vosita bu suhbatda mavjud emas'; // model o'zi so'rasa ham server tomonda yopiq
        if (fc.name === 'jamoaga_topshir') { try { onTask?.(String(fc.args?.vazifa || '')); return 'jamoaga topshirildi'; } catch { return 'topshirib bo\'lmadi'; } }
        if (fc.name === 'qongiroqni_tugat') { s.endAfterTurn = true; return 'xayrlashib, uzaman'; }
        if (!onTool) return 'bu vosita hozir mavjud emas';
        try {
          const out = await Promise.race([Promise.resolve(onTool(fc.name, fc.args || {})), new Promise((r) => setTimeout(() => r('javob kechikdi, keyinroq qayta so\'rang'), 6000))]);
          return String(out || 'bajarildi').slice(0, 3000);
        } catch (e) { return `bajarib bo'lmadi: ${String(e.message || e).slice(0, 200)}`; }
      };
      const calls = m.toolCall.functionCalls || [];
      Promise.all(calls.map(async (fc) => ({ id: fc.id, name: fc.name, response: { output: await run(fc) } }))).then((responses) => {
        if (!responses.length || s.closed) return;
        try { s.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } })); } catch (e) { log.warn?.('Live vosita javobi yuborilmadi:', e.message); }
      });
      return;
    }
    if (m.goAway) { // ulanish umri tugayapti: dastak bo'lsa ko'rinmas qayta ulanamiz, bo'lmasa eski xatti-harakat
      reconnect(s, 'goAway').then((ok) => { if (!ok) { if (!s.closed) push(s, 5, Buffer.from('Live sessiyasi tugayapti (goAway)')); } }, () => {});
      return;
    }
    const sc = m.serverContent;
    if (!sc) return;
    if (sc.inputTranscription?.text) s.inTx += sc.inputTranscription.text;
    if (sc.outputTranscription?.text) s.outTx += sc.outputTranscription.text;
    if (sc.interrupted) { // barge-in: egasi gapirdi, bizning gapimiz to'xtatiladi
      s.pending = []; s.pendingBytes = 0; s.segIdx = 0; clearTimeout(s.flushTimer); s.flushTimer = null;
      push(s, 2);
    }
    for (const p of sc.modelTurn?.parts || []) {
      const d = p.inlineData || p.inline_data;
      if (d?.data) {
        s.firstAudio = true;
        const buf = Buffer.from(d.data, 'base64');
        if (s.stream) { push(s, 1, buf); continue; }
        s.pending.push(buf); s.pendingBytes += buf.length; s.lastChunk = Date.now();
        if (s.pendingBytes / BYTES_PER_SEC * 1000 >= (s.segIdx === 0 ? FIRST_SEG_MS : MAX_SEG_MS)) flush(s); else schedule(s);
      }
    }
    if (sc.turnComplete) {
      flush(s, true);
      const heard = s.inTx.trim(); const said = s.outTx.trim();
      s.inTx = ''; s.outTx = ''; s.segIdx = 0;
      push(s, 3, Buffer.from(JSON.stringify({ heard, said })));
      if (heard || said) { try { onTurn?.({ heard, said }); } catch { /* e'tiborsiz */ } }
      if (s.endAfterTurn) { s.endAfterTurn = false; push(s, 4); }
    }
  }

  function audio(id, pcm16k) {
    const s = sessions.get(id);
    if (!s || s.closed) return false;
    if (s.reconnecting) return true; // soket almashayotgan bir necha yuz ms: audio qasddan tashlanadi (sidecar uzilma sezmaydi)
    if (!s.ws || s.ws.readyState !== 1) return false;
    if (s.ws.bufferedAmount > 512 * 1024) return true; // tarmoq sekin: eski audioni tashlaymiz (kechikish yig'ilmasin)
    s.ws.send(JSON.stringify({ realtimeInput: { audio: { data: Buffer.from(pcm16k).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } }));
    return true;
  }

  /** Uzoq so'rov: voqealar bo'lsa darhol, bo'lmasa waitMs gacha kutadi. null = sessiya yo'q. */
  async function events(id, waitMs = 900) {
    const s = sessions.get(id);
    if (!s) return null;
    if (!s.events.length && !s.closed) await new Promise((resolve) => { s.waiter = resolve; setTimeout(() => { if (s.waiter === resolve) { s.waiter = null; } resolve(); }, waitMs); });
    const out = Buffer.concat(s.events.splice(0));
    if (s.closed && !s.events.length && !out.length) sessions.delete(id);
    return out;
  }

  function close(id) {
    const s = sessions.get(id);
    if (!s) return;
    s.closed = true; clearTimeout(s.flushTimer);
    try { s.ws?.close(1000); } catch { /* yopilgan */ }
    setTimeout(() => sessions.delete(id), 3000).unref?.();
  }

  const closeAll = () => { for (const id of [...sessions.keys()]) close(id); };
  const state = () => ({ available: available(), sessions: sessions.size, model: modelCache.model, resumes: [...sessions.values()].reduce((n, s) => n + s.resumes, 0), resumptionOff: optionalRejected });

  return { available, start, audio, events, close, closeAll, state, pickModel };
}

module.exports = { createLive, frame, buildSetup };
