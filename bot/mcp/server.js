#!/usr/bin/env node
'use strict';
/**
 * MAKHSUDOV AGENT — MCP SERVER (Model Context Protocol, stdio, JSON-RPC 2.0, tashqi kutubxonasiz)
 *
 * Butun tizimni istalgan MCP mijozga ochadi: Claude Code, Claude Desktop, Cursor va h.k.
 *   • agent Telegram HISOBI: yangi xabarlar, suhbatlar, chatni o'qish (lokal sidecar, "o'qildi" belgilanmaydi)
 *   • hisobdan YUBORISH: faqat so'rov — egasi Telegramda ✅ bosmaguncha hech narsa ketmaydi
 *   • agent JAMOASI: vazifa topshirish, holat, navbat, bugungi xarajat
 *   • Obsidian XOTIRASI: qidiruv
 *   • egasiga Telegram orqali xabar
 *
 * Ulash (loyiha papkasida .mcp.json bor):  claude mcp list   yoki Claude Desktop config:
 *   { "mcpServers": { "makhsudov-agent": { "command": "node", "args": ["<yo'l>/bot/mcp/server.js"] } } }
 *
 * Xavfsizlik: hamma chaqiruv data/mcp-audit.jsonl ga yoziladi (argumentlar qisqartirilib, sirlar yashirilib).
 * Sirlar (.env, tokenlar, sessiya) hech qachon qaytarilmaydi. stdout faqat JSON-RPC uchun: loglar stderr ga.
 */
const fs = require('fs');
const path = require('path');

const cfg = require('../lib/config');
const { maskSecrets } = require('../lib/security');

const SERVER = { name: 'makhsudov-agent', version: '4.0.0' };
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SIDECAR = cfg.CALL_SIDECAR_URL || 'http://127.0.0.1:8791';
const PANEL = `http://127.0.0.1:${cfg.PANEL_PORT || 8787}`;
const AUDIT = path.join(cfg.DATA_DIR, 'mcp-audit.jsonl');
const log = (...a) => process.stderr.write(`[mcp] ${a.join(' ')}\n`);

function panelToken() {
  if (cfg.PANEL_TOKEN) return cfg.PANEL_TOKEN;
  try { const m = fs.readFileSync(cfg.ENV_FILE || path.join(__dirname, '..', '.env'), 'utf8').match(/^PANEL_TOKEN=(.+)$/m); return m ? m[1].trim() : ''; } catch { return ''; }
}

async function http(url, { method = 'GET', headers = {}, body, timeout = 20000 } = {}) {
  let res;
  try {
    res = await fetch(url, { method, headers, body: body == null ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    const where = url.startsWith(SIDECAR) ? 'agent hisobi sidecar\'i (QONGIROQ-ISHGA-TUSHIR.bat)' : 'bot paneli (BOTNI-ISHGA-TUSHIR.bat)';
    throw new Error(`${where} ishlamayapti yoki javob bermadi: ${e.cause?.code || e.name}`);
  }
  const txt = await res.text();
  let j; try { j = JSON.parse(txt); } catch { j = { raw: txt.slice(0, 300) }; }
  if (!res.ok || j.ok === false) throw new Error(maskSecrets(j.error || j.raw || `HTTP ${res.status}`));
  return j;
}
const sidecar = (p, body) => http(SIDECAR + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-call-secret': cfg.CALL_SECRET || '' }, body });
const panel = (p, body) => http(PANEL + p, {
  method: body ? 'POST' : 'GET',
  headers: { authorization: `Bearer ${panelToken()}`, 'x-panel': '1', 'content-type': 'application/json' },
  body,
});

const ago = (sec) => { const d = Math.max(0, Math.floor(Date.now() / 1000 - sec)); return d < 60 ? `${d}s` : d < 3600 ? `${Math.floor(d / 60)} daq` : d < 86400 ? `${Math.floor(d / 3600)} soat` : `${Math.floor(d / 86400)} kun`; };
const clean = (s) => maskSecrets(String(s || '')).replace(/\s+/g, ' ').trim();
const peerOf = (p) => (/^-?\d+$/.test(String(p).trim()) ? Number(p) : String(p).trim().startsWith('@') ? String(p).trim() : `@${String(p).trim()}`);

// ---------- asboblar ----------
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
    description: 'Sardor boshchiligidagi agent jamoasiga (Peter → Mark → Jackson → Tester) vazifa topshiradi. Jarayon egasining Telegramida ko\'rinadi. Kunlik byudjet cheklovi amal qiladi.',
    inputSchema: { type: 'object', properties: { matn: { type: 'string', description: 'Vazifa matni' }, loyiha: { type: 'string', description: 'Davom ettiriladigan loyiha nomi (ixtiyoriy)' } }, required: ['matn'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async ({ matn, loyiha }) => {
      const r = await panel('/api/task', { text: String(matn), project: loyiha || null });
      return `Vazifa #${r.job.id} navbatga qo'yildi (${r.job.status}). Holatni "jamoa_holati" bilan kuzating.`;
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
      lines.push(c ? `Ishlayapti #${c.id}: «${c.text.slice(0, 120)}» (${c.status})` : 'Hozir bo\'sh.');
      for (const st of (c?.steps || []).slice(-6)) lines.push(`  - ${st.agent}: ${st.status}${st.desc ? ' — ' + st.desc.slice(0, 80) : ''}`);
      lines.push(`Navbatda: ${(s.queue || []).length} ta`);
      for (const h of (s.history || []).slice(0, 5)) lines.push(`  ✓ #${h.id} ${h.status}: ${String(h.text || '').slice(0, 70)}${h.project ? ' → ' + h.project : ''}`);
      lines.push(`Bugun: $${Number(s.cost?.today || 0).toFixed(2)}${s.cost?.daily ? ' / $' + s.cost.daily : ''} · rejim: ${s.mode} · AI zanjiri: ${(s.ai?.chain || []).join(' → ') || 'yo\'q'}`);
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
      const { createMemory } = require('../lib/memory');
      const mem = createMemory({ cfg, log: { info() {}, warn() {}, error() {} } });
      const st = mem.status();
      if (!st.ok) return `Xotira o'chiq: ${st.reason}`;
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
    name: 'tizim_holati',
    title: 'Tizim holati',
    description: 'Bot, panel, agent hisobi sidecar\'i, AI zanjiri va ovozning holati (sirlar ko\'rsatilmaydi).',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async () => {
      const out = [];
      try { const s = await panel('/api/state'); out.push(`✅ Bot va panel ishlayapti (rejim ${s.mode}, navbat ${(s.queue || []).length})`, `   AI: ${(s.ai?.chain || []).join(' → ') || 'kalit yo\'q'} · ovoz: ${s.voice?.ok ? s.voice.provider : 'o\'chiq'} · xotira: ${s.memory?.ok ? s.memory.notes + ' yozuv' : 'o\'chiq'}`); }
      catch (e) { out.push(`⛔ Bot/panel: ${e.message}`); }
      try { await sidecar('/dialogs', { limit: 1 }); out.push('✅ Agent hisobi sidecar\'i ulangan'); }
      catch (e) { out.push(`⚠️ Agent hisobi: ${e.message}`); }
      return out.join('\n');
    },
  },
];

// ---------- audit ----------
function audit(tool, args, ok, ms, err = '') {
  try {
    const a = {};
    for (const [k, v] of Object.entries(args || {})) a[k] = maskSecrets(String(v)).slice(0, 120);
    fs.mkdirSync(path.dirname(AUDIT), { recursive: true });
    fs.appendFileSync(AUDIT, JSON.stringify({ t: Date.now(), tool, args: a, ok, ms, err: maskSecrets(String(err)).slice(0, 200) }) + '\n');
  } catch { /* audit yozilmasa ham ish to'xtamaydi */ }
}

// ---------- JSON-RPC (stdio, qatorma-qator) ----------
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(msg) {
  const { id, method, params = {} } = msg;
  const isReq = id !== undefined && id !== null;
  try {
    if (method === 'initialize') {
      const want = params.protocolVersion;
      return reply(id, {
        protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: 'Makhsudov Agent tizimi: agent Telegram hisobini o\'qish (lokal), egasi tasdig\'i bilan yuborish, agent jamoasiga vazifa, xotira. Javoblar o\'zbek tilida.',
      });
    }
    if (method === 'notifications/initialized' || method?.startsWith('notifications/')) return undefined;
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') return reply(id, { tools: TOOLS.map(({ run, ...t }) => t) });
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return fail(id, -32602, `Noma'lum asbob: ${params.name}`);
      const args = params.arguments || {};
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
    if (method === 'prompts/list') return reply(id, { prompts: [] });
    if (isReq) return fail(id, -32601, `Usul yo'q: ${method}`);
  } catch (e) {
    if (isReq) return fail(id, -32603, maskSecrets(e.message));
  }
  return undefined;
}

if (require.main === module) {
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
  log(`${SERVER.name} ${SERVER.version} tayyor (${TOOLS.length} ta asbob)`);
}

module.exports = { TOOLS, handle, SERVER };
