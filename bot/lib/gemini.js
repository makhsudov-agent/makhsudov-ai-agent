'use strict';
/**
 * Gemini model tanlash. Google modellarni tez-tez eskirtiradi ("gemini-2.5-flash ... no longer available to new users"),
 * bepul kvota esa modelga qarab farq qiladi va eng yangi model ko'pincha eng sekin (4-9 s). Shuning uchun model nomi qotirilmaydi:
 *  1) kalit bilan mavjud modellar ro'yxati olinadi;
 *  2) eng yangi 4 ta "flash" (lite emas) modelga juda kichik sinov so'rovi parallel yuboriladi;
 *  3) ishlagan va eng tezi tanlanadi (kvotasi tugagan/eskirgan model avtomatik chiqib ketadi), natija 6 soat eslab qolinadi.
 * GEMINI_MODEL / CALL_GEMINI_MODEL berilgan bo'lsa u ishlatiladi, lekin 404/kvota xatosida avtomatik qayta tanlanadi.
 */
const TTL_MS = 24 * 3600 * 1000;
const BAD_MS = 30 * 60 * 1000;
const PROBE_COUNT = 3;
const cache = new Map();    // base|key -> { model, at }
const inflight = new Map(); // base|key -> Promise<string>
const bad = new Map();      // base|key|model -> until

const badKey = (cfg, m) => `${cfg.GEMINI_API_BASE}|${cfg.GEMINI_API_KEY}|${m}`;
const isBad = (cfg, m) => (bad.get(badKey(cfg, m)) || 0) > Date.now();
const markBad = (cfg, m, ms = BAD_MS) => bad.set(badKey(cfg, m), Date.now() + ms);

function versionOf(name) {
  const m = /gemini-(\d+(?:\.\d+)?)-flash/.exec(name);
  return m ? Number(m[1]) : 0;
}

/** Mos "flash" modellari, eng yangisi birinchi (lite/image/live/tts/audio/embedding/exp/preview/latest emas). */
function flashCandidates(models) {
  return models
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => String(m.name || '').replace(/^models\//, ''))
    .filter((n) => /^gemini-\d+(\.\d+)?-flash$/.test(n))
    .sort((a, b) => versionOf(b) - versionOf(a));
}

/** Zaxira: yengil (lite) modellar, eng yangisi birinchi. Katta modellar band bo'lganda shular javob beradi. */
function liteCandidates(models) {
  return models
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => String(m.name || '').replace(/^models\//, ''))
    .filter((n) => /^gemini-\d+(\.\d+)?-flash-lite$/.test(n))
    .sort((a, b) => versionOf(b) - versionOf(a));
}

const pickFlash = (models) => flashCandidates(models)[0] || null;

async function listModels(cfg) {
  const res = await fetch(`${cfg.GEMINI_API_BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': cfg.GEMINI_API_KEY }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`models HTTP ${res.status}`);
  const json = await res.json();
  return json.models || [];
}

/** Modelga juda kichik so'rov yuboradi: ms (muvaffaqiyatli) yoki null. */
async function probe(cfg, model, seen = {}) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${cfg.GEMINI_API_BASE}/models/${model}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'probe: javob sifatida faqat "ok" deb yoz.' }] }], generationConfig: { maxOutputTokens: 8, thinkingConfig: { thinkingBudget: 0 } } }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return Date.now() - t0;
    if (res.status === 429) seen.quota = true;
    if (res.status === 400) { // "thinkingConfig" tanimaydigan model: usiz qayta
      const res2 = await fetch(`${cfg.GEMINI_API_BASE}/models/${model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: 'probe: javob sifatida faqat "ok" deb yoz.' }] }], generationConfig: { maxOutputTokens: 8 } }),
        signal: AbortSignal.timeout(15000),
      });
      if (res2.ok) return Date.now() - t0;
    }
  } catch { /* tarmoq/vaqt */ }
  return null;
}

// why: oldingi model nega tashlab ketilgani. 'quota' -> yengil modelga tushilmaydi (zanjirdagi keyingi provayder ishlaydi),
// 'busy' (503) -> darhol yengil model, chunki katta modellar birgalikda band bo'ladi.
async function pickBest(cfg, preferred, withProbe = true, why = '') {
  let names = []; let lite = [];
  try { const models = await listModels(cfg); names = flashCandidates(models); lite = liteCandidates(models); } catch { /* quyida zaxira */ }
  const usable = (list) => list.filter((n) => !isBad(cfg, n));
  const cand = usable(names).slice(0, PROBE_COUNT);
  const spare = why === 'quota' ? [] : usable(lite).slice(0, 2);
  const fallback = (preferred && !isBad(cfg, preferred) && preferred) || 'gemini-flash-latest';
  if (!cand.length) return spare[0] || fallback;
  // Sinov so'rovlari bepul kvotadan sarflaydi: faqat birinchi tanlashda (kuniga ~1 marta); xatodan keyingi qayta tanlashda sinovsiz, tartib bo'yicha
  if (!withProbe) return (why === 'busy' && spare[0]) || cand[0];
  const seen = {};
  // birinchi bo'lib javob bergan model eng tezi: qolganlarini kutib turilmaydi
  const race = (list) => Promise.any(list.map((m) => probe(cfg, m, seen).then((ms) => (ms == null ? Promise.reject(new Error('javobsiz')) : m)))).catch(() => null);
  const big = race(cand);
  const light = spare.length ? race(spare) : Promise.resolve(null);
  let timer;
  const quick = await Promise.race([big, new Promise((r) => { timer = setTimeout(r, 3000, null); })]);
  clearTimeout(timer);
  if (quick) return quick;
  if (seen.quota) return (await big) || cand[0];
  return (await light) || (await big) || cand[0]; // hammasi javobsiz: eng yangisi, xato foydalanuvchiga tushunarli chiqadi
}

/** Model nomini qaytaradi. force=true: keshni e'tiborsiz qoldirib qayta tanlaydi. */
async function resolveModel(cfg, { preferred = '', force = false, why = '' } = {}) {
  const targetPref = preferred || cfg.GEMINI_MODEL || '';
  const ck = `${cfg.GEMINI_API_BASE}|${cfg.GEMINI_API_KEY}`;
  if (targetPref && !force && !isBad(cfg, targetPref)) return targetPref;
  const hit = cache.get(ck);
  if (!force && hit && Date.now() - hit.at < TTL_MS && !isBad(cfg, hit.model)) return hit.model;
  if (!inflight.has(ck)) {
    inflight.set(ck, pickBest(cfg, targetPref, !force, why).then((model) => { cache.set(ck, { model, at: Date.now() }); return model; }).finally(() => inflight.delete(ck)));
  }
  return inflight.get(ck);
}

/** "model eskirgan/topilmadi" xatosimi? */
const isModelGone = (status, msg) => status === 404 || /no longer available|not found|is not supported/i.test(String(msg || ''));

/**
 * generateContent chaqiruvi. Eskirgan yoki kvotasi tugagan model bo'lsa qayta tanlab urinadi;
 * daqiqalik cheklovda qisqa kutadi; "thinking" sozlamasini tanimaydigan modelda usiz qayta yuboradi.
 * { json, model } qaytaradi.
 */
async function generate(cfg, { preferred = '', body, timeoutMs = 60000, quick429 = false, signal = null }) {
  // signal: tashqaridan bekor qilish (hedging: boshqa provayder oldin javob bersa bu so'rov to'xtatiladi)
  const sig = () => (signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]) : AbortSignal.timeout(timeoutMs));
  let model = await resolveModel(cfg, { preferred });
  let reresolved = 0; let waited429 = false; let noThinking = false; let lastErr = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const sent = noThinking && body.generationConfig?.thinkingConfig
      ? { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: undefined } } : body;
    let res;
    try {
      res = await fetch(`${cfg.GEMINI_API_BASE}/models/${model}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.GEMINI_API_KEY }, body: JSON.stringify(sent), signal: sig(),
      });
    } catch (e) { // javobsiz model keyingi so'rovlarni ham ushlab qolmasin
      if (!signal?.aborted && e.name === 'TimeoutError') { markBad(cfg, model, 10 * 60 * 1000); cache.clear(); }
      throw e;
    }
    const raw = await res.text();
    let json = null; try { json = JSON.parse(raw); } catch { /* matn */ }
    if (res.ok) {
      const um = json?.usageMetadata;
      require('./llm').reportUsage({ provider: 'gemini', model, usage: um ? { input_tokens: um.promptTokenCount, output_tokens: (um.candidatesTokenCount || 0) + (um.thoughtsTokenCount || 0) } : null, ok: true });
      return { json, model };
    }
    const msg = json?.error?.message || raw;
    lastErr = Object.assign(new Error(`gemini HTTP ${res.status}: ${String(msg).slice(0, 200)}`), { status: res.status });
    if (res.status === 400 && /thinking|invalid argument/i.test(msg) && !noThinking && body.generationConfig?.thinkingConfig) { noThinking = true; continue; }
    if (res.status === 429 && !waited429 && !quick429) { // daqiqalik cheklov bo'lishi mumkin: qisqa kutib shu modelda qayta
      waited429 = true;
      const m = /retry in ([\d.]+)s/i.exec(msg) || /"retryDelay":\s*"(\d+)s"/.exec(raw);
      await new Promise((r) => setTimeout(r, Math.min(5000, (m ? Number(m[1]) : 2) * 1000 + 300)));
      continue;
    }
    if (reresolved < (quick429 ? 1 : 2) && (isModelGone(res.status, msg) || res.status === 429 || res.status === 503)) { // boshqa modelga o'tish
      reresolved++;
      markBad(cfg, model, isModelGone(res.status, msg) ? 24 * 3600 * 1000 : BAD_MS); // eskirgan (404) model 24 soat qaytmaydi; kvota 30 daqiqa
      const next = await resolveModel(cfg, { force: true, why: res.status === 429 ? 'quota' : res.status === 503 ? 'busy' : '' });
      if (next === model) { const err = new Error(`gemini HTTP ${res.status}: ${String(msg).slice(0, 200)}`); err.status = res.status; throw err; }
      model = next; waited429 = false;
      continue;
    }
    const err = new Error(`gemini HTTP ${res.status}: ${String(msg).slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  throw lastErr || new Error('gemini: javob olinmadi');
}

async function getFlashStatus(cfg) {
  let active = 'gemini-3.8-flash';
  let cand = [];
  try {
    cand = flashCandidates(await listModels(cfg));
    active = await resolveModel(cfg);
  } catch {
    active = cfg.GEMINI_MODEL || 'gemini-3.8-flash';
  }
  return {
    ok: !!cfg.GEMINI_API_KEY,
    activeModel: active,
    preferred: cfg.GEMINI_MODEL || '',
    candidates: cand.slice(0, 8),
  };
}

module.exports = { resolveModel, generate, pickFlash, flashCandidates, liteCandidates, isModelGone, probe, getFlashStatus };

