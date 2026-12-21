'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function element() {
  return {
    textContent: '', innerHTML: '', value: '', hidden: false, style: {}, dataset: {},
    scrollHeight: 0, clientHeight: 0, scrollTop: 0,
    classList: { toggle() {}, add() {}, remove() {} },
    querySelectorAll: () => [], querySelector: () => null,
    addEventListener() {}, appendChild() {}, pause() {}, scrollIntoView() {},
  };
}

async function run() {
  const elements = new Map();
  const document = { getElementById: (id) => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  } };
  const requests = [];
  const intervals = new Map();
  let nextInterval = 1;
  let rows = [];
  let dialogs = [{ id: 123, name: 'Ali', username: 'ali', unread: 0, last: 'salom', date: 1700000000 }];
  const context = {
    window: {}, document, console,
    escapeHtml: (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    apiCall: async (endpoint, method, body) => {
      requests.push({ endpoint, method, body });
      if (body?.action === 'dialogs') return { ok: true, dialogs };
      return { ok: true, messages: rows };
    },
    showToast() {}, setTimeout, clearTimeout,
    setInterval: (fn, ms) => { const id = nextInterval++; intervals.set(id, { fn, ms }); return id; },
    clearInterval: (id) => intervals.delete(id),
    URL, Blob, FileReader: function () {}, MediaRecorder: function () {},
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-chat.js'), 'utf8'), context);
  const chat = context.window.AccountChat;
  assert(chat && typeof chat.openDialog === 'function');

  rows = [{
    msg_id: 7, out: false, from_name: 'Ali', date: 1700000000, text: 'photo caption',
    has_media: true, media_kind: 'rasm', mime: 'image/jpeg', file_name: 'photo.jpg', media_size: 123,
    reply_to: 6, reply_text: 'old message', protected: false,
  }];
  await chat.openDialog(123, 'Ali', 'photo');
  assert.strictEqual(requests.at(-1).body.action, 'read');
  assert.strictEqual(requests.at(-1).body.query, 'photo');
  const html = elements.get('accountMessages').innerHTML;
  assert(html.includes('data-live-action="preview"'));
  assert(html.includes('data-live-action="download"'));
  assert(html.includes('account-reply-quote'));
  assert(html.includes('data-jump-to="6"'));
  assert(html.includes('old message'), 'reply matni ko‘rinadi');
  assert(html.includes('data-thumb-id="7"'), 'rasm uchun kichik ko‘rinish joyi');
  assert(html.includes('<mark>photo</mark>'), 'qidiruv so‘zi belgilanadi');
  assert(!html.includes('media_path'));
  assert(!html.includes('/archive'));

  rows = [{ ...rows[0], protected: true, noforwards: true }];
  await chat.openDialog(123, 'Ali', '');
  const protectedHtml = elements.get('accountMessages').innerHTML;
  assert(protectedHtml.includes('Maxfiy media'));
  assert(!protectedHtml.includes('data-live-action="download"'));
  assert(!protectedHtml.includes('data-live-action="forward"'));
  assert(!protectedHtml.includes('data-live-action="preview"'));
  assert(!protectedHtml.includes('data-thumb-id'), 'maxfiy media uchun thumbnail so‘ralmaydi');
  assert(!protectedHtml.includes('data-open-media'));

  // Havolalar faqat http(s) va xavfsiz escape bilan; skript/HTML matn sifatida chiqadi.
  rows = [{ msg_id: 8, out: true, from_name: 'Men', date: 1700000050, text: 'qara https://example.com/a?b=1&c=2. <script>x</script> @durov', has_media: false }];
  await chat.openDialog(123, 'Ali', '');
  const linkHtml = elements.get('accountMessages').innerHTML;
  assert(linkHtml.includes('data-external="https://example.com/a?b=1&amp;c=2"'), 'havola oxiridagi nuqta kesiladi');
  assert(!linkHtml.includes('<script>'), 'HTML escape qilinadi');
  assert(linkHtml.includes('tg-mention'), '@mention belgilanadi');
  assert(linkHtml.includes('data-live-action="edit"'), 'o‘z xabarini tahrirlash tugmasi');

  // Live polling: timer ochiladi, incoming message keladi, draft va scroll saqlanadi.
  rows = [{ msg_id: 9, out: false, from_name: 'Ali', date: 1700000100, text: 'yangi incoming', has_media: false, protected: false }];
  dialogs = [{ ...dialogs[0], name: 'Ali Yangilangan', last: 'yangi incoming', unread: 1 }];
  const input = document.getElementById('accountMessageInput');
  input.value = 'qoralama saqlanishi kerak';
  await chat.activate();
  assert.strictEqual(intervals.size, 1, 'Telegram view aktiv bo‘lganida bitta live timer');
  const timer = [...intervals.values()][0];
  assert.strictEqual(timer.ms, 5000);
  await timer.fn();
  assert(requests.some((r) => r.body?.action === 'read' && String(r.body?.peer) === '123'), 'live read so‘rovi');
  assert(elements.get('accountMessages').innerHTML.includes('yangi incoming'), 'yangi incoming message rendererga keladi');
  assert.strictEqual(input.value, 'qoralama saqlanishi kerak', 'live update draft’ni o‘chirmaydi');
  assert.strictEqual(elements.get('accountConnectionChip').textContent, 'Onlayn · Live');

  const box = elements.get('accountMessages');
  box.scrollHeight = 1000; box.clientHeight = 200; box.scrollTop = 100;
  rows = [...rows, { msg_id: 10, out: false, from_name: 'Ali', date: 1700000200, text: 'ikkinchi incoming', has_media: false }];
  await chat.refreshLive();
  assert.strictEqual(box.scrollTop, 100, 'eski xabar o‘qiyotgan foydalanuvchi scroll’i saqlanadi');
  box.scrollTop = 850;
  rows = [...rows, { msg_id: 11, out: false, from_name: 'Ali', date: 1700000300, text: 'uchinchi incoming', has_media: false }];
  await chat.refreshLive();
  assert.strictEqual(box.scrollTop, box.scrollHeight, 'pastga yaqin bo‘lganda yangi message ko‘rinadi');

  chat.deactivate();
  assert.strictEqual(intervals.size, 0, 'view yopilganda live timer to‘xtaydi');

  console.log('account-chat.test.js: all assertions passed');
}

run().catch((error) => { console.error(error.stack || error); process.exit(1); });
