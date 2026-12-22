'use strict';
// Suhbatdan savol, javob variantlari va saralash: soxta suhbat va soxta AI bilan.
const assert = require('assert');
const { createAccountInsight, fit, parseList, citations, collect } = require('../lib/account-insight');

const SECRET = 'SIRLIKALIT';
const make = (n) => Array.from({ length: n }, (_, i) => ({ msg_id: i + 1, out: i % 2 === 0, from_name: 'Ali', date: 1800000000 + i * 60, text: `xabar ${i + 1}` }));
function setup(rows, reply) {
  const prompts = []; const reads = [];
  const readChat = async ({ peer, limit, beforeId = 0 }) => {
    reads.push({ peer, limit, beforeId });
    if (peer === '13') throw new Error('yopiq');
    return rows.filter((m) => !beforeId || m.msg_id < beforeId).slice(-limit).reverse();
  };
  const chat = async (o) => { prompts.push(o); return { text: typeof reply === 'function' ? reply(o) : reply, model: 'soxta' }; };
  return { prompts, reads, ai: createAccountInsight({ readChat, chat, mask: (s) => String(s || '').replaceAll(SECRET, '***'), ownerName: () => 'Egasi' }) };
}

(async () => {
  // O'qish: sahifalab, takrorsiz, eskidan yangiga
  let S = setup(make(150), 'Narx 100 [#150, #149] va [#9999].');
  let r = await S.ai.run('ask', { peer: '5', question: 'narx qancha?' });
  assert.deepStrictEqual([r.ok, r.read, r.from, r.to], [true, 120, 1800000000 + 30 * 60, 1800000000 + 149 * 60]);
  assert.deepStrictEqual(S.reads.map((x) => [x.limit, x.beforeId]), [[60, 0], [60, 91]]);
  assert.strictEqual(r.text, 'Narx 100 [#150][#149] va .'); assert.deepStrictEqual(r.sources.map((s) => s.id), ['150', '149'], 'o\'ylab topilgan manba olib tashlanadi');
  r = await S.ai.run('ask', { peer: '5', question: 'narx qancha?', deep: true });
  assert.strictEqual(r.read, 150, 'chuqur o\'qish suhbat tugaganda to\'xtaydi');

  // Maxfiy xabar va kalit AI ga ham, foydalanuvchiga ham chiqmaydi
  const rows = make(4); rows[1].protected = true; rows[1].text = 'YASHIRIN'; rows[2].text = `parol ${SECRET}`;
  S = setup(rows, `Javob ${SECRET}`);
  r = await S.ai.run('ask', { peer: '5', question: `bu ${SECRET} nima?`, history: [{ q: 'a', a: SECRET }] });
  const all = JSON.stringify(S.prompts);
  assert(!all.includes('YASHIRIN') && !all.includes(SECRET) && all.includes('[maxfiy xabar]')); assert.strictEqual(r.text, 'Javob ***');
  assert.strictEqual((await S.ai.run('ask', { peer: '', question: 'savol' })).ok, false); assert.strictEqual((await S.ai.run('ask', { peer: '5', question: 'a' })).ok, false);
  assert.strictEqual((await setup([], 'x').ai.run('ask', { peer: '5', question: 'savol' })).ok, false);
  assert.strictEqual((await setup(rows, '').ai.run('ask', { peer: '5', question: 'savol' })).ok, false, 'bo\'sh AI javobi muvaffaqiyat emas');

  // Variantlar
  S = setup(rows, '```json\n[{"tone":"qisqa","text":"Ha"},{"tone":"rasmiy","text":"Roziman"},{"text":""}]\n```');
  r = await S.ai.run('variants', { peer: '5', hint: 'rozi bo\'l' });
  assert.deepStrictEqual(r.variants, [{ tone: 'qisqa', text: 'Ha' }, { tone: 'rasmiy', text: 'Roziman' }]); assert(S.prompts[0].history[0].text.includes('rozi bo\'l'));
  assert.strictEqual((await setup(rows, 'uzr').ai.run('variants', { peer: '5' })).ok, false);

  // Saralash: begona va takror id tashlanadi, o'qilmagan suhbat sanaladi, guruh id si o'tmaydi
  S = setup(rows, '[{"id":"11","level":"high","topic":"narx","next":"ayt"},{"id":"11","level":"low","topic":"x"},{"id":"99","level":"high","topic":"begona"},{"id":"12","level":"??","topic":"salom"}]');
  r = await S.ai.run('triage', { peers: ['11', '12', '13', '-100', '11', 'a'] });
  assert.deepStrictEqual(r.items.map((x) => [x.id, x.level]), [['11', 'high'], ['12', 'mid']]); assert.strictEqual(r.failed, 1);
  assert.deepStrictEqual(S.reads.map((x) => x.peer), ['11', '12', '13']);
  S = setup(rows, '[]'); await S.ai.run('triage', { peers: Array.from({ length: 30 }, (_, i) => String(100 + i)) }); assert.strictEqual(S.reads.length, 12, 'ko\'pi bilan 12 suhbat');
  assert.strictEqual((await S.ai.run('triage', {})).ok, false);

  assert.deepStrictEqual(fit(['aaaa', 'bb', 'cc'], 6), ['bb', 'cc']); assert.deepStrictEqual(parseList('salom'), []); assert.deepStrictEqual(citations('yo\'q', []).sources, []);
  assert.strictEqual((await collect(async () => [{ msg_id: 5 }], '1', 300)).length, 2, 'bir xil sahifa qaytsa cheksiz aylanmaydi');
  console.log('account-insight: OK');
})().catch((e) => { console.error(e); process.exit(1); });
