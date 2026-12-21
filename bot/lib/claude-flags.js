'use strict';
/**
 * 🍃 TOZA ISHGA TUSHIRISH — jamoa ishi foydalanuvchining shaxsiy Claude Code plaginlarini yuklamaydi.
 *
 * Nega kerak: foydalanuvchi hisobida o'nlab plagin bo'lsa, HAR BIR ish ularning ko'nikmalari, MCP serverlari va hook'larini
 * ham ochardi. O'lchov (93 plagin, bitta qisqa savol): 74 800 token; toza holatda 19 800 token. Bundan tashqari begona
 * «Stop» hook'lari osilib qolib, ish umuman tugamas edi.
 *
 * Bayroqlar faqat o'rnatilgan claude ularni bilsa qo'shiladi: `claude --help` bir marta o'qiladi va eslab qolinadi.
 * Eski versiyada yoki --help o'qilmasa hech narsa qo'shilmaydi: ish avvalgidek ishlayveradi.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const KNOWN = ['--effort', '--strict-mcp-config', '--settings', '--setting-sources', '--no-chrome', '--disable-slash-commands', '--tools'];
// Jamoa ishiga yetarli vositalar (MCP asboblari bunga kirmaydi: ular alohida ulanadi)
const TEAM_TOOLS = ['Agent', 'Bash', 'PowerShell', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TaskStop'];
const NONE = Object.freeze({ supported: new Set(), settingsFile: '', userSource: true });

const parseHelp = (text) => new Set(KNOWN.filter((f) => new RegExp(`(?:^|[\\s,])${f}(?=[\\s,=<\\[]|$)`, 'm').test(String(text || ''))));

/** Shaxsiy ~/.claude sozlamasi ish uchun muhimmi: kirish usuli, model, ruxsatlar yoki umumiy ko'rsatma bo'lsa u ham o'qiladi. */
function needsUserSource(home = os.homedir()) {
  const dir = process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  try { if (fs.statSync(path.join(dir, 'CLAUDE.md')).size > 0) return true; } catch { /* yo'q */ }
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8').replace(/^\uFEFF/, ''));
    return ['env', 'apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'forceLoginMethod', 'forceLoginOrgUUID', 'model', 'permissions'].some((k) => s[k] !== undefined);
  } catch (e) { return e.code !== 'ENOENT'; } // fayl bor, lekin o'qilmadi: xavfsiz tomoni — avvalgidek yuklansin
}

function createClaudeFlags({ cfg, log = console, spawnEngine = null, timeoutMs = 20000, home } = {}) {
  let found = null; let pending = null; let foundFor = '';

  function readHelp() {
    return new Promise((resolve) => {
      let out = ''; let child; let done = false;
      const end = (v) => { if (done) return; done = true; clearTimeout(t); resolve(v); };
      const t = setTimeout(() => { try { child && child.kill(); } catch { /* tugagan */ } end(''); }, timeoutMs);
      try { child = (spawnEngine || require('./antigravity').spawnEngine)(cfg.CLAUDE_BIN, ['--help'], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, NO_COLOR: '1' } }); }
      catch { end(''); return; }
      child.on('error', () => end(''));
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (d) => { out += d; });
      child.on('close', () => end(out));
    });
  }

  function writeSettings() {
    const file = path.join(cfg.DATA_DIR, 'claude-clean.json');
    const body = JSON.stringify({ disableAllHooks: true });
    try { if (fs.readFileSync(file, 'utf8') === body) return file; } catch { /* hali yo'q */ }
    fs.mkdirSync(cfg.DATA_DIR, { recursive: true });
    fs.writeFileSync(file, body);
    return file;
  }

  /** O'rnatilgan claude qaysi bayroqlarni biladi. Hech qachon xato otmaydi. */
  async function load() {
    // PREFIX_ARGS — sinovdagi soxta claude yoki o'rama buyruq: unga --help yuborilmaydi
    if ((cfg.PREFIX_ARGS || []).length || !cfg.CLAUDE_BIN) return NONE;
    if (found && foundFor === cfg.CLAUDE_BIN) return found;
    if (!pending) {
      const bin = cfg.CLAUDE_BIN;
      pending = readHelp().then((help) => {
        const supported = parseHelp(help);
        let settingsFile = '';
        try { if (supported.has('--settings')) settingsFile = writeSettings(); } catch (e) { log.warn?.('toza ishga tushirish fayli yozilmadi:', e.message); }
        const r = { supported, settingsFile, userSource: needsUserSource(home) };
        if (supported.size) { found = r; foundFor = bin; } // o'qilmagan bo'lsa keyingi ishda qayta uriniladi
        else log.warn?.('claude --help o\'qilmadi: ish tejamkor bayroqlarsiz boshlanadi');
        return r;
      }).finally(() => { pending = null; });
    }
    return pending;
  }

  return { load, info: () => (found ? { ready: true, flags: [...found.supported], userSource: found.userSource } : { ready: false, flags: [], userSource: true }) };
}

/**
 * Bitta ish uchun qo'shimcha argumentlar.
 *   work: { clean, skills } — Sozlamalar → Ish uslubi; effort: 'low'|'medium'|'high'|''.
 * `tools` ro'yxati alohida qaytadi: variadik bo'lgani uchun buildClaudeArgs uni oxirgi bayroqlar oldiga qo'yadi.
 */
function cleanArgs(flags, { chat = false, clean = true, skills = false, effort = '', safe = true } = {}) {
  const f = flags || NONE; const has = (x) => f.supported.has(x);
  const args = []; let tools = null;
  if (effort && has('--effort')) args.push('--effort', effort);
  if (!clean) return { args, tools };
  if (has('--strict-mcp-config')) args.push('--strict-mcp-config');
  if (f.settingsFile && has('--settings')) args.push('--settings', f.settingsFile);
  if (has('--no-chrome')) args.push('--no-chrome');
  const own = skills && !chat; // egasi o'z ko'nikmalarini yoqqan: plaginlar yuklanadi, begona hook va MCP baribir o'chiq
  if (!own && has('--disable-slash-commands')) args.push('--disable-slash-commands');
  if (!own && !f.userSource && has('--setting-sources')) args.push('--setting-sources', 'project,local');
  if (!chat && has('--tools')) tools = [...TEAM_TOOLS.filter((t) => !(safe && t === 'PowerShell')), ...(own ? ['Skill'] : [])];
  return { args, tools };
}

module.exports = { createClaudeFlags, cleanArgs, parseHelp, needsUserSource, TEAM_TOOLS, NONE };
