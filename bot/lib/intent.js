'use strict';
/**
 * YAGONA YO'NALTIRGICH: egasining xabari qaysi yordamchiga tegishli?
 *
 *   team    — faqat aniq trigger bilan: "bu senga vazifa", "jamoaga vazifa", "agent jamoasi uchun", "vazifa:" ...
 *             (matn yoki ovoz transkripsiyasi; boshida yoki oxirida). Trigger so'zlari matndan olib tashlanadi.
 *   account — agent Telegram hisobi: "hisob uchun", "xabar keldimi", "suhbatlarni ko'rsat", "Dilnozaga ... deb yoz"
 *   chat    — qolgan hammasi (standart, tezkor chatbot)
 *
 * Toza funksiyalar: tarmoq va holat yo'q, shuning uchun to'liq sinovdan o'tkaziladi (test/intent-test.js).
 */

/** Turli apostroflarni bittaga keltiradi: ʻ ʼ ’ ‘ ` ´ -> ' */
function norm(s) { return String(s || '').replace(/[ʻʼ’‘`´]/g, "'").replace(/ /g, ' '); }

// ---------- 1. Jamoa triggeri ----------
// Bitta trigger "bo'lagi". Bir nechtasi ketma-ket kelishi mumkin: "bu senga vazifa, AI agent jamoasi uchun".
const CLAUSE = [
  "(?:bu\\s+|mana\\s+)?(?:senga|sizga|sen\\s+uchun|siz\\s+uchun)\\s+(?:bir\\s+)?(?:vazifa|topshiriq)",
  "(?:bu\\s+)?(?:ai\\s+|sun'iy\\s+intellekt\\s+)?agent(?:lar)?\\s+jamoasi(?:ga|\\s+uchun)(?:\\s+(?:vazifa|topshiriq))?",
  "(?:bu\\s+)?jamoa(?:ga|\\s+uchun)\\s+(?:vazifa|topshiriq)",
  "jamoaga\\s+(?:topshir(?:ing|gin|ib\\s+ber(?:ing)?)?|yubor(?:ing|gin)?)",
  "(?:vazifa|topshiriq)\\s+jamoaga",
].join('|');
const SEP = "[\\s,.;:!—–-]";
const END_RE = new RegExp(`(?:^|${SEP}+)(?:${CLAUSE})(?:${SEP}*(?:va\\s+)?(?:${CLAUSE}))*[\\s.!,]*$`, 'i');
// boshida: trigger'dan keyin tinish belgisi bo'lishi shart ("Senga vazifa berdimmi?" savoli trigger emas)
const START_RE = new RegExp(`^\\s*(?:(?:${CLAUSE})(?:${SEP}*(?:${CLAUSE}))*\\s*[:,.!—–\\n-]|(?:#|/)?(?:vazifa|topshiriq)\\s*:)\\s*`, 'i');

/** { hit, text } — text: trigger so'zlarisiz qolgan vazifa matni. */
function teamTrigger(raw) {
  let t = norm(raw).trim();
  let hit = false;
  for (let i = 0; i < 3; i++) { // "Vazifa: ... bu senga vazifa" kabi ikki tomonda ham bo'lishi mumkin
    const s = t.match(START_RE);
    if (s) { t = t.slice(s[0].length).trim(); hit = true; continue; }
    const e = t.match(END_RE);
    if (e && e.index > 0) { t = t.slice(0, e.index).replace(/[\s,;:—–-]+$/, '').trim(); hit = true; continue; }
    if (e && e.index === 0) { t = ''; hit = true; }
    break;
  }
  return { hit, text: t };
}

// ---------- 2. Agent hisobi niyati ----------
const ME_RE = /^(men|menga|meni|mening|biz|bizga|sen|senga|siz|sizga|u|unga|ular|ularga|o'zim|o'zimga|kim|kimga|nima|hamma|hammaga)$/i;
// imlo xatolariga chidamli: "proil", "xisob", "akaunt", "account" ham hisob
const ACC_CTX = "(?:agent(?:ning)?\\s+)?(?:hisob|xisob|akkaunt|akaunt|accaunt|account|profil|proil|profel|telegram\\s+hisob)\\w*";

/** Ism oxiridagi qo'shimchalarni olib tashlaydi: "Dilnozaga" -> "Dilnoza", "@ali ga" -> "@ali". */
function stripCase(w) {
  return String(w || '').trim().replace(/['"«»]/g, '').replace(/\s*(?:ga|ka|qa|ning|dan|ni|niki|lar)$/i, '').trim();
}

/** Ma'lum kontaktlar ro'yxatidan (bot bildirishnomalaridan) ism topadi. */
function knownContact(word, contacts = []) {
  const w = stripCase(word).toLowerCase();
  if (!w || w.length < 2) return null;
  for (const c of contacts) {
    const name = String(c.name || '').toLowerCase();
    const user = String(c.username || '').toLowerCase().replace(/^@/, '');
    if (!name && !user) continue;
    if (w === user || w === `@${user}` || w === name || name.split(/\s+/).includes(w)) return c;
  }
  return null;
}

/**
 * Hisob niyati: { kind: 'check'|'dialogs'|'read'|'send'|'call'|'agent', target?, text?, explicit? } yoki null.
 * Yuborish faqat aniq hisob konteksti, @username/raqam yoki ma'lum kontakt bo'lsa aniqlanadi
 * (aks holda "saytga yangi bo'lim yoz" kabi ish buyruqlari ham "yuborish" bo'lib qolardi).
 */
function detectAccount(raw, { contacts = [] } = {}) {
  const src = norm(raw).trim();
  const t = src.toLowerCase();
  if (!t || t.startsWith('/') || t.length > 400) return null;

  // aniq belgi: "hisob uchun: ...", "... (akkaunt uchun)"
  const pre = src.match(new RegExp(`^\\s*${ACC_CTX}\\s+uchun\\s*[:,—–-]?\\s*([\\s\\S]*)$`, 'i'));
  if (pre) return { kind: 'agent', text: pre[1].trim(), explicit: true };
  const post = src.match(new RegExp(`^([\\s\\S]*?)[\\s,.;:—–-]+${ACC_CTX}\\s+uchun[\\s.!]*$`, 'i'));
  if (post) return { kind: 'agent', text: post[1].trim(), explicit: true };

  const short = t.length <= 160;
  // suhbatlar ro'yxati
  if (short && /\b(suhbat(lar)?(ni)?|chat(lar)?(ni)?|dialog(lar)?(ni)?)\b/.test(t) && /\b(ko'rsat|qara|ro'yxat|ber|ayt|och)\w*/.test(t)) return { kind: 'dialogs' };
  // qo'ng'iroq: egasiga
  if (short && /qo'ng'iroq\s+qil|qongiroq\s+qil|telefon\s+qil|menga\s+qo'ng'iroq|zvonit|позвони/.test(t)) {
    const who = t.match(/^(.+?)(?:ga|ka|qa)\s+(?:qo'ng'iroq|qongiroq|telefon)/);
    if (who && !ME_RE.test(stripCase(who[1]))) return { kind: 'call', target: stripCase(src.match(/^(.+?)(?:ga|ka|qa)\s+/i)[1]) };
    return { kind: 'call' };
  }
  // yangi xabarlar
  if (short && /xabar(lar)?\b.{0,12}(keldi|kel(ib|gan)?|bor\s*-?\s*mi|bormi|keldimi|yo'qmi)/.test(t)) return { kind: 'check' };
  if (short && (/\bkim\b.{0,14}\byoz(di|gan|ib)?\b/.test(t) || /^menga\s+(kim|nima)\b/.test(t))) return { kind: 'check' };

  // o'qish: "Dilnoza nima yozdi?", "@ali bilan suhbatni ko'rsat"
  const rd = src.match(/^(@?[\p{L}\p{N}_.\-✨🌕]+(?:\s+[\p{L}]+)?)\s+(?:nima\s+(?:deb\s+)?yoz(?:di|gan|ibdi)|bilan\s+(?:suhbat|yozishma)\w*\s+(?:ko'rsat|och|o'qi)\w*)/iu);
  if (rd && !ME_RE.test(stripCase(rd[1]))) {
    const target = stripCase(rd[1]);
    if (target.startsWith('@') || /^-?\d{5,}$/.test(target) || knownContact(target, contacts)) return { kind: 'read', target };
  }

  // yuborish: "Dilnozaga ertaga keling deb yoz", "@ali ga yoz: salom", "agent hisobidan ✨ ga xabar yubor"
  const ctx = new RegExp(`${ACC_CTX}(?:i|im)?\\s*(?:dan|orqali|nomidan)|\\bagent\\s*(?:dan|orqali|nomidan)\\b`, 'i').test(src);
  const verb = /\b(yoz|yubor|jo'nat|tashla)(ib|gin|ing|a\s?olasanmi|vor)?\w*\b/i;
  if (verb.test(t)) {
    let target = ''; let text = '';
    const m1 = src.match(/^(.+?)(?:ga|ka|qa)\s+(.+?)\s+deb\s+(?:xabar\s+)?(?:yoz|yubor|jo'nat|tashla)\w*[\s.!]*$/iu);
    const m2 = src.match(/^(.+?)(?:ga|ka|qa)\s+(?:xabar\s+)?(?:yoz|yubor|jo'nat|tashla)\w*\s*[:,—–-]\s*([\s\S]+)$/iu);
    const m3 = src.match(/(@[A-Za-z0-9_]{4,32}|-?\d{6,})\s*(?:ga|ka|qa)?\s+(?:xabar\s+)?(?:yoz|yubor|jo'nat)\w*\s*[:,—–-]?\s*([\s\S]*)$/iu);
    if (m1) { target = m1[1]; text = m1[2]; } else if (m2) { target = m2[1]; text = m2[2]; } else if (m3) { target = m3[1]; text = m3[2]; }
    target = stripCase(target.replace(new RegExp(`^.*?(?:${ACC_CTX}(?:i|im)?|\\bagent)\\s*(?:dan|orqali|nomidan)\\s*`, 'i'), ''));
    const lastWord = target.split(/\s+/).pop();
    const okTarget = target && !ME_RE.test(target) && !ME_RE.test(lastWord) && target.length <= 40;
    if (okTarget && (ctx || target.startsWith('@') || /^-?\d{6,}$/.test(target) || knownContact(target, contacts))) {
      return { kind: 'send', target, text: text.trim() };
    }
    if (ctx) return { kind: 'agent', text: src }; // hisob konteksti bor, lekin kimga/nima aniq emas: AI rejalaydi
  }
  if (short && new RegExp(`${ACC_CTX}\\b.*\\b(tekshir|qara|ko'r|xabar|kim)`).test(t)) return { kind: 'check' };
  if (ctx) return { kind: 'agent', text: src };
  return null;
}

// ---------- 3. Vazifaga o'xshashlik (chatbot tugmasi uchun) ----------
const TASK_RE = /(yarat|yasab|yasa\b|qilib\s+ber|tuzat|kodla|dastur|sayt\b|veb-?sayt|ilova|\bapk\b|taqdimot|prezentatsiya|dizayn|chizib\s+ber|ishlab\s+chiq|tayyorlab\s+ber|skript|bot\s+(?:yasa|qil)|deploy|build|create|implement|landing)/i;
function looksLikeTask(raw) { const t = norm(raw); return t.length >= 12 && TASK_RE.test(t); }

// ---------- 4. Yo'naltirish ----------
const STICKY = ['auto', 'team', 'account'];

/**
 * route(text, { sticky, contacts }) -> { mode: 'team'|'account'|'chat', text, intent?, reason }
 * Ustuvorlik: jamoa triggeri > hisob niyati > doimiy rejim > chatbot.
 */
function route(raw, { sticky = 'auto', contacts = [] } = {}) {
  const text = norm(raw).trim();
  const team = teamTrigger(text);
  if (team.hit) return { mode: 'team', text: team.text, reason: 'trigger' };
  const acc = detectAccount(text, { contacts });
  if (acc) return { mode: 'account', text: acc.text != null && acc.kind === 'agent' ? acc.text || text : text, intent: acc, reason: 'intent' };
  if (sticky === 'team') return { mode: 'team', text, reason: 'sticky' };
  if (sticky === 'account') return { mode: 'account', text, intent: { kind: 'agent', text }, reason: 'sticky' };
  return { mode: 'chat', text, reason: 'default' };
}

module.exports = { norm, teamTrigger, detectAccount, stripCase, knownContact, looksLikeTask, route, STICKY };
