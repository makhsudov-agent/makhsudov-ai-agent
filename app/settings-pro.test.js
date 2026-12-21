'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// control.js renderer kodini vm'da yuklaymiz: $/$$ va DOM bo'lmagan muhitda
// Sozlamalar Pro funksiyalarini (diff, qidiruv, xavfsizlik markazi) tekshiramiz.
function element(extra = {}) {
  const el = {
    innerHTML: '', textContent: '', hidden: false, value: '', type: '', dataset: {}, style: {},
    classList: { contains: () => false, toggle() {}, add() {}, remove() {} },
    querySelector: () => null, querySelectorAll: () => [], setAttribute() {},
    focus() {}, blur() {}, scrollIntoView() {}, click() {},
    addEventListener(type, fn) { (el._h = el._h || {})[type] = fn; },
    ...extra,
  };
  return el;
}

const ids = new Map();
const $ = (sel) => { if (!ids.has(sel)) ids.set(sel, element()); return ids.get(sel); };
let envFieldsMock = [];
const secsMock = [];
const context = {
  console,
  window: {},
  state: { activeView: 'settings' },
  apiCall: async () => null,
  showToast: () => {},
  switchView: () => {},
  desktopAPI: {},
  speakWithTTS: () => {},
  setInterval: () => 0,
  setTimeout: () => 0,
  escapeHtml: (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c])),
  $,
  $$: (sel) => {
    if (sel === '[data-env]') return envFieldsMock;
    if (sel === '#ccMain .cc-sec') return secsMock;
    return [];
  },
};
context.document = {
  readyState: 'complete',
  getElementById: (id) => $(`#${id}`),
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'control.js'), 'utf8'), context);
const C = vm.runInContext('({ CC, securityItems, renderSecurity, renderDiff, markDirty, buildSearchIndex, runSettingsSearch, gotoSearchHit, closeSearchPop, initSettingsSearch })', context);

// 1) Bo'sh sozlash: zaif joylar ko'rinadi
C.CC.env = {};
C.CC.snap = null;
let items = C.securityItems();
assert.strictEqual(items.length, 7);
let byT = Object.fromEntries(items.map((i) => [i.t, i]));
assert.strictEqual(byT['Ega himoyasi'].s, 'bad', 'OWNER_ID bo\'sh bo\'lsa zaif');
assert.strictEqual(byT['Panel himoya kaliti'].s, 'warn');
assert.strictEqual(byT['Ruxsat rejimi'].s, 'ok');
assert.strictEqual(byT['Tasdiqsiz yuborish'].s, 'ok', 'avtomatika yo\'q bo\'lsa xavfsiz');
assert.strictEqual(byT['Agent hisobi ulanishi'].s, 'warn', 'holat noma\'lum bo\'lsa ehtiyot');

// 2) To'liq sozlangan + doimiy bypass: keng ruxsatlar sariq
C.CC.env = { OWNER_ID: '123', PANEL_TOKEN: 'tok', TELEGRAM_BOT_TOKEN: 'x', GEMINI_API_KEY: 'k' };
C.CC.snap = { mode: 'full', settings: { automation: { permanent_full: true, account_auto_send: true, computer_control: true } } };
items = C.securityItems();
byT = Object.fromEntries(items.map((i) => [i.t, i]));
assert.strictEqual(byT['Ruxsat rejimi'].s, 'warn', 'bypass ko\'rsatiladi');
assert.strictEqual(byT['Ega himoyasi'].s, 'ok');
assert.strictEqual(byT['Tasdiqsiz yuborish'].s, 'warn');
assert.strictEqual(byT['Kompyuter boshqaruvi'].s, 'warn');
assert.strictEqual(byT['AI kalitlar holati'].s, 'ok');

// 3) renderSecurity ro'yxat chizadi
C.renderSecurity();
const list = $('#ccSecList');
assert(list.innerHTML.includes('Ega himoyasi'));
assert(list.innerHTML.includes('Ochish'));
assert.strictEqual($('#ccSecScoreNum').textContent, '3/7');
assert.strictEqual($('#ccSecScoreTitle').textContent, "Ishlaydi, lekin e'tibor kerak");
assert.strictEqual($('.cc-nav [data-pip="security"]').dataset.s, 'warn');

// 4) Diff: maxfiy qiymat yashiriladi, oddiy qiy matn ko'rinadi
const rowEl = element();
const f1 = element({ type: 'text', value: 'new-secret', dataset: { env: 'TELEGRAM_BOT_TOKEN' }, closest: () => rowEl });
const f2 = element({ type: 'number', value: '90', dataset: { env: 'FULL_MODE_MINUTES' }, closest: () => rowEl });
envFieldsMock = [f1, f2];
C.CC.orig = { TELEGRAM_BOT_TOKEN: 'old-secret', FULL_MODE_MINUTES: '60' };
C.renderDiff({ TELEGRAM_BOT_TOKEN: 'new-secret', FULL_MODE_MINUTES: '90' });
let diffHtml = $('#ccDiff').innerHTML;
assert(diffHtml.includes('••••••••'), 'maxfiy qiymat yashirilishi kerak');
assert(!diffHtml.includes('new-secret'), 'yangi maxfiy qiymat ochiq ko\'rinmasligi kerak');
assert(!diffHtml.includes('old-secret'), 'eski maxfiy qiymat ochiq ko\'rinmasligi kerak');
assert(diffHtml.includes('60'), 'eski oddiy qiymat ko\'rinadi');
assert(diffHtml.includes('90'), 'yangi oddiy qiymat ko\'rinadi');

// 5) markDirty: savebar va diff birga yangilanadi
C.markDirty();
assert.strictEqual($('#ccSaveBar').hidden, false);
assert.strictEqual($('#ccSaveText').textContent, "2 ta o'zgarish saqlanmagan");
// farq bo'lmasa savebar yashirin
C.markDirty();
C.CC.orig = { TELEGRAM_BOT_TOKEN: 'new-secret', FULL_MODE_MINUTES: '90' };
C.markDirty();
assert.strictEqual($('#ccSaveBar').hidden, true);
C.CC.orig = { TELEGRAM_BOT_TOKEN: 'old-secret', FULL_MODE_MINUTES: '60' };

// 6) Qidiruv indeksi: bo'lim nomi va qator matni
const navBtn = element({ textContent: 'Xavfsizlik markazi' });
ids.set('.cc-nav [data-sec="security"]', navBtn);
const secEl = element({
  id: 'sec-security',
  querySelector: (s) => (s === '.cc-sec-head' ? element({ textContent: 'Xavfsizlik markazi' }) : null),
  querySelectorAll: () => [element({ textContent: 'Panel himoya kaliti Brauzerdan panelga kirish kaliti. Almashtirilsa eski havolalar ishlamay qoladi' })],
});
secsMock.length = 0;
secsMock.push(secEl);
const idx = C.buildSearchIndex();
assert(idx.length >= 2, 'bo\'lim va qatorlar indekslanadi');
const hit = idx.find((h) => h.text.includes('Panel himoya kaliti'));
assert(hit && hit.sec === 'security', 'qator o\'z bo\'limiga tegishli');

// 7) Qidiruv natijasi: ochiladi, bo'stonda yopiladi
const input = $('#ccSearch');
input.value = 'kalit';
C.runSettingsSearch();
const pop = $('#ccSearchPop');
assert.strictEqual(pop.hidden, false);
assert(pop.innerHTML.includes('Xavfsizlik markazi'));
assert(pop.innerHTML.includes('Panel himoya kaliti'));
input.value = '';
C.runSettingsSearch();
assert.strictEqual(pop.hidden, true);
input.value = 'qqqzzz';
C.runSettingsSearch();
assert(pop.innerHTML.includes('Hech narsa topilmadi'));
C.closeSearchPop();
assert.strictEqual(pop.hidden, true);

// 8) Natijaga o'tish: bo'lim ochiladi, jurnal va qator yorug'ligi
(async () => {
  C.gotoSearchHit(hit);
  assert.strictEqual(C.CC.sec, 'security', "o'tilganda bo'lim almashadi");
  await new Promise((r) => setImmediate(r));
  assert($('#ccSecAudit').innerHTML.includes('Jurnal'), 'xavfsizlik jurnali yuklanadi');

  // 9) Klaviatura: Escape tozalaydi, Enter birinchi natijani ochadi
  ids.set('#ccSearch', element());
  const si = $('#ccSearch');
  const popEl = $('#ccSearchPop');
  si.value = 'token';
  C.initSettingsSearch();
  si._h.focus();
  si._h.input();
  assert.strictEqual(popEl.hidden, false);
  si._h.keydown({ key: 'Escape', preventDefault() {} });
  assert.strictEqual(si.value, '');
  assert.strictEqual(popEl.hidden, true);
  si._h.keydown({ key: 'Enter', preventDefault() {} });

  console.log('settings-pro.test.js: all assertions passed');
})().catch((e) => { console.error(e); process.exit(1); });
