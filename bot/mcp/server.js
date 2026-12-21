#!/usr/bin/env node
'use strict';
/**
 * MAKHSUDOV AGENT — MCP SERVER (Model Context Protocol, stdio, JSON-RPC 2.0, tashqi kutubxonasiz)
 *
 * Butun tizimni istalgan MCP mijozga ochadi: OpenBot, Claude Code, Claude Desktop, Cursor va h.k.
 *   • agent Telegram HISOBI: yangi xabarlar, suhbatlar, chatni o'qish (lokal sidecar, "o'qildi" belgilanmaydi)
 *   • hisobdan YUBORISH: faqat so'rov — egasi Telegramda ✅ bosmaguncha hech narsa ketmaydi
 *   • agent JAMOASI: vazifa topshirish, ish holati, to'xtatish, navbat, bugungi xarajat, loyihalar
 *   • DVIGATEL: tanlangan AI dvigateli va OpenBot ulanishi
 *   • Obsidian XOTIRASI: qidiruv
 *   • egasiga Telegram orqali xabar
 *
 * Ulash:
 *   O'rnatilgan dastur (Node shart emas):  "<...>\Makhsudov AI Agent.exe" --mcp-server
 *   Manba koddan:                          node bot/mcp/server.js   (loyiha ildizida .mcp.json bor)
 *   Claude Desktop / Cursor:  { "mcpServers": { "makhsudov-agent": { "command": "...", "args": [...] } } }
 *   Botda /mcp yoki ilovada Sozlamalar → OpenBot tayyor sozlamani ko'rsatadi.
 *
 * Sozlamalar qayerdan: --env-file/--data-dir > BOT_ENV_FILE > bot/.env (manba kod) > o'rnatilgan dastur papkasi
 * (Windows: %APPDATA%\Makhsudov AI Agent, macOS: ~/Library/Application Support/..., Linux: ~/.config/...).
 *
 * Xavfsizlik: hamma chaqiruv data/mcp-audit.jsonl ga yoziladi (argumentlar qisqartirilib, sirlar yashirilib).
 * Sirlar (.env, tokenlar, sessiya) hech qachon qaytarilmaydi. stdout faqat JSON-RPC uchun: loglar stderr ga.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const PRODUCT_NAME = 'Makhsudov AI Agent';

/** O'rnatilgan dasturning sozlamalar papkasi (app/main.js: appData + PRODUCT_NAME). */
function installedUserData({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  if (platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), PRODUCT_NAME);
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', PRODUCT_NAME);
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), PRODUCT_NAME);
}

/**
 * Qaysi .env va data papkasi ishlatilishini aniqlaydi va env ga yozadi (config.js yuklanishidan OLDIN).
 * Qaytaradi: 'args' | 'env' | 'source' | 'installed' | 'none'.
 */
function discoverRuntime(argv = [], env = process.env, opts = {}) {
  const arg = (name) => {
    const i = argv.indexOf(name);
    if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1];
    const eq = argv.find((a) => a.startsWith(`${name}=`));
    return eq ? eq.slice(name.length + 1) : '';
  };
  const envFile = arg('--env-file');
  const dataDir = arg('--data-dir');
  if (dataDir) env.BOT_DATA_DIR = path.resolve(dataDir);
  if (envFile) { env.BOT_ENV_FILE = path.resolve(envFile); return 'args'; }
  if (env.BOT_ENV_FILE) return 'env';
  const sourceEnv = opts.sourceEnv || path.join(__dirname, '..', '.env');
  if (fs.existsSync(sourceEnv)) return 'source';
  const ud = opts.userData || installedUserData({ env, ...opts });
  if (fs.existsSync(path.join(ud, '.env'))) {
    env.BOT_ENV_FILE = path.join(ud, '.env');
    if (!env.BOT_DATA_DIR) env.BOT_DATA_DIR = path.join(ud, 'data');
    if (!env.BOT_PROJECTS_DIR) env.BOT_PROJECTS_DIR = path.join(ud, 'workspace', 'projects');
    return 'installed';
  }
  return 'none';
}

const RUNTIME = require.main === module ? discoverRuntime(process.argv.slice(2), process.env) : 'host';

const cfg = require('../lib/config');
const { maskSecrets } = require('../lib/security');

const SERVER = { name: 'makhsudov-agent', title: 'Makhsudov AI Agent', version: '5.0.0' };
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SIDECAR = cfg.CALL_SIDECAR_URL || 'http://127.0.0.1:8791';
const PANEL = `http://127.0.0.1:${cfg.PANEL_PORT || 8787}`;
const AUDIT = path.join(cfg.DATA_DIR, 'mcp-audit.jsonl');
const log = (...a) => process.stderr.write(`[mcp] ${a.join(' ')}\n`);

// ---------- kalitlar: avval o'z .env, 401/403 bo'lsa boshqa ma'lum .env lar (manba kod va o'rnatilgan dastur) ----------
function envValue(file, key) {
  try {
    const m = fs.readFileSync(file, 'utf8').match(new RegExp(`^${key}\\s*=\\s*(.+)$`, 'm'));
    return m ? m[1].trim().replace(/^(['"])(.*)\1$/, '$2') : '';
  } catch { return ''; }
}
function candidates(key) {
  const files = [cfg.ENV_FILE, path.join(__dirname, '..', '.env'), path.join(installedUserData(), '.env')];
  const out = [];
  const add = (v) => { if (v && !out.includes(v)) out.push(v); };
  add(cfg[key]);
  for (const f of files) add(envValue(f, key));
  return out;
}
const working = {}; // key -> ishlagan qiymat (faqat xotirada)

class HttpError extends Error {
  constructor(message, status, code = '') { super(message); this.status = status; this.code = code; }
}

async function http(url, { method = 'GET', headers = {}, body, timeout = 20000 } = {}) {
  let res;
  try {
    res = await fetch(url, { method, headers, body: body == null ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    const where = url.startsWith(SIDECAR)
      ? 'agent hisobi sidecar\'i (ilovada Telegram hisobini ulang)'
      : 'Makhsudov AI Agent boti (ilovani oching yoki botni ishga tushiring)';
    throw new HttpError(`${where} ishlamayapti yoki javob bermadi: ${e.cause?.code || e.name}`, 0);
  }
  const txt = await res.text();
  let j; try { j = JSON.parse(txt); } catch { j = { raw: txt.slice(0, 300) }; }
  if (!res.ok || (j && j.ok === false)) throw new HttpError(maskSecrets((j && (j.error || j.raw)) || `HTTP ${res.status}`), res.status, j && j.code);
  return j;
}

/** Kalit bilan so'rov: 401/403 da keyingi ma'lum kalitni sinaydi (ilova va manba kod .env lari farq qilishi mumkin). */
async function withKey(key, call) {
  const list = candidates(key);
  const order = working[key] && list.includes(working[key]) ? [working[key], ...list.filter((v) => v !== working[key])] : list;
  if (!order.length) order.push('');
  let lastErr;
  for (const value of order) {
    try {
      const r = await call(value);
      working[key] = value;
      return r;
    } catch (e) {
      lastErr = e;
      if (!(e instanceof HttpError) || (e.status !== 401 && e.status !== 403) || e.code === 'owner_required') throw e;
    }
  }
  if (lastErr && (lastErr.status === 401 || lastErr.status === 403) && lastErr.code !== 'owner_required') {
    throw new HttpError(key === 'PANEL_TOKEN'
      ? 'Bot paneli kalitni qabul qilmadi: MCP server boshqa sozlamalarni o\'qiyapti. Ilovadagi tayyor sozlamadan (/mcp) foydalaning yoki --env-file bilan .env ni ko\'rsating.'
      : 'Agent hisobi sidecar\'i kalitni qabul qilmadi: --env-file bilan ilovaning .env faylini ko\'rsating.', lastErr.status);
  }
  throw lastErr;
}

const sidecar = (p, body) => withKey('CALL_SECRET', (secret) => http(SIDECAR + p, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-call-secret': secret }, body,
}));
const panel = (p, body) => withKey('PANEL_TOKEN', (token) => http(PANEL + p, {
  method: body ? 'POST' : 'GET',
  headers: { authorization: `Bearer ${token}`, 'x-panel': '1', 'content-type': 'application/json' },
  body,
}));

/** Ishlayotgan bot /api/cancel ga ish raqamini qabul qiladimi (5.x bilan birga chiqqan /api/openbot bor bo'lsa, ha). */
async function panelKnowsJobIds() {
  try { await panel('/api/openbot'); return true; } catch (e) {
    if (e instanceof HttpError && e.status === 404) return false;
    throw e;
  }
}

const ago =(sec) => { const d = Math.max(0, Math.floor(Date.now() / 1000 - sec)); return d < 60 ? `${d}s` : d < 3600 ? `${Math.floor(d / 60)} daq` : d < 86400 ? `${Math.floor(d / 3600)} soat` : `${Math.floor(d / 86400)} kun`; };
const agoMs = (ms) => ago(Math.floor(Number(ms || 0) / 1000));
const clean = (s) => maskSecrets(String(s || '')).replace(/\s+/g, ' ').trim();
const peerOf = (p) => (/^-?\d+$/.test(String(p).trim()) ? Number(p) : String(p).trim().startsWith('@') ? String(p).trim() : `@${String(p).trim()}`);
const STATUS = { queued: 'navbatda', running: 'ishlayapti', done: 'bajarildi', failed: 'xato', cancelled: 'to\'xtatildi', timeout: 'vaqt tugadi', waiting: 'kutmoqda' };
const st = (s) => STATUS[s] || s || 'noma\'lum';
const secs = (ms) => { const s = Math.round(Number(ms || 0) / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)} daq ${s % 60}s`; };
const ENGINES = { auto: 'Avto', claude: 'Claude Code', openbot: 'OpenBot agenti', antigravity: 'Google Antigravity', gateway: 'Tekin modellar', zaxira: 'Tekin modellar' };
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

// ---------- asboblar ----------
let sharedMemory = null;
const TOOLS = [
  {
    name: 'hisob_yangi_xabarlar',
    title: 'Agent hisobi: yangi xabarlar',
    description: 'Agent Telegram hisobiga oxirgi N soatda kelgan kiruvchi xabarlar (lokal arxivdan; "o\'qildi" belgilanmaydi).',
    inputSchema: { type: 'object', properties: { soat: { type: 'number', description: 'Necha soat orqaga (standart 24)' }, limit: { type: 'number', description: 'Eng ko\'pi (standart 30)' } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ soat = 24, limit = 30 }) => {
      const since = Math.floor(Date.now() / 1000 - Math.max(1, Math.min(720, Number(soat) || 24)) * 3600);
      const r = await sidecar('/inbox', { since, limit: Math.max(1, Math.min(100, Number(limit) || 30)) });
      const msgs = r.messages || [];
      if (!msgs.length) return `So'nggi ${soat} soatda yangi kiruvchi xabar yo'q.`;
      return msgs.map((x) => `• ${clean(x.from_name)}${x.username ? ' (@' + x.username + ')' : ''} [chat ${x.chat_id}] — ${ago(x.date)} oldin${x.deleted ? ' (o\'chirilgan)' : ''}${x.ttl ? ' (bir martalik)' : ''}\n  ${x.kind}${x.has_media ? ' +media' : ''}: ${clean(x.text) || '(matnsiz)'}`).join('\n');
    },
  },
  {
    name: 'hisob_suhbatlar',
    title: 'Agent hisobi: suhbatlar',
    description: 'Agent Telegram hisobidagi so\'nggi suhbatlar ro\'yxati (ID, ism, username, o\'qilmaganlar soni).',
    inputSchema: { type: 'object', properties: { limit: { type: 'number', description: 'Standart 20, eng ko\'pi 50' } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ limit = 20 }) => {
      const r = await sidecar('/dialogs', { limit: Math.max(1, Math.min(50, Number(limit) || 20)) });
      return (r.dialogs || []).map((d) => `• ${clean(d.name)}${d.username ? ' (@' + d.username + ')' : ''} [${d.id}]${d.unread ? ` — ${d.unread} o'qilmagan` : ''}${d.is_group ? ' guruh' : d.is_channel ? ' kanal' : ''}`).join('\n') || 'Suhbat yo\'q.';
    },
  },
  {
    name: 'hisob_chatni_oqi',
    title: 'Agent hisobi: chatni o\'qish',
    description: 'Bitta suhbatning oxirgi xabarlari (ID yoki @username). "O\'qildi" belgilanmaydi.',
    inputSchema: { type: 'object', properties: { peer: { type: 'string', description: 'Suhbat ID si yoki @username' }, limit: { type: 'number', description: 'Standart 20' } }, required: ['peer'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ peer, limit = 20 }) => {
      const r = await sidecar('/read', { peer: peerOf(peer), limit: Math.max(1, Math.min(60, Number(limit) || 20)) });
      const msgs = (r.messages || []).slice().reverse();
      return msgs.map((x) => `${x.out ? '→ (agent)' : '← '} ${ago(x.date)}: ${clean(x.text) || '(' + x.kind + ')'}`).join('\n') || 'Xabar yo\'q.';
    },
  },
  {
    name: 'hisob_xabar_yubor',
    title: 'Agent hisobi: xabar yuborish (egasi tasdig\'i bilan)',
    description: 'Agent hisobidan xabar yuborish SO\'ROVI. Darhol yuborilmaydi: egasining Telegramiga ✅ Yubor / ✏️ Tahrirla / ❌ Bekor kartasi boradi va faqat u tasdiqlasa ketadi. peer: ism, @username yoki ID (ism lokal topiladi).',
    inputSchema: { type: 'object', properties: { peer: { type: 'string' }, text: { type: 'string', description: 'Xabar matni (o\'zbekcha)' } }, required: ['peer', 'text'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: async ({ peer, text }) => {
      const r = await panel('/api/account-send-request', { peer: String(peer), text: String(text), source: 'mcp' });
      return `Tasdiqlash kartasi egasiga yuborildi (kimga: ${r.to}). Egasi ✅ bosmaguncha xabar yuborilmaydi.`;
    },
  },
  {
    name: 'jamoaga_vazifa',
    title: 'Agent jamoasiga vazifa',
    description: 'Sardor boshchiligidagi agent jamoasiga (Peter → Mark → Jackson → Tester) vazifa topshiradi. Jarayon egasining Telegramida ko\'rinadi. Kunlik byudjet cheklovi amal qiladi. Natijani "ish_holati" bilan kuzating.',
    inputSchema: { type: 'object', properties: { matn: { type: 'string', description: 'Vazifa matni' }, loyiha: { type: 'string', description: 'Davom ettiriladigan loyiha nomi (ixtiyoriy, "loyihalar" ro\'yxatidan)' } }, required: ['matn'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async ({ matn, loyiha }) => {
      const r = await panel('/api/task', { text: String(matn), project: loyiha || null });
      return `Vazifa #${r.job.id} navbatga qo'yildi (${st(r.job.status)}). Holatni "ish_holati" (id: ${r.job.id}) bilan kuzating.`;
    },
  },
  {
    name: 'ish_holati',
    title: 'Bitta ish holati',
    description: 'Vazifa holati id bo\'yicha (id berilmasa: joriy yoki eng oxirgi ish): holat, agent bosqichlari, loyiha, davomiylik, xarajat, fayllar soni.',
    inputSchema: { type: 'object', properties: { id: { type: 'number', description: 'Ish raqami (jamoaga_vazifa qaytargan #id)' } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ id }) => {
      const s = await panel('/api/state');
      const want = Number(id) || 0;
      const queue = s.queue || [];
      const history = s.history || [];
      let job = null; let where = '';
      if (s.current && (!want || s.current.id === want)) { job = s.current; where = 'joriy'; }
      if (!job && want) { const i = queue.findIndex((q) => q.id === want); if (i >= 0) { job = queue[i]; where = `navbatda ${i + 1}-o'rinda`; } }
      if (!job) { job = want ? history.find((h) => h.id === want) : history[0]; where = job ? 'tugagan' : ''; }
      if (!job) return want ? `#${want} ish topilmadi (tarixda faqat oxirgi ishlar saqlanadi).` : 'Hali ish yo\'q.';
      const lines = [`#${job.id} — ${st(job.status)} (${where})`, `Vazifa: ${clean(job.text).slice(0, 300)}`];
      if (job.project) lines.push(`Loyiha: ${job.project}`);
      if (job.durationMs) lines.push(`Davomiyligi: ${secs(job.durationMs)}`);
      if (job.costUsd != null && job.costUsd !== '') lines.push(`Xarajat: $${Number(job.costUsd || 0).toFixed(2)}`);
      if (job.files) lines.push(`Fayllar: ${job.files} ta`);
      for (const step of (job.steps && Array.isArray(job.steps) ? job.steps : []).slice(-8)) lines.push(`  - ${step.agent}: ${step.status}${step.desc ? ' — ' + clean(step.desc).slice(0, 100) : ''}`);
      return lines.join('\n');
    },
  },
  {
    name: 'ishni_toxtat',
    title: 'Ishni to\'xtatish',
    description: 'Ishlayotgan yoki navbatdagi ishni to\'xtatadi (id berilmasa: joriy ish). Egasining ishini to\'xtatadi: faqat foydalanuvchi so\'rasa chaqiring.',
    inputSchema: { type: 'object', properties: { id: { type: 'number', description: 'Ish raqami (ixtiyoriy)' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: async ({ id }) => {
      const want = Number(id) || 0;
      let isCurrent = false;
      if (want) {
        // Eski bot /api/cancel dagi id ni bilmaydi va joriy ishni to'xtatadi: avval ish rostdan shu yerdami, tekshiriladi
        const s = await panel('/api/state');
        isCurrent = !!(s.current && s.current.id === want);
        const inQueue = (Array.isArray(s.queue) ? s.queue : []).some((j) => j && j.id === want);
        if (!isCurrent && !inQueue) return `#${want} ish ishlamayapti va navbatda yo'q.`;
        if (!isCurrent && !(await panelKnowsJobIds())) return `#${want} navbatda. Ishlayotgan bot eski versiyada: navbatdagi ishni to'xtatish uchun dasturni yangilang yoki qayta ishga tushiring.`;
      }
      const r = await panel('/api/cancel', want ? { id: want } : {});
      const oldReply = !('current' in r) && !('queued' in r) && !('none' in r); // eski bot: faqat { ok }
      if (r.current || (oldReply && r.ok && isCurrent)) return want ? `#${want} ish to'xtatildi.` : 'Joriy ish to\'xtatildi.';
      if (r.queued) return `#${want} navbatdan olib tashlandi.`;
      return want ? `#${want} ish ishlamayapti va navbatda yo'q.` : 'Hozir ishlayotgan ish yo\'q.';
    },
  },
  {
    name: 'jamoa_holati',
    title: 'Jamoa holati',
    description: 'Joriy ish, agentlar bosqichlari, navbat, oxirgi natijalar, bugungi xarajat va yo\'nalish rejimi.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async () => {
      const s = await panel('/api/state');
      const lines = [];
      const c = s.current;
      lines.push(c ? `Ishlayapti #${c.id}: «${clean(c.text).slice(0, 120)}» (${st(c.status)})` : 'Hozir bo\'sh.');
      for (const step of (c?.steps || []).slice(-6)) lines.push(`  - ${step.agent}: ${step.status}${step.desc ? ' — ' + clean(step.desc).slice(0, 80) : ''}`);
      lines.push(`Navbatda: ${(s.queue || []).length} ta`);
      for (const h of (s.history || []).slice(0, 5)) lines.push(`  ✓ #${h.id} ${st(h.status)}: ${clean(h.text).slice(0, 70)}${h.project ? ' → ' + h.project : ''}`);
      lines.push(`Bugun: $${Number(s.cost?.today || 0).toFixed(2)}${s.cost?.daily ? ' / $' + s.cost.daily : ''} · rejim: ${s.mode} · AI zanjiri: ${(s.ai?.chain || []).join(' → ') || 'yo\'q'}`);
      return lines.join('\n');
    },
  },
  {
    name: 'loyihalar',
    title: 'Loyihalar',
    description: 'Jamoa yaratgan loyihalar ro\'yxati (oxirgi o\'zgarganlari birinchi). "nom" berilsa: o\'sha loyihaning fayllari (4 daraja, eng ko\'pi 200 ta).',
    inputSchema: { type: 'object', properties: { nom: { type: 'string', description: 'Loyiha nomi (ixtiyoriy)' } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ nom }) => {
      const name = String(nom || '').trim();
      if (name) {
        if (/[\\/]/.test(name) || name.startsWith('.') || name.startsWith('_')) return 'Loyiha nomi noto\'g\'ri.';
        let tree;
        try { tree = await panel(`/api/project/${encodeURIComponent(name)}/tree`); } catch (e) {
          if (e.status === 404) return `«${name}» loyihasi topilmadi. Ro'yxat uchun "loyihalar" ni nomsiz chaqiring.`;
          throw e;
        }
        const files = (Array.isArray(tree) ? tree : []).slice(0, 200);
        if (!files.length) return `«${name}» bo'sh.`;
        return [`«${name}» fayllari:`, ...files.map((f) => `${f.dir ? '📁' : '  '} ${f.path}${f.dir ? '/' : ` (${fmtSize(f.size || 0)})`}`)].join('\n');
      }
      const list = await panel('/api/projects');
      const items = Array.isArray(list) ? list : [];
      if (!items.length) return 'Hali loyiha yo\'q.';
      return items.slice(0, 50).map((p) => `• ${p.name} — ${p.mtime ? agoMs(p.mtime) + ' oldin o\'zgargan' : 'vaqti noma\'lum'}`).join('\n');
    },
  },
  {
    name: 'dvigatel_holati',
    title: 'AI dvigateli va OpenBot',
    description: 'Tanlangan AI dvigateli (Avto, Claude Code, OpenBot agenti, Antigravity, tekin modellar) va OpenBot ulanishi: o\'rnatilganmi, ulanganmi, qaysi agent ishlaydi. Tokenlar ko\'rsatilmaydi.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async () => {
      let o;
      try { o = await panel('/api/openbot'); } catch (e) {
        if (!(e instanceof HttpError) || e.status !== 404) throw e;
        // Ishlayotgan bot OpenBot integratsiyasidan oldingi versiya: holat shu yerda o'qiladi
        const s = await panel('/api/state').catch(() => ({}));
        o = { ...(await require('../lib/openbot').status(cfg)), engine: s.engine, old: true };
      }
      const lines = [`Dvigatel: ${ENGINES[o.engine] || o.engine || 'noma\'lum'}`];
      if (o.old) lines.push('Eslatma: ishlayotgan bot eski versiyada, OpenBot dvigateli unda yo\'q. Dasturni yangilang yoki qayta ishga tushiring.');
      if (!o.installed) lines.push('OpenBot: o\'rnatilmagan');
      else if (!o.connected) lines.push('OpenBot: o\'rnatilgan, lekin ulanmagan (OpenBot ochiq emas yoki agentda «Local scripts» yoqilmagan)');
      else if (!o.reachable) lines.push(`OpenBot: javob bermadi${o.error ? ' — ' + clean(o.error) : ''}`);
      else {
        lines.push(`OpenBot: ulangan, ${(o.agents || []).length} ta agent ruxsat bergan`);
        lines.push(o.agent ? `Ishlaydigan agent: ${clean(o.agent.name || o.agent.id)}` : `Agent tanlanmagan${o.error ? ': ' + clean(o.error) : ''}`);
      }
      if (!o.connected && Array.isArray(o.steps) && o.steps.length) lines.push('', 'Ulash:', ...o.steps.map((x) => clean(x)));
      return lines.join('\n');
    },
  },
  {
    name: 'xotira_qidir',
    title: 'Obsidian xotirasidan qidirish',
    description: 'Jamoaning Obsidian xotirasidan (loyihalar, qarorlar, eslatmalar) so\'z bo\'yicha qidiradi.',
    inputSchema: { type: 'object', properties: { soz: { type: 'string', description: 'Qidiruv so\'zlari' } }, required: ['soz'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ soz }) => {
      if (!sharedMemory) sharedMemory = require('../lib/memory').createMemory({ cfg, log: { info() {}, warn() {}, error() {} } });
      const mem = sharedMemory;   // indeks bir marta ochiladi
      const ms = mem.status();
      if (!ms.ok) return `Xotira o'chiq: ${ms.reason}`;
      const hits = mem.search(String(soz), { limit: 6, snippetChars: 400 });
      return hits.length ? hits.map((h) => `• ${h.rel}\n  ${clean(h.snippet)}`).join('\n') : 'Hech narsa topilmadi.';
    },
  },
  {
    name: 'egasiga_xabar',
    title: 'Egasiga Telegram xabari',
    description: 'Egasining Telegramiga bot orqali qisqa xabar yuboradi (faqat egasiga, boshqa hech kimga emas).',
    inputSchema: { type: 'object', properties: { matn: { type: 'string' } }, required: ['matn'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async ({ matn }) => { await panel('/api/notify-owner', { text: String(matn) }); return 'Yuborildi.'; },
  },
  {
    name: 'studio_holatin',
    title: 'Upgrade Studio holati',
    description: 'Faqat lokal egasiga mo\'ljallangan Upgrade Studio: owner gate, engine holati va MCP/plugin/skill katalogi. Chat tarixi qaytarmaydi.',
    inputSchema: { type: 'object', properties: { deep: { type: 'boolean', description: 'Rasmiy engine status komandalarini sinash' } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ deep = false } = {}) => {
      const r = await panel(`/api/upgrade-studio${deep ? '?deep=1' : ''}`);
      if (!r.ok) throw new Error(r.error || 'Upgrade Studio holati olinmadi');
      const o = r.owner || {};
      const lines = [`Upgrade Studio: ${o.verified ? 'ega tasdiqlangan' : 'qulf'}, Telegram: ${o.configured ? 'sozlangan' : 'sozlanmagan'}`];
      if (o.verified) {
        lines.push(`Engine: ${(r.engines || []).filter((e) => e.installed).map((e) => `${e.name}${e.ready ? ' ✅' : ' ⚠️'}`).join(', ') || 'topilmadi'}`);
        const c = r.capabilities || {};
        lines.push(`MCP/plugin/skill: ${(c.plugins || []).length} plugin, ${(c.skills || []).length} skill`);
      }
      return lines.join('\n');
    },
  },
  {
    name: 'studio_egani_boshqarish',
    title: 'Upgrade Studio egasi tasdig\'i',
    description: 'start: egasining Telegramiga 6 xonali bir marta kod yuboradi; verify: kodni tekshiradi; lock: sessiyani qulflash. Kod logga yozilmaydi.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['start', 'verify', 'lock'] }, code: { type: 'string' } }, required: ['action'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async ({ action, code } = {}) => {
      const r = await panel('/api/upgrade-studio/owner', { action: String(action || ''), code: String(code || '') });
      if (!r.ok) throw new Error(r.error || 'Owner tasdig\'i bajarilmadi');
      return action === 'start' ? 'Kod egasining Telegramiga yuborildi (5 minut).' : action === 'lock' ? 'Upgrade Studio sessiyasi qulflandi.' : 'Ega tasdiqlandi.';
    },
  },
  {
    name: 'studio_chat',
    title: 'Upgrade Studio chat',
    description: 'Faqat tasdiqlangan egasiga mo\'ljallangan ayrı chat. Jamoa vazifasi, Telegram account amali yoki kompyuter boshqaruvi yo\'q. engine: llm (standart) yoki explicit CLI engine.',
    inputSchema: { type: 'object', properties: { message: { type: 'string' }, engine: { type: 'string' }, provider: { type: 'string' } }, required: ['message'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: async ({ message, engine = 'llm', provider = '' } = {}) => {
      const r = await panel('/api/upgrade-studio/chat', { message: String(message || ''), engine, provider });
      if (!r.ok) throw new Error(r.error || 'Studio chat xatosi');
      return String(r.reply || '');
    },
  },
  {
    name: 'studio_upgrade',
    title: 'Upgrade Studio upgrade so\'rovi',
    description: 'Faqat confirm: true bilan explicit CLI engine orqali upgrade topshirihi. allowEdits=true full permission mode ochadi; safe mode ham sandbox emas.',
    inputSchema: { type: 'object', properties: { message: { type: 'string' }, engine: { type: 'string' }, confirm: { type: 'boolean' }, allowEdits: { type: 'boolean' } }, required: ['message', 'engine', 'confirm'] },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    run: async ({ message, engine, confirm, allowEdits = false } = {}) => {
      if (confirm !== true) return 'Upgrade uchun confirm: true yuborilishi shart.';
      const r = await panel('/api/upgrade-studio/run', { message: String(message || ''), engine: String(engine || ''), confirm: 'upgrade', allowEdits: allowEdits === true });
      if (!r.ok) throw new Error(r.error || 'Upgrade so\'rovi bajarilmadi');
      return String(r.reply || '');
    },
  },
  {
    name: 'tizim_holati',
    title: 'Tizim holati',
    description: 'Bot, panel, agent hisobi sidecar\'i, AI zanjiri, ovoz va OpenBot holati (sirlar ko\'rsatilmaydi).',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async () => {
      const out = [];
      try {
        const s = await panel('/api/state');
        out.push(`✅ Bot va panel ishlayapti (rejim ${s.mode}, navbat ${(s.queue || []).length})`, `   AI: ${(s.ai?.chain || []).join(' → ') || 'kalit yo\'q'} · ovoz: ${s.voice?.ok ? s.voice.provider : 'o\'chiq'} · xotira: ${s.memory?.ok ? s.memory.notes + ' yozuv' : 'o\'chiq'}`);
        if (s.openbot) out.push(`   OpenBot: ${s.openbot.connected ? 'ulangan' + (s.openbot.agent ? ` (${clean(s.openbot.agent)})` : '') : s.openbot.installed ? 'o\'rnatilgan, ulanmagan' : 'o\'rnatilmagan'}`);
      } catch (e) { out.push(`⛔ Bot/panel: ${e.message}`); }
      try { await sidecar('/dialogs', { limit: 1 }); out.push('✅ Agent hisobi sidecar\'i ulangan'); }
      catch (e) { out.push(`⚠️ Agent hisobi: ${e.message}`); }
      out.push(`ℹ️ MCP server ${SERVER.version}, sozlamalar: ${RUNTIME === 'installed' ? 'o\'rnatilgan dastur' : RUNTIME === 'source' ? 'manba kod' : RUNTIME === 'none' ? 'topilmadi' : 'ko\'rsatilgan fayl'}`);
      return out.join('\n');
    },
  },
];

// ---------- audit ----------
function audit(tool, args, ok, ms, err = '') {
  try {
    const a = {};
    for (const [k, v] of Object.entries(args || {})) {
      const sensitive = String(tool).startsWith('studio_') && /message|code|text|token|password|secret|confirm/i.test(k);
      a[k] = sensitive ? '***' : maskSecrets(String(v)).slice(0, 120);
    }
    fs.mkdirSync(path.dirname(AUDIT), { recursive: true });
    fs.appendFileSync(AUDIT, JSON.stringify({ t: Date.now(), tool, args: a, ok, ms, err: maskSecrets(String(err)).slice(0, 200) }) + '\n');
  } catch { /* audit yozilmasa ham ish to'xtamaydi */ }
}

// ---------- JSON-RPC (stdio, qatorma-qator) ----------
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

const INSTRUCTIONS = [
  'Makhsudov AI Agent tizimi (foydalanuvchining kompyuterida ishlaydi). Javoblar o\'zbek tilida.',
  '• Agent Telegram hisobi: hisob_yangi_xabarlar, hisob_suhbatlar, hisob_chatni_oqi (faqat o\'qish).',
  '• hisob_xabar_yubor darhol yubormaydi: egasi Telegramda ✅ bosgandagina ketadi.',
  '• Kod/sayt/loyiha ishi: jamoaga_vazifa → ish_holati (id) bilan kuzating; loyihalar fayllarni ko\'rsatadi.',
  '• ishni_toxtat egasining ishini to\'xtatadi: faqat foydalanuvchi so\'rasa.',
  '• Upgrade Studio: studio_holatin → studio_egani_boshqarish (start/verify) → studio_chat; studio_upgrade faqat confirm: true bilan.',
  '• Xato bo\'lsa avval tizim_holati va dvigatel_holati ni chaqiring.',
].join('\n');

async function handle(msg) {
  const { id, method, params = {} } = msg || {};
  const isReq = id !== undefined && id !== null;
  try {
    if (method === 'initialize') {
      const want = params.protocolVersion;
      return reply(id, {
        protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: INSTRUCTIONS,
      });
    }
    if (typeof method === 'string' && method.startsWith('notifications/')) return undefined;
    if (method === 'ping') return reply(id, {});
    // Botning o'zi boshlagan ish ichida asboblar berilmaydi: agent o'ziga qayta vazifa bermasin va token behuda ketmasin.
    if (method === 'tools/list') return reply(id, { tools: process.env.MK_ENGINE_JOB === '1' ? [] : TOOLS.map(({ run, ...t }) => t) });
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return fail(id, -32602, `Noma'lum asbob: ${params.name}`);
      const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
      for (const k of tool.inputSchema.required || []) if (args[k] == null || String(args[k]).trim() === '') return reply(id, { content: [{ type: 'text', text: `"${k}" kerak` }], isError: true });
      const t0 = Date.now();
      try {
        const text = await tool.run(args);
        audit(tool.name, args, true, Date.now() - t0);
        return reply(id, { content: [{ type: 'text', text: String(text) }] });
      } catch (e) {
        audit(tool.name, args, false, Date.now() - t0, e.message);
        return reply(id, { content: [{ type: 'text', text: `Xato: ${maskSecrets(e.message)}` }], isError: true });
      }
    }
    if (method === 'resources/list') return reply(id, { resources: [] });
    if (method === 'resources/templates/list') return reply(id, { resourceTemplates: [] });
    if (method === 'prompts/list') return reply(id, { prompts: [] });
    if (isReq) return fail(id, -32601, `Usul yo'q: ${method}`);
  } catch (e) {
    if (isReq) return fail(id, -32603, maskSecrets(e.message));
  }
  return undefined;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('--version')) { process.stdout.write(`${SERVER.name} ${SERVER.version}\n`); process.exit(0); }
  let buf = '';
  let pending = 0; let ended = false;
  const done = () => { if (ended && !pending) process.exit(0); };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
      pending++;
      Promise.resolve(handle(msg)).catch((e) => log('xato:', e.message)).finally(() => { pending--; done(); });
    }
  });
  process.stdin.on('end', () => { ended = true; done(); }); // javoblar tugamaguncha chiqmaydi
  log(`${SERVER.name} ${SERVER.version} tayyor (${TOOLS.length} ta asbob, sozlamalar: ${RUNTIME})`);
}

module.exports = { TOOLS, handle, SERVER, discoverRuntime, installedUserData };
