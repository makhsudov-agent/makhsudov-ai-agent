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
const { execFileSync, spawn } = require('child_process');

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
  const key = JSON.stringify([cfg.AGY_BIN || '', cfg.AGY_DIR || '']);
  // Faqat muvaffaqiyatli topilgan yo'l keshlanadi; o'rnatgandan keyin status darhol yangilanadi.
  if (binCache.v && binCache.key === key && Date.now() - binCache.at < 60000) {
    try { if (fs.statSync(binCache.v).isFile() && !isPythonShim(binCache.v)) return binCache.v; } catch { /* o'chirilgan bo'lishi mumkin */ }
  }
  const exe = isWin ? 'agy.exe' : 'agy';
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const cands = [];
  if (cfg.AGY_BIN) cands.push(cfg.AGY_BIN);
  if (cfg.AGY_DIR) cands.push(path.join(cfg.AGY_DIR, exe), path.join(cfg.AGY_DIR, 'bin', exe));
  cands.push(
    path.join(local, 'agy', 'bin', exe),
    path.join(local, 'agy', exe),
    path.join(local, 'Antigravity', 'bin', exe),
    path.join(local, 'Antigravity', exe),
    path.join(local, 'Programs', 'Antigravity', 'bin', exe),
    path.join(local, 'Programs', 'Antigravity', exe),
    path.join(local, 'Microsoft', 'WinGet', 'Links', exe),
    path.join(appData, 'Antigravity', 'bin', exe),
    path.join(os.homedir(), '.gemini', 'bin', exe), // Antigravity ilovasi o'zi qo'yadigan nusxa
    path.join(os.homedir(), '.local', 'bin', exe),
  );
  if (!isWin) cands.push('/usr/local/bin/agy', '/opt/homebrew/bin/agy');
  const valid = (c) => {
    try { return fs.statSync(c).isFile() && !isPythonShim(c); } catch { return false; }
  };
  let v = cands.find(valid) || '';
  if (!v) {
    try {
      const out = execFileSync(isWin ? 'where' : 'which', isWin ? ['agy'] : ['-a', 'agy'], { encoding: 'utf8', windowsHide: true, timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
      const found = out.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && valid(s) && (!isWin || /\.exe$/i.test(s)));
      found.sort((a, b) => Number(!/\.exe$/i.test(a)) - Number(!/\.exe$/i.test(b)));
      v = found[0] || '';
    } catch { v = ''; }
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
  if (e.ANTHROPIC_API_KEY || e.ANTHROPIC_AUTH_TOKEN || e.CLAUDE_CODE_OAUTH_TOKEN ||
      cfg.ANTHROPIC_API_KEY || cfg.ANTHROPIC_AUTH_TOKEN || cfg.CLAUDE_CODE_OAUTH_TOKEN) return true;
  const home = cfg.CLAUDE_CONFIG_DIR || e.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  try { if (fs.statSync(path.join(home, '.credentials.json')).size > 10) return true; } catch { /* yo'q */ }
  return process.platform === 'darwin';
}

/** Antigravity kirish ma'lumoti mavjudmi? Tokenni o'qimay, faqat fayl holatini tekshiramiz. */
function agyReady(cfg = {}) {
  if (cfg.AGY_READY === '1') return true;
  if (cfg.AGY_READY === '0') return false;
  const appData = cfg.AGY_CONFIG_DIR || process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const candidates = [
    path.join(appData, 'antigravity', 'credential-user-scope'),
    path.join(appData, 'antigravity', 'credential-user-scope.json'),
    path.join(appData, 'antigravity', 'credentials.json'),
  ];
  return candidates.some((file) => {
    try { return fs.statSync(file).isFile() && fs.statSync(file).size > 10; } catch { return false; }
  });
}

/** Rasmiy CLI status komandasi: natija null bo'lganda lokal fallback ishlatiladi. */
function runEngineStatus(bin, args) {
  return new Promise((resolve) => {
    let child;
    try { child = spawnEngine(bin, args, { stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true }); } catch { resolve(null); return; }
    let done = false;
    let timer;
    const finish = (value) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve(value);
    };
    timer = setTimeout(() => { try { child.kill(); } catch { /* jarayon tugagan */ } finish(null); }, 8000);
    child.once('error', () => finish(null));
    child.once('close', (code) => finish(code === 0));
  });
}
async function checkClaudeReady(cfg = {}) {
  if (cfg.CLAUDE_READY === '1') return true;
  if (cfg.CLAUDE_READY === '0') return false;
  const e = process.env;
  if (e.ANTHROPIC_API_KEY || e.ANTHROPIC_AUTH_TOKEN || e.CLAUDE_CODE_OAUTH_TOKEN ||
      cfg.ANTHROPIC_API_KEY || cfg.ANTHROPIC_AUTH_TOKEN || cfg.CLAUDE_CODE_OAUTH_TOKEN) return true;
  const bin = findClaude(cfg);
  if (!bin) return false;
  const status = await runEngineStatus(bin, ['auth', 'status']);
  return status === null ? claudeReady(cfg) : status;
}
async function checkAgyReady(cfg = {}) {
  if (cfg.AGY_READY === '1') return true;
  if (cfg.AGY_READY === '0') return false;
  const bin = findAgyBin(cfg);
  if (!bin) return false;
  // `--no-browser` bilan birga berib bo'lmaydi: agy 1.6+ buni xato (kod 2) deb qaytaradi.
  const status = await runEngineStatus(bin, ['login', '--status']);
  return status === null ? agyReady(cfg) : status;
}

/** Claude Code dasturi qayerda (bo'lmasa ''): npm, native o'rnatuvchi yoki PATH. */
function findClaude(cfg = {}) {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const exe = isWin ? 'claude.exe' : 'claude';
  const cands = [];
  if (cfg.CLAUDE_BIN || process.env.CLAUDE_BIN) cands.push(cfg.CLAUDE_BIN || process.env.CLAUDE_BIN);
  if (cfg.CLAUDE_DIR) {
    const names = isWin ? [exe, 'claude.cmd', 'claude.ps1'] : [exe];
    for (const name of names) cands.push(path.join(cfg.CLAUDE_DIR, name), path.join(cfg.CLAUDE_DIR, 'bin', name));
  }
  cands.push(
    path.join(os.homedir(), '.local', 'bin', exe),
    path.join(appData, 'npm', isWin ? 'claude.exe' : 'claude'),
    path.join(appData, 'npm', isWin ? 'claude.cmd' : 'claude'),
    path.join(appData, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', exe),
    path.join(local, 'Programs', 'claude', exe),
    path.join(local, 'Programs', 'Claude Code', exe),
    path.join(local, 'Microsoft', 'WinGet', 'Links', isWin ? 'claude.exe' : 'claude'),
    path.join(local, 'Microsoft', 'WinGet', 'Links', isWin ? 'claude.cmd' : 'claude'),
    path.join(local, 'Claude', exe),
  );
  if (!isWin) cands.push('/usr/local/bin/claude', '/opt/homebrew/bin/claude', '/usr/bin/claude');
  const valid = (c) => {
    try { return fs.statSync(c).isFile() && !isPythonShim(c); } catch { return false; }
  };
  const hit = cands.find(valid);
  if (hit) return hit;
  try {
    const out = execFileSync(isWin ? 'where' : 'which', isWin ? ['claude'] : ['-a', 'claude'], { encoding: 'utf8', windowsHide: true, timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
    const found = out.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && valid(s));
    found.sort((a, b) => Number(!/\.exe$/i.test(a)) - Number(!/\.exe$/i.test(b)));
    return found[0] || '';
  } catch { return ''; }
}

/**
 * Windows'da `.cmd`/`.ps1` shimler bevosita spawn qilinmaydi.
 * Node shimlarini bevosita ochamiz; boshqa batch shimlar uchun xavfsiz escaping,
 * PowerShell shimlar uchun JSON splatting ishlatiladi.
 */
const CMD_META_RE = /([()\][%!^"`<>&|;, *?])/g;
function escapeCmdCommand(value) {
  return String(value).replace(CMD_META_RE, '^$1');
}
function escapeCmdArgument(value, doubleEscape = false) {
  let arg = String(value);
  // Windows C runtime va cmd'ning qo'shtyrilgan qavs/backslash qoidalari.
  // Algoritm: https://github.com/moxystudio/node-cross-spawn (MIT).
  arg = arg.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"');
  arg = arg.replace(/(?=(\\+?)?)\1$/, '$1$1');
  arg = `"${arg}"`;
  arg = arg.replace(CMD_META_RE, '^$1');
  // node_modules/.bin shimlari %* orqali ikkinchi marta o'qiydi.
  if (doubleEscape) arg = arg.replace(CMD_META_RE, '^$1');
  return arg;
}
/** npm/cmd-shim ichidagi Node.js targetini topib, shell'siz bevosita ishga tushirish. */
function resolveNodeCmdShim(bin) {
  let text;
  try { text = fs.readFileSync(bin, 'utf8'); } catch { return null; }
  const dir = path.dirname(bin);
  const expand = (value) => String(value)
    .replace(/%~dp0/gi, dir + path.sep)
    .replace(/%dp0%/gi, dir + path.sep)
    .replace(/%dp0/gi, dir + path.sep);
  const values = [];
  for (const match of text.matchAll(/"([^"\r\n]+)"/g)) values.push(match[1]);
  const nodeLine = text.match(/\bnode(?:\.exe)?\s+([^\s]+?\.(?:js|cjs|mjs))/i);
  if (nodeLine) values.push(nodeLine[1].replace(/^"|"$/g, ''));
  for (const value of values) {
    if (!/\.(?:js|cjs|mjs)$/i.test(value)) continue;
    const target = path.resolve(dir, expand(value));
    try {
      if (!fs.statSync(target).isFile()) continue;
      const localNode = path.join(dir, 'node.exe');
      const configuredNode = process.env.NODE || process.env.npm_node_execpath || '';
      const command = fs.existsSync(localNode) ? localNode : (configuredNode && fs.existsSync(configuredNode) ? configuredNode : 'node');
      return { command, script: target };
    } catch { /* keyingi nomzod */ }
  }
  return null;
}
function spawnCmdEngine(bin, args, options) {
  // Batch shim %* orqali argumentlarni ikkinchi marta o'qiydi; ikki marta escaping
  // &, %, ! va qavslarni command sifatida bajarilishiga yo'l qo'ymaydi.
  const doubleEscape = true;
  const command = [escapeCmdCommand(bin), ...args.map((arg) => escapeCmdArgument(arg, doubleEscape))].join(' ');
  return spawn(process.env.comspec || 'cmd.exe', ['/d', '/v:off', '/s', '/c', `"${command}"`], {
    ...options, windowsHide: true, windowsVerbatimArguments: true,
  });
}
function spawnEngine(bin, args = [], options = {}) {
  const name = String(bin || '');
  if (!isWin || !/\.(cmd|ps1)$/i.test(name)) {
    return spawn(bin, args, { ...options, windowsHide: true });
  }
  if (/\.cmd$/i.test(name)) {
    const direct = resolveNodeCmdShim(name);
    if (direct) return spawn(direct.command, [direct.script, ...args.map(String)], { ...options, windowsHide: true });
    // Zamonaviy npm/cmd-shim bir xil `.ps1` ham yaratadi. Uni ishlatish
    // argument va stdin uzatilishini eng aniq yo'l qiladi.
    const ps1 = name.replace(/\.cmd$/i, '.ps1');
    if (fs.existsSync(ps1)) return spawnEngine(ps1, args, options);
    return spawnCmdEngine(name, args.map(String), options);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-engine-'));
  const jsonPath = path.join(dir, 'args.json');
  fs.writeFileSync(jsonPath, JSON.stringify({ bin: name, args: args.map(String) }), 'utf8', { mode: 0o600 });
  const quote = (v) => String(v).replace(/'/g, "''");
  // PowerShell splatting: @arguments aynan array splat qiladi, @($p.args) emas.
  const script = `$ErrorActionPreference = 'Stop'; $code = 1; try { $p = Get-Content -LiteralPath '${quote(jsonPath)}' -Raw | ConvertFrom-Json; $arguments = @($p.args); & $p.bin @arguments; if ($null -ne $LASTEXITCODE) { $code = $LASTEXITCODE } else { $code = 0 } } catch { [Console]::Error.WriteLine($_.Exception.Message); $code = 1 } finally { Remove-Item -LiteralPath '${quote(dir)}' -Recurse -Force -ErrorAction SilentlyContinue }; exit $code`;
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', script], { ...options, windowsHide: true });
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

module.exports = { findAgyBin, isPythonShim, findClaude, claudeReady, agyReady, checkClaudeReady, checkAgyReady, spawnEngine, buildAgyPrompt, buildAgyArgs, parseJsonOut, toResult, TEAM_NOTE };
