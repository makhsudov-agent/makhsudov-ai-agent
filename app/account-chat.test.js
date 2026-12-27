'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function element() {
  return {
    textContent: '', innerHTML: '', value: '', hidden: false, style: {}, dataset: {}, attributes: {}, listeners: {},
    scrollHeight: 0, clientHeight: 0, scrollTop: 0,
    classList: { toggle() {}, add() {}, remove() {} },
    querySelectorAll: () => [], querySelector: () => null,
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    setAttribute(key, value) { this.attributes[key] = String(value); },
    appendChild() {}, pause() {}, scrollIntoView() {}, focus() {}, select() {},
  };
}

async function run() {
  const elements = new Map();
  const documentListeners = new Map();
  const document = {
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    addEventListener(type, fn) {
      if (!documentListeners.has(type)) documentListeners.set(type, []);
      documentListeners.get(type).push(fn);
    },
  };
  const requests = [];
  const intervals = new Map();
  let nextInterval = 1;
  let rows = [];
  let failRead = false;
  let assistError = '';
  let dialogs = [{ id: 123, name: 'Ali', username: 'ali', unread: 0, last: 'salom', date: 1700000000 }];
  let accountStatusResult = { ok: true, hasSession: true, sidecar: true, account: { name: 'Makhsudov', username: 'makhsudov' } };
  const window = { desktopAPI: { accountStatus: async () => accountStatusResult } };
  const context = {
    window, document, console,
    escapeHtml: (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    apiCall: async (endpoint, method, body) => {
      requests.push({ endpoint, method, body });
      if (body?.action === 'dialogs') return { ok: true, dialogs };
      if (body?.action === 'assist') {
        if (assistError) throw new Error(assistError);
        return { ok: false, error: 'AI offline' };
      }
      if (body?.action === 'read' && failRead) return { ok: false, error: 'Telegram offline' };
      return { ok: true, messages: rows };
    },
    showToast() {}, setTimeout, clearTimeout,
    setInterval: (fn, ms) => { const id = nextInterval++; intervals.set(id, { fn, ms }); return id; },
    clearInterval: (id) => intervals.delete(id),
    URL, Blob, FileReader: function () {}, MediaRecorder: function () {},
  };
  vm.createContext(context);
  for (const file of ['account-kit.js', 'account-media.js', 'account-rich.js', 'account-chat.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', file), 'utf8'), context);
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

  // Poll DTO renderer'da variantlar, natijalar va own poll stop amali bilan ko'riladi.
  rows = [{ msg_id: 12, out: true, from_name: 'Men', date: 1700000100, text: 'Savol', has_media: true, media_kind: "so'rovnoma",
    poll: { id: 44, question: 'Savol', closed: false, multiple_choice: false, total_voters: 2, can_view_stats: true,
      answers: [{ index: 0, text: 'Ha', voters: 2, chosen: true }, { index: 1, text: "Yo'q", voters: 0, chosen: false }] } }];
  await chat.openDialog(123, 'Ali', '');
  const pollHtml = elements.get('accountMessages').innerHTML;
  assert(pollHtml.includes('tg-poll') && pollHtml.includes('data-poll-vote="0"'), 'poll variant tugmasi');
  assert(pollHtml.includes('data-live-action="poll_stop"'), 'o’z poll’ni to‘xtatish tugmasi');
  assert(pollHtml.includes('Ha') && pollHtml.includes('2'), 'poll natija va variant matni');
  assert(!pollHtml.includes('option='), 'raw poll option rendererga uzatilmaydi');

  // Xizmat kech yonsa, holat yozuvi o'zi "Onlayn"ga qaytadi; qo'ng'iroq bo'sh pufakcha bo'lmaydi.
  rows = [{ msg_id: 11, out: true, date: 1700000200, text: '', kind: "video qo'ng'iroq", call: { video: true, outcome: 'done', seconds: 78 } },
    { msg_id: 10, out: false, date: 1700000150, text: '', kind: "qo'ng'iroq", call: { video: false, outcome: 'missed', seconds: 0 } }];
  accountStatusResult = { ok: true, hasSession: true, sidecar: false };
  await chat.activate();
  await chat.refresh?.();
  accountStatusResult = { ok: true, hasSession: true, sidecar: true, account: { name: 'Makhsudov', username: 'makhsudov' } };
  await [...intervals.values()][0].fn();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert(!/offline|Ulanmagan/i.test(elements.get('accountConnectionChip').textContent), 'xizmat yongach ulanish yozuvi yangilanadi');
  const callHtml = elements.get('accountMessages').innerHTML;
  assert(callHtml.includes('data-call-back="video"') && callHtml.includes('Chiquvchi · 1:18'), "video qo'ng'iroq davomiyligi bilan ko'rinadi");
  assert(callHtml.includes('Kiruvchi · Javobsiz'), "javobsiz qo'ng'iroq belgilanadi");
  chat.deactivate();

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
  assert.strictEqual(elements.get('accountIdentityName').textContent, 'Makhsudov', 'hisob profili overview’da ko‘rinadi');
  assert.strictEqual(elements.get('accountMetricDialogs').textContent, '1');
  assert.strictEqual(elements.get('accountMetricUnread').textContent, '1');
  assert.strictEqual(elements.get('accountComposerCount').textContent, `${input.value.length} / 4096`);

  const draft = input.value;
  input.value = 'salom';
  for (const fn of elements.get('accountMessageInput').listeners.input || []) fn({});
  assert.strictEqual(elements.get('accountComposerCount').textContent, '5 / 4096', 'composer counter input bilan yangilanadi');
  input.value = draft;
  for (const fn of elements.get('accountMessageInput').listeners.input || []) fn({});

  // Matn uzunligi o‘zgarmasa ham live edit rendererga yetib borishi kerak.
  rows = [{ ...rows[0], text: 'YANGI incoming' }];
  await chat.refreshLive();
  assert(elements.get('accountMessages').innerHTML.includes('YANGI incoming'), 'same-length edit sig‘i yangilanadi');
  rows = [{ ...rows[0], text: 'yangi incoming' }];
  await chat.refreshLive();

  const box = elements.get('accountMessages');
  box.scrollHeight = 1000; box.clientHeight = 200; box.scrollTop = 100;
  rows = [...rows, { msg_id: 10, out: false, from_name: 'Ali', date: 1700000200, text: 'ikkinchi incoming', has_media: false }];
  await chat.refreshLive();
  assert.strictEqual(box.scrollTop, 100, 'eski xabar o‘qiyotgan foydalanuvchi scroll’i saqlanadi');
  box.scrollTop = 850;
  rows = [...rows, { msg_id: 11, out: false, from_name: 'Ali', date: 1700000300, text: 'uchinchi incoming', has_media: false }];
  await chat.refreshLive();
  assert.strictEqual(box.scrollTop, box.scrollHeight, 'pastga yaqin bo‘lganda yangi message ko‘rinadi');

  // AI so‘rovi exception bersa ham busy holati qolsin va retry ko‘rinsin.
  assistError = 'AI network';
  const aiItem = { dataset: { aiMode: 'summary' } };
  const aiEvent = { target: { closest: (selector) => selector === '[data-ai-mode]' ? aiItem : null } };
  for (const fn of elements.get('accountAiMenu').listeners.click || []) fn(aiEvent);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert(elements.get('accountAiCard').innerHTML.includes('AI network'), 'AI xatosi karta ichida ko‘rinadi');
  assert(elements.get('accountAiCard').innerHTML.includes('data-ai-action="retry"'), 'AI xatosidan keyin retry mavjud');
  assistError = '';

  rows = Array.from({ length: 60 }, (_, i) => ({
    msg_id: i + 1, out: false, from_name: 'Ali', date: 1700000400 + i,
    text: `xabar ${i + 1}`, has_media: false, protected: false,
  }));
  await chat.openDialog(123, 'Ali', '');
  failRead = true;
  const beforeOlder = requests.length;
  assert.strictEqual(await chat.loadOlder(), false, 'older so‘rov xatosi false qaytaradi');
  assert.strictEqual(requests.length, beforeOlder + 1, 'older xatosida hasMore o‘chirilmaydi');
  failRead = false;
  await chat.loadOlder();
  assert.strictEqual(requests.length, beforeOlder + 2, 'older so‘rovi keyinchalik qayta uriniladi');

  failRead = true;
  await chat.openDialog(123, 'Ali', '');
  assert.strictEqual(elements.get('accountConnectionChip').textContent, 'Ulanmagan', 'read xatosida connection offline ko‘rinadi');
  assert(elements.get('accountConnectionChip').title.includes('Telegram offline'), 'xato sababi chip title’da saqlanadi');
  failRead = false;
  await chat.openDialog(123, 'Ali', '');
  assert.strictEqual(elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'qayta ulanganda live holati tiklanadi');

  // Qadalgan chats birinchi, search nomi highlight qilinadi va overview hisoblaydi.
  dialogs = [
    { id: 123, name: 'Ali', username: 'ali', unread: 2, mentions: 0, pinned: false, date: 100, last: 'ali' },
    { id: 456, name: 'Vali', username: 'vali', unread: 2, mentions: 3, pinned: true, date: 200, last: 'vali' },
  ];
  await chat.loadDialogs();
  const sortedDialogs = elements.get('accountDialogList').innerHTML;
  assert(sortedDialogs.includes('data-peer="456"') && sortedDialogs.includes('data-peer="123"'), 'sorted testda ikkala row ham mavjud');
  assert(sortedDialogs.indexOf('data-peer="456"') < sortedDialogs.indexOf('data-peer="123"'), 'qadalgan suhbat yuqorida');
  assert.strictEqual(elements.get('accountMetricDialogs').textContent, '2');
  assert.strictEqual(elements.get('accountMetricUnread').textContent, '5', 'mentions unread subset sifatida hisoblanadi');
  elements.get('accountDialogSearch').value = 'ali';
  await chat.loadDialogs();
  assert(elements.get('accountDialogList').innerHTML.includes('<mark>Ali</mark>'), 'dialog search highlight');

  // Escape faqat faol modalni yopishi kerak.
  for (const id of ['accountLiveModal', 'accountMediaModal', 'mediaStudioModal', 'account2faModal']) {
    document.getElementById(id).hidden = true;
  }
  document.getElementById('accountLiveModal').hidden = false;
  for (const fn of documentListeners.get('keydown') || []) fn({ key: 'Escape', preventDefault() {} });
  assert.strictEqual(elements.get('accountLiveModal').hidden, true, 'Escape live modalni yopadi');

  chat.deactivate();
  assert.strictEqual(intervals.size, 0, 'view yopilganda live timer to‘xtaydi');

  console.log('account-chat.test.js: all assertions passed');
}

run().catch((error) => { console.error(error.stack || error); process.exit(1); });
