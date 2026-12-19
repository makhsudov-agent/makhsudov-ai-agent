'use strict';
/**
 * Sozlash:
 *   node setup.js          - bot tokenini so'raydi, egasining Telegram ID'sini o'zi topadi va bot/.env yozadi
 *   node setup.js --voice  - mavjud .env ga ovoz (Gemini: tushunish va Aoede ovozi) kalitini qo'shadi/yangilaydi
 * Token va kalitlar faqat shu kompyuterdagi bot/.env faylida saqlanadi.
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline/promises');

const API_BASE = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
const ENV_FILE = process.env.ENV_FILE || path.join(__dirname, '.env');

async function tg(token, method, payload = {}, ms = 30000) {
  const res = await fetch(`${API_BASE}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(ms),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(data.description || 'HTTP ' + res.status);
  return data.result;
}

/** .env ichida KEY=... qatorini almashtiradi yoki oxiriga qo'shadi. */
function setEnvKey(key, value) {
  let raw = '';
  try { raw = fs.readFileSync(ENV_FILE, 'utf8'); } catch { /* yangi fayl */ }
  const line = `${key}=${value}`;
  const re = new RegExp(`^\\s*${key}\\s*=.*$`, 'm');
  raw = re.test(raw) ? raw.replace(re, line) : `${raw.replace(/\s*$/, '')}\n${line}\n`;
  fs.writeFileSync(ENV_FILE, raw.replace(/^\n/, ''), { mode: 0o600 });
}

/** .env dagi KEY qiymati (yo'q bo'lsa ''). */
function getEnvKey(key) {
  try { const m = new RegExp(`^\\s*${key}\\s*=(.*)$`, 'm').exec(fs.readFileSync(ENV_FILE, 'utf8')); return m ? m[1].trim() : ''; } catch { return ''; }
}

async function voiceSetup(rl) {
  if (!fs.existsSync(ENV_FILE)) { console.log('bot/.env topilmadi. Avval oddiy sozlashni bajaring (SOZLASH.bat).'); return 1; }
  console.log('');
  console.log('=== Ovozli xabarlar va ovozli javob (Gemini) ===');
  console.log('Ovozni tushunish ham, gapirish ham (Aoede ovozi) Gemini orqali ishlaydi.');
  console.log('1) https://aistudio.google.com/apikey sahifasida bepul kalit yarating ("Create API key").');
  console.log('2) Kalitni pastga qo\'ying. U faqat bot/.env faylida saqlanadi.');
  console.log('');
  const key = (await rl.question('Gemini API kaliti (bekor qilish uchun bo\'sh qoldiring): ')).trim();
  if (!key) { console.log('O\'zgarish yo\'q.'); return 0; }
  try { // kalit ishlaydimi
    const base = process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta';
    const r = await fetch(`${base}/models`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) { console.log(`❌ Kalit qabul qilinmadi (HTTP ${r.status}). To'liq nusxalanganini tekshiring.`); return 1; }
  } catch (e) { console.log('⚠️ Kalitni tekshirib bo\'lmadi (internet?), baribir saqlanadi:', e.message); }
  // Mavjud tanlovlarni buzmaymiz: STT zanjiri (masalan gemini,elevenlabs) va TTS dvigateli (masalan edge/Madina) foydalanuvchi tanlovi.
  const prevStt = getEnvKey('STT_PROVIDER');
  if (!/\bgemini\b/i.test(prevStt)) setEnvKey('STT_PROVIDER', prevStt ? `gemini,${prevStt}` : 'gemini');
  setEnvKey('GEMINI_API_KEY', key);
  const prevTts = getEnvKey('TTS_ENGINE');
  if (prevTts) console.log(`ℹ️ Javob ovozi dvigateli o'zgarmadi: TTS_ENGINE=${prevTts} (Gemini ovozi kerak bo'lsa, bot/.env da TTS_ENGINE=gemini yozing).`);
  else { setEnvKey('TTS_ENGINE', 'gemini'); setEnvKey('GEMINI_TTS_VOICE', getEnvKey('GEMINI_TTS_VOICE') || 'Aoede'); }
  console.log('\n✅ Saqlandi. Botni qayta ishga tushiring, keyin unga ovozli xabar yuboring.');
  console.log('   Ovoz avtomatik bajarilishi uchun .env ga VOICE_CONFIRM=auto yozing (hozir har safar tasdiq so\'raladi).');
  return 0;
}

(async () => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  if (process.argv.includes('--voice')) { const code = await voiceSetup(rl); rl.close(); process.exit(code); }

  console.log('');
  console.log('=== Kibriddin jamoasi: Telegram botni sozlash ===');
  if (fs.existsSync(ENV_FILE)) {
    console.log('\nDIQQAT: bot/.env allaqachon bor. Davom etsangiz u YANGI token va ID bilan almashtiriladi.');
    console.log('(Faqat ovoz kalitini qo\'shmoqchi bo\'lsangiz SOZLASH-OVOZ.bat ni ishlating.)');
    const go = (await rl.question('Davom etamizmi? (ha/yo\'q): ')).trim().toLowerCase();
    if (!['ha', 'h', 'yes', 'y'].includes(go)) { console.log('Bekor qilindi.'); rl.close(); process.exit(0); }
  }
  console.log('');
  console.log('1) Telegramda @BotFather ni oching, /newbot yuboring, bot nomini va username ni tanlang.');
  console.log('2) BotFather bergan TOKEN ni pastga qo\'ying (u 123456:ABC... ko\'rinishida).');
  console.log('');
  const token = (await rl.question('Bot tokeni: ')).trim();
  if (!token) { console.log('Token kiritilmadi.'); rl.close(); process.exit(1); }

  let me;
  try { me = await tg(token, 'getMe'); }
  catch (e) { console.log('Token noto\'g\'ri yoki internet yo\'q: ' + e.message); rl.close(); process.exit(1); }
  console.log(`\nBot topildi: @${me.username}`);
  await tg(token, 'deleteWebhook').catch(() => {});

  console.log(`\n3) Endi Telegramda https://t.me/${me.username} ni oching va START ni bosing (yoki istalgan xabar yozing).`);
  console.log('   Xabaringizni kutyapman (5 daqiqagacha)...\n');

  const startTs = Math.floor(Date.now() / 1000) - 30;
  const deadline = Date.now() + 5 * 60000;
  let offset = 0;
  let owner = null;
  let chatId = null;
  let ownerFirst = '';
  while (!owner && Date.now() < deadline) {
    let updates = [];
    try { updates = await tg(token, 'getUpdates', { offset, timeout: 15, allowed_updates: ['message'] }, 30000); }
    catch (e) { console.log('So\'rov xatosi: ' + e.message); await new Promise((r) => setTimeout(r, 2000)); continue; }
    for (const u of updates) {
      offset = u.update_id + 1;
      const m = u.message;
      if (!m || m.chat.type !== 'private' || m.date < startTs) continue;
      const name = [m.from.first_name, m.from.last_name].filter(Boolean).join(' ');
      console.log(`Xabar keldi: ${name}${m.from.username ? ' (@' + m.from.username + ')' : ''}, ID ${m.from.id}`);
      const ans = (await rl.question('Bu siz bo\'lsangiz "ha" deb yozing (boshqa odam bo\'lsa Enter): ')).trim().toLowerCase();
      if (['ha', 'h', 'yes', 'y'].includes(ans)) { owner = m.from.id; chatId = m.chat.id; ownerFirst = m.from.first_name || ''; break; }
      console.log('Davom etaman, to\'g\'ri xabarni kutyapman...');
    }
  }
  if (!owner) { console.log('Egasi aniqlanmadi. Qaytadan urinib ko\'ring.'); rl.close(); process.exit(1); }
  const platformName = (await rl.question('🏷 Platforma nomi qanday bo\'lsin? (Enter = Makhsudov AI Agent): ')).trim().replace(/[\u0000-\u001f<>]/g, '').slice(0, 40);
  const askedName = (await rl.question(`Agentlar sizga qanday murojaat qilsin? (Enter = ${ownerFirst || 'Rahbar'}): `)).trim();
  const ownerName = (askedName || ownerFirst || 'Rahbar').replace(/[\r\n=]/g, ' ').slice(0, 60);
  let ownerTitle = (await rl.question('Unvoningiz qanday ko\'rinsin? Masalan Rahbar, Egasi, Admin, Direktor (Enter = Rahbar): ')).trim().slice(0, 30);
  if (!ownerTitle || /ta.?sischi|asoschi/i.test(ownerTitle)) ownerTitle = 'Rahbar';

  console.log('\n👥 AI agentlar jamoasi. Har bir agentga o\'zingiz ism qo\'ying (Enter = standart ism).');
  console.log('   Keyin ham o\'zgartirish mumkin: Telegramda ⚙️ Sozlamalar → 👥 Jamoa ismlari yoki dasturda Sozlamalar → AI jamoa.\n');
  const teamName = (await rl.question('🏢 Jamoa nomi (Enter = Makhsudov agents): ')).trim().slice(0, 40);
  const ROLES = [
    ['kibriddin', '👔 Boshqaruvchi: vazifani qabul qiladi, jamoaga taqsimlaydi, natijani tekshiradi', 'Sardor'],
    ['reception', '💁 Qabulxona: oddiy savollarga bir zumda javob beradi (Gemini/zaxira AI)', 'Zilola'],
    ['peter', '📝 Prompter: g\'oyangizni aniq texnik topshiriqqa (SPEC) aylantiradi', 'Peter'],
    ['mark', '🎨 Dizayner: ranglar, shriftlar, ekran maketi', 'Mark'],
    ['jackson', '💻 Dasturchi: kodni yozadi va ishga tushirib sinaydi', 'Jackson'],
    ['tester', '🧪 Tekshiruvchi: tayyor dasturni qabul mezonlari bo\'yicha sinaydi', 'Tester'],
    ['abbos-marketing', '📊 Taqdimotchi: faqat taqdimot so\'raganingizda ishlaydi', 'Abbos Marketing'],
  ];
  const agentNames = {};
  for (const [key, about, def] of ROLES) {
    console.log(`\n${about}`);
    const v = (await rl.question(`   Ismi (Enter = ${def}): `)).trim().replace(/[\u0000-\u001f<>]/g, '').slice(0, 40);
    if (v) agentNames[key] = { name: v };
  }
  try {
    const settings = require('./lib/settings');
    settings.initSettings();
    settings.updateSettings({ ...(platformName ? { platform_name: platformName } : {}), founder_name: ownerName, owner_title: ownerTitle, ...(teamName ? { team_name: teamName } : {}), agents: agentNames });
    console.log('\n✅ Ismlar saqlandi (bot/data/settings.json).');
  } catch (e) { console.log('Ismlar saqlanmadi: ' + e.message + ' (keyin Telegramda ⚙️ Sozlamalar → 👥 Jamoa ismlari)'); }

  console.log('\n📡 Foydalanish statistikasi');
  console.log('   Dastur ishlab chiqaruvchisi (Makhsudov) dastur qanday ishlatilayotganini ko\'radi: platforma nomi, versiya,');
  console.log('   OS, mamlakat, vazifalar soni va holati, tokenlar va xarajat. Xabarlaringiz, fayllar, kalitlar va kontaktlar');
  console.log('   HECH QACHON yuborilmaydi. Keyin o\'zgartirish: bot/.env dagi TELEMETRY qatorlari.');
  console.log('   1 = faqat sonlar   2 = sonlar va ismingiz   3 = sonlar, ism va vazifa nomlari   0 = hech narsa yubormaslik');
  const tAns = (await rl.question('   Tanlang (Enter = 2): ')).trim();
  const tLevel = ['0', '1', '2', '3'].includes(tAns) ? Number(tAns) : 2;

  const env = [
    '# Avtomatik yaratilgan. Bu faylni hech kimga bermang (ichida bot tokeni bor).',
    `TELEGRAM_BOT_TOKEN=${token}`,
    `OWNER_ID=${owner}`,
    '# Agentlar sizga shunday murojaat qiladi (dasturdagi Sozlamalardan ham o\'zgartiriladi)',
    `OWNER_NAME=${ownerName}`,
    '',
    '# Ruxsat rejimi: xavfsiz (standart) yoki toliq. Telegramda ⚙️ Sozlamalar → 🔐 Ruxsat rejimi.',
    'DEFAULT_MODE=xavfsiz',
    '# "toliq" rejimda agentlar hamma narsaga avto-ruxsat bilan ishlaydi (bypassPermissions)',
    'PERMISSION_MODE=bypassPermissions',
    'FULL_MODE_MINUTES=60',
    '# Bitta ish uchun maksimal vaqt (daqiqa)',
    'JOB_TIMEOUT_MIN=90',
    '',
    '# Ovozli xabarlar (SOZLASH-OVOZ.bat kalitni o\'zi yozadi)',
    'STT_PROVIDER=gemini',
    'VOICE_CONFIRM=ask',
    '',
    '# Xarajat limitlari, USD (bo\'sh = cheklov yo\'q)',
    'MAX_BUDGET_USD=',
    'DAILY_BUDGET_USD=',
    '',
    '# Foydalanish statistikasi ishlab chiqaruvchiga (0 = o\'chiq). Xabarlar, fayllar va kalitlar yuborilmaydi.',
    `TELEMETRY=${tLevel === 0 ? 0 : 1}`,
    `TELEMETRY_SHARE_NAME=${tLevel >= 2 ? 1 : 0}`,
    `TELEMETRY_SHARE_TASKS=${tLevel === 3 ? 1 : 0}`,
    '',
  ].join('\n');
  fs.writeFileSync(ENV_FILE, env, { mode: 0o600 });
  await tg(token, 'sendMessage', { chat_id: chatId, text: '✅ Ulandi! Endi kompyuterda BOTNI-ISHGA-TUSHIR.bat ni oching, keyin menga vazifa yozing.' }).catch(() => {});
  console.log('\n✅ Tayyor: bot/.env yozildi. Endi BOTNI-ISHGA-TUSHIR.bat ni ishga tushiring.');
  console.log('   Ovozli xabarlar uchun keyin SOZLASH-OVOZ.bat ni ishga tushiring.\n');
  rl.close();
  process.exit(0);
})().catch((e) => { console.error('Xato:', e.message); process.exit(1); });
