'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const calls = [];
const messages = [];
function host() {
  const parts = {};
  const make = () => ({ innerHTML: '', textContent: '', hidden: false, style: {}, dataset: {}, listeners: {}, classList: { toggle() {}, add() {}, remove() {} }, setAttribute(k, v) { this[k] = v; }, addEventListener(t, f) { this.listeners[t] = f; }, getBoundingClientRect: () => ({ left: 0, width: 600 }), querySelectorAll: () => [] });
  return Object.assign(make(), { parts, querySelector: (s) => (parts[s] ||= make()) });
}
const window = { AccountChat: { bridge: { S: { messages, currentPeer: '7', currentName: 'Ali', accountId: 'a' }, live: (action, body) => calls.push([action, body]), pending: (p) => calls.push(['pending', p]), dialog: () => ({}) } } };
const document = { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: { dataset: {} }, body: { dataset: {} }, createElement: host };
const context = {
  window, document, console, setTimeout, clearTimeout, setInterval, clearInterval, URL, Blob,
  escapeHtml: (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  apiCall: async () => ({ ok: true }), showToast() {},
};
vm.createContext(context);
for (const file of ['account-kit.js', 'account-rich.js', 'account-stats.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', file), 'utf8'), context);
const R = window.AccountRich, S = window.AccountStats;

const EVIL = '<img src=x onerror=alert(1)>"';
const answers = (chosen = -1, correct = -1) => ['Bugun', 'Erta', EVIL].map((text, i) => ({ text, voters: [3, 1, 0][i], chosen: i === chosen, correct: i === correct }));
const poll = (id, extra) => ({ msg_id: id, poll: { id, question: EVIL, answers: answers(), total_voters: 4, ...extra } });
const clean = (html) => assert.ok(!html.includes('<img src=x'), 'matn HTML bo\'lib qolmasin');

// ---------- so'rovnoma ----------
let html = R.poll(poll(1));
clean(html);
assert.ok(!html.includes('rx-pct'), 'ovoz bermaguncha natija ko\'rinmaydi');
assert.ok(!html.includes('disabled'), 'variantlar bosiladi');
html = R.poll(poll(2, { answers: answers(0) }));
assert.ok(html.includes('75%') && html.includes('25%') && html.includes('data-rx="retract"'));
assert.ok(!R.poll(poll(3, { answers: answers(0), revoting_disabled: true })).includes('data-rx="retract"'));
assert.ok(!R.poll(poll(4, { answers: answers(0), quiz: true })).includes('data-rx="retract"'), 'viktorinada ovoz qaytmaydi');
assert.ok(!R.poll(poll(5, { answers: answers(0), hidden: true })).includes('rx-pct'), 'yashirin natija yopilguncha chiqmaydi');
assert.ok(R.poll(poll(6, { answers: answers(0), hidden: true, closed: true })).includes('75%'));
html = R.poll(poll(7, { answers: answers(0, 1), quiz: true, solution: EVIL }));
clean(html);
assert.ok(html.includes(' bad') && html.includes(' good'));
assert.ok(!R.poll(poll(8, { answers: answers(0) })).includes('data-rx="voters"'), 'anonim: ovoz berganlar tugmasi yo\'q');
assert.ok(R.poll(poll(9, { answers: answers(0), public: true })).includes('data-rx="voters"'));
assert.ok(R.poll(poll(10, { open: true })).includes('data-rx="add"'));
assert.ok(!R.poll(poll(11, { open: true, closed: true })).includes('data-rx="add"'));
assert.ok(!R.poll({ msg_id: 12, poll: { protected: true, question: 'sir' } }).includes('sir'));
const order = (h) => [...h.matchAll(/data-poll-vote="(\d)"/g)].map((x) => x[1]).join('');
assert.strictEqual(order(R.poll(poll(13, { shuffle: true }))), order(R.poll(poll(13, { shuffle: true }))), 'aralash tartib har chizishda bir xil');
assert.strictEqual(order(R.poll(poll(13, { shuffle: true }))).split('').sort().join(''), '012');

// ovoz berish faqat tasdiq navbati orqali
messages.push(poll(20), poll(21, { multiple_choice: true }), poll(22, { answers: answers(1) }));
const press = (sel, dataset) => { const el = { dataset, classList: { toggle() {} }, setAttribute() {}, closest: () => ({ querySelector: () => null }) }; return R.click({ target: { closest: (s) => (s === sel ? el : null) }, preventDefault() {} }); };
press('[data-poll-vote]', { pollVote: '1', msgId: '20' });
assert.deepStrictEqual(JSON.parse(JSON.stringify(calls.pop())), ['poll_vote', { peer: '7', msgId: '20', options: [1] }]);
press('[data-poll-vote]', { pollVote: '2', msgId: '21' });
press('[data-poll-vote]', { pollVote: '0', msgId: '21' });
assert.strictEqual(calls.length, 0, 'bir nechta tanlovda darhol yuborilmaydi');
press('[data-rx]', { rx: 'vote', msg: '21' });
assert.strictEqual(JSON.stringify(calls.pop()[1].options), '[0,2]');
press('[data-poll-vote]', { pollVote: '0', msgId: '22' });
assert.strictEqual(calls.length, 0, 'ovoz berilgan: qayta bosish hech narsa qilmaydi');
press('[data-rx]', { rx: 'retract', msg: '22' });
assert.strictEqual(JSON.stringify(calls.pop()[1].options), '[]');

// ---------- vazifalar ----------
const todo = (extra) => ({ msg_id: 30, todo: { title: EVIL, append: true, complete: true, items: [{ id: 1, text: EVIL }, { id: 2, text: 'sut', done: true, by: EVIL, at: 1700000000 }], ...extra } });
html = R.todo(todo());
clean(html);
assert.ok(html.includes('data-rx="tick"') && html.includes('data-rx="task"'));
assert.ok(!R.todo(todo({ append: false })).includes('data-rx="task"'));
assert.notStrictEqual(R.signature(todo()), R.signature(todo({ append: false })), 'o\'zgargan ro\'yxat qayta chiziladi');
assert.ok(!R.todo({ msg_id: 31, todo: { protected: true, title: 'sir' } }).includes('sir'));

// ---------- emoji va reaksiya ----------
clean(R.emoji('12"><b>', EVIL));
assert.ok(R.reactionFace({ e: '🔥', d: '55' }).includes('data-ce="55"'));
assert.strictEqual(R.reactionFace({ e: '🔥' }), '🔥');
messages.push({ msg_id: 40, reactions: [{ e: '🔥', d: '55', mine: true, n: 1 }] });
press('[data-react-doc]', { msgId: '40', reactDoc: '55' });
const [kind, job] = calls.pop();
assert.strictEqual(kind, 'pending');
assert.strictEqual(job.tool, 'react_custom');
assert.strictEqual(job.args.on, false, 'o\'z reaksiyasi bosilsa olib tashlanadi');

// ---------- statistika ----------
assert.strictEqual(S.short(12345678), '12,3 mln');
assert.strictEqual(S.label('Joined'), 'Qo\'shildi');
const box = host(), dayMs = 86400000;
S.draw(box, { x: [0, 1, 2].map((i) => 1750000000000 + i * dayMs), series: [{ name: EVIL, color: 'red;}', type: 'line', values: [1000, 1010, 1020] }] }, 'growth');
clean(box.innerHTML);
assert.ok(!box.innerHTML.includes('red;}'), 'begona rang qabul qilinmaydi');
const svg = box.parts.svg.innerHTML;
assert.ok(svg.includes('st-line') && !/NaN|Infinity/.test(svg));
const ys = [...svg.match(/st-line"[^>]*d="M([^"]+)"/)[1].matchAll(/[\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
assert.ok(ys[0] - ys[2] > 40, 'kichik o\'sish ham ko\'rinadi');
for (const type of ['bar', 'area']) {
  const b = host();
  S.draw(b, { x: [0, 1], series: [{ name: 'a', color: '', type, values: [0, 0] }, { name: 'b', color: '', type, values: [0, 4] }] }, 'top_hours');
  assert.ok(!/NaN|Infinity/.test(b.parts.svg.innerHTML), type);
}
const one = host();
S.draw(one, { x: [5], series: [{ name: 'a', color: '', type: 'line', values: [0] }] }, 'views');
assert.ok(!/NaN|Infinity/.test(one.parts.svg.innerHTML), 'bitta nuqta');
console.log('account-rich: hammasi joyida');
