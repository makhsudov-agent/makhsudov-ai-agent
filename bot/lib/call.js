'use strict';
/**
 * Telegram qo'ng'irog'i ko'prigi (eksperimental).
 *
 * Haqiqiy qo'ng'iroq Telegram Bot API orqali MUMKIN EMAS: u alohida foydalanuvchi akkaunti (userbot) orqali
 * Python sidecar'da (bot/call/sidecar.py) amalga oshadi. Sidecar faqat ovoz tashiydi:
 *   sidecar --(gap tugadi: WAV 16 kHz mono)--> POST /turn  --> shu modul: STT -> miya -> TTS -> PCM 48 kHz mono s16le
 *   sidecar <--(javob PCM)-- 200 (x-heard, x-reply, x-bye sarlavhalari)
 *   Oqimli variant (POST /turn/stream): javob gap-gap qaytadi, birinchi gap tayyor bo'lishi bilan yuboriladi (qolganlari ovozlanayotganda
 *   sidecar birinchisini aytib turadi). Kadr: [tur(1) | uzunlik(4, big-endian) | ma'lumot]; tur 1 = PCM 48 kHz, 3 = yakuniy JSON { heard, said, bye }.
 * Xavfsizlik: faqat 127.0.0.1, `x-call-secret` sarlavhasi (CALL_SECRET), hajm chegarasi.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');
const { safeEqual } = require('./security');
const { createLive, frame } = require('./live');
const pcmLib = require('./pcm');
const { createMetrics } = require('./metrics');

const MAX_BODY = 8 * 1024 * 1024;

function createCall({ cfg, log = console, stt, tts, brain, audit, onTask, onEnd, notify, onMessage = null, memory = null, metrics = null, onTool = null, onActivity = null }) {
  metrics = metrics || createMetrics({ file: cfg.DATA_DIR ? path.join(cfg.DATA_DIR, 'call-metrics.jsonl') : '', log });
  let server = null;
  let session = null;
  let pending = null;            // agent boshlagan qo'ng'iroq: { reason, at } (sidecar "started" deguncha)
  let lastErr = { msg: '', at: 0 }; // takroriy xato xabarlarini birlashtirish
  let failStreak = 0;               // ketma-ket nosoz gaplar soni
  const apologies = new Map();      // uzr gaplari ovozi (keshda)
  let chain = Promise.resolve(); // gaplar ketma-ket qayta ishlanadi
  let greeting = null;           // standart salomlashish ovozi (bir marta yaratiladi)
  let account = null;            // agent akkauntining ko'rinadigan nomi (sidecar /health dan)

  const enc = (s) => encodeURIComponent(String(s || '').slice(0, 400));
  const activityEvent = (event) => {
    try {
      const result = onActivity?.(event);
      if (result && typeof result.catch === 'function') result.catch((e) => log.warn?.('activity event xatosi:', e.message));
    } catch (e) { log.warn?.('activity event xatosi:', e.message); }
  };

  // Gemini Live: oqimli suhbat. Transkriptlar tarixga yoziladi (xotira, agent so'ragan qo'ng'iroq javoblari uchun).
  const live = createLive({
    cfg, log,
    onTask: (t) => { if (!t.trim()) return; Promise.resolve(onTask?.(t)).catch((e) => log.warn?.('qo\'ng\'iroqdan topshiriq xatosi:', e.message)); },
    onTool,
    onTurn: ({ heard, said }) => {
      if (!session) return;
      session.turns++;
      if (heard) session.history.push({ role: 'user', text: heard });
      if (said) session.history.push({ role: 'model', text: said });
      if (session.history.length > 40) session.history.splice(0, session.history.length - 40);
    },
  });

  /**
   * Ovozni Telegram qo'ng'irog'i formatiga (PCM 48 kHz mono s16le) o'tkazadi. ffmpeg faqat dekodlaydi va past chastotali gumburlashni oladi;
   * balandlik xotirada tekislanadi (pcm.normalizePcm). Avvalgi `loudnorm` har gapga qo'shimcha tahlil qo'shar va qisqa audioni "nafas oldirib" buzar edi.
   */
  async function toPcm(file) {
    const run = (af) => new Promise((resolve, reject) => {
      const args = ['-v', 'error', '-i', file, ...(af ? ['-af', af] : []), '-f', 's16le', '-ar', '48000', '-ac', '1', 'pipe:1'];
      execFile(cfg.FFMPEG_BIN, args, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (err, out) => (err ? reject(err) : resolve(out)));
    });
    const raw = await run('highpass=f=70').catch(() => run('')); // filtr bo'lmasa oddiy o'tkazish
    return pcmLib.normalizePcm(raw, { targetDb: cfg.CALL_TTS_LEVEL_DB ?? -17 });
  }

  /** Salomlashish matni: agent o'zi qo'ng'iroq qilsa, sababni darhol aytadi. */
  function greetingText(reason) {
    if (!reason) return cfg.CALL_GREETING;
    let team = 'jamoa';
    try { team = require('./settings').getSettings().team_name || team; } catch { /* standart */ }
    return `Assalomu alaykum! Men ${team} yordamchisiman. Ishni davom ettirish uchun sizdan bitta narsani so'rashim kerak. ${reason}`;
  }

  /** Bitta bo'lak matn -> PCM 48 kHz mono (TTS + dekodlash + balandlikni tekislash). */
  async function synthPcm(text) {
    const v = await tts.synthesize(text, { rate: cfg.CALL_TTS_RATE, format: 'mp3', engine: cfg.CALL_TTS_ENGINE || cfg.TTS_ENGINE });
    if (!v) throw new Error('TTS ishlamadi');
    try { return await toPcm(v.path); } finally { try { fs.unlinkSync(v.path); } catch { /* yo'q */ } }
  }

  /**
   * Javob matnini gap guruhlariga bo'lib PARALLEL ovozlaydi va tayyor bo'lganini TARTIB bilan onSegment(pcm, i, n) ga beradi:
   * birinchi (qisqa) guruh tayyor bo'lishi bilan yuboriladi, qolganlari shu paytda ovozlanib turadi.
   * strict=true: biror bo'lak yiqilsa butun chaqiruv yiqiladi; aks holda birinchisi yiqilsa xato, keyingilari yiqilsa javob qisqaradi.
   */
  async function speechStream(text, onSegment, { strict = false } = {}) {
    const groups = pcmLib.speechGroups(text, 3);
    if (!groups.length) throw new Error('aytiladigan matn yo\'q');
    const jobs = groups.map((g) => synthPcm(g));
    jobs.forEach((j) => j.catch(() => {})); // kutilmagan rad etish ogohlantirishi chiqmasin: pastda o'zimiz ushlaymiz
    let sent = 0;
    for (let i = 0; i < jobs.length; i++) {
      let pcm;
      try { pcm = await jobs[i]; }
      catch (e) {
        if (strict || i === 0) throw e;
        log.warn?.(`TTS bo'lagi ${i + 1}/${jobs.length} tushib qoldi: ${e.message}`);
        break;
      }
      await onSegment(i ? Buffer.concat([pcmLib.silencePcm(120), pcm]) : pcm, i, jobs.length);
      sent++;
    }
    return sent;
  }

  /** Matn -> bitta PCM 48 kHz mono (salomlashish, uzr gaplari, oddiy /turn uchun). */
  async function speechPcm(text) {
    const parts = [];
    await speechStream(text, (b) => { parts.push(b); }, { strict: true });
    return Buffer.concat(parts);
  }

  function status() {
    if (!cfg.CALL_ENABLED) return { ok: false, reason: 'qo\'ng\'iroq o\'chiq (CALL_ENABLED=1 kerak)' };
    if (!stt.status().ok) return { ok: false, reason: 'ovoz->matn (STT) sozlanmagan' };
    if (!tts.status().ok) return { ok: false, reason: 'matn->ovoz (TTS) ishlamayapti' };
    if (!brain.kind()) return { ok: false, reason: 'miya yo\'q (GEMINI_API_KEY kerak yoki claude)' };
    return { ok: true, brain: live.available() ? 'gemini-live' : brain.kind(), live: live.available(), active: !!session, speed: metrics.describe() };
  }

  /** 1-bosqich: WAV -> matn (STT). { empty:true } yoki { heard, tStt, t0 }. Jimlik/shovqin xato emas. */
  async function hear(wav) {
    const t0 = Date.now();
    fs.mkdirSync(cfg.TMP_DIR, { recursive: true });
    const wavFile = path.join(cfg.TMP_DIR, `call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.wav`);
    fs.writeFileSync(wavFile, wav);
    let heard;
    try { heard = (await stt.transcribe(wavFile, { mime: 'audio/wav', fileName: 'turn.wav', timeoutMs: cfg.CALL_STT_TIMEOUT_MS || 8000 })).text; }
    catch (e) { if (/bo'sh|tushunarsiz/i.test(e.message)) return { empty: true }; throw e; }
    finally { try { fs.unlinkSync(wavFile); } catch { /* yo'q */ } }
    const tStt = Date.now() - t0;
    if (!heard || heard.replace(/[^\p{L}\p{N}]/gu, '').length < 2) return { empty: true };
    return { heard, tStt, t0 };
  }

  /** 2-bosqich: suhbat tarixi + miya + topshiriqlar. Aytiladigan matn va xayrlashuv belgisini qaytaradi. */
  async function ponder({ heard, tStt, t0 }) {
    if (!session) session = { id: Date.now(), startedAt: Date.now(), history: [], turns: 0 };
    const sess = session; // gap davomida qo'ng'iroq tugab session null bo'lib qolishi mumkin: mahalliy havola
    sess.turns++;
    sess.history.push({ role: 'user', text: heard });
    if (sess.history.length > 20) sess.history.splice(0, sess.history.length - 20);
    const r = await brain.reply(sess.history, { memory: memory ? memory.contextBlock(heard, 1800) : '', reason: sess.reason });
    const tBrain = Date.now() - t0 - tStt;
    sess.history.push({ role: 'model', text: r.text });
    for (const t of r.tasks.slice(0, 2)) { try { await onTask?.(t); } catch (e) { log.warn?.('qo\'ng\'iroqdan topshiriq xatosi:', e.message); } }
    const speech = r.tasks.length ? `${r.text} Buni jamoaga topshirdim.` : r.text;
    return { sess, speech, tBrain, bye: r.bye || sess.turns >= cfg.CALL_MAX_TURNS };
  }

  function logTurn(h, p, { total, ttsMs, firstMs, seconds }) {
    log.info?.(`Qo'ng'iroq gapi #${p.sess.turns}: ${total} ms (STT ${h.tStt} + miya ${p.tBrain} + TTS ${ttsMs}${firstMs != null ? `; birinchi ovoz ${firstMs} ms` : ''}; ${seconds.toFixed(1)} s ovoz)`);
    metrics.record('turn', { mode: 'classic', stt: h.tStt, brain: p.tBrain, tts: ttsMs, ttfa: firstMs ?? total, total });
  }

  /** Bufer rejimi (eski /turn): hamma ovoz tayyor bo'lgach bitta javob. */
  async function turn(wav) {
    const h = await hear(wav);
    if (h.empty) return h;
    const p = await ponder(h);
    const pcm = await speechPcm(p.speech);
    const total = Date.now() - h.t0;
    logTurn(h, p, { total, ttsMs: total - h.tStt - p.tBrain, seconds: pcm.length / 96000 });
    return { pcm, heard: h.heard, text: p.speech, bye: p.bye };
  }

  /** Oqimli rejim: tayyor bo'lgan ovoz bo'laklari darhol write(1, pcm) bilan yuboriladi; oxirida write(3, JSON). */
  async function turnStream(wav, write) {
    const h = await hear(wav);
    if (h.empty) return h;
    const p = await ponder(h);
    const tTts0 = Date.now();
    let firstMs = null; let bytes = 0;
    await speechStream(p.speech, (pcm) => {
      if (firstMs == null) firstMs = Date.now() - h.t0;
      bytes += pcm.length;
      write(1, pcm);
    });
    write(3, Buffer.from(JSON.stringify({ heard: h.heard, said: p.speech, bye: p.bye })));
    logTurn(h, p, { total: Date.now() - h.t0, ttsMs: Date.now() - tTts0, firstMs, seconds: bytes / 96000 });
    return {};
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = []; let n = 0;
      req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { reject(new Error('katta')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  async function handle(req, res) {
    const send = (code, body, headers = {}) => { res.writeHead(code, { 'cache-control': 'no-store', ...headers }); res.end(body); };
    if (!safeEqual(req.headers['x-call-secret'] || '', cfg.CALL_SECRET || 'yo\'q-secret')) return send(401, 'unauthorized');
    if (req.method === 'GET' && req.url === '/health') return send(200, JSON.stringify({ ok: true, active: !!session }), { 'content-type': 'application/json' });

    if (req.method === 'POST' && req.url === '/event') {
      let ev; try { ev = JSON.parse((await readBody(req)).toString() || '{}'); } catch { return send(400, 'bad json'); }
      if (ev.event === 'started') {
        const reason = pending && Date.now() - pending.at < 3 * 60000 ? pending.reason : '';
        pending = null;
        const callerId = Number(ev.user_id) || 0;
        const incoming = !!ev.incoming;
        session = { id: Date.now(), startedAt: Date.now(), history: [], turns: 0, reason, callerId, incoming };
        session.timer = setTimeout(() => { hangup().catch(() => {}); }, cfg.CALL_MAX_MIN * 60000);
        const direction = incoming ? 'kiruvchi' : 'chiquvchi';
        const who = callerId ? ` (ID ${callerId})` : '';
        audit?.add('call', `${direction} qo'ng'iroq boshlandi${who}${reason ? ` (agent so'radi: ${reason.slice(0, 100)})` : ''}`);
        notify?.(reason ? '📞 Qo\'ng\'iroq ulandi. Men savolimni aytaman.' : `📞 Qo\'ng\'iroq ulandi${who} (${incoming ? 'kiruvchi' : 'chiquvchi'}). Gapiring, men tinglayapman.`);
        activityEvent({ type: 'call', action: incoming ? 'call_incoming' : 'call_started', status: 'success', title: incoming ? 'Kiruvchi qo\'ng\'iroq ulandi' : 'Qo\'ng\'iroq ulandi', detail: reason || (callerId ? `Telegram ID: ${callerId}` : ''), peer: callerId ? String(callerId) : '', direction: incoming ? 'in' : 'out' });
      } else if (ev.event === 'ended') {
        const mins = session ? Math.max(1, Math.round((Date.now() - session.startedAt) / 60000)) : 0;
        const turns = session ? session.turns : 0;
        if (session?.timer) clearTimeout(session.timer);
        const ended = session;
        if (ended?.liveId) live.close(ended.liveId);
        if (ended && ended.turns > 0 && memory) {
          const lines = ended.history.filter((m) => m.role === 'user' && !m.seed).slice(0, 10).map((m) => `- ${String(m.text).slice(0, 120)}`);
          memory.callNote(`${ended.reason ? `Agent so'radi: ${ended.reason}\n` : ''}Egasi nima haqida gaplashdi:\n${lines.join('\n')}`, { minutes: mins, turns });
        }
        const endedCaller = ended?.callerId || Number(ev.user_id) || 0;
        session = null;
        audit?.add('call', `qo'ng'iroq tugadi (${mins} daq, ${turns} gap${endedCaller ? `, ID ${endedCaller}` : ''})`);
        notify?.(`📞 Qo'ng'iroq tugadi (${mins} daqiqa, ${turns} ta gap).`);
        activityEvent({ type: 'call', action: 'call_ended', status: 'info', title: 'Qo\'ng\'iroq tugadi', detail: `${mins} daqiqa · ${turns} ta gap`, peer: endedCaller ? String(endedCaller) : '', direction: ended?.incoming ? 'in' : 'out' });
        if (ended?.reason && onEnd) { // agent so'ragan bo'lsa, egasining javoblari ishni davom ettirish uchun qaytariladi
          const answers = ended.history.filter((m) => m.role === 'user' && !m.seed).map((m) => String(m.text).slice(0, 300));
          Promise.resolve(onEnd({ reason: ended.reason, answers, turns: ended.turns, transcript: ended.history.slice(-14) })).catch((e) => log.warn?.('qo\'ng\'iroq yakuni xatosi:', e.message));
        }
      } else if (ev.event === 'message' || ev.event === 'edited' || ev.event === 'deleted') {
        // agent akkauntining arvoh kuzatuvi (sidecar/ghost.py): yangi / tahrirlangan / o'chirilgan xabar -> egasiga
        const who = `${String(ev.from_name || 'Noma\'lum').slice(0, 80)}${ev.username ? ` (@${String(ev.username).slice(0, 40)})` : ''}, ID ${Number(ev.from_id) || '?'}`;
        const label = { message: 'xabar', edited: 'tahrir', deleted: 'o\'chirildi' }[ev.event];
        audit?.add('inbox', `agent akkaunti (${label}): ${who}`);
        const msg = { source: 'agent', event: ev.event, who, fromId: Number(ev.from_id) || 0, kind: String(ev.kind || 'matn'),
          text: String(ev.text || '').trim(), oldText: String(ev.old_text || '').trim(), file: String(ev.file || ''),
          ttl: Number(ev.ttl) || 0, sentAt: Number(ev.sent_at) || 0, chat: String(ev.chat || ''), edits: Number(ev.edits) || 0,
          mediaChanged: !!ev.media_changed, chatId: Number(ev.chat_id) || Number(ev.from_id) || 0, msgId: Number(ev.msg_id) || 0,
          private: ev.private === undefined ? true : !!ev.private, backfill: !!ev.backfill };
        if (onMessage) await onMessage(msg);
        else notify?.(`📨 Agent akkaunti (${label})\n👤 ${who}\n${msg.text ? `💬 ${msg.text.slice(0, 600)}` : ''}`);
        if (ev.backfill) activityEvent({ type: 'telegram', action: 'message_backfill', status: 'info', title: 'Uzilish vaqtida tiklangan xabar', detail: String(msg.text || '').slice(0, 240), peer: String(msg.chatId || msg.fromId || ''), direction: 'in' });
        else if (ev.event !== 'message' || !onMessage) activityEvent({ type: 'telegram', action: ev.event === 'edited' ? 'message_edited' : 'message_deleted', status: 'info', title: ev.event === 'edited' ? 'Telegram xabari tahrirlandi' : 'Telegram xabari o\'chirildi', detail: String(msg.text || msg.oldText || '').slice(0, 240), peer: String(msg.chatId || msg.fromId || ''), direction: 'in' });
      } else if (ev.event === 'call_blocked') { // ruxsatsiz kiruvchi/chiquvchi qo'ng'iroq: sabab egasiga yetkaziladi
        const uid = Number(ev.user_id) || 0;
        const detail = String(ev.detail || 'ruxsat yo\'q').slice(0, 400);
        audit?.add('call', `qo'ng'iroq rad etildi${uid ? ` (ID ${uid})` : ''}: ${detail}`);
        notify?.(`📞 Qo\'ng\'iroq qabul qilinmadi${uid ? ` (ID ${uid})` : ''}.\n${detail}`);
        activityEvent({ type: 'call', action: 'call_blocked', status: 'warning', title: 'Qo\'ng\'iroq ruxsati rad etildi', detail, peer: uid ? String(uid) : '', direction: 'in' });
      } else if (ev.event === 'metric') { // sidecar o'lchagan TTFA: egasi gapini tugatgandan birinchi javob ovozigacha
        const mode = ev.mode === 'live' ? 'live' : 'classic';
        const ms = Number(ev.ttfa_ms);
        if (Number.isFinite(ms) && ms >= 0) {
          const row = metrics.record('ttfa', { mode, ttfa: ms });
          if (row.ttfa != null) log.info?.(`TTFA (${mode}): ${row.ttfa} ms`);
        }
      } else if (ev.event === 'error' && ev.kind === 'live') { // Live uzildi: qo'ng'iroq davom etadi (oddiy rejim), xato emas
        audit?.add('call', 'Live uzildi, oddiy rejim');
        if (session?.liveId) { live.close(session.liveId); session.liveId = null; }
        notify?.('ℹ️ Jonli (Live) rejim uzildi: suhbat oddiy rejimda davom etadi.');
      } else if (ev.event === 'error' && ev.kind === 'auth') { // agent akkaunti sessiyasi chiqib ketgan
        authError = { msg: String(ev.detail || '').slice(0, 300), at: Date.now() };
        audit?.add('call', 'agent akkaunti ulanmagan');
        if (!(lastErr.msg === authError.msg && Date.now() - lastErr.at < 6 * 3600000)) notify?.(`⚠️ ${authError.msg}`);
        activityEvent({ type: 'call', action: 'sidecar_auth_error', status: 'error', title: 'Telegram akkounti ulanmagan', detail: authError.msg, peer: '', direction: '' });
        lastErr = { msg: authError.msg, at: Date.now() };
      } else if (ev.event === 'error') {
        audit?.add('call', `sidecar xatosi: ${ev.detail || ''}`);
        const unanswered = ev.kind === 'unanswered' || /TimedOut|timeout|javob bermadi|BUSY|DECLINED|DISCARD/i.test(String(ev.detail || ''));
        const msg = unanswered ? '📞 Qo\'ng\'iroqqa javob berilmadi.' : `⚠️ Qo'ng'iroq xatosi: ${String(ev.detail || '').slice(0, 400)}`;
        if (!(lastErr.msg === msg && Date.now() - lastErr.at < 60000)) notify?.(msg); // bir xil xato 1 daqiqada bir marta
        lastErr = { msg, at: Date.now() };
        activityEvent({ type: 'call', action: 'call_error', status: 'error', title: 'Qo\'ng\'iroq xatosi', detail: msg, peer: '', direction: '' });
        if (pending && onEnd) { // agent so'ragan qo'ng'iroq ulanmadi: savol matn bilan yuboriladi
          const p = pending; pending = null;
          Promise.resolve(onEnd({ reason: p.reason, answers: [], turns: 0, failed: true })).catch(() => {});
        }
      }
      return send(200, '{"ok":true}', { 'content-type': 'application/json' });
    }

    // ---- Gemini Live (oqimli suhbat) ----
    const u = req.url.startsWith('/live/') ? new URL(req.url, 'http://x') : null;
    if (u) {
      const id = u.searchParams.get('id') || '';
      if (req.method === 'POST' && u.pathname === '/live/start') {
        if (!live.available()) return send(503, 'live mavjud emas');
        try {
          if (!session) session = { id: Date.now(), startedAt: Date.now(), history: [], turns: 0 };
          const reason = session.reason || '';
          const memText = memory ? memory.contextBlock(reason || 'qo\'ng\'iroq', 1500) : '';
          const kickoff = reason
            ? `Qo'ng'iroq ulandi. Qo'ng'iroqni SEN boshlading. Egasiga qisqa salom ber (bir jumla) va shu savolni o'z so'zlaring bilan ayt: ${reason}`
            : 'Qo\'ng\'iroq ulandi. Egasiga qisqa salom ber (bir jumla) va qanday yordam kerakligini so\'ra.';
          const r = await live.start({ instruction: brain.liveInstruction(reason, memText), kickoff, stream: u.searchParams.get('stream') === '1' });
          session.liveId = r.id;
          log.info?.(`Live qo'ng'iroq boshlandi: ${r.model}`);
          return send(200, JSON.stringify(r), { 'content-type': 'application/json' });
        } catch (e) {
          log.warn?.(`Live boshlanmadi, oddiy rejimga o'tiladi: ${e.message}`);
          return send(503, String(e.message).slice(0, 200));
        }
      }
      if (req.method === 'POST' && u.pathname === '/live/audio') {
        let pcm; try { pcm = await readBody(req); } catch { return send(413, 'katta'); }
        return send(live.audio(id, pcm) ? 204 : 410, '');
      }
      if (req.method === 'GET' && u.pathname === '/live/events') {
        const out = await live.events(id, Math.min(2000, Number(u.searchParams.get('wait')) || 900));
        return out === null ? send(410, '') : send(200, out, { 'content-type': 'application/octet-stream' });
      }
      if (req.method === 'POST' && u.pathname === '/live/stop') { live.close(id); return send(204, ''); }
      return send(404, 'yo\'q');
    }

    if (req.method === 'POST' && req.url === '/greet') { // qo'ng'iroq ulanganda bot birinchi salomlashadi
      try {
        const reason = session?.reason || '';
        const text = greetingText(reason);
        let pcm = reason ? null : greeting;
        if (!pcm) {
          pcm = await speechPcm(text);
          if (!reason) greeting = pcm;
        }
        if (session && !session.history.length) { // suhbat tarixi salomlashishdan boshlanadi: miya o'zi nima deganini biladi
          session.history.push({ role: 'user', text: '(qo\'ng\'iroq ulandi)', seed: true }, { role: 'model', text });
        }
        return send(200, pcm, { 'content-type': 'application/octet-stream', 'x-reply': enc(text), 'x-bye': '0' });
      } catch (e) { log.warn?.('salomlashish xatosi:', e.message); return send(500, 'xato'); }
    }

    if (req.method === 'POST' && req.url === '/turn/stream') {
      let wav; try { wav = await readBody(req); } catch { return send(413, 'too large'); }
      if (wav.length < 1000) return send(204, '');
      let started = false;
      const write = (type, payload) => {
        if (!started) { started = true; res.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/octet-stream', 'x-stream': '1' }); }
        if (!res.destroyed) res.write(frame(type, payload));
      };
      const job = chain.then(() => turnStream(wav, write));
      chain = job.catch(() => {});
      try {
        const r = await job;
        if (r.empty) return send(204, '');
        failStreak = 0;
        return res.end();
      } catch (e) {
        log.warn?.('qo\'ng\'iroq gapi xatosi:', e.message);
        if (started) return res.end(); // ovoz bir qismi ketib bo'lgan: uzr aytib bo'lmaydi, shunchaki tugatamiz
        failStreak++;
        const bye = failStreak >= 3;
        const text = bye ? 'Kechirasiz, hozir texnik nosozlik bor. Birozdan keyin o\'zim sizga qayta qo\'ng\'iroq qilaman. Xayr.' : 'Kechirasiz, sizni to\'liq eshita olmadim. Iltimos, qaytadan ayting.';
        try {
          if (!apologies.has(text)) apologies.set(text, await speechPcm(text));
          write(1, apologies.get(text));
          write(3, Buffer.from(JSON.stringify({ heard: '', said: text, bye, error: true })));
          return res.end();
        } catch { return started ? res.end() : send(500, 'xato'); }
      }
    }

    if (req.method === 'POST' && req.url === '/turn') {
      let wav; try { wav = await readBody(req); } catch { return send(413, 'too large'); }
      if (wav.length < 1000) return send(204, '');
      const job = chain.then(() => turn(wav));
      chain = job.catch(() => {});
      try {
        const r = await job;
        failStreak = 0;
        if (r.empty) return send(204, '');
        return send(200, r.pcm, { 'content-type': 'application/octet-stream', 'x-heard': enc(r.heard), 'x-reply': enc(r.text), 'x-bye': r.bye ? '1' : '0' });
      } catch (e) {
        log.warn?.('qo\'ng\'iroq gapi xatosi:', e.message);
        // Jim qolmaymiz va 500 bermaymiz: odamga tushunarli uzr aytiladi; 3 marta ketma-ket bo'lsa xayrlashib uziladi
        failStreak++;
        const bye = failStreak >= 3;
        const text = bye ? 'Kechirasiz, hozir texnik nosozlik bor. Birozdan keyin o\'zim sizga qayta qo\'ng\'iroq qilaman. Xayr.' : 'Kechirasiz, sizni to\'liq eshita olmadim. Iltimos, qaytadan ayting.';
        try {
          if (!apologies.has(text)) apologies.set(text, await speechPcm(text));
          return send(200, apologies.get(text), { 'content-type': 'application/octet-stream', 'x-heard': '', 'x-reply': enc(text), 'x-bye': bye ? '1' : '0', 'x-error': '1' });
        } catch { return send(500, 'xato'); }
      }
    }
    return send(404, 'yo\'q');
  }

  async function sidecar(pathname, body, timeoutMs = 20000) {
    const res = await fetch(`${cfg.CALL_SIDECAR_URL}${pathname}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-call-secret': cfg.CALL_SECRET }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(timeoutMs),
    });
    const t = await res.text();
    if (!res.ok) {
      let detail = t.slice(0, 160); let kind = '';
      try {
        const parsed = JSON.parse(t);
        if (parsed.error) detail = String(parsed.error).slice(0, 240);
        kind = String(parsed.kind || '').slice(0, 40);
      } catch { /* eski sidecar matnli xato qaytarishi mumkin */ }
      const error = new Error(`sidecar HTTP ${res.status}: ${detail}`);
      error.kind = kind; error.status = res.status;
      throw error;
    }
    return t;
  }

  /** Agent akkaunti NOMIDAN xabar yuboradi (egasining botdagi javobi). { ok, id } yoki xato. */
  async function sendAs({ peer, text = '', file = '', kind = '', replyTo = 0 }) {
    const res = await fetch(`${cfg.CALL_SIDECAR_URL}/send`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-call-secret': cfg.CALL_SECRET },
      body: JSON.stringify({ peer, text, file, kind, reply_to: replyTo || 0 }), signal: AbortSignal.timeout(180000),
    });
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    audit?.add('inbox', `agent akkaunti orqali javob yuborildi (${kind || 'matn'})`);
    activityEvent({ type: 'telegram', action: 'message_sent', status: 'success', title: 'Agent akkountidan xabar yuborildi', detail: String(text || kind || '').slice(0, 240), peer: String(peer), direction: 'out' });
    return data;
  }
  /** Agent akkaunti orqali yuborilgan xabarni tahrirlaydi. */
  async function editAs({ peer, id, text }) {
    const data = JSON.parse(await sidecar('/edit', { peer, id, text }) || '{}');
    if (!data.ok) throw new Error(data.error || 'tahrirlanmadi');
    activityEvent({ type: 'telegram', action: 'message_edited', status: 'success', title: 'Agent akkounti xabari tahrirlandi', detail: String(text || '').slice(0, 240), peer: String(peer), direction: 'out' });
    return data;
  }

  /** Agent hisobidagi so'nggi kiruvchi xabarlar (lokal arxiv). */
  async function inbox({ since = 0, limit = 50 } = {}) {
    const d = JSON.parse(await sidecar('/inbox', { since, limit }) || '{}');
    if (!d.ok) throw new Error(d.error || 'inbox xato');
    return d.messages || [];
  }
  /** Agent hisobidagi so'nggi suhbatlar (o'qilmaganlar soni bilan). */
  async function dialogs({ limit = 20 } = {}) {
    const d = JSON.parse(await sidecar('/dialogs', { limit }) || '{}');
    if (!d.ok) throw new Error(d.error || 'dialogs xato');
    return d.dialogs || [];
  }
  /** Bitta chatdagi so'nggi xabarlar (o'qilgan deb belgilamaydi). */
  async function readChat({ peer, limit = 20, query = '', beforeId = 0 } = {}) {
    const body = { peer, limit, query: String(query || '').slice(0, 100) };
    if (Number(beforeId) > 0) body.beforeId = Math.floor(Number(beforeId));
    const d = JSON.parse(await sidecar('/read', body) || '{}');
    if (!d.ok) throw new Error(d.error || 'read xato');
    return d.messages || [];
  }

  /** Explicit lokal media so'rovi: raw archive path rendererga berilmaydi. */
  async function media({ peer, msgId, thumb = false } = {}) {
    const body = { peer, msgId };
    if (thumb === true) body.thumb = true;
    const d = JSON.parse(await sidecar('/media', body, thumb === true ? 30000 : 120000) || '{}');
    if (!d.ok) {
      const error = new Error(d.error || 'media yuklanmadi');
      error.kind = d.kind || 'media';
      throw error;
    }
    return d;
  }

  /** Suhbat profil rasmi (kichik). Eski sidecarda /avatar yo'q: xato qaytadi, renderer bosh harfni ko'rsatadi. */
  async function avatar({ peer } = {}) {
    const d = JSON.parse(await sidecar('/avatar', { peer }, 20000) || '{}');
    if (!d.ok) throw new Error(d.error || 'avatar yuklanmadi');
    return { dataUrl: /^data:image\/jpeg;base64,/.test(String(d.dataUrl || '')) ? d.dataUrl : '' };
  }

  /** Ruxsat etilgan Telegram Live amali: sidecar allowlist va maxfiylik check'larini bajaradi. */
  async function liveAction(body = {}) {
    const data = JSON.parse(await sidecar('/live', body, 180000) || '{}');
    if (!data.ok) {
      const error = new Error(data.error || 'Telegram Live amali bajarilmadi');
      error.kind = data.kind || 'live';
      throw error;
    }
    activityEvent({
      type: 'telegram', action: `live_${String(body.action || 'action').slice(0, 40)}`, status: 'success',
      title: 'Telegram Live amali bajarildi', detail: String(body.action || '').slice(0, 40),
      peer: String(body.peer || ''), direction: 'out',
    });
    return data;
  }

  /** Egasiga qo'ng'iroq qiladi (sidecar akkaunti orqali). */
  async function place(userId, { reason = '' } = {}) {
    activityEvent({ type: 'call', action: 'call_requested', status: 'pending', title: 'Qo\'ng\'iroq so\'raldi', detail: reason.slice(0, 240), peer: String(userId), direction: 'out' });
    audit?.add('call', reason ? `agent qo'ng'iroq qilmoqda: ${reason.slice(0, 120)}` : 'qo\'ng\'iroq so\'raldi');
    pending = reason ? { reason: String(reason).slice(0, 500), at: Date.now() } : null;
    try { return await sidecar('/call', { user_id: userId }); } catch (e) { pending = null; throw e; }
  }
  async function hangup() { return sidecar('/hangup', {}); }
  /** Sidecar ishlayaptimi? { ok, reason } */
  let authError = null;
  let lastPingOk = null;
  const lastAuthError = () => (authError && Date.now() - authError.at < 24 * 3600000 ? authError.msg : '');
  const pingState = (ok, reason = '') => {
    if (lastPingOk === ok) return;
    lastPingOk = ok;
    activityEvent({ type: 'system', action: ok ? 'sidecar_online' : 'sidecar_offline', status: ok ? 'success' : 'warning', title: ok ? 'Telegram sidecar faol' : 'Telegram sidecar uzildi', detail: reason, peer: '', direction: '' });
  };

  /** { ok } — ok faqat sidecar tinglayotgan VA Telegram bilan ulangan bo'lsa. listening: jarayon tirikmi. */
  async function ping() {
    try {
      const res = await fetch(`${cfg.CALL_SIDECAR_URL}/health`, { headers: { 'x-call-secret': cfg.CALL_SECRET }, signal: AbortSignal.timeout(4000) });
      if (res.status === 401) {
        const reason = 'qo\'ng\'iroq xizmati kaliti (CALL_SECRET) mos emas: botni qayta ishga tushiring';
        pingState(false, reason);
        return { ok: false, listening: true, reason };
      }
      if (!res.ok) {
        const reason = `sidecar HTTP ${res.status}`;
        pingState(false, reason);
        return { ok: false, listening: true, reason };
      }
      const j = await res.json().catch(() => ({}));
      if (j.ok === false) {
        const reason = 'agent akkaunti Telegram bilan qayta ulanmoqda (internet uzilgan bo\'lishi mumkin)';
        pingState(false, reason);
        return { ok: false, listening: true, reason };
      }
      authError = null;
      if (j.name) account = { name: String(j.name).slice(0, 64), username: String(j.username || '').slice(0, 64) };
      pingState(true);
      return { ok: true, inCall: !!j.in_call };
    } catch (e) {
      const reason = `qo'ng'iroq xizmati ishlamayapti (${e.cause?.code || e.message})`;
      pingState(false, reason);
      return { ok: false, listening: false, reason };
    }
  }

  /** Matnli account operatsiyalari uchun STT/TTS/miya talab qilmagan alohida tekshiruv. */
  async function accountReady() {
    const p = await ping();
    return p.ok ? { ok: true } : { ok: false, reason: lastAuthError() || p.reason || 'agent akkaunti xizmati ishlamayapti' };
  }

  function start() {
    return new Promise((resolve, reject) => {
      server = http.createServer((req, res) => { handle(req, res).catch((e) => { log.warn?.('call ko\'prik xatosi:', e.message); try { res.writeHead(500); res.end('xato'); } catch { /* yopilgan */ } }); });
      server.on('error', reject);
      server.listen(cfg.CALL_PORT, '127.0.0.1', () => resolve(server.address().port));
    });
  }
  function stop() { live.closeAll(); if (session?.timer) clearTimeout(session.timer); return new Promise((r) => { if (server) server.close(() => r()); else r(); }); }

  return { start, stop, status, place, hangup, ping, accountReady, sendAs, editAs, inbox, dialogs, readChat, media, avatar, liveAction, metrics, lastAuthError, accountInfo: () => account, active: () => !!session || (!!pending && Date.now() - pending.at < 3 * 60000), greetingText };
}

module.exports = { createCall };
