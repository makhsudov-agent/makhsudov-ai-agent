/**
 * Paketlangan desktop ilova uchun eski sozlamalarni runtime papkaga ko'chirish.
 *
 * Mavjud, to'ldirilgan qiymatlar hech qachon o'zgartirilmaydi. Faqat bo'sh yoki
 * missing bo'lgan Telegram/AI/Call kalitlari manba .env dan to'ldiriladi.
 * PANEL_TOKEN, telemetry, bulut va update sozlamalari ko'chirilmaydi.
 */
const fs = require('fs');
const path = require('path');

const EXACT_KEYS = new Set([
  'TELEGRAM_BOT_TOKEN', 'OWNER_ID', 'TG_API_ID', 'TG_API_HASH',
  'CALL_ENABLED', 'CALL_SECRET', 'CALL_LLM', 'CALL_GEMINI_MODEL', 'CALL_LIVE', 'CALL_STREAM',
  'CALL_TTS_ENGINE', 'CALL_PORT', 'SIDECAR_PORT', 'CALL_SIDECAR_URL',
  'STT_PROVIDER', 'TTS_ENGINE', 'TTS_VOICE', 'VOICE_REPLY', 'LLM_CHAIN',
  'HF_TOKEN', 'GITHUB_MODELS_TOKEN', 'LICENSE_KEY',
]);

function shouldMergeKey(key) {
  if (!key || key === 'PANEL_TOKEN' || key.startsWith('BOT_')) return false;
  if (key === 'CALL_SESSION' || key === 'CALL_PYTHON') return false;
  return EXACT_KEYS.has(key) || key.endsWith('_API_KEY') || key.endsWith('_TOKEN');
}

function parseEnv(raw) {
  const values = {};
  for (const line of String(raw || '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let value = m[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    values[m[1]] = value;
  }
  return values;
}

/** Target fayldagi bo'sh/missing qiymatlarni source fayldan to'ldiradi. */
function mergeMissingEnv(targetFile, sourceFile) {
  if (!targetFile || !sourceFile || path.resolve(targetFile) === path.resolve(sourceFile)) return { ok: true, updated: [] };
  if (!fs.existsSync(sourceFile)) return { ok: true, updated: [] };
  const targetRaw = fs.existsSync(targetFile) ? fs.readFileSync(targetFile, 'utf8') : '';
  const sourceRaw = fs.readFileSync(sourceFile, 'utf8');
  const target = parseEnv(targetRaw);
  const source = parseEnv(sourceRaw);
  const updates = {};
  for (const [key, value] of Object.entries(source)) {
    if (!value || target[key] || !shouldMergeKey(key)) continue;
    updates[key] = value;
  }
  const keys = Object.keys(updates);
  if (!keys.length) return { ok: true, updated: [] };

  const eol = targetRaw.includes('\r\n') ? '\r\n' : '\n';
  const lines = targetRaw ? targetRaw.split(/\r?\n/) : [];
  for (const key of keys) {
    const re = new RegExp(`^\\s*${key}\\s*=`);
    const index = lines.findIndex((line) => re.test(line));
    const line = `${key}=${updates[key]}`;
    if (index >= 0) lines[index] = line;
    else lines.push(line);
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  try { fs.writeFileSync(`${targetFile}.bak`, targetRaw, 'utf8'); } catch { /* backup ixtiyoriy */ }
  fs.writeFileSync(targetFile, `${lines.join(eol)}${eol}`, 'utf8');
  return { ok: true, updated: keys };
}

/** Eski paketlangan build'dagi sessiyani userData/runtime papkaga ko'chiradi. */
function migrateSession(sourceCallDir, targetCallDir) {
  const copied = [];
  if (!sourceCallDir || !targetCallDir) return { ok: true, copied };
  fs.mkdirSync(targetCallDir, { recursive: true });
  for (const name of ['kibriddin_call.session', 'kibriddin_call.session-journal']) {
    const source = path.join(sourceCallDir, name);
    const target = path.join(targetCallDir, name);
    if (!fs.existsSync(source) || fs.existsSync(target)) continue;
    fs.copyFileSync(source, target);
    copied.push(name);
  }
  return { ok: true, copied };
}

module.exports = { mergeMissingEnv, migrateSession, parseEnv, shouldMergeKey };
