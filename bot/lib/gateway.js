'use strict';
/**
 * Zaxira agent-backendlar: Claude limiti tugaganda agentlar ishi (Claude Code) boshqa modelga o'tadi.
 *
 * Claude Code shlyuzga muhit o'zgaruvchilari bilan ulanadi (ANTHROPIC_BASE_URL, ANTHROPIC_AUTH_TOKEN, ANTHROPIC_MODEL), shuning uchun
 * zaxira ish xuddi shu `claude -p` jarayoni, faqat boshqa model bilan. Backendlar ketma-ket sinaladi:
 *   1) OmniRoute (GATEWAY_*): GPT/Gemini obunalari va 150+ tekin model, o'zining combo/auto-fallbacki bilan;
 *   2) Anthropic-mos manzili bor provayderlar (lib/providers.js `agent`): OpenRouter, Z.ai (GLM), DeepSeek, Kimi, kaliti bo'lsa.
 * Bittasi ham limit/ulanish xatosi bersa, keyingisiga o'tiladi (jobs.js).
 *
 * Rejimlar (state.data.engine): auto (standart: Claude, limit chiqsa zaxira) | claude (faqat Claude) | gateway (doim zaxira).
 */
const { PROVIDERS } = require('./providers');
const cliEngines = require('./engines');
// 'openbot': vazifa foydalanuvchining OpenBot agentiga topshiriladi (lib/openbot.js); zaxira shlyuz emas
const CLI_ENGINE_IDS = ['claude', 'antigravity', 'openbot', ...cliEngines.listEngineIds()];

const LIMIT_RE = /(hit your (usage )?limit|usage limit|limit reached|reached (your|the) (usage )?limit|rate[ _-]?limit|too many requests|\b429\b|overloaded|credit balance is too low|exceeded your (current )?quota|quota exceeded|out of (extra )?usage)/i;
// zaxira backend o'zi ishlamayapti (ulanish, kalit, model yo'q): keyingi backendga o'tish uchun belgi
const BACKEND_ERR_RE = /(API Error: ?[45]\d\d|unavailable for free|ECONNREFUSED|ECONNRESET|fetch failed|connection (error|refused)|unauthorized|invalid api key|authentication|model.{0,40}(not found|does not exist|not available)|\b50[234]\b|bad gateway|service unavailable|insufficient (balance|quota))/i;

function createGateway({ cfg, state, log = console }) {
  const d = () => state.data;

  // antigravity: agentlar Google Antigravity CLI'da (jobs.js), shlyuz faqat u yiqilsa
  const knownEngines = [...new Set(['auto', 'gateway', ...CLI_ENGINE_IDS, 'omniroute', 'openrouter', 'openai', 'deepseek', 'groq', 'gemini'])];
  const engine = () => (knownEngines.includes(d().engine) ? d().engine : 'auto');

  /** Sozlangan zaxira agent-backendlar (tartib bo'yicha). */
  function backends() {
    let list = [];
    if (cfg.GATEWAY_API_KEY && cfg.GATEWAY_MODEL) {
      list.push({ id: 'omniroute', name: 'OmniRoute', url: cfg.GATEWAY_URL, token: cfg.GATEWAY_API_KEY, model: cfg.GATEWAY_MODEL, small: cfg.GATEWAY_CHAT_MODEL || cfg.GATEWAY_MODEL });
    }
    for (const p of PROVIDERS) {
      if (!p.agent || !cfg[p.keyEnv]) continue;
      const m = (p.agent.modelEnv && cfg[p.agent.modelEnv]) || (p.id === 'openrouter' && d().orAgentModel) || p.agent.model;
      list.push({ id: p.id, name: p.name, url: p.agent.base, token: cfg[p.keyEnv], model: m, small: m });
    }
    const currentEng = engine();
    if (currentEng !== 'auto' && currentEng !== 'gateway' && !CLI_ENGINE_IDS.includes(currentEng)) {
      const idx = list.findIndex((b) => b.id === currentEng);
      if (idx > 0) {
        const [target] = list.splice(idx, 1);
        list.unshift(target);
      }
    }
    return list;
  }
  const count = () => backends().length;
  const enabled = () => count() > 0;
  const at = (i = 0) => backends()[Math.min(Math.max(0, i), Math.max(0, count() - 1))] || null;
  const limitedUntil = () => Number(d().gwLimitedUntil) || 0;
  const isLimited = () => limitedUntil() > Date.now();

  function setEngine(e) {
    const val = String(e || '').toLowerCase();
    d().engine = knownEngines.includes(val) ? val : 'auto';
    state.save();
  }

  /** Claude limiti aniqlandi: keyingi GATEWAY_RETRY_MIN daqiqa ishlar zaxirada boshlanadi. */
  function markLimited(reason = '') {
    d().gwLimitedUntil = Date.now() + cfg.GATEWAY_RETRY_MIN * 60000;
    d().gwLastSwitch = { at: Date.now(), reason: String(reason).slice(0, 160) };
    state.save();
    log.warn?.(`Claude limiti: zaxira backendga o'tildi (${cfg.GATEWAY_RETRY_MIN} daq). ${reason}`);
  }
  function clearLimit() { d().gwLimitedUntil = 0; state.save(); }

  /** Ish zaxirada boshlansinmi? */
  // Panelda tanlangan dvigatel (masalan «openai») sozlanmagan bo'lsa, «auto» deb hisoblanadi: aks holda har ish ishlamaydigan backendga ketib, xato berar edi
  const effEngine = () => {
    const e = engine();
    if (e === 'auto' || e === 'gateway' || CLI_ENGINE_IDS.includes(e)) return e;
    return backends().some((b) => b.id === e) ? e : 'auto';
  };
  const shouldUse = () => enabled() && (effEngine() === 'gateway' || (effEngine() !== 'auto' && !CLI_ENGINE_IDS.includes(effEngine())) || (effEngine() === 'auto' && isLimited()));
  /** Claude yiqilsa zaxiraga o'tish mumkinmi? */
  const canFailover = () => enabled() && effEngine() !== 'claude';
  /** i-backend ham yiqilsa, keyingisi bormi? */
  const hasNext = (i = 0) => i + 1 < count();

  const isLimitText = (s) => LIMIT_RE.test(String(s || ''));
  const isBackendError = (s) => BACKEND_ERR_RE.test(String(s || ''));

  /** `claude` jarayoni uchun qo'shimcha muhit. Kalit faqat zaxira ishda beriladi. */
  function env(i = 0) {
    const b = at(i);
    if (!b) return {};
    return {
      ANTHROPIC_BASE_URL: b.url,
      ANTHROPIC_AUTH_TOKEN: b.token,
      ANTHROPIC_API_KEY: '',
      ANTHROPIC_MODEL: b.model,
      ANTHROPIC_DEFAULT_OPUS_MODEL: b.model,
      ANTHROPIC_DEFAULT_SONNET_MODEL: b.model,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: b.small,
      CLAUDE_CODE_SUBAGENT_MODEL: b.model,
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: '150000', // noma'lum model uchun Claude Code 200K deb hisoblaydi: ancha oldin siqamiz
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    };
  }
  const model = (i = 0) => at(i)?.model || '';
  const nameOf = (i = 0) => at(i)?.name || '';

  let cache = { at: 0, v: null };
  /** OmniRoute ishlayaptimi va modellar ro'yxati. { ok, reason, models:[...], modelOk } */
  async function check({ force = false } = {}) {
    if (!cfg.GATEWAY_API_KEY) return { ok: false, reason: 'kalit yo\'q (Sozlamalar → AI va kalitlar)', models: [] };
    if (!force && cache.v && Date.now() - cache.at < 30000) return cache.v;
    let v;
    try {
      const res = await fetch(`${cfg.GATEWAY_URL}/v1/models`, { headers: { authorization: `Bearer ${cfg.GATEWAY_API_KEY}` }, signal: AbortSignal.timeout(6000) });
      if (res.status === 401 || res.status === 403) v = { ok: false, reason: 'kalit qabul qilinmadi (OmniRoute → API Keys)', models: [] };
      else if (!res.ok) v = { ok: false, reason: `HTTP ${res.status}`, models: [] };
      else {
        const j = await res.json().catch(() => ({}));
        const models = (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean);
        v = { ok: true, models, modelOk: !cfg.GATEWAY_MODEL || models.includes(cfg.GATEWAY_MODEL) };
      }
    } catch (e) { v = { ok: false, reason: `shlyuz javob bermayapti (${cfg.GATEWAY_URL}): ${e.cause?.code || e.message}`, models: [] }; }
    cache = { at: Date.now(), v };
    return v;
  }

  function status() {
    const b = backends();
    return {
      enabled: enabled(), engine: engine(), limited: isLimited(), limitedUntil: limitedUntil(),
      model: b[0]?.model || '', url: b[0]?.url || cfg.GATEWAY_URL, backends: b.map((x) => ({ id: x.id, name: x.name, model: x.model })),
      lastSwitch: d().gwLastSwitch || null,
    };
  }

  /**
   * OpenRouter'da hozir HAQIQATAN tekin va vositalarni (tools) qo'llaydigan modelni topadi (nomlar tez-tez o'zgaradi:
   * `qwen/qwen3-coder:free` «unavailable for free» bo'lib qolgan edi). Natija state'da saqlanadi.
   */
  async function refreshFreeAgentModel() {
    if (!cfg.OPENROUTER_API_KEY || cfg.OPENROUTER_AGENT_MODEL) return d().orAgentModel || '';
    try {
      const res = await fetch(`${cfg.OPENROUTER_API_BASE}/models`, { signal: AbortSignal.timeout(15000) });
      const j = await res.json();
      const free = (j.data || []).filter((m) => m.pricing && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0 && (m.supported_parameters || []).includes('tools'));
      const rank = (id) => (/coder/.test(id) ? 0 : /gpt-oss-120b|glm|kimi|deepseek|qwen3/.test(id) ? 1 : /llama-3\.3|gemma|mistral/.test(id) ? 2 : 3);
      free.sort((a, b) => rank(a.id) - rank(b.id) || (b.context_length || 0) - (a.context_length || 0));
      if (free[0]) { d().orAgentModel = free[0].id; state.save(); log.info?.(`OpenRouter tekin agent modeli: ${free[0].id}`); }
    } catch (e) { log.warn?.(`OpenRouter modellari olinmadi: ${e.message}`); }
    return d().orAgentModel || '';
  }

  return { enabled, engine, setEngine, isLimited, markLimited, clearLimit, shouldUse, canFailover, hasNext, count, isLimitText, isBackendError, env, model, nameOf, backends, check, status, refreshFreeAgentModel };
}

module.exports = { createGateway, LIMIT_RE };
