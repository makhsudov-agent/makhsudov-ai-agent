'use strict';
/**
 * Xabar oddiy savolmi yoki jamoaga topshiriladigan ishmi? Savol bo'lsa arzon "suhbat" agenti javob beradi
 * (jamoa + katta kontekst bitta savolga $5 gacha tushgan edi). Shubha bo'lsa ISH deb hisoblanadi (xavfsiz tomon).
 */
const ACTION_RE = /(yarat|qil\b|qilib|tuzat|yoz\b|yozib|ishlab chiq|qo'sh|qo‘sh|o'chir|ko'chir|yangila|jo'nat|tashla|yubor|sozla|o'rnat|tayyorla|\bchiz|dizayn|kodla|dastur\b|sayt\b|\bilova|\bapk\b|taqdimot|prezentatsiya|ishga tushir|tekshirib|sinab ko'r|deploy|build|create|fix|write|implement|install|\bapp\b|\bbot\b)/i;
const QUESTION_RE = /(\?\s*$|^(nima|nimaga|nega|qayer|qaerda|qachon|kim|kimga|qanday|qanaqa|necha|qancha|qaysi|bormi|mumkinmi|nimani)\b)/i;

function isQuestion(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 180 || t.includes('\n')) return false;
  if (t.startsWith('/')) return false;
  if (!QUESTION_RE.test(t)) return false;
  return !ACTION_RE.test(t);
}

module.exports = { isQuestion };
