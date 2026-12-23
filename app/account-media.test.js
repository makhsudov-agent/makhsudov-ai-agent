'use strict';
/** Telegram media bloklari, harakatli stiker va yangi oynalar sinovi (brauzersiz). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');

const R = path.join(__dirname, 'renderer');
const read = (f) => fs.readFileSync(path.join(R, f), 'utf8');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function load() {
  const calls = [];
  const document = { readyState: 'complete', documentElement: { dataset: {} }, getElementById: () => null, addEventListener() {}, querySelectorAll: () => [],
    createElement: () => ({ dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} }) };
  const window = {};
  const ctx = vm.createContext({ window, document, console, setTimeout, clearTimeout, queueMicrotask, Blob, DecompressionStream, showToast() {}, escapeHtml: esc,
    apiCall: async (_e, _m, body) => { calls.push(body); return ctx.answer(body); }, answer: () => ({ ok: true }) });
  for (const f of ['account-kit.js', 'account-media.js', 'account-sticker.js']) vm.runInContext(read(f), ctx);
  return { ctx, window, calls, M: window.AccountMedia, T: window.AccountSticker };
}

(async () => {
  const { ctx, calls, M, T } = load();

  // Yomon nomlar HTML bo'lib qo'shilmaydi
  const evil = '"><img src=x onerror=alert(1)>';
  for (const kind of ['audio', 'fayl', 'ovozli xabar', 'dumaloq video', 'rasm', 'video', 'gif', 'stiker']) {
    const html = M.block({ msg_id: 5, media_kind: kind, file_name: evil, mime: evil, media_size: 1000, av: { title: evil, performer: evil, dur: 5, w: 100, h: 100, wave: [1, 2, 3] } });
    assert.ok(html, `${kind}: blok chiqishi kerak`);
    assert.ok(!/<img src=x/i.test(html), `${kind}: nom ekranlanmagan`);
  }
  assert.strictEqual(M.block({ msg_id: 1, media_kind: 'joylashuv' }), '', 'boshqa turlar eski blokda qoladi');

  // O'lcham: nisbat saqlanadi, chegaradan chiqmaydi, noto'g'ri o'lchamda ham buzilmaydi
  for (const [w, h] of [[1600, 1067], [1067, 1600], [10000, 100], [100, 10000], [0, 0], [undefined, null]]) {
    const [a, b] = M.fit(w, h);
    assert.ok(a > 0 && b > 0 && a <= 500 && b <= 500, `${w}x${h} -> ${a}x${b}`);
  }
  // Albom: 2–10 ta rasm, hech biri yo'qolmaydi, qatorda ko'pi bilan 4 ta
  for (let n = 2; n <= 10; n += 1) {
    const rows = M.mosaic(Array.from({ length: n }, (_, i) => (i % 3 ? 1.5 : 0.7)));
    assert.deepStrictEqual(Array.from(rows.flat()), Array.from({ length: n }, (_, i) => i));
    assert.ok(rows.every((r) => r.length <= 4));
  }
  // To'lqin: bo'sh yoki qisqa bo'lsa ham chiziladi
  for (const wave of [null, [], [0], [31], Array(100).fill(0), Array(100).fill(31)]) assert.ok(!/NaN|Infinity/.test(M.bars(wave, 9).d));

  // Aralash tartib: hozirgi qo'shiq birinchi, hech biri takrorlanmaydi va yo'qolmaydi, yangisi oxiriga tushadi
  for (let k = 0; k < 20; k += 1) {
    const ids = ['1', '2', '3', '4', '5'], order = Array.from(M.mix(ids, [], '3'));
    assert.strictEqual(order[0], '3'); assert.deepStrictEqual([...order].sort(), ids);
    assert.deepStrictEqual(Array.from(M.mix(['1', '2', '3', '5', '6'], order, '3')), [...order.filter((x) => x !== '4'), '6']);
  }

  // Manba: progress keladi, keyin tayyor; xato bo'lsa rad etiladi
  let turn = 0;
  ctx.answer = () => ({ ok: true, key: 'a'.repeat(32), size: 100, have: (turn += 1) > 1 ? 100 : 40, done: turn > 1, mime: 'image/jpeg' });
  const seen = [];
  const s = await M.source('77', '9').ready('t', (x) => seen.push(x.percent));
  assert.deepStrictEqual(seen, [40, 100]);
  assert.strictEqual(s.url, `tgmedia://m/${'a'.repeat(32)}`);
  assert.strictEqual(M.still('77', '9'), s.url);
  assert.strictEqual(M.still('77', '10'), '', 'yuklanmagan rasm uchun manzil berilmaydi');
  assert.ok(calls.every((c) => c.tool === 'media_open' && c.confirm === undefined), 'ko\'rish hech narsa yozmaydi');
  ctx.answer = () => ({ ok: false, error: 'himoyalangan' });
  await assert.rejects(M.source('77', '11').ready('t'), /himoyalangan/);

  // Harakatli stiker: rasm va matn qatlamlari olib tashlanadi, zip bomba to'xtatiladi
  const base = { w: 512, h: 512, op: 60, layers: [{ ty: 4 }, { ty: 2 }, { ty: 5 }], assets: [{ id: 'i', p: 'http://x/y.png' }, { id: 'c', layers: [{ ty: 2 }, { ty: 4 }] }], fonts: {} };
  const c = T.clean(JSON.parse(JSON.stringify(base)));
  assert.deepStrictEqual(Array.from(c.layers, (l) => l.ty), [4]);
  assert.strictEqual(c.assets.length, 1);
  assert.deepStrictEqual(Array.from(c.assets[0].layers, (l) => l.ty), [4]);
  for (const bad of [null, {}, { layers: [] }, { w: 1, h: 1, layers: [] }]) assert.throws(() => T.clean(bad), /buzilgan/);
  assert.strictEqual(await T.unpack(new Blob([zlib.gzipSync('{"a":1}')]).stream()), '{"a":1}');
  await assert.rejects(T.unpack(new Blob([zlib.gzipSync(Buffer.alloc(20 * 1024 * 1024))]).stream()), /juda katta/);

  // Oynalar ulangan, eski modal qolmagan, tashqi tarmoq yopiq
  const html = read('index.html');
  for (const f of ['account-media.js', 'account-sticker.js', 'account-viewer.js', 'account-recorder.js', 'account-forward.js', 'account-settings.js', 'account-rich.js', 'account-stats.js', 'vendor/lottie_light.min.js']) {
    assert.ok(html.includes(`src="${f}"`), f); assert.ok(fs.existsSync(path.join(R, f)), f);
  }
  for (const f of ['account-media.css', 'account-settings.css', 'account-rich.css']) assert.ok(html.includes(`href="${f}"`), f);
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.ok(/connect-src tgmedia:;/.test(csp) && /script-src 'self';/.test(csp) && !/https?:\/\/(?!127\.0\.0\.1)/.test(csp), 'CSP kengayib ketgan');
  // Yozadigan amallar faqat tasdiq bilan
  assert.ok(/tool: "forward_to"[^}]*confirm: true/.test(read('account-forward.js')));
  for (const f of ['account-media.js', 'account-viewer.js', 'account-recorder.js', 'account-settings.js', 'account-rich.js', 'account-stats.js']) assert.ok(!/fetch\(|XMLHttpRequest|eval\(/.test(read(f)), f);
  // Yozuvni kesish va bir martalik belgisi yuborishga to'g'ri qo'shiladi
  const S = { currentPeer: '5', dialogs: [{ id: 5, is_user: true }, { id: 6, is_group: true }, { id: 7, is_user: true, is_self: true }, { id: 8, is_user: true, is_bot: true }] };
  ctx.window.AccountChat = { bridge: { S } };
  ctx.window.addEventListener = () => {};
  vm.runInContext(read('account-recorder.js'), ctx);
  const extra = (att) => JSON.parse(JSON.stringify(ctx.window.AccountRecorder.extra(att)));
  assert.deepStrictEqual(extra({ kind: 'voice', dur: 6, cut: [1.234, 4.5], once: true }), { trim: [1.23, 4.5], viewOnce: true });
  assert.deepStrictEqual(extra({ kind: 'voice', dur: 6, cut: [0, 6] }), {});
  assert.deepStrictEqual(extra({ kind: 'photo', dur: 6, cut: [1, 2], once: true }), {});
  for (const peer of ['6', '7', '8', '9']) { S.currentPeer = peer; assert.deepStrictEqual(extra({ kind: 'video_note', dur: 6, once: true }), {}, `bir martalik ${peer} da yo'q`); }

  console.log('account-media.test: OK');
})().catch((e) => { console.error(e); process.exit(1); });
