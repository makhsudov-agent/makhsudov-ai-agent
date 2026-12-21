'use strict';
/**
 * /tekshir: butun tizimni bir xabarda tekshiradi. Har qator: ✅/⚠️/❌ + nima ekani + (muammo bo'lsa) aniq tuzatish qadami.
 * Hech qanday kalit yoki sir chiqarilmaydi.
 */
const { execFile } = require('child_process');
const geminiApi = require('./gemini');
const { PROVIDERS } = require('./providers');
const { maskSecrets } = require('./security');

function run(bin, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(bin, args, { windowsHide: true, timeout }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || stderr || '').trim().split('\n')[0] }));
  });
}

const OK = '✅'; const WARN = '⚠️'; const BAD = '❌';

async function runDoctor({ cfg, gateway, llm, stt, tts, call, memory, state, budget }) {
  const rows = [];
  const add = (icon, name, detail, fix) => rows.push({ icon, name, detail, fix });

  // Claude Code
  const cl = await run(cfg.CLAUDE_BIN, [...(cfg.PREFIX_ARGS || []), '--version'], 30000); // Claude Code ishga tushishi (hook'lar bilan) 4-10 s olishi mumkin
  if (cl.ok) add(OK, 'Claude Code', cl.out); else add(BAD, 'Claude Code', 'ishga tushmadi', 'claude o\'rnatilganini va PATH ni tekshiring');

  // AI zanjiri (yengil miya)
  const providers = llm.available();
  if (cfg.GEMINI_API_KEY) {
    try { const m = await geminiApi.resolveModel(cfg, { preferred: cfg.GEMINI_MODEL }); add(OK, 'Gemini', `model: ${m}`); }
    catch (e) { add(BAD, 'Gemini', e.message.slice(0, 80), 'aistudio.google.com/apikey dan yangi kalit oling'); }
  } else add(WARN, 'Gemini', 'kalit yo\'q', 'dasturda 🪄 Sozlash ustasi → Ovoz: tekin kalit');
  add(providers.length > 1 ? OK : WARN, 'Miya zanjiri', providers.length ? `${providers.length} ta: ${providers.join(' → ')}` : 'sozlanmagan', providers.length > 1 ? '' : 'Gemini kvotasi tugasa zaxira bo\'lishi uchun dasturda 🪄 Sozlash ustasi → AI va kalitlar (Groq, Cerebras, OpenRouter: tekin)');
  const pending = PROVIDERS.filter((p) => !cfg[p.keyEnv]).map((p) => p.name);
  if (pending.length) add(WARN, 'Qo\'shilmagan tekin provayderlar', pending.join(', '), 'dasturda 🪄 Sozlash ustasi → AI va kalitlar: tekin olinadi, har biri zaxira bo\'ladi');

  // Zaxira agent-backendlar (Claude Code)
  const gs = gateway.status();
  if (gs.backends.length) add(OK, 'Zaxira agentlar', gs.backends.map((b) => `${b.name} · ${b.model}`).join(' → '));
  if (!cfg.GATEWAY_API_KEY && !gs.backends.length) add(WARN, 'Zaxira shlyuz (OmniRoute)', 'sozlanmagan', 'Claude limiti tugaganda boshqa AI ga o\'tish uchun dasturda 🪄 Sozlash ustasi → AI va kalitlar');
  else if (!cfg.GATEWAY_API_KEY) { /* OmniRoute shart emas: boshqa backendlar bor */ }
  else {
    const c = await gateway.check({ force: true });
    if (!c.ok) add(BAD, 'Zaxira shlyuz (OmniRoute)', c.reason, 'OmniRoute ishlayaptimi? (localhost:20128) kalit to\'g\'rimi?');
    else if (!cfg.GATEWAY_MODEL) add(WARN, 'Zaxira shlyuz (OmniRoute)', `ishlayapti, ${c.models.length} model`, 'Sozlamalar → AI va kalitlar: zaxira modelni tanlang');
    else if (!c.modelOk) add(WARN, 'Zaxira shlyuz (OmniRoute)', `«${cfg.GATEWAY_MODEL}» ro'yxatda yo'q`, 'Sozlamalar → AI va kalitlar: ro\'yxatdan model tanlang');
    else add(OK, 'Zaxira shlyuz (OmniRoute)', `model: ${cfg.GATEWAY_MODEL}`);
  }
  add(OK, 'AI rejimi', `${{ auto: 'avto (Claude, limit chiqsa zaxira)', claude: 'faqat Claude', gateway: 'doim zaxira' }[gs.engine]}${gs.limited ? '; Claude limiti hozir tugagan' : ''}`);

  // Ovoz
  const sv = stt.status();
  add(sv.ok ? OK : WARN, 'Ovoz → matn (STT)', sv.ok ? sv.provider : sv.reason, sv.ok ? '' : 'dasturda 🪄 Sozlash ustasi → Ovoz');
  const sick = (stt.healthReport ? stt.healthReport() : []).filter((h) => h.configured && (h.skippedMs > 0 || h.fails > 0));
  if (sick.length) {
    add(WARN, 'STT provayderlari', sick.map((h) => `${h.provider}: ${h.skippedMs > 0 ? `${Math.ceil(h.skippedMs / 1000)} s o'tkazib yuboriladi` : `${h.fails} ta ketma-ket xato`}${h.lastError ? ` (${maskSecrets(h.lastError).slice(0, 70)})` : ''}`).join('; '),
      'kalit yoki limitni tekshiring: dasturda 🪄 Sozlash ustasi → Ovoz');
  }
  const tv = tts.status();
  add(tv.ok ? OK : WARN, 'Matn → ovoz (TTS)', tv.ok ? `${cfg.TTS_ENGINE}, ${cfg.TTS_VOICE}` : tv.reason, tv.ok ? '' : 'dasturda 🪄 Sozlash ustasi → Avtomatik sozlash (ovoz kutubxonasini o\'zi o\'rnatadi)');

  // Aisha kaliti formati/yaroqliligi (noto'g'ri kalit har safar sekinlashtirar edi)
  if (cfg.AISHA_API_KEY) {
    try {
      const r = await fetch(`${cfg.AISHA_API_BASE}/api/v1/tts/get/?page=1&limit=1`, { headers: { 'X-Api-Key': cfg.AISHA_API_KEY }, signal: AbortSignal.timeout(8000) });
      if (r.ok) add(OK, 'Aisha (o\'zbek ovozi)', 'kalit ishlayapti');
      else add(BAD, 'Aisha (o\'zbek ovozi)', `kalit qabul qilinmadi (HTTP ${r.status})`, 'aisha.group → API key ni qayta nusxalab Sozlamalar → AI va kalitlar ga qo\'ying');
    } catch (e) { add(WARN, 'Aisha (o\'zbek ovozi)', `tekshirib bo'lmadi (${e.cause?.code || e.message})`); }
  }

  // Qo'ng'iroq
  if (!cfg.CALL_ENABLED) add(WARN, 'Qo\'ng\'iroq', 'o\'chiq', 'dasturda 🪄 Sozlash ustasi → Agent hisobi');
  else {
    const cs = call.status();
    if (!cs.ok) add(BAD, 'Qo\'ng\'iroq', cs.reason, 'dasturda 🪄 Sozlash ustasi → Agent hisobi');
    else {
      const p = await call.ping();
      add(p.ok ? OK : BAD, 'Qo\'ng\'iroq sidecar', p.ok ? `ishlayapti (${cs.live ? 'Gemini Live: jonli suhbat' : 'oddiy rejim, miya: ' + cs.brain})` : p.reason, p.ok ? 'Agar qo\'ng\'iroq «maxfiylik» xatosi bersa: Telegram → Privacy → Calls → qo\'ng\'iroq akkauntini «Always allow» ga qo\'shing' : 'QONGIROQ-ISHGA-TUSHIR.bat ni oching');
      add(OK, 'Qo\'ng\'iroq tezligi (TTFA)', cs.speed || 'hali o\'lchov yo\'q (birinchi qo\'ng\'iroqdan keyin chiqadi)');
    }
  }

  // Xotira, xarajat
  const ms = memory.status();
  add(ms.ok ? OK : WARN, 'Obsidian xotirasi', ms.ok ? `${ms.notes} yozuv` : ms.reason);
  const today = budget.today ? budget.today() : null;
  if (today != null) add(cfg.DAILY_BUDGET_USD && today > cfg.DAILY_BUDGET_USD * 0.8 ? WARN : OK, 'Bugungi xarajat', `$${today.toFixed(2)}${cfg.DAILY_BUDGET_USD ? ` / $${cfg.DAILY_BUDGET_USD}` : ' (limit yo\'q)'}`, cfg.DAILY_BUDGET_USD ? '' : 'bot/.env: DAILY_BUDGET_USD=10 kabi limit qo\'ying');
  const sj = state.data.sessionJobs || 0; const ctx = state.data.ctxTokens || 0;
  if (ctx > 150000) add(WARN, 'Suhbat konteksti', `~${Math.round(ctx / 1000)}k token: har ish qimmat`, '«🆕 Yangi suhbat» tugmasi bilan tozalang');
  else if (sj >= 6) add(WARN, 'Suhbat konteksti', `${sj} ta ish`, '«🆕 Yangi suhbat» tugmasi bilan tozalang');

  const text = ['🩺 Tizim tekshiruvi', '', ...rows.map((r) => `${r.icon} ${r.name}: ${r.detail}${r.fix ? `\n    ↳ ${r.fix}` : ''}`)].join('\n');
  const bad = rows.filter((r) => r.icon === BAD).length; const warn = rows.filter((r) => r.icon === WARN).length;
  return { rows, text: `${text}\n\n${bad ? `❌ ${bad} ta muammo` : '✅ Asosiy qismlar ishlayapti'}${warn ? `, ⚠️ ${warn} ta ogohlantirish` : ''}.`, bad, warn };
}

module.exports = { runDoctor };
