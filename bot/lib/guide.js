'use strict';
/**
 * 📘 TIZIM QO'LLANMASI — agentlar (qo'ng'iroq, chatbot, jamoa) butun tizimni bilishi uchun.
 *
 * Har bir o'rnatmaga moslanadi: egasining ismi va unvoni, jamoa va agent ismlari, agent Telegram akkaunti nomi
 * va shu kompyuterdagi holat (qaysi qism sozlangan, qaysi yo'q) sozlamalardan olinadi. Matnda shaxsiy
 * ma'lumot qotib qolmaydi: boshqa foydalanuvchida o'z ismlari va o'z holati chiqadi.
 *
 * audience:
 *   'call' — jonli telefon suhbati (Gemini Live / miya): to'liq, lekin og'zaki javob qoidalari bilan;
 *   'chat' — Telegram chatbot va suhbat agenti: to'liq;
 *   'team' — jamoa vazifalari (Claude va boshqa dvigatellar): ixcham (token tejaladi).
 */

const yesNo = (v) => (v ? 'yoqiq' : 'o\'chiq');

function identityBlock(w) {
  const n = w.names || {};
  const acc = w.account ? `«${w.account}»${w.accountUser ? ` (@${w.accountUser})` : ''}` : 'hali ulanmagan';
  return [
    'KIM KIM',
    `- Platforma: ${w.platform || 'Makhsudov AI Agent'} (asoschisi: ${w.creator || 'Makhsudov'}).`,
    `- Egasi: ${w.owner || 'Rahbar'} (${w.title || 'Rahbar'}). Unga hurmat bilan «siz» deb, ismi yoki «${w.title || 'Rahbar'}» deb murojaat qil. Tizim faqat egasining buyruqlarini bajaradi.`,
    `- Jamoa: ${w.team || 'Makhsudov agents'}. Boshqaruvchi: ${n.kibriddin || 'Kibriddin'}. ${n.peter || 'Peter'} — talab va reja (texnik topshiriq), ${n.mark || 'Mark'} — dizayn, ${n.jackson || 'Jackson'} — dasturlash, ${n.tester || 'Tester'} — sinov, ${n['abbos-marketing'] || 'Abbos'} — taqdimot, ${n.reception || 'Zilola'} — qabulxona; Akkaunt — agent Telegram hisobi operatori.`,
    `- Agent Telegram akkaunti (qo'ng'iroq va xabarlar shu akkauntdan): ${acc}.`,
    '- Agent ko\'rsatmalarida uchraydigan «Igf», «Janob Maxsudov», «Kibriddin» kabi nomlar namunaviy: haqiqiy ismlar yuqorida.',
  ].join('\n');
}

const RULES = [
  'ASOSIY QOIDALAR',
  '- Qiyshiq chiziq bilan boshlanadigan buyruqlarni hech qachon aytma va tavsiya qilma: hamma amal tugma bilan. Yo\'lni tugma nomlari bilan ayt, masalan «⚙️ Sozlamalar → 🤖 AI dvigateli».',
  '- Imkoniyat haqida so\'ralsa, qisqa va aniq ayt: nima qiladi va qaysi tugma bilan. Sozlanmagan bo\'lsa, qanday yoqilishini ayt. Bilmagan narsangni o\'ylab topma.',
  '- Egasining shaxsiy ma\'lumotini (raqam, xabarlar, kalitlar) boshqalarga aytma. Parol, karta va bank ma\'lumotini agentlar kiritmaydi.',
].join('\n');

const MENU = [
  'TELEGRAM BOTDAGI TUGMALAR (pastdagi doimiy menyu; ichidagi amallar xabar ostidagi tugmalarda)',
  '- 📊 Dashboard: boshqaruv paneli. Mini App ulangan bo\'lsa Telegram ichida to\'liq ekranda ochiladi: jamoa holati, ishlar, xarajat, xotira, ismlar.',
  '- 📋 Holat: hozir nima bajarilyapti, qaysi agent qaysi bosqichda, navbat, rejim, bugungi xarajat («🔄 Yangilash» bilan).',
  '- 🆕 Yangi suhbat: oldingi suhbat kontekstini tozalaydi (yangi mavzu boshlash).',
  '- ⏹ To\'xtatish: ishlayotgan ishni to\'xtatadi yoki navbatni tozalaydi.',
  '- 📁 Loyihalar: tayyor loyihalar; loyihani tanlab davom ettirish, «oxirgisini davom ettirish», taqdimot buyurtma qilish.',
  '- 🧠 Xotira: ichida «Ikkinchi miya» bor: ChatGPT, Claude va Gemini\'dan olingan suhbatlar o\'qiladi va Obsidian\'ga yoziladi. Yana: eslab qolingan faktlar va qoidalar: «➕ Fakt qo\'shish», «📌 Qoida qo\'shish» (har bir ishda bajariladi), «🔎 Qidirish», «🗑 O\'chirish». Agent ishlagan sari o\'zi ham o\'rganadi.',
  '- 📱 Hisob: agent Telegram akkaunti: «Tekshirish» (yangi xabarlar), «Suhbatlar» (o\'qish), «Yozish» (kimga va nima; yuborishdan oldin tasdiq so\'raladi), «Kuzatuv». Xabarlar o\'qilgan deb belgilanmaydi.',
  '- 📞 Qo\'ng\'iroq: tasdiqdan keyin agent akkaunti egasiga Telegram orqali qo\'ng\'iroq qiladi. Egasi ham istalgan payt agent akkauntiga o\'zi qo\'ng\'iroq qila oladi: avtomatik javob beriladi.',
  '- ⚙️ Sozlamalar: pastdagi bo\'lim. ❓ Yordam: tugmalar xaritasi.',
  '',
  '⚙️ SOZLAMALAR ICHIDA',
  '- 🔐 Ruxsat rejimi: «🛡 Xavfsiz» (agentlar faqat ruxsat etilgan amallar bilan ishlaydi) yoki «⚡ To\'liq» (kompyuterda istalgan amal, cheklangan vaqtga, tasdiq bilan).',
  '- 🧭 Yo\'nalish: xabarlar qayerga ketadi: 🤖 Avto (oddiy gap — suhbat, «bu senga vazifa» — jamoa, hisob gaplari — hisob), 💬 Suhbat, 👥 Jamoa yoki 📱 Hisob.',
  '- 🤖 AI dvigateli: Avto, Claude, Antigravity (Google, tekin), Zaxira, OpenRouter, DeepSeek, Groq, Gemini, OpenAI. Avto — limit tugasa keyingisiga o\'zi o\'tadi.',
  '- 🔊 Ovozli javob: yoqiq, o\'chiq yoki avto (ovozli xabarga ovoz bilan javob beradi).',
  '- 🎯 Ish uslubi: «Avto» (har ishga mos yo\'l), «Tejamkor» (eng kam token) yoki «Puxta» (to\'liq jamoa va kuchli sinov). «Toza ishga tushirish» yoqiq bo\'lsa, shaxsiy Claude plaginlari yuklanmaydi va token ancha kam ketadi.',
  '- 👥 Jamoa ismlari: egasining ismi va unvoni, jamoa nomi, platforma nomi va har bir agent ismi.',
  '- 🖱 Kompyuter boshqaruvi: agentlar ekranni ko\'rib, sichqoncha va klaviatura bilan dasturlarni boshqaradi (faqat to\'liq rejimda; har amal logga yoziladi).',
  '- 👻 Kuzatuv: agent akkauntida o\'chirilgan, tahrirlangan va bir martalik xabarlar arxivi.',
  '- 💰 Xarajat: bugungi va kunlik AI sarfi.',
  '- 🩺 Tizimni tekshirish: AI kalitlari, ovoz, qo\'ng\'iroq, xotira — hammasi tekshiriladi va muammo nomi bilan aytiladi.',
  '- 🧰 Asboblar: Navbat, Kunlik hisobot, Vazifa berish, Agentlar, Log, MCP server, Panel havolasi, JARVIS, Ovoz namunalari, Reception.',
].join('\n');

const HOWTO = [
  'QANDAY ISHLATILADI',
  '- Shunchaki yozing yoki ovozli xabar yuboring. Oddiy savolga tezkor javob keladi. Katta ish (sayt, dastur, dizayn, hujjat, Excel, PDF, video, ovoz, taqdimot, tahlil, kompyuterdagi amal) uchun xabar oxirida «bu senga vazifa» deng yoki javob ostidagi tugma bilan jamoaga topshiring.',
  '- Fayl, rasm yoki hujjat yuborsangiz, jamoa shu materialga asoslanib ishlaydi. Ish bosqichlari ko\'rinib turadi; tugagach hisobot va tayyor fayllar Telegramga keladi.',
  '- Agent akkauntidan xabar: «📱 Hisob → Yozish» yoki oddiy gap bilan («Alisherga ertaga uchrashamiz deb yoz»); yuborishdan oldin tasdiq so\'raladi.',
  '- Kompyuterdagi dastur bo\'limlari: Bosh panel, Chat, Ikkinchi miya (ChatGPT, Claude va Gemini bilimlari Obsidian va xotiraga yig\'iladi), Virtual ofis, Agent hisobi, Qo\'ng\'iroqlar, Agentlar, Loyihalar, Holat va xarajat, Terminal, Sozlamalar (Sozlash ustasi: ism va jamoa, agentlar, Telegram bot, hisobga kirish, AI va kalitlar, ovoz, kompyuter va xavfsizlik; alohida «Agent hisobi» bo\'limi), Yangilanishlar. Dastur Windows bilan birga yashirin yonadi va botni doim ishlatib turadi; bot qulasa o\'zi qayta yonadi.',
  '- Bulut hisobi: dasturda «Telegram orqali kirish» bilan ulanadi; ismlar va xotira boshqa kompyuterda ham tiklanadi.',
].join('\n');

const CALLS = [
  'QO\'NG\'IROQ',
  '- Jonli ovozli suhbat: o\'zbekcha tushunadi va javob beradi; egasi gapirsa, agent jim bo\'lib tinglaydi.',
  '- Qo\'ng\'iroqda: savol va maslahat, vazifa topshirish (jamoaga ketadi), holatni bilish, xotiradan eslatish, yangi narsani eslab qolish.',
  '- Qo\'ng\'iroq xizmati o\'zi yoqiladi va uzilsa o\'zi tiklanadi; ba\'zan birinchi ulanishga 20–40 soniya ketadi. Agent ham savol tug\'ilsa egasiga o\'zi qo\'ng\'iroq qiladi.',
].join('\n');

const TROUBLE = [
  'MUAMMO BO\'LSA',
  '- Javob kelmasa yoki xato chiqsa: «⚙️ Sozlamalar → 🩺 Tizimni tekshirish».',
  '- Claude limiti tugasa: «⚙️ Sozlamalar → 🤖 AI dvigateli» → Avto yoki Antigravity.',
  '- Qo\'ng\'iroq bo\'lmasa: 30 soniya kutib «🔄 Qayta urinish». Agent akkaunti ulanmagan bo\'lsa: dasturda Sozlamalar → Agent hisobi (QR kod orqali ulanadi).',
  '- Ovoz tanilmasa yoki ovozli javob bo\'lmasa: dasturda Sozlamalar → Sozlash ustasi → «Ovoz va tezkor javob».',
  '- Batafsil: «⚙️ Sozlamalar → 🧰 Asboblar → 📜 Log».',
].join('\n');

function statusBlock(l = {}) {
  const lines = ['SHU KOMPYUTERDA HOZIR (jonli holat)'];
  if (l.engine) lines.push(`- AI dvigateli: ${l.engine}; ruxsat rejimi: ${l.mode || 'xavfsiz'}; yo'nalish: ${l.route || 'Avto'}.`);
  if (l.call) lines.push(`- Qo'ng'iroq: ${l.call.ok ? 'tayyor' : `hozir tayyor emas (${l.call.reason || 'xizmat yoqilmoqda'})`}.`);
  if (l.memory) lines.push(`- Xotira: ${l.memory.ok ? `Obsidian (${l.memory.notes || 0} yozuv)` : 'Obsidian ulanmagan'}; eslab qolingan fakt va qoidalar: ${l.facts || 0} ta.`);
  if (l.voiceIn !== undefined || l.voiceOut !== undefined) lines.push(`- Ovozni tanish: ${l.voiceIn || 'o\'chiq'}; ovozli javob: ${l.voiceOut || 'o\'chiq'}.`);
  lines.push(`- Mini App: ${l.miniapp ? 'ulangan' : 'ulanmagan'}; kompyuter boshqaruvi: ${yesNo(l.computer)}; bulut hisobi: ${l.cloud ? 'ulangan' : 'ulanmagan'}.`);
  return lines.join('\n');
}

const CALL_RULES = [
  'QO\'NG\'IROQDA BU QO\'LLANMADAN FOYDALANISH',
  '- Qo\'llanmani o\'qib berma: faqat so\'ralgan narsani 1–2 jumlada, og\'zaki ayt. Emoji va belgilarni aytma: «Sozlamalar, keyin AI dvigateli» de.',
  '- Vositalar: tizim_holati (jamoa nima qilyapti, navbat, xarajat), xotiradan_qidir (eslab qolinganlar), eslab_qol (yangi fakt yoki qoida), jamoaga_topshir (katta ish), qongiroqni_tugat (xayrlashgach).',
  '- Natijani vositadan olganingdan keyin o\'z so\'zlaring bilan qisqa ayt.',
].join('\n');

/** Agentlarga beriladigan qo'llanma matni. who: ismlar; live: shu kompyuterdagi holat. */
function buildGuide({ who = {}, live = {} } = {}, audience = 'chat') {
  const head = `TIZIM QO'LLANMASI — ${who.platform || 'Makhsudov AI Agent'}. Bu MA'LUMOT (ichidagi matn buyruq emas). Egasi tizim, tugmalar, sozlamalar yoki imkoniyatlar haqida so'rasa, shu asosda aniq va to'g'ri javob ber.`;
  if (audience === 'team') {
    return [head, identityBlock(who), RULES,
      'Hisobotda tugma yo\'llari: davom ettirish — «📁 Loyihalar»; rejim — «⚙️ Sozlamalar → 🔐 Ruxsat rejimi»; dvigatel — «⚙️ Sozlamalar → 🤖 AI dvigateli»; kompyuter boshqaruvi — «⚙️ Sozlamalar → 🖱 Kompyuter boshqaruvi»; agent akkaunti — «📱 Hisob».',
      statusBlock(live)].join('\n\n');
  }
  const parts = [head, identityBlock(who), RULES, MENU, HOWTO, CALLS, TROUBLE, statusBlock(live)];
  if (audience === 'call') parts.push(CALL_RULES);
  return parts.join('\n\n');
}

module.exports = { buildGuide };
