'use strict';
/**
 * SOZLASH-AI.bat: ko'p-AI zaxirani sozlaydi.
 *  - OmniRoute (localhost:20128) kaliti va zaxira modeli: Claude limiti tugasa agentlar shu modelga o'tadi;
 *  - ixtiyoriy: OpenRouter (tekin modellar), Groq, Aisha (o'zbek ovozi) kalitlari.
 * Kalitlarni sizdan so'raydi, bot/.env ga o'zi saqlaydi va botni qayta ishga tushiradi.
 *
 * Sinov: WIZARD_ENV_FILE, WIZARD_LOCK_FILE, WIZARD_SKIP_RESTART=1, AI_WIZARD_URL (OmniRoute o'rniga soxta server), OPENROUTER_API_BASE.
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn, execFileSync } = require('child_process');

const BOT_DIR = path.resolve(__dirname, '..');
const ROOT = path.resolve(BOT_DIR, '..');
const ENV_FILE = process.env.WIZARD_ENV_FILE || path.join(BOT_DIR, '.env');
const LOCK = process.env.WIZARD_LOCK_FILE || path.join(BOT_DIR, 'data', 'bot.lock');
const isWin = process.platform === 'win32';
const { PROVIDERS } = require('../lib/providers');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
const lines = rl[Symbol.asyncIterator]();
async function ask(q) {
  process.stdout.write(q);
  const r = await lines.next();
  if (r.done) { console.log('\n(kiritish tugadi)'); process.exit(1); }
  return String(r.value).trim();
}
const say = (...a) => console.log(...a);
const yes = (s, dflt = true) => (s === '' ? dflt : ['ha', 'h', 'yes', 'y', 'ok', '1'].includes(s.toLowerCase()));

function readEnv() {
  const out = {};
  try { for (const l of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/); if (m) out[m[1]] = m[2]; } } catch { /* yangi */ }
  return out;
}
function setEnvKey(key, value) {
  let raw = '';
  try { raw = fs.readFileSync(ENV_FILE, 'utf8'); } catch { /* yangi fayl */ }
  const line = `${key}=${value}`;
  const re = new RegExp(`^\\s*${key}\\s*=.*$`, 'm');
  raw = re.test(raw) ? raw.replace(re, line) : `${raw.replace(/\s*$/, '')}\n${line}\n`;
  fs.mkdirSync(path.dirname(ENV_FILE), { recursive: true });
  fs.writeFileSync(ENV_FILE, raw.replace(/^\n/, ''), { mode: 0o600 });
}
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

/** OmniRoute /v1/models: { ok, models:[id], why } */
async function listGateway(url, key) {
  try {
    const r = await fetch(`${url}/v1/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
    if (r.status === 401 || r.status === 403) return { ok: false, why: 'kalit qabul qilinmadi' };
    if (!r.ok) return { ok: false, why: `HTTP ${r.status}` };
    const j = await r.json();
    return { ok: true, models: (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean) };
  } catch (e) { return { ok: false, why: `server javob bermadi (${e.cause?.code || e.message})` }; }
}

async function main() {
  say('\n=== Kibriddin: ko\'p-AI zaxira (Claude limiti tugasa avtomatik boshqa AI) ===\n');
  say('Claude limiti tugaganda agentlar ishi OmniRoute orqali boshqa modelga (GPT obunangiz, Google AI Pro, tekin modellar) o\'tadi.');
  say('Kalitlar faqat shu kompyuterdagi bot/.env faylida saqlanadi.\n');
  const env = readEnv();
  if (!env.TELEGRAM_BOT_TOKEN && !process.env.WIZARD_ENV_FILE) { say('Avval SOZLASH.bat bilan botni sozlang (bot/.env topilmadi).'); process.exit(1); }

  // 1) OmniRoute
  say('1/4  OMNIROUTE (bitta joydan GPT, Gemini va 150+ tekin modelga ulanish)');
  say('     Ishga tushirilgan bo\'lishi kerak (standart: http://localhost:20128). O\'rnatilmagan bo\'lsa: npm i -g omniroute');
  say('     Brauzerda oching: Dashboard -> Providers: GPT Plus va Google AI Pro hisobingizni ulang (OAuth), tekin providerlarni yoqing.');
  say('     So\'ng Dashboard -> API Keys: yangi kalit yarating.');
  let url = (process.env.AI_WIZARD_URL || env.GATEWAY_URL || 'http://localhost:20128').replace(/\/+$/, '');
  const u = await ask(`     OmniRoute manzili [Enter = ${url}]: `);
  if (u) url = u.replace(/\/+$/, '');
  let key = env.GATEWAY_API_KEY || '';
  let info = null;
  if (key) {
    info = await listGateway(url, key);
    if (info.ok && yes(await ask(`     Saqlangan kalit ishlayapti (${info.models.length} model). Shuni ishlatamizmi? [Enter = ha]: `))) { /* qoladi */ } else { key = ''; info = null; }
  }
  for (let tries = 0; !key && tries < 3; tries++) {
    const k = await ask('     OmniRoute API kaliti (o\'tkazib yuborish uchun Enter): ');
    if (!k) break;
    process.stdout.write('     Tekshirilmoqda... ');
    const r = await listGateway(url, k);
    if (r.ok) { say(`✅ ishlayapti, ${r.models.length} ta model`); key = k; info = r; } else say(`❌ ${r.why}`);
  }
  let model = env.GATEWAY_MODEL || '';
  if (key && info?.ok) {
    setEnvKey('GATEWAY_URL', url); setEnvKey('GATEWAY_API_KEY', key);
    const models = info.models;
    const combos = models.filter((m) => /combo|auto/i.test(m));
    const show = [...new Set([...combos, ...models])].slice(0, 40);
    say('\n2/4  ZAXIRA MODEL (Claude limiti tugaganda agentlar shu modelda ishlaydi)');
    say('     Tavsiya: OmniRoute\'da o\'zingiz yaratgan combo (masalan: GPT -> Gemini Pro -> tekin modellar) yoki «auto».');
    show.forEach((m, i) => say(`       ${String(i + 1).padStart(2)}. ${m}`));
    if (models.length > show.length) say(`       ... yana ${models.length - show.length} ta (nomini o'zingiz yozing)`);
    const dflt = model && models.includes(model) ? model : (combos[0] || '');
    const a = await ask(`     Raqam yoki model nomi${dflt ? ` [Enter = ${dflt}]` : ''}: `);
    if (/^\d+$/.test(a) && show[Number(a) - 1]) model = show[Number(a) - 1];
    else if (a) model = a;
    else model = dflt;
    if (model && !models.includes(model)) say(`     ⚠️ «${model}» ro'yxatda yo'q; baribir saqlanadi (OmniRoute nomni boshqacha tanishi mumkin).`);
    if (model) {
      setEnvKey('GATEWAY_MODEL', model);
      const chat = await ask('     Suhbat/qo\'ng\'iroq miyasi uchun alohida tez model [Enter = shu modelning o\'zi]: ');
      if (chat) setEnvKey('GATEWAY_CHAT_MODEL', chat);
      say(`     ✅ Zaxira model: ${model}`);
    } else say('     ⚠️ Model tanlanmadi: zaxira ishlamaydi.');
  } else say('\n2/4  (OmniRoute o\'tkazib yuborildi)');

  // 3) qo'shimcha tekin provayderlar (katalog: lib/providers.js)
  say('\n3/4  TEKIN AI PROVAYDERLAR (ixtiyoriy; har biri Gemini kvotasi tugaganda zaxira bo\'ladi)');
  say('     Har biri uchun kalit bepul olinadi. Bilmasangiz yoki kerak bo\'lmasa Enter bosing (o\'tkazib yuboriladi).');
  say('     Kalitsiz tekin xizmatlar (Pollinations, LLM7) va lokal Ollama ham oxirgi zaxira sifatida avtomatik ulanadi.\n');
  const saved = readEnv();
  for (const p of PROVIDERS) {
    if (saved[p.keyEnv]) { say(`     ✅ ${p.name}: kalit allaqachon saqlangan`); continue; }
    const agent = p.agent ? ' · Claude Code zaxirasi ham bo\'ladi' : '';
    const k = await ask(`     ${p.name} — ${p.note}${agent}\n       Kalit olish: ${p.signup}\n       Kalit [Enter = o'tkazish]: `);
    if (k) { setEnvKey(p.keyEnv, k); say(`     ✅ ${p.name} saqlandi`); }
  }
  let ai = await ask('     Aisha kaliti (o\'zbek tiliga xos ovoz «Gulnoza», pullik: 1 so\'m/belgi; Enter = o\'tkazish): ');
  if (ai && !process.env.WIZARD_SKIP_VALIDATE) { // noto'g'ri kalit ovozni sekinlashtirar edi: darhol tekshiramiz
    for (let tries = 0; ai && tries < 3; tries++) {
      try {
        const r = await fetch(`${process.env.AISHA_API_BASE || 'https://back.aisha.group'}/api/v1/tts/get/?page=1&limit=1`, { headers: { 'X-Api-Key': ai }, signal: AbortSignal.timeout(10000) });
        if (r.ok) { say('     ✅ Aisha kaliti ishlayapti'); break; }
        say(`     ❌ Aisha kaliti qabul qilinmadi (HTTP ${r.status}). aisha.group dan kalitni to'liq nusxalang.`);
      } catch { say('     ⚠️ Aisha tekshirib bo\'lmadi (internet?), kalit baribir saqlanadi.'); break; }
      ai = await ask('     Aisha kalitini qayta kiriting (o\'tkazish uchun Enter): ');
    }
  }
  if (ai) setEnvKey('AISHA_API_KEY', ai);
  // lokal Ollama
  try {
    const r = await fetch(`${(saved.OLLAMA_HOST || 'http://localhost:11434').replace(/\/+$/, '')}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (r.ok) {
      const j = await r.json().catch(() => ({}));
      const n = (j.models || []).length;
      if (n && yes(await ask(`     Ollama topildi (${n} ta lokal model). Zaxira sifatida ulaymizmi? [Enter = ha]: `))) { setEnvKey('OLLAMA', '1'); say('     ✅ Ollama ulandi (internetsiz ishlaydi)'); }
    }
  } catch { /* Ollama yo'q */ }

  // 4) qayta ishga tushirish
  say('\n4/4  BOTNI QAYTA ISHGA TUSHIRISH');
  if (process.env.WIZARD_SKIP_RESTART) { say('     (sinov rejimi: qayta ishga tushirilmadi)'); rl.close(); return; }
  let oldPid = 0;
  try { oldPid = Number(fs.readFileSync(LOCK, 'utf8')); } catch { /* yo'q */ }
  if (oldPid && pidAlive(oldPid)) {
    say(`     Ishlayotgan bot to'xtatilmoqda (PID ${oldPid})...`);
    try { if (isWin) execFileSync('taskkill', ['/PID', String(oldPid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(oldPid); } catch { /* o'chgan */ }
  }
  let newPid = 0;
  for (let i = 0; i < 14 && !newPid; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try { const p = Number(fs.readFileSync(LOCK, 'utf8')); if (p && p !== oldPid && pidAlive(p)) newPid = p; } catch { /* yo'q */ }
  }
  if (!newPid) {
    say('     Bot oynasi topilmadi: yangi oyna ochilmoqda...');
    if (isWin) spawn('cmd.exe', ['/c', 'start', 'Kibriddin bot', path.join(ROOT, 'BOTNI-ISHGA-TUSHIR.bat')], { detached: true, stdio: 'ignore', cwd: ROOT }).unref();
    for (let i = 0; i < 20 && !newPid; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try { const p = Number(fs.readFileSync(LOCK, 'utf8')); if (p && pidAlive(p)) newPid = p; } catch { /* yo'q */ }
    }
  }
  say(newPid ? `     ✅ Bot ishga tushdi (PID ${newPid}).` : '     ⚠️ Bot ishga tushganini tasdiqlay olmadim: BOTNI-ISHGA-TUSHIR.bat ni qo\'lda oching.');
  say('\n✅ TAYYOR. Telegramda botda: ⚙️ Sozlamalar → 🩺 Tizimni tekshirish  ·  🤖 AI dvigateli  ·  🔊 Ovozli javob → 🎧 Ovoz tanlash');
  rl.close();
}

main().catch((e) => { console.error('Xato:', e.message); process.exit(1); });
