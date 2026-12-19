'use strict';
/**
 * SOZLASH-QONGIROQ.bat: haqiqiy qo'ng'iroq, Gemini va Obsidian xotirasini bir joyda sozlaydi.
 * Kalitlarni SIZDAN so'raydi, bot/.env ga o'zi saqlaydi, kerakli Python paketlarini o'rnatadi,
 * Telegram akkauntga kiritadi (kod terminalda so'raladi), botni qayta ishga tushiradi va sidecar'ni yoqadi.
 *
 * Sinov/avtomatlashtirish: WIZARD_SKIP_INSTALL=1, WIZARD_SKIP_LOGIN=1, WIZARD_SKIP_RESTART=1, WIZARD_ENV_FILE, GEMINI_API_BASE.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');
const { spawn, spawnSync, execFileSync } = require('child_process');

const CALL_DIR = __dirname;
const BOT_DIR = path.resolve(CALL_DIR, '..');
const ROOT = path.resolve(BOT_DIR, '..');
const ENV_FILE = process.env.WIZARD_ENV_FILE || path.join(BOT_DIR, '.env');
const LOCK = process.env.WIZARD_LOCK_FILE || path.join(BOT_DIR, 'data', 'bot.lock');
const GEMINI_BASE = process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta';
const VENV_PY = path.join(CALL_DIR, '.venv', process.platform === 'win32' ? 'Scripts' : 'bin', process.platform === 'win32' ? 'python.exe' : 'python');
const isWin = process.platform === 'win32';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
const lines = rl[Symbol.asyncIterator]();
async function ask(q) {
  process.stdout.write(q);
  const r = await lines.next();
  if (r.done) { console.log('\n(kiritish tugadi)'); process.exit(1); }
  return String(r.value).trim();
}
const yes = (s, dflt = true) => (s === '' ? dflt : ['ha', 'h', 'yes', 'y', 'ok', '1'].includes(s.toLowerCase()));
const say = (...a) => console.log(...a);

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

async function validateGemini(key) {
  try {
    const r = await fetch(`${GEMINI_BASE}/models`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20000) });
    return r.ok ? { ok: true } : { ok: false, why: `HTTP ${r.status}` };
  } catch (e) { return { ok: false, why: e.message }; }
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { stdio: 'inherit', windowsHide: false, ...opts });
}

function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

async function main() {
  say('\n=== Kibriddin: haqiqiy qo\'ng\'iroq, Gemini va Obsidian xotirasini sozlash ===\n');
  say('Bu dastur sizdan bir necha narsani so\'raydi, hammasini o\'zi saqlaydi va botni qayta ishga tushiradi.');
  say('Kalitlar faqat shu kompyuterdagi bot/.env faylida saqlanadi. Hech kimga bermang.\n');
  const env = readEnv();
  if (!fs.existsSync(ENV_FILE) || !env.TELEGRAM_BOT_TOKEN) {
    if (!process.env.WIZARD_ENV_FILE) { say('Avval SOZLASH.bat bilan botni sozlang (bot/.env topilmadi yoki token yo\'q).'); process.exit(1); }
  }

  // 1) Gemini kaliti
  say('1/5  GEMINI API KALITI (qo\'ng\'iroqdagi "miya" va ovozni tushunish uchun, bepul)');
  say('     Olish: https://aistudio.google.com/apikey  ->  "Create API key"  (Google AI Pro obunasi API kvotasini bermaydi, lekin kalit bepul)');
  let gem = env.GEMINI_API_KEY || '';
  if (gem) {
    const keep = yes(await ask('     Kalit allaqachon saqlangan. Shuni ishlatamizmi? [Enter = ha]: '));
    if (!keep) gem = '';
  }
  for (let tries = 0; !gem && tries < 3; tries++) {
    const k = await ask('     Gemini API kalitini qo\'ying (o\'tkazib yuborish uchun Enter): ');
    if (!k) break;
    process.stdout.write('     Tekshirilmoqda... ');
    const v = await validateGemini(k);
    if (v.ok) { say('✅ kalit ishlaydi'); gem = k; }
    else say(`❌ kalit qabul qilinmadi (${v.why}). Qaytadan urinib ko'ring.`);
  }
  if (gem) {
    setEnvKey('GEMINI_API_KEY', gem);
    const prevStt = env.STT_PROVIDER || ''; // mavjud zanjir (masalan gemini,elevenlabs) buzilmasin; Gemini birinchi bo'ladi
    setEnvKey('STT_PROVIDER', /\bgemini\b/i.test(prevStt) ? prevStt : (prevStt ? `gemini,${prevStt}` : 'gemini')); // Groq faqat matnli vazifalar uchun
    setEnvKey('CALL_LLM', 'gemini');
  } else say('     ⚠️ Kalitsiz davom etamiz: qo\'ng\'iroq miyasi sekinroq (claude) bo\'ladi, ovozli xabarlar uchun Groq kerak.');

  // 2) Telegram API
  say('\n2/5  TELEGRAM QO\'NG\'IROQ AKKAUNTI');
  say('     Qo\'ng\'iroq ALOHIDA Telegram akkaunt orqali qilinadi (Bot API qo\'ng\'iroq qila olmaydi). Ikkinchi raqam tavsiya etiladi.');
  say('     https://my.telegram.org  ->  shu akkaunt bilan kiring  ->  "API development tools"  ->  api_id va api_hash.');
  let apiId = env.TG_API_ID || '';
  let apiHash = env.TG_API_HASH || '';
  if (apiId && apiHash && yes(await ask('     api_id/api_hash allaqachon saqlangan. Shuni ishlatamizmi? [Enter = ha]: '))) { /* qoladi */ }
  else {
    apiId = ''; apiHash = '';
    for (let tries = 0; !apiId && tries < 3; tries++) {
      const v = await ask('     api_id (raqam; o\'tkazib yuborish uchun Enter): ');
      if (!v) break;
      if (/^\d{3,12}$/.test(v)) apiId = v; else say('     ❌ api_id faqat raqamlardan iborat bo\'lishi kerak.');
    }
    for (let tries = 0; apiId && !apiHash && tries < 3; tries++) {
      const v = await ask('     api_hash (32 ta belgi): ');
      if (!v) break;
      if (/^[0-9a-fA-F]{32}$/.test(v)) apiHash = v.toLowerCase(); else say('     ❌ api_hash 32 ta harf/raqamdan iborat bo\'lishi kerak.');
    }
  }
  if (!(apiId && apiHash)) { say('\nTelegram ma\'lumotlari kiritilmadi. Qo\'ng\'iroqsiz davom etamiz.'); }

  // 3) Obsidian
  say('\n3/5  OBSIDIAN XOTIRASI');
  const candidates = [path.join(os.homedir(), 'Documents', 'Obsidian Vault'), path.join(os.homedir(), 'Documents', 'Obsidian'), path.join(os.homedir(), 'Obsidian')].filter((p) => fs.existsSync(path.join(p, '.obsidian')));
  let vault = env.OBSIDIAN_VAULT || '';
  if (vault && fs.existsSync(path.join(vault, '.obsidian'))) say(`     Ulangan vault: ${vault}`);
  else {
    vault = '';
    const dflt = candidates[0];
    const a = await ask(dflt ? `     Vault topildi: ${dflt}\n     Shuni agent xotirasi qilamizmi? [Enter = ha, boshqa yo'l kiriting yoki "yo'q"]: ` : '     Obsidian vault papkasi yo\'lini kiriting (o\'tkazib yuborish uchun Enter): ');
    if (dflt && yes(a)) vault = dflt;
    else if (a && !/^(yo'q|yoq|n|no)$/i.test(a) && fs.existsSync(path.join(a, '.obsidian'))) vault = a;
    else if (a && !/^(yo'q|yoq|n|no|ha|h|y)$/i.test(a)) say('     ❌ Bu papkada .obsidian yo\'q: vault emas. O\'tkazib yuborildi.');
  }
  if (vault) { setEnvKey('OBSIDIAN_VAULT', vault); say('     ✅ Agentlar vault\'ni o\'qiydi; yozish faqat «Kibriddin» papkasiga.'); }

  if (apiId && apiHash) {
    setEnvKey('TG_API_ID', apiId); setEnvKey('TG_API_HASH', apiHash); setEnvKey('CALL_ENABLED', '1');
    if (!readEnv().CALL_SECRET) setEnvKey('CALL_SECRET', require('crypto').randomBytes(24).toString('hex'));
  }

  // 4) Python paketlari va kirish
  if (apiId && apiHash) {
    say('\n4/5  PYTHON PAKETLARI VA TELEGRAMGA KIRISH');
    if (!process.env.WIZARD_SKIP_INSTALL) {
      if (!fs.existsSync(VENV_PY)) {
        say('     Python muhiti yaratilmoqda (bot/call/.venv)...');
        const py = isWin ? 'python' : 'python3';
        const r = run(py, ['-m', 'venv', path.join(CALL_DIR, '.venv')]);
        if (r.status !== 0) { say('     ❌ Python topilmadi yoki venv yaratilmadi. Python 3.10+ o\'rnating.'); process.exit(1); }
      }
      say('     Paketlar o\'rnatilmoqda (telethon, py-tgcalls, aiohttp)... bir necha daqiqa ketishi mumkin');
      const r2 = run(VENV_PY, ['-m', 'pip', 'install', '--quiet', '--upgrade', '-r', path.join(CALL_DIR, 'requirements.txt')]);
      if (r2.status !== 0) { say('     ❌ Paketlar o\'rnatilmadi. Internetni tekshirib qayta ishga tushiring.'); process.exit(1); }
    }
    const st = process.env.WIZARD_SKIP_INSTALL ? { status: 0 } : run(VENV_PY, [path.join(CALL_DIR, 'sidecar.py'), '--selftest']);
    if (st.status !== 0) say('     ⚠️ Moslik tekshiruvi "MOS EMAS" dedi: bot/call/README.md dagi "Moslashtirish" bo\'limiga qarang.');
    const sessionFile = path.join(CALL_DIR, 'kibriddin_call.session');
    if (!process.env.WIZARD_SKIP_LOGIN) {
      if (fs.existsSync(sessionFile) && yes(await ask('     Telegram akkaunt allaqachon ulangan. Qayta kiramizmi? [Enter = yo\'q]: ', false)) === false) say('     Mavjud sessiya ishlatiladi.');
      else {
        say('\n     Endi Telegram so\'raydi: telefon raqami (+998...), keyin Telegramga kelgan KOD (va bor bo\'lsa 2 bosqichli parol).');
        rl.close(); // terminalni setup_call.py ga to'liq beramiz (keyin savol yo'q)
        const r3 = run(VENV_PY, [path.join(CALL_DIR, 'setup_call.py')], { env: { ...process.env, TG_API_ID: apiId, TG_API_HASH: apiHash } });
        if (r3.status !== 0) { say('     ❌ Telegramga kirish bajarilmadi. Qaytadan SOZLASH-QONGIROQ.bat ni ishga tushiring.'); process.exit(1); }
      }
    }
  } else say('\n4/5  (Telegram qo\'ng\'iroq o\'tkazib yuborildi)');

  // 5) qayta ishga tushirish
  say('\n5/5  BOTNI QAYTA ISHGA TUSHIRISH');
  if (process.env.WIZARD_SKIP_RESTART) { say('     (sinov rejimi: qayta ishga tushirilmadi)'); rl.close(); return; }
  let oldPid = 0;
  try { oldPid = Number(fs.readFileSync(LOCK, 'utf8')); } catch { /* yo'q */ }
  if (oldPid && pidAlive(oldPid)) {
    say(`     Ishlayotgan bot to'xtatilmoqda (PID ${oldPid})...`);
    try { if (isWin) execFileSync('taskkill', ['/PID', String(oldPid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(oldPid); } catch { /* o'chgan */ }
  }
  // BOTNI-ISHGA-TUSHIR.bat oynasi bo'lsa u 5 soniyada qayta yoqadi; bo'lmasa o'zimiz yoqamiz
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

  let sidecarUp = false; // allaqachon ishlayotgan bo'lsa ikkinchisini ochmaymiz (ikki jarayon bitta Telegram sessiyani buzadi)
  try { await fetch(`${process.env.CALL_SIDECAR_URL || 'http://127.0.0.1:8791'}/health`, { signal: AbortSignal.timeout(2500) }); sidecarUp = true; } catch { /* ishlamayapti */ }
  if (apiId && apiHash && isWin && sidecarUp) say('     Qo\'ng\'iroq sidecar\'i allaqachon ishlayapti (qayta ochilmadi).');
  if (apiId && apiHash && isWin && !sidecarUp) {
    say('     Qo\'ng\'iroq sidecar\'i yangi oynada ishga tushirilmoqda...');
    spawn('cmd.exe', ['/c', 'start', 'Kibriddin qongiroq', path.join(ROOT, 'QONGIROQ-ISHGA-TUSHIR.bat')], { detached: true, stdio: 'ignore', cwd: ROOT }).unref();
  }
  say('\n✅ TAYYOR. Endi Telegramda botdagi 📞 Qo\'ng\'iroq tugmasini bosing va chaqiruvni qabul qiling.');
  say('   Ovozli xabar yuborib ham sinab ko\'ring. Xotirani ko\'rish: 🧠 Xotira tugmasi.');
  rl.close();
}

main().catch((e) => { console.error('Xato:', e.message); process.exit(1); });
