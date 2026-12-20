'use strict';
/**
 * OpenBot integratsiyasi: Makhsudov AI Agent vazifani foydalanuvchining OpenBot agentiga topshiradi.
 *
 * Har bir foydalanuvchi o'z kompyuterida OpenBot'ni o'rnatadi, OpenBot hisobi bilan kiradi va o'zi uchun
 * AI provayderni (masalan Claude) ulaydi. Shunda bot Claude Code CLI'siz ham ishlaydi: vazifa OpenBot
 * agentiga ketadi, natija shu yerga qaytadi.
 *
 * Ulanish: OpenBot'ning lokal avtomatlashtirish API'si (openbot-cli ishlatadigan rasmiy yo'l).
 *   <OpenBot profili>/automation/url va .../token fayllari (agent sozlamalarida «Local scripts» yoqilganda paydo bo'ladi).
 *   GET  /v1/agents                              -> [{ id, name, ... }]  (faqat «Local scripts» yoqilgan agentlar)
 *   POST /v1/agents/:id/messages {text, clientMessageId} -> { messageId, deliveries: [{ id, recipientAgentId, status }] }
 *   GET  /v1/agents/:id/deliveries/:deliveryId   -> { id, status, answer, error }
 *   GET  /v1/agents/:id/pending                  -> { prompts, approvals, browserTakeovers }
 * Token hech qachon logga, xabarga yoki xatoga yozilmaydi.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const SITE = 'https://openbot.run';
const ENDED = new Set(['completed', 'failed', 'interrupted', 'cancelled']);
const POLL_MS = 2000;
const REQUEST_TIMEOUT_MS = 30000;

/** Xato turlari: bot va UI shu kod bo'yicha foydalanuvchiga tushunarli matn chiqaradi. */
class OpenBotError extends Error {
  constructor(message, code, { stale = false, agents = null } = {}) {
    super(message);
    this.name = 'OpenBotError';
    this.code = code; // not_running | unreachable | not_found | choose_agent | failed | cancelled | timeout | bad_request
    this.stale = stale;
    if (agents) this.agents = agents;
  }
}

function envOf(cfg) { return { ...process.env, ...(cfg && cfg.OPENBOT_AUTOMATION_DIR ? { OPENBOT_AUTOMATION_DIR: cfg.OPENBOT_AUTOMATION_DIR } : {}) }; }

/** OpenBot profil papkasi (Windows %APPDATA%\OpenBot, macOS ~/Library/Application Support/OpenBot, Linux ~/.config/OpenBot). */
function profileDir(env = process.env) {
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'OpenBot');
  if (process.platform === 'win32') return path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'OpenBot');
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'OpenBot');
}

function automationDir(cfg = {}) {
  const env = envOf(cfg);
  return env.OPENBOT_AUTOMATION_DIR || path.join(profileDir(env), 'automation');
}

/** OpenBot ilovasi o'rnatilganmi (faqat fayl borligi tekshiriladi). */
function isInstalled(cfg = {}) {
  const env = envOf(cfg);
  const cands = [];
  if (process.platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    cands.push(path.join(local, 'Programs', 'OpenBot', 'OpenBot.exe'));
    if (env.ProgramFiles) cands.push(path.join(env.ProgramFiles, 'OpenBot', 'OpenBot.exe'));
  } else if (process.platform === 'darwin') {
    cands.push('/Applications/OpenBot.app', path.join(os.homedir(), 'Applications', 'OpenBot.app'));
  } else {
    cands.push('/opt/OpenBot/openbot', '/usr/bin/openbot', path.join(os.homedir(), 'Applications', 'OpenBot.AppImage'));
  }
  if (cands.some((c) => { try { fs.statSync(c); return true; } catch { return false; } })) return true;
  try { return fs.statSync(profileDir(env)).isDirectory(); } catch { return false; }
}

/** url va token (sinxron). Fayllar yo'q bo'lsa null: OpenBot yopiq yoki hech bir agentda «Local scripts» yoqilmagan. */
function connection(cfg = {}) {
  const dir = automationDir(cfg);
  try {
    const url = fs.readFileSync(path.join(dir, 'url'), 'utf8').trim();
    const token = fs.readFileSync(path.join(dir, 'token'), 'utf8').trim();
    if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(url) || !token) return null;
    return { url: url.replace(/\/+$/, ''), token };
  } catch { return null; }
}

/** Avtomatik rejim uchun tez tekshiruv: OpenBot ulanish fayllari bormi. */
function isConnected(cfg = {}) { return !!connection(cfg); }

function timeoutSignal(ms, outer) {
  const t = AbortSignal.timeout(ms);
  if (!outer) return t;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([t, outer]);
  return outer;
}

async function requestOnce(conn, method, p, body, { timeoutMs = REQUEST_TIMEOUT_MS, signal } = {}) {
  let res;
  try {
    res = await fetch(conn.url + p, {
      method,
      headers: { authorization: `Bearer ${conn.token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: timeoutSignal(timeoutMs, signal),
    });
  } catch (e) {
    if (signal && signal.aborted) throw new OpenBotError('OpenBot ishi to\'xtatildi', 'cancelled');
    throw new OpenBotError('OpenBot javob bermadi (ilova yopiq yoki qayta ishga tushmoqda)', 'unreachable', { stale: true });
  }
  const textBody = await res.text();
  let value = null;
  try { value = textBody ? JSON.parse(textBody) : null; } catch { /* JSON emas */ }
  if (res.ok) return value;
  const reason = value && typeof value.error === 'string' ? value.error.slice(0, 300) : `HTTP ${res.status}`;
  if (res.status === 401) throw new OpenBotError(`OpenBot ruxsat bermadi: ${reason}`, 'unreachable', { stale: true });
  if (res.status === 403) throw new OpenBotError(`OpenBot rad etdi: ${reason}`, 'unreachable');
  if (res.status === 404) throw new OpenBotError(`OpenBot topmadi: ${reason}`, 'not_found');
  throw new OpenBotError(`OpenBot xatosi: ${reason}`, res.status >= 500 ? 'failed' : 'bad_request');
}

/**
 * Bitta so'rov. OpenBot qayta ishga tushsa (url/token o'zgaradi) fayllar qayta o'qiladi va bir marta yana uriniladi.
 * POST'lar takrorlanishi xavfsiz: xabarda clientMessageId bor.
 */
async function request(cfg, conn, method, p, body, opts) {
  try {
    return await requestOnce(conn, method, p, body, opts);
  } catch (e) {
    if (!(e instanceof OpenBotError) || !e.stale) throw e;
    const fresh = connection(cfg);
    if (!fresh || (fresh.url === conn.url && fresh.token === conn.token)) throw e;
    Object.assign(conn, fresh);
    return requestOnce(conn, method, p, body, opts);
  }
}

function needConnection(cfg) {
  const conn = connection(cfg);
  if (!conn) {
    throw new OpenBotError(
      isInstalled(cfg)
        ? 'OpenBot ochiq emas yoki hech bir agentda «Local scripts» yoqilmagan (agent sozlamalari → Permissions → Local scripts).'
        : `OpenBot o'rnatilmagan. ${SITE} dan yuklab oling, OpenBot hisobi bilan kiring va provayderni (Claude) ulang.`,
      'not_running',
    );
  }
  return conn;
}

async function listAgents(cfg = {}, opts = {}) {
  const conn = needConnection(cfg);
  const list = await request(cfg, conn, 'GET', '/v1/agents', undefined, opts);
  return (Array.isArray(list) ? list : []).filter((a) => a && typeof a.id === 'string').map((a) => ({ id: a.id, name: String(a.name || a.id) }));
}

/**
 * Qaysi OpenBot agenti ishlaydi: OPENBOT_AGENT (id yoki ism) > «Local scripts» yoqilgan yagona agent.
 * Bir nechta agent bo'lsa va tanlanmagan bo'lsa: choose_agent xatosi (ro'yxat bilan).
 */
async function resolveAgent(cfg = {}, ref = cfg.OPENBOT_AGENT, opts = {}) {
  const agents = await listAgents(cfg, opts);
  if (!agents.length) throw new OpenBotError('OpenBot\'da «Local scripts» yoqilgan agent yo\'q.', 'not_found');
  const want = String(ref || '').trim();
  if (want) {
    const byId = agents.find((a) => a.id === want);
    if (byId) return byId;
    const named = agents.filter((a) => a.name.trim().toLocaleLowerCase() === want.toLocaleLowerCase());
    if (named.length === 1) return named[0];
    if (named.length > 1) throw new OpenBotError(`OpenBot'da «${want}» nomli ${named.length} ta agent bor: ID bilan tanlang.`, 'choose_agent', { agents });
    throw new OpenBotError(`OpenBot'da «${want}» agenti topilmadi yoki unda «Local scripts» yoqilmagan.`, 'not_found', { agents });
  }
  if (agents.length === 1) return agents[0];
  throw new OpenBotError(`OpenBot'da ${agents.length} ta agentda «Local scripts» yoqilgan: qaysi biri ishlashini tanlang (OPENBOT_AGENT).`, 'choose_agent', { agents });
}

const sleep = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(done, ms);
  function done() { clearTimeout(t); if (signal) signal.removeEventListener?.('abort', done); resolve(); }
  if (signal) { if (signal.aborted) done(); else signal.addEventListener('abort', done, { once: true }); }
});

/**
 * Vazifani OpenBot agentiga yuboradi va tugashini kutadi.
 * Agent odamdan javob kutsa (tasdiq, savol, brauzer), ish to'xtamaydi: onWaiting bir marta chaqiriladi va kutish davom etadi.
 * @returns {Promise<{ agent, deliveryId, status, answer, error, waitedForPerson }>}
 */
async function runTask({ cfg = {}, text, agent = null, timeoutMs = 30 * 60000, signal = null, clientMessageId = '', pollMs = POLL_MS, onAgent = null, onWaiting = null, onStatus = null } = {}) {
  const body = String(text || '');
  if (!body.trim()) throw new OpenBotError('Vazifa matni bo\'sh', 'bad_request');
  const conn = needConnection(cfg);
  const target = agent && agent.id ? agent : await resolveAgent(cfg, agent || cfg.OPENBOT_AGENT, { signal });
  if (onAgent) { try { onAgent(target); } catch { /* UI xatosi ishni to'xtatmaydi */ } }
  const base = `/v1/agents/${encodeURIComponent(target.id)}`;
  const receipt = await request(cfg, conn, 'POST', `${base}/messages`, { text: body, clientMessageId: clientMessageId || `mk-${crypto.randomUUID()}` }, { signal });
  const delivery = ((receipt && receipt.deliveries) || []).find((d) => d && d.recipientAgentId === target.id) || ((receipt && receipt.deliveries) || [])[0];
  if (!delivery || !delivery.id) throw new OpenBotError('OpenBot vazifani navbatga qo\'ymadi', 'failed');

  const deadline = Date.now() + Math.max(1000, timeoutMs);
  let last = delivery; let waited = false; let lastStatus = '';
  for (;;) {
    if (signal && signal.aborted) throw Object.assign(new OpenBotError('OpenBot ishi to\'xtatildi (OpenBot\'da agent ishni o\'zi tugatishi mumkin)', 'cancelled'), { deliveryId: delivery.id, agent: target });
    try {
      last = await request(cfg, conn, 'GET', `${base}/deliveries/${encodeURIComponent(delivery.id)}`, undefined, { signal });
      if (last && last.status !== lastStatus) {
        lastStatus = last.status;
        if (onStatus) { try { onStatus(lastStatus); } catch { /* e'tiborsiz */ } }
      }
      if (last && ENDED.has(last.status)) {
        return { agent: target, deliveryId: delivery.id, status: last.status, answer: typeof last.answer === 'string' ? last.answer : '', error: last.error ? String(last.error) : '', waitedForPerson: waited };
      }
      if (!waited && last && (last.status === 'running' || last.status === 'queued')) {
        const pending = await request(cfg, conn, 'GET', `${base}/pending`, undefined, { signal }).catch(() => null);
        const n = pending ? ['prompts', 'approvals', 'browserTakeovers'].reduce((s, k) => s + (Array.isArray(pending[k]) ? pending[k].length : 0), 0) : 0;
        if (n > 0) {
          waited = true;
          if (onWaiting) { try { onWaiting({ count: n, agent: target }); } catch { /* e'tiborsiz */ } }
        }
      }
    } catch (e) {
      if (e instanceof OpenBotError && e.code === 'cancelled') throw Object.assign(e, { deliveryId: delivery.id, agent: target });
      // OpenBot qayta ishga tushayotgan bo'lishi mumkin: muddat tugaguncha kutamiz
      if (!(e instanceof OpenBotError) || !e.stale || Date.now() >= deadline) throw e;
    }
    if (Date.now() >= deadline) {
      throw Object.assign(new OpenBotError(`OpenBot agenti belgilangan vaqtda tugatmadi (${last && last.status ? last.status : 'noma\'lum'}); ish OpenBot'da davom etishi mumkin`, 'timeout'), { deliveryId: delivery.id, agent: target });
    }
    await sleep(Math.min(pollMs, Math.max(0, deadline - Date.now())), signal);
  }
}

/** UI va /openbot buyrug'i uchun holat. Token qaytarilmaydi. */
async function status(cfg = {}, { timeoutMs = 5000 } = {}) {
  const out = { installed: isInstalled(cfg), connected: false, reachable: false, agents: [], agent: null, selected: String(cfg.OPENBOT_AGENT || ''), code: null, error: null };
  if (!connection(cfg)) {
    out.code = 'not_running';
    out.error = out.installed
      ? 'OpenBot ochiq emas yoki hech bir agentda «Local scripts» yoqilmagan'
      : 'OpenBot o\'rnatilmagan';
    return out;
  }
  out.connected = true;
  try {
    out.agents = await listAgents(cfg, { timeoutMs });
    out.reachable = true;
    try { out.agent = await resolveAgent(cfg, cfg.OPENBOT_AGENT, { timeoutMs }); } catch (e) { out.code = e.code || 'failed'; out.error = e.message; }
  } catch (e) {
    out.code = e.code || 'unreachable';
    out.error = e.message;
  }
  return out;
}

const TEAM_NOTE = [
  'DVIGATEL: OpenBot agenti (Makhsudov AI Agent topshirig\'i).',
  'Quyidagi Kibriddin ko\'rsatmalari Claude Code subagentlari uchun yozilgan. Bu yerda Peter (aniq topshiriq), Mark (dizayn), Jackson (kod)',
  'va Tester (sinov) bosqichlarini O\'ZING shu tartibda ketma-ket bajar, har bosqich natijasini hisobotda qisqa yoz.',
  'Javob oxiridagi maxsus qatorlar formati (OVOZ:, FILE:, TASK:, CALL:, MEMORY:) o\'zgarmaydi: bot ularni o\'qiydi.',
].join('\n');
const CHAT_NOTE = 'DVIGATEL: OpenBot agenti. Sen faqat suhbatdoshsan: fayl yaratma, o\'zgartirma va buyruq ishga tushirma. Javobni sof o\'zbekcha, qisqa yoz.';

/** OpenBot agentiga ketadigan matn: ishchi papkalar (mutlaq yo'llar), agent ko'rsatmasi va bot prompti. */
function buildOpenBotPrompt({ cfg = {}, job, base, mode }) {
  const chat = job && job.kind === 'chat';
  let brief = '';
  if (!chat) {
    try {
      brief = fs.readFileSync(path.join(cfg.ROOT || '.', '.claude', 'agents', 'kibriddin.md'), 'utf8').replace(/^---[\s\S]*?---\s*/, '').trim();
    } catch { /* ko'rsatma yo'q: faqat asosiy prompt */ }
  }
  const dirs = chat ? [] : [
    `ISHCHI PAPKA: ${cfg.ROOT || process.cwd()}`,
    `projects/ = ${cfg.PROJECTS_DIR || path.join(cfg.ROOT || process.cwd(), 'projects')} (barcha loyiha fayllari shu yerda yaratiladi).`,
    'FILE: qatorlarida yo\'lni «projects/<loyiha>/<fayl>» ko\'rinishida yoz (mutlaq yo\'l emas): bot faylni egasiga Telegram orqali yuboradi.',
    mode === 'full' ? 'RUXSAT: to\'liq rejim (fayl yaratish va buyruq ishga tushirish mumkin).' : 'RUXSAT: xavfsiz rejim: faqat o\'qi va tahlil qil, fayllarni o\'zgartirma, buyruq ishga tushirma.',
  ];
  return [chat ? CHAT_NOTE : TEAM_NOTE, ...dirs, brief, '---', base].filter(Boolean).join('\n\n');
}

/** OpenBot javobini jobs.js tushunadigan (Claude `result` hodisasi kabi) ko'rinishga keltiradi. */
function toResult(out) {
  if (!out) return null;
  const ok = out.status === 'completed';
  const answer = String(out.answer || '').trim();
  const isError = !ok || !answer;
  let msg = answer;
  if (isError) {
    const why = out.error || (ok ? 'agent javobsiz tugatdi' : out.status);
    msg = `OpenBot agenti (${out.agent ? out.agent.name : 'noma\'lum'}): ${why}${answer ? `\n${answer}` : ''}`;
  }
  return {
    type: 'result', subtype: isError ? 'error' : 'success', is_error: isError, result: msg,
    total_cost_usd: 0, usage: {}, engine: 'openbot', openbot_agent: out.agent ? out.agent.name : '', openbot_delivery: out.deliveryId || '',
  };
}

module.exports = {
  SITE, OpenBotError, ENDED, profileDir, automationDir, isInstalled, connection, isConnected,
  listAgents, resolveAgent, runTask, status, buildOpenBotPrompt, toResult,
};
