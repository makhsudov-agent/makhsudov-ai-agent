'use strict';
// E'tibor markazi: ro'yxatlar, eslatmalar va AI manbalari mantiqi. DOM o'rniga eng kichik soxta sahifa.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const dir = path.join(__dirname, 'renderer');
const node = () => ({ hidden: true, dataset: {}, style: {}, textContent: '', classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {}, setAttribute() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null });
const badge = node();
const saved = new Map(); const sent = []; const notes = []; let dialogs = [];
const localStorage = { getItem: (k) => (saved.has(k) ? saved.get(k) : null), setItem: (k, v) => saved.set(k, String(v)) };
const document = { readyState: 'complete', hidden: false, body: node(), documentElement: node(), addEventListener() {}, removeEventListener() {}, getElementById: (id) => (id === 'accountFocusBadge' ? badge : null), createElement: node, querySelector: () => null, querySelectorAll: () => [] };
const apiCall = async (endpoint, _m, body) => { sent.push(body); return body.action === 'dialogs' ? { ok: true, dialogs } : { ok: true, calls: [], call: null }; };
const window = { addEventListener() {}, removeEventListener() {}, desktopAPI: { accountNotify: (n) => notes.push(n) } };
const ctx = vm.createContext({ window, document, apiCall, console, localStorage, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, Intl, Date, showToast() {}, escapeHtml: (v) => String(v ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';') });
Object.assign(window, { apiCall, document, localStorage });
for (const file of ['account-kit.js', 'account-calls.js', 'account-focus.js']) vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), ctx, { filename: file });
const { AccountFocus: F, AccountCalls: C } = window;
const plain = (v) => JSON.parse(JSON.stringify(v));
const ids = (rows) => plain(rows.map((r) => r.id ?? r.peer));

(async () => {
  const now = 1800000000; const H = 3600; const D = 86400;
  const d = (id, date, extra = {}) => ({ id, name: 'N' + id, is_user: true, last: 'salom', date, ...extra });
  const rows = [
    d(1, now - H), d(2, now - 5 * D), d(3, now - H, { is_bot: true }), d(4, now - H, { is_user: false, is_group: true }), d(5, now - 40 * D),
    d(6, now - H, { archived: true }), d(777000, now - H), d(7, now - 2 * D, { last_out: true }), d(8, now - H, { last_out: true }), d(9, now - H, { last: '', last_kind: "qo'ng'iroq" }),
  ];
  assert.deepStrictEqual(ids(F.waiting(rows, {}, now)), [2, 1], 'eng uzoq kutgani birinchi; bot, guruh, arxiv, eski va qo\'ng\'iroq kirmaydi');
  assert.deepStrictEqual(ids(F.waiting(rows, { 2: now - 5 * D }, now)), [1], '«shart emas» yashiradi');
  assert.deepStrictEqual(ids(F.waiting([d(2, now - 10)], { 2: now - 5 * D }, now)), [2], 'yangi xabar kelsa yana chiqadi');
  assert.deepStrictEqual(ids(F.silent(rows, {}, now)), [7], 'bir kundan kam jimlik hisobga olinmaydi');

  // Qaytarilmagan qo'ng'iroqlar
  const c = (peer, date, outcome, out = false) => ({ peer, name: 'N' + peer, date, outcome, out });
  const missed = F.missedCalls([c(1, now - 100, 'missed'), c(1, now - 200, 'missed'), c(2, now - 300, 'missed'), c(2, now - 50, 'unanswered', true), c(3, now - 400, 'missed'), c(3, now - 900, 'done'), c(4, now - 20 * D, 'missed')], {}, now);
  assert.deepStrictEqual(ids(missed), [1, 3], 'keyin qo\'ng\'iroq qilingan odam va eski qo\'ng\'iroq chiqmaydi');
  assert.strictEqual(missed[0].count, 2);
  assert.strictEqual(F.missedCalls([c(1, now - 100, 'missed')], { 'call:1': now - 100 }, now).length, 0);

  // Eslatma vaqtlari har doim kelajakda va o'sish tartibida
  for (const at of ['2026-12-22T08:00', '2026-12-22T17:45', '2026-12-22T23:30', '2026-12-27T10:00', '2026-12-28T00:05']) {
    const base = new Date(at); const list = F.presets(base);
    assert(list.every(([, t]) => t > base.getTime()), at);
    const monday = list.find(([l]) => l.startsWith('Dushanba')); if (monday) assert.strictEqual(new Date(monday[1]).getDay(), 1, at);
    const evening = list.find(([l]) => l.startsWith('Bugun')); if (evening) assert.strictEqual(new Date(evening[1]).getDate(), base.getDate(), at);
  }
  assert.strictEqual(F.ago(now - 90 * 60, now), '2 soat'); assert.strictEqual(F.ago(now - 10, now), '1 daqiqa');

  // Eslatma: bir marta bildiradi; «javob kelmasa» turi javob kelgan bo'lsa o'chadi; kelajakdagisi tegilmaydi
  const T = Date.now(); const past = T - 5 * 60000;
  const r = (id, peer, extra = {}) => ({ id, peer: String(peer), name: 'N' + peer, kind: 'chat', at: T - 1000, created: past, fired: false, ...extra });
  saved.set('account.focus.reminders', JSON.stringify([r('a', 1), r('b', 2, { unlessReply: true }), r('c', 3, { unlessReply: true, note: 'narx' }), r('d', 4, { at: T + 3600000 })]));
  dialogs = [d(2, Math.floor(T / 1000) - 60), d(3, Math.floor(T / 1000) - 60, { last_out: true })];
  await F.tick(); await F.tick();
  assert.deepStrictEqual(plain(notes.map((n) => n.id)).sort(), ['a', 'c']);
  assert.strictEqual(notes.find((n) => n.id === 'c').body, 'narx');
  assert.deepStrictEqual(JSON.parse(saved.get('account.focus.reminders')).map((x) => [x.id, x.fired]).sort(), [['a', true], ['c', true], ['d', false]]);
  assert(sent.every((b) => ['dialogs', 'history', 'state'].includes(b.action)), 'eslatma hech kimga hech narsa yubormaydi');
  assert.strictEqual(badge.textContent, '3', '1 ta javobsiz suhbat + 2 ta vaqti kelgan eslatma'); assert.strictEqual(badge.hidden, false);
  saved.set('account.focus.reminders', '"buzilgan"'); await F.tick(); // buzilgan xotira yiqitmaydi

  // AI javobi: HTML ishlamaydi, faqat ma'lum manba tugmaga aylanadi
  const html = F.answerHtml('**Narx** <img src=x> 100 [#5][#9]', [{ id: '5', date: now }]);
  assert(html.includes('<b>Narx</b>') && html.includes('data-src="5"') && !html.includes('<img') && !html.includes('#9'));

  // Qo'ng'iroqlar tahlili
  const day = new Date(2026, 11, 22, 15); const at = (back) => Math.floor(day.getTime() / 1000) - back * D;
  const s = C.callStats([
    { peer: 1, name: 'A', date: at(0), outcome: 'done', seconds: 60, video: true }, { peer: 1, name: 'A', date: at(0), outcome: 'done', seconds: 120, out: true, mode: 'ai' },
    { peer: 2, name: 'B', date: at(13), outcome: 'missed' }, { peer: 2, name: 'B', date: at(14), outcome: 'unanswered', out: true },
  ], day);
  assert.deepStrictEqual([s.total, s.talked, s.seconds, s.average, s.longest, s.incoming, s.answered, s.missed, s.noReply, s.video, s.ai], [4, 2, 180, 90, 120, 2, 1, 1, 1, 1, 1]);
  assert.deepStrictEqual([s.days[13], s.days[0], s.days.reduce((a, b) => a + b)], [2, 1, 3]); assert.strictEqual(s.top[0].peer, '1');
  assert.strictEqual(C.callStats([]).average, 0);

  const page = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  assert(page.indexOf('account-focus.js') > page.indexOf('account-calls.js') && page.includes('account-focus.css') && page.includes('data-focus-act="ask"') && page.includes('data-focus-act="variants"') && page.includes('id="btnAccountFocus"'));
  console.log('account-focus: OK');
})().catch((e) => { console.error(e); process.exit(1); });
