'use strict';

/**
 * Renderer bilan ishlaydigan .env API uchun alohida siyosat.
 * Ichki bot proceslari .env ni to'g'ridan-to'g'ri o'qiy oladi; renderer esa
 * maxfiy qiymatlarni deyil, faqat ularning mavjudlik holatini oladi.
 */
const PUBLIC_ENV_KEYS = [
  'OWNER_ID', 'OWNER_NAME', 'TG_API_ID', 'AI_ENGINE',
  'DEFAULT_MODE', 'PERMISSION_MODE', 'FULL_MODE_MINUTES', 'JOB_TIMEOUT_MIN',
  'MAX_QUEUE', 'DAILY_BUDGET_USD', 'MAX_BUDGET_USD', 'CHATBOT', 'SMART_ROUTING',
  'ROUTE_DEFAULT', 'VOICE_CONFIRM', 'CALL_ENABLED', 'CALL_LIVE', 'STT_PROVIDER',
  'STT_LANGUAGE', 'TTS_ENGINE', 'TTS_VOICE', 'VOICE_REPLY', 'CALL_LLM',
  'OBSIDIAN_VAULT', 'PANEL_ENABLED', 'PANEL_PORT', 'NOTIFY_STRANGERS',
  'TELEMETRY', 'TELEMETRY_SHARE_NAME', 'TELEMETRY_SHARE_TASKS', 'SETUP_DONE',
  'AGY_BIN', 'AGY_DIR', 'CLAUDE_BIN', 'CLAUDE_DIR',
  'INSTAGRAM_BUSINESS_ACCOUNT_ID', 'INSTAGRAM_APP_ID', 'INSTAGRAM_GRAPH_VERSION',
  'INSTAGRAM_AUTH_MODE', 'INSTAGRAM_OAUTH_REDIRECT_URI', 'INSTAGRAM_CONFIG_ID',
  'INSTAGRAM_OAUTH_SCOPES', 'INSTAGRAM_CLIENT_BUSINESS_ID', 'INSTAGRAM_SYSTEM_USER_ID',
  'INSTAGRAM_TOKEN_EXPIRES_AT', 'INSTAGRAM_TOKEN_UPDATED_AT',
];

const SECRET_ENV_KEYS = [
  'TELEGRAM_BOT_TOKEN', 'TG_API_HASH', 'PANEL_TOKEN', 'CALL_SECRET',
  'GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'OPENAI_API_KEY',
  'ELEVENLABS_API_KEY', 'ZAI_API_KEY', 'DEEPSEEK_API_KEY', 'MOONSHOT_API_KEY',
  'CEREBRAS_API_KEY', 'MISTRAL_API_KEY', 'GITHUB_MODELS_TOKEN', 'SAMBANOVA_API_KEY',
  'NVIDIA_API_KEY', 'HF_TOKEN', 'COHERE_API_KEY', 'AISHA_API_KEY', 'GATEWAY_API_KEY',
  'LICENSE_KEY', 'INSTAGRAM_ACCESS_TOKEN', 'INSTAGRAM_APP_SECRET',
];

const ALLOWED_ENV_KEYS = new Set([...PUBLIC_ENV_KEYS, ...SECRET_ENV_KEYS]);
const SECRET_KEY_SET = new Set(SECRET_ENV_KEYS);

function parseEnv(raw) {
  const vars = Object.create(null);
  if (typeof raw !== 'string') return vars;
  for (let line of raw.split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(i + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    vars[key] = value;
  }
  return vars;
}

function secretPresence(vars) {
  const out = {};
  for (const key of SECRET_ENV_KEYS) out[key] = vars && vars[key] ? 'set' : '';
  return out;
}

/** FaqatAllowlistdan o'tgan openqiymatlar va maxfiy presence belgilar. */
function publicEnvView(vars) {
  const values = {};
  for (const key of PUBLIC_ENV_KEYS) {
    if (vars && vars[key] !== undefined) values[key] = String(vars[key]);
  }
  return { vars: values, secrets: secretPresence(vars || {}) };
}

function cleanValue(value) {
  return String(value == null ? '' : value).replace(/[\r\n]/g, '').trim();
}

/**
 * IPC orqali yuborilgan updatesni tekshiradi. Ruxsat berilmagan kalit butun
 * so'rovni rad etadi; maxfiy maydon bo'sh yoki "set" bo'lsa eski qiymat saqlanadi.
 */
function sanitizeEnvUpdates(input) {
  const updates = {};
  const rejected = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { updates, rejected: ['<payload>'] };
  }
  for (const [key, value] of Object.entries(input)) {
    if (!ALLOWED_ENV_KEYS.has(key)) {
      rejected.push(key);
      continue;
    }
    const cleaned = cleanValue(value);
    if (SECRET_KEY_SET.has(key) && (!cleaned || cleaned === 'set')) continue;
    updates[key] = cleaned;
  }
  return { updates, rejected };
}

const ENV_SECTIONS = [
  {
    title: '# --- 1. Telegram Bot Parametrlari ---',
    keys: ['TELEGRAM_BOT_TOKEN', 'OWNER_ID', 'TG_API_ID', 'TG_API_HASH'],
  },
  {
    title: '# --- 2. Ruxsat va Xavfsizlik Rejimi ---',
    keys: ['DEFAULT_MODE', 'PERMISSION_MODE', 'FULL_MODE_MINUTES', 'JOB_TIMEOUT_MIN', 'PANEL_PORT', 'PANEL_TOKEN'],
  },
  {
    title: '# --- 3. Sun\'iy Intellekt (AI) Modellar Kalitlari ---',
    keys: [
      'GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY',
      'CEREBRAS_API_KEY', 'SAMBANOVA_API_KEY', 'GITHUB_MODELS_TOKEN', 'HF_TOKEN',
      'ZAI_API_KEY', 'COHERE_API_KEY', 'MOONSHOT_API_KEY', 'AISHA_API_KEY',
    ],
  },
  {
    title: '# --- 4. Ovoz va Nutq Dvigateli (STT / TTS) ---',
    keys: ['STT_PROVIDER', 'TTS_ENGINE', 'TTS_VOICE', 'VOICE_REPLY', 'CALL_LLM', 'CALL_ENABLED', 'CALL_SECRET'],
  },
  {
    title: '# --- 5. Tizim va Xotira (Obsidian) ---',
    keys: ['OBSIDIAN_VAULT'],
  },
  {
    title: '# --- 6. Avtomatlashtirish va Byudjet ---',
    keys: ['ROUTE_DEFAULT', 'CHATBOT', 'SMART_ROUTING', 'VOICE_CONFIRM', 'MAX_QUEUE', 'DAILY_BUDGET_USD', 'MAX_BUDGET_USD'],
  },
  {
    title: '# --- 7. Agent Hisobi (Telegram akkaunt) ---',
    keys: ['NOTIFY_STRANGERS', 'CALL_LIVE'],
  },
  {
    title: '# --- 8. Instagram Graph API ---',
    keys: [
      'INSTAGRAM_AUTH_MODE', 'INSTAGRAM_ACCESS_TOKEN', 'INSTAGRAM_BUSINESS_ACCOUNT_ID',
      'INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET', 'INSTAGRAM_OAUTH_REDIRECT_URI',
      'INSTAGRAM_CONFIG_ID', 'INSTAGRAM_OAUTH_SCOPES', 'INSTAGRAM_GRAPH_VERSION',
      'INSTAGRAM_TOKEN_EXPIRES_AT', 'INSTAGRAM_TOKEN_UPDATED_AT',
      'INSTAGRAM_CLIENT_BUSINESS_ID', 'INSTAGRAM_SYSTEM_USER_ID',
    ],
  },
];

/**
 * .env faylini yangilaydi. Eski maxfiy .bak nusxasi yaratilmaydi.
 * Qayta yozilgan faylda mavjud bo'lmagan/custom kalitlar saqlanib qolishi mumkin,
 * ammo yangi updates faqat explicit allowlist orqali kirishi kerak.
 */
function writeEnvFile(envFile, input = {}) {
  const fs = require('fs');
  const path = require('path');
  const parsed = sanitizeEnvUpdates(input);
  if (parsed.rejected.length) {
    return { ok: false, error: 'Ruxsat berilmagan .env kalitlari', rejected: parsed.rejected };
  }
  const updates = parsed.updates;
  const raw = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  const currentVars = parseEnv(raw);
  const merged = { ...currentVars, ...updates };
  const handledKeys = new Set();
  const outLines = [
    '# ==============================================================================',
    '# Makhsudov Agents - Konfiguratsiya Fayli (.env)',
    '# ==============================================================================',
    '',
  ];
  for (const section of ENV_SECTIONS) {
    outLines.push(section.title);
    for (const key of section.keys) {
      handledKeys.add(key);
      if (merged[key] === undefined) continue;
      outLines.push(`${key}=${String(merged[key]).replace(/[\r\n]/g, '')}`);
    }
    outLines.push('');
  }
  const extraKeys = Object.keys(merged).filter((key) => !handledKeys.has(key) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key));
  if (extraKeys.length) {
    outLines.push('# --- Boshqa Sozlamalar ---');
    for (const key of extraKeys) outLines.push(`${key}=${String(merged[key]).replace(/[\r\n]/g, '')}`);
    outLines.push('');
  }
  fs.mkdirSync(path.dirname(envFile), { recursive: true });
  fs.writeFileSync(envFile, outLines.join('\n').trim() + '\n', { encoding: 'utf8', mode: 0o600 });
  try { fs.chmodSync(envFile, 0o600); } catch { /* Windows'da ACL režimi limited bo'lishi mumkin */ }
  return { ok: true, path: envFile, secrets: secretPresence(merged) };
}

module.exports = {
  PUBLIC_ENV_KEYS,
  SECRET_ENV_KEYS,
  ALLOWED_ENV_KEYS,
  parseEnv,
  secretPresence,
  publicEnvView,
  sanitizeEnvUpdates,
  writeEnvFile,
};
