'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const RENDERER = path.join(__dirname, 'renderer');
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v)); // vm ichidagi obyektlar boshqa prototipda

/** Python fayllaridagi frozenset ro'yxatlari. */
function python(name, ...files) {
  const out = [];
  for (const [file, key] of files) {
    const found = new RegExp(`^${key} = frozenset\\(\\{([^}]*)\\}\\)`, 'm').exec(read(ROOT, 'bot', 'call', file));
    assert(found, `${file}: ${key} topilmadi`);
    out.push(...[...found[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]));
  }
  assert(out.length, `${name} bo'sh`);
  return out.sort();
}

function load() {
  const S = { mode: 'telegram', accountId: 'primary', currentPeer: '10', currentName: 'Ali', dialogs: [], messages: [], replyTo: 0 };
  const calls = [], pending = [];
  const K = {
    esc: (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    ico: () => '<svg></svg>', when: () => 'vaqt', store: { get: (_k, d) => d, set() {} }, sheetOpen: () => false,
    tool: async (name, peer, args = {}, write = false) => { calls.push({ name, peer, args, write }); return { ok: true, items: [] }; },
  };
  const dialog = { id: 10, is_user: true, read_out: 5 };
  const window = {
    AccountKit: K,
    AccountChat: { accountId: () => S.accountId, bridge: { S, dialog: () => dialog, dialogs() {}, pending: (p, label) => { pending.push({ p, label }); return true; } } },
    addEventListener() {},
  };
  const document = { getElementById: () => null, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], body: { dataset: {} }, hidden: false };
  const context = { window, document, console, showToast() {}, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Date, navigator: {} };
  vm.createContext(context);
  vm.runInContext(read(RENDERER, 'account-plus.js'), context);
  return { P: window.AccountPlus, S, calls, pending, dialog };
}

function lists() {
  const { PLUS_TOOLS } = require('../bot/lib/account-plus');
  const js = (kind) => Object.entries(PLUS_TOOLS).filter(([, k]) => k === kind).map(([n]) => n).sort();
  assert.deepStrictEqual(js('read'), python('READ', ['account_plus.py', 'READ'], ['account_groups.py', 'GROUP_READ'], ['account_media.py', 'MEDIA_READ'], ['account_viewer.py', 'VIEW_READ'], ['account_cloud.py', 'CLOUD_READ'], ['account_settings.py', 'SETTINGS_READ'], ['account_upload.py', 'UPLOAD_READ'], ['account_rich.py', 'RICH_READ']));
  assert.deepStrictEqual(js('write'), python('WRITE', ['account_plus.py', 'WRITE'], ['account_groups.py', 'GROUP_WRITE'], ['account_media.py', 'MEDIA_WRITE'], ['account_viewer.py', 'VIEW_WRITE'], ['account_cloud.py', 'CLOUD_WRITE'], ['account_settings.py', 'SETTINGS_WRITE'], ['account_upload.py', 'UPLOAD_WRITE'], ['account_rich.py', 'RICH_WRITE']));
  // Ekrandagi chaqiruvlar: nomi bor va yozish amali K.tool orqali tasdiqsiz ketmaydi
  const files = ['account-plus.js', 'account-plus-sheets.js', 'account-plus-group.js', 'account-plus-media.js'];
  const known = new Set([...Object.keys(PLUS_TOOLS)]);
  for (const file of files) {
    const source = read(RENDERER, file);
    for (const m of source.matchAll(/K\.tool\(\s*"([a-z_]+)"([^;\n]*)/g)) {
      if (PLUS_TOOLS[m[1]] === 'write') assert(/,\s*true\)/.test(m[2]), `${file}: ${m[1]} tasdiqsiz chaqirilgan`);
    }
    for (const m of source.matchAll(/(?:Sheets\.write|\bact|\bqueue)\(\s*"([a-z_]+)"/g)) assert(PLUS_TOOLS[m[1]] === 'write' || !known.has(m[1]), `${file}: ${m[1]} yozish amali emas`);
  }
}

function markup() {
  const { P } = load();
  const text = 'a<b> qalin kod';
  assert.strictEqual(P.textHtml({ text }), '', 'bezaksiz xabar eski yo\'ldan ketadi');
  let html = P.textHtml({ text, entities: [{ t: 'bold', o: 5, l: 5 }, { t: 'code', o: 11, l: 3 }] });
  assert(html.includes('a&lt;b&gt; <b>qalin</b>') && html.includes('kod</code>'));
  // Kesishgan bezak: teglar doim to'g'ri yopiladi
  html = P.textHtml({ text: 'abcdef', entities: [{ t: 'bold', o: 0, l: 4 }, { t: 'italic', o: 2, l: 4 }] });
  assert.strictEqual(html.replace(/<[^>]+>/g, ''), 'abcdef');
  assert.strictEqual((html.match(/<b>/g) || []).length, (html.match(/<\/b>/g) || []).length);
  assert(!/<b>[^<]*<i>[^<]*<\/b>/.test(html));
  // Xavfli manzil havola bo'lmaydi, qo'shtirnoq atributdan chiqmaydi
  html = P.textHtml({ text: 'bos', entities: [{ t: 'link', o: 0, l: 3, u: 'javascript:alert(1)' }] });
  assert.strictEqual(html, 'bos');
  html = P.textHtml({ text: 'bos', entities: [{ t: 'link', o: 0, l: 3, u: 'https://x.uz/"onclick="a' }] });
  assert(!html.includes('"onclick') && html.includes('data-px="hidden"'), 'yashirin manzil ochishdan oldin ko\'rsatiladi');
  html = P.textHtml({ text: '<img src=x>', entities: [{ t: 'pre', o: 0, l: 11, lang: '"><script>' }] });
  assert(!html.includes('<img') && !html.includes('<script'));
  // Chegaradan chiqqan bezak e'tiborsiz
  assert.strictEqual(P.textHtml({ text: 'abc', entities: [{ t: 'bold', o: 2, l: 9 }] }), '');
  // Tahrirlash uchun belgilar
  assert.strictEqual(P.toMarkup({ text: 'salom dunyo', entities: [{ t: 'bold', o: 0, l: 5 }, { t: 'link', o: 6, l: 5, u: 'https://x.uz' }] }), '**salom** [dunyo](https://x.uz)');
  assert.strictEqual(P.toMarkup({ text: 'a\nb', entities: [{ t: 'quote', o: 0, l: 3 }] }), '> a\n> b');
  // Tugma va havola kartasi
  html = P.outside({ msg_id: 4, buttons: [[{ text: '<i>', k: 'callback' }]], replies: { n: 2, comments: true } });
  assert(html.includes('&lt;i&gt;') && html.includes('2 ta izoh') && html.includes('data-msg="4"'));
  assert(P.below({ web: { url: 'https://x.uz', title: '<b>T</b>', text: '' } }).includes('&lt;b&gt;T'));
}

function sending() {
  const { P, S, pending, calls, dialog } = load();
  assert.strictEqual(P.compose({ text: 'oddiy matn' }), null, 'oddiy xabar eski yo\'ldan ketadi');
  assert.strictEqual(P.compose({ text: '2 * 3 * 4 va a_b_c' }), null, 'tasodifiy belgi bezak emas');
  const rich = P.compose({ text: '**qalin**', replyTo: 9, scheduleAt: 1700000000000 });
  assert.strictEqual(rich.tool, 'send_rich');
  assert.deepStrictEqual(plain(rich.args), { text: '**qalin**', markup: true, replyTo: 9, schedule: 1700000000 });
  assert.strictEqual(P.compose({ text: '', attachment: true }), null);
  // Stiker va o'yinlar darhol ketmaydi: tasdiq paneliga tushadi
  P.queue('dice', { emoji: '🎲' }, 'zar');
  assert.strictEqual(pending.length, 1);
  assert.deepStrictEqual(plain([pending[0].p.tool, pending[0].p.peer, pending[0].p.accountId]), ['dice', '10', 'primary']);
  assert(!calls.some((c) => c.name === 'dice'));
  S.mode = 'agent'; P.queue('dice', {}, 'zar'); assert.strictEqual(pending.length, 1, 'agent rejimida yuborilmaydi');
  // O'qilgan belgisi
  assert(P.tickHtml({ out: true, msg_id: 5 }).includes('px-read'));
  dialog.read_out = 4; assert.strictEqual(P.tickHtml({ out: true, msg_id: 5 }), '');
  assert.strictEqual(P.tickHtml({ out: false, msg_id: 1 }), '');
}

function folders() {
  const { P } = load();
  const test = P.folderTest({ groups: true, include: [7], exclude: [8], exclude_muted: true });
  assert(test({ id: 1, is_group: true }) && !test({ id: 1, is_user: true }));
  assert(test({ id: 7, is_user: true, muted: true }), 'qo\'lda qo\'shilgan suhbat har doim ko\'rinadi');
  assert(!test({ id: 8, is_group: true }) && !test({ id: 2, is_group: true, muted: true }) && test({ id: 2, is_group: true, muted: true, mentions: 1 }));
  assert(!P.folderTest({ broadcasts: true })({ id: 3, is_channel: true, is_group: true }), 'superguruh kanal emas');
}

function page() {
  const html = read(RENDERER, 'index.html');
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const icons = read(RENDERER, 'icons.js');
  const order = ['account-kit.js', 'account-chat.js', 'account-plus.js', 'account-plus-sheets.js', 'account-plus-group.js', 'account-plus-media.js'].map((f) => html.indexOf(`src="${f}"`));
  assert(order.every((n, i) => n > 0 && (!i || n > order[i - 1])), 'skriptlar tartibi');
  assert(html.includes('account-plus.css'));
  for (const file of ['account-plus.js', 'account-plus-sheets.js', 'account-plus-group.js', 'account-plus-media.js']) {
    const source = read(RENDERER, file);
    for (const m of source.matchAll(/\bnode\("([A-Za-z]+)"\)/g)) assert(ids.has(m[1]), `${file}: #${m[1]} sahifada yo'q`);
    for (const m of source.matchAll(/(?:\bico\(|icon: )"([a-z]+)"/g)) assert(new RegExp(`(^|[\\s{,'"])${m[1]}['"]?:`, 'm').test(icons), `${file}: ${m[1]} belgisi yo'q`);
  }
}

lists(); markup(); sending(); folders(); page();
console.log('OK Telegram 4.5: ro\'yxatlar, bezak, tasdiq, jildlar va sahifa');
