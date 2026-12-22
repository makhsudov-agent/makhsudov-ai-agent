'use strict';
const assert = require('assert');
const { createCallWatch, textExport, FAST_MS, SLOW_MS } = require('./call-watch');

(async () => {
  let reply = { ok: true, call: null };
  const sent = []; const rings = []; let quiets = 0; let next = null;
  const w = createCallWatch({
    ask: async () => { if (reply instanceof Error) throw reply; return reply; },
    send: (s) => sent.push(s), ring: (c) => rings.push(c.id), quiet: () => { quiets += 1; },
    timer: (fn, ms) => { next = { fn, ms }; return 1; }, clear: () => { next = null; },
  });
  w.start(); await new Promise((r) => setImmediate(r));
  assert.strictEqual(next.ms, FAST_MS);
  assert.strictEqual(sent.length, 0, 'o\'zgarish bo\'lmasa rendererga hech narsa yuborilmaydi');

  reply = { ok: true, call: { id: 'a', phase: 'incoming', name: 'Ali' } };
  await w.tick(); await w.tick();
  assert.deepStrictEqual(rings, ['a'], 'bitta qo\'ng\'iroq uchun bitta bildirishnoma');
  assert.strictEqual(sent.length, 1);

  reply = { ok: true, call: { id: 'a', phase: 'active' } };
  await w.tick();
  assert.strictEqual(quiets, 1); assert.strictEqual(sent.length, 2);

  reply = { ok: true, call: { id: 'b', phase: 'incoming' } };
  await w.tick();
  reply = new Error('bot o\'chdi');
  assert.strictEqual(await w.tick(), SLOW_MS, 'xatoda so\'rovlar siyraklashadi');
  assert.strictEqual(quiets, 2, 'aloqa uzilsa jiringlash yopiladi');
  assert.strictEqual(sent.at(-1).call, null);

  reply = { ok: false, error: 'eski versiya' };
  assert.strictEqual(await w.tick(), SLOW_MS);
  w.stop(); assert.strictEqual(next, null);

  const t = textExport({ text: 'salom', name: '../a:b<c>. ', format: 'html' });
  assert.strictEqual(t.file, '.._a_b_c_.html'.replace(/_\.html$/, '_.html'));
  assert(!/[\\/:<>]/.test(t.file));
  assert.strictEqual(textExport({ text: 'x', format: 'exe' }).file, 'suhbat.txt', 'faqat ruxsat etilgan kengaytma');
  assert.strictEqual(textExport({ text: 'x', format: 'constructor' }).file, 'suhbat.txt');
  assert.throws(() => textExport({ text: '' }), /bo'sh/);
  console.log('call-watch: OK');
})().catch((e) => { console.error(e); process.exit(1); });
