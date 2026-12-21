'use strict';
/**
 * Telegram doimiy klaviatura menyusi (reply keyboard).
 *
 * Buyruq yozish umuman shart emas: hamma bo'lim pastdagi tugmalarda, ichidagi har bir amal esa xabar ostidagi
 * (inline) tugmalarda. «/» menyusi bo'sh: eski /buyruqlar faqat yashirin taxallus sifatida ishlayveradi.
 * Tugma bosilganda Telegram uning matnini oddiy xabar qilib yuboradi; `labelToCommand()` shu matnni
 * mavjud buyruqqa aylantiradi (masalan «📋 Holat» -> /holat). Shuning uchun har bir tugma buyruq bilan
 * aynan bir xil ishlaydi va alohida mantiq talab qilmaydi.
 *
 * Mini App manzili (MINIAPP_URL, https) berilgan bo'lsa, «📊 Dashboard» tugmasi xabar yubormaydi,
 * balki panelni Telegram ichida to'liq ekranda ochadi.
 */

const DASHBOARD = '📊 Dashboard';

const MAIN = [
  [DASHBOARD, '📋 Holat'],
  ['🆕 Yangi suhbat', '⏹ To\'xtatish'],
  ['📁 Loyihalar', '🧠 Xotira'],
  ['📱 Hisob', '📞 Qo\'ng\'iroq'],
  ['⚙️ Sozlamalar', '❓ Yordam'],
];

const SETTINGS = [
  ['🔐 Ruxsat rejimi', '🧭 Yo\'nalish'],
  ['🤖 AI dvigateli', '🔊 Ovozli javob'],
  ['🎯 Ish uslubi', '🖱 Kompyuter boshqaruvi'],
  ['👥 Jamoa ismlari', '💰 Xarajat'],
  ['👻 Kuzatuv', '🩺 Tizimni tekshirish'],
  ['🔄 Yangilanishlar', '🧰 Asboblar'],
  ['⬅️ Asosiy menyu'],
];

/** Tugma matni -> [buyruq, argument]. */
const ACTIONS = {
  [DASHBOARD]: ['/dashboard', ''],
  '📋 Holat': ['/holat', ''],
  '🆕 Yangi suhbat': ['/yangi', ''],
  '⏹ To\'xtatish': ['/toxtat', ''],
  '📁 Loyihalar': ['/loyihalar', ''],
  '🧠 Xotira': ['/xotira', ''],
  '📱 Hisob': ['/hisob', 'menyu'],
  '📞 Qo\'ng\'iroq': ['/qongiroq', '?'], // '?' = avval tasdiq so'raladi (tasodifiy bosish telefonni jiringlatmasin)
  '⚙️ Sozlamalar': ['/sozlamalar', ''],
  '🔐 Ruxsat rejimi': ['/rejim', ''],
  '🧭 Yo\'nalish': ['/yonalish', ''],
  '🤖 AI dvigateli': ['/model', ''],
  '🔊 Ovozli javob': ['/ovoz', ''],
  '👥 Jamoa ismlari': ['/ismlar', ''],
  '🎯 Ish uslubi': ['/uslub', ''],
  '🖱 Kompyuter boshqaruvi': ['/kompyuter', ''],
  '👻 Kuzatuv': ['/kuzatuv', ''],
  '💰 Xarajat': ['/xarajat', ''],
  '🩺 Tizimni tekshirish': ['/tekshir', ''],
  '🔄 Yangilanishlar': ['/yangilanish', ''],
  '❓ Yordam': ['/help', ''],
  '🧰 Asboblar': ['/asboblar', ''],
  '⬅️ Asosiy menyu': ['/menu', ''],
};

/** Emoji variant belgilari (U+FE0F), ortiqcha bo'shliq va apostrof turlari farq qilmasin. */
function norm(s) {
  return String(s || '').replace(/️/g, '').replace(/[ʻʼ‘’`]/g, '\'').replace(/\s+/g, ' ').trim();
}

const BY_NORM = new Map(Object.entries(ACTIONS).map(([label, v]) => [norm(label), v]));

/** Klaviatura tugmasining matni bo'lsa { cmd, arg }, aks holda null. */
function labelToCommand(text) {
  const v = BY_NORM.get(norm(text));
  return v ? { cmd: v[0], arg: v[1] } : null;
}

const isHttps = (u) => /^https:\/\/[^\s/]+/i.test(String(u || ''));

/** Telegram ReplyKeyboardMarkup. webAppUrl (https) bo'lsa, Dashboard tugmasi Mini App'ni ochadi. */
function replyKeyboard(rows, { webAppUrl = '' } = {}) {
  return {
    keyboard: rows.map((row) => row.map((t) => (t === DASHBOARD && isHttps(webAppUrl) ? { text: t, web_app: { url: webAppUrl } } : { text: t }))),
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: 'Yozing yoki gapiring…',
  };
}

const mainKeyboard = (opts) => replyKeyboard(MAIN, opts);
const settingsKeyboard = (opts) => replyKeyboard(SETTINGS, opts);

/** «/» menyusi bo'sh: hamma amal tugmalarda (egasining talabi: buyruq yozmasdan boshqarish). */
const COMMANDS = [];

module.exports = { MAIN, SETTINGS, ACTIONS, COMMANDS, DASHBOARD, labelToCommand, replyKeyboard, mainKeyboard, settingsKeyboard, isHttps, norm };
