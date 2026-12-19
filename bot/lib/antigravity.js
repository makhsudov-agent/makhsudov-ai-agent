'use strict';
/**
 * Google Antigravity CLI (`agy`): Claude obunasi bo'lmaganlar uchun agentlar jamoasining tekin dvigateli (Google akkaunt bilan).
 *
 *   agy -p "<vazifa>" --output-format json [--dangerously-skip-permissions] [--model <slug>]
 *   JSON: { conversation_id, status, response, error, duration_seconds, num_turns,
 *           usage: { input_tokens, output_tokens, thinking_tokens, cache_read_tokens, total_tokens } }
 * Hujjat: https://antigravity.google/docs/cli/headless . Birinchi marta `agy` ni oddiy ochib, Google bilan kirish kerak.
 *
 * Claude Code'dagi subagentlar (Agent vositasi) bu yerda yo'q: Kibriddin ko'rsatmasi o'zgarmaydi, lekin Peter, Mark,
 * Jackson va Tester bosqichlarini bitta agent ketma-ket bajaradi. Javob formati (OVOZ:, FILE:, TASK:, CALL:) bir xil.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const isWin = process.platform === 'win32';

/**
 * PyPI'da ham `agy` nomli boshqa paket bor (YAML agent flow engine). pip uning buyrug'ini
 * Python\Scripts\agy.exe ga qo'yadi: bu Google Antigravity emas, uni hisobga olmaymiz.
 */
const PY_DIR_RE = /[\\/](python[\d.]*|pipx|\.?venv|site-packages|anaconda\d*|miniconda\d*|conda)[\\/]/i;
function isPythonShim(p) {
  if (PY_DIR_RE.test(p)) return true;
  try {
    const st = fs.statSync(p);
    if (!st.isFile() || st.size > 4 * 1024 * 1024) return false;
    const buf = fs.readFileSync(p);
    if (/^#!.*python/i.test(buf.subarray(0, 200).toString('latin1'))) return true;
    // pip'ning Windows .exe ishga tushirgichi oxirida shebang va __main__.py li zip bo'ladi
    const tail = buf.subarray(Math.max(0, buf.length - 65536)).toString('latin1');
    return /__main__\.py/.test(tail) && /python/i.test(tail);
  } catch { return false; }
}

/** `agy` dasturi qayerda (bo'lmasa ''). Natija 60 soniya eslab qolinadi. */
let binCache = { at: 0, key: '', v: '' };
function findAgyBin(cfg = {}) {
  const key = String(cfg.AGY_BIN || '');
  // Bo'sh natijani 60 soniya eslab qolish o'rnatandan keyin «o'rnatilmagan» statusini
  // uzoq vaqt ko'rsatib qo'yardi. Faqat muvaffaqiyatli topilgan yo'l keshlanadi.
  if (binCache.v && binCache.key === key && Date.now() - binCache.at < 60000) return binCache.v;
  let v = '';
  if (cfg.AGY_BIN) v = fs.existsSync(cfg.AGY_BIN) ? cfg.AGY_BIN : '';
  else {
    const exe = isWin ? 'agy.exe' : 'agy';
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const cands = isWin
      ? [path.join(local, 'agy', 'bin', exe), path.join(local, 'Antigravity', 'bin', exe), path.join(local, 'Programs', 'Antigravity', 'bin', exe)]
      : [path.join(os.homedir(), '.local', 'bin', exe), '/usr/local/bin/agy', '/opt/homebrew/bin/agy'];
    v = cands.find((c) => { try { return fs.statSync(c).isFile() && !isPythonShim(c); } catch { return false; } }) || '';
    if (!v) {
      try {
        const out = execFileSync(isWin ? 'where' : 'which', ['-a', 'agy'].slice(isWin ? 1 : 0), { encoding: 'utf8', windowsHide: true, timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
        // Windows: faqat .exe (.cmd/.ps1 ni shell'siz ishga tushirib bo'lmaydi); Python paketining agy'si emas
        v = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).find((s) => (!isWin || /\.exe$/i.test(s)) && !isPythonShim(s)) || '';
      } catch { v = ''; }
    }
  }
  binCache = v ? { at: Date.now(), key, v } : { at: 0, key: '', v: '' };
  return v;
}

/**
 * Claude Code ishlashga tayyormi (kirilgan yoki kalit bor). CLAUDE_READY=1/0 bilan majburlanadi (sinovlar, maxsus o'rnatma).
 * Windows'da kirish ma'lumoti ~/.claude/.credentials.json da; macOS'da Keychain'da (tekshirib bo'lmaydi: tayyor deb olinadi).
 */
function claudeReady(cfg = {}) {
  if (cfg.CLAUDE_READY === '1') return true;
  if (cfg.CLAUDE_READY === '0') return false;
  const e = process.env;
  if (e.ANTHROPIC_API_KEY || e.ANTHROPIC_AUTH_TOKEN || e.CLAUDE_CODE_OAUTH_TOKEN || cfg.ANTHROPIC_API_KEY) return true;
  const home = e.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  try { if (fs.statSync(path.join(home, '.credentials.json')).size > 10) return true; } catch { /* yo'q */ }
  return process.platform === 'darwin';
}

/** Claude Code dasturi qayerda (bo'lmasa ''): npm, native o'rnatuvchi yoki PATH. */
function findClaude() {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const cands = isWin
    ? [path.join(os.homedir(), '.local', 'bin', 'claude.exe'), path.join(appData, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'), path.join(local, 'Programs', 'claude', 'claude.exe')]
    : [path.join(os.homedir(), '.local', 'bin', 'claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude'];
  const hit = cands.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } });
  if (hit) return hit;
  try {
    const out = execFileSync(isWin ? 'where' : 'which', ['claude'], { encoding: 'utf8', windowsHide: true, timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] || '';
  } catch { return ''; }
}

const TEAM_NOTE = [
  'DVIGATEL: Google Antigravity CLI.',
  'Quyidagi Kibriddin ko\'rsatmalari Claude Code uchun yozilgan. Bu yerda «Agent» vositasi yo\'q: Peter (aniq topshiriq), Mark (dizayn),',
  'Jackson (kod) va Tester (sinov) bosqichlarini O\'ZING shu tartibda ketma-ket bajar, har bosqich natijasini hisobotda qisqa yoz.',
  'Fayllar projects/ papkasida. Javob oxiridagi qatorlar formati (OVOZ:, FILE:, TASK:, CALL:, MEMORY:) o\'zgarmaydi.',
].join('\n');
const CHAT_NOTE = 'DVIGATEL: Google Antigravity CLI. Sen faqat suhbatdoshsan: fayl yaratma, o\'zgartirma va buyruq ishga tushirma.';

/** Vazifa matni: agent ko'rsatmasi (.claude/agents/*.md) + bot tayyorlagan prompt. */
function buildAgyPrompt({ root, job, base }) {
  const chat = job && job.kind === 'chat';
  let brief = '';
  try {
    brief = fs.readFileSync(path.join(root, '.claude', 'agents', chat ? 'suhbat.md' : 'kibriddin.md'), 'utf8').replace(/^---[\s\S]*?---\s*/, '').trim();
  } catch { /* ko'rsatma yo'q: faqat asosiy prompt */ }
  return [chat ? CHAT_NOTE : TEAM_NOTE, brief, '---', base].filter(Boolean).join('\n\n');
}

/**
 * `agy` argumentlari. Prompt argument sifatida beriladi (Windows chegarasi ~32 000 belgi: uzunini qisqartiramiz).
 * To'liq rejim va jamoa ishi: ruxsat so'ramasdan ishlaydi. Xavfsiz rejim va suhbat: bayroqsiz (o'zgartirish rad etiladi).
 */
function buildAgyArgs({ cfg = {}, job, mode, prompt }) {
  const full = mode === 'full' && !(job && job.kind === 'chat');
  const p = String(prompt || '');
  const args = [...(cfg.AGY_PREFIX_ARGS || []), '-p', p.length > 30000 ? p.slice(0, 14000) + '\n…\n' + p.slice(-15000) : p, '--output-format', 'json'];
  if (full) args.push('--dangerously-skip-permissions');
  if (cfg.AGY_MODEL) args.push('--model', cfg.AGY_MODEL);
  return args;
}

/** stdout dagi JSON (oldida log qatorlari bo'lishi mumkin). */
function parseJsonOut(stdout) {
  const s = String(stdout || '').trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch { /* keyingi usul */ }
  const lines = s.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{'));
  for (let i = lines.length - 1; i >= 0; i--) { try { return JSON.parse(lines[i]); } catch { /* keyingisi */ } }
  const a = s.indexOf('{'); const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { /* JSON emas */ } }
  return null;
}

/** agy JSON javobini jobs.js tushunadigan (Claude `result` hodisasi kabi) ko'rinishga keltiradi. JSON bo'lmasa: null. */
function toResult(stdout, code = 0) {
  const j = parseJsonOut(stdout);
  if (!j || typeof j !== 'object') return null;
  const text = String(j.response ?? j.result ?? j.text ?? '');
  const err = j.error ? (typeof j.error === 'string' ? j.error : (j.error.message || JSON.stringify(j.error))) : '';
  const st = String(j.status || '').toLowerCase();
  const isError = !!err || /error|fail|cancel|denied|quota/.test(st) || (!text.trim() && code !== 0);
  const u = j.usage || {};
  return {
    type: 'result', subtype: isError ? 'error' : 'success', is_error: isError,
    result: isError ? (err || text || `Antigravity xatosi (${st || 'kod ' + code})`) : text,
    agy_conversation: j.conversation_id || '', total_cost_usd: 0, num_turns: j.num_turns,
    duration_ms: Math.round(Number(j.duration_seconds || 0) * 1000),
    usage: { input_tokens: Number(u.input_tokens) || 0, output_tokens: (Number(u.output_tokens) || 0) + (Number(u.thinking_tokens) || 0), cache_read_input_tokens: Number(u.cache_read_tokens) || 0 },
    engine: 'antigravity',
  };
}

module.exports = { findAgyBin, isPythonShim, findClaude, claudeReady, buildAgyPrompt, buildAgyArgs, parseJsonOut, toResult, TEAM_NOTE };
