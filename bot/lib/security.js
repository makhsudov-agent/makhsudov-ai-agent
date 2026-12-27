'use strict';
/** Sirlarni maskalash, fayl nomi/yo'l xavfsizligi. */
const fs = require('fs');
const path = require('path');

const secrets = new Set();
function registerSecret(v) {
  const s = String(v || '');
  if (s.length >= 8) secrets.add(s);
}

const PATTERNS = [
  [/\b\d{6,12}:[A-Za-z0-9_-]{30,}\b/g, '***'],                       // Telegram bot token
  [/\bgsk_[A-Za-z0-9]{16,}\b/g, '***'],                               // Groq
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, '***'],                              // OpenAI / Anthropic uslubi
  [/\bAIza[A-Za-z0-9_-]{30,}\b/g, '***'],                             // Google / Gemini
  [/\b(xi-api-key|x-goog-api-key)\s*[:=]\s*\S+/gi, '$1: ***'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, '$1 ***'],
  [/([?&](?:t|token|key|api_key|apikey)=)[^&\s"'<>]+/gi, '$1***'],
  [/\b((?:TELEGRAM_BOT_TOKEN|GROQ_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|ELEVENLABS_API_KEY|PANEL_TOKEN|TG_API_HASH|DESKTOP_CONFIRM_TOKEN|CALL_SECRET|BRIDGE_SECRET|LICENSE_KEY|HF_TOKEN|COHERE_API_KEY|AISHA_API_KEY|GATEWAY_API_KEY)\s*[=:]\s*)\S+/gi, '$1***'],
  [/\b((?:password|passwd|api[_-]?hash|session(?:[_-]?(?:path|file))?)\s*[=:]\s*)\S+/gi, '$1***'],
  [/\b((?:otp|verification\s+code)\s*[:=]\s*)\d{4,10}\b/gi, '$1***'],
];

function maskSecrets(input) {
  let s = String(input ?? '');
  for (const sec of secrets) if (s.includes(sec)) s = s.split(sec).join('***');
  for (const [re, rep] of PATTERNS) s = s.replace(re, rep);
  return s;
}

/** AI/context yubormaslik uchun secret canary'ni qiymatni chiqarmasdan aniqlang. */
function containsSecrets(input) {
  const s = String(input ?? '');
  for (const sec of secrets) if (sec && s.includes(sec)) return true;
  return PATTERNS.some(([re]) => {
    re.lastIndex = 0;
    const found = re.test(s);
    re.lastIndex = 0;
    return found;
  });
}

// ---------- fayl nomlari ----------
const BLOCKED_EXT = new Set(['.exe', '.bat', '.cmd', '.ps1', '.psm1', '.msi', '.scr', '.com', '.vbs', '.vbe', '.js_', '.jse', '.wsf', '.wsh',
  '.lnk', '.dll', '.sys', '.jar', '.hta', '.reg', '.cpl', '.msp', '.pif', '.gadget', '.appx', '.msix', '.apk']);
const ALLOWED_EXT = new Set(['.txt', '.md', '.markdown', '.pdf', '.csv', '.tsv', '.json', '.zip', '.docx', '.xlsx', '.pptx', '.rtf',
  '.html', '.htm', '.css', '.xml', '.yaml', '.yml', '.ini', '.toml', '.log', '.sql',
  '.py', '.js', '.mjs', '.ts', '.tsx', '.jsx', '.java', '.c', '.cpp', '.h', '.cs', '.go', '.rs', '.php', '.rb', '.kt', '.swift', '.dart',
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg', '.heic', '.avif',
  '.mp4', '.mov', '.m4v', '.webm', '.mkv', '.mp3', '.wav', '.m4a', '.ogg', '.flac', '.srt', '.vtt']);
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function sanitizeFilename(name, fallback = 'file') {
  let base = String(name || '').replace(/\\/g, '/').split('/').pop() || '';
  base = base.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^[._-]+/, '');
  const ext = path.extname(base);
  let stem = base.slice(0, base.length - ext.length).slice(0, 60).replace(/[._-]+$/, '');
  if (!stem || RESERVED.test(stem)) stem = fallback;
  return stem + ext.slice(0, 12).toLowerCase();
}

/** 'blocked' (xavfli), 'unsupported' (ro'yxatda yo'q) yoki 'ok'. Ikki kengaytmali nomlar ham tekshiriladi. */
function classifyExt(name) {
  const lower = String(name || '').toLowerCase();
  const parts = lower.split('.').slice(1);
  if (parts.some((p) => BLOCKED_EXT.has('.' + p))) return 'blocked';
  const ext = path.extname(lower);
  if (!ext) return 'unsupported';
  return ALLOWED_EXT.has(ext) ? 'ok' : 'unsupported';
}

// ---------- yo'l xavfsizligi ----------
/** abs yo'l base ichida (base'ning o'zi emas) ekanini realpath bilan tekshiradi. */
function insideDir(abs, base) {
  try {
    const real = fs.realpathSync(abs);
    const root = fs.realpathSync(base);
    const rel = path.relative(root, real);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  } catch { return false; }
}

/** Foydalanuvchi bergan nisbiy yo'lni base ichida hal qiladi; tashqariga chiqsa null. */
function resolveInside(base, rel) {
  const cleaned = String(rel || '').replace(/^[`"']+|[`"']+$/g, '').replace(/\\/g, '/');
  if (!cleaned || cleaned.includes('\0')) return null;
  const abs = path.resolve(base, cleaned);
  const lexical = path.relative(base, abs);
  if (lexical.startsWith('..') || path.isAbsolute(lexical)) return null;
  return insideDir(abs, base) ? abs : null;
}

function safeEqual(a, b) {
  const crypto = require('crypto');
  const ba = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

module.exports = { registerSecret, maskSecrets, containsSecrets, sanitizeFilename, classifyExt, insideDir, resolveInside, safeEqual, BLOCKED_EXT, ALLOWED_EXT };
