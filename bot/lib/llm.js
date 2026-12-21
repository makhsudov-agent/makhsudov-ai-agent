'use strict';
/**
 * Yengil miya (suhbat, qo'ng'iroq) uchun ko'p-provayderli zanjir. Birinchisi ishlamasa (429 kvota, 404, tarmoq, vaqt) keyingisiga o'tadi:
 *   gemini -> gateway (OmniRoute: GPT/Gemini obunalari va 150+ tekin model) -> openrouter -> groq -> cerebras -> sambanova -> mistral
 *   -> github -> nvidia -> huggingface -> zai -> cohere -> deepseek -> moonshot -> LLM_EXTRA -> ollama (lokal) -> kalitsiz (pollinations, llm7)
 * Katalog: lib/providers.js. Kalit yo'q provayder o'tkazib yuboriladi. Model nomlari ro'yxatdan avtomatik tanlanadi (o'chirilgan nomga bog'lanmaymiz).
 */
const geminiApi = require('./gemini');
const { PROVIDERS, KEYLESS, pickByPrefs } = require('./providers');

const BAD_MS = 60 * 1000;
const MODEL_TTL = 24 * 3600 * 1000;

/** Statistika ilgagi (lib/usage.js): har chaqiruvdan keyin provayder, model va tokenlar. */
let usageHook = null;
function setUsageHook(fn) { usageHook = typeof fn === 'function' ? fn : null; }
const reportUsage = (x) => { try { usageHook?.(x); } catch { /* statistika ishni to'xtatmaydi */ } };

function stripThink(t) { return String(t || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim(); }

async function openaiChat({ base, key, model, system, history, maxTokens, temperature, timeoutMs, headers = {}, extra = {}, signal = null }) {
  const messages = [...(system ? [{ role: 'system', content: system }] : []),
    ...history.map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }))];
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}), ...headers },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature, stream: false, ...extra }),
    signal: signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]) : AbortSignal.timeout(timeoutMs), // signal: hedging'da yutqazgan so'rovni bekor qilish
  });
  const raw = await res.text();
  let json = null; try { json = JSON.parse(raw); } catch { /* matn */ }
  if (!res.ok) {
    reportUsage({ base, model, ok: false });
    const msg = json?.error?.message || json?.error || raw;
    throw Object.assign(new Error(`HTTP ${res.status}: ${String(typeof msg === 'string' ? msg : JSON.stringify(msg)).slice(0, 160)}`), { status: res.status });
  }
  const text = stripThink(json?.choices?.[0]?.message?.content);
  reportUsage({ base, model, usage: json?.usage, ok: !!text });
  if (!text) throw new Error('bo\'sh javob');
  return text;
}

/** Groq chat modelini ro'yxatdan tanlash (eski nom o'chirilgan edi). Test va moslik uchun eksport. */
const groqEntry = PROVIDERS.find((p) => p.id === 'groq');
const pickGroqChat = (ids) => pickByPrefs(ids, groqEntry.prefs, groqEntry.exclude);

function createLlm({ cfg, log = console }) {
  const bad = new Map();        // provayder nomi -> qadar vaqt (vaqtincha o'tkazib yuboriladi)
  const models = new Map();     // provayder id -> { at, model }

  /** Provayder uchun model: *_MODEL > ro'yxatdan tanlash > defaultModel. */
  async function modelFor(p, base, key, force = false) {
    const forced = p.modelEnv && cfg[p.modelEnv];
    if (forced) return forced;
    const hit = models.get(p.id);
    if (!force && hit && Date.now() - hit.at < MODEL_TTL) return hit.model;
    let model = '';
    if (p.list) {
      try {
        const res = await fetch(`${base}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15000) });
        if (res.ok) { const j = await res.json(); model = pickByPrefs((j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean), p.prefs, p.exclude); }
      } catch { /* ro'yxat olinmadi: defaultModel */ }
    }
    model = model || p.defaultModel || '';
    if (!model) throw new Error('chat modeli topilmadi');
    models.set(p.id, { at: Date.now(), model });
    return model;
  }

  /** Katalogdagi OpenAI-mos provayderdan zanjir bo'g'ini yasaydi. */
  function entry(p, { keyless = false } = {}) {
    const base = String((p.baseEnv && cfg[p.baseEnv]) || p.base).replace(/\/+$/, '');
    const key = keyless ? '' : cfg[p.keyEnv];
    return {
      name: p.id,
      ok: () => keyless || !!cfg[p.keyEnv],
      async chat(o) {
        const call = async (m) => openaiChat({ ...o, base, key, model: m, headers: p.headers || {}, extra: p.extra ? p.extra(m) : {} });
        let model = await modelFor(p, base, key);
        try { return await call(model); }
        catch (e) { // model o'chirilgan/noto'g'ri bo'lsa ro'yxatdan qayta tanlab bir marta urinamiz
          if ((e.status !== 404 && e.status !== 400) || (p.modelEnv && cfg[p.modelEnv])) throw e;
          model = await modelFor(p, base, key, true);
          return call(model);
        }
      },
    };
  }

  function providers() {
    const list = [];
    list.push({
      name: 'gemini', ok: () => !!cfg.GEMINI_API_KEY,
      async chat({ system, history, maxTokens, temperature, timeoutMs, signal }) {
        const body = {
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          contents: history.map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.text }] })),
          // thinkingBudget:0 - "o'ylash" tokenlari javob joyini yemasin va tez bo'lsin
          generationConfig: { temperature, maxOutputTokens: maxTokens, thinkingConfig: { thinkingBudget: 0 } },
        };
        const { json } = await geminiApi.generate(cfg, { preferred: cfg.CALL_GEMINI_MODEL || cfg.GEMINI_MODEL, body, timeoutMs, quick429: true, signal }); // telefonda kutib turmaymiz: zaxira provayderga tez o'tamiz
        const cand = json?.candidates?.[0];
        let text = (cand?.content?.parts || []).map((p) => p.text || '').join(' ').trim();
        if (!text) throw new Error('bo\'sh javob');
        if (cand?.finishReason === 'MAX_TOKENS') { // baribir qirqilgan bo'lsa, oxirgi to'liq gapgacha
          const end = Math.max(text.lastIndexOf('. '), text.lastIndexOf('! '), text.lastIndexOf('? '), /[.!?]$/.test(text) ? text.length - 1 : -1);
          if (end > 20) text = text.slice(0, end + 1);
        }
        return text;
      },
    });
    // OpenAI/ChatGPT qo'shildi: avvalgi tartibda (soat 120 FPS va tezkor javob)
    list.push({
      name: 'openai', ok: () => !!cfg.OPENAI_API_KEY,
      chat: (o) => openaiChat({ ...o, base: `${cfg.OPENAI_API_BASE || 'https://api.openai.com/v1'}/chat/completions`, key: cfg.OPENAI_API_KEY, model: cfg.CHAT_MODEL || 'gpt-4o-mini' }),
    });
    list.push({
      name: 'gateway', ok: () => !!(cfg.GATEWAY_API_KEY && (cfg.GATEWAY_CHAT_MODEL || cfg.GATEWAY_MODEL)),
      chat: (o) => openaiChat({ ...o, base: `${cfg.GATEWAY_URL}/v1`, key: cfg.GATEWAY_API_KEY, model: cfg.GATEWAY_CHAT_MODEL || cfg.GATEWAY_MODEL }),
    });
    // OpenRouter «free» marshrutizatori sekin va ba'zan bo'sh javob beradi: boshqa kalitli provayderlardan KEYIN sinaladi
    for (const p of [...PROVIDERS.filter((x) => x.id !== 'openrouter'), ...PROVIDERS.filter((x) => x.id === 'openrouter')]) list.push(entry(p));
    for (const x of cfg.LLM_EXTRA || []) {
      if (!x.base || !x.key || !x.model) continue;
      list.push({ name: String(x.name || x.model), ok: () => true, chat: (o) => openaiChat({ ...o, base: String(x.base).replace(/\/+$/, ''), key: x.key, model: x.model }) });
    }
    if (cfg.OLLAMA_ENABLED) { // lokal modellar (Ollama): tekin va internet kerak emas
      const base = `${String(cfg.OLLAMA_HOST || 'http://localhost:11434').replace(/\/+$/, '')}/v1`;
      list.push(entry({ id: 'ollama', base, list: true, prefs: [/qwen/i, /llama/i, /gemma/i, /mistral/i, /gpt-oss/i], modelEnv: 'OLLAMA_MODEL', defaultModel: '' }, { keyless: true }));
    }
    if (cfg.FREE_KEYLESS === true) for (const p of KEYLESS) list.push(entry(p, { keyless: true }));
    const order = String(cfg.LLM_CHAIN || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (order.length) list.sort((a, b) => (order.indexOf(a.name) < 0 ? 99 : order.indexOf(a.name)) - (order.indexOf(b.name) < 0 ? 99 : order.indexOf(b.name)));
    return list;
  }

  /** Sozlangan provayderlar nomlari. */
  const available = () => providers().filter((p) => p.ok()).map((p) => p.name);

  /** Provayder xatosiga qarab uni vaqtincha o'tkazib yuborish (zanjirdagi keyingi so'rovlar uchun). */
  function markBad(name, e) {
    if (e.status === 402) bad.set(name, Date.now() + 60 * BAD_MS); // balans/kredit yo'q: uzoq vaqt o'tkazib yuboriladi
    else if (e.status === 429) bad.set(name, Date.now() + 10 * BAD_MS); // kvota tugagan: 10 daqiqa o'tkazib yuboriladi
    else if (/bo'sh javob/.test(e.message)) bad.set(name, Date.now() + 10 * BAD_MS);
    else if (e.status === 404 || e.status === 401 || e.status === 403 || /fetch failed|vaqt|timeout|aborted/i.test(e.message)) bad.set(name, Date.now() + 3 * BAD_MS);
  }

  /**
   * { system, history:[{role,text}], maxTokens, temperature, timeoutMs, only, hedgeMs, maxParallel, deadlineMs } -> { text, provider }.
   *  - Standart (hedgeMs=0): provayderlar ketma-ket; biri yiqilsa darhol keyingisi.
   *  - hedgeMs>0 (telefon): birinchi provayder hedgeMs ichida javob bermasa, uni to'xtatmay keyingisi PARALLEL ishga tushadi
   *    (ko'pi bilan maxParallel ta); birinchi muvaffaqiyatli javob olinadi, qolganlari bekor qilinadi.
   *  - deadlineMs>0: umumiy chegara; undan o'tsa sekin provayderlar vaqtincha o'tkazib yuboriladi.
   * timeoutMs: BITTA provayderga ajratilgan vaqt. Hamma provayder yiqilsa, tushunarli xato tashlaydi.
   */
  async function chat({ system = '', history, maxTokens = 500, temperature = 0.5, timeoutMs = 30000, only = null, hedgeMs = 0, maxParallel = 2, deadlineMs = 0 }) {
    const list = providers().filter((p) => p.ok() && (!only || p.name === only) && (only || (bad.get(p.name) || 0) <= Date.now()));
    const errors = [];
    const noneMsg = 'AI provayderi sozlanmagan (GEMINI_API_KEY yoki GATEWAY_API_KEY yoki boshqa provayder kaliti kerak)';
    if (!list.length) throw new Error(noneMsg);

    return new Promise((resolve, reject) => {
      let idx = 0; let done = false;
      const inflight = new Map(); // AbortController -> provayder nomi
      let hedgeTimer = null; let deadlineTimer = null;

      const stop = () => { done = true; clearTimeout(hedgeTimer); clearTimeout(deadlineTimer); for (const ac of inflight.keys()) ac.abort(); inflight.clear(); };
      const fail = () => { if (done) return; stop(); reject(new Error(errors.length ? `AI zanjiri ishlamadi (${errors.join('; ')})` : noneMsg)); };
      const armHedge = () => {
        clearTimeout(hedgeTimer);
        if (hedgeMs > 0 && idx < list.length) hedgeTimer = setTimeout(() => { if (!done) launch(); }, hedgeMs);
      };

      function launch() {
        if (done || idx >= list.length || inflight.size >= Math.max(1, maxParallel)) return false;
        const p = list[idx++];
        const ac = new AbortController();
        inflight.set(ac, p.name);
        const perMs = Math.min(timeoutMs, p.name === 'pollinations' || p.name === 'llm7' ? 20000 : timeoutMs);
        p.chat({ system, history, maxTokens, temperature, timeoutMs: perMs, signal: ac.signal }).then(
          (text) => { inflight.delete(ac); if (done) return; stop(); resolve({ text, provider: p.name }); },
          (e) => {
            inflight.delete(ac);
            if (done) return; // boshqa provayder yutdi yoki umumiy vaqt tugadi: bu xato e'tiborga olinmaydi
            errors.push(`${p.name}: ${e.message}`);
            log.warn?.(`LLM (${p.name}) xato: ${e.message}`);
            markBad(p.name, e);
            if (!launch() && inflight.size === 0) fail();
          },
        );
        armHedge();
        return true;
      }

      if (deadlineMs > 0) {
        deadlineTimer = setTimeout(() => {
          if (done) return;
          for (const name of inflight.values()) { errors.push(`${name}: vaqt tugadi`); bad.set(name, Date.now() + 3 * BAD_MS); } // doim sekin provayder keyingi gapni ham ushlab qolmasin
          fail();
        }, deadlineMs);
      }
      launch();
    });
  }

  /** /tekshir uchun: har provayder holati (kalit bor/yo'q, vaqtincha o'tkazib yuborilganmi). */
  function describe() {
    return providers().map((p) => ({ name: p.name, configured: p.ok(), skipped: (bad.get(p.name) || 0) > Date.now() }));
  }

  return { chat, available, describe };
}

module.exports = { createLlm, openaiChat, pickGroqChat, setUsageHook, reportUsage };
