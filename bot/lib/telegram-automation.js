/**
 * Agent Telegram akkauntining avtonom ishlashi.
 * Kiruvchi xabarni avval egasiga hisobot qilib beradi, keyin sozlamaga qarab:
 *   off     = faqat hisobot;
 *   confirm = AI javobni egasiga tasdiq uchun yuboradi;
 *   auto    = fixed rule matnini avtomatik yuboradi; AI-generated reply har doim alohida draft approval’ga muhtoj.
 * Qo'ng'iroq ruxsatlari: owner har doim, boshqalar faqat auto_call + known/all.
 * Dedup, rate-limit va uzilishda qolmagan outbox lokal diskda saqlanadi.
 */
const fs = require('fs');
const path = require('path');
const defaultSecurity = require('./security');
const store = require('./store');

function bool(v, d = false) {
  if (v === undefined || v === null || v === '') return d;
  return !/^(0|false|off|no|yoq)$/i.test(String(v).trim());
}

function transientError(e) {
  const status = Number(e?.status) || 0;
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  const kind = String(e?.kind || '').toLowerCase();
  if (['offline', 'server', 'flood', 'timeout'].includes(kind)) return true;
  const text = [e?.message || e || '', e?.code || '', kind].join(' ');
  return /floodwait|retry_after|429|timeout|timed ?out|econn|etimedout|enetunreach|ehostunreach|enotfound|getaddrinfo|fetch failed|network|offline|disconnected|reconnect|connection|http 500|http 502|http 503|http 504|socket|und_err/i.test(text);
}

function retryDelay(e, attempt) {
  const m = String(e?.message || e || '').match(/(?:floodwait|retry_after|seconds?)[^\d]{0,24}(\d+)/i);
  const seconds = m ? Number(m[1]) : attempt + 1;
  return Math.max(250, Math.min(30000, seconds * 1000));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createTelegramAutomation({
  cfg, log = console, call, llm, tts, security = defaultSecurity,
  getSettings = () => ({}), getKnownContacts = () => [],
  onReport = async () => {}, onConfirm = async () => {}, onNotice = async () => {}, onSent = async () => {}, onEvent = async () => {},
  now = () => Date.now(), sleepFn = sleep, accountId = 'primary', allowGlobalAuto = null,
}) {
  accountId = String(accountId || 'primary');
  const globalAutoAllowed = allowGlobalAuto === null ? accountId === 'primary' : allowGlobalAuto === true;
  const allowedFile = path.join(cfg.DATA_DIR, 'telegram-automation.json');
  const stateFile = path.join(cfg.DATA_DIR, 'telegram-automation-state.json');
  const saved = store.readJson(stateFile, {});
  const seen = new Set(Array.isArray(saved.seen) ? saved.seen.map(String) : []);
  let seenOrder = Array.isArray(saved.seenOrder) ? saved.seenOrder.map(String).filter((k) => seen.has(k)) : [...seen];
  for (const key of seen) if (!seenOrder.includes(key)) seenOrder.push(key);
  const lastAt = new Map(Object.entries(saved.lastAt && typeof saved.lastAt === 'object' ? saved.lastAt : {})
    .map(([k, v]) => [Number(k), Number(v) || 0])
    .filter(([k]) => Number.isFinite(k)));
  let window = saved.window && Number.isFinite(Number(saved.window.at))
    ? { at: Number(saved.window.at), n: Math.max(0, Number(saved.window.n) || 0) }
    : { at: 0, n: 0 };
  let outbox = Array.isArray(saved.outbox) ? saved.outbox.filter((x) => x && Number.isFinite(Number(x.peer)) && String(x.text || '').trim()).slice(-100) : [];
  const processing = new Set();
  const sending = new Set();
  let flushing = null;
  let timer = null;

  function saveState() {
    try {
      store.writeJsonAtomic(stateFile, {
        version: 1,
        seen: [...seen],
        seenOrder: seenOrder.slice(-5000),
        lastAt: Object.fromEntries(lastAt),
        window,
        outbox: outbox.slice(-100),
      });
      try { fs.chmodSync(stateFile, 0o600); } catch { /* Windows'da qo'llab-quvvatlanmasligi mumkin */ }
    } catch (e) { log.warn?.('telegram automation holati saqlanmadi:', e.message); }
  }

  function emit(event) {
    try { return Promise.resolve(onEvent({ ...event, accountId })).catch((e) => log.warn?.('activity event xatosi:', e.message)); }
    catch (e) { log.warn?.('activity event xatosi:', e.message); return Promise.resolve(); }
  }

  function cleanRules(value) {
    if (!Array.isArray(value)) return [];
    return value.slice(0, 100).map((rule, index) => ({
      id: String(rule?.id || `rule-${index + 1}`).slice(0, 80),
      peer: String(rule?.peer || '').trim().slice(0, 80),
      keywords: Array.isArray(rule?.keywords)
        ? rule.keywords.map((word) => String(word || '').trim()).filter(Boolean).slice(0, 20).map((word) => word.slice(0, 100))
        : [],
      text: String(rule?.text || '').slice(0, 1000),
      mode: ['off', 'confirm', 'auto'].includes(String(rule?.mode || '').toLowerCase()) ? String(rule.mode).toLowerCase() : 'confirm',
      enabled: rule?.enabled !== false,
    })).filter((rule) => (!rule.peer || /^\d{5,15}$/.test(rule.peer)) && (rule.peer || rule.keywords.length));
  }

  function cleanBlocked(value) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map((id) => String(id || '').trim()).filter((id) => /^\d{5,15}$/.test(id)))].slice(0, 500);
  }

  function settings() {
    const s = getSettings(accountId) || {};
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
      rules: cleanRules(s.auto_reply_rules),
      blocked: cleanBlocked(s.auto_reply_blocked),
    };
  }

  function matchingRule(peer, text, s = settings()) {
    const uid = String(peer);
    const body = String(text || '').toLowerCase();
    const rules = Array.isArray(s.rules) ? s.rules : cleanRules(s.auto_reply_rules);
    return rules.find((rule) => {
      if (!rule.enabled) return false;
      if (rule.peer && rule.peer !== uid) return false;
      if (!rule.keywords.length) return !!rule.peer;
      return rule.keywords.some((word) => body.includes(word.toLowerCase()));
    }) || null;
  }

  function isBlocked(peer, s = settings()) {
    const blocked = Array.isArray(s.blocked) ? s.blocked : cleanBlocked(s.auto_reply_blocked);
    return blocked.includes(String(peer));
  }

  function knownUsers() {
    return getKnownContacts(accountId).filter((d) => d && d.is_user !== false && !d.is_group && !d.is_channel && Number.isFinite(Number(d.id)));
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

  function markSeen(key) {
    if (seen.has(key)) return false;
    seen.add(key);
    seenOrder.push(key);
    while (seenOrder.length > 5000) seen.delete(seenOrder.shift());
    saveState();
    return true;
  }

  function rateOk(peer, s) {
    const t = now();
    if (t - window.at > 60000) window = { at: t, n: 0 };
    if (window.n >= s.maxPerMinute) return false;
    if (lastAt.has(peer) && t - lastAt.get(peer) < s.cooldownMs) return false;
    window.n++;
    lastAt.set(peer, t);
    for (const [key, at] of lastAt) if (t - at > 3600000) lastAt.delete(key);
    saveState();
    return true;
  }

  function protectedMessage(msg) {
    return msg?.protected === true || msg?.noforwards === true || msg?.view_once === true
      || Number(msg?.ttl_period || msg?.ttl || 0) > 0;
  }

  function secretText(value) {
    const text = String(value || '');
    if (typeof security.containsSecrets === 'function') return security.containsSecrets(text);
    return security.maskSecrets(text) !== text;
  }

  async function generateReply(msg, s, { allowExternal = false } = {}) {
    // Explicit owner consent bo'lmasa, context o'qilishi ham LLM chaqiruvi ham bo'lmaydi.
    if (!allowExternal) {
      const error = new Error('AI generation uchun egasining explicit roziligi kerak');
      error.kind = 'ai_consent_required';
      throw error;
    }
    if (protectedMessage(msg) || secretText(msg.text)) {
      const error = new Error('Protected yoki maxfiy xabar AI xizmatiga yuborilmaydi');
      error.kind = 'protected_content';
      throw error;
    }
    if (!llm || (typeof llm.available === 'function' && !llm.available().length)) throw new Error('AI miya sozlanmagan');
    const clean = security.maskSecrets(String(msg.text || '')).slice(0, 3000);
    let context = '';
    if (s.aiContext && call && typeof call.readChat === 'function') {
      const rows = await call.readChat({ peer: Number(msg.chatId || msg.fromId), limit: 8, accountId }).catch(() => []);
      if (rows.some((x) => protectedMessage(x) || secretText(x.text))) {
        const error = new Error('Protected yoki maxfiy chat konteksti AI xizmatiga yuborilmaydi');
        error.kind = 'protected_content';
        throw error;
      }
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

  function enqueueOutbox(item) {
    const existing = outbox.find((x) => x.key === item.key);
    if (existing) {
      // Eski outbox yozuvi matn bilan qolmasin: retry'da asl audio fayli ham saqlanadi.
      if (item.file) { existing.file = item.file; existing.kind = item.kind || ''; }
      saveState();
      return;
    }
    outbox.push(item);
    if (outbox.length > 100) outbox = outbox.slice(-100);
    saveState();
  }

  function existingRelayFile(file) {
    if (!file) return '';
    try {
      const base = path.resolve(cfg.RELAY_DIR || path.join(cfg.DATA_DIR, 'tmp', 'relay'));
      const target = path.resolve(file);
      const rel = path.relative(base, target);
      if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return '';
      return fs.statSync(target).isFile() ? target : '';
    } catch { return ''; }
  }

  async function sendWithRetry(payload, key) {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return await call.sendAs(payload); }
      catch (e) {
        lastError = e;
        if (!transientError(e) || attempt === 2) throw e;
        await sleepFn(retryDelay(e, attempt));
      }
    }
    throw lastError;
  }

  async function sendAuto(text, msg, s, key) {
    const peer = Number(msg.chatId || msg.fromId);
    let file = ''; let kind = ''; let queuedFile = '';
    try {
      if (s.voiceReply && tts && typeof tts.status === 'function' && tts.status().ok) {
        try {
          const v = await tts.synthesize(text, { format: 'ogg' });
          if (v && v.path) {
            const relayDir = cfg.RELAY_DIR || path.join(cfg.DATA_DIR, 'tmp', 'relay');
            fs.mkdirSync(relayDir, { recursive: true });
            const target = path.join(relayDir, `auto-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${path.extname(v.path) || '.ogg'}`);
            fs.renameSync(v.path, target);
            file = target;
            kind = 'voice';
          }
        } catch (e) { log.warn?.('avto-ovoz xatosi, matn bilan yuboriladi:', e.message); }
      }
      const result = await sendWithRetry({ peer, text: file ? '' : text, file, kind, replyTo: Number(msg.msgId) || 0, accountId }, key);
      const previous = outbox.find((x) => x.key === key);
      outbox = outbox.filter((x) => x.key !== key);
      const previousFile = existingRelayFile(previous?.file);
      if (previousFile && previousFile !== file) fs.rmSync(previousFile, { force: true });
      saveState();
      await onSent({ peer, id: result.id, who: msg.who, text, msgId: Number(msg.msgId) || 0, voice: !!file, accountId });
      log.info?.(`telegram automation: ${msg.who || peer} ga avtomatik javob (${file ? 'ovoz' : 'matn'})`);
      return result;
    } catch (e) {
      if (transientError(e)) {
        const keepFile = file && fs.existsSync(file) ? file : '';
        enqueueOutbox({ key, peer, text: String(text).slice(0, 3500), msgId: Number(msg.msgId) || 0, at: now(), ...(keepFile ? { file: keepFile, kind } : {}) });
        queuedFile = keepFile;
      }
      await emit({ type: 'telegram', action: 'send_failed', status: 'error', title: 'Telegram javobi yuborilmadi', detail: security.maskSecrets(e.message).slice(0, 240), peer: String(peer), direction: 'out' });
      throw e;
    } finally { if (file && queuedFile !== file) fs.rmSync(file, { force: true }); }
  }

  async function flushOutbox() {
    if (flushing) return flushing;
    flushing = (async () => {
      for (const item of [...outbox]) {
        if (sending.has(item.key)) continue;
        sending.add(item.key);
        try {
          const relayFile = existingRelayFile(item.file);
          const result = await call.sendAs({
            peer: Number(item.peer),
            text: relayFile ? '' : String(item.text).slice(0, 3500),
            file: relayFile,
            kind: relayFile ? (item.kind || '') : '',
            replyTo: Number(item.msgId) || 0,
            accountId,
          });
          if (relayFile) fs.rmSync(relayFile, { force: true });
          outbox = outbox.filter((x) => x.key !== item.key);
          saveState();
          await onSent({ peer: Number(item.peer), id: result.id, who: String(item.peer), text: item.text, msgId: Number(item.msgId) || 0, voice: !!relayFile, recovered: true, accountId });
        } catch (e) {
          log.warn?.('outbox qayta yuborilmadi:', e.message);
          break;
        } finally { sending.delete(item.key); }
      }
    })().finally(() => { flushing = null; });
    return flushing;
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => { flushOutbox().catch((e) => log.warn?.('outbox xatosi:', e.message)); }, 30000);
    timer.unref?.();
    flushOutbox().catch((e) => log.warn?.('outbox tiklandi:', e.message));
  }

  function stop() { if (timer) clearInterval(timer); timer = null; }

  async function handle(msg) {
    if (!msg) return;
    msg = { ...msg, accountId };
    try { await onReport(msg); } catch (e) { log.warn?.('telegram automation: hisobot xatosi:', e.message); }
    try {
      if (msg.event !== 'message') return;
      if (msg.backfill) return; // tiklangan eski xabar faqat hisobot, avtomatik javob emas
      const peer = Number(msg.chatId || msg.fromId);
      await emit({ type: 'telegram', action: 'message_received', status: 'info', title: 'Telegram xabari olindi', detail: String(msg.text || msg.kind || 'media').slice(0, 240), peer: String(peer || msg.fromId || ''), direction: 'in' });
      if (!String(msg.text || '').trim()) return;
      if (Number(msg.fromId) === Number(cfg.OWNER_ID)) return;
      const s = settings();
      if (s.autoReply === 'off') return;
      if (msg.private === false && !s.groups) return;
      if (!Number.isFinite(peer) || peer <= 0) return;
      const key = String(msg.eventId || `${peer}:${Number(msg.msgId) || 0}`);
      if (seen.has(key) || processing.has(key)) return;
      processing.add(key);
      try {
        if (isBlocked(peer, s)) {
          markSeen(key);
          await emit({ type: 'telegram', action: 'auto_reply_blocked', status: 'info', title: 'Avtomatik javob blocklist’da', detail: 'Bu kontakt uchun avtomatik javob o‘chirilgan.', peer: String(peer), direction: 'out' });
          return;
        }
        const rule = matchingRule(peer, msg.text, s);
        if (rule?.mode === 'off') {
          markSeen(key);
          await emit({ type: 'telegram', action: 'auto_reply_rule_off', status: 'info', title: 'Rule bo‘yicha avtomatik javob o‘chirilgan', detail: rule.id, peer: String(peer), direction: 'out' });
          return;
        }
        if (!rateOk(peer, s)) {
          await emit({ type: 'telegram', action: 'rate_limited', status: 'warning', title: 'Avtomatik javob limitsi', detail: 'Rate-limit sabab avtomatik javob keyinga qoldirildi.', peer: String(peer), direction: 'out' });
          return;
        }
        markSeen(key);
        const fixedText = String(rule?.text || '').trim();
        // Global auto rejimida ham rule confirm/off bo‘lsa, tasdig‘i saqlanadi.
        // Global confirm/off rejimida rule auto tasdig‘isiz yuborishga ruxsat bermaydi.
        const mode = s.autoReply === 'auto' && (rule ? rule.mode === 'auto' : globalAutoAllowed) ? 'auto' : 'confirm';
        if (!fixedText) {
          // AI-generated text is never auto-sent in any mode; external generation requires explicit consent.
          if (protectedMessage(msg) || secretText(msg.text)) {
            await emit({ type: 'telegram', action: 'reply_failed', status: 'error', title: 'AI generation rad etildi', detail: 'Protected yoki maxfiy xabar tashqi AI xizmatiga yuborilmaydi.', peer: String(peer), direction: 'out' });
            await onNotice('⚠️ Protected yoki maxfiy xabar uchun AI qoralama tayyorlanmadi. O‘zingiz matn yozmog‘ingiz mumkin.');
            return;
          }
          await onConfirm({
            peer, name: msg.who || String(peer), text: '', aiRequired: true,
            generate: () => generateReply(msg, s, { allowExternal: true }),
            source: 'agent-inbox', msgId: Number(msg.msgId) || 0, ruleId: rule?.id || '', accountId,
          });
          await emit({ type: 'telegram', action: 'confirmation_required', status: 'pending', title: 'AI qoralama uchun ruxsat kutilyapti', detail: 'Faqat egasi “AI qoralama” tugmasini bosganda tashqi AI chaqiruvi bajariladi. Natija avtomatik yuborilmaydi.', peer: String(peer), direction: 'out' });
          return;
        }
        const text = fixedText;
        if (mode === 'confirm') {
          await onConfirm({ peer, name: msg.who || String(peer), text, source: 'agent-inbox', msgId: Number(msg.msgId) || 0, ruleId: rule?.id || '', accountId });
          await emit({ type: 'telegram', action: 'confirmation_required', status: 'pending', title: "Egasi tasdig'i kutilyapti", detail: text.slice(0, 240), peer: String(peer), direction: 'out' });
          return;
        }
        await sendAuto(text, msg, s, key);
      } finally { processing.delete(key); }
    } catch (e) {
      log.warn?.('telegram automation: kutilmagan xato:', e.message);
      try { await onNotice(`⚠️ Telegram avtomatizatsiyasida xato: ${security.maskSecrets(e.message).slice(0, 180)}`); } catch { /* bildirishnoma muhim emas */ }
    }
  }

  return { handle, settings, matchingRule, isBlocked, syncKnownContacts, allowedCaller, generateReply, start, stop, flushOutbox };
}

module.exports = { createTelegramAutomation };
