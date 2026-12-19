'use strict';
/**
 * Claude Code va Antigravity'dan tashqari AI CLI agentlar uchun generic adapter.
 * Har bir engine: binarqidiruv + lokal autentifikatsiya + prompt/args + output parser.
 * Custom engine: AI_ENGINE_EXTRA JSON ro'yxati va AI_ENGINE_<ID>_BIN/ARGS/READY o'zgaruvchilari.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const agy = require('./antigravity');

const isWin = process.platform === 'win32';
const DEFINITIONS = [
  {
    id: 'codex', name: 'OpenAI Codex', bins: ['codex.exe', 'codex'], promptFlag: '-p', modelFlag: '--model',
    authFiles: ['.codex/auth.json', '.codex/config.toml'], envKeys: ['OPENAI_API_KEY', 'CODEX_API_KEY'],
  },
  {
    id: 'gemini', name: 'Gemini CLI', bins: ['gemini.exe', 'gemini'], promptFlag: '-p', modelFlag: '--model',
    authFiles: ['.gemini/oauth_creds.json', '.gemini/config.json'], envKeys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  },
  {
    id: 'qwen', name: 'Qwen Code', bins: ['qwen.exe', 'qwen-code.exe', 'qwen-code', 'qwen'], promptFlag: '-p', modelFlag: '--model',
    authFiles: ['.qwen/config.json', '.qwen/credentials.json'], envKeys: ['OPENAI_API_KEY', 'QWEN_API_KEY'],
  },
  {
    id: 'opencode', name: 'OpenCode', bins: ['opencode.exe', 'opencode'], promptFlag: '-p', modelFlag: '--model',
    authFiles: ['.local/share/opencode/auth.json', '.config/opencode/auth.json'], envKeys: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY'],
  },
  {
    id: 'aider', name: 'Aider', bins: ['aider.exe', 'aider'], promptFlag: '', modelFlag: '--model',
    authFiles: [], envKeys: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY'],
  },
];

function fileOk(p) {
  try { return fs.statSync(p).isFile(); }
  catch (e) { return !!e && (e.code === 'EACCES' || e.code === 'EPERM'); }
}
function setting(cfg, key) {
  const v = cfg && cfg[key] !== undefined ? cfg[key] : process.env[key];
  return v === undefined || v === null ? '' : String(v).trim();
}
function upper(id) { return String(id || '').toUpperCase().replace(/[^A-Z0-9]/g, '_'); }
function envKeys(id) { return [`AI_ENGINE_${upper(id)}`, upper(id)]; }

function extraDefinitions(cfg) {
  const raw = setting(cfg, 'AI_ENGINE_EXTRA') || setting(cfg, 'AI_EXTRA_ENGINES');
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((d) => d && typeof d === 'object' && /^\w[\w-]*$/.test(String(d.id || '')) && d.name && Array.isArray(d.bins) && d.bins.length)
      .map((d) => ({ ...d, id: String(d.id), name: String(d.name), bins: d.bins.map(String), custom: true, promptFlag: d.promptFlag === undefined ? '-p' : String(d.promptFlag) }));
  } catch { return []; }
}
function definitions(cfg = {}) { return [...DEFINITIONS, ...extraDefinitions(cfg)]; }
function getEngine(id, cfg = {}) { return definitions(cfg).find((d) => d.id === String(id || '').toLowerCase()) || null; }
function listEngineIds(cfg = {}) { return definitions(cfg).map((d) => d.id); }

function which(bin, env = process.env) {
  try {
    const out = execFileSync(isWin ? 'where' : 'which', isWin ? [bin] : ['-a', bin], {
      encoding: 'utf8', windowsHide: true, timeout: 4000, env, stdio: ['ignore', 'pipe', 'ignore'],
    });
    return String(out).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] || '';
  } catch { return ''; }
}

function findEngineBin(def, cfg = {}) {
  if (!def) return '';
  const home = os.homedir();
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const custom = envKeys(def.id).map((p) => setting(cfg, `${p}_BIN`)).find(Boolean) || '';
  if (custom && fileOk(custom) && !agy.isPythonShim(custom)) return custom;
  const candidates = [];
  for (const bin of def.bins) {
    candidates.push(
      path.join(local, 'Programs', def.id, bin), path.join(local, 'Microsoft', 'WinGet', 'Links', bin),
      path.join(appData, 'npm', bin), path.join(home, '.local', 'bin', bin),
    );
    if (!isWin) candidates.push(`/usr/local/bin/${bin}`, `/opt/homebrew/bin/${bin}`, `/usr/bin/${bin}`);
  }
  const valid = (p) => fileOk(p) && !agy.isPythonShim(p);
  const hit = candidates.find(valid);
  if (hit) return hit;
  for (const bin of def.bins) {
    const found = which(bin, process.env);
    if (found && valid(found)) return found;
    // WindowsApps symlink'lari Node stat'ida EACCES beradi; where natijasini ham sinab ko'ramiz.
    if (found && isWin && /\.exe$/i.test(found)) {
      try { const r = require('child_process').spawnSync(found, ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true }); if (!r.error && r.status === 0) return found; } catch { /* keyingi */ }
    }
  }
  return '';
}

function readyOverride(def, cfg) {
  for (const p of envKeys(def.id)) {
    const v = setting(cfg, `${p}_READY`);
    if (v === '1' || v === 'true') return true;
    if (v === '0' || v === 'false') return false;
  }
  return null;
}
function syncReady(def, cfg = {}) {
  const override = readyOverride(def, cfg);
  if (override !== null) return override;
  if (def.custom) return true;
  const home = os.homedir();
  if ((def.envKeys || []).some((k) => setting(cfg, k))) return true;
  return (def.authFiles || []).some((f) => fileOk(path.join(home, f)));
}

let detectCache = { at: 0, key: '', v: [] };
function detectEngines(cfg = {}) {
  const defs = definitions(cfg);
  const key = JSON.stringify(defs.map((d) => [d.id, d.bins, envKeys(d.id).map((p) => [setting(cfg, `${p}_BIN`), setting(cfg, `${p}_READY`)]), (d.envKeys || []).map((k) => setting(cfg, k)), syncReady(d, cfg)]));
  if (detectCache.v.length && detectCache.key === key && Date.now() - detectCache.at < 15000) return detectCache.v;
  const out = [];
  for (const def of defs) {
    const bin = findEngineBin(def, cfg);
    if (bin) out.push({ id: def.id, name: def.name, bin, path: bin, installed: true, ready: syncReady(def, cfg) });
  }
  detectCache = { at: Date.now(), key, v: out };
  return out;
}

async function checkEngineReady(def, cfg = {}) {
  const override = readyOverride(def, cfg);
  if (override !== null) return override;
  if (syncReady(def, cfg)) return true;
  const bin = findEngineBin(def, cfg);
  if (!bin || !def.statusArgs) return false;
  // Faqat engine o'zi autentifikatsiya statusini bersa ishlatiladi; --version readiness deb hisoblanmaydi.
  return new Promise((resolve) => {
    let child;
    try { child = agy.spawnEngine(bin, def.statusArgs, { stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true }); } catch { resolve(false); return; }
    let done = false; let timer;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
    timer = setTimeout(() => { try { child.kill(); } catch { /* tugagan */ } finish(false); }, 8000);
    child.once('error', () => finish(false));
    child.once('close', (code) => finish(code === 0));
  });
}

function buildPrompt(def, { root, job, base }) {
  const chat = job && job.kind === 'chat';
  let brief = '';
  try { brief = fs.readFileSync(path.join(root, '.claude', 'agents', chat ? 'suhbat.md' : 'kibriddin.md'), 'utf8').replace(/^---[\s\S]*?---\s*/, '').trim(); } catch { /* ko'rsatma yo'q */ }
  const note = chat
    ? `DVIGATEL: ${def.name}. Sen faqat suhbatdoshsan: fayl yaratma, o'zgartirma va buyruq ishga tushirma.`
    : `DVIGATEL: ${def.name}. Quyidagi ko'rsatmalarni bajaring; fayllar projects/ papkasida. Javob formatini o'zgartirma.`;
  return [note, brief, '---', base].filter(Boolean).join('\n\n');
}

function parseArgsTemplate(raw, id) {
  if (!raw) return null;
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) throw new Error('array emas');
    return list.map(String);
  } catch (e) { throw new Error(`${id}: args templat JSON array bo'lishi kerak (${e.message})`); }
}
function buildArgs(def, { cfg = {}, job, mode, prompt }) {
  const p = String(prompt || '');
  const short = p.length > 30000 ? p.slice(0, 14000) + '\n…\n' + p.slice(-15000) : p;
  const custom = envKeys(def.id).map((p2) => setting(cfg, `${p2}_ARGS`)).find(Boolean) || '';
  let args = parseArgsTemplate(custom, def.id);
  if (!args) args = def.promptFlag ? [def.promptFlag, short] : [short];
  else args = args.map((a) => a.replace(/\{prompt\}/g, short).replace(/\{model\}/g, setting(cfg, `AI_ENGINE_${upper(def.id)}_MODEL`) || setting(cfg, `${upper(def.id)}_MODEL`)));
  if (custom && !args.some((a) => a.includes(short))) {
    // Custom template'da {prompt} bo'lmasa, prompt oxiriga qo'shiladi.
    if (!custom.includes('{prompt}')) args.push(short);
  }
  const model = setting(cfg, `AI_ENGINE_${upper(def.id)}_MODEL`) || setting(cfg, `${upper(def.id)}_MODEL`);
  if (model && def.modelFlag && !args.some((a) => a.includes('{model}')) && !custom.includes('{model}')) args.push(def.modelFlag, model);
  if (mode === 'full' && !(job && job.kind === 'chat') && def.fullFlag) args.push(def.fullFlag);
  return args;
}

function toResult(def, stdout, code = 0) {
  const j = agy.parseJsonOut(stdout);
  if (j && typeof j === 'object') {
    const text = String(j.response ?? j.result ?? j.text ?? j.message ?? j.content ?? '');
    const err = j.error ? (typeof j.error === 'string' ? j.error : (j.error.message || JSON.stringify(j.error))) : '';
    const st = String(j.status || '').toLowerCase();
    const isError = !!err || /error|fail|cancel|denied|quota/.test(st) || (!text.trim() && code !== 0);
    const u = j.usage || {};
    return {
      type: 'result', subtype: isError ? 'error' : 'success', is_error: isError,
      result: isError ? (err || text || `${def.name} xatosi (${st || 'kod ' + code})`) : text,
      total_cost_usd: 0, num_turns: j.num_turns,
      duration_ms: Math.round(Number(j.duration_seconds || 0) * 1000),
      usage: { input_tokens: Number(u.input_tokens) || 0, output_tokens: (Number(u.output_tokens) || 0) + (Number(u.thinking_tokens) || 0), cache_read_input_tokens: Number(u.cache_read_tokens) || 0 },
      engine: def.id,
    };
  }
  const text = String(stdout || '').trim();
  const isError = code !== 0;
  return {
    type: 'result', subtype: isError ? 'error' : 'success', is_error: isError,
    result: isError ? (text || `${def.name} xatosi (kod ${code})`) : (text || 'Natija yo\'q'),
    total_cost_usd: 0, engine: def.id,
  };
}

function nextEngine(cfg, currentId, exclude = []) {
  const list = detectEngines(cfg).filter((d) => d.ready !== false && !exclude.includes(d.id));
  const idx = list.findIndex((d) => d.id === currentId);
  return idx >= 0 ? list[idx + 1] || null : list[0] || null;
}

module.exports = {
  DEFINITIONS, definitions, getEngine, listEngineIds, findEngineBin, detectEngines, syncReady, checkEngineReady,
  buildPrompt, buildArgs, toResult, nextEngine,
};
