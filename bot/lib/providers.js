'use strict';
/**
 * Tekin (yoki arzon) AI provayderlar katalogi. Hammasi OpenAI-mos /chat/completions (Gemini va OmniRoute alohida ishlanadi).
 * Har provayder: kalit .env da `keyEnv` nomi bilan; model avtomatik tanlanadi (ro'yxatdan `prefs` bo'yicha) yoki `defaultModel`.
 * `agent` bo'lsa, Claude Code ham shu provayder orqali ishlay oladi (Anthropic-mos manzil): Claude limiti tugaganda zaxira agent.
 *
 * Model nomlari tez-tez o'zgaradi: shuning uchun imkon bo'lsa /models ro'yxatidan tanlanadi, nom `*_MODEL` bilan majburlanadi.
 */
const NO_CHAT = /whisper|guard|safeguard|orpheus|tts|embed|rerank|moderation|image|vision-only|allam/i;

const PROVIDERS = [
  {
    id: 'openrouter', name: 'OpenRouter', keyEnv: 'OPENROUTER_API_KEY', base: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free', modelEnv: 'OPENROUTER_MODEL', headers: { 'x-title': 'Makhsudov Agents' },
    signup: 'https://openrouter.ai/keys', note: 'tekin «:free» modellar (qwen/qwen3-coder:free, deepseek-r1:free, llama-3.3-70b:free)',
    agent: { base: 'https://openrouter.ai/api', model: 'qwen/qwen3-coder:free', modelEnv: 'OPENROUTER_AGENT_MODEL' },
  },
  {
    id: 'groq', name: 'Groq', keyEnv: 'GROQ_API_KEY', baseEnv: 'GROQ_API_BASE', base: 'https://api.groq.com/openai/v1', modelEnv: 'GROQ_CHAT_MODEL',
    list: true, exclude: NO_CHAT, prefs: [/gpt-oss-120b/, /llama.*(70b|versatile)/i, /qwen/i, /gpt-oss-20b/],
    extra: (m) => (/gpt-oss/.test(m) ? { reasoning_effort: 'low' } : {}),
    signup: 'https://console.groq.com/keys', note: 'tekin, ultra-tezkor (Llama-3.3-70b, Qwen)',
  },
  {
    id: 'cerebras', name: 'Cerebras', keyEnv: 'CEREBRAS_API_KEY', base: 'https://api.cerebras.ai/v1', modelEnv: 'CEREBRAS_MODEL',
    list: true, exclude: NO_CHAT, prefs: [/gpt-oss-120b/, /qwen-3-235b/i, /llama.*70b/i, /qwen/i], defaultModel: 'gpt-oss-120b',
    extra: (m) => (/gpt-oss/.test(m) ? { reasoning_effort: 'low' } : {}),
    signup: 'https://cloud.cerebras.ai', note: 'tekin, eng tezlardan',
  },
  {
    id: 'sambanova', name: 'SambaNova', keyEnv: 'SAMBANOVA_API_KEY', base: 'https://api.sambanova.ai/v1', modelEnv: 'SAMBANOVA_MODEL',
    list: true, exclude: NO_CHAT, prefs: [/gpt-oss-120b/, /DeepSeek-V3/i, /Llama-3\.3-70B/i, /Qwen/i], defaultModel: 'Meta-Llama-3.3-70B-Instruct',
    signup: 'https://cloud.sambanova.ai', note: 'tekin tarif',
  },
  {
    id: 'mistral', name: 'Mistral', keyEnv: 'MISTRAL_API_KEY', base: 'https://api.mistral.ai/v1', modelEnv: 'MISTRAL_MODEL', defaultModel: 'mistral-small-latest',
    signup: 'https://console.mistral.ai/api-keys', note: 'tekin «Experiment» tarif',
  },
  {
    id: 'github', name: 'GitHub Models', keyEnv: 'GITHUB_MODELS_TOKEN', base: 'https://models.github.ai/inference', modelEnv: 'GITHUB_MODELS_MODEL', defaultModel: 'openai/gpt-4.1-mini',
    signup: 'https://github.com/settings/personal-access-tokens (ruxsat: Models → read)', note: 'GitHub akkauntingiz bilan tekin (kunlik limit)',
  },
  {
    id: 'nvidia', name: 'NVIDIA NIM', keyEnv: 'NVIDIA_API_KEY', base: 'https://integrate.api.nvidia.com/v1', modelEnv: 'NVIDIA_MODEL',
    list: true, exclude: NO_CHAT, prefs: [/llama-3\.3-70b/i, /nemotron/i, /deepseek/i, /qwen/i], defaultModel: 'meta/llama-3.3-70b-instruct',
    signup: 'https://build.nvidia.com', note: 'tekin kreditlar',
  },
  {
    id: 'huggingface', name: 'Hugging Face', keyEnv: 'HF_TOKEN', base: 'https://router.huggingface.co/v1', modelEnv: 'HF_MODEL', defaultModel: 'openai/gpt-oss-120b',
    signup: 'https://huggingface.co/settings/tokens', note: 'oylik tekin kredit',
  },
  {
    id: 'zai', name: 'Z.ai (GLM)', keyEnv: 'ZAI_API_KEY', base: 'https://api.z.ai/api/paas/v4', modelEnv: 'ZAI_MODEL', defaultModel: 'glm-4.5-flash',
    signup: 'https://z.ai/manage-apikey/apikey-list', note: 'GLM «flash» modellari tekin',
    agent: { base: 'https://api.z.ai/api/anthropic', model: 'glm-4.6', modelEnv: 'ZAI_AGENT_MODEL' },
  },
  {
    id: 'cohere', name: 'Cohere', keyEnv: 'COHERE_API_KEY', base: 'https://api.cohere.ai/compatibility/v1', modelEnv: 'COHERE_MODEL', defaultModel: 'command-a-03-2025',
    signup: 'https://dashboard.cohere.com/api-keys', note: 'sinov kaliti tekin',
  },
  {
    id: 'deepseek', name: 'DeepSeek', keyEnv: 'DEEPSEEK_API_KEY', base: 'https://api.deepseek.com/v1', modelEnv: 'DEEPSEEK_MODEL', defaultModel: 'deepseek-chat',
    signup: 'https://platform.deepseek.com/api_keys', note: 'tekin emas, lekin juda arzon',
    agent: { base: 'https://api.deepseek.com/anthropic', model: 'deepseek-chat', modelEnv: 'DEEPSEEK_AGENT_MODEL' },
  },
  {
    id: 'moonshot', name: 'Kimi (Moonshot)', keyEnv: 'MOONSHOT_API_KEY', base: 'https://api.moonshot.ai/v1', modelEnv: 'MOONSHOT_MODEL', defaultModel: 'kimi-k2-turbo-preview',
    signup: 'https://platform.moonshot.ai/console/api-keys', note: 'arzon (tekin emas)',
    agent: { base: 'https://api.moonshot.ai/anthropic', model: 'kimi-k2-turbo-preview', modelEnv: 'MOONSHOT_AGENT_MODEL' },
  },
];

/** Kalitsiz tekin xizmatlar (oxirgi zaxira; sifati va barqarorligi kafolatlanmaydi). FREE_KEYLESS=0 bilan o'chiriladi. */
const KEYLESS = [
  { id: 'pollinations', name: 'Pollinations (kalitsiz)', base: 'https://text.pollinations.ai/openai', defaultModel: 'openai', note: 'kalit shart emas' },
  { id: 'llm7', name: 'LLM7 (kalitsiz)', base: 'https://api.llm7.io/v1', list: true, exclude: NO_CHAT, prefs: [/gpt-4o/i, /llama.*70b/i, /qwen/i, /deepseek/i], defaultModel: 'gpt-4o-mini', note: 'kalit shart emas' },
];

/** Ro'yxatdan ustuvorlik bo'yicha chat modelini tanlaydi. */
function pickByPrefs(ids, prefs = [], exclude = NO_CHAT) {
  const ok = (ids || []).filter((id) => !exclude.test(id));
  const rank = (id) => { const i = prefs.findIndex((r) => r.test(id)); return i < 0 ? 99 : i; };
  return [...ok].sort((a, b) => rank(a) - rank(b))[0] || '';
}

module.exports = { PROVIDERS, KEYLESS, NO_CHAT, pickByPrefs };
