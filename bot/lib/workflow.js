'use strict';
const { routeForTask, departmentPrompt, resolveDepartmentTarget } = require('./departments');
/**
 * 🧭 ISH OQIMI — har bir vazifaga mos yo'l tanlanadi: kichik ish uchun butun jamoa chaqirilmaydi.
 *
 * Oldin har qanday vazifa (hatto «sarlavha rangini o'zgartir») to'rtta agentdan o'tardi: Peter → Mark → Jackson → Tester.
 * Har bir agent alohida kontekst ochadi, shuning uchun mayda ish ham katta ishdek token yeyardi.
 *
 *   kichik — boshqaruvchi o'zi bajaradi va o'zi tekshiradi (qo'shimcha agent yo'q)
 *   orta   — Jackson bajaradi, Tester mustaqil tekshiradi
 *   katta  — to'liq jamoa: Peter → Mark → Jackson → Tester
 *   hisob  — faqat agent Telegram hisobi operatori
 *
 * Uslub (Sozlamalar → Ish uslubi): auto | tejamkor | puxta.
 * Toza funksiyalar: tarmoq va holat yo'q (test/workflow-test.js).
 */

const STYLES = ['auto', 'tejamkor', 'puxta'];
const STYLE_INFO = {
  auto: { name: 'Avto', icon: '🎯', text: 'Har bir ishga mos yo\'l: mayda ish tez, katta ish to\'liq jamoa bilan' },
  tejamkor: { name: 'Tejamkor', icon: '🍃', text: 'Eng kam token: iloji boricha bitta agent, qisqa hisobot' },
  puxta: { name: 'Puxta', icon: '💎', text: 'Eng yuqori sifat: to\'liq jamoa va kuchaytirilgan sinov, token ko\'proq ketadi' },
};
const SIZES = ['kichik', 'orta', 'katta'];
const TASK_SPECIALISTS = ['peter', 'mark', 'jackson', 'tester', 'abbos-marketing', 'akkaunt'];

const norm = (s) => String(s || '').replace(/[ʻʼ’‘`´]/g, '\'').toLowerCase().replace(/\s+/g, ' ').trim();

// So'z boshidan qidiradi: «bot» «robot» ichida topilmasin, qo'shimchalar («saytga», «ilovani») esa topilsin
const has = (t, words) => new RegExp(`(?:^|[^\\p{L}\\p{N}'])(?:${words})`, 'iu').test(t);

const W = {
  account: 'agent hisobi|hisobni tekshir|hisobidan|akkauntdan|xabar keldi|kim yozdi|kim yozgan|(?:\\S+)ga (?:xabar )?(?:yoz(?:ib)? yubor|javob ber)|qo\'ng\'iroq qil',
  computer: 'ekran(?:ni|da|im)|sichqoncha|klaviatura|oynani (?:och|yop)|dasturni (?:och|yop|ishga)|papkani och|brauzerni och|yuklamalarni|desktop(?:ni|da)',
  media: 'video|klip|reels|montaj|ovoz(?:ga|li)|audio|podkast|subtitr|rasm (?:chiz|yarat|yasa)|logotip|logo|poster|banner|afisha|infografika',
  doc: 'word|docx|pdf|excel|xlsx|jadval|hujjat|rezyume|shartnoma|ariza|hisobot(?:ni)? (?:tayyorla|yoz)|taqdimot|prezentatsiya|slayd|smeta|reja (?:tuz|yoz)',
  text: 'tarjima|tahlil|taqqosla|hisobla|izla|qidirib|xulosa|matn yoz|post yoz|maqola|g\'oya|maslahat|tushuntir|o\'rgan',
  code: 'agentlar(?:ni|ga|ning)? (?:ishlash|tizim|kod)|sayt|veb|web|ilova|dastur|bot(?:\\b|ni|ga|da)|landing|kod|skript|api|crm|platforma|o\'yin|kalkulyator|dizayn|sahifa|tizim|apk|plagin|kengaytma|backend|frontend',
  big: 'platforma|crm|erp|marketplace|market-?pleys|internet[- ]do\'kon|onlayn[- ]do\'kon|mobil ilova|apk|admin[- ]panel|boshqaruv paneli|to\'lov|ma\'lumotlar bazasi|ro\'yxatdan o\'tish|login|backend|saas|to\'liq (?:tizim|loyiha|ilova|sayt)|noldan|ko\'p sahifali',
  small: 'tuzat|to\'g\'rila|o\'zgartir|almashtir|o\'chirib tashla|qo\'shib qo\'y|rangini|matnini|nomini|sarlavhasini|kattalashtir|kichraytir|yangila|qisqartir',
  quick: 'tez(?:da|roq|kor)?\\b|oddiy|sodda|qisqa(?:cha)?|bir sahifali|kichik',
  careful: 'puxta|mukammal|professional darajada|to\'liq jamoa|jamoa bilan|chuqur|batafsil|enterprise',
};

/** Ish turi: qaysi sifat mezoni va qaysi vositalar kerakligini belgilaydi. */
function kindOf(t, { presentation = false } = {}) {
  if (presentation) return 'hujjat';
  if (has(t, W.account) && !has(t, W.code)) return 'hisob';
  const code = has(t, W.code);
  if (has(t, W.media) && !code) return 'media';
  if (has(t, W.doc) && !code) return 'hujjat';
  if (has(t, W.computer) && !code) return 'kompyuter';
  if (code) return 'kod';
  if (has(t, W.text)) return 'tahlil';
  return 'umumiy';
}

/** Vazifada nechta alohida talab bor: ro'yxat bandlari, gaplar va «va yana» bog'lovchilari. */
function demands(raw) {
  const s = String(raw || '');
  const bullets = (s.match(/^\s*(?:[-*•]|\d+[.)])\s+\S/gm) || []).length;
  const joins = (norm(s).match(/(?:^|[ ,.;])(?:va yana|yana|hamda|shuningdek|bundan tashqari)(?=[ ,])/g) || []).length;
  return Math.max(bullets, joins + 1);
}

/** Ish rejasi yoki bo'lim marshrutini qo'shish: eski team va effort qarorlari saqlanadi. */
function withDepartments(plan, job) {
  return {
    ...plan,
    ...routeForTask({
      kind: plan.kind,
      team: plan.team,
      presentation: !!job.presentation,
      target: job.target || job.department || '',
    }),
  };
}

/**
 * plan({ text, attachments, project, presentation, off, models, target }, style) ->
 *   { size, kind, style, team: [...], off: [...], models: {...}, effort: 'low'|'medium'|'high', why,
 *     department, departmentName, departments, departmentAgents }
 */
function plan(job = {}, style = 'auto') {
  const st = STYLES.includes(style) ? style : 'auto';
  const raw = String(job.text || '');
  const t = norm(raw);
  const words = t ? t.split(' ').length : 0;
  const requested = resolveDepartmentTarget(job.target || job.department);
  const kind = requested?.department === 'account' ? 'hisob' : kindOf(t, job);
  if (kind === 'hisob') return withDepartments({ size: 'hisob', kind, style: st, team: ['akkaunt'], effort: 'low', why: 'agent hisobi amali' }, job);

  const n = demands(raw);
  let size; let why;
  if (kind !== 'kod') {
    size = (words > 220 || n >= 7) ? 'orta' : 'kichik';
    why = size === 'orta' ? 'katta hajmli topshiriq' : 'bitta natijali ish';
  } else if (has(t, W.big) || words > 160 || n >= 6) {
    size = 'katta'; why = 'ko\'p qismli dastur';
  } else if (words <= 30 && has(t, W.small)) {
    size = 'kichik'; why = 'mayda tuzatish';
  } else {
    size = 'orta'; why = 'bitta dastur yoki sahifa';
  }
  if (size === 'orta' && has(t, W.quick) && !job.presentation) { size = 'kichik'; why = 'oddiy va tez natija so\'ralgan'; }
  if (has(t, W.careful) && size !== 'katta') { size = kind === 'kod' ? 'katta' : 'orta'; why = 'puxta bajarish so\'ralgan'; }

  let i = SIZES.indexOf(size);
  if (st === 'tejamkor' && i > 0) { i -= 1; why += '; tejamkor uslub'; }
  if (st === 'puxta' && i < (kind === 'kod' ? 2 : 1)) { i += 1; why += '; puxta uslub'; }
  size = SIZES[i];

  const direct = TASK_SPECIALISTS.includes(requested?.agent) && requested.agent !== 'akkaunt'
    && (requested.agent !== 'abbos-marketing' || job.presentation) ? requested.agent : null;
  const team = kind === 'kod' && size === 'katta' ? ['peter', 'mark', 'jackson', 'tester']
    : direct ? [direct]
      : kind === 'kod' && size === 'orta' ? ['jackson', 'tester'] : [];
  if (job.presentation && !team.includes('abbos-marketing')) team.push('abbos-marketing');
  // Sozlamalarda dam olishga qo'yilgan agentlar chaqirilmaydi: ularning ishini boshqaruvchi o'zi bajaradi
  const off = team.filter((k) => (job.off || []).includes(k));
  const models = Object.fromEntries(team.filter((k) => !off.includes(k) && job.models && job.models[k]).map((k) => [k, job.models[k]]));
  const effort = {
    auto: { kichik: 'medium', orta: 'medium', katta: 'high' },
    tejamkor: { kichik: 'low', orta: 'medium', katta: 'medium' },
    puxta: { kichik: 'high', orta: 'high', katta: 'high' },
  }[st][size];
  return withDepartments({ size, kind, style: st, team: team.filter((k) => !off.includes(k)), direct, off, models, effort, why }, job);
}

// Natija shu mezonlar bo'yicha topshiriladi. Faqat ish turiga tegishli qator yuboriladi.
const QUALITY = {
  kod: 'o‘zgargan funksiya odatdagi ish oqimida sinab ko‘rilgan; interfeys o‘zgargan bo‘lsa tegishli tugma, forma va havolalar tekshirilgan; veb interfeys 360 px telefon va 1440 px ekranda ko‘rilgan; o‘zgarishga tegishli nosozlik holatlari sinovdan o‘tgan',
  hujjat: 'fayl ochiladi; bo\'sh bo\'lim yo\'q; raqam va yig\'indilar qayta hisoblangan; sarlavha, jadval va sahifa ko\'rinishi bir xil uslubda; imlo tekshirilgan',
  media: 'tasvir ochiladi va yozuv o‘qiladi; audio yoki video ijro etiladi va davomiyligi so‘rovga mos; video ovozi va tasviri mos; format hamda o‘lcham topshiriqqa mos',
  tahlil: 'xulosa birinchi qatorda; har bir raqam manbasi bilan; aniq bo\'lmagan joy ochiq aytilgan; keyingi qadam taklif qilingan',
  kompyuter: 'har bir amal natijasi tekshirilgan; faqat so\'ralgan amal bajarilgan; hech narsa o\'chirilmagan',
  umumiy: 'so\'ralgan natija to\'liq topshirilgan va tekshirilgan; qilinmagan qism ochiq aytilgan',
};

const FLOW = {
  kichik: 'Bu KICHIK ish: o\'zing bajar va o\'zing tekshir. Subagent chaqirma, SPEC.md va DESIGN.md yozma (loyihada allaqachon bo\'lsa, faqat o\'zgargan joyini yangila).',
  orta: 'Bu O\'RTA ish: 1) loyiha papkasida qisqa SPEC.md yoz (maqsad, funksiyalar, ko\'rinish, qabul mezonlari, 40 qatorgacha); 2) `jackson` bajaradi; 3) `tester` bir marta tekshiradi, FAIL bo\'lsa `jackson` bir marta tuzatadi. Peter va Mark chaqirilmaydi: reja va dizayn yo\'nalishini SPEC.md da o\'zing berasan.',
  katta: 'Bu KATTA ish: to\'liq jamoa (`peter` → `mark` → `jackson` → `tester`). Bir-biriga bog\'liq bo\'lmagan qismlarni bitta xabarda parallel topshir.',
  hisob: 'Bu agent Telegram HISOBI ishi: to\'g\'ridan-to\'g\'ri `akkaunt` agentiga topshir, boshqa agent kerak emas.',
};

const THRIFT = [
  'TEJAMKORLIK: javob sifati to\'liq qoladi, ortiqcha o\'qish va takror kamayadi.',
  '- Agentga matnni ko\'chirma: fayl yo\'lini va nima kerakligini ber. Topshiriq oxiriga doim qo\'sh: «Javobing 12 qatordan oshmasin: nima qilindi, qaysi fayllar, sinov natijasi. Kodni javobga ko\'chirma.»',
  '- Faylni avval qidir (Grep/Glob), keyin faqat kerakli qismini o\'qi. O\'qilgan faylni sababsiz qayta o\'qima.',
  '- Bog\'liq bo\'lmagan vosita chaqiruvlarini bitta xabarda birga yubor. Uzun buyruq chiqishini qisqartir (oxirgi 30 qator yetadi).',
].join('\n');

/**
 * Boshqaruvchi uchun ish oqimi matni. Davom etayotgan suhbatda (resumed) umumiy qoidalar kontekstda bor:
 * faqat shu ishga tegishli qatorlar yuboriladi.
 */
function flowBlock(p, { resumed = false, solo = false } = {}) {
  const lines = [`OQIM (${p.size}, ${p.why}). Bu qator umumiy ish tartibidan USTUN turadi.`];
  const departments = departmentPrompt(p);
  if (departments) lines.push(departments);
  // subagent vositasi yo'q dvigatel (Antigravity va boshqa CLI): bosqichlarni o'zi bajaradi
  if (p.direct) {
    lines.push(solo || !p.team.includes(p.direct)
      ? 'Tanlangan mutaxassis shu ijroda mavjud emas. Uning vazifasini o‘zing bajar va yakuniy hisobotda ijrochini aniq ko‘rsat.'
      : `Tanlangan mutaxassis: \`${p.direct}\`. Unga o‘z roli bo‘yicha bosqichni topshir va qaytgan natijani tekshir.`);
    const remaining = p.team.filter((key) => key !== p.direct);
    if (!solo && remaining.length) lines.push(`Ish zanjiri: ${p.team.map((key) => `\`${key}\``).join(' → ')}. Har biri o‘z bosqichini bajaradi.`);
    if (!solo && Object.keys(p.models || {}).length) lines.push(`AGENT MODELI: ${Object.entries(p.models).map(([key, model]) => `${key} = ${model}`).join(', ')}.`);
  } else if (p.team.includes('abbos-marketing') && p.kind === 'hujjat') {
    lines.push(solo ? 'Taqdimotni o‘zing tayyorla va eksportni qayta ochib tekshir.'
      : 'Taqdimotni `abbos-marketing` agentiga topshir. Qaytgan faylni ochib, slaydlar va topshiriq talablarini tekshir.');
  } else if (!p.team.length && p.kind !== 'kod') {
    lines.push('Vazifani o‘zing bajar. Avval kutilgan natija va zarur materiallarni aniqlab, natijani shu mezonlar bo‘yicha tekshir. Subagent chaqirma.');
  } else if (solo && p.team.length) lines.push(p.size === 'katta'
    ? 'Bosqichlar: qisqa SPEC.md → dizayn → kod → mustaqil sinov. Hammasini o\'zing ketma-ket bajarasan.'
    : 'Bosqichlar: qisqa reja → bajarish → sinov. Hammasini o\'zing bajarasan.');
  else {
    lines.push(p.size === 'kichik' && p.team.length
      ? `Bu KICHIK ish: ${p.team.map((k) => `\`${k}\``).join(', ')} agent(lar)ini chaqir va natijani o'zing tekshir. SPEC.md/DESIGN.md yozma.`
      : FLOW[p.size]);
    if ((p.off || []).length) lines.push(`DAM OLISHDA: ${p.off.join(', ')}. Ularni chaqirma, ularning bosqichini o'zing bajar.`);
    const ms = Object.entries(p.models || {});
    if (ms.length) lines.push(`AGENT MODELI: Agent vositasini chaqirganda model parametrini ber: ${ms.map(([k, m]) => `${k} = ${m}`).join(', ')}.`);
  }
  if (p.kind !== 'hisob') lines.push(`TAYYOR DEGANI: ${QUALITY[p.kind] || QUALITY.umumiy}.`);
  if (p.kind !== 'hisob') {
    lines.push('Har bir talabni natija bilan solishtir. FILE: faqat mavjud, ochib tekshirilgan projects/ ichidagi fayl yoki papka uchun. Yakunda tekshiruv natijasini va qolgan cheklovni ayt.');
    if (p.team.length && !solo) lines.push('Har bir ijrochiga aniq natija va tekshiruv mezonini ber. Bitta faylga bir vaqtda faqat bitta ijrochi yozsin. Tuzatishdan keyin aynan yiqilgan sinovni takrorla.');
    if (p.team.includes('tester') || p.style === 'puxta') lines.push('Yakuniy tekshiruvni VERDICT: PASS, VERDICT: FAIL yoki VERDICT: UNVERIFIED qatori bilan belgilab, qaysi sinov amalda o‘tganini yoz. O‘tkazilmagan sinovga PASS qo‘yma.');
    if (p.size === 'katta' || p.style === 'puxta') lines.push(({
      kod: 'Avval mavjud holatni tekshir. Asosiy va xato holatini sinab, avval ishlagan funksiyalarni qayta tekshir.',
      hujjat: 'Eksportni qayta ochib, jadval va matn kesilmaganini ko‘r. Jami summani asl ma’lumot bilan solishtir.',
      media: 'Boshlanishi, o‘rtasi va oxiridan namuna tekshir. Format va davomiylikni buyurtmaga solishtir.',
      tahlil: 'Fakt va taxminni ajrat. Manba sanasini hamda hisoblash asosini ko‘rsat.',
      kompyuter: 'Har amaldan oldin hozirgi holatni o‘qi. Natija noaniq bo‘lsa, qayta bosishdan oldin holatni tekshir.'
    })[p.kind] || 'Murakkab ishni bog‘liq qismlarga ajrat va yakunda ularni birga sinab ko‘r.');
  }
  if (p.style === 'puxta') lines.push('PUXTA USLUB: topshirishdan oldin natijani foydalanuvchi ko\'zi bilan bir marta to\'liq ko\'rib chiq va topilgan kamchiliklarni tuzat.');
  if (p.size !== 'hisob' && !resumed) lines.push(THRIFT);
  if (p.size === 'kichik' && !p.team.length) lines.push('HISOBOT: 3-6 qator. Nima qilindi va qanday ko\'rish mumkin; agentlar ro\'yxati kerak emas.');
  return lines.join('\n');
}

const DO_RE = /(?:^|[^\p{L}'])(?:kuchaytir|tezlashtir|takomillashtir|optimallashtir|yarat|yasa|qil(?:ib|ing|gin)?(?=[\s,.!:]|$)|tuzat|to'g'rila|o'zgartir|almashtir|yoz(?:ib|ing|gin)?(?=[\s,.!:]|$)|kodla|tayyorla|chiz|qo'sh|o'chir|o'rnat|yangila|upgrade\b|redesign\b|refaktor|ishlab chiq|montaj|birlashtir|kes(?:ib)?\b|tarjima qil|izla|qidir|topib|yuklab|taqqosla|tekshir|och(?:ib|ing)?(?=[\s,.!:]|$)|ishga tushir|deploy|build|create|fix\b|make\b|implement)/iu;
const ASK_RE = /\?\s*$|(?:^|\s)(?:nima (?:uchun|bu|degani)|nimaga|nega|qanday qilib|qanaqa|qaysi biri|qancha turadi|farqi nima|haqida (?:ayt|gapir|ma'lumot)|tushuntir|nima(?:lar)? kerak)/i;

/**
 * Egasi tugma bosmasa: bu savolmi yoki bajariladigan ishmi? Shubha bo'lsa SAVOL (arzon va tez javob),
 * chunki javob ostida «Vazifa qilib ber» tugmasi bor. Savolga butun jamoani ishga tushirish token isrofi.
 */
function wants(raw) {
  const t = norm(raw);
  if (t.length < 8 || !DO_RE.test(t)) return 'chat';
  if (ASK_RE.test(t) && !/\bber(?:ing|gin)?[.!]?\s*$/.test(t)) return 'chat';
  const kind = kindOf(t);
  if (['kod', 'hujjat', 'media', 'kompyuter'].includes(kind)) return 'task';
  return kind === 'tahlil' && (t.length > 160 || has(t, 'internetdan|saytlardan|raqobatchi|bozor')) ? 'task' : 'chat';
}

module.exports = { wants, STYLES, STYLE_INFO, SIZES, plan, flowBlock, kindOf, demands, QUALITY };
