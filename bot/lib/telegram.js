'use strict';
/** Telegram Bot API mijozi: qayta urinish (429 retry_after, tarmoq/5xx), yuborish, tahrirlash, fayl yuklash. */
const fs = require('fs');
const path = require('path');

class TelegramError extends Error {
  constructor(message, code, retryAfter) {
    super(message);
    this.name = 'TelegramError';
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function chunks(text, n = 3900) {
  const out = [];
  let s = String(text ?? '');
  while (s.length > n) {
    let cut = s.lastIndexOf('\n', n);
    if (cut < n * 0.5) cut = n;
    out.push(s.slice(0, cut));
    s = s.slice(cut).replace(/^\n/, '');
  }
  if (s) out.push(s);
  return out.length ? out : [''];
}

function createTelegram({ token, apiBase = 'https://api.telegram.org', log = console, maxRetries = 3 }) {
  const base = `${apiBase}/bot${token}`;

  async function call(method, payload = {}, { timeoutMs = 30000, retries = maxRetries } = {}) {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(`${base}/${method}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const data = await res.json().catch(() => ({}));
        if (data.ok) return data.result;
        throw new TelegramError(`${method}: ${data.description || 'HTTP ' + res.status}`, data.error_code || res.status, data.parameters?.retry_after);
      } catch (e) {
        if (e.cause?.code && !String(e.message).includes(e.cause.code)) e.message = `${e.message} (${e.cause.code})`; // ECONNRESET/ETIMEDOUT: tarmoq muammosi turi ko'rinsin
        const transient = !(e instanceof TelegramError) || e.code === 429 || e.code >= 500;
        if (!transient || attempt >= retries) throw e;
        const wait = e.code === 429 ? ((e.retryAfter || 1) * 1000 + 200) : Math.min(500 * 2 ** attempt, 8000);
        log.warn?.(`${method} qayta uriniladi (${attempt + 1}/${retries}) ${wait} ms dan keyin: ${e.message}`);
        await sleep(wait);
      }
    }
  }

  /** Matnni bo'lib yuboradi; markup oxirgi bo'lakka qo'yiladi. { ids, lastId } qaytaradi. */
  async function sendMessage(chatId, text, { markup, silent = false } = {}) {
    const parts = chunks(text);
    const ids = [];
    for (let i = 0; i < parts.length; i++) {
      const payload = { chat_id: chatId, text: parts[i], disable_web_page_preview: true };
      if (silent) payload.disable_notification = true;
      if (markup && i === parts.length - 1) payload.reply_markup = markup;
      try {
        const m = await call('sendMessage', payload);
        ids.push(m?.message_id);
      } catch (e) { log.warn?.('sendMessage xato:', e.message); }
    }
    return { ids, lastId: ids[ids.length - 1] };
  }

  /** true - yangilandi (yoki o'zgarmagan), false - xabarni tahrirlab bo'lmaydi. */
  async function editText(chatId, messageId, text, markup) {
    const payload = { chat_id: chatId, message_id: messageId, text: String(text).slice(0, 4000), disable_web_page_preview: true };
    if (markup) payload.reply_markup = markup;
    try {
      await call('editMessageText', payload, { retries: 2 });
      return true;
    } catch (e) {
      const msg = String(e.message);
      if (/message is not modified/i.test(msg)) return true;
      if (/message to edit not found|message can't be edited|MESSAGE_ID_INVALID/i.test(msg)) return false;
      throw e;
    }
  }

  async function sendDocument(chatId, filePath, caption, markup) {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('document', new Blob([fs.readFileSync(filePath)]), path.basename(filePath));
    if (caption) form.append('caption', String(caption).slice(0, 1000));
    if (markup) form.append('reply_markup', JSON.stringify(markup));
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(`${base}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(180000) });
        const data = await res.json().catch(() => ({}));
        if (data.ok) return data.result;
        throw new TelegramError(`sendDocument: ${data.description || 'HTTP ' + res.status}`, data.error_code || res.status, data.parameters?.retry_after);
      } catch (e) {
        if (e.cause?.code && !String(e.message).includes(e.cause.code)) e.message = `${e.message} (${e.cause.code})`; // ECONNRESET/ETIMEDOUT: tarmoq muammosi turi ko'rinsin
        const transient = !(e instanceof TelegramError) || e.code === 429 || e.code >= 500;
        if (!transient || attempt >= 2) throw e;
        await sleep(e.code === 429 ? ((e.retryAfter || 1) * 1000 + 200) : 1000 * (attempt + 1));
      }
    }
  }

  /**
   * Lokal faylni turiga qarab yuboradi: rasm/video/ovoz/dumaloq video/audio; boshqasi yoki xato bo'lsa hujjat sifatida.
   * kind: 'rasm' | 'video' | 'ovozli xabar' | 'dumaloq video' | 'audio' | 'gif' | boshqa.
   */
  async function sendMedia(chatId, kind, filePath, caption) {
    const map = { rasm: ['sendPhoto', 'photo'], video: ['sendVideo', 'video'], gif: ['sendAnimation', 'animation'],
      'ovozli xabar': ['sendVoice', 'voice'], 'dumaloq video': ['sendVideoNote', 'video_note'], audio: ['sendAudio', 'audio'] };
    const [method, field] = map[kind] || [];
    if (method) {
      try {
        const form = new FormData();
        form.append('chat_id', String(chatId));
        form.append(field, new Blob([fs.readFileSync(filePath)]), path.basename(filePath));
        if (caption && method !== 'sendVideoNote') form.append('caption', String(caption).slice(0, 1000));
        const res = await fetch(`${base}/${method}`, { method: 'POST', body: form, signal: AbortSignal.timeout(180000) });
        const data = await res.json().catch(() => ({}));
        if (data.ok) {
          // dumaloq videoda izoh bo'lmaydi: izoh alohida xabar bo'lib ketadi va egasi aynan shunga Reply qiladi,
          // shuning uchun uning ID lari ham qaytariladi (javob ko'prigi ularni eslab qoladi)
          if (caption && method === 'sendVideoNote') {
            const r = await sendMessage(chatId, caption);
            return { ...data.result, extra_ids: (r.ids || []).filter(Boolean) };
          }
          return data.result;
        }
        log.warn?.(`${method} o'tmadi (${data.description || res.status}), hujjat sifatida yuboriladi`);
      } catch (e) { log.warn?.(`${method} xatosi: ${e.message}; hujjat sifatida yuboriladi`); }
    }
    return sendDocument(chatId, filePath, caption);
  }

  /** Ovozli xabar (OGG/Opus) yuboradi. */
  async function sendVoice(chatId, filePath, { duration, caption, markup } = {}) {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('voice', new Blob([fs.readFileSync(filePath)], { type: 'audio/ogg' }), path.basename(filePath));
    if (duration) form.append('duration', String(duration));
    if (caption) form.append('caption', String(caption).slice(0, 1000));
    if (markup) form.append('reply_markup', JSON.stringify(markup));
    const res = await fetch(`${base}/sendVoice`, { method: 'POST', body: form, signal: AbortSignal.timeout(120000) });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) throw new TelegramError(`sendVoice: ${data.description || 'HTTP ' + res.status}`, data.error_code || res.status, data.parameters?.retry_after);
    return data.result;
  }

  /** file_id bo'yicha yuklab oladi (<= maxBytes). */
  async function downloadFile(fileId, destPath, maxBytes) {
    const info = await call('getFile', { file_id: fileId });
    if (!info?.file_path) throw new TelegramError('getFile: file_path yo\'q', 400);
    if (info.file_size && info.file_size > maxBytes) throw new TelegramError('Fayl juda katta', 413);
    const res = await fetch(`${apiBase}/file/bot${token}/${info.file_path}`, { signal: AbortSignal.timeout(120000) });
    if (!res.ok) throw new TelegramError(`Yuklab olish: HTTP ${res.status}`, res.status);
    const parts = [];
    let total = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) { try { await reader.cancel(); } catch { /* e'tiborsiz */ } throw new TelegramError('Fayl juda katta', 413); }
      parts.push(Buffer.from(value));
    }
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, Buffer.concat(parts));
    return { path: destPath, bytes: total, telegramPath: info.file_path };
  }

  return {
    call, sendMessage, editText, sendDocument, sendMedia, sendVoice, downloadFile,
    getMe: () => call('getMe'),
    getUpdates: (offset, timeout = 25, allowed = ['message', 'callback_query']) =>
      call('getUpdates', { offset, timeout, allowed_updates: allowed }, { timeoutMs: (timeout + 20) * 1000, retries: 0 }),
    answerCallback: (id, text, alert = false) => call('answerCallbackQuery', { callback_query_id: id, text: text ? String(text).slice(0, 190) : undefined, show_alert: alert }, { retries: 1 }).catch(() => {}),
    chatAction: (chatId, action = 'typing') => call('sendChatAction', { chat_id: chatId, action }, { timeoutMs: 10000, retries: 0 }).catch(() => {}),
    setMyCommands: (commands) => call('setMyCommands', { commands }).catch(() => {}),
    deleteWebhook: () => call('deleteWebhook', {}).catch(() => {}),
  };
}

module.exports = { createTelegram, TelegramError, chunks, sleep };
