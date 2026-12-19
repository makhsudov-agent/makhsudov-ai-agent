'use strict';
// Sinov uchun soxta Telegram API (haqiqiy token kerak emas): xabarlar, tugmalar, fayllar, 429.
const http = require('http');

function startMock() {
  const s = {
    updates: [], nextUpdate: 1, nextMsg: 100, sent: [], edits: [], docs: [], answers: [], actions: [], commands: null,
    waiters: [], files: new Map(), messages: new Map(), downloads: [], failures: [], markupClears: [],
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      const fail = (code, description, retryAfter) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error_code: code, description, parameters: retryAfter ? { retry_after: retryAfter } : undefined }));
      };
      const method = req.url.split('/').pop();

      if (req.url === '/__push') {
        const p = JSON.parse(body.toString());
        const id = s.nextUpdate++;
        if (p.callback) {
          s.updates.push({ update_id: id, callback_query: { id: `cq${id}`, from: { id: p.from, first_name: 'User' }, data: p.callback,
            message: { message_id: p.messageId || 1, chat: { id: p.from, type: p.chatType || 'private' } } } });
        } else {
          const m = { message_id: p.forceId || s.nextMsg++, date: p.date || Math.floor(Date.now() / 1000), from: { id: p.from, first_name: p.name || 'User' }, chat: { id: p.from, type: p.chatType || 'private' } };
          for (const k of ['text', 'caption', 'voice', 'audio', 'video_note', 'photo', 'document', 'sticker']) if (p[k] !== undefined) m[k] = p[k];
          if (p.replyToId) m.reply_to_message = { message_id: p.replyToId };
          s.updates.push({ update_id: id, [p.edited ? 'edited_message' : 'message']: m });
          s.waiters.splice(0).forEach((w) => w());
          return json({ ok: true, message_id: m.message_id });
        }
        s.waiters.splice(0).forEach((w) => w());
        return json({ ok: true });
      }

      // fayl yuklab olish: /file/bot<token>/<path>
      if (req.url.includes('/file/bot')) {
        const key = decodeURIComponent(req.url.split('/file/bot')[1].split('/').slice(1).join('/'));
        const f = s.files.get(key);
        s.downloads.push(key);
        if (!f) { res.writeHead(404); return res.end('yo\'q'); }
        res.writeHead(200, { 'content-type': 'application/octet-stream' });
        return res.end(f);
      }

      // oldindan belgilangan xatolar (masalan 429)
      const idx = s.failures.findIndex((f) => f.method === method && f.left > 0);
      if (idx >= 0) {
        s.failures[idx].left--;
        return fail(s.failures[idx].code, s.failures[idx].description || 'Too Many Requests: retry after ' + s.failures[idx].retryAfter, s.failures[idx].retryAfter);
      }

      const p = body.length && (req.headers['content-type'] || '').includes('json') ? JSON.parse(body.toString()) : {};
      if (method === 'getMe') return json({ ok: true, result: { id: 1, username: 'test_bot' } });
      if (method === 'getUpdates') {
        const off = p.offset || 0;
        s.updates = s.updates.filter((u) => u.update_id >= off);
        if (s.updates.length) return json({ ok: true, result: s.updates });
        const waiter = () => { clearTimeout(t); if (!res.writableEnded) json({ ok: true, result: s.updates }); };
        const t = setTimeout(() => {
          const i = s.waiters.indexOf(waiter);
          if (i >= 0) s.waiters.splice(i, 1);
          if (!res.writableEnded) json({ ok: true, result: [] });
        }, 800);
        s.waiters.push(waiter);
        return undefined;
      }
      if (method === 'sendMessage') {
        const id = s.nextMsg++;
        s.sent.push({ id, chat: p.chat_id, text: p.text, markup: p.reply_markup, silent: !!p.disable_notification });
        s.messages.set(id, { chat: p.chat_id, text: p.text });
        return json({ ok: true, result: { message_id: id } });
      }
      if (method === 'editMessageText') {
        const m = s.messages.get(p.message_id);
        if (!m) return fail(400, 'Bad Request: message to edit not found');
        if (m.text === p.text && !p.reply_markup) return fail(400, 'Bad Request: message is not modified');
        m.text = p.text;
        s.edits.push({ id: p.message_id, chat: p.chat_id, text: p.text, markup: p.reply_markup, at: Date.now() });
        return json({ ok: true, result: { message_id: p.message_id } });
      }
      if (method === 'editMessageReplyMarkup') { s.markupClears.push(p.message_id); return json({ ok: true, result: true }); }
      if (method === 'setMessageReaction') { s.reactions = s.reactions || []; s.reactions.push({ chat: p.chat_id, id: p.message_id, reaction: p.reaction }); return json({ ok: true, result: true }); }
      if (method === 'answerCallbackQuery') { s.answers.push({ id: p.callback_query_id, text: p.text }); return json({ ok: true, result: true }); }
      if (method === 'sendChatAction') { s.actions.push(p.action); return json({ ok: true, result: true }); }
      if (method === 'setMyCommands') { s.commands = p.commands; return json({ ok: true, result: true }); }
      if (method === 'setChatMenuButton') { s.menuButton = p.menu_button; return json({ ok: true, result: true }); }
      if (method === 'getFile') {
        const f = s.files.get(`files/${p.file_id}`);
        if (!f) return fail(400, 'Bad Request: invalid file_id');
        return json({ ok: true, result: { file_id: p.file_id, file_path: `files/${p.file_id}`, file_size: f.length } });
      }
      if (method === 'sendDocument') {
        const txt = body.toString('latin1');
        const fn = (txt.match(/filename="([^"]+)"/) || [])[1];
        const id = s.nextMsg++;
        s.docs.push({ name: fn, size: body.length, id, body });
        return json({ ok: true, result: { message_id: id } });
      }
      if (/^send(VideoNote|Photo|Video|Animation|Audio|Sticker)$/.test(method)) { // media (bildirishnomalar)
        const id = s.nextMsg++;
        s.media = s.media || [];
        s.media.push({ method, id, size: body.length });
        return json({ ok: true, result: { message_id: id } });
      }
      if (method === 'sendVoice') {
        const txt = body.toString('latin1');
        s.voices = s.voices || [];
        s.voices.push({ size: body.length, name: (txt.match(/filename="([^"]+)"/) || [])[1], ogg: txt.includes('OggS'), duration: (txt.match(/name="duration"\r\n\r\n(\d+)/) || [])[1] });
        return json({ ok: true, result: { message_id: s.nextMsg++ } });
      }
      return json({ ok: true, result: true });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    const post = (p) => fetch(`http://127.0.0.1:${port}/__push`, { method: 'POST', body: JSON.stringify(p) });
    resolve({
      port, url: `http://127.0.0.1:${port}`, state: s,
      push: (from, text, extra = {}) => post({ from, text, ...extra }),
      pushRaw: (from, extra) => post({ from, ...extra }),
      pushCallback: (from, data, messageId) => post({ from, callback: data, messageId }),
      pushReply: (from, text, replyToId, extra = {}) => post({ from, text, replyToId, ...extra }).then((r) => r.json()).then((j) => j.message_id),
      pushEdited: (from, text, messageId) => post({ from, text, edited: true, forceId: messageId }),
      addFile: (fileId, buf) => s.files.set(`files/${fileId}`, Buffer.isBuffer(buf) ? buf : Buffer.from(buf)),
      failNext: (method, code, retryAfter, left = 1, description) => s.failures.push({ method, code, retryAfter, left, description }),
      close: () => { server.closeAllConnections?.(); server.close(); },
    });
  }));
}

module.exports = { startMock };
