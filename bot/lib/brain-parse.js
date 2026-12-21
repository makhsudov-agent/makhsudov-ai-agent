'use strict';
/**
 * AI xizmatlarining eksportlarini bitta umumiy ko'rinishga keltiradi (ChatGPT, Claude, Gemini, Claude Code).
 * Suhbat: { id, title, created, updated, messages: [{ role: 'user'|'ai', text, at }] }.
 * Eksport matni MA'LUMOT: ichidagi hech qanday ko'rsatma bajarilmaydi.
 */
const ms = (v) => { if (v == null || v === '') return 0; if (typeof v === 'number') return v < 1e11 ? Math.round(v * 1000) : Math.round(v); const t = Date.parse(v); return Number.isFinite(t) ? t : 0; };
const str = (v) => (typeof v === 'string' ? v : '');

// ---------- ChatGPT ----------
function chatgptText(c) {
  if (!c) return '';
  if (c.content_type === 'text' || c.content_type === 'multimodal_text') {
    return (c.parts || []).map((p) => (typeof p === 'string' ? p : p && typeof p.text === 'string' ? p.text : p && /image/.test(String(p.content_type)) ? '[rasm]' : '')).filter(Boolean).join('\n').trim();
  }
  if (c.content_type === 'code') return str(c.text) ? '```\n' + c.text + '\n```' : '';
  return '';
}
/** Suhbat + undagi shaxsiy ma'lumot (o'zi yozgan ko'rsatmalar va ChatGPT xotirasi). */
function chatgpt(c) {
  if (!c || typeof c !== 'object' || !c.mapping) return null;
  const chain = []; const seen = new Set();
  let id = c.current_node;
  if (!id || !c.mapping[id]) { let best = 0; for (const [k, n] of Object.entries(c.mapping)) { const t = ms(n && n.message && n.message.create_time); if (n && !(n.children || []).length && t >= best) { best = t; id = k; } } }
  while (id && c.mapping[id] && !seen.has(id)) { seen.add(id); chain.push(c.mapping[id]); id = c.mapping[id].parent; }
  const messages = []; const profile = []; let saved = '';
  for (const n of chain.reverse()) {
    const m = n.message; if (!m || !m.content) continue;
    const k = m.content.content_type;
    if (k === 'user_editable_context') { if (str(m.content.user_profile).trim()) profile.push(m.content.user_profile.trim()); if (str(m.content.user_instructions).trim()) profile.push(m.content.user_instructions.trim()); continue; }
    if (k === 'model_editable_context') { if (str(m.content.model_set_context).trim()) saved = m.content.model_set_context.trim(); continue; }
    const role = m.author && m.author.role;
    if (role !== 'user' && role !== 'assistant') continue;
    if (m.metadata && m.metadata.is_visually_hidden_from_conversation) continue;
    if (role === 'assistant' && m.recipient && m.recipient !== 'all') continue;
    const text = chatgptText(m.content);
    if (text) messages.push({ role: role === 'user' ? 'user' : 'ai', text, at: ms(m.create_time) });
  }
  return { id: String(c.conversation_id || c.id || ''), title: str(c.title), created: ms(c.create_time), updated: ms(c.update_time) || ms(c.create_time), messages, profile, saved };
}
/** ChatGPT xotirasi: «1. [2025-01-02]. User ...» qatorlari. */
function savedLines(t) {
  return String(t || '').split(/\r?\n+/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/^\[\d{4}-\d{2}-\d{2}\]\.?\s*/, '').trim()).filter((l) => l.length >= 8);
}

// ---------- Claude ----------
function claude(c) {
  if (!c || !Array.isArray(c.chat_messages)) return null;
  const messages = c.chat_messages.map((m) => {
    const blocks = Array.isArray(m.content) ? m.content.filter((b) => b && b.type === 'text' && str(b.text).trim()).map((b) => b.text.trim()).join('\n\n') : '';
    const files = [...(m.attachments || []), ...(m.files || [])].map((f) => f && f.file_name).filter(Boolean);
    const text = (blocks || str(m.text).trim()) + (files.length ? `\n[fayl: ${files.slice(0, 5).join(', ')}]` : '');
    return { role: m.sender === 'human' ? 'user' : 'ai', text: text.trim(), at: ms(m.created_at) };
  }).filter((m) => m.text);
  return { id: String(c.uuid || ''), title: str(c.name), created: ms(c.created_at), updated: ms(c.updated_at) || ms(c.created_at), messages, summary: str(c.summary).trim() };
}

// ---------- Gemini (Google Takeout) ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
function htmlText(h) {
  return String(h || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<li[^>]*>/gi, '\n- ').replace(/<h[1-6][^>]*>/gi, '\n**').replace(/<\/h[1-6]>/gi, '**\n').replace(/<(br|\/p|\/div|\/tr|\/ul|\/ol|\/pre)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => { if (e[0] === '#') { const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; } return ENT[e.toLowerCase()] ?? m; })
    .replace(/[ \t\u00a0\u202f]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
const PROMPT_WORD = /^(prompted|said|asked|вы спросили|запрос|savol|so['ʻʼ’]rov|you asked)[\s\u00a0:]+/i;
/** MyActivity.json yozuvi -> { at, prompt, answer }. */
function geminiItem(x) {
  if (!x || typeof x !== 'object') return null;
  const prompt = str(x.title).replace(PROMPT_WORD, '').trim();
  const answer = (x.safeHtmlItem || []).map((h) => htmlText(h && h.html)).filter(Boolean).join('\n\n');
  const at = ms(x.time);
  if (!prompt || !at || (!answer && !PROMPT_WORD.test(str(x.title)))) return null;   // «Used Gemini Apps» kabi bo'sh yozuvlar
  return { at, prompt, answer };
}
/** «Dec 21, 2026, 9:05:11 AM GMT+05:00» va shunga o'xshash sanalar. */
function looseDate(s) {
  const c = String(s).replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
  const t = Date.parse(c) || Date.parse(c.replace(/ (?:UZT|MSK|[A-Z]{3,5})$/, ''));
  if (Number.isFinite(t) && t) return t;
  const m = /(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(c) || null;
  if (m) return Date.UTC(+m[1], m[2] - 1, +m[3], 12);
  const d = /(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(c);
  return d ? Date.UTC(+d[3], d[2] - 1, +d[1], 12) : 0;
}
/** MyActivity.html: har bir kartadan so'rov, sana va javob. */
function geminiHtml(html) {
  const out = [];
  for (const card of String(html).split(/<div class="outer-cell/i).slice(1)) {
    const m = /<div class="content-cell[^"]*body-1"[^>]*>([\s\S]*?)<\/div>\s*<div class="content-cell/i.exec(card);
    if (!m) continue;
    const lines = htmlText(m[1]).split('\n').map((l) => l.trim());
    const at0 = lines.findIndex((l, i) => i > 0 && l.length < 60 && /\d{4}/.test(l) && /\d{1,2}:\d{2}/.test(l) && looseDate(l));
    if (at0 < 0) continue;
    const prompt = lines.slice(0, at0).join('\n').replace(PROMPT_WORD, '').trim();
    const answer = lines.slice(at0 + 1).join('\n').trim();
    if (prompt && (answer || PROMPT_WORD.test(lines[0]))) out.push({ at: looseDate(lines[at0]), prompt, answer });
  }
  return out;
}
/** Takeout'da suhbat raqami yo'q: 45 daqiqadan uzoq tanaffus yangi suhbat deb olinadi. */
function geminiGroup(items) {
  const xs = items.filter(Boolean).sort((a, b) => a.at - b.at); const out = [];
  let cur = null;
  for (const x of xs) {
    if (!cur || x.at - cur.updated > 45 * 60000 || cur.messages.length >= 60) { cur = { id: `g${x.at}`, title: x.prompt.split('\n')[0].slice(0, 80), created: x.at, updated: x.at, messages: [] }; out.push(cur); }
    cur.messages.push({ role: 'user', text: x.prompt, at: x.at });
    if (x.answer) cur.messages.push({ role: 'ai', text: x.answer, at: x.at });
    cur.updated = x.at;
  }
  return out;
}

// ---------- Claude Code (shu kompyuterdagi seanslar) ----------
const NOISE = /<(system-reminder|openbot_[a-z_]+|command-[a-z]+|local-command-[a-z]+|ide_[a-z_]+|task-notification|user-prompt-submit-hook)\b[^>]*>[\s\S]*?<\/\1>/gi;
const HARNESS = /^(Tool loaded\.|\[Request interrupted|This session is being continued|Continue from where|Caveat:|Base directory for this skill|PRESENTATION: )/;
/** Seansdan faqat odam yozgan matn va AI yakuniy javobi olinadi (vosita natijalari, kod va rasm emas). */
function codeLine(line, s) {
  if (!line || !/"type":"(user|assistant)"/.test(line)) return;
  let j; try { j = JSON.parse(line); } catch { return; }
  if (j.isSidechain || j.isMeta || j.isCompactSummary || j.isVisibleInTranscriptOnly) return;
  const c = j.message && j.message.content; const at = ms(j.timestamp);
  if (j.type === 'user' && !j.toolUseResult) {
    let t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b && b.type === 'text').map((b) => b.text).join('\n') : '';
    t = t.replace(NOISE, '').trim();
    if (t.length < 4 || HARNESS.test(t)) return;
    s.messages.push({ role: 'user', text: t, at });
  } else if (j.type === 'assistant' && Array.isArray(c)) {
    const t = c.filter((b) => b && b.type === 'text').map((b) => b.text).join('\n').trim();
    if (!t || !s.messages.length) return;
    const last = s.messages[s.messages.length - 1];
    if (last.role === 'ai') { last.text = t; last.at = at; } else s.messages.push({ role: 'ai', text: t, at });   // har navbatdan oxirgi javob
  }
  if (at) { s.created = s.created || at; s.updated = at; }
}

module.exports = { chatgpt, claude, geminiItem, geminiHtml, geminiGroup, savedLines, htmlText, looseDate, codeLine, ms };
