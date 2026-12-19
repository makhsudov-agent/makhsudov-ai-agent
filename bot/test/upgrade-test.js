'use strict';
/**
 * 1-bosqich (tezlik va uzluksizlik) sinovlari: PCM tekislash, metrika, STT circuit breaker, miya hedging va taymautlari,
 * Live session resumption (soxta WebSocket bilan), SOZLASH-OVOZ wizard. Tashqi tarmoq/kalit kerak emas.
 * run-test.js dan chaqiriladi: run(check).
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { startMockStt } = require('./mock-stt');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 3000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('Kutilgan narsa kelmadi: ' + what);
    await sleep(15);
  }
}

function tone(samples, amp, freq = 300, rate = 24000) {
  const b = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) b.writeInt16LE(Math.round(amp * Math.sin((2 * Math.PI * freq * i) / rate)), i * 2);
  return b;
}
const maxAbs = (b) => { let m = 0; for (let i = 0; i + 1 < b.length; i += 2) m = Math.max(m, Math.abs(b.readInt16LE(i))); return m; };

// ---- soxta OpenAI-mos chat serveri (hedging sinovi uchun) ----
function startChatServer({ delay = 0, status = 200, text = 'ok' } = {}) {
  const st = { hits: 0, aborted: 0 };
  const server = http.createServer((req, res) => {
    st.hits++;
    res.on('close', () => { if (!res.writableFinished) st.aborted++; });
    req.resume();
    setTimeout(() => {
      if (res.destroyed) return;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(status === 200 ? { choices: [{ message: { content: text } }] } : { error: { message: 'down' } }));
    }, delay);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ st, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections?.(); server.close(); } })));
}

// ---- soxta WebSocket (Gemini Live) ----
class FakeWS {
  constructor(url) {
    this.url = url; this.readyState = 0; this.sent = []; this.closedWith = null; this.bufferedAmount = 0;
    FakeWS.instances.push(this);
    setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 0);
  }
  send(d) { this.sent.push(JSON.parse(d)); }
  close(code = 1000) { this.closedWith = code; this.readyState = 3; setTimeout(() => this.onclose?.({ code, reason: '' }), 0); }
  serverSend(obj) { this.onmessage?.({ data: JSON.stringify(obj) }); }
  serverClose(code, reason = '') { this.readyState = 3; this.onclose?.({ code, reason }); }
}
FakeWS.instances = [];

function parseFrames(buf) {
  const out = [];
  for (let o = 0; o + 5 <= buf.length;) {
    const n = buf.readUInt32BE(o + 1);
    out.push({ type: buf[o], payload: buf.subarray(o + 5, o + 5 + n) });
    o += 5 + n;
  }
  return out;
}

async function run(check) {
  const quietLog = { info() {}, warn() {}, error() {} };

  // ======================= PCM va gap guruhlari =======================
  await check('1-bosqich: PCM balandligi xotirada tekislanadi (jim o\'zgarmaydi, cho\'qqi kesilmaydi, kuchaytirish cheklangan)', () => {
    const { normalizePcm, levels, speechGroups, silencePcm } = require('../lib/pcm');
    const quiet = tone(24000, 1000);
    const q2 = normalizePcm(quiet, { targetDb: -20 });
    const r = levels(q2).rms;
    assert(r > levels(quiet).rms * 3 && r < 32768 * 10 ** (-17 / 20), `sokin ovoz kuchaytirilishi kerak: ${levels(quiet).rms} -> ${r}`);
    assert.strictEqual(q2.length, quiet.length);
    const loud = tone(24000, 30000);
    assert(levels(normalizePcm(loud)).rms < levels(loud).rms, 'baland ovoz pasaytiriladi');
    const spiky = Buffer.from(tone(24000, 800)); spiky.writeInt16LE(32000, 1000);
    assert(maxAbs(normalizePcm(spiky, { peak: 0.89 })) <= 0.89 * 32768 + 1, 'cho\'qqi chegaradan oshmasligi kerak');
    const zero = Buffer.alloc(4800);
    assert.deepStrictEqual(normalizePcm(zero), zero, 'jimlik o\'zgarmaydi');
    assert.strictEqual(normalizePcm(Buffer.alloc(0)).length, 0);
    assert.strictEqual(silencePcm(100).length, 9600);
    // gap guruhlari: birinchisi qisqa (tez tayyor bo'ladi), juda qisqa boshlanish keyingisi bilan birlashadi
    assert.deepStrictEqual(speechGroups('Salom.'), ['Salom.']);
    assert.deepStrictEqual(speechGroups(''), []);
    assert.deepStrictEqual(speechGroups('Xo\'p. Hozir jamoaga topshiraman. Natijani kutib turing.'), ['Xo\'p. Hozir jamoaga topshiraman.', 'Natijani kutib turing.']);
    const g = speechGroups('Birinchi gap shu yerda keladi. Ikkinchi gap. Uchinchi gap. To\'rtinchi gap.');
    assert.strictEqual(g.length, 3); assert.strictEqual(g[0], 'Birinchi gap shu yerda keladi.');
  });

  // ======================= Metrika =======================
  await check('1-bosqich: metrika p50/p95, yaroqsiz qiymatlar tashlanadi, fayldan tiklanadi', () => {
    const { createMetrics, percentile } = require('../lib/metrics');
    assert.strictEqual(percentile([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000], 50), 500);
    assert.strictEqual(percentile([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000], 95), 1000);
    assert.strictEqual(percentile([], 50), null);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-met-'));
    const file = path.join(tmp, 'm.jsonl');
    const m = createMetrics({ file, max: 5, log: quietLog });
    for (let i = 1; i <= 10; i++) m.record('ttfa', { mode: 'live', ttfa: i * 100 });
    m.record('ttfa', { mode: 'classic', ttfa: 2500 });
    const bad = m.record('ttfa', { mode: 'live', ttfa: -5, junk: NaN, stt: 'x' });
    assert(!('ttfa' in bad) && !('junk' in bad) && !('stt' in bad), 'yaroqsiz qiymatlar saqlanmasligi kerak');
    assert.strictEqual(m.count(), 5, 'xotirada faqat oxirgi max ta');
    const s = m.summary({ mode: 'classic' });
    assert.strictEqual(s.ttfa.ttfa.p50, 2500);
    assert(/Live: p50/.test(createMetrics({ file, max: 5, log: quietLog }).describe()) || /oddiy: p50/.test(m.describe()), m.describe());
    const again = createMetrics({ file, max: 5, log: quietLog });
    assert.strictEqual(again.count(), 5, 'qayta ishga tushganda fayldan tiklanadi');
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  // ======================= STT circuit breaker =======================
  await check('1-bosqich: STT breaker: ketma-ket nosozlikdan keyin provayder o\'tkazib yuboriladi; jimlik nosozlik emas; taymaut keyingisiga o\'tadi', async () => {
    const { createStt } = require('../lib/stt');
    const mock = await startMockStt();
    const hang = http.createServer(() => { /* hech qachon javob bermaydi */ });
    await new Promise((r) => hang.listen(0, '127.0.0.1', r));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-stt-'));
    const audio = path.join(tmp, 'a.ogg'); fs.writeFileSync(audio, Buffer.from('OggS-test'));
    const base = {
      STT_LANGUAGE: 'uz', STT_MODEL: '', GROQ_API_KEY: 'gsk_TESTSTT0123456789', GROQ_API_BASE: `${mock.url}/v1`, OPENAI_API_KEY: '', OPENAI_API_BASE: '',
      GEMINI_API_KEY: 'AIzaTESTSTTKEY0123456789abcdefghij', GEMINI_API_BASE: `${mock.url}/v1beta`, GEMINI_MODEL: '', ELEVENLABS_API_KEY: '', ELEVENLABS_API_BASE: '', WHISPER_BIN: '', WHISPER_MODEL: '', TMP_DIR: tmp, FFMPEG_BIN: 'ffmpeg',
    };
    const groqHits = () => mock.state.requests.filter((r) => r.provider === 'groq').length;
    try {
      // 1) groq 500 beradi: 1-2 marta urinadi, ochiq bo'lgach 3-marta umuman urinmaydi
      const stt = createStt({ ...base, STT_PROVIDER: 'groq,gemini' }, quietLog);
      mock.state.fail.groq = true; mock.state.text = 'salom dunyo';
      for (let i = 0; i < 2; i++) assert.strictEqual((await stt.transcribe(audio)).provider, 'gemini');
      assert.strictEqual(groqHits(), 2);
      const h = stt.healthReport().find((x) => x.provider === 'groq');
      assert(h.fails >= 2 && h.skippedMs > 20000, JSON.stringify(h));
      assert.strictEqual((await stt.transcribe(audio)).provider, 'gemini');
      assert.strictEqual(groqHits(), 2, 'breaker ochiq: groq\'ga umuman so\'rov bormasligi kerak');
      // 2) jimlik/bo'sh natija provayder nosozligi emas
      const quiet = createStt({ ...base, STT_PROVIDER: 'groq' }, quietLog);
      mock.state.fail.groq = false; mock.state.mode = 'empty';
      for (let i = 0; i < 4; i++) await assert.rejects(() => quiet.transcribe(audio), /bo'sh/);
      const hq = quiet.healthReport()[0];
      assert.strictEqual(hq.skippedMs, 0); assert.strictEqual(hq.fails, 0);
      mock.state.mode = 'ok';
      // 3) taymaut: sekin birinchi provayder keyingisiga o'tishga to'sqinlik qilmaydi
      const slow = createStt({ ...base, STT_PROVIDER: 'groq,gemini', GROQ_API_BASE: `http://127.0.0.1:${hang.address().port}/v1` }, quietLog);
      const t0 = Date.now();
      const r = await slow.transcribe(audio, { timeoutMs: 200 });
      assert.strictEqual(r.provider, 'gemini');
      assert(Date.now() - t0 < 3000, `taymaut ishlamadi: ${Date.now() - t0} ms`);
      assert(/vaqt|timeout/i.test(slow.healthReport().find((x) => x.provider === 'groq').lastError), JSON.stringify(slow.healthReport()));
    } finally {
      hang.closeAllConnections?.(); hang.close(); mock.close(); fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  // ======================= Miya: taymaut va hedging =======================
  await check('1-bosqich: miya zanjiri: ketma-ket, hedging (sekin provayder to\'xtatiladi), 429 o\'tkazib yuboriladi, provayder taymauti, umumiy chegara', async () => {
    const { createLlm } = require('../lib/llm');
    const mk = async (a, b, extra = {}) => {
      const A = await startChatServer(a); const B = await startChatServer(b);
      const llm = createLlm({ cfg: { FREE_KEYLESS: false, LLM_EXTRA: [{ name: 'sekin', base: A.url, key: 'k', model: 'm' }, { name: 'tez', base: B.url, key: 'k', model: 'm' }], ...extra }, log: quietLog });
      return { A, B, llm, done: () => { A.close(); B.close(); } };
    };
    const msg = [{ role: 'user', text: 'salom' }];
    let t;
    // a) hedging yo'q: birinchi provayder javob berguncha kutiladi
    t = await mk({ delay: 150, text: 'A' }, { text: 'B' });
    let r = await t.llm.chat({ history: msg, timeoutMs: 3000 });
    assert.deepStrictEqual([r.provider, r.text, t.B.st.hits], ['sekin', 'A', 0]); t.done();
    // b) hedging: sekin bo'lsa keyingisi parallel, birinchi kelgan yutadi, yutqazgan so'rov bekor qilinadi
    t = await mk({ delay: 1500, text: 'A' }, { text: 'B' });
    const t0 = Date.now();
    r = await t.llm.chat({ history: msg, timeoutMs: 5000, hedgeMs: 100, maxParallel: 2 });
    assert.strictEqual(r.provider, 'tez'); assert(Date.now() - t0 < 900, `hedging kechikdi: ${Date.now() - t0} ms`);
    await until(() => t.A.st.aborted === 1, 'sekin so\'rov bekor qilinishi');
    t.done();
    // c) birinchisi 429: darhol keyingisi, va keyingi chaqiruvda birinchisiga umuman bormaydi
    t = await mk({ status: 429 }, { text: 'B' });
    r = await t.llm.chat({ history: msg, timeoutMs: 3000, hedgeMs: 500 });
    assert.strictEqual(r.provider, 'tez');
    await t.llm.chat({ history: msg, timeoutMs: 3000 });
    assert.strictEqual(t.A.st.hits, 1, '429 bergan provayder o\'tkazib yuborilishi kerak'); t.done();
    // d) bitta provayderga ajratilgan vaqt tugasa keyingisiga o'tadi
    t = await mk({ delay: 2000 }, { text: 'B' });
    const t1 = Date.now();
    r = await t.llm.chat({ history: msg, timeoutMs: 150 });
    assert.strictEqual(r.provider, 'tez'); assert(Date.now() - t1 < 1200, `${Date.now() - t1} ms`); t.done();
    // e) umumiy chegara: hamma sekin bo'lsa tushunarli xato, tez
    t = await mk({ delay: 3000 }, { delay: 3000 });
    const t2 = Date.now();
    await assert.rejects(() => t.llm.chat({ history: msg, timeoutMs: 5000, hedgeMs: 50, deadlineMs: 250 }), /vaqt tugadi/);
    assert(Date.now() - t2 < 1200, `${Date.now() - t2} ms`);
    await until(() => t.A.st.aborted === 1 && t.B.st.aborted === 1, 'ikkala so\'rov bekor qilinishi');
    t.done();
    // f) provayder yo'q: eski xabar
    await assert.rejects(() => createLlm({ cfg: { FREE_KEYLESS: false }, log: quietLog }).chat({ history: msg }), /sozlanmagan/);
  });

  // ======================= Live: session resumption =======================
  await check('1-bosqich: Live: resumption va compression yoqiladi; goAway/uzilishda dastak bilan ko\'rinmas qayta ulanadi; dastaksiz uzilish eski xatti-harakat', async () => {
    const { createLive } = require('../lib/live');
    FakeWS.instances.length = 0;
    const cfg = { GEMINI_API_KEY: 'AIzaTESTLIVEKEY0123456789abcdefghij', GEMINI_API_BASE: 'http://127.0.0.1:9', CALL_LIVE_MODEL: 'gemini-test-live', CALL_LIVE_SILENCE_MS: 700 };
    const live = createLive({ cfg, log: quietLog, WebSocketImpl: FakeWS });
    assert.strictEqual(live.available(), true);

    const p = live.start({ instruction: 'sen yordamchisan', kickoff: 'salom ber' });
    await until(() => FakeWS.instances[0]?.sent.length, 'setup yuborilishi');
    const ws1 = FakeWS.instances[0];
    const setup1 = ws1.sent[0].setup;
    assert.deepStrictEqual(setup1.sessionResumption, {}); assert.deepStrictEqual(setup1.contextWindowCompression, { slidingWindow: {} });
    assert.strictEqual(setup1.model, 'models/gemini-test-live');
    ws1.serverSend({ setupComplete: {} });
    const started = await p;
    assert.strictEqual(started.resumable, true);
    const id = started.id;
    assert(ws1.sent.some((m) => m.clientContent), 'birinchi ulanishda salomlashish ko\'rsatmasi yuboriladi');
    ws1.serverSend({ sessionResumptionUpdate: { newHandle: 'dastak-1', resumable: true } });
    assert.strictEqual(live.audio(id, Buffer.alloc(3200)), true);
    assert(ws1.sent.some((m) => m.realtimeInput), 'audio birinchi soketga ketadi');

    // goAway -> yangi soket dastak bilan
    ws1.serverSend({ goAway: { timeLeft: '30s' } });
    await until(() => FakeWS.instances.length === 2 && FakeWS.instances[1].sent.length, 'ikkinchi soket setup');
    const ws2 = FakeWS.instances[1];
    assert.deepStrictEqual(ws2.sent[0].setup.sessionResumption, { handle: 'dastak-1' });
    assert.strictEqual(live.audio(id, Buffer.alloc(3200)), true, 'almashish paytida audio tashlanadi, lekin sidecar uzilishni sezmaydi (410 emas)');
    assert(!ws2.sent.some((m) => m.realtimeInput));
    ws2.serverSend({ setupComplete: {} });
    await until(() => ws1.closedWith === 1000, 'eski soket yopilishi');
    assert(!ws2.sent.some((m) => m.clientContent), 'qayta ulanganda salomlashish takrorlanmaydi');
    live.audio(id, Buffer.alloc(3200));
    assert(ws2.sent.some((m) => m.realtimeInput), 'audio endi yangi soketga ketadi');

    // eski soket xabarlari e'tiborga olinmaydi, yangisidan javob audiosi keladi; uzilish (5) yo'q
    ws1.serverSend({ serverContent: { interrupted: true } });
    ws2.serverSend({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(48000).toString('base64') } }] }, turnComplete: true } });
    const types = parseFrames(await live.events(id, 300)).map((f) => f.type);
    assert.deepStrictEqual(types, [1, 3], `kutilgan [audio, tur-tugadi], keldi ${types}`);

    // kutilmagan uzilish (dastak bor) -> yana qayta ulanadi
    ws2.serverSend({ sessionResumptionUpdate: { newHandle: 'dastak-2', resumable: true } });
    ws2.serverClose(1006, 'tarmoq');
    await until(() => FakeWS.instances.length === 3 && FakeWS.instances[2].sent.length, 'uchinchi soket');
    assert.deepStrictEqual(FakeWS.instances[2].sent[0].setup.sessionResumption, { handle: 'dastak-2' });
    FakeWS.instances[2].serverSend({ setupComplete: {} });
    await sleep(30);
    assert.strictEqual(parseFrames(await live.events(id, 50)).filter((f) => f.type === 5).length, 0, 'tiklangan suhbatda uzilish xabari bo\'lmasligi kerak');
    live.close(id);

    // dastaksiz sessiya: uzilsa eski xatti-harakat (type 5 -> sidecar oddiy rejimga o'tadi)
    const p2 = live.start({ instruction: 'x' });
    await until(() => FakeWS.instances[3]?.sent.length, 'yangi sessiya setup');
    FakeWS.instances[3].serverSend({ setupComplete: {} });
    const s2 = await p2;
    FakeWS.instances[3].serverSend({ goAway: { timeLeft: '5s' } });
    const t5 = parseFrames(await live.events(s2.id, 500)).map((f) => f.type);
    assert(t5.includes(5), `dastaksiz goAway: type 5 kutilgan, keldi ${t5}`);
    live.closeAll();
  });

  await check('1-bosqich: Live: server resumption/compression\'ni rad etsa, ularsiz qayta uriniladi va keyingi sessiyalar ularsiz boshlanadi', async () => {
    const { createLive } = require('../lib/live');
    FakeWS.instances.length = 0;
    const live = createLive({ cfg: { GEMINI_API_KEY: 'AIzaTESTLIVEKEY0123456789abcdefghij', GEMINI_API_BASE: 'http://127.0.0.1:9', CALL_LIVE_MODEL: 'gemini-test-live' }, log: quietLog, WebSocketImpl: FakeWS });
    const p = live.start({ instruction: 'x' });
    await until(() => FakeWS.instances[0]?.sent.length, 'birinchi setup');
    assert('sessionResumption' in FakeWS.instances[0].sent[0].setup);
    FakeWS.instances[0].serverClose(1007, 'Invalid JSON payload: Unknown name "sessionResumption"');
    await until(() => FakeWS.instances[1]?.sent.length, 'ikkinchi (oddiy) setup');
    assert(!('sessionResumption' in FakeWS.instances[1].sent[0].setup) && !('contextWindowCompression' in FakeWS.instances[1].sent[0].setup));
    FakeWS.instances[1].serverSend({ setupComplete: {} });
    assert.strictEqual((await p).resumable, false);
    assert.strictEqual(live.available(), true, 'Live o\'zi o\'chib qolmaydi');
    const p2 = live.start({ instruction: 'y' });
    await until(() => FakeWS.instances[2]?.sent.length, 'keyingi sessiya setup');
    assert(!('sessionResumption' in FakeWS.instances[2].sent[0].setup), 'rad etilgandan keyin ular qayta yuborilmaydi');
    FakeWS.instances[2].serverSend({ setupComplete: {} });
    await p2;
    live.closeAll();
  });

  // ======================= SOZLASH-OVOZ wizard =======================
  await check('SOZLASH-OVOZ: mavjud TTS dvigateli va STT zanjiri buzilmaydi (kalit kiritilganda faqat kalit va Gemini qo\'shiladi)', async () => {
    const mock = await startMockStt();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-voice-'));
    const envFile = path.join(tmp, '.env');
    const runSetup = (key) => new Promise((resolve) => {
      const p = spawn(process.execPath, [path.join(__dirname, '..', 'setup.js'), '--voice'], { env: { ...process.env, ENV_FILE: envFile, GEMINI_API_BASE: `${mock.url}/v1beta` }, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
      p.stdin.end(key + '\n');
      const t = setTimeout(() => { p.kill(); resolve({ code: 'vaqt', out }); }, 20000);
      p.on('exit', (code) => { clearTimeout(t); resolve({ code, out }); });
    });
    const env = () => Object.fromEntries(fs.readFileSync(envFile, 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
    const KEY = 'AIzaVALIDKEY0123456789abcdefghijklmnopq';
    try {
      fs.writeFileSync(envFile, 'TELEGRAM_BOT_TOKEN=123:abc\nOWNER_ID=111\nSTT_PROVIDER=elevenlabs\nTTS_ENGINE=edge\nTTS_VOICE=uz-UZ-MadinaNeural\n');
      let r = await runSetup(KEY);
      assert.strictEqual(r.code, 0, r.out);
      let e = env();
      assert.strictEqual(e.GEMINI_API_KEY, KEY); assert.strictEqual(e.STT_PROVIDER, 'gemini,elevenlabs', 'mavjud zanjir saqlanadi, Gemini birinchi');
      assert.strictEqual(e.TTS_ENGINE, 'edge', 'TTS dvigateli o\'zgarmasligi kerak'); assert(!('GEMINI_TTS_VOICE' in e));
      assert(r.out.includes('TTS_ENGINE=edge'), r.out);
      // yangi o'rnatish: avvalgi xatti-harakat (Gemini ovozi)
      fs.writeFileSync(envFile, 'TELEGRAM_BOT_TOKEN=123:abc\nOWNER_ID=111\n');
      r = await runSetup(KEY);
      assert.strictEqual(r.code, 0, r.out);
      e = env();
      assert.deepStrictEqual([e.STT_PROVIDER, e.TTS_ENGINE, e.GEMINI_TTS_VOICE], ['gemini', 'gemini', 'Aoede']);
    } finally { mock.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  });
}

module.exports = { run, parseFrames };
