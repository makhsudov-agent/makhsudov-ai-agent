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
const desktopConfirm = require('./desktop-confirm');

const MAX_BODY = 8 * 1024 * 1024;

function createCall({ cfg, log = console, stt, tts, brain, audit, onTask, onEnd, notify, onMessage = null, memory = null, metrics = null, onTool = null, onActivity = null, accountRegistry = null, accountProcesses = null }) {
  metrics = metrics || createMetrics({ file: cfg.DATA_DIR ? path.join(cfg.DATA_DIR, 'call-metrics.jsonl') : '', log });
  let server = null;
  let session = null;
  let pending = null;            // agent boshlagan qo'ng'iroq: { reason, at } (sidecar "started" deguncha)
  let lastErr = { msg: '', at: 0 }; // takroriy xato xabarlarini birlashtirish
  let failStreak = 0;               // ketma-ket nosoz gaplar soni
  const apologies = new Map();      // uzr gaplari ovozi (keshda)
  let chain = Promise.resolve(); // gaplar ketma-ket qayta ishlanadi
  let greeting = null;           // standart salomlashish ovozi (bir marta yaratiladi)
  let account = null;            // primary agent akkauntining ko'rinadigan nomi (sidecar /health dan)
  const accountProfiles = new Map();

  const isOwner = (id) => Number(id) > 0 && Number(id) === Number(cfg.OWNER_ID);
  /**
   * Yangi suhbat holati. Kim bilan gaplashilayotgani aniq bo'lmasa ham «mehmon» hisoblanadi: egasining xotirasi,
   * vositalari va topshiriq berish huquqi faqat Telegram ID si OWNER_ID ga teng odamga ochiladi.
   */
  function openSession(ctx = {}, reason = '') {
    const callerId = Number(ctx.user_id) || 0;
    const guest = isOwner(callerId) && ctx.guest !== true ? null : {
      name: String(ctx.name || '').replace(/\s+/g, ' ').trim().slice(0, 80), purpose: String(ctx.purpose || '').slice(0, 600), incoming: !!ctx.incoming, handover: !!ctx.handover,
    };
    if (session?.timer) clearTimeout(session.timer);
    session = { id: Date.now(), startedAt: Date.now(), history: [], turns: 0, reason: guest ? '' : (reason || String(ctx.purpose || '').slice(0, 500)), callerId, incoming: !!ctx.incoming, guest };
    session.timer = setTimeout(() => { hangup().catch(() => {}); }, (Number(cfg.CALL_MAX_MIN) || 10) * 60000);
    session.timer.unref?.();
    return session;
  }
  const readCtx = async (req) => { try { const v = JSON.parse((await readBody(req)).toString() || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };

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

  /** Oddiy (Live'siz) rejimda mehmonga birinchi gap: agent o'zini ochiq tanishtiradi. */
  function guestGreeting({ purpose = '', handover = false }) {
    const boss = brain.ownerWord?.() || 'egam';
    const me = `Assalomu alaykum! Men ${boss}ning sun'iy intellekt yordamchisiman.`;
    if (purpose) return `${me} ${handover ? 'Suhbatni men davom ettiraman.' : `${boss} topshirig'i bilan qo'ng'iroq qilyapman.`} Hozir gaplasha olasizmi?`;
    return `${me} ${handover ? 'Suhbatni men davom ettiraman.' : ''} Sizga qanday yordam bera olaman?`.replace(/\s+/g, ' ');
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
  async function ponder({ heard, tStt, t0 }, caller = 0) {
    if (!session) openSession({ user_id: caller });
    const sess = session; // gap davomida qo'ng'iroq tugab session null bo'lib qolishi mumkin: mahalliy havola
    sess.turns++;
    sess.history.push({ role: 'user', text: heard });
    if (sess.history.length > 20) sess.history.splice(0, sess.history.length - 20);
    const r = await brain.reply(sess.history, sess.guest ? { guest: sess.guest } : { memory: memory ? memory.contextBlock(heard, 1800) : '', reason: sess.reason });
    if (sess.guest) r.tasks = [];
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
  async function turn(wav, caller = 0) {
    const h = await hear(wav);
    if (h.empty) return h;
    const p = await ponder(h, caller);
    const pcm = await speechPcm(p.speech);
    const total = Date.now() - h.t0;
    logTurn(h, p, { total, ttsMs: total - h.tStt - p.tBrain, seconds: pcm.length / 96000 });
    return { pcm, heard: h.heard, text: p.speech, bye: p.bye };
  }

  /** Oqimli rejim: tayyor bo'lgan ovoz bo'laklari darhol write(1, pcm) bilan yuboriladi; oxirida write(3, JSON). */
  async function turnStream(wav, write, caller = 0) {
    const h = await hear(wav);
    if (h.empty) return h;
    const p = await ponder(h, caller);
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
      const rawAccount = String(ev.account || 'primary');
      const eventAccountId = rawAccount === 'agent' || rawAccount === 'primary' ? 'primary' : rawAccount;
      if (eventAccountId !== 'primary') {
        let target;
        try { target = accountRegistry?.resolve({ accountId: eventAccountId }); }
        catch { return send(403, 'unknown account'); }
        // Additional sidecar faqat inbox event'larini yuboradi. Call/session
        // event'lari primary bridge'ga ta’sir qilmasligi uchun fail-closed.
        if (!target || target.primary || !['message', 'edited', 'deleted'].includes(ev.event)) return send(200, '{"ok":true}');
        const who = `${String(ev.from_name || 'Noma\'lum').slice(0, 80)}${ev.username ? ` (@${String(ev.username).slice(0, 40)})` : ''}, ID ${Number(ev.from_id) || '?'}`;
        const msg = {
          source: 'agent', accountId: eventAccountId, event: ev.event, who,
          fromId: Number(ev.from_id) || 0, kind: String(ev.kind || 'matn'),
          text: String(ev.text || '').trim(), oldText: String(ev.old_text || '').trim(), file: String(ev.file || ''),
          ttl: Number(ev.ttl) || 0, sentAt: Number(ev.sent_at) || 0, chat: String(ev.chat || ''), edits: Number(ev.edits) || 0,
          mediaChanged: !!ev.media_changed, chatId: Number(ev.chat_id) || Number(ev.from_id) || 0, msgId: Number(ev.msg_id) || 0,
          private: ev.private === undefined ? true : !!ev.private, backfill: !!ev.backfill,
        };
        if (onMessage) await onMessage(msg);
        else notify?.(`📨 ${target.name || eventAccountId} account’idan yangi ${ev.event}`);
        activityEvent({ type: 'telegram', action: ev.event === 'edited' ? 'message_edited' : ev.event === 'deleted' ? 'message_deleted' : 'message_received', status: 'info', title: 'Additional Telegram account xabari', detail: String(msg.text || msg.oldText || '').slice(0, 240), peer: String(msg.chatId || msg.fromId || ''), direction: 'in', accountId: eventAccountId });
        return send(200, '{"ok":true}', { 'content-type': 'application/json' });
      }
      const evName = String(ev.name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || (Number(ev.user_id) ? `ID ${Number(ev.user_id)}` : 'Noma\'lum');
      const evPeer = Number(ev.user_id) ? String(Number(ev.user_id)) : '';
      if (ev.mode === 'human' && (ev.event === 'started' || ev.event === 'ended')) {
        // Egasi ilovada O'ZI gaplashmoqda: AI sessiyasi ochilmaydi va yopilmaydi, faqat jurnalga yoziladi
        const began = ev.event === 'started';
        if (!ev.handover) {
          const mins = Math.max(1, Math.round((Number(ev.seconds) || 0) / 60));
          audit?.add('call', began ? `egasi suhbatlashmoqda: ${evName}` : `suhbat tugadi: ${evName} (${mins} daq)`);
          activityEvent({ type: 'call', action: began ? 'call_started' : 'call_ended', status: began ? 'success' : 'info', title: began ? (ev.video ? 'Video qo\'ng\'iroq ulandi' : 'Qo\'ng\'iroq ulandi') : 'Qo\'ng\'iroq tugadi', detail: began ? evName : `${evName} · ${mins} daqiqa`, peer: evPeer, direction: ev.incoming ? 'in' : 'out' });
        }
      } else if (ev.event === 'ringing') { // kimdir agent hisobiga qo'ng'iroq qilmoqda: ilovada javob berish mumkin
        const what = ev.video ? 'Video qo\'ng\'iroq' : 'Qo\'ng\'iroq';
        audit?.add('call', `kiruvchi ${what.toLowerCase()}: ${evName}`);
        notify?.(`📞 ${what}: ${evName}.\nJavob berish: ilovadagi «Agent hisobi» bo'limi.${ev.kind === 'auto' && Number(ev.auto_in) > 0 ? ` ${Number(ev.auto_in)} soniyada olmasangiz, agent javob beradi.` : ''}`);
        activityEvent({ type: 'call', action: 'call_ringing', status: 'pending', title: `Kiruvchi ${what.toLowerCase()}`, detail: evName, peer: evPeer, direction: 'in' });
      } else if (ev.event === 'missed') {
        audit?.add('call', `javobsiz qo'ng'iroq: ${evName}`);
        notify?.(`📵 Javobsiz qo'ng'iroq: ${evName}`);
        activityEvent({ type: 'call', action: 'call_missed', status: 'warning', title: 'Javobsiz qo\'ng\'iroq', detail: evName, peer: evPeer, direction: 'in' });
      } else if (ev.event === 'error' && ev.mode === 'human') { // natija ilovada ko'rinib turibdi: Telegramga yozilmaydi
        audit?.add('call', `qo'ng'iroq ulanmadi: ${evName} (${String(ev.detail || '').slice(0, 160)})`);
        activityEvent({ type: 'call', action: 'call_error', status: 'warning', title: 'Qo\'ng\'iroq ulanmadi', detail: `${evName} · ${String(ev.detail || '').slice(0, 200)}`, peer: evPeer, direction: ev.incoming ? 'in' : 'out' });
      } else if (ev.event === 'started') {
        const callerId = Number(ev.user_id) || 0;
        const asked = pending && isOwner(callerId) && Date.now() - pending.at < 3 * 60000 ? pending.reason : ''; // agent savoli faqat egasiga beriladi
        pending = null;
        const incoming = !!ev.incoming;
        const { reason, guest } = openSession(ev, asked);
        const direction = incoming ? 'kiruvchi' : 'chiquvchi';
        const who = callerId ? ` (ID ${callerId})` : '';
        audit?.add('call', `${direction} qo'ng'iroq boshlandi${who}${reason ? ` (agent so'radi: ${reason.slice(0, 100)})` : ''}`);
        notify?.(guest ? `📞 Agent ${evName} bilan gaplashmoqda (${incoming ? 'kiruvchi' : 'chiquvchi'}).` : reason ? '📞 Qo\'ng\'iroq ulandi. Men savolimni aytaman.' : `📞 Qo\'ng\'iroq ulandi${who} (${incoming ? 'kiruvchi' : 'chiquvchi'}). Gapiring, men tinglayapman.`);
        activityEvent({ type: 'call', action: incoming ? 'call_incoming' : 'call_started', status: 'success', title: incoming ? 'Kiruvchi qo\'ng\'iroq ulandi' : 'Qo\'ng\'iroq ulandi', detail: reason || (callerId ? `Telegram ID: ${callerId}` : ''), peer: callerId ? String(callerId) : '', direction: incoming ? 'in' : 'out' });
      } else if (ev.event === 'ended') {
        const mins = session ? Math.max(1, Math.round((Date.now() - session.startedAt) / 60000)) : 0;
        const turns = session ? session.turns : 0;
        if (session?.timer) clearTimeout(session.timer);
        const ended = session;
        if (ended?.liveId) live.close(ended.liveId);
        if (ended && !ended.guest && ended.turns > 0 && memory) {
          const lines = ended.history.filter((m) => m.role === 'user' && !m.seed).slice(0, 10).map((m) => `- ${String(m.text).slice(0, 120)}`);
          memory.callNote(`${ended.reason ? `Agent so'radi: ${ended.reason}\n` : ''}Egasi nima haqida gaplashdi:\n${lines.join('\n')}`, { minutes: mins, turns });
        }
        const endedCaller = ended?.callerId || Number(ev.user_id) || 0;
        session = null;
        audit?.add('call', `qo'ng'iroq tugadi (${mins} daq, ${turns} gap${endedCaller ? `, ID ${endedCaller}` : ''})`);
        const guestSaid = ended?.guest ? ended.history.filter((m) => !m.seed).slice(-12).map((m) => `${m.role === 'user' ? evName : 'Agent'}: ${String(m.text).slice(0, 220)}`) : [];
        if (guestSaid.length) notify?.(`📞 Agent va ${evName} suhbati${ev.handover ? 'ni siz davom ettiryapsiz' : ' tugadi'} (${mins} daqiqa).\n\n${guestSaid.join('\n')}`.slice(0, 3500));
        else if (!ev.handover) notify?.(`📞 Qo'ng'iroq tugadi (${mins} daqiqa, ${turns} ta gap).`);
        activityEvent({ type: 'call', action: 'call_ended', status: 'info', title: 'Qo\'ng\'iroq tugadi', detail: `${mins} daqiqa · ${turns} ta gap`, peer: endedCaller ? String(endedCaller) : '', direction: ended?.incoming ? 'in' : 'out' });
        if (ended?.reason && !ended.guest && onEnd) { // agent so'ragan bo'lsa, egasining javoblari ishni davom ettirish uchun qaytariladi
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
        const authMessage = String(ev.detail || '').slice(0, 300);
        authErrors.set('primary', { msg: authMessage, at: Date.now() });
        audit?.add('call', 'agent akkaunti ulanmagan');
        if (!(lastErr.msg === authMessage && Date.now() - lastErr.at < 6 * 3600000)) notify?.(`⚠️ ${authMessage}`);
        activityEvent({ type: 'call', action: 'sidecar_auth_error', status: 'error', title: 'Telegram akkounti ulanmagan', detail: authMessage, peer: '', direction: '' });
        lastErr = { msg: authMessage, at: Date.now() };
      } else if (ev.event === 'error') {
        audit?.add('call', `sidecar xatosi: ${ev.detail || ''}`);
        const cancelled = ev.outcome === 'cancelled';
        const unanswered = ev.kind === 'unanswered' || /TimedOut|timeout|javob bermadi|BUSY|DECLINED|DISCARD/i.test(String(ev.detail || ''));
        const msg = cancelled ? '📞 Qo\'ng\'iroq bekor qilindi.' : unanswered ? '📞 Qo\'ng\'iroqqa javob berilmadi.' : `⚠️ Qo'ng'iroq xatosi: ${String(ev.detail || '').slice(0, 400)}`;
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
          const ctx = await readCtx(req);
          if (!session) openSession(ctx);
          const sess = session;
          const { guest } = sess;
          const reason = sess.reason || '';
          const memText = !guest && memory ? memory.contextBlock(reason || 'qo\'ng\'iroq', 1500) : '';
          const kickoff = guest
            ? (guest.handover ? 'Suhbat senga topshirildi. Salomlashib, o\'zingni qisqa tanishtir va vazifangni davom ettir.' : `Qo'ng'iroq ulandi. Qisqa salom ber, o'zingni tanishtir va ${guest.purpose ? 'vazifangni bir jumlada ayt' : 'qanday yordam kerakligini so\'ra'}.`)
            : reason
            ? `Qo'ng'iroq ulandi. Qo'ng'iroqni SEN boshlading. Egasiga qisqa salom ber (bir jumla) va shu savolni o'z so'zlaring bilan ayt: ${reason}`
            : 'Qo\'ng\'iroq ulandi. Egasiga qisqa salom ber (bir jumla) va qanday yordam kerakligini so\'ra.';
          const r = await live.start({ instruction: guest ? brain.guestInstruction(guest) : brain.liveInstruction(reason, memText), guest: !!guest, kickoff, stream: u.searchParams.get('stream') === '1' });
          if (session !== sess) { live.close(r.id); return send(410, 'qo\'ng\'iroq tugagan'); } // ulanish cho'zilguncha qo'ng'iroq tugagan
          sess.liveId = r.id;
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
        const ctx = await readCtx(req);
        if (!session) openSession(ctx);
        const reason = session.reason || '';
        const text = session.guest ? guestGreeting(session.guest) : greetingText(reason);
        let pcm = reason || session.guest ? null : greeting;
        if (!pcm) {
          pcm = await speechPcm(text);
          if (!reason && !session?.guest) greeting = pcm;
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
      const job = chain.then(() => turnStream(wav, write, req.headers['x-call-user']));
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
      const job = chain.then(() => turn(wav, req.headers['x-call-user']));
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

  function accountBody(body, accountId) {
    const id = String(accountId || '');
    // Eski primary sidecar kontrakti o'zgarmasin: accountId faqat additional
    // account uchun yuboriladi. Noma'lum/id formatidagi qiymatlarni olib
    // tashlash kerak emas: registry ularni fail-closed rad etadi.
    const clean = { ...body };
    delete clean.accountId;
    return id && id !== 'primary' ? { ...clean, accountId: id } : clean;
  }

  function sidecarTarget(body = {}) {
    if (!accountRegistry) return { id: 'primary', sidecarUrl: cfg.CALL_SIDECAR_URL, secret: cfg.CALL_SECRET, primary: true };
    const account = accountRegistry.resolve(body);
    if (account.enabled === false) {
      const error = new Error(`Telegram account o'chirilgan: ${account.id}`);
      error.code = 'account_disabled';
      throw error;
    }
    return account;
  }

  async function sidecar(pathname, body, timeoutMs = 20000) {
    const target = sidecarTarget(body || {});
    const callOnly = new Set(['/call', '/hangup', '/desk']);
    if (!target.primary && callOnly.has(pathname)) {
      const error = new Error('Multi-account qo\'ng\'iroqlari hozircha primary account’da qo\'llab-quvvatlanadi');
      error.code = 'account_call_unsupported';
      throw error;
    }
    if (!target.primary && accountProcesses) {
      const ready = await accountProcesses.ensure(target);
      if (!ready?.ok) {
        const error = new Error(ready?.reason || `account ${target.id} sidecar tayyor emas`);
        error.code = 'account_offline';
        throw error;
      }
    }
    const rawJson = JSON.stringify(body || {});
    const headers = { 'content-type': 'application/json', 'x-call-secret': target.secret };
    if (desktopConfirm.requiresSidecarConfirmation(pathname, body || {})) {
      headers['x-sidecar-confirm'] = desktopConfirm.createSidecarProof(pathname, body || {}, target.id, target.secret, rawJson);
    }
    const res = await fetch(`${target.sidecarUrl}${pathname}`, {
      method: 'POST', headers, body: rawJson, signal: AbortSignal.timeout(timeoutMs),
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
  async function sendAs({ peer, text = '', file = '', kind = '', replyTo = 0, accountId = '' }) {
    // sidecar() helper HTTP status va kind metadata'sini ham saqlaydi.
    // sendAs'ni alohida fetch bilan qilish outbox retry'ini buzardi:
    // "disconnected" xatosi statusisiz qolib, transient error deb tan olinmasdi.
    const data = JSON.parse(await sidecar('/send', accountBody({ peer, text, file, kind, reply_to: replyTo || 0 }, accountId), 180000) || '{}');
    if (!data.ok) {
      const error = new Error(data.error || 'sidecar.send xatosi');
      error.kind = String(data.kind || '').slice(0, 40);
      throw error;
    }
    audit?.add('inbox', `agent akkaunti orqali javob yuborildi (${kind || 'matn'})`);
    activityEvent({ type: 'telegram', action: 'message_sent', status: 'success', title: 'Agent akkountidan xabar yuborildi', detail: String(text || kind || '').slice(0, 240), peer: String(peer), direction: 'out' });
    return data;
  }
  /** Agent akkaunti orqali yuborilgan xabarni tahrirlaydi. */
  async function editAs({ peer, id, text, accountId = '' }) {
    const data = JSON.parse(await sidecar('/edit', accountBody({ peer, id, text }, accountId)) || '{}');
    if (!data.ok) throw new Error(data.error || 'tahrirlanmadi');
    activityEvent({ type: 'telegram', action: 'message_edited', status: 'success', title: 'Agent akkounti xabari tahrirlandi', detail: String(text || '').slice(0, 240), peer: String(peer), direction: 'out' });
    return data;
  }

  /** Agent hisobidagi so'nggi kiruvchi xabarlar (lokal arxiv). */
  async function inbox({ since = 0, limit = 50, accountId = '' } = {}) {
    const d = JSON.parse(await sidecar('/inbox', accountBody({ since, limit }, accountId)) || '{}');
    if (!d.ok) throw new Error(d.error || 'inbox xato');
    return d.messages || [];
  }
  /** Agent hisobidagi so'nggi suhbatlar (o'qilmaganlar soni bilan). */
  async function dialogs({ limit = 20, accountId = '' } = {}) {
    const d = JSON.parse(await sidecar('/dialogs', accountBody({ limit }, accountId)) || '{}');
    if (!d.ok) throw new Error(d.error || 'dialogs xato');
    return d.dialogs || [];
  }
  /** Bitta chatdagi so'nggi xabarlar (o'qilgan deb belgilamaydi). */
  async function readChat({ peer, limit = 20, query = '', beforeId = 0, accountId = '' } = {}) {
    const body = accountBody({ peer, limit, query: String(query || '').slice(0, 100) }, accountId);
    if (Number(beforeId) > 0) body.beforeId = Math.floor(Number(beforeId));
    const d = JSON.parse(await sidecar('/read', body) || '{}');
    if (!d.ok) throw new Error(d.error || 'read xato');
    return d.messages || [];
  }

  /** Explicit lokal media so'rovi: raw archive path rendererga berilmaydi. */
  async function media({ peer, msgId, thumb = false, accountId = '' } = {}) {
    const body = accountBody({ peer, msgId }, accountId);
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
  async function avatar({ peer, accountId = '' } = {}) {
    const d = JSON.parse(await sidecar('/avatar', accountBody({ peer }, accountId), 20000) || '{}');
    if (!d.ok) throw new Error(d.error || 'avatar yuklanmadi');
    return { dataUrl: /^data:image\/jpeg;base64,/.test(String(d.dataUrl || '')) ? d.dataUrl : '' };
  }

  /** Ruxsat etilgan Telegram Live amali: sidecar allowlist va maxfiylik check'larini bajaradi. */
  async function liveAction(body = {}) {
    const data = JSON.parse(await sidecar('/live', accountBody(body, body?.accountId), 180000) || '{}');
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

  /** Sidecar JSON so'rovi; xato matni foydalanuvchiga ko'rsatishga tayyor («sidecar HTTP 409:» old qo'shimchasisiz). */
  async function ask(pathname, body, timeoutMs) {
    try { return JSON.parse(await sidecar(pathname, body, timeoutMs) || '{}'); }
    catch (e) {
      const error = new Error(e.status === 404 && !e.kind ? 'Qo\'ng\'iroq xizmati eski versiyada: ilovani qayta ishga tushiring.'
        : /fetch failed|ECONNREFUSED/i.test(e.message) ? 'Qo\'ng\'iroq xizmati ishlamayapti.' : /aborted|timeout/i.test(e.message) && !e.status ? 'Qo\'ng\'iroq xizmati javob bermadi.'
          : String(e.message).replace(/^sidecar HTTP \d+: /, ''));
      error.kind = e.kind || (e.status ? '' : 'offline'); error.status = e.status || 0;
      throw error;
    }
  }
  /** Qo'ng'iroq pulti (bot/call/desk.py): holat, qo'ng'iroq, video, qurilmalar, tarix. */
  const desk = (body) => ask('/desk', accountBody(body, body?.accountId), ['start', 'answer', 'switch', 'video', 'history'].includes(body?.action) ? 45000 : 15000);
  /** Hisob asboblari (bot/call/account_tools.py): profil, fayllar, arxiv, reja, sozlamalar, eksport. */
  const tools = (body) => ask('/tools', accountBody(body, body?.accountId), body?.action === 'export' ? 180000 : 45000);

  /** Egasiga qo'ng'iroq qiladi (sidecar akkaunti orqali). */
  async function place(userId, { reason = '', accountId = '' } = {}) {
    activityEvent({ type: 'call', action: 'call_requested', status: 'pending', title: 'Qo\'ng\'iroq so\'raldi', detail: reason.slice(0, 240), peer: String(userId), direction: 'out' });
    audit?.add('call', reason ? `agent qo'ng'iroq qilmoqda: ${reason.slice(0, 120)}` : 'qo\'ng\'iroq so\'raldi');
    pending = reason ? { reason: String(reason).slice(0, 500), at: Date.now() } : null;
    try { return await sidecar('/call', accountBody({ user_id: userId, purpose: reason }, accountId)); } catch (e) { pending = null; throw e; }
  }
  async function hangup({ accountId = '' } = {}) { return sidecar('/hangup', accountBody({}, accountId)); }
  /** Sidecar ishlayaptimi? { ok, reason } */
  const authErrors = new Map();
  let lastPingOk = null;
  const lastAuthError = (accountId = 'primary') => {
    const item = authErrors.get(String(accountId || 'primary'));
    return item && Date.now() - item.at < 24 * 3600000 ? item.msg : '';
  };
  const pingState = (ok, reason = '') => {
    if (lastPingOk === ok) return;
    lastPingOk = ok;
    activityEvent({ type: 'system', action: ok ? 'sidecar_online' : 'sidecar_offline', status: ok ? 'success' : 'warning', title: ok ? 'Telegram sidecar faol' : 'Telegram sidecar uzildi', detail: reason, peer: '', direction: '' });
  };

  /** { ok } — ok faqat sidecar tinglayotgan VA Telegram bilan ulangan bo'lsa. listening: jarayon tirikmi. */
  async function ping(accountId = '') {
    let target;
    try { target = sidecarTarget({ accountId }); }
    catch (e) { return { ok: false, listening: false, reason: e.message, code: e.code }; }
    try {
      if (!target.primary && accountProcesses) {
        const ready = await accountProcesses.ensure(target);
        if (!ready?.ok) return { ok: false, listening: false, reason: ready?.reason || 'account sidecar tayyor emas', account: ready?.account };
      }
      const res = await fetch(`${target.sidecarUrl}/health`, { headers: { 'x-call-secret': target.secret }, signal: AbortSignal.timeout(4000) });
      if (res.status === 401) {
        const reason = 'sidecar kaliti mos emas: botni qayta ishga tushiring';
        authErrors.set(target.id, { msg: reason, at: Date.now() });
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
        const reason = j.reason || 'agent akkaunti Telegram bilan qayta ulanmoqda';
        authErrors.set(target.id, { msg: reason, at: Date.now() });
        pingState(false, reason);
        return { ok: false, listening: true, reason, account: j.account };
      }
      authErrors.delete(target.id);
      const profile = { name: String(j.name || j.account?.name || '').slice(0, 64), username: String(j.username || j.account?.username || '').slice(0, 64) };
      accountProfiles.set(target.id, profile);
      if (target.primary && j.name) account = profile;
      pingState(true);
      return { ok: true, inCall: !!j.in_call, account: j.account || profile, accountId: target.id };
    } catch (e) {
      const reason = `qo'ng'iroq xizmati ishlamayapti (${e.cause?.code || e.message})`;
      pingState(false, reason);
      return { ok: false, listening: false, reason };
    }
  }

  /** Matnli account operatsiyalari uchun STT/TTS/miya talab qilmagan alohida tekshiruv. */
  async function accountReady(accountId = '') {
    const p = await ping(accountId);
    return p.ok ? { ok: true, account: p.account, accountId: p.accountId } : { ok: false, reason: lastAuthError(accountId) || p.reason || 'agent akkaunti xizmati ishlamayapti' };
  }

  function start() {
    return new Promise((resolve, reject) => {
      server = http.createServer((req, res) => { handle(req, res).catch((e) => { log.warn?.('call ko\'prik xatosi:', e.message); try { res.writeHead(500); res.end('xato'); } catch { /* yopilgan */ } }); });
      server.on('error', reject);
      server.listen(cfg.CALL_PORT, '127.0.0.1', () => resolve(server.address().port));
    });
  }
  function stop() { live.closeAll(); accountProcesses?.stopAll?.(); if (session?.timer) clearTimeout(session.timer); return new Promise((r) => { if (server) server.close(() => r()); else r(); }); }

  return { start, stop, status, place, hangup, ping, accountReady, sendAs, editAs, inbox, dialogs, readChat, media, avatar, liveAction, desk, tools, metrics, lastAuthError, accountInfo: (accountId = 'primary') => accountId === 'primary' ? account : accountProfiles.get(accountId) || null, active: () => !!session || (!!pending && Date.now() - pending.at < 3 * 60000), greetingText };
}

module.exports = { createCall };
