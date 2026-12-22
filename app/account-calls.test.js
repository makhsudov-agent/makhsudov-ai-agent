'use strict';
// Qo'ng'iroq va profil ekranlarining mantiqi: DOM o'rniga eng kichik soxta sahifa.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const dir = path.join(__dirname, 'renderer');
const nodes = {};
const node = () => ({ hidden: true, dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {}, setAttribute() {}, appendChild() {}, append() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null });
for (const id of ['btnAccountVoiceCall', 'btnAccountVideoCall', 'btnAccountCalls']) nodes[id] = node();
const sent = [];
const window = { addEventListener() {}, removeEventListener() {} };
const document = { hidden: false, body: node(), documentElement: node(), addEventListener() {}, removeEventListener() {}, getElementById: (id) => nodes[id] || null, createElement: node, querySelector: () => null, querySelectorAll: () => [] };
const apiCall = async (endpoint, method, body) => { sent.push({ endpoint, method, body: JSON.parse(JSON.stringify(body)) }); return { ok: true, call: null }; };
const ctx = vm.createContext({ window, document, apiCall, console, localStorage: { getItem: () => null, setItem() {} }, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, Intl, Date, showToast() {}, escapeHtml: (v) => String(v ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';') });
Object.assign(window, { apiCall, document, localStorage: ctx.localStorage });
for (const file of ['account-kit.js', 'account-calls.js', 'account-profile.js']) vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), ctx, { filename: file });
const { AccountKit: K, AccountCalls: C, AccountProfile: P } = window;

(async () => {
  // Tugmalar faqat odam bilan shaxsiy chatda ko'rinadi
  const seen = (o) => { C.header(o); assert.strictEqual(nodes.btnAccountVoiceCall.hidden, nodes.btnAccountVideoCall.hidden); return !nodes.btnAccountVoiceCall.hidden; };
  assert.strictEqual(seen({ peer: '1', dialog: { is_user: true } }), true);
  assert.strictEqual(seen({ peer: '1', dialog: { is_user: true, is_bot: true } }), false, 'botga qo\'ng\'iroq yo\'q');
  assert.strictEqual(seen({ peer: '-100', dialog: { is_user: false } }), false, 'guruhga qo\'ng\'iroq yo\'q');
  assert.strictEqual(seen({ peer: '-100' }), false);
  assert.strictEqual(seen({ peer: '1', agent: true }), false);
  assert.strictEqual(seen({}), false);

  // So'rov shakli: yozadigan asbob tasdiq belgisi bilan ketadi, o'qiydigani belgisiz
  sent.length = 0;
  await K.calls('hangup', {}); await K.tool('profile', '1'); await K.tool('block', '1', {}, true);
  assert.strictEqual(sent[0].endpoint, '/api/calls');
  assert.strictEqual(sent[0].body.action, 'hangup'); assert.strictEqual(sent[0].body.source, 'desktop');
  assert.strictEqual(sent[1].body.confirm, undefined); assert.strictEqual(sent[2].body.confirm, true);
  assert.strictEqual(K.esc('<img onerror="x">').includes('<'), false);

  // Eksport: chatdagi matn HTML sifatida ishlamaydi
  const items = [{ id: 1, date: 1700000000, out: false, from: 'Ali <b>', text: '<script>x</script> & 👍' }, { id: 2, date: 1700000060, out: true, text: 'ha' }];
  const html = P.exportText('html', '<i>Ali', items);
  assert(!html.includes('<script>') && !html.includes('<i>Ali') && html.includes('&#60;script&#62;') && html.includes('👍'));
  assert(P.exportText('txt', 'Ali', items).includes('Siz: ha'));
  assert.strictEqual(JSON.parse(P.exportText('json', 'Ali', items)).soni, 2);

  // Tahlil: hisob, javob vaqti medianasi, suhbatni kim boshlagani
  const t = 1700000000;
  const s = P.measure([{ date: t }, { date: t + 60, out: true }, { date: t + 180, kind: 'photo' }, { date: t + 180 + 7 * 3600, out: true }]);
  assert.deepStrictEqual([s.total, s.mine, s.theirs, s.media, s.myReply, s.theirReply, s.myStarts, s.theirStarts], [4, 2, 2, 1, 60, 120, 1, 1]);
  assert.strictEqual(s.hours.reduce((a, b) => a + b), 4);
  assert.strictEqual(P.measure([]).total, 0);

  // Sahifa: skriptlar tartibi va bir xil id lar
  const page = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const order = ['account-kit.js', 'account-chat.js', 'account-calls.js', 'account-profile.js'].map((f) => page.indexOf(f));
  assert(order.every((v, i) => v > 0 && (!i || v > order[i - 1])), 'skriptlar tartibi');
  const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(ids.filter((v, i) => ids.indexOf(v) !== i), [], 'takror id');
  console.log('account-calls: OK');
})().catch((e) => { console.error(e); process.exit(1); });
