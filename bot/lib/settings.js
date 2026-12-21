'use strict';
/**
 * Makhsudov agents: Dinamik sozlamalar ombori.
 * Jamoa nomi, Boshqaruvchi nomi (Sardor), egasi (Rahbar) va agentlar ismlari/ko'rinishini boshqaradi.
 */
const path = require('path');
const { readJson, writeJsonAtomic } = require('./store');

const DEFAULT_SETTINGS = {
  platform_name: 'Makhsudov AI Agent', // platforma nomi: oynalar sarlavhasi, Telegram, panel (o'rnatishda so'raladi)
  team_name: 'Makhsudov agents',
  manager_name: 'Sardor',
  founder_name: '', // egasining ismi (bo'sh = OWNER_NAME (.env) yoki «Rahbar»). Asoschi emas: asoschi brand.js da
  owner_title: 'Rahbar', // egasining unvoni: Rahbar / Egasi / Admin / Direktor
  reception_name: 'Zilola',
  reception_role: 'Tezkor Qabulxona & Front-Desk',
  reception_greeting: 'Assalomu alaykum! Men jamoaning tezkor qabulxona assistentiman. Qanday topshiriq yoki savolingiz bor?',
  // Avtomatlashtirish (dashboard Sozlamalaridan, bot qayta yoqilmasdan darhol kuchga kiradi)
  automation: {
    permanent_full: false,     // jamoa doimiy to'liq rejimda (bypassPermissions); /rejim xavfsiz uni vaqtincha bekor qiladi
    account_auto_send: false,  // egasining o'z buyrug'i bilan hisobdan xabar ✅ tasdiqsiz ketadi (MCP/agent so'rovlari baribir tasdiqli)
    computer_control: false,   // agentlar ekranni ko'radi, sichqoncha va klaviaturani boshqaradi (MCP kompyuter_* asboblari)
  },
  // Ish uslubi (lib/workflow.js va lib/claude-flags.js): vazifa qanday bajariladi va qancha token ketadi
  work: {
    style: 'auto',   // auto | tejamkor | puxta
    clean: true,     // jamoa ishi shaxsiy Claude plaginlari, hook va begona MCP serverlarsiz boshlanadi (token 3 baravar kam)
    skills: false,   // clean yoqiq bo'lsa ham shaxsiy ko'nikmalar (skills) yuklansin
    model: '',       // boshqaruvchi modeli: '' (hisob standarti) | haiku | sonnet | opus
    models: {},      // yordamchi agentlar modeli: { jackson: 'sonnet', tester: 'haiku' }
  },
  agents: {
    kibriddin: {
      name: 'Sardor',
      role: 'Boshqaruvchi',
      title: 'Bosh Boshqaruvchi & PM',
      icon: '👔',
      color: '#6366f1',
      accentColor: '#818cf8',
      motto: 'Strategik liderlik, aniq taqsimot va mutlaq sifat nazorati.',
      bio: 'Makhsudov agents jamoasining boshqaruvchisi. Topshiriqlarni qabul qilib muhandislarga taqsimlaydi va sifatni kafolatlaydi.',
      skills: ['Jamoa boshqaruvi', 'Topshiriqlar taqsimoti', 'Arxitektura nazorati', 'Natija auditi', 'Obsidian xotira'],
      active: true,
    },
    reception: {
      name: 'Zilola',
      role: 'Reception',
      title: 'Tezkor Qabulxona & Front-Desk',
      icon: '💁‍♀️',
      color: '#ec4899',
      accentColor: '#f472b6',
      motto: 'Bir zumda aloqada, darhol javob va topshiriqlarni tezkor yo\'naltirish.',
      bio: 'Makhsudov agents jamoasining birinchi aloqa nuqtasi. Har qanday xabar va savolga soniyalar ichida javob beradi va kerak bo\'lsa muhandislar jamoasiga biriktiradi.',
      skills: ['Tezkor aloqa', 'Smart Triage', 'Navbatsiz suhbat', 'Loyiha holati', 'Topshiriq qabuli'],
      active: true,
    },
    peter: {
      name: 'Peter',
      role: 'Prompter',
      title: 'Bosh SPEC & Prompt Arxitektori',
      icon: '📝',
      color: '#0284c7',
      accentColor: '#06b6d4',
      motto: 'Har qanday xom g\'oyani mukammal texnik loyihaga aylantiraman.',
      bio: 'Foydalanuvchining fikri va g\'oyasini aniq texnik talablarga, vazifa qadamlari va qabul mezonlariga aylantiruvchi mutaxassis.',
      skills: ['SPEC.md arxitekturasi', 'Texnik talablar tahlili', 'Prompt optimallashtirish', 'Qabul mezonlari'],
      active: true,
    },
    mark: {
      name: 'Mark',
      role: 'Dizayner',
      title: 'Lead UI/UX & Art Direktor',
      icon: '🎨',
      color: '#8b5cf6',
      accentColor: '#d946ef',
      motto: 'Ko\'rgan odamni bir qarashda maftun etuvchi premium dizayn.',
      bio: 'Ilovalar, saytlar va foydalanuvchi interfeyslari uchun zamonaviy, anti-slop, yuqori sifatli vizual dizayn tizimlarini yaratadi.',
      skills: ['Zamonaviy UI/UX', 'Glassmorphism', 'Ranglar uyg\'unligi', 'Micro-animations', 'Design Tokens'],
      active: true,
    },
    jackson: {
      name: 'Jackson',
      role: 'Koder',
      title: 'Katta Fullstack & Terminal Muhandisi',
      icon: '💻',
      color: '#10b981',
      accentColor: '#059669',
      motto: 'Toza, xavfsiz va murosasiz ishlaydigan kod.',
      bio: 'SPEC va dizayn asosida butun dasturni yozuvchi, kutubxonalarni o\'rnatuvchi, ishga tushirib sinovdan o\'tkazuvchi bosh dasturchi.',
      skills: ['Node.js & Python', 'Algoritmik arxitektura', 'Xavfsiz sandbox', 'API & Database integratsiya'],
      active: true,
    },
    tester: {
      name: 'Tester',
      role: 'Tekshiruvchi',
      title: 'QA & Kiberxavfsizlik Skaneri',
      icon: '🧪',
      color: '#f59e0b',
      accentColor: '#ea580c',
      motto: 'Hech qanday xato va bo\'shliq e\'tibordan chetda qolmaydi.',
      bio: 'Dasturni mustaqil ishga tushirib sinovdan o\'tkazuvchi, kamchiliklarni fosh qiluvchi va yakuniy VERDICT beruvchi ekspert.',
      skills: ['Avtomatlashtirilgan sinov', 'Xavfsizlik auditi', 'Edge-case tekshiruvi', 'VERDICT (PASS/FAIL)'],
      active: true,
    },
    'abbos-marketing': {
      name: 'Abbos Marketing',
      role: 'Taqdimot',
      title: 'Media & Pitch Deck Direktori',
      icon: '📊',
      color: '#db2777',
      accentColor: '#f43f5e',
      motto: 'G\'oyangizni dunyoga eng ta\'sirli shaklda ko\'rsatamiz.',
      bio: 'Loyiha uchun professional prezentatsiyalar, taqdimot slaydlari va investor pitch-decklarini tayyorlovchi marketing ustasi.',
      skills: ['PowerPoint / PPTX', 'Pitch-deck strategiyasi', 'Infografik vizualizatsiya', 'Mahsulot taqdimoti'],
      active: true,
    },
  },
};

// BOT_DATA_DIR (sinovlar) berilsa sozlamalar o'sha papkada: haqiqiy bot/data/settings.json ga tegilmaydi.
// Yo'l birinchi o'qishda aniqlanadi (config.js .env ni yuklab bo'lgach).
const defaultPath = () => path.join(process.env.BOT_DATA_DIR ? path.resolve(process.env.BOT_DATA_DIR) : path.resolve(__dirname, '..', 'data'), 'settings.json');
let currentFilePath = null;
let cache = null;

const AUTOMATION_KEYS = Object.keys(DEFAULT_SETTINGS.automation);
/** Faqat ma'lum kalitlar va boolean qiymatlar qabul qilinadi. */
function cleanAutomation(a) {
  const out = {};
  if (!a || typeof a !== 'object') return out;
  for (const k of AUTOMATION_KEYS) if (typeof a[k] === 'boolean') out[k] = a[k];
  return out;
}

const WORK_MODELS = ['', 'haiku', 'sonnet', 'opus'];
const SUB_AGENTS = ['peter', 'mark', 'jackson', 'tester', 'abbos-marketing'];
/** Ish uslubi: faqat ma'lum qiymatlar. */
function cleanWork(w) {
  const out = {};
  if (!w || typeof w !== 'object') return out;
  if (['auto', 'tejamkor', 'puxta'].includes(w.style)) out.style = w.style;
  for (const k of ['clean', 'skills']) if (typeof w[k] === 'boolean') out[k] = w[k];
  if (WORK_MODELS.includes(w.model)) out.model = w.model;
  if (w.models && typeof w.models === 'object') {
    out.models = {};
    for (const k of SUB_AGENTS) if (WORK_MODELS.includes(w.models[k])) out.models[k] = w.models[k];
  }
  return out;
}

function initSettings(customPath) {
  if (customPath) currentFilePath = customPath;
  if (!currentFilePath) currentFilePath = defaultPath();
  const loaded = readJson(currentFilePath, null);
  if (!loaded) {
    cache = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    try { writeJsonAtomic(currentFilePath, cache); } catch { /* ignore */ }
  } else {
    cache = {
      ...DEFAULT_SETTINGS,
      ...loaded,
      automation: { ...DEFAULT_SETTINGS.automation, ...cleanAutomation(loaded.automation) },
      work: { ...DEFAULT_SETTINGS.work, ...cleanWork(loaded.work) },
      agents: {
        ...DEFAULT_SETTINGS.agents,
        ...(loaded.agents || {}),
      },
    };
  }
  return cache;
}

/** Egasining ismi (promptlar va salomlashish uchun): Sozlamalar → .env OWNER_NAME → «Rahbar». */
/** Platforma nomi (mijoz o'zgartira oladi). Standart: Makhsudov AI Agent. */
function platformName() {
  return cleanName(String((getSettings() || {}).platform_name || '')) || DEFAULT_SETTINGS.platform_name;
}

function ownerName() {
  const s = getSettings();
  return String((s && s.founder_name) || process.env.OWNER_NAME || 'Rahbar').trim();
}

/** Egasining unvoni (Rahbar / Egasi / Admin ...). «Ta'sischi» emas: u mahsulot asoschisiga tegishli. */
function ownerTitle() {
  const t = String((getSettings() || {}).owner_title || '').trim();
  return t && !/ta.?sischi|asoschi/i.test(t) ? t.slice(0, 30) : 'Rahbar';
}

/** Agent ismini tozalash: matn, 1-40 belgi, boshqaruv belgilarisiz. */
function cleanName(v) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f]/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return s || null;
}

function getSettings() {
  if (!cache) initSettings();
  return cache;
}

function updateSettings(patch = {}) {
  const cur = getSettings();
  const next = {
    ...cur,
    ...patch,
    automation: { ...cur.automation, ...cleanAutomation(patch.automation) },
    work: (() => {
      const w = cleanWork(patch.work); const was = cur.work || {};
      return { ...DEFAULT_SETTINGS.work, ...was, ...w, models: { ...(was.models || {}), ...(w.models || {}) } };
    })(),
    agents: { ...cur.agents },
  };
  // agent bo'yicha chuqur birlashtirish: faqat ismni o'zgartirish rol/rangni o'chirib yubormasin
  for (const [k, v] of Object.entries(patch.agents || {})) {
    if (!v || typeof v !== 'object') continue;
    const merged = { ...(cur.agents[k] || {}), ...v };
    if ('name' in v) { const n = cleanName(v.name); if (n) merged.name = n; else delete merged.name; }
    next.agents[k] = merged;
  }
  // ism va unvon maydonlari: tozalanadi; bo'sh yoki «ta'sischi» unvoni eski qiymatni saqlaydi
  for (const k of ['platform_name', 'founder_name', 'team_name', 'reception_name']) if (k in patch) next[k] = cleanName(patch[k]) || cur[k];
  if ('owner_title' in patch) {
    const t = cleanName(patch.owner_title);
    next.owner_title = t && !/ta.?sischi|asoschi/i.test(t) ? t.slice(0, 30) : cur.owner_title;
  }
  if ('manager_name' in patch) next.manager_name = cleanName(patch.manager_name) || cur.manager_name;
  if (patch.agents && patch.agents.kibriddin && cleanName(patch.agents.kibriddin.name)) next.manager_name = cleanName(patch.agents.kibriddin.name);
  cache = next;
  try {
    writeJsonAtomic(currentFilePath, next);
  } catch (e) {
    console.error('Settings saqlanmadi:', e.message);
  }
  return cache;
}

module.exports = {
  platformName,
  ownerName,
  ownerTitle,
  cleanName,
  DEFAULT_SETTINGS,
  initSettings,
  getSettings,
  updateSettings,
};
