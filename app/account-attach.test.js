'use strict';
/** Fayl yuborish oynasi: tasdiqsiz hech narsa ketmaydi, nusxalar tozalanadi, jarayon to'g'ri kuzatiladi. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = (f) => fs.readFileSync(path.join(__dirname, 'renderer', f), 'utf8');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function load() {
  const calls = [], toasts = [], released = [], opened = [];
  const uploads = { hidden: true, innerHTML: '', addEventListener() {} };
  const document = { readyState: 'complete', getElementById: (id) => (id === 'accountUploads' ? uploads : null), querySelector: () => null, addEventListener() {}, createElement: () => ({ dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, addEventListener() {} }) };
  const S = { mode: 'telegram', active: true, currentPeer: '77', currentName: 'Aziza', accountId: 'primary', dialogs: [] };
  const window = { desktopAPI: { accountRelease: async (f) => { released.push(f); return { ok: true }; } } };
  let dialog = {}, polls = 0;
  window.AccountChat = { bridge: { S, dialog: () => dialog, poll: () => { polls += 1; }, status() {} }, accountId: () => S.accountId, openDialog: (...a) => opened.push(a) };
  const ctx = vm.createContext({ window, document, console, setTimeout: () => 0, clearTimeout() {}, URL, showToast: (t) => toasts.push(t), escapeHtml: esc,
    apiCall: async (_e, _m, body) => { calls.push(body); return ctx.answer(body); }, answer: () => ({ ok: true }) });
  for (const f of ['account-kit.js', 'account-attach.js']) vm.runInContext(read(f), ctx);
  return { ctx, S, calls, toasts, released, uploads, setDialog: (d) => { dialog = d; }, polls: () => polls, A: window.AccountAttach };
}

(async () => {
  const { ctx, S, calls, toasts, released, uploads, setDialog, polls, A } = load();

  // Turlar va sarlavha
  assert.deepStrictEqual(['a.JPG', 'b.mov', 'c.gif', 'd.mp3', 'e.pdf', 'noext', ''].map(A.kindOf), ['photo', 'video', 'gif', 'audio', 'file', 'file', 'file']);
  assert.strictEqual(A.plural([{ kind: 'photo' }, { kind: 'photo' }, { kind: 'file' }]), '2 ta rasm, 1 ta fayl');

  // Yozib bo'lmaydigan suhbat: oyna ochilmaydi, nusxa darhol o'chadi, so'rov ketmaydi
  setDialog({ can_post: false });
  A.open([{ file: 'C:/x/1.jpg', name: '1.jpg', kind: 'photo' }]);
  assert.deepStrictEqual(released.splice(0), ['C:/x/1.jpg']);
  S.currentPeer = null; setDialog({}); A.open([{ file: 'C:/x/2.jpg' }]); S.currentPeer = '77';
  assert.deepStrictEqual(released.splice(0), ['C:/x/2.jpg']);
  assert.strictEqual(calls.length, 0); assert.strictEqual(toasts.length, 2);

  // Jarayon: nom ekranlanadi, foiz to'g'ri, tugagach nusxalar bo'shatiladi va suhbat yangilanadi
  const view = (x) => ({ job: 'j', chat: '77', state: 'upload', error: '', count: 1, name: '"><img src=x onerror=1>', sent: 0, total: 1000, have: 250, ids: [], scheduled: false, ...x });
  A.track('primary', { ...view(), files: [{ file: 'C:/x/3.jpg' }] });
  assert.ok(!uploads.hidden && uploads.innerHTML.includes('25%') && !uploads.innerHTML.includes('<img src=x'));
  S.accountId = 'boshqa'; A.track('primary', view({ have: 500 })); assert.ok(uploads.hidden, "boshqa hisobning yuborishi ko'rinmaydi"); S.accountId = 'primary';
  A.track('primary', view({ state: 'error', error: '<b>uzildi</b>' }));
  assert.ok(uploads.innerHTML.includes('data-job-retry') && uploads.innerHTML.includes('&lt;b&gt;uzildi'));
  assert.strictEqual(released.length, 0, 'xatoda nusxa qayta urinish uchun qoladi');
  A.track('primary', view({ state: 'done', have: 1000 }));
  assert.ok(uploads.hidden && A.jobs.size === 0 && polls() === 1);
  assert.deepStrictEqual(released, ['C:/x/3.jpg']);

  // Dastur qayta ochilganda faqat tugamagan ishlar qaytadi; tugaganlari haqida qayta xabar berilmaydi
  ctx.answer = () => ({ ok: true, jobs: [view({ job: 'a' }), view({ job: 'b', state: 'done' }), view({ job: 'c', state: 'error', error: 'x' })] });
  await A.resume();
  assert.deepStrictEqual([...A.jobs.keys()], ['a', 'c']);
  assert.ok(calls.every((c) => c.tool === 'files_state' && c.confirm === undefined), 'kuzatish hech narsa yozmaydi');

  // Yuborish faqat oynadagi tugma ichida; eski yo'l va sahifa ulangan
  const src = read('account-attach.js');
  assert.strictEqual(src.split('tool: "files_send"').length, 2);
  assert.ok(src.indexOf('tool: "files_send"') > src.indexOf('async function send()'));
  const html = read('index.html');
  for (const id of ['accountUploads', 'accountDrop', 'btnAccountAttach']) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(html.indexOf('account-attach.js') > html.indexOf('account-chat.js'));
  assert.ok(/compose\(\{[^)]*files: true/.test(src) || src.includes('files: true'));
  console.log('OK fayl yuborish oynasi: tasdiq, tozalash, jarayon');
})().catch((e) => { console.error(e); process.exit(1); });
