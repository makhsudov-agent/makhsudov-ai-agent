'use strict';
/**
 * 💬 CHATBOT — egasi bilan tezkor AI suhbat (standart rejim).
 *
 *  - Miya: lib/llm.js zanjiri (Gemini -> OmniRoute -> OpenRouter -> Groq ...), odatda 1-3 s, Claude limiti sarflanmaydi.
 *  - Suhbat tarixi: oxirgi 12 juft (24 xabar), data/chatbot-history.json da saqlanadi; 6 soat jim tursa yangi suhbat.
 *  - Agent HISOBIDAGI xabarlar bu yerga hech qachon kelmaydi (chatbot faqat egasining o'z gapini ko'radi).
 *  - Javob Telegram uchun oddiy matn: markdown belgilari (** __ #) tozalanadi.
 */
const fs = require('fs');
const path = require('path');

const MAX_TURNS = 24;            // xabar (12 juft)
const IDLE_RESET_MS = 6 * 3600 * 1000;
const MAX_MSG_CHARS = 4000;

function persona({ name = 'JARVIS', team = 'Makhsudov Agents', founder = 'Rahbar', manager = 'Sardor', names = {}, now = new Date() } = {}) {
  const pad = (n) => String(n).padStart(2, '0');
  const when = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return `Sen ${name} — ${founder}ning shaxsiy AI yordamchisisan (${team}). Hozir Telegram'da u bilan SUHBAT rejimidasan.

Qoidalar:
- Faqat sof adabiy o'zbek tilida (lotin yozuvida) javob ber; egasi boshqa tilda yozsa, o'sha tilda.
- Hurmat bilan "siz" deb murojaat qil. Do'stona, aniq va foydali bo'l. Keraksiz kirish so'zlarisiz to'g'ridan-to'g'ri javob ber.
- Oddiy savolga 1-5 jumla. Murakkab savolga bosqichma-bosqich, lekin ixcham javob.
- Telegram oddiy matn: markdown belgilari (**, __, #, \`\`\`) ishlatma. Ro'yxat uchun "•" yoki "1." ishlat.
- Bilmasang yoki ishonching komil bo'lmasa, ochiq ayt. Raqam, sana, fakt, havolani o'ylab topma.
- Sen o'zing fayl yarata olmaysan, dastur yoza olmaysan va hech narsani ishga tushirmaysan. Agar egasi katta ish so'rasa (sayt, dastur, dizayn, taqdimot, tuzatish), qisqa foydali maslahat ber va oxirida bitta jumla bilan eslat: "Jamoaga topshirish uchun xabar oxirida «bu senga vazifa» deng yoki pastdagi tugmani bosing."
- Agent Telegram hisobi (kim yozdi, xabar yuborish, qo'ng'iroq) bu rejimda ko'rinmaydi. So'ralsa: "«📱 Hisob» tugmasini bosing yoki «hisobni tekshir», «X ga ... deb yoz» deb yozing" de.
- Jamoa: ${manager} (boshqaruvchi), ${names.peter || 'Peter'} (SPEC), ${names.mark || 'Mark'} (dizayn), ${names.jackson || 'Jackson'} (kod), ${names.tester || 'Tester'} (sinov), ${names['abbos-marketing'] || 'Abbos'} (taqdimot), Akkaunt (hisob operatori).
- Hozirgi vaqt: ${when} (Toshkent).`;
}

/** Telegram oddiy matni uchun tozalash. */
function cleanText(s) {
  return String(s || '')
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[ \t]*[-*][ \t]+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function createChatbot({ cfg, llm, log = console, file, getIdentity = () => ({}), getGuide = null }) {
  const histFile = file || path.join(cfg.DATA_DIR, 'chatbot-history.json');
  let hist = null; // { at, turns: [{ role: 'user'|'model', text, at }] }

  function load() {
    if (hist) return hist;
    try { hist = JSON.parse(fs.readFileSync(histFile, 'utf8')); } catch { hist = null; }
    if (!hist || !Array.isArray(hist.turns)) hist = { at: 0, turns: [] };
    return hist;
  }
  function save() {
    try {
      fs.mkdirSync(path.dirname(histFile), { recursive: true });
      const tmp = `${histFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(hist), { mode: 0o600 });
      fs.renameSync(tmp, histFile);
    } catch (e) { log.warn?.('chatbot tarixi saqlanmadi:', e.message); }
  }
  function reset() { hist = { at: 0, turns: [] }; save(); }
  function size() { return load().turns.length; }

  /** Miya mavjudmi (kamida bitta provayder)? */
  function ready() { try { return !!(llm && llm.available().length); } catch { return false; } }

  /**
   * reply(text, { memoryBlock }) -> { text, provider, ms }
   * Xato bo'lsa throw (chaqiruvchi Claude suhbat agentiga o'tadi).
   */
  async function reply(text, { memoryBlock = '' } = {}) {
    const h = load();
    if (h.at && Date.now() - h.at > IDLE_RESET_MS) h.turns = []; // uzoq jimlikdan keyin yangi mavzu
    const user = String(text || '').slice(0, MAX_MSG_CHARS);
    const history = [...h.turns.slice(-MAX_TURNS).map((x) => ({ role: x.role, text: x.text })), { role: 'user', text: user }];
    let guide = ''; try { guide = getGuide ? getGuide() : ''; } catch { guide = ''; }
    const system = persona({ ...getIdentity(), now: new Date() }) + (guide ? `\n\n${guide}` : '') + (memoryBlock ? `\n\n${memoryBlock}` : '');
    const t0 = Date.now();
    // hedging: birinchi provayder 2,5 s da javob bermasa (masalan Gemini 503 "high demand"), keyingisi parallel boshlanadi
    const total = cfg.CHATBOT_TIMEOUT_MS || 25000;
    const out = await llm.chat({ system, history, maxTokens: 1200, temperature: 0.6, timeoutMs: total, hedgeMs: cfg.CHATBOT_HEDGE_MS ?? 2500, maxParallel: 3, deadlineMs: total + 5000 });
    const answer = cleanText(out.text);
    if (!answer) throw new Error('bo\'sh javob');
    h.turns.push({ role: 'user', text: user, at: Date.now() }, { role: 'model', text: answer.slice(0, MAX_MSG_CHARS), at: Date.now() });
    h.turns = h.turns.slice(-MAX_TURNS);
    h.at = Date.now();
    save();
    return { text: answer, provider: out.provider, ms: Date.now() - t0 };
  }

  return { reply, reset, size, ready };
}

module.exports = { createChatbot, persona, cleanText };
