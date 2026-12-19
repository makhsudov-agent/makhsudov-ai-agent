'use strict';
/**
 * AI kalitlarni JONLI tekshirish: har bir sozlangan provayderga bitta juda kichik so'rov yuboradi
 * va natijani jadval qilib chiqaradi. Kalitlar hech qachon chiqarilmaydi.
 *
 *   node bot/tools/check-keys.js          (jadval)
 *   node bot/tools/check-keys.js --json   (panel/skriptlar uchun JSON)
 *
 * Kutubxona sifatida: require('./tools/check-keys').checkAll(cfg) -> [{ id, name, status, ms, model, detail }]
 */
const cfg = require('../lib/config');
const { PROVIDERS } = require('../lib/providers');
const { maskSecrets, registerSecret } = require('../lib/security');

const TIMEOUT = 15000;

async function timed(fn) {
  const t = Date.now();
  try { const r = await fn(); return { ...r, ms: Date.now() - t }; } catch (e) {
    const msg = e.name === 'TimeoutError' ? 'javob kelmadi (vaqt tugadi)' : (e.cause?.code || e.message || String(e));
    return { status: 'error', detail: maskSecrets(String(msg)).slice(0, 140), ms: Date.now() - t };
  }
}

function explain(status, body) {
  const text = maskSecrets(String(body || '')).replace(/\s+/g, ' ').slice(0, 140);
  if (status === 401 || status === 403) return { status: 'bad_key', detail: `kalit qabul qilinmadi (HTTP ${status}) ${text}` };
  if (status === 402) return { status: 'no_credit', detail: `balans/kredit yo'q (HTTP 402)` };
  if (status === 429) return { status: 'quota', detail: `kvota/limit tugagan (HTTP 429)` };
  return { status: 'error', detail: `HTTP ${status} ${text}` };
}

async function pickModel(p, key) {
  const fromEnv = p.modelEnv && cfg[p.modelEnv];
  if (fromEnv) return fromEnv;
  if (!p.list) return p.defaultModel;
  const r = await fetch(`${cfg[p.baseEnv] || p.base}/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) return p.defaultModel;
  const j = await r.json();
  const ids = (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean).filter((id) => !(p.exclude && p.exclude.test(id)));
  for (const re of p.prefs || []) { const hit = ids.find((id) => re.test(id)); if (hit) return hit; }
  return ids[0] || p.defaultModel;
}

async function checkOpenAiCompatible(p) {
  const key = p.keyEnv ? cfg[p.keyEnv] : '';
  if (p.keyEnv && !key) return { status: 'missing', detail: 'kalit kiritilmagan' };
  const model = await pickModel(p, key);
  const headers = { 'content-type': 'application/json', ...(p.headers || {}) };
  if (key) headers.authorization = `Bearer ${key}`;
  const body = { model, messages: [{ role: 'user', content: 'Reply with: OK' }], max_tokens: 16, ...(p.extra ? p.extra(model) : {}) };
  const r = await fetch(`${cfg[p.baseEnv] || p.base}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) return { ...explain(r.status, await r.text().catch(() => '')), model };
  await r.json().catch(() => null);
  return { status: 'ok', model, detail: 'javob keldi' };
}

async function checkGemini() {
  if (!cfg.GEMINI_API_KEY) return { status: 'missing', detail: 'kalit kiritilmagan' };
  const base = cfg.GEMINI_API_BASE;
  const r = await fetch(`${base}/models?pageSize=200`, { headers: { 'x-goog-api-key': cfg.GEMINI_API_KEY }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) return explain(r.status, await r.text().catch(() => ''));
  const j = await r.json();
  const names = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
  // bot ishlatadigan model bilan bir xil tanlov (lib/gemini.js): eng yangi ishlaydigan "flash"
  let model = cfg.GEMINI_MODEL;
  if (!model) { try { model = await require('../lib/gemini').resolveModel(cfg); } catch { model = names.find((n) => n === 'gemini-flash-latest') || names[0]; } }
  const g = await fetch(`${base}/models/${model}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with: OK' }] }], generationConfig: { maxOutputTokens: 16 } }), signal: AbortSignal.timeout(40000), // bepul Gemini sekin bo'lishi mumkin
  });
  if (!g.ok) return { ...explain(g.status, await g.text().catch(() => '')), model };
  return { status: 'ok', model, detail: `${names.length} ta model mavjud` };
}

async function checkAisha() {
  if (!cfg.AISHA_API_KEY) return { status: 'missing', detail: 'kalit kiritilmagan' };
  const r = await fetch(`${cfg.AISHA_API_BASE}/api/v1/tts/get/?page=1&limit=1`, { headers: { 'X-Api-Key': cfg.AISHA_API_KEY }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) return explain(r.status, await r.text().catch(() => ''));
  return { status: 'ok', detail: 'kalit ishlayapti (TTS)' };
}

async function checkElevenLabs() {
  if (!cfg.ELEVENLABS_API_KEY) return { status: 'missing', detail: 'kalit kiritilmagan' };
  const r = await fetch(`${cfg.ELEVENLABS_API_BASE}/user`, { headers: { 'xi-api-key': cfg.ELEVENLABS_API_KEY }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) return explain(r.status, await r.text().catch(() => ''));
  return { status: 'ok', detail: 'kalit ishlayapti (STT/TTS)' };
}

async function checkTelegram() {
  if (!cfg.TOKEN) return { status: 'missing', detail: 'TELEGRAM_BOT_TOKEN yo\'q' };
  const r = await fetch(`${cfg.API_BASE}/bot${cfg.TOKEN}/getMe`, { signal: AbortSignal.timeout(TIMEOUT) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) return explain(r.status, j.description);
  return { status: 'ok', detail: `@${j.result.username}` };
}

async function checkAll() {
  for (const p of PROVIDERS) if (p.keyEnv) registerSecret(cfg[p.keyEnv]);
  for (const k of ['TOKEN', 'GEMINI_API_KEY', 'AISHA_API_KEY', 'ELEVENLABS_API_KEY', 'GROQ_API_KEY', 'OPENAI_API_KEY']) registerSecret(cfg[k]);
  const jobs = [
    { id: 'telegram', name: 'Telegram bot', run: checkTelegram },
    { id: 'gemini', name: 'Google Gemini', run: checkGemini },
    { id: 'aisha', name: 'Aisha (o\'zbek ovozi)', run: checkAisha },
    { id: 'elevenlabs', name: 'ElevenLabs', run: checkElevenLabs },
    ...PROVIDERS.map((p) => ({ id: p.id, name: p.name, run: () => checkOpenAiCompatible(p) })),
  ];
  const results = await Promise.all(jobs.map(async (j) => ({ id: j.id, name: j.name, ...(await timed(j.run)) })));
  return results;
}

const ICON = { ok: '✅', missing: '·', bad_key: '❌', quota: '⚠️', no_credit: '⚠️', error: '❌' };

if (require.main === module) {
  checkAll().then((rows) => {
    if (process.argv.includes('--json')) { console.log(JSON.stringify(rows, null, 2)); return; }
    for (const r of rows) {
      console.log(`${ICON[r.status] || '?'}  ${r.name.padEnd(24)} ${String(r.status).padEnd(9)} ${String(r.ms ?? '').padStart(5)} ms  ${r.model ? `[${r.model}] ` : ''}${r.detail || ''}`);
    }
    const ok = rows.filter((r) => r.status === 'ok').length;
    const bad = rows.filter((r) => !['ok', 'missing'].includes(r.status)).length;
    console.log(`\nIshlayapti: ${ok} · Muammo: ${bad} · Kiritilmagan: ${rows.length - ok - bad}`);
  });
}

module.exports = { checkAll };
