#!/usr/bin/env node
'use strict';
/**
 * 🖱 Kompyuter boshqaruvi MCP serveri (stdio): jamoa agentlari ekranni ko'radi va sichqoncha/klaviaturani boshqaradi.
 *
 * Faqat egasi yoqqanda ishlaydi: bot/data/settings.json → automation.computer_control (Telegram: ⚙️ Sozlamalar → 🖱 Kompyuter boshqaruvi).
 * Sozlama har chaqiruvda qayta o'qiladi, shuning uchun o'chirish darhol kuchga kiradi.
 * Har bir amal data/computer-audit.jsonl ga yoziladi (yozilgan matn maskalanadi, rasm yozilmaydi).
 * Ish bot/tools/desktop.py (pyautogui + Pillow, bot/tools/.venv) orqali bajariladi.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const BOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = process.env.BOT_DATA_DIR ? path.resolve(process.env.BOT_DATA_DIR) : path.join(BOT_DIR, 'data');
const SCRIPT = path.join(BOT_DIR, 'tools', 'desktop.py');
const SHOTS = path.join(DATA_DIR, 'screens');
const AUDIT = path.join(DATA_DIR, 'computer-audit.jsonl');
const SERVER = { name: 'kompyuter', version: '1.0.0' };
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

let last = { scale: 1, offsetX: 0, offsetY: 0 }; // oxirgi skrinshot: agent shu rasm koordinatalarida ishlaydi

function enabled() {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'settings.json'), 'utf8'));
    return !!(s && s.automation && s.automation.computer_control);
  } catch { return false; }
}

function mask(t) {
  return String(t ?? '').replace(/\b(\d{6,})\b/g, '***').replace(/(gsk_|sk-|AIza|hf_|ghp_)[A-Za-z0-9_-]{8,}/g, '$1***').slice(0, 120);
}

function audit(tool, args, ok, err = '') {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const a = { ...args }; if (a.matn) a.matn = mask(a.matn);
    fs.appendFileSync(AUDIT, JSON.stringify({ t: Date.now(), tool, args: a, ok, err: String(err).slice(0, 200) }) + '\n');
  } catch { /* audit yozilmasa ham ish davom etadi */ }
}

/** Python yordamchisi (bot/tools/desktop.py, pyautogui): argumentlar stdin orqali, javob bitta JSON. */
function pythonBin() {
  const win = process.platform === 'win32';
  const tail = [win ? 'Scripts' : 'bin', win ? 'python.exe' : 'python'];
  const p = [path.join(BOT_DIR, 'tools', '.venv', ...tail), path.join(DATA_DIR, 'py', '.venv', ...tail)].find((f) => fs.existsSync(f));
  if (!p) throw new Error('Kompyuter boshqaruvi hali o\'rnatilmagan: dasturda «Sozlash ustasi» → «Avtomatik sozlash» tugmasini bosing');
  return p;
}

function desk(action, args = {}, timeout = 30000) {
  return new Promise((resolve, reject) => {
    let bin; try { bin = pythonBin(); } catch (e) { return reject(e); }
    const child = execFile(bin, ['-X', 'utf8', SCRIPT, action], { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }, (err, stdout, stderr) => {
      const out = String(stdout || '').trim();
      let j = null; try { j = JSON.parse(out.slice(out.indexOf('{'))); } catch { /* pastda */ }
      if (j && j.ok) return resolve(j);
      reject(new Error((j && j.error) || String(stderr || '').trim().split('\n').pop() || (err && err.message) || 'desktop.py javob bermadi'));
    });
    child.stdin.end(JSON.stringify(args));
  });
}

const toScreen = (x, y) => ({ x: Math.round(Number(x) * last.scale + last.offsetX), y: Math.round(Number(y) * last.scale + last.offsetY) });
const num = (v) => Number.isFinite(Number(v));

const TOOLS = [
  {
    name: 'kompyuter_skrinshot',
    description: 'Ekran rasmini oladi (birinchi qadam). Keyingi bosish/aylantirish koordinatalari SHU rasm piksellarida beriladi.',
    inputSchema: { type: 'object', properties: { monitor: { type: 'string', enum: ['all'], description: '"all" = barcha monitorlar bitta rasmda. Bo\'sh = asosiy monitor' } } },
    async run(a) {
      fs.mkdirSync(SHOTS, { recursive: true });
      // eski skrinshotlarni tozalash (oxirgi 20 tasi qoladi)
      try { const f = fs.readdirSync(SHOTS).filter((n) => n.endsWith('.jpg')).sort(); for (const n of f.slice(0, Math.max(0, f.length - 20))) fs.unlinkSync(path.join(SHOTS, n)); } catch { /* e'tiborsiz */ }
      const file = path.join(SHOTS, `shot-${Date.now()}.jpg`);
      const r = await desk('screenshot', { path: file, ...(a.monitor != null ? { monitor: a.monitor } : {}) });
      last = { scale: r.scale, offsetX: r.offsetX, offsetY: r.offsetY };
      const data = fs.readFileSync(file).toString('base64');
      return [
        { type: 'image', data, mimeType: 'image/jpeg' },
        { type: 'text', text: `Rasm ${r.width}×${r.height} px. Faol oyna: «${r.window}». Fayl: ${file}` },
      ];
    },
  },
  {
    name: 'kompyuter_bosish',
    description: 'Oxirgi skrinshotdagi (x, y) nuqtani sichqoncha bilan bosadi.',
    inputSchema: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, tugma: { type: 'string', enum: ['left', 'right', 'middle'], description: 'Standart: left' }, ikki_marta: { type: 'boolean' } }, required: ['x', 'y'] },
    async run(a) {
      if (!num(a.x) || !num(a.y)) throw new Error('x va y son bo\'lsin');
      const p = toScreen(a.x, a.y);
      const r = await desk('click', { ...p, button: a.tugma || 'left', double: !!a.ikki_marta });
      return `Bosildi (${a.x}, ${a.y}). Faol oyna: «${r.window}». Natijani skrinshot bilan tekshiring.`;
    },
  },
  {
    name: 'kompyuter_yozish',
    description: 'Faol oynaga matn yozadi (o\'zbek, rus va boshqa harflar ham). Yangi qator: \\n. Parol/to\'lov oynalariga yozmaydi.',
    inputSchema: { type: 'object', properties: { matn: { type: 'string' } }, required: ['matn'] },
    async run(a) {
      const text = String(a.matn);
      if (text.length > 5000) throw new Error('Matn juda uzun (5000 belgigacha)');
      const r = await desk('type', { text }, 120000);
      return `Yozildi (${text.length} belgi) → «${r.window}».`;
    },
  },
  {
    name: 'kompyuter_tugma',
    description: 'Tugma yoki birikma bosadi: enter, tab, esc, ctrl+s, ctrl+shift+t, alt+tab, win+r, f5, up, down...',
    inputSchema: { type: 'object', properties: { tugmalar: { type: 'string' } }, required: ['tugmalar'] },
    async run(a) {
      const k = String(a.tugmalar).toLowerCase().replace(/\s+/g, '');
      if (/^(ctrl\+alt\+(del|delete)|win\+l)$/.test(k)) throw new Error('Bu birikma taqiqlangan');
      const r = await desk('key', { keys: k });
      return `Bosildi: ${k}. Faol oyna: «${r.window}».`;
    },
  },
  {
    name: 'kompyuter_aylantirish',
    description: 'Sichqoncha g\'ildiragi: qadam > 0 yuqoriga, < 0 pastga. x, y berilsa o\'sha joyda aylantiradi.',
    inputSchema: { type: 'object', properties: { qadam: { type: 'integer' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['qadam'] },
    async run(a) {
      const n = Math.max(-30, Math.min(30, Math.trunc(Number(a.qadam) || 0)));
      await desk('scroll', { notches: n, ...(num(a.x) && num(a.y) ? toScreen(a.x, a.y) : {}) });
      return `Aylantirildi: ${n}.`;
    },
  },
  {
    name: 'kompyuter_oynalar',
    description: 'Ochiq oynalar ro\'yxati va hozir faol oyna.',
    inputSchema: { type: 'object', properties: {} },
    async run() {
      const r = await desk('windows');
      return [`Faol: «${r.active}»`, ...(r.windows || []).map((w) => `• ${w.title}`)].join('\n');
    },
  },
  {
    name: 'kompyuter_oyna_tanlash',
    description: 'Nomi (yoki dastur nomi) bo\'yicha oynani oldinga chiqaradi.',
    inputSchema: { type: 'object', properties: { nom: { type: 'string' } }, required: ['nom'] },
    async run(a) { const r = await desk('focus', { title: String(a.nom) }); return `Oldinga chiqdi: «${r.window}».`; },
  },
  {
    name: 'kompyuter_ochish',
    description: 'Dastur, fayl, papka yoki havolani ochadi (masalan: notepad, calc, C:\\\\Users, https://...).',
    inputSchema: { type: 'object', properties: { nima: { type: 'string' }, argumentlar: { type: 'string' } }, required: ['nima'] },
    async run(a) { await desk('open', { target: String(a.nima), ...(a.argumentlar ? { args: String(a.argumentlar) } : {}) }); return `Ochildi: ${a.nima}. 1-2 soniyadan keyin skrinshot oling.`; },
  },
];

// ---------- JSON-RPC (stdio) ----------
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
        instructions: 'Kompyuterni boshqarish: avval kompyuter_skrinshot, keyin bosish/yozish, har qadamdan keyin yana skrinshot bilan tekshir. Parol, to\'lov va bank oynalariga tegma.',
      });
    }
    if (method?.startsWith('notifications/')) return undefined;
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') return reply(id, { tools: TOOLS.map(({ run, ...t }) => t) });
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return fail(id, -32602, `Noma'lum asbob: ${params.name}`);
      const args = params.arguments || {};
      if (!enabled()) {
        audit(tool.name, args, false, 'o\'chiq');
        return reply(id, { content: [{ type: 'text', text: 'Kompyuter boshqaruvi o\'chiq. Egasi Telegramda ⚙️ Sozlamalar → 🖱 Kompyuter boshqaruvi → ▶️ Yoqish ni bosishi kerak.' }], isError: true });
      }
      for (const k of tool.inputSchema.required || []) if (args[k] == null || String(args[k]).trim() === '') return reply(id, { content: [{ type: 'text', text: `"${k}" kerak` }], isError: true });
      try {
        const out = await tool.run(args);
        audit(tool.name, args, true);
        return reply(id, { content: Array.isArray(out) ? out : [{ type: 'text', text: String(out) }] });
      } catch (e) {
        audit(tool.name, args, false, e.message);
        return reply(id, { content: [{ type: 'text', text: `Xato: ${e.message}` }], isError: true });
      }
    }
    if (method === 'resources/list') return reply(id, { resources: [] });
    if (method === 'prompts/list') return reply(id, { prompts: [] });
    if (isReq) return fail(id, -32601, `Usul yo'q: ${method}`);
  } catch (e) {
    if (isReq) return fail(id, -32603, e.message);
  }
  return undefined;
}

/** Claude Code uchun --mcp-config fayli (mutlaq yo'llar bilan): bot shu faylni jamoa ishiga beradi. */
function writeMcpConfig(dataDir = DATA_DIR) {
  const file = path.join(dataDir, 'mcp-kompyuter.json');
  const cfg = { mcpServers: { kompyuter: { type: 'stdio', command: process.execPath, args: [__filename], env: { BOT_DATA_DIR: dataDir } } } };
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
  return file;
}

if (require.main === module) {
  let buf = ''; let pending = 0; let ended = false;
  const done = () => { if (ended && !pending) process.exit(0); };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let msg; try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
      pending++;
      Promise.resolve(handle(msg)).catch((e) => process.stderr.write(`kompyuter: ${e.message}\n`)).finally(() => { pending--; done(); });
    }
  });
  process.stdin.on('end', () => { ended = true; done(); });
  process.stderr.write(`kompyuter MCP tayyor (${TOOLS.length} ta asbob, ${os.platform()})\n`);
}

module.exports = { TOOLS, handle, enabled, writeMcpConfig, desk };
