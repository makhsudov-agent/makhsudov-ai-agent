'use strict';
/**
 * Sozlamalar: bot/.env (yoki BOT_ENV_FILE) dan o'qiladi, process.env ustun turadi.
 * Sinovlar uchun yo'llarni BOT_* o'zgaruvchilari bilan almashtirish mumkin.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BOT_DIR = path.resolve(__dirname, '..');
// BOT_ROOT_DIR: o'rnatilgan dasturda agentlar ishlaydigan yoziladigan papka (userData/workspace)
const ROOT = path.resolve(process.env.BOT_ROOT_DIR || path.resolve(BOT_DIR, '..'));
const ENV_FILE = process.env.BOT_ENV_FILE || path.join(BOT_DIR, '.env');

function loadEnv(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return; }
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadEnv(ENV_FILE);

const str = (k, d = '') => String(process.env[k] ?? d).trim();
const num = (k, d) => {
  const v = process.env[k];
  if (v === undefined || v === '') return d;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

const PROJECTS_DIR = path.resolve(str('BOT_PROJECTS_DIR') || path.join(ROOT, 'projects'));
const DATA_DIR = path.resolve(str('BOT_DATA_DIR') || path.join(BOT_DIR, 'data'));
/**
 * Python muhiti: avval repo ichidagi (install.ps1 yaratadi), bo'lmasa dastur sozlashi yaratgan umumiy muhit.
 * O'rnatilgan dasturda papka faqat o'qish uchun, shuning uchun muhit foydalanuvchi ma'lumotlari yonida turadi.
 */
function venvPython(part) {
  const tail = process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  const own = path.join(BOT_DIR, part, '.venv', ...tail);
  const shared = path.join(DATA_DIR, 'py', '.venv', ...tail);
  try { if (!fs.existsSync(own) && fs.existsSync(shared)) return shared; } catch { /* standart yo'l */ }
  return own;
}
const DESKTOP_CONFIRM_FILE = path.resolve(str('DESKTOP_CONFIRM_FILE') || path.join(DATA_DIR, 'desktop-confirm.token'));

function desktopConfirmToken() {
  const direct = str('DESKTOP_CONFIRM_TOKEN');
  if (direct) return direct;
  try {
    const value = fs.readFileSync(DESKTOP_CONFIRM_FILE, 'utf8').trim();
    return /^[0-9a-f]{64}$/.test(value) ? value : '';
  } catch { return ''; }
}

function parseJsonArray(v, objects = false) {
  if (!v) return [];
  try { const a = JSON.parse(v); return Array.isArray(a) ? (objects ? a.filter((x) => x && typeof x === 'object') : a.map(String)) : []; } catch { return []; }
}

const cfg = {
  ROOT, BOT_DIR, ENV_FILE, PROJECTS_DIR, DATA_DIR,
  INBOX_DIR: path.join(PROJECTS_DIR, '_inbox'),
  OUTBOX_DIR: path.resolve(str('BOT_OUTBOX_DIR') || path.join(ROOT, '.outbox')),
  LOG_DIR: path.resolve(str('BOT_LOG_DIR') || path.join(BOT_DIR, 'logs')),
  TMP_DIR: path.join(DATA_DIR, 'tmp'),
  STATE_FILE: path.resolve(str('STATE_FILE') || path.join(BOT_DIR, 'state.json')),
  RAW_LOG: str('BOT_RAW_LOG'), // nosozlik tekshirish: claude'ning xom stream-json chiqishini faylga yozadi (sirlar bo'lishi mumkin!)
  HISTORY_FILE: path.join(DATA_DIR, 'history.json'),
  BUDGET_FILE: path.join(DATA_DIR, 'budget.json'),
  LOCK_FILE: path.join(DATA_DIR, 'bot.lock'),

  TOKEN: str('TELEGRAM_BOT_TOKEN'),
  OWNER_ID: num('OWNER_ID', 0),
  API_BASE: str('TELEGRAM_API_BASE') || 'https://api.telegram.org',

  CLAUDE_BIN: str('CLAUDE_BIN') || findClaudeBin(),
  PREFIX_ARGS: parseJsonArray(str('CLAUDE_PREFIX_ARGS')),
  // 1 = Claude Code tayyor deb hisoblansin, 0 = yo'q (tekshiruvsiz). Bo'sh: ~/.claude/.credentials.json yoki API kalit bo'yicha
  CLAUDE_READY: str('CLAUDE_READY'),
  // Google Antigravity CLI (tekin agent dvigateli): bo'sh = avtomatik topiladi (%LOCALAPPDATA%\\agy\\bin\\agy.exe)
  AGY_BIN: str('AGY_BIN'),
  AGY_PREFIX_ARGS: parseJsonArray(str('AGY_PREFIX_ARGS')),
  AGY_MODEL: str('AGY_MODEL'),
  // OpenBot (openbot.run): vazifani foydalanuvchining OpenBot agentiga topshirish. Agent ID yoki ismi;
  // bo'sh = «Local scripts» yoqilgan yagona agent (yoki Sozlamalarda tanlangani). Papka bo'sh = OpenBot profili/automation
  OPENBOT_AGENT: str('OPENBOT_AGENT'),
  OPENBOT_AUTOMATION_DIR: str('OPENBOT_AUTOMATION_DIR'),
  MODEL: str('CLAUDE_MODEL'),
  // "to'liq" rejimda ishlatiladigan permission-mode (eski PERMISSION_MODE ham shu)
  FULL_PERMISSION_MODE: str('PERMISSION_MODE') || 'bypassPermissions',
  DEFAULT_MODE: str('DEFAULT_MODE').toLowerCase().startsWith('t') ? 'full' : 'safe',
  FULL_MODE_MINUTES: num('FULL_MODE_MINUTES', 60),

  CHAT_MODEL: str('CHAT_MODEL'),                       // suhbat agenti uchun tezkor model (bo'sh = umumiy model)
  CHAT_TIMEOUT_MS: num('CHAT_TIMEOUT_SEC', 120) * 1000,
  CHAT_MAX_BUDGET_USD: num('CHAT_MAX_BUDGET_USD', 0.3),
  JOB_TIMEOUT_MS: (num('JOB_TIMEOUT_MIN', 90) || 90) * 60000,
  RESUME_FAIL_WINDOW_MS: num('RESUME_FAIL_WINDOW_MS', 90000),
  MAX_QUEUE: num('MAX_QUEUE', 5),
  SESSION_RESET_USD: num('SESSION_RESET_USD', 6), // suhbat jami shundan oshsa va kesh sovigan bo'lsa yangi suhbat (0 = o'chiq)
  SESSION_IDLE_MIN: num('SESSION_IDLE_MIN', 5),   // Claude keshi ~5 daqiqada soviydi: shundan keyin uzun kontekstni qayta yozish qimmat
  SMART_ROUTING: str('SMART_ROUTING') !== '0',    // oddiy savollar jamoaga emas, arzon suhbat agentiga ketadi
  // 3 rejim: auto = oddiy gap chatbotga, «bu senga vazifa» jamoaga, hisob buyrug'i hisobga. team = avvalgidek hammasi jamoaga.
  ROUTE_DEFAULT: ['auto', 'chat', 'team', 'account'].includes(str('ROUTE_DEFAULT').toLowerCase()) ? str('ROUTE_DEFAULT').toLowerCase() : 'auto',
  CHATBOT: str('CHATBOT') !== '0',                 // 0 = tezkor chatbot o'chiq (savollar Claude suhbat agentiga)
  CHATBOT_TIMEOUT_MS: num('CHATBOT_TIMEOUT_MS', 25000),
  CHATBOT_HEDGE_MS: num('CHATBOT_HEDGE_MS', 2500),   // shuncha ms da javob bo'lmasa keyingi AI parallel boshlanadi (0 = ketma-ket)
  HEARTBEAT_MS: num('HEARTBEAT_MS', 5 * 60000),
  STALE_MESSAGE_SEC: 600,

  MAX_FILE_BYTES: 45 * 1024 * 1024,          // Telegram bot yuborish limiti ~50 MB
  MAX_UPLOAD_BYTES: num('MAX_UPLOAD_MB', 20) * 1024 * 1024, // Telegram bot yuklab olish limiti 20 MB
  MAX_AUDIO_SEC: num('MAX_AUDIO_SEC', 600),
  AGGREGATE_MS: num('AGGREGATE_MS', 2000),
  PENDING_TTL_MS: num('PENDING_TTL_MIN', 15) * 60000,
  // Telegram tahrirlash limiti sababli kamida 2 soniya (faqat sinov rejimida kamaytirish mumkin)
  STATUS_EDIT_MS: Math.max(str('BOT_TEST') === '1' ? 0 : 2000, num('STATUS_EDIT_MS', 2500)),

  STT_PROVIDER: (str('STT_PROVIDER') || 'gemini').toLowerCase(), // ovoz faqat Gemini (Groq faqat matnli vazifalar uchun: lib/llm.js)
  STT_LANGUAGE: str('STT_LANGUAGE') || 'uz',
  STT_MODEL: str('STT_MODEL'),
  GROQ_API_KEY: str('GROQ_API_KEY'),
  GROQ_API_BASE: str('GROQ_API_BASE') || 'https://api.groq.com/openai/v1',
  OPENAI_API_KEY: str('OPENAI_API_KEY'),
  OPENAI_API_BASE: str('OPENAI_API_BASE') || 'https://api.openai.com/v1',
  GEMINI_API_KEY: str('GEMINI_API_KEY'),
  GEMINI_API_BASE: str('GEMINI_API_BASE') || 'https://generativelanguage.googleapis.com/v1beta',
  GEMINI_MODEL: str('GEMINI_MODEL'), // bo'sh = avtomatik: kalit bilan mavjud eng yangi "flash" model tanlanadi (lib/gemini.js)
  ELEVENLABS_API_KEY: str('ELEVENLABS_API_KEY'),
  ELEVENLABS_API_BASE: str('ELEVENLABS_API_BASE') || 'https://api.elevenlabs.io/v1',
  WHISPER_BIN: str('WHISPER_BIN'),
  WHISPER_MODEL: str('WHISPER_MODEL'),
  FFMPEG_BIN: str('FFMPEG_BIN') || 'ffmpeg',
  VOICE_CONFIRM: str('VOICE_CONFIRM').toLowerCase() === 'auto' ? 'auto' : 'ask',
  VOICE_AUTO_CONFIDENCE: num('VOICE_AUTO_CONFIDENCE', 0.85),
  VOICE_AUTO_MAXCHARS: num('VOICE_AUTO_MAXCHARS', 300),

  // Ovozli javob (TTS): edge-tts (bepul, uz-UZ-MadinaNeural / uz-UZ-SardorNeural). off = o'chiq.
  TTS_PROVIDER: (str('TTS_PROVIDER') || 'edge').toLowerCase() === 'off' ? 'off' : (str('TTS_CMD') ? 'custom' : 'edge'),
  TTS_VOICE: str('TTS_VOICE') || 'uz-UZ-MadinaNeural',
  TTS_RATE: str('TTS_RATE') || '+0%',
  TTS_MAX_CHARS: num('TTS_MAX_CHARS', 700),
  TTS_PYTHON: str('TTS_PYTHON') || venvPython('tts'),
  TTS_CMD: parseJsonArray(str('TTS_CMD')),
  // auto = ovozli vazifaga ovozli javob ham; on = doim; off = hech qachon
  VOICE_REPLY: ['on', 'off'].includes(str('VOICE_REPLY').toLowerCase()) ? str('VOICE_REPLY').toLowerCase() : 'auto',

  // Ovoz dvigateli: edge (standart, bepul) | gemini (bepul kalit, tabiiyroq, sekinroq) | aisha (o'zbek, pullik). Xatoda edge'ga qaytadi.
  TTS_ENGINE: ['edge', 'gemini', 'aisha'].includes(str('TTS_ENGINE').toLowerCase()) ? str('TTS_ENGINE').toLowerCase() : 'edge',
  CALL_TTS_ENGINE: str('CALL_TTS_ENGINE').toLowerCase(), // bo'sh = TTS_ENGINE bilan bir xil
  GEMINI_TTS_VOICE: str('GEMINI_TTS_VOICE') || 'Aoede',
  VOICE_AOEDE: str('VOICE_AOEDE') !== '0',               // bir martalik: Gemini «Aoede» ovozini hamma joyga qo'yish (0 = qo'yma)
  GEMINI_TTS_MODEL: str('GEMINI_TTS_MODEL'),            // bo'sh = avtomatik
  AISHA_API_KEY: str('AISHA_API_KEY'),
  AISHA_API_BASE: str('AISHA_API_BASE') || 'https://back.aisha.group',
  AISHA_MOOD: str('AISHA_MOOD') || 'Neutral',

  // Ko'p-AI: Claude limiti tugasa OmniRoute (yoki boshqa OpenAI/Anthropic-mos shlyuz) orqali boshqa modelga o'tish
  GATEWAY_URL: (str('GATEWAY_URL') || 'http://localhost:20128').replace(/\/+$/, ''),
  GATEWAY_API_KEY: str('GATEWAY_API_KEY'),
  GATEWAY_MODEL: str('GATEWAY_MODEL'),             // Claude Code uchun zaxira model/combo (OmniRoute /v1/models dan)
  GATEWAY_CHAT_MODEL: str('GATEWAY_CHAT_MODEL'),   // yengil miya uchun (bo'sh = GATEWAY_MODEL)
  GATEWAY_RETRY_MIN: num('GATEWAY_RETRY_MIN', 30), // limit aniqlangach shuncha daqiqa zaxirada ishlaydi, keyin Claude'ni qayta sinaydi
  OPENROUTER_API_KEY: str('OPENROUTER_API_KEY'),
  OPENROUTER_API_BASE: str('OPENROUTER_API_BASE') || 'https://openrouter.ai/api/v1',
  OPENROUTER_MODEL: str('OPENROUTER_MODEL') || 'openrouter/free',
  GROQ_CHAT_MODEL: str('GROQ_CHAT_MODEL'), // bo'sh = avtomatik (ro'yxatdan eng yaxshi chat modeli)
  LLM_CHAIN: str('LLM_CHAIN'),                      // masalan "gemini,gateway,openrouter,groq"; bo'sh = shu tartib
  LLM_EXTRA: parseJsonArray(str('LLM_EXTRA'), true), // [{"name":"deepseek","base":"https://api.deepseek.com/v1","key":"...","model":"deepseek-chat"}]

  // Obsidian xotirasi: agentlar vault'ni o'qiydi, bot faqat <vault>/Kibriddin/ ga yozadi
  OBSIDIAN_VAULT: str('OBSIDIAN_VAULT'),
  MEMORY_ENABLED: str('MEMORY_ENABLED') !== '0',
  MEMORY_CONTEXT_CHARS: num('MEMORY_CONTEXT_CHARS', 2400),

  // Telegram personal-account credentials used by the registry and sidecars.
  // Keep these explicit instead of relying on incidental process.env inheritance.
  TG_API_ID: str('TG_API_ID'),
  TG_API_HASH: str('TG_API_HASH'),
  CALL_SESSION: str('CALL_SESSION'),
  BRIDGE_SECRET: str('BRIDGE_SECRET'),

  // Qo'ng'iroq (eksperimental): Python sidecar (bot/call) <-> shu bot (lokal ko'prik)
  CALL_ENABLED: str('CALL_ENABLED') === '1',
  CALL_PORT: num('CALL_PORT', 8790),          // sidecar -> bot (ko'prik)
  CALL_SIDECAR_URL: str('CALL_SIDECAR_URL') || 'http://127.0.0.1:8791', // bot -> sidecar
  CALL_SECRET: str('CALL_SECRET'),
  CALL_LLM: str('CALL_LLM') || 'auto',        // auto | gemini | claude
  CALL_GEMINI_MODEL: str('CALL_GEMINI_MODEL'), // bo'sh = avtomatik
  CALL_LIVE: str('CALL_LIVE') !== '0',                // Gemini Live (oqimli, real vaqt) suhbat; o'chiq bo'lsa oddiy VAD->STT->miya->TTS
  CALL_LIVE_MODEL: str('CALL_LIVE_MODEL'),            // bo'sh = avtomatik (gemini-3.8-live ...)
  CALL_LIVE_VOICE: str('CALL_LIVE_VOICE'),            // bo'sh = tanlangan Gemini ovozi (Aoede)
  CALL_LIVE_SILENCE_MS: num('CALL_LIVE_SILENCE_MS', 800), // gap tugaganini aniqlash uchun jimlik (ms)
  CALL_LIVE_START_SENS: str('CALL_LIVE_START_SENS'),  // bo'sh = START_SENSITIVITY_LOW (shovqin agent gapini bo'lmaydi)
  CALL_LIVE_END_SENS: str('CALL_LIVE_END_SENS'),      // bo'sh = END_SENSITIVITY_HIGH
  CALL_TTS_RATE: str('CALL_TTS_RATE') || '-6%', // telefonda sal sekinroq va aniqroq gapiradi
  CALL_REDIAL_MIN: num('CALL_REDIAL_MIN', 10),  // agent o'zi qo'ng'iroq qilganda ikki qo'ng'iroq orasidagi eng kam vaqt
  CALL_GREETING: str('CALL_GREETING') || 'Assalomu alaykum! Men Kibriddin jamoasining yordamchisiman. Sizni eshitaman, gapiring.',
  CALL_MAX_MIN: num('CALL_MAX_MIN', 15),
  CALL_MAX_TURNS: num('CALL_MAX_TURNS', 80),
  // Tezlik (qo'ng'iroq): har bosqichga vaqt chegarasi va zaxiraga parallel o'tish (hedging)
  CALL_STT_TIMEOUT_MS: num('CALL_STT_TIMEOUT_MS', 8000),     // bitta STT provayderiga; oshsa keyingisiga o'tiladi
  CALL_LLM_TIMEOUT_MS: num('CALL_LLM_TIMEOUT_MS', 6000),     // bitta miya provayderiga
  CALL_LLM_HEDGE_MS: num('CALL_LLM_HEDGE_MS', 1800),         // shuncha ichida javob bo'lmasa keyingi provayder parallel ishga tushadi (0 = o'chiq)
  CALL_LLM_PARALLEL: num('CALL_LLM_PARALLEL', 2),            // bir vaqtda eng ko'pi bilan nechta miya so'rovi
  CALL_LLM_DEADLINE_MS: num('CALL_LLM_DEADLINE_MS', 10000),  // miya zanjiri uchun umumiy chegara
  CALL_TTS_LEVEL_DB: num('CALL_TTS_LEVEL_DB', -17),          // javob ovozi balandligi (RMS, dBFS); -17 avvalgi loudnorm (~-16) ga yaqin, cho'qqi -1 dBFS dan oshmaydi

  PANEL_ENABLED: str('PANEL_ENABLED') !== '0',
  PANEL_PORT: num('PANEL_PORT', 8787),
  PANEL_HOST: '127.0.0.1', // tashqariga ochilmaydi
  PANEL_TOKEN: str('PANEL_TOKEN'),
  // Faqat Electron main + bot o'rtasida: renderer/web-panel bu qiymatni ko'rmaydi.
  DESKTOP_CONFIRM_TOKEN: desktopConfirmToken(),

  // Telegram Mini App (dashboard Telegram ichida, to'liq ekranda). Telegram faqat https manzilni ochadi:
  // MINIAPP_URL = serverdagi doimiy manzil (masalan https://agent.example.com, reverse proxy -> 127.0.0.1:PANEL_PORT),
  // yoki TUNNEL=cloudflared — kompyuterdagi panel vaqtinchalik https manzilga chiqariladi (cloudflared o'rnatilgan bo'lishi kerak).
  MINIAPP_URL: str('MINIAPP_URL'),
  // Server rejimi: panelning ommaviy manzili (https, reverse proxy -> 127.0.0.1:PANEL_PORT). Bo'sh = panel faqat shu kompyuterda.
  PANEL_PUBLIC_URL: str('PANEL_PUBLIC_URL'),
  TUNNEL: str('TUNNEL').toLowerCase(),
  CLOUDFLARED_BIN: str('CLOUDFLARED_BIN'),

  // Sotuvchining admin serveriga foydalanish hisoboti (faqat sonlar; standart o'chiq). lib/telemetry.js
  // Foydalanish statistikasi: standart yoqiq, mahsulotning bulut serveriga (brand.CLOUD_URL). O'chirish: TELEMETRY=0.
  // Sinovlarda (BOT_TEST=1) hech narsa yuborilmaydi.
  TELEMETRY: str('TELEMETRY') || (str('BOT_TEST') === '1' ? '' : '1'),
  TELEMETRY_URL: str('TELEMETRY_URL') || require('./brand').CLOUD_URL,
  LICENSE_KEY: str('LICENSE_KEY'),
  TELEMETRY_SHARE_NAME: str('TELEMETRY_SHARE_NAME'),
  TELEMETRY_SHARE_TASKS: str('TELEMETRY_SHARE_TASKS'), // 1 = vazifa nomi (140 belgi) admin sahifasida ko'rinadi
  TELEMETRY_INTERVAL_MIN: str('TELEMETRY_INTERVAL_MIN'), // hisobot oralig'i, daqiqa (standart 360)
  // Bulut hisobi va doim ishlaydigan Mini App (lib/cloudlink.js): Telegram orqali kirish, xotira va ismlar sinxroni,
  // Mini App'dan buyruqlar. O'chirish: CLOUD=0. Sinovlarda o'chiq.
  CLOUD: str('CLOUD') || (str('BOT_TEST') === '1' ? '0' : '1'),
  CLOUD_URL: str('CLOUD_URL') || require('./brand').CLOUD_URL,
  // Yangilanish xabari telemetriyadan alohida: TELEMETRY=0 bo'lsa ham faqat versiyani tekshiradi.
  UPDATE_CHECKS: str('UPDATE_CHECKS') || (str('BOT_TEST') === '1' ? '0' : '1'),
  UPDATE_MANIFEST_URL: str('UPDATE_MANIFEST_URL'),

  MAX_BUDGET_USD: num('MAX_BUDGET_USD', 0),
  DAILY_BUDGET_USD: num('DAILY_BUDGET_USD', 0),
};

// Tekin/arzon provayderlar katalogi (lib/providers.js): har birining kalit va model nomi .env dan o'qiladi
const { PROVIDERS } = require('./providers');
for (const p of PROVIDERS) {
  if (cfg[p.keyEnv] === undefined) cfg[p.keyEnv] = str(p.keyEnv);
  if (p.modelEnv && cfg[p.modelEnv] === undefined) cfg[p.modelEnv] = str(p.modelEnv);
  if (p.baseEnv && cfg[p.baseEnv] === undefined) cfg[p.baseEnv] = str(p.baseEnv);
  if (p.agent?.modelEnv && cfg[p.agent.modelEnv] === undefined) cfg[p.agent.modelEnv] = str(p.agent.modelEnv);
}
cfg.FREE_KEYLESS = str('FREE_KEYLESS') !== '0';              // kalitsiz tekin xizmatlar (Pollinations, LLM7) oxirgi zaxira sifatida
cfg.OLLAMA_HOST = str('OLLAMA_HOST');
cfg.OLLAMA_MODEL = str('OLLAMA_MODEL');
cfg.OLLAMA_ENABLED = str('OLLAMA') === '1' || !!cfg.OLLAMA_HOST; // lokal Ollama modellari

/** PANEL_TOKEN bo'lmasa bir marta yaratib .env ga yozadi (yozib bo'lmasa xotirada qoladi). */
cfg.ensurePanelToken = function ensurePanelToken() {
  if (cfg.PANEL_TOKEN) return cfg.PANEL_TOKEN;
  cfg.PANEL_TOKEN = crypto.randomBytes(24).toString('hex');
  try {
    if (fs.existsSync(ENV_FILE)) {
      const raw = fs.readFileSync(ENV_FILE, 'utf8');
      fs.writeFileSync(ENV_FILE, `${raw.replace(/\s*$/, '')}\n# Web-panel kirish tokeni (avtomatik yaratilgan)\nPANEL_TOKEN=${cfg.PANEL_TOKEN}\n`, { mode: 0o600 });
    }
  } catch { /* xotirada qoladi */ }
  return cfg.PANEL_TOKEN;
};

/** CALL_SECRET bo'lmasa yaratib .env ga yozadi (sidecar va bot shu sir bilan gaplashadi). */
cfg.ensureCallSecret = function ensureCallSecret() {
  if (cfg.CALL_SECRET) return cfg.CALL_SECRET;
  cfg.CALL_SECRET = crypto.randomBytes(24).toString('hex');
  try {
    if (fs.existsSync(ENV_FILE)) {
      const raw = fs.readFileSync(ENV_FILE, 'utf8');
      fs.writeFileSync(ENV_FILE, `${raw.replace(/\s*$/, '')}\n# Qo'ng'iroq sidecar bilan umumiy sir (avtomatik yaratilgan)\nCALL_SECRET=${cfg.CALL_SECRET}\n`, { mode: 0o600 });
    }
  } catch { /* xotirada qoladi */ }
  return cfg.CALL_SECRET;
};


/**
 * Windows'da native exe, npm/cmd shim va WinGet Links yo'llarini bir xil qidiramiz.
 * Desktop va bot spawnEngine orqali bir xil qoidalar bilan ishlaydi.
 */
function findClaudeBin() {
  if (process.platform !== 'win32') return 'claude';
  // Desktop va bot bir xil qidiruv va spawn qoidalariga ega bo'lsin.
  return require('./antigravity').findClaude() || 'claude';
}

module.exports = cfg;
