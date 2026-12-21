'use strict';
/**
 * Upgrade Studio — faqat lokal egasiga mo'ljallangan, ayrı chat-only service.
 *
 * Xavfsizlik chegarasi:
 * - Egasi Telegramga yuborilgan bir marta ishlatiladigan kod bilan tasdiqlanadi.
 * - Kod, panel tokeni, API kalitlari va engine autentifikatsiya fayllari UI'ga berilmaydi.
 * - Chat intentsiz, tekstoprovayder zanjirida ishlaydi; jamoa vazifasi/account amallari yo'q.
 * - Explicit CLI engine avtomatik failover qilmaydi. Upgrade bajarishi uchun alohida confirm kerak.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { maskSecrets, safeEqual, registerSecret } = require('./security');
const agy = require('./antigravity');
const cliEngines = require('./engines');
const openbot = require('./openbot');

const CODE_TTL_MS = 5 * 60 * 1000;
const OWNER_SESSION_MS = 30 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const MAX_MESSAGE_CHARS = 8000;
const MAX_HISTORY = 40;
const MAX_PROCESS_OUTPUT = 4 * 1024 * 1024;

const STUDIO_SYSTEM = `Sen Makhsudov AI Agent tizimining shaxsiy Upgrade Studiyasisan.
Foydalanuvchi faqat egasi Telegram tasdig'idan o'tgan lokal egadir. Uzbek tilida aniq, practical va professional javob ber.
Bu bo'limda jamoa vazifasini avtomatik yaratma, Telegram hisobiga kirma, xabar yuborma, qo'ng'iroq qilma va kompyuterni boshqarma.
Faqat so'ralgan upgrade bo'limini tahlil qil, tegishli kod/design tavsiyasi ber. Agar aniq o'zgartirish so'ralgan bo'lsa, avval qisqa plan va xavfni ayt.
MCP, plugin va skill katalogi mavjud bo'lsa, faqat ro'yxatdan o'tgan lokal vositalardan foydalan. Sir, token, parol yoki maxfiy faylini so'ramang va qaytarmang.`;

function errorText(error) {
  return maskSecrets(String((error && error.message) || error || 'Noma\'lum xato')).replace(/\s+/g, ' ').trim().slice(0, 500);
}
function failure(error, code = 'studio_error') {
  return { ok: false, error: errorText(error), code };
}
function messageOf(value) {
  return String(value == null ? '' : value).trim().slice(0, MAX_MESSAGE_CHARS);
}
function hashCode(code, salt) {
  return crypto.createHash('sha256').update(`${salt}:${String(code || '')}`).digest('hex');
}
function relativeName(root, file) {
  try { return path.relative(root, file).split(path.sep).join('/'); } catch { return path.basename(file); }
}

/** Faqat SKILL.md fayli bor papkalarni katalogga olamiz; kodni ishga tushirmaymiz. */
function discoverSkills(root) {
  const out = [];
  const seen = new Set();
  for (const dir of ['.agents/skills', '.claude/skills', '.vibe/skills'].map((p) => path.join(root, p))) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const skillDir = path.join(dir, entry.name);
      const manifest = path.join(skillDir, 'SKILL.md');
      try { if (!fs.statSync(manifest).isFile()) continue; } catch { continue; }
      const id = entry.name.toLowerCase();
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, name: entry.name, path: relativeName(root, skillDir), kind: 'skill' });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Plugin manifestini o'qiymiz, lekin plugin kodini avtomatik اجرا qilmaymiz. */
function discoverPlugins(root) {
  const out = [];
  const seen = new Set();
  for (const dir of ['.vibe/plugins', '.agents/plugins', 'plugins'].map((p) => path.join(root, p))) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const pluginDir = path.join(dir, entry.name);
      const manifestPath = ['plugin.json', 'package.json'].map((n) => path.join(pluginDir, n)).find((p) => {
        try { return fs.statSync(p).isFile(); } catch { return false; }
      });
      if (!manifestPath) continue;
      let manifest = {};
      try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) || {}; } catch { manifest = {}; }
      const id = String(manifest.id || manifest.name || entry.name).toLowerCase().replace(/[^a-z0-9_-]/g, '-');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id, name: String(manifest.name || entry.name).slice(0, 100),
        version: String(manifest.version || '').slice(0, 40),
        description: String(manifest.description || '').slice(0, 240),
        path: relativeName(root, pluginDir), kind: 'plugin',
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function parseClaudeOutput(stdout, code, stderr) {
  const lines = String(stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let result = null;
  for (const line of lines) {
    try {
      const event = JSON.parse(line);
      if (event && event.type === 'result') result = event;
    } catch { /* oddiy matn yoki log qatori */ }
  }
  if (result) {
    const text = String(result.result || result.text || result.message || '').trim();
    if (result.is_error || result.subtype === 'error') return { error: text || 'Claude Code xatosi' };
    return { text, usage: result.usage || {} };
  }
  if (code !== 0) return { error: String(stderr || stdout || `Claude Code xatosi (${code})`).slice(-1200) };
  const text = String(stdout || '').trim();
  return text ? { text } : { error: 'Claude Code bo\'sh natija qaytardi' };
}

function normalizeEngineResult(result, stdout, code, stderr) {
  if (!result) return { error: String(stderr || stdout || 'Engine natija qaytarmadi').slice(-1200) };
  if (result.is_error) return { error: String(result.result || result.error || 'Engine xatosi').slice(-1200) };
  return { text: String(result.result || result.text || '').trim(), usage: result.usage || {} };
}

function killTree(child) {
  if (!child) return;
  if (process.platform === 'win32' && child.pid) {
    try { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch { /* keyingisi */ }
  }
  try { child.kill(); } catch { /* jarayon tugagan */ }
}

function createUpgradeStudio({
  cfg, llm, log = console, fetchImpl = globalThis.fetch, getMcpTools = null,
  historyFile = null,
  now = () => Date.now(),
} = {}) {
  if (!cfg) throw new Error('Upgrade Studio uchun cfg kerak');
  const storeFile = historyFile || path.join(cfg.DATA_DIR || process.cwd(), 'upgrade-studio-history.json');
  for (const key of ['TOKEN', 'PANEL_TOKEN', 'CALL_SECRET', 'TG_API_HASH']) if (cfg[key]) registerSecret(cfg[key]);
  let challenge = null;
  let verifiedUntil = 0;
  let history = readHistory(storeFile);

  function readHistory(file) {
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!value || !Array.isArray(value.turns)) return [];
      return value.turns.filter((x) => x && (x.role === 'user' || x.role === 'model') && typeof x.text === 'string')
        .map((x) => ({ role: x.role, text: x.text.slice(0, MAX_MESSAGE_CHARS), at: Number(x.at) || 0 })).slice(-MAX_HISTORY);
    } catch { return []; }
  }
  function saveHistory() {
    try {
      fs.mkdirSync(path.dirname(storeFile), { recursive: true });
      const tmp = `${storeFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ turns: history }, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, storeFile);
    } catch (e) { log.warn?.('Upgrade Studio tarixi saqlanmadi:', errorText(e)); }
  }
  function appendHistory(message, answer) {
    const at = now();
    history.push({ role: 'user', text: maskSecrets(message).slice(0, MAX_MESSAGE_CHARS), at }, { role: 'model', text: maskSecrets(answer).slice(0, MAX_MESSAGE_CHARS), at });
    history = history.slice(-MAX_HISTORY);
    saveHistory();
  }
  function isVerified() { return now() < verifiedUntil; }
  function ownerRequired() { return failure('Upgrade Studio uchun avval egasi Telegram tasdig\'i kerak', 'owner_required'); }
  function ownerStatus() {
    return {
      configured: !!(cfg.TOKEN && cfg.OWNER_ID),
      verified: isVerified(),
      expiresAt: isVerified() ? verifiedUntil : 0,
      challengeActive: !!challenge && now() < challenge.expiresAt,
    };
  }

  function capabilities() {
    const root = cfg.ROOT || process.cwd();
    let mcpTools = [];
    try { mcpTools = getMcpTools ? getMcpTools() : []; } catch { mcpTools = []; }
    const safeMcpTools = (Array.isArray(mcpTools) ? mcpTools : []).slice(0, 100).map((t) => ({
      name: String(t && t.name || '').slice(0, 100),
      description: String(t && t.description || '').slice(0, 300),
      permissionLevel: Number(t && t.permissionLevel) || 1,
    })).filter((t) => t.name);
    return {
      mcp: [
        { id: 'makhsudov-agent', name: 'Makhsudov Agent MCP', kind: 'mcp', tools: safeMcpTools },
        { id: 'upgrade-studio', name: 'Upgrade Studio MCP', kind: 'mcp', tools: [
          { name: 'studio_holatin', description: 'Upgrade Studio holati va katalogi', permissionLevel: 1 },
          { name: 'studio_chat', description: 'Faqat egasiga mo\'ljallangan tekstoprovayder chat', permissionLevel: 2 },
          { name: 'studio_upgrade', description: 'Aniq confirm bilan upgrade so\'rovi', permissionLevel: 3 },
        ] },
      ],
      plugins: discoverPlugins(root),
      skills: discoverSkills(root),
    };
  }

  function capabilityContext() {
    const c = capabilities();
    const names = (items) => items.map((x) => x.name).filter(Boolean).join(', ');
    return [
      `MCP katalogi: ${names(c.mcp.flatMap((x) => x.tools)) || 'hali bo\'sh'}`,
      `Plugin katalogi: ${names(c.plugins) || 'hali topilmadi'}`,
      `Skill katalogi: ${names(c.skills) || 'hali topilmadi'}`,
      'Plugin manifesti kontekst uchun; plugin kodini avtomatik اجرا qilma.',
    ].join('\n');
  }

  /** Lokal SKILL.md ko'rsatmalarini faqat chat kontekstiga qo'shamiz; status DTOga chiqarilmaydi. */
  function skillContext() {
    const root = cfg.ROOT || process.cwd();
    const chunks = [];
    let total = 0;
    for (const skill of discoverSkills(root)) {
      const file = path.resolve(root, skill.path, 'SKILL.md');
      const rel = path.relative(root, file);
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
      try {
        const text = fs.readFileSync(file, 'utf8').slice(0, 12000);
        total += text.length;
        if (total > 40000) break;
        chunks.push(`SKILL: ${skill.name}\n${text}`);
      } catch { /* noma'lum skill e'tiborsiz */ }
    }
    return chunks.join('\n\n');
  }

  async function sendOwnerChallenge() {
    if (!cfg.TOKEN || !cfg.OWNER_ID) return failure('Telegram bot tokeni va OWNER_ID sozlanmagan', 'owner_not_configured');
    if (isVerified()) return failure('Hozir ega tasdiqlagan', 'already_verified');
    if (challenge && now() < challenge.expiresAt) return failure('Kod allaqachon yuborildi. 5 minut kuting yoki yangi kod so\'rang', 'challenge_active');
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const salt = crypto.randomBytes(16).toString('hex');
    challenge = { hash: hashCode(code, salt), salt, expiresAt: now() + CODE_TTL_MS, attempts: 0 };
    const text = `🔐 Upgrade Studio egasi tasdig'i\n\nKod: ${code}\n\nBu kod 5 minut amal qiladi. Uni dasturning Upgrade Studio bo'limiga kiriting. Hechkimga bermang.`;
    try {
      if (typeof fetchImpl !== 'function') throw new Error('Telegram so\'rovi mavjud emas');
      const res = await fetchImpl(`${String(cfg.API_BASE || 'https://api.telegram.org').replace(/\/+$/, '')}/bot${cfg.TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: cfg.OWNER_ID, text }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok === false || body.ok !== true) throw new Error(body.description || `Telegram HTTP ${res.status || ''}`);
      log.info?.('Upgrade Studio: egasiga tasdiq kodi yuborildi');
      return { ok: true, expiresIn: CODE_TTL_MS / 1000 };
    } catch (e) {
      challenge = null;
      return failure(e, 'telegram_failed');
    }
  }

  async function ownerAction(body = {}) {
    const action = String(body.action || '').toLowerCase();
    try {
      if (action === 'start') return await sendOwnerChallenge();
      if (action === 'lock') {
        verifiedUntil = 0; challenge = null;
        return { ok: true, verified: false };
      }
      if (action !== 'verify') return failure('action: start, verify yoki lock', 'bad_request');
      if (!challenge || now() >= challenge.expiresAt) {
        challenge = null;
        return failure('Tasdiq kodi eskirgan. Avval yangi kod so\'rang', 'challenge_expired');
      }
      if (challenge.attempts >= MAX_CODE_ATTEMPTS) {
        challenge = null;
        return failure('Kod urinishlari tugadi. Yangidan kod so\'rang', 'too_many_attempts');
      }
      const code = String(body.code || '').replace(/\D/g, '').slice(0, 6);
      if (!/^\d{6}$/.test(code)) return failure('Kod 6 raqamlardan iborat bo\'lishi kerak', 'invalid_code');
      const candidate = hashCode(code, challenge.salt);
      if (!safeEqual(candidate, challenge.hash)) {
        challenge.attempts++;
        return failure('Kod noto\'g\'ri', 'invalid_code');
      }
      verifiedUntil = now() + OWNER_SESSION_MS;
      challenge = null;
      log.info?.('Upgrade Studio: ega Telegram tasdig\'idan o\'tdi');
      return { ok: true, verified: true, expiresAt: verifiedUntil };
    } catch (e) { return failure(e); }
  }

  async function engineStatuses(deep = false) {
    const out = [];
    const claudePath = agy.findClaude(cfg);
    const agyPath = agy.findAgyBin(cfg);
    out.push({
      id: 'claude', name: 'Claude Code', kind: 'cli', installed: !!claudePath, path: claudePath,
      ready: !!claudePath && (deep ? await agy.checkClaudeReady(cfg).catch(() => false) : agy.claudeReady(cfg)),
    });
    out.push({
      id: 'antigravity', name: 'Google Antigravity', kind: 'cli', installed: !!agyPath, path: agyPath,
      ready: !!agyPath && (deep ? await agy.checkAgyReady(cfg).catch(() => false) : agy.agyReady(cfg)),
    });
    await Promise.all(cliEngines.definitions(cfg).map(async (def) => {
      const bin = cliEngines.findEngineBin(def, cfg);
      let ready = false;
      if (bin) {
        try { ready = deep ? await cliEngines.checkEngineReady(def, cfg) : cliEngines.syncReady(def, cfg); } catch { ready = false; }
      }
      out.push({ id: def.id, name: def.name, kind: 'cli', installed: !!bin, path: bin, ready: !!ready, custom: !!def.custom });
    }));
    let ob;
    if (deep) {
      try {
        const s = await openbot.status(cfg, { timeoutMs: 2500 });
        ob = { installed: s.installed, connected: s.connected, reachable: s.reachable, agents: (s.agents || []).map((a) => ({ id: a.id, name: a.name })) };
      } catch (e) { ob = { installed: openbot.isInstalled(cfg), connected: openbot.isConnected(cfg), reachable: false, error: errorText(e) }; }
    } else ob = { installed: openbot.isInstalled(cfg), connected: openbot.isConnected(cfg), reachable: false, agents: [] };
    out.push({ id: 'openbot', name: 'OpenBot', kind: 'api', ...ob });
    return out;
  }

  async function status({ deep = false } = {}) {
    const owner = ownerStatus();
    // Qulf ochilmagan bo'lsa hech qanday chat/xotira/engine katalogi qaytmaydi.
    if (!owner.verified) return { ok: true, owner, engines: [], providers: [], capabilities: { mcp: [], plugins: [], skills: [] }, history: [] };
    let providers = [];
    try { providers = llm && llm.describe ? llm.describe() : []; } catch { providers = []; }
    return {
      ok: true, owner,
      engines: await engineStatuses(!!deep),
      providers: (Array.isArray(providers) ? providers : []).map((p) => ({ name: String(p.name || '').slice(0, 100), configured: !!p.configured, skipped: !!p.skipped })),
      capabilities: capabilities(),
      history: history.map((x) => ({ role: x.role === 'model' ? 'assistant' : 'user', text: maskSecrets(x.text), at: x.at })),
    };
  }

  function historyBlock() {
    return history.slice(-12).map((x) => `${x.role === 'user' ? 'Foydalanuvchi' : 'Assistant'}: ${maskSecrets(x.text)}`).join('\n\n');
  }
  function basePrompt(message) {
    return [STUDIO_SYSTEM, capabilityContext(), skillContext(), historyBlock(), `Foydalanuvchi: ${message}`].filter(Boolean).join('\n\n');
  }

  async function llmChat(message, provider) {
    if (!llm || typeof llm.chat !== 'function') return failure('AI providers sozlanmagan', 'llm_unavailable');
    const prior = history.slice(-24).map((x) => ({ role: x.role, text: x.text }));
    const out = await llm.chat({
      system: `${STUDIO_SYSTEM}\n\n${capabilityContext()}\n\n${skillContext()}`,
      history: [...prior, { role: 'user', text: message }],
      maxTokens: 2500, temperature: 0.4, timeoutMs: 45000,
      only: provider ? String(provider).slice(0, 100) : null,
    });
    const answer = maskSecrets(String(out && out.text || '').trim());
    if (!answer) throw new Error('AI bo\'sh javob qaytardi');
    appendHistory(message, answer);
    return { ok: true, reply: answer, provider: out.provider || provider || 'llm', engine: 'llm' };
  }

  function runProcess({ bin, args, prompt = '', parse, timeoutMs = 120000 }) {
    return new Promise((resolve) => {
      let child;
      try {
        child = agy.spawnEngine(bin, args, {
          cwd: cfg.ROOT || process.cwd(), env: { ...process.env, NO_COLOR: '1' }, stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch (e) { resolve(failure(e, 'engine_spawn')); return; }
      let stdout = ''; let stderr = ''; let spawnError = null; let settled = false;
      const finish = (value) => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); };
      const timer = setTimeout(() => {
        killTree(child);
        finish(failure('Engine vaqt tugadi', 'engine_timeout'));
      }, timeoutMs);
      child.stdout?.setEncoding('utf8'); child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', (d) => { stdout += d; if (stdout.length > MAX_PROCESS_OUTPUT) stdout = stdout.slice(-MAX_PROCESS_OUTPUT); });
      child.stderr?.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
      child.once('error', (e) => { spawnError = e; finish(failure(e, 'engine_spawn')); });
      child.once('close', (code) => {
        if (spawnError) { finish(failure(spawnError, 'engine_spawn')); return; }
        try { finish(parse ? parse(stdout, code, stderr) : normalizeEngineResult(null, stdout, code, stderr)); }
        catch (e) { finish(failure(e, 'engine_parse')); }
      });
      if (child.stdin) {
        child.stdin.on('error', () => {});
        try { child.stdin.end(prompt || ''); } catch (e) { finish(failure(e, 'engine_stdin')); }
      }
    });
  }

  async function runCliEngine({ engine, message, mode, kind }) {
    const id = String(engine || '').toLowerCase();
    const job = { kind, text: message };
    const base = basePrompt(message);
    if (id === 'claude') {
      const bin = agy.findClaude(cfg);
      if (!bin) return failure('Claude Code executable topilmadi', 'engine_missing');
      if (!agy.claudeReady(cfg)) return failure('Claude Code ga avval kirish kerak', 'engine_auth');
      const runCfg = { ...cfg, CLAUDE_BIN: bin, PREFIX_ARGS: Array.isArray(cfg.PREFIX_ARGS) ? cfg.PREFIX_ARGS : [] };
      let brief = '';
      try { brief = fs.readFileSync(path.join(cfg.ROOT || '.', '.claude', 'agents', kind === 'chat' ? 'suhbat.md' : 'kibriddin.md'), 'utf8').replace(/^---[\s\S]*?---\s*/, '').trim(); } catch { /* ko'rsatma yo'q */ }
      const prompt = [STUDIO_SYSTEM, capabilityContext(), skillContext(), brief, historyBlock(), `Foydalanuvchi: ${message}`].filter(Boolean).join('\n\n');
      const args = require('./modes').buildClaudeArgs({
        cfg: runCfg, job, mode, agent: kind === 'chat' ? 'suhbat' : 'kibriddin',
        maxBudgetUsd: kind === 'chat' ? Number(cfg.CHAT_MAX_BUDGET_USD) || 0 : 0,
      });
      const out = await runProcess({ bin, args, prompt, parse: (stdout, code, stderr) => parseClaudeOutput(stdout, code, stderr), timeoutMs: kind === 'chat' ? 90000 : 180000 });
      return finishEngine(out, message, id);
    }
    if (id === 'antigravity' || id === 'agy') {
      const bin = agy.findAgyBin(cfg);
      if (!bin) return failure('Google Antigravity executable topilmadi', 'engine_missing');
      if (!agy.agyReady(cfg)) return failure('Google Antigravity ga avval kirish kerak', 'engine_auth');
      const prompt = agy.buildAgyPrompt({ root: cfg.ROOT || '.', job, base });
      const args = agy.buildAgyArgs({ cfg, job, mode, prompt });
      const out = await runProcess({ bin, args, parse: (stdout, code, stderr) => {
        const result = agy.toResult(stdout, code);
        if (result) return normalizeEngineResult(result, stdout, code, stderr);
        return code === 0 && String(stdout || '').trim() ? { text: String(stdout).trim() } : { error: String(stderr || stdout || 'Antigravity xatosi').slice(-1200) };
      }, timeoutMs: kind === 'chat' ? 90000 : 180000 });
      return finishEngine(out, message, 'antigravity');
    }
    if (id === 'openbot') {
      if (!openbot.isConnected(cfg)) return failure('OpenBot ulangan emas yoki Local scripts yoqilmagan', 'engine_auth');
      const prompt = openbot.buildOpenBotPrompt({ cfg, job, base, mode });
      try {
        const out = await openbot.runTask({ cfg, text: prompt, agent: cfg.OPENBOT_AGENT || null, timeoutMs: kind === 'chat' ? 90000 : 180000 });
        return finishEngine(normalizeEngineResult(openbot.toResult(out), '', 0, out && out.error), message, 'openbot');
      } catch (e) { return failure(e, 'engine_failed'); }
    }
    const def = cliEngines.getEngine(id, cfg);
    if (!def) return failure(`Noma'lum engine: ${id}`, 'engine_unknown');
    const bin = cliEngines.findEngineBin(def, cfg);
    if (!bin) return failure(`${def.name} executable topilmadi`, 'engine_missing');
    if (!cliEngines.syncReady(def, cfg)) return failure(`${def.name} ga avval kirish/kalit sozlash kerak`, 'engine_auth');
    let prompt;
    let args;
    try {
      prompt = cliEngines.buildPrompt(def, { root: cfg.ROOT || '.', job, base });
      args = cliEngines.buildArgs(def, { cfg, job, mode, prompt });
    } catch (e) { return failure(e, 'engine_args'); }
    const out = await runProcess({ bin, args, parse: (stdout, code, stderr) => normalizeEngineResult(cliEngines.toResult(def, stdout, code), stdout, code, stderr), timeoutMs: kind === 'chat' ? 90000 : 180000 });
    return finishEngine(out, message, def.id);
  }

  function finishEngine(out, message, engine) {
    if (!out || out.ok === false) return out || failure('Engine natija qaytarmadi');
    if (out.error) return failure(out.error, 'engine_failed');
    const answer = maskSecrets(String(out.text || '').trim());
    if (!answer) return failure('Engine bo\'sh natija qaytardi', 'engine_empty');
    appendHistory(message, answer);
    return { ok: true, reply: answer, provider: engine, engine, usage: out.usage || {} };
  }

  async function chat(body = {}) {
    if (!isVerified()) return ownerRequired();
    const message = messageOf(body.message);
    if (!message) return failure('Xabar matni bo\'sh', 'bad_request');
    const engine = String(body.engine || 'llm').toLowerCase();
    try {
      if (!engine || engine === 'llm' || engine === 'auto') return await llmChat(message, body.provider);
      return await runCliEngine({ engine, message, mode: 'safe', kind: 'chat' });
    } catch (e) { return failure(e, 'chat_failed'); }
  }

  async function run(body = {}) {
    if (!isVerified()) return ownerRequired();
    if (body.confirm !== 'upgrade') return failure('Upgrade uchun confirm: "upgrade" yuborilishi shart', 'confirmation_required');
    const message = messageOf(body.message);
    if (!message) return failure('Upgrade topshirihi bo\'sh', 'bad_request');
    const engine = String(body.engine || '').toLowerCase();
    if (!engine || engine === 'llm' || engine === 'auto') return failure('Upgrade uchun explicit CLI engine tanlang', 'engine_required');
    // Full permission mode faqat egasining alohida o'zgartirish roziligida.
    const mode = body.allowEdits === true ? 'full' : 'safe';
    try { return await runCliEngine({ engine, message, mode, kind: 'task' }); }
    catch (e) { return failure(e, 'upgrade_failed'); }
  }

  async function reset() {
    if (!isVerified()) return ownerRequired();
    history = []; saveHistory();
    return { ok: true };
  }

  return { status, ownerAction, chat, run, reset, capabilities, isVerified, ownerStatus };
}

module.exports = {
  createUpgradeStudio, discoverSkills, discoverPlugins, parseClaudeOutput, normalizeEngineResult,
  hashCode, STUDIO_SYSTEM, CODE_TTL_MS, OWNER_SESSION_MS, MAX_CODE_ATTEMPTS,
};
