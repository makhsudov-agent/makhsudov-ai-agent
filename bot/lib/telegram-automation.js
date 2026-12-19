'use strict';
/**
 * Agent Telegram akkauntining avtonom ishlashi.
 * Kiruvchi xabarni avval egasiga hisobat qilib beradi, keyin sozlamaga qarab:
 *   off     = faqat hisobot;
 *   confirm = AI javobni egasiga tasdiq uchun yuboradi;
 *   auto    = privat chatda avtomatik javob yuboradi (rate-limit bilan).
 * Qo'ng'iroq ruxsatlari: owner har doim, boshqalar faqat auto_call + known/all.
 */
const fs = require('fs');
const path = require('path');
const defaultSecurity = require('./security');

function bool(v, d = false) {
  if (v === undefined || v === null || v === '') return d;
  return !/^(0|false|off|no|yoq)$/i.test(String(v).trim());
}

function createTelegramAutomation({
  cfg, log = console, call, llm, tts, security = defaultSecurity,
  getSettings = () => ({}), getKnownContacts = () => [],
  onReport = async () => {}, onConfirm = async () => {}, onNotice = async () => {}, onSent = async () => {},
  now = () => Date.now(),
}) {
  const seen = new Set();
  const lastAt = new Map();
  let window = { at: 0, n: 0 };
  const allowedFile = path.join(cfg.DATA_DIR, 'telegram-automation.json');

  function settings() {
    const s = getSettings() || {};
    const autoReply = String(s.auto_reply || 'confirm').toLowerCase();
    return {
      autoReply: ['off', 'confirm', 'auto'].includes(autoReply) ? autoReply : 'confirm',
      autoCall: bool(s.auto_call, false),
      callMode: String(s.call_mode || 'known').toLowerCase() === 'all' ? 'all' : 'known',
      aiContext: bool(s.ai_context, false),
      voiceReply: bool(s.voice_reply, false),
      groups: bool(s.groups, false),
      maxPerMinute: Math.max(1, Math.min(20, Number(s.max_replies_minute) || 5)),
      cooldownMs: Math.max(0, Math.min(300000, Number(s.reply_cooldown_ms) || 30000)),
    };
  }

  function knownUsers() {
    return getKnownContacts().filter((d) => d && d.is_user !== false && !d.is_group && !d.is_channel && Number.isFinite(Number(d.id)));
  }

  function syncKnownContacts() {
    const allowedCallers = [...new Set(knownUsers().map((d) => Number(d.id)))];
    try {
      fs.mkdirSync(cfg.DATA_DIR, { recursive: true });
      const tmp = `${allowedFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ allowedCallers, updatedAt: now() }, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, allowedFile);
    } catch (e) { log.warn?.('telegram-automation: allowedCallers saqlanmadi:', e.message); }
    return allowedCallers;
  }

  function allowedCaller(id, s = settings()) {
    const uid = Number(id);
    if (!Number.isFinite(uid)) return false;
    if (uid === Number(cfg.OWNER_ID)) return true;
    if (!s.autoCall) return false;
    if (s.callMode === 'all') return true;
    return knownUsers().some((d) => Number(d.id) === uid);
  }

  function rateOk(peer, s) {
    const t = now();
    if (t - window.at > 60000) window = { at: t, n: 0 };
    if (window.n >= s.maxPerMinute) return false;
    if (lastAt.has(peer) && t - lastAt.get(peer) < s.cooldownMs) return false;
    window.n++;
    lastAt.set(peer, t);
    return true;
  }

  async function generateReply(msg, s) {
    if (!llm || (typeof llm.available === 'function' && !llm.available().length)) throw new Error('AI miya sozlanmagan');
    const clean = security.maskSecrets(String(msg.text || '')).slice(0, 3000);
    let context = '';
    if (s.aiContext && call && typeof call.readChat === 'function') {
      const rows = await call.readChat({ peer: Number(msg.chatId || msg.fromId), limit: 8 }).catch(() => []);
      context = rows.map((x) => `${x.out ? 'agent' : 'foydalanuvchi'}: ${security.maskSecrets(String(x.text || '')).slice(0, 700)}`).join('\n');
    }
    const system = [
      'You are the professional Telegram agent of the account owner.',
      'Reply ONLY with the message to send to the incoming person, in the same language as their message.',
      'Be polite, natural and concise. Do not invent facts, dates, promises or instructions.',
      'Do not output JSON, commentary or anything except the reply text. Maximum 1000 characters.',
    ].join(' ');
    const user = ['Incoming message:', clean, context ? `\nRecent chat context:\n${context}` : ''].filter(Boolean).join('\n');
    const out = await llm.chat({ system, history: [{ role: 'user', text: user }], maxTokens: 400, temperature: 0.35, timeoutMs: 20000 });
    const text = String(out?.text || '').trim();
    if (!text) throw new Error('AI javob qaytarmadi');
    return text.slice(0, 1000);
  }

  async function sendAuto(text, msg, s) {
    const peer = Number(msg.chatId || msg.fromId);
    let file = ''; let kind = '';
    try {
      if (s.voiceReply && tts && typeof tts.status === 'function' && tts.status().ok) {
        try {
          const v = await tts.synthesize(text, { format: 'ogg' });
          if (v && v.path) {
            // sidecar /send faqat DATA_DIR/tmp/relay ichidagi fayllarga ruxsat beradi.
            const relayDir = path.join(cfg.DATA_DIR, 'tmp', 'relay');
            fs.mkdirSync(relayDir, { recursive: true });
            const target = path.join(relayDir, `auto-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${path.extname(v.path) || '.ogg'}`);
            fs.renameSync(v.path, target);
            file = target;
            kind = 'voice';
          }
        } catch (e) { log.warn?.('avto-ovoz xatosi, matn bilan yuboriladi:', e.message); }
      }
      const r = await call.sendAs({ peer, text: file ? '' : text, file, kind, replyTo: Number(msg.msgId) || 0 });
      await onSent({ peer, id: r.id, who: msg.who, text, msgId: Number(msg.msgId) || 0, voice: !!file });
      log.info?.(`telegram automation: ${msg.who || peer} ga avtomatik javob (${file ? 'ovoz' : 'matn'})`);
      return r;
    } finally { if (file) fs.rmSync(file, { force: true }); }
  }

  async function handle(msg) {
    if (!msg) return;
    try { await onReport(msg); } catch (e) { log.warn?.('telegram automation: hisobot xatosi:', e.message); }
    if (msg.event !== 'message' || !String(msg.text || '').trim()) return;
    if (Number(msg.fromId) === Number(cfg.OWNER_ID)) return;
    const s = settings();
    if (s.autoReply === 'off') return;
    if (msg.private === false && !s.groups) return;
    const peer = Number(msg.chatId || msg.fromId);
    if (!Number.isFinite(peer) || peer <= 0) return;
    const key = `${peer}:${Number(msg.msgId) || 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (seen.size > 5000) seen.clear();
    if (!rateOk(peer, s)) return;
    let text;
    try { text = await generateReply(msg, s); }
    catch (e) {
      log.warn?.('telegram automation: javob tayyorlanmadi:', e.message);
      await onNotice(`⚠️ Agent akkauntidagi xabarga avtomatik javob tayyorlanmadi: ${security.maskSecrets(e.message).slice(0, 180)}`);
      return;
    }
    if (s.autoReply === 'confirm') {
      await onConfirm({ peer, name: msg.who || String(peer), text, source: 'agent-inbox', msgId: Number(msg.msgId) || 0 });
      return;
    }
    try { await sendAuto(text, msg, s); }
    catch (e) {
      log.warn?.('telegram automation: avtomatik javob yuborilmadi:', e.message);
      await onNotice(`⚠️ Agent akkauntidan avtomatik javob yuborilmadi: ${security.maskSecrets(e.message).slice(0, 180)}`);
    }
  }

  return { handle, settings, syncKnownContacts, allowedCaller, generateReply };
}

module.exports = { createTelegramAutomation };
